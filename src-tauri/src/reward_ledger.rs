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

/// Ok(false) means this reward was already credited. On Err nothing has changed.
fn credit_and_save(data: &mut TrackerData, path: &Path, id: &str, kind: &str, coins: u32) -> Result<bool, String> {
    let known = ["season_finale", "season_transition_gift", "challenge"].contains(&kind);
    if id.is_empty() || id.len() > 160 || !known || coins == 0 || coins > 10_000 {
        return Err("Invalid reward.".into());
    }
    if data.settings.coinLedger.iter().any(|entry| entry.id == id) {
        return Ok(false);
    }
    let before = data.settings.clone();
    data.settings.coins = data.settings.coins.saturating_add(coins);
    data.settings.coinLedger.push(CoinEntry { id: id.into(), kind: kind.into(), coins, at: Utc::now().to_rfc3339() });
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
pub fn credit_reward(state: State<AppState>, reward_id: String, kind: String, coins: u32) -> Result<TrackerData, String> {
    let mut tracker = state.0.lock().unwrap();
    let path = tracker.path.clone();
    credit_and_save(&mut tracker.data, &path, &reward_id, &kind, coins)?;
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

    #[test]
    fn credits_once_per_id_and_survives_a_reload() {
        let path = temp_file("once");
        let mut data = TrackerData::default();
        assert_eq!(credit_and_save(&mut data, &path, "grant:a", "season_finale", 5000), Ok(true));
        assert_eq!(credit_and_save(&mut data, &path, "grant:b", "season_transition_gift", 1500), Ok(true));
        let mut reopened = reload(&path);
        assert_eq!(credit_and_save(&mut reopened, &path, "grant:a", "season_finale", 5000), Ok(false));
        assert_eq!(reopened.settings.coins, data.settings.coins);
        assert_eq!(reload(&path).settings.coinLedger.len(), 2);
    }

    #[test]
    fn a_failed_write_changes_neither_coins_nor_ledger() {
        let path = temp_file("fail");
        fs::create_dir_all(path.join("blocker")).unwrap(); // the destination is a folder
        let mut data = TrackerData::default();
        let coins = data.settings.coins;
        assert!(credit_and_save(&mut data, &path, "grant:a", "season_finale", 5000).is_err());
        assert_eq!((data.settings.coins, data.settings.coinLedger.len()), (coins, 0));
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
        assert_eq!(credit_and_save(&mut data, &path, "challenge:x", "challenge", 50), Ok(true));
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
    fn rejects_invalid_rewards() {
        let path = temp_file("invalid");
        let mut data = TrackerData::default();
        assert!(credit_and_save(&mut data, &path, "x", "unknown", 10).is_err());
        assert!(credit_and_save(&mut data, &path, "x", "challenge", 0).is_err());
        assert!(!path.exists());
    }
}
