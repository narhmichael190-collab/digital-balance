//! Exactly-once coin credits and crash-safe tracker writes.
use crate::{AppState, TrackerData};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::{fs, io::{self, Write}, path::Path, time::Duration};
use tauri::State;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoinEntry {
    pub id: String,
    pub kind: String,
    pub coins: u32,
    pub at: String,
    /// Written to disk but not spendable until the server has assigned it to this wallet.
    #[serde(default)]
    pub pending: bool,
}

#[cfg(windows)]
fn replace(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileExW(existing: *const u16, new: *const u16, flags: u32) -> i32;
    }
    const REPLACE_EXISTING: u32 = 0x1;
    const WRITE_THROUGH: u32 = 0x8;
    let wide = |p: &Path| p.as_os_str().encode_wide().chain(Some(0)).collect::<Vec<u16>>();
    let (from, to) = (wide(from), wide(to));
    // SAFETY: both buffers are NUL-terminated and outlive the call.
    if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), REPLACE_EXISTING | WRITE_THROUGH) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(windows))]
fn replace(from: &Path, to: &Path) -> io::Result<()> {
    fs::rename(from, to)
}

/// Writes a sibling temp file, flushes it to disk, then swaps it over the original.
/// The original is either the old version or the new one, never a partial file.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temp = path.with_extension("json.tmp");
    let mut file = fs::File::create(&temp)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    let mut attempt = 0;
    loop {
        match replace(&temp, path) {
            Ok(()) => return Ok(()),
            // Antivirus or indexing tools can hold the file for a moment.
            Err(_) if attempt < 5 => {
                attempt += 1;
                std::thread::sleep(Duration::from_millis(20 * attempt));
            }
            Err(error) => {
                let _ = fs::remove_file(&temp);
                return Err(error);
            }
        }
    }
}

/// Keeps a copy of a tracker file that cannot be read, before defaults replace it.
pub fn preserve_unreadable(path: &Path) {
    if let Ok(raw) = fs::read(path) {
        if serde_json::from_slice::<TrackerData>(&raw).is_err() {
            let copy = path.with_extension(format!("unreadable-{}.json", Utc::now().timestamp()));
            let _ = fs::write(copy, raw);
        }
    }
}

/// Ok(true) if the file changed, Ok(false) if the step was already done. On Err nothing has changed.
/// Season rewards go stage -> (server commit) -> release, so they are never spendable before the
/// server has assigned them to this wallet. Challenge rewards are local and use "credit".
pub(crate) fn update_ledger(data: &mut TrackerData, path: &Path, step: &str, id: &str, kind: &str, coins: u32) -> Result<bool, String> {
    let invalid = || Err("Invalid reward.".to_string());
    if id.is_empty() || id.len() > 160 {
        return invalid();
    }
    let season = matches!(kind, "season_finale" | "season_transition_gift");
    let amount_ok = coins > 0 && coins <= 10_000;
    let found = data.settings.coinLedger.iter().position(|entry| entry.id == id);
    let entry = |pending| CoinEntry { id: id.into(), kind: kind.into(), coins, at: Utc::now().to_rfc3339(), pending };
    let before = data.settings.clone();
    match (step, found) {
        // The wallet ID lives in the same file as the coins. The first one written is kept.
        ("wallet", _) if kind == "wallet" && id.starts_with("wallet:") && coins == 0 => {
            if data.settings.coinLedger.iter().any(|e| e.kind == "wallet") {
                return Ok(false);
            }
            data.settings.coinLedger.push(entry(false));
        }
        ("credit", None) if kind == "challenge" && amount_ok => {
            data.settings.coins = data.settings.coins.saturating_add(coins);
            data.settings.coinLedger.push(entry(false));
        }
        ("credit", Some(_)) if kind == "challenge" => return Ok(false),
        ("stage", None) if season && amount_ok => data.settings.coinLedger.push(entry(true)),
        ("stage", Some(_)) if season => return Ok(false),
        ("release", Some(i)) if season && data.settings.coinLedger[i].kind == kind => {
            if !data.settings.coinLedger[i].pending {
                return Ok(false);
            }
            data.settings.coinLedger[i].pending = false;
            data.settings.coins = data.settings.coins.saturating_add(data.settings.coinLedger[i].coins);
        }
        ("discard", Some(i)) if season && data.settings.coinLedger[i].pending => {
            data.settings.coinLedger.remove(i);
        }
        ("discard", _) if season => return Ok(false),
        _ => return invalid(),
    }
    let saved = serde_json::to_vec_pretty(data)
        .map_err(|e| e.to_string())
        .and_then(|raw| atomic_write(path, &raw).map_err(|e| e.to_string()));
    if let Err(error) = saved {
        data.settings = before;
        return Err(format!("Could not save the reward: {error}"));
    }
    Ok(true)
}

