import { invoke } from '@tauri-apps/api/core';
import { supabase } from './supabase';
import { deliverGrants, type Grant } from './deliverGrants';
import type { TrackerData } from './types';

const ledger = (rewardId: string, kind: string, coins: number, step?: string) =>
  invoke<TrackerData>('credit_reward', { rewardId, kind, coins, step });

// Challenge rewards: local, added at once, never twice for the same ID.
export const creditCoins = (rewardId: string, kind: string, coins: number) => ledger(rewardId, kind, coins);

// The wallet ID is saved in the same file as the coins, so both survive or are lost together.
async function walletId() {
  const data = await ledger(`wallet:${crypto.randomUUID()}`, 'wallet', 0, 'wallet');
  const entries = (data.settings as unknown as { coinLedger: { id: string; kind: string }[] }).coinLedger;
  const wallet = entries.find(entry => entry.kind === 'wallet');
  if (!wallet) throw new Error('No wallet ID was saved.');
  return wallet.id.slice('wallet:'.length);
}

let running: Promise<number> | null = null;

// Never throws: anything unfinished is retried at launch, sign-in, reconnect and every 10 minutes.
export function deliverSeasonRewards(): Promise<number> {
  const client = supabase;
  if (!client) return Promise.resolve(0);
  running ??= (async () => {
    const { data: { session } } = await client.auth.getSession();
    if (!session) return 0;
    const wallet = await walletId();
    const call = async (name: string, args: object) => {
      const { data, error } = await client.rpc(name, args);
      if (error) throw error;
      return data as unknown;
    };
    const local = (step: string) => (grant: Grant) => ledger(`grant:${grant.grant_id}`, grant.kind, grant.amount, step);
    return deliverGrants({
      reserve: async () => ((await call('reserve_reward_grants', { p_device: wallet })) ?? []) as Grant[],
      stage: local('stage'),
      commit: async grantId => (await call('commit_reward_delivery', { p_grant: grantId, p_device: wallet })) === true,
      release: local('release'),
      discard: local('discard'),
      confirm: grantId => call('confirm_reward_delivery', { p_grant: grantId, p_device: wallet }),
    });
  })().catch(error => { console.warn('Reward delivery will be retried:', error); return 0; })
    .finally(() => { running = null; });
  return running;
}

supabase?.auth.onAuthStateChange(event => {
  if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') window.setTimeout(() => void deliverSeasonRewards(), 0);
});
window.addEventListener('online', () => void deliverSeasonRewards());
window.setInterval(() => void deliverSeasonRewards(), 10 * 60 * 1000);
