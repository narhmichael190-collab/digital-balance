import { invoke } from '@tauri-apps/api/core';
import { supabase } from './supabase';
import { deliverGrants, type Grant } from './deliverGrants';
import type { TrackerData } from './types';

export const creditCoins = (rewardId: string, kind: string, coins: number) =>
  invoke<TrackerData>('credit_reward', { rewardId, kind, coins });

function deviceId() {
  const key = 'liba-bilancia-device-id';
  let id = localStorage.getItem(key);
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(key, id); }
  return id;
}

let running: Promise<number> | null = null;

// Never throws: anything undelivered is retried at the next launch, sign-in or reconnect.
export function deliverSeasonRewards(): Promise<number> {
  const client = supabase;
  if (!client) return Promise.resolve(0);
  running ??= (async () => {
    const { data: { session } } = await client.auth.getSession();
    if (!session) return 0;
    const device = deviceId();
    return deliverGrants({
      reserve: async () => {
        const { data, error } = await client.rpc('reserve_reward_grants', { p_device: device });
        if (error) throw error;
        return (data ?? []) as Grant[];
      },
      commit: async grantId => {
        const { data, error } = await client.rpc('commit_reward_delivery', { p_grant: grantId, p_device: device });
        if (error) throw error;
        return data === true;
      },
      credit: grant => creditCoins(`grant:${grant.grant_id}`, grant.kind, grant.amount),
      confirm: async grantId => {
        const { error } = await client.rpc('confirm_reward_delivery', { p_grant: grantId, p_device: device });
        if (error) throw error;
      },
    });
  })().catch(error => { console.warn('Reward delivery will be retried:', error); return 0; })
    .finally(() => { running = null; });
  return running;
}

supabase?.auth.onAuthStateChange(event => {
  if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') window.setTimeout(() => void deliverSeasonRewards(), 0);
});
window.addEventListener('online', () => void deliverSeasonRewards());
