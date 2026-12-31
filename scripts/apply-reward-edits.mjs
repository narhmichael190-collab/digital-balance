// Edits two files too large to upload directly. It never commits or pushes.
// node scripts/apply-reward-edits.mjs --expect <commit> [--dry-run]   |   --restore
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const FILES = {
  "src-tauri/src/lib.rs": {
    before: '843ed56c63a99bc94d712e2fea0d698aa49075a1ee652770a39fd279197f93ee',
    after: '4bafb2dd1fe9a1e2a866eead51f5cb9a8ce9ee12d3a70dd923774d617d3ce65a',
    head: "",
    edits: [
      ["use chrono::{DateTime, Local, Utc};\n",
       "use chrono::{DateTime, Local, Utc};\nmod reward_ledger;\n"],
      ["#[derive(Debug, Clone, Serialize, Deserialize)]\npub struct AppSettings {\n",
       "#[derive(Debug, Clone, Serialize, Deserialize)]\npub struct AppSettings {\n    #[serde(default)]\n    pub coinLedger: Vec<reward_ledger::CoinEntry>,\n"],
      ["            coins: 0,\n            ownedRewards: free_theme_ids(),",
       "            coins: 0,\n            coinLedger: Vec::new(),\n            ownedRewards: free_theme_ids(),"],
      ["        settings.ownedRewards = owned_rewards;\n",
       "        settings.ownedRewards = owned_rewards;\n        settings.coinLedger = tracker.data.settings.coinLedger.clone();\n"],
      ["    fn load(path: PathBuf) -> Self {\n",
       "    fn load(path: PathBuf) -> Self {\n        reward_ledger::preserve_unreadable(&path);\n"],
      ["            let _ = fs::write(&self.path, raw);\n",
       "            let _ = reward_ledger::atomic_write(&self.path, raw.as_bytes());\n"],
      ["            purchase_reward,\n",
       "            purchase_reward,\n            reward_ledger::credit_reward,\n"],
    ],
  },
  "src/App.tsx": {
    before: '8795dafc664871dc9fb2ea68ddb996e08b3fd853ef1c32654f76787cf4a75bb3',
    after: 'e30336da07b6958c035652f162a248cdaeb5b95a61b8988cb224fc993183deaa',
    head: "import { creditCoins, deliverSeasonRewards } from './lib/rewardDelivery';\nimport { challengeRewardId, withEpoch } from './lib/challengeRewardId';\n",
    edits: [
      ["      const next = await saveSettings({ ...data.settings, coins: data.settings.coins + result.coins });\n      setData(next);\n      await refreshSeasonProgress();\n      setNotice(`Season finale unlocked — ${result.coins.toLocaleString()} Balance Coins added.`);",
       "      const delivered = await deliverSeasonRewards();\n      setData(await getTrackerData());\n      await refreshSeasonProgress();\n      setNotice(delivered ? `Season finale unlocked — ${result.coins.toLocaleString()} Balance Coins added.` : 'Season finale claimed. Your Balance Coins will arrive when the app can reach the server.');"],
      ["      const currentCoins = Math.max(0, Number(data.settings.coins) || 0);\n      const nextData = await saveSettings({\n        ...data.settings,\n        coins: currentCoins + reward\n      });\n",
       "      const rewardId = challengeRewardId(localStorage, challengeRotationKey, challengeRotation, id);\n      const nextData = await creditCoins(rewardId, 'challenge', reward);\n"],
      ["    localStorage.setItem(\n      challengeRotationKey,\n      JSON.stringify(next)\n    );\n",
       "    localStorage.setItem(\n      challengeRotationKey,\n      withEpoch(localStorage, challengeRotationKey, next)\n    );\n"],
    ],
  },
};

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const lf = text => text.replaceAll('\r\n', '\n');
const hash = text => createHash('sha256').update(lf(text)).digest('hex');
const read = path => readFileSync(path, 'utf8');
const stop = why => { console.error(`STOPPED: ${why}`); process.exit(1); };
const flat = path => path.replaceAll('/', '__');

process.chdir(git('rev-parse', '--show-toplevel'));
const args = process.argv.slice(2);
const backups = git('rev-parse', '--git-path', 'reward-edit-backups');

if (args.includes('--restore')) {
  const latest = existsSync(backups) ? readdirSync(backups).sort().pop() : undefined;
  if (!latest) stop('there is no backup to restore.');
  for (const [path, file] of Object.entries(FILES)) {
    if (![file.after, file.before].includes(hash(read(path)))) stop(`${path} was changed after the edit; restore it by hand from ${backups}/${latest}.`);
  }
  for (const path of Object.keys(FILES)) copyFileSync(`${backups}/${latest}/${flat(path)}`, path);
  console.log(`Restored from ${backups}/${latest}`);
  process.exit(0);
}

const expected = args[args.indexOf('--expect') + 1];
if (!args.includes('--expect') || !expected || expected.length < 7) stop('pass --expect <commit>.');
if (!git('rev-parse', 'HEAD').startsWith(expected)) stop(`HEAD is not ${expected}.`);
const dirty = git('status', '--porcelain', '--untracked-files=all');
if (dirty) stop(`the working tree is not clean:\n${dirty}`);

// Work everything out first; nothing is written unless every file checks out.
const plan = Object.entries(FILES).map(([path, file]) => {
  const raw = read(path);
  if (hash(raw) !== file.before) stop(`${path} is not the expected version.`);
  let text = lf(raw);
  for (const [from, to] of file.edits) {
    if (text.split(from).length !== 2) stop(`${path}: expected one match for ${JSON.stringify(from.slice(0, 60))}`);
    text = text.replace(from, () => to);
  }
  text = text.replace(/^\uFEFF?/, bom => bom + file.head);
  if (hash(text) !== file.after) stop(`${path}: the result differs from the reviewed version.`);
  console.log(`${path}: ${file.edits.length} replacements${file.head ? ' and 2 imports' : ''}`);
  return [path, raw.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text, file.after];
});

if (args.includes('--dry-run')) {
  console.log('Dry run only. Nothing was written.');
  process.exit(0);
}

const folder = `${backups}/${new Date().toISOString().replaceAll(':', '-')}`;
mkdirSync(folder, { recursive: true });
for (const [path] of plan) copyFileSync(path, `${folder}/${flat(path)}`);
for (const [path, text, after] of plan) {
  writeFileSync(path, text);
  if (hash(read(path)) !== after) stop(`${path} did not verify. Originals are in ${folder}.`);
}
console.log(`Applied and verified. Backups: ${folder}\nReview with: git diff\nNothing was committed.`);