#[tauri::command]
pub fn credit_reward(state: State<AppState>, reward_id: String, kind: String, coins: u32, step: Option<String>) -> Result<TrackerData, String> {
    let mut tracker = state.0.lock().unwrap();
    let path = tracker.path.clone();
    update_ledger(&mut tracker.data, &path, step.as_deref().unwrap_or("credit"), &reward_id, &kind, coins)?;
    Ok(tracker.current_data())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_file(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("liba-ledger-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir.join("tracker.json")
    }

    fn reload(path: &Path) -> TrackerData {
        serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
    }

    /// Lets tests/rewards/rollback.test.mjs drive this ledger on a real file. Ignored in normal runs.
    #[test]
    #[ignore]
    fn script_bridge() {
        let Ok(file) = std::env::var("LIBA_LEDGER_FILE") else { return };
        let var = |name: &str| std::env::var(name).unwrap();
        let path = PathBuf::from(file);
        let mut data = if path.exists() { reload(&path) } else { TrackerData::default() };
        let coins = var("LIBA_COINS").parse().unwrap();
        update_ledger(&mut data, &path, &var("LIBA_STEP"), &var("LIBA_ID"), &var("LIBA_KIND"), coins).unwrap();
    }

    const GIFT: &str = "season_transition_gift";

    fn step(data: &mut TrackerData, path: &Path, step: &str, id: &str) -> Result<bool, String> {
        update_ledger(data, path, step, id, GIFT, 500)
    }

    #[test]
    fn a_challenge_is_credited_once_even_after_a_restart() {
        let path = temp_file("challenge");
        let mut data = TrackerData::default();
        let coins = data.settings.coins;
        assert_eq!(update_ledger(&mut data, &path, "credit", "challenge:a", "challenge", 50), Ok(true));
        let mut reopened = reload(&path);
        assert_eq!(update_ledger(&mut reopened, &path, "credit", "challenge:a", "challenge", 50), Ok(false));
        assert_eq!(reopened.settings.coins, coins + 50);
    }

    #[test]
    fn a_season_reward_is_spendable_only_after_release_and_only_once() {
        let path = temp_file("stage");
        let mut data = TrackerData::default();
        let coins = data.settings.coins;
        assert_eq!(step(&mut data, &path, "stage", "grant:a"), Ok(true));
        let mut reopened = reload(&path); // the app closed before the server commit
        assert_eq!((reopened.settings.coins, reopened.settings.coinLedger[0].pending), (coins, true));
        assert_eq!(step(&mut reopened, &path, "stage", "grant:a"), Ok(false));
        assert_eq!(step(&mut reopened, &path, "release", "grant:a"), Ok(true));
        let mut again = reload(&path); // the app closed before the server confirmation
        assert_eq!(step(&mut again, &path, "release", "grant:a"), Ok(false));
        assert_eq!(step(&mut again, &path, "discard", "grant:a"), Ok(false));
        assert_eq!(again.settings.coins, coins + 500);
    }

    #[test]
    fn a_reward_taken_by_another_wallet_is_discarded() {
        let path = temp_file("discard");
        let mut data = TrackerData::default();
        let coins = data.settings.coins;
        step(&mut data, &path, "stage", "grant:a").unwrap();
        assert_eq!(step(&mut data, &path, "discard", "grant:a"), Ok(true));
        assert!(step(&mut data, &path, "release", "grant:a").is_err());
        assert_eq!((reload(&path).settings.coins, data.settings.coinLedger.len()), (coins, 0));
    }

    #[test]
    fn the_wallet_id_stays_with_its_file() {
        let (first, second) = (temp_file("wallet-a"), temp_file("wallet-b"));
        let mut data = TrackerData::default();
        assert_eq!(update_ledger(&mut data, &first, "wallet", "wallet:one", "wallet", 0), Ok(true));
        let mut reopened = reload(&first);
        assert_eq!(update_ledger(&mut reopened, &first, "wallet", "wallet:two", "wallet", 0), Ok(false));
        assert_eq!(reopened.settings.coinLedger[0].id, "wallet:one");
        let mut replacement = TrackerData::default();
        assert_eq!(update_ledger(&mut replacement, &second, "wallet", "wallet:two", "wallet", 0), Ok(true));
    }

    #[test]
    fn a_failed_write_changes_neither_coins_nor_ledger() {
        let path = temp_file("fail");
        let mut data = TrackerData::default();
        let coins = data.settings.coins;
        step(&mut data, &path, "stage", "grant:a").unwrap();
        fs::remove_file(&path).unwrap();
        fs::create_dir_all(path.join("blocker")).unwrap(); // the destination is now a folder
        assert!(step(&mut data, &path, "release", "grant:a").is_err());
        assert!(step(&mut data, &path, "stage", "grant:b").is_err());
        assert_eq!((data.settings.coins, data.settings.coinLedger.len(), data.settings.coinLedger[0].pending), (coins, 1, true));
        assert!(!path.with_extension("json.tmp").exists());
    }

    #[test]
    fn older_tracker_files_keep_their_data() {
        let path = temp_file("old");
        let mut old = TrackerData::default();
        old.settings.coins = 321;
        old.settings.ownedRewards = vec!["frame:gold".into()];
        let mut json = serde_json::to_value(&old).unwrap();
        json["settings"].as_object_mut().unwrap().remove("coinLedger");
        fs::write(&path, serde_json::to_vec(&json).unwrap()).unwrap();
        let mut data = reload(&path);
        assert_eq!(update_ledger(&mut data, &path, "credit", "challenge:x", "challenge", 50), Ok(true));
        let saved = reload(&path);
        assert_eq!(saved.settings.coins, 371);
        assert_eq!(saved.settings.ownedRewards, vec!["frame:gold".to_string()]);
    }

    #[test]
    fn replaces_an_existing_file_and_keeps_unreadable_ones() {
        let path = temp_file("replace");
        atomic_write(&path, b"first").unwrap();
        atomic_write(&path, b"second").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"second");
        preserve_unreadable(&path);
        let copies = fs::read_dir(path.parent().unwrap()).unwrap()
            .filter(|f| f.as_ref().unwrap().file_name().to_string_lossy().contains("unreadable"));
        assert_eq!(copies.count(), 1);
    }

    #[test]
    fn season_rewards_cannot_skip_staging() {
        let path = temp_file("invalid");
        let mut data = TrackerData::default();
        assert!(step(&mut data, &path, "credit", "grant:a").is_err());
        assert!(step(&mut data, &path, "release", "grant:a").is_err());
        assert!(update_ledger(&mut data, &path, "credit", "x", "unknown", 10).is_err());
        assert!(update_ledger(&mut data, &path, "credit", "x", "challenge", 0).is_err());
        assert!(!path.exists());
    }
}
