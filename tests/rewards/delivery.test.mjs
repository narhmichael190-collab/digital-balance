// node --test tests/rewards/delivery.test.mjs   (Node 22.18 or newer)
// The server and wallets here are models; grants.test.sql and the Rust tests cover the real ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deliverGrants } from '../../src/lib/deliverGrants.ts';
import { challengeRewardId, withEpoch } from '../../src/lib/challengeRewardId.ts';

const grant = { grant_id: 'g', kind: 'season_finale', amount: 5000 };
function world() {
  const server = { owner: null, committed: false, delivered: false };
  const wallet = id => ({ id, coins: 0, entries: new Map() });
  let crashAt = null;
  const step = (name, work) => async () => {
    if (crashAt === `before ${name}`) { crashAt = null; throw new Error('crash'); }
    const result = work();
    if (crashAt === `after ${name}`) { crashAt = null; throw new Error('crash'); } // done, reply lost
    return result;
  };
  const run = w => deliverGrants({
    reserve: step('reserve', () => {
      if (server.delivered || (server.owner && server.owner !== w.id && server.committed)) return [];
      if (server.owner && server.owner !== w.id && !server.expired) return [];
      server.owner = w.id; server.expired = false; return [grant];
    }),
    stage: step('stage', () => { if (!w.entries.has('g')) w.entries.set('g', 'pending'); }),
    commit: step('commit', () => (server.owner === w.id ? (server.committed = true) : false)),
    release: step('release', () => { if (w.entries.get('g') === 'pending') { w.entries.set('g', 'released'); w.coins += 5000; } }),
    discard: step('discard', () => { if (w.entries.get('g') === 'pending') w.entries.delete('g'); }),
    confirm: step('confirm', () => { server.delivered = true; }),
  });
  return { server, wallet, run, crash: point => { crashAt = point; } };
}
const points = ['reserve', 'stage', 'commit', 'release', 'confirm'].flatMap(s => [`before ${s}`, `after ${s}`]);

for (const point of points) {
  test(`interrupted ${point}: the same wallet finishes with exactly 5000`, async () => {
    const { wallet, run, crash } = world(), a = wallet('a');
    crash(point);
    await assert.rejects(run(a));
    await run(a); await run(a);
    assert.equal(a.coins, 5000);
  });
  test(`interrupted ${point}: a replacement wallet never creates a second copy`, async () => {
    const { server, wallet, run, crash } = world(), a = wallet('a'), b = wallet('b');
    crash(point);
    await assert.rejects(run(a));
    const committed = server.committed;
    server.expired = true;
    await run(b);
    await run(a); // the old device comes back
    await run(b);
    assert.equal(a.coins + b.coins, 5000);
    assert.equal(b.coins, committed ? 0 : 5000);
  });
}

test('a repeated challenge claim reuses its ID until the rotation is reset', () => {
  const saved = new Map(), store = { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  let n = 0;
  const id = () => challengeRewardId(store, 'r', { cursor: 0 }, 'slot0:a:0', () => `e${++n}`);
  const first = id();
  assert.equal(id(), first);
  store.setItem('r', withEpoch(store, 'r', { cursor: 1 }));
  assert.equal(id(), first);
  saved.delete('r');
  assert.notEqual(id(), first);
});
