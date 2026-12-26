// One-time edit of two files too large to upload directly. Run once: node scripts/apply-reward-edits.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const edits = {
  "src-tauri/src/lib.rs": [
    ["#[derive(Debug, Clone, Serialize, Deserialize)]\npub struct AppSettings {",
     "#[derive(Debug, Clone, Serialize, Deserialize)]\npub struct CoinEntry {\n    pub id: String,\n    pub kind: String,\n    pub coins: u32,\n    pub at: String,\n}\n\n#[derive(Debug, Clone, Serialize, Deserialize)]\npub struct AppSettings {\n    #[serde(default)]\n    pub coinLedger: Vec<CoinEntry>,"],
    ["            coins: 0,\n            ownedRewards: free_theme_ids(),",
     "            coins: 0,\n            coinLedger: Vec::new(),\n            ownedRewards: free_theme_ids(),"],
    ["        settings.ownedRewards = owned_rewards;\n",
     "        settings.ownedRewards = owned_rewards;\n        settings.coinLedger = tracker.data.settings.coinLedger.clone();\n"],
    ["#[tauri::command]\nfn spend_balance_coins(",
     "fn apply_coin_credit(settings: &mut AppSettings, id: &str, kind: &str, coins: u32) -> Result<bool, String> {\n    let known = [\"season_finale\", \"season_transition_gift\", \"challenge\"].contains(&kind);\n    if id.is_empty() || id.len() > 160 || !known || coins == 0 || coins > 10_000 {\n        return Err(\"Invalid reward.\".into());\n    }\n    if settings.coinLedger.iter().any(|entry| entry.id == id) {\n        return Ok(false);\n    }\n    settings.coins = settings.coins.saturating_add(coins);\n    settings.coinLedger.push(CoinEntry { id: id.into(), kind: kind.into(), coins, at: Utc::now().to_rfc3339() });\n    Ok(true)\n}\n\n// Coins and the reward ID are written together; on a failed write neither is kept.\n#[tauri::command]\nfn credit_reward(state: State<AppState>, reward_id: String, kind: String, coins: u32) -> Result<TrackerData, String> {\n    let mut tracker = state.0.lock().unwrap();\n    let before = tracker.data.settings.clone();\n    if apply_coin_credit(&mut tracker.data.settings, &reward_id, &kind, coins)? {\n        let temp = tracker.path.with_extension(\"tmp\");\n        let saved = serde_json::to_string_pretty(&tracker.data)\n            .map_err(|e| e.to_string())\n            .and_then(|raw| fs::write(&temp, raw).and_then(|_| fs::rename(&temp, &tracker.path)).map_err(|e| e.to_string()));\n        if let Err(error) = saved {\n            tracker.data.settings = before;\n            return Err(format!(\"Could not save the reward: {error}\"));\n        }\n    }\n    Ok(tracker.current_data())\n}\n\n#[tauri::command]\nfn spend_balance_coins("],
    ["            purchase_reward,\n",
     "            purchase_reward,\n            credit_reward,\n"],
    ["#[cfg(test)]\nmod diagnostics_persistence_tests {",
     "#[cfg(test)]\nmod reward_ledger_tests {\n    use super::*;\n\n    fn settings() -> AppSettings {\n        let mut s = TrackerData::default().settings;\n        s.coins = 100;\n        s\n    }\n\n    #[test]\n    fn each_reward_is_credited_once_even_after_a_restart() {\n        let mut s = settings();\n        assert_eq!(apply_coin_credit(&mut s, \"grant:a\", \"season_finale\", 5000), Ok(true));\n        assert_eq!(apply_coin_credit(&mut s, \"grant:b\", \"season_transition_gift\", 1500), Ok(true));\n        let saved = serde_json::to_string(&s).unwrap();\n        let mut reopened: AppSettings = serde_json::from_str(&saved).unwrap();\n        assert_eq!(apply_coin_credit(&mut reopened, \"grant:a\", \"season_finale\", 5000), Ok(false));\n        assert_eq!(reopened.coins, 6600);\n        assert_eq!(reopened.coinLedger.len(), 2);\n    }\n\n    #[test]\n    fn invalid_rewards_change_nothing() {\n        let mut s = settings();\n        assert!(apply_coin_credit(&mut s, \"x\", \"unknown\", 10).is_err());\n        assert!(apply_coin_credit(&mut s, \"x\", \"challenge\", 0).is_err());\n        assert_eq!(s.coins, 100);\n    }\n}\n\n#[cfg(test)]\nmod diagnostics_persistence_tests {"],
  ],
  "src/App.tsx": [
    ["      const next = await saveSettings({ ...data.settings, coins: data.settings.coins + result.coins });\n      setData(next);\n      await refreshSeasonProgress();\n      setNotice(`Season finale unlocked — ${result.coins.toLocaleString()} Balance Coins added.`);",
     "      const delivered = await deliverSeasonRewards();\n      setData(await getTrackerData());\n      await refreshSeasonProgress();\n      setNotice(delivered ? `Season finale unlocked — ${result.coins.toLocaleString()} Balance Coins added.` : 'Season finale claimed. Your Balance Coins will arrive when the app can reach the server.');"],
    ["      const currentCoins = Math.max(0, Number(data.settings.coins) || 0);\n      const nextData = await saveSettings({\n        ...data.settings,\n        coins: currentCoins + reward\n      });\n",
     "      let epoch = localStorage.getItem('liba-challenge-epoch');\n      if (!epoch) { epoch = crypto.randomUUID(); localStorage.setItem('liba-challenge-epoch', epoch); }\n      const nextData = await creditCoins(`challenge:${epoch}:${id}`, 'challenge', reward);\n"],
  ],
};
const results = Object.entries(edits).map(([path, pairs]) => {
  const raw = readFileSync(path, 'utf8'), crlf = raw.includes('\r\n');
  let text = raw.replaceAll('\r\n', '\n');
  for (const [from, to] of pairs) {
    if (text.split(from).length !== 2) throw new Error(`${path} changed, nothing written. Expected one match for: ${from.slice(0, 60)}`);
    text = text.replace(from, () => to);
  }
  if (path === 'src/App.tsx') text = text.replace(/^(\uFEFF?)/, `$1import { creditCoins, deliverSeasonRewards } from './lib/rewardDelivery';\n`);
  return [path, crlf ? text.replaceAll('\n', '\r\n') : text];
});
for (const [path, text] of results) writeFileSync(path, text);
console.log('Reward edits applied.');
