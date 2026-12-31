// node --test tests/rewards/rollback.test.mjs
// What restoring an older copy of the coin file does to reward delivery. Uses the real Rust ledger
// (needs the reward edits in lib.rs; builds the Rust tests) and the real delivery code. The server
// is a model of the SQL rules. Tests named KNOWN LIMIT record behaviour that is not prevented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deliverGrants } from '../../src/lib/deliverGrants.ts';

const exe = process.env.LIBA_LEDGER_EXE ?? buildLedger();
function buildLedger() {
  const manifest = fileURLToPath(new URL('../../src-tauri/Cargo.toml', import.meta.url));
  const out = execFileSync('cargo', ['test', '--manifest-path', manifest, '--no-default-features', '--lib', '--no-run', '--message-format=json'],
    { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'inherit'] });
  return out.split('\n').filter(Boolean).map(line => JSON.parse(line))
    .find(m => m.reason === 'compiler-artifact' && m.profile.test && m.executable).executable;
}

function modelServer() {
  let owner = null, delivered = false;
  return {
    reserve: async wallet => (delivered || (owner && owner !== wallet) ? [] : (owner = wallet, [{ grant_id: 'g', kind: 'season_finale', amount: 5000 }])),
    commit: async (_, wallet) => owner === wallet,
    confirm: async () => { delivered = true; },
    delivered: async () => delivered,
  };
}
const makeServer = process.env.LIBA_SERVER_MODULE
  ? (await import(pathToFileURL(process.env.LIBA_SERVER_MODULE).href)).default : modelServer;

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const run = (file, step, id, kind, coins) => execFileSync(exe, ['reward_ledger::tests::script_bridge', '--exact', '--ignored'], {
  stdio: 'pipe', env: { ...process.env, LIBA_LEDGER_FILE: file, LIBA_STEP: step, LIBA_ID: id, LIBA_KIND: kind, LIBA_COINS: String(coins) },
});
const folder = () => mkdtempSync(join(tmpdir(), 'liba-rollback-'));
function newWallet() {
  const file = join(folder(), 'digital-balance.json');
  run(file, 'wallet', `wallet:${crypto.randomUUID()}`, 'wallet', 0);
  assert.ok(existsSync(file), 'The ledger did not run. Are the reward edits applied to lib.rs?');
  return { file, base: read(file).settings.coins };
}
const copyOf = wallet => { const file = join(folder(), 'digital-balance.json'); copyFileSync(wallet.file, file); return { ...wallet, file }; };
const restore = (backup, wallet) => copyFileSync(backup.file, wallet.file);
const coins = wallet => read(wallet.file).settings.coins - wallet.base;
function spend(wallet, amount) { // what a coin exchange does to the file
  const data = read(wallet.file);
  data.settings.coins -= amount;
  writeFileSync(wallet.file, JSON.stringify(data));
}

// offline: the step that fails. snapshot: a copy of the file taken just before the server commit.
async function deliver(server, wallet, { offline, snapshot } = {}) {
  const id = read(wallet.file).settings.coinLedger.find(e => e.kind === 'wallet').id.slice(7);
  const step = (name, work) => async x => { if (offline === name) throw new Error('offline'); return work(x); };
  const local = name => step(name, g => run(wallet.file, name, `grant:${g.grant_id}`, g.kind, g.amount));
  return deliverGrants({
    reserve: () => server.reserve(id),
    stage: local('stage'), release: local('release'), discard: local('discard'),
    commit: step('commit', grant => { snapshot?.(copyOf(wallet)); return server.commit(grant, id); }),
    confirm: step('confirm', grant => server.confirm(grant, id)),
  });
}
const unconfirmed = async (server, wallet, options = {}) => {
  await assert.rejects(deliver(server, wallet, { ...options, offline: 'confirm' }));
  assert.equal(coins(wallet), 5000);
};

for (const when of ['before staging', 'between staging and release']) {
  // Returns a backup taken at that moment, after running the delivery.
  const withBackup = async (deliverIt, wallet) => {
    let backup = copyOf(wallet);
    await deliverIt(when === 'before staging' ? {} : { snapshot: copy => { backup = copy; } });
    return backup;
  };

  test(`backup ${when}, restored before confirmation: the reward returns once`, async () => {
    const server = await makeServer(), wallet = newWallet();
    restore(await withBackup(options => unconfirmed(server, wallet, options), wallet), wallet);
    assert.equal(coins(wallet), 0);
    await deliver(server, wallet);
    await deliver(server, wallet);
    assert.equal(coins(wallet), 5000);
    assert.equal(await server.delivered(), true);
  });

  test(`backup ${when}, restored after confirmation: never credited again`, async () => {
    const server = await makeServer(), wallet = newWallet();
    restore(await withBackup(options => deliver(server, wallet, options), wallet), wallet);
    await deliver(server, wallet);
    assert.equal(coins(wallet), 0); // lost by the rollback, not duplicated
    const pending = read(wallet.file).settings.coinLedger.filter(e => e.pending);
    assert.equal(pending.length, when === 'before staging' ? 0 : 1); // a staged entry stays unspendable
  });
}

test('KNOWN LIMIT: coins exchanged for points before the restore are given again', async () => {
  const server = await makeServer(), wallet = newWallet(), backup = copyOf(wallet);
  await unconfirmed(server, wallet);
  spend(wallet, 3000); // exchanged: the server keeps the points
  restore(backup, wallet);
  await deliver(server, wallet);
  assert.equal(coins(wallet), 5000); // plus the value of 3000 already exchanged
});

test('KNOWN LIMIT: two copies of one wallet both receive an unconfirmed reward', async () => {
  const server = await makeServer(), wallet = newWallet(), secondPc = copyOf(wallet);
  await unconfirmed(server, wallet);
  await deliver(server, secondPc);
  await deliver(server, wallet);
  assert.equal(coins(wallet) + coins(secondPc), 10000);
});

test('KNOWN LIMIT: any backup refunds spent coins, even after confirmation', async () => {
  const server = await makeServer(), wallet = newWallet();
  await deliver(server, wallet);
  const backup = copyOf(wallet);
  spend(wallet, 3000);
  restore(backup, wallet);
  assert.equal(coins(wallet), 5000);
});
