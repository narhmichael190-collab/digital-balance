import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { openUrl } from '@tauri-apps/plugin-opener';
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link';

const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || '');

export const supabaseConfigIssue = !url
  ? 'Missing VITE_SUPABASE_URL in .env'
  : !key
    ? 'Missing VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) in .env'
    : url.includes('YOUR_PROJECT')
      ? 'VITE_SUPABASE_URL still contains the example placeholder'
      : null;

export const supabaseConfigured = supabaseConfigIssue === null;
export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url, key, {
      auth: {
        flowType: 'pkce',
        detectSessionInUrl: false,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;


export type ServerWalletState = {
  account_balance: number;
  wallet_version: number;
  device_reserved_remaining: number;
};

export type LegacyWalletImportStatus = {
  imported: boolean;
  imported_at: string | null;
  imported_device_id: string | null;
  imported_amount: number | null;
  account_balance: number;
  wallet_version: number;
};

export type LegacyWalletImportResult = {
  applied: boolean;
  account_balance: number;
  wallet_version: number;
  imported_device_id: string;
  imported_amount: number;
};

const WALLET_DEVICE_STORAGE_KEY = 'liba-bilancia:activity-reward-device:v1';

export function getWalletDeviceId(): string {
  const existing = localStorage.getItem(WALLET_DEVICE_STORAGE_KEY);
  if (existing) return existing;
  const created = typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join('');
  localStorage.setItem(WALLET_DEVICE_STORAGE_KEY, created);
  return created;
}

export async function registerWalletDevice(deviceLabel = 'Liba Bilancia desktop'): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.rpc('wallet_register_device', {
    p_device_id: getWalletDeviceId(),
    p_device_label: deviceLabel.slice(0, 80),
  });
  if (error) throw error;
}

export async function getServerWalletState(): Promise<ServerWalletState> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('wallet_get_state', {
    p_device_id: getWalletDeviceId(),
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row.account_balance !== 'number' && typeof row.account_balance !== 'string') {
    throw new Error('The server returned an invalid wallet state.');
  }
  return {
    account_balance: Number(row.account_balance),
    wallet_version: Number(row.wallet_version),
    device_reserved_remaining: Number(row.device_reserved_remaining),
  };
}

export async function getLegacyWalletImportStatus(): Promise<LegacyWalletImportStatus | null> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('wallet_get_legacy_import_status', {
    p_device_id: getWalletDeviceId(),
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    imported: Boolean(row.imported),
    imported_at: row.imported_at ? String(row.imported_at) : null,
    imported_device_id: row.imported_device_id ? String(row.imported_device_id) : null,
    imported_amount: row.imported_amount == null ? null : Number(row.imported_amount),
    account_balance: Number(row.account_balance),
    wallet_version: Number(row.wallet_version),
  };
}

export async function importLegacyWalletBalance(amount: number, importId: string): Promise<LegacyWalletImportResult> {
  if (!supabase) throw new Error('Supabase is not configured.');
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 2_000_000_000) {
    throw new Error('The saved Balance Coin total is invalid.');
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(importId)) {
    throw new Error('Could not verify this wallet import. Please try again.');
  }
  const { data, error } = await supabase.rpc('wallet_import_legacy_balance', {
    p_device_id: getWalletDeviceId(),
    p_amount: amount,
    p_import_id: importId,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('The server did not return the wallet import result.');
  return {
    applied: Boolean(row.applied),
    account_balance: Number(row.account_balance),
    wallet_version: Number(row.wallet_version),
    imported_device_id: String(row.imported_device_id),
    imported_amount: Number(row.imported_amount),
  };
}

export async function syncDeliveredSeasonRewardGrants(): Promise<{
  credited_count: number;
  credited_coins: number;
  credited_points: number;
  account_balance: number;
  wallet_version: number;
}> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('wallet_sync_delivered_reward_grants_v2');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('The server did not return the season reward wallet sync result.');
  return {
    credited_count: Number(row.credited_count),
    credited_coins: Number(row.credited_coins),
    credited_points: Number(row.credited_points),
    account_balance: Number(row.account_balance),
    wallet_version: Number(row.wallet_version),
  };
}

export async function syncDeliveredActivityRewardCredits(): Promise<{ credited_count: number; account_balance: number; wallet_version: number }> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('wallet_sync_delivered_activity_rewards');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('The server did not return the activity reward wallet sync result.');
  return {
    credited_count: Number(row.credited_count),
    account_balance: Number(row.account_balance),
    wallet_version: Number(row.wallet_version),
  };
}

export async function reserveOfflineWalletAllowance(amount: number): Promise<ServerWalletState> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('wallet_reserve_offline_allowance', {
    p_device_id: getWalletDeviceId(),
    p_amount: amount,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('The server did not return the offline allowance.');
  return {
    account_balance: Number(row.account_balance),
    wallet_version: Number(row.wallet_version),
    device_reserved_remaining: Number(row.device_reserved_remaining),
  };
}

export async function applyOfflineWalletCredit(input: {
  transactionId: string;
  amount: number;
  sourceType: 'focus_session' | 'wellbeing_completion' | 'challenge_reward';
  sourceId: string;
  metadata?: Record<string, unknown>;
}): Promise<{ applied: boolean } & ServerWalletState> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('wallet_apply_offline_credit', {
    p_device_id: getWalletDeviceId(),
    p_transaction_id: input.transactionId,
    p_amount: input.amount,
    p_source_type: input.sourceType,
    p_source_id: input.sourceId,
    p_metadata: input.metadata ?? {},
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('The server did not return the offline credit result.');
  return {
    applied: Boolean(row.applied),
    account_balance: Number(row.account_balance),
    wallet_version: Number(row.wallet_version),
    device_reserved_remaining: Number(row.device_reserved_remaining),
  };
}

export async function applyOfflineWalletSpend(input: {
  transactionId: string;
  amount: number;
  sourceType: string;
  sourceId: string;
  metadata?: Record<string, unknown>;
}): Promise<{ applied: boolean; already_owned: boolean } & ServerWalletState> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('wallet_apply_offline_spend', {
    p_device_id: getWalletDeviceId(),
    p_transaction_id: input.transactionId,
    p_amount: input.amount,
    p_source_type: input.sourceType,
    p_source_id: input.sourceId,
    p_metadata: input.metadata ?? {},
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('The server did not return the offline spend result.');
  return {
    applied: Boolean(row.applied),
    already_owned: Boolean(row.already_owned),
    account_balance: Number(row.account_balance),
    wallet_version: Number(row.wallet_version),
    device_reserved_remaining: Number(row.device_reserved_remaining),
  };
}

export async function spendServerWalletOnline(input: {
  transactionId: string;
  amount: number;
  sourceType: string;
  sourceId: string;
  metadata?: Record<string, unknown>;
}): Promise<{ applied: boolean; already_owned: boolean; account_balance: number; wallet_version: number; unreserved_balance: number }> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('wallet_spend_online', {
    p_device_id: getWalletDeviceId(),
    p_transaction_id: input.transactionId,
    p_amount: input.amount,
    p_source_type: input.sourceType,
    p_source_id: input.sourceId,
    p_metadata: input.metadata ?? {},
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('The server did not return the online spend result.');
  return {
    applied: Boolean(row.applied),
    already_owned: Boolean(row.already_owned),
    account_balance: Number(row.account_balance),
    wallet_version: Number(row.wallet_version),
    unreserved_balance: Number(row.unreserved_balance ?? 0),
  };
}

const AUTH_REDIRECT_URL = 'digitalbalance://auth/callback';

export async function signInWithAzure() {
  if (!supabase) throw new Error('Supabase is not configured.');

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'azure',
    options: {
      redirectTo: AUTH_REDIRECT_URL,
      skipBrowserRedirect: true,
      scopes: 'email',
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (error) throw error;
  if (!data.url) {
    throw new Error('Microsoft sign-in did not return an authorization URL.');
  }

  await openUrl(data.url);
}
export async function signInWithEmailPassword(email: string, password: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) throw new Error('Enter your email and password.');
  const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
  if (error) throw error;
}

export async function signUpWithEmailPassword(email: string, password: string) {
  if (!supabase) throw new Error('Supabase is not configured.');

  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: AUTH_REDIRECT_URL,
    },
  });

  if (error) throw error;
  return data;
}
export async function resetPasswordForEmail(email: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const cleanEmail = email.trim();
  if (!cleanEmail) throw new Error('Enter your email first.');
  const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: AUTH_REDIRECT_URL,
  });
  if (error) throw error;
}

export async function changeEmailPassword(currentPassword: string, newPassword: string, email: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  if (!email) throw new Error('Your account email is unavailable.');
  if (currentPassword.length < 1) throw new Error('Enter your current password.');
  if (newPassword.length < 8) throw new Error('Use a password with at least 8 characters.');
  const { error: verifyError } = await supabase.auth.signInWithPassword({ email, password: currentPassword });
  if (verifyError) throw new Error('Your current password is incorrect.');
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
}

export async function updatePassword(password: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}

export async function signInWithGoogle() {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: AUTH_REDIRECT_URL, skipBrowserRedirect: true },
  });
  if (error) throw error;
  if (data.url) await openUrl(data.url);
}

async function consumeAuthUrl(rawUrl: string) {
  if (!supabase) return;
  const parsed = new URL(rawUrl);
  const code = parsed.searchParams.get('code');
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) console.error('OAuth exchange failed', error);
    return;
  }
  const hash = new URLSearchParams(parsed.hash.replace(/^#/, ''));
  const access_token = hash.get('access_token');
  const refresh_token = hash.get('refresh_token');
  if (access_token && refresh_token) {
    const { error } = await supabase.auth.setSession({ access_token, refresh_token });
    if (error) console.error('Session restore failed', error);
  }
}

export async function setupDeepLinkAuth() {
  if (!supabase) return () => undefined;
  try {
    const current = await getCurrent();
    for (const value of current ?? []) await consumeAuthUrl(value);
  } catch (error) {
    console.warn('Deep link startup check failed', error);
  }
  const unlisten = await onOpenUrl(async (urls) => {
    for (const value of urls) await consumeAuthUrl(value);
  });
  return unlisten;
}

export type Profile = {
  id: string;
  username: string;
  display_name: string;
  points?: number;
  streak?: number;
  created_at?: string;
  updated_at?: string;
  avatar_path?: string | null;
  avatar_url?: string | null;
  is_verified?: boolean;
  show_online_status?: boolean;
  last_seen_at?: string | null;
};

export async function ensureProfile(user: User) {
  if (!supabase) return;
  const { data: existing, error: readError } = await supabase
    .from('profiles')
    .select('id')
    .eq('id', user.id)
    .maybeSingle();
  if (readError) throw readError;
  if (existing) return;

  const displayName = user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || 'Liba Bilancia user';
  const { error } = await supabase.from('profiles').insert({
    id: user.id,
    username: `user_${user.id.replaceAll('-', '').slice(0, 8)}`,
    display_name: displayName,
    is_verified: Boolean(user.email_confirmed_at),
  });
  if (error) throw error;
}

async function signedAvatarUrl(path: string | null | undefined) {
  if (!supabase || !path) return null;
  const { data, error } = await supabase.storage
    .from('profile-pictures')
    .createSignedUrl(path, 60 * 60 * 24);
  if (error) throw error;
  return data?.signedUrl ?? null;
}

export async function getCurrentProfile(): Promise<Profile | null> {
  if (!supabase) return null;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('id, username, display_name, points, streak, created_at, updated_at, avatar_path, is_verified, show_online_status, last_seen_at')
    .eq('id', auth.user.id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { ...data, avatar_url: await signedAvatarUrl(data.avatar_path) } as Profile;
}

export async function uploadProfileAvatar(blob: Blob) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('You are not signed in.');
  if (blob.size > 5 * 1024 * 1024) throw new Error('That image is still too large. Please choose a smaller picture.');

  const path = `${auth.user.id}/avatar.webp`;
  const { error: uploadError } = await supabase.storage
    .from('profile-pictures')
    .upload(path, blob, {
      cacheControl: '86400',
      contentType: 'image/webp',
      upsert: true,
    });
  if (uploadError) throw uploadError;

  const { error: profileError } = await supabase
    .from('profiles')
    .update({ avatar_path: path, updated_at: new Date().toISOString() })
    .eq('id', auth.user.id);
  if (profileError) throw profileError;

  return await signedAvatarUrl(path);
}

export async function removeProfileAvatar() {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('You are not signed in.');
  const path = `${auth.user.id}/avatar.webp`;
  const { error: storageError } = await supabase.storage.from('profile-pictures').remove([path]);
  if (storageError) throw storageError;
  const { error: profileError } = await supabase
    .from('profiles')
    .update({ avatar_path: null, updated_at: new Date().toISOString() })
    .eq('id', auth.user.id);
  if (profileError) throw profileError;
}

export async function isUsernameAvailable(username: string) {
  if (!supabase) return false;
  const clean = username.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(clean)) return false;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return false;

  const { data, error } = await supabase
    .from('profiles')
    .select('id')
    .ilike('username', clean)
    .neq('id', auth.user.id)
    .limit(1);

  if (error) throw error;
  return (data?.length ?? 0) === 0;
}

export async function updateProfileUsername(username: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const clean = username.trim().toLowerCase();

  if (!/^[a-z0-9_]{3,20}$/.test(clean)) {
    throw new Error('Username must be 3–20 characters using lowercase letters, numbers, or underscores.');
  }

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('You are not signed in.');

  const { error } = await supabase
    .from('profiles')
    .update({
      username: clean,
      updated_at: new Date().toISOString(),
    })
    .eq('id', auth.user.id);

  if (error) {
    if (error.code === '23505') throw new Error('That username is already taken.');
    throw error;
  }
}


export const CURRENT_SEASON_ID = 'season-02-second-light';
export const CURRENT_SEASON_GOAL = 7000;
export const FIRST_LIGHT_SEASON_ID = 'season-01-first-light';
export const FIRST_LIGHT_GOAL = 6000;
export const CURRENT_SEASON_FINALE_COINS = 5000;

export type SeasonProgress = { points: number; rewardClaimed: boolean };
async function fetchSeasonProgressForId(seasonId: string): Promise<SeasonProgress> {
  if (!supabase) return { points: 0, rewardClaimed: false };
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) return { points: 0, rewardClaimed: false };
  const { data, error } = await supabase
    .from('season_progress')
    .select('season_points, reward_claimed')
    .eq('user_id', auth.user.id)
    .eq('season_id', seasonId)
    .maybeSingle();
  if (error) throw error;
  return {
    points: Number(data?.season_points ?? 0),
    rewardClaimed: Boolean(data?.reward_claimed),
  };
}

export async function fetchCurrentSeasonProgress(): Promise<SeasonProgress> {
  return fetchSeasonProgressForId(CURRENT_SEASON_ID);
}

export async function fetchFirstLightProgress(): Promise<SeasonProgress> {
  return fetchSeasonProgressForId(FIRST_LIGHT_SEASON_ID);
}

export async function claimCurrentSeasonReward(): Promise<{ claimed: boolean; alreadyClaimed: boolean; coins: number }> {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  // The 6,000-point milestone is permanently tied to Season 01, even after
  // Second Light becomes the active season.
  const { data, error } = await supabase.rpc('claim_season_reward_with_wallet', { p_season_id: FIRST_LIGHT_SEASON_ID });
  if (error) throw error;
  const result = (data ?? {}) as Record<string, unknown>;
  return {
    claimed: Boolean(result.claimed),
    alreadyClaimed: Boolean(result.already_claimed),
    coins: Number(result.coins ?? 0),
  };
}

export type ActivityRewardResult = { points: number; coins: number; claimed: boolean; alreadyClaimed: boolean; seasonPointsAwarded: boolean };
export async function syncActivityRewardSettings(dailyFocusTargetMinutes: number, timezone: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const target = Math.max(5, Math.min(600, Math.round(dailyFocusTargetMinutes)));
  const { error } = await supabase.rpc('sync_activity_reward_settings', {
    p_daily_focus_target_minutes: target,
    p_timezone: timezone || 'UTC',
  });
  if (error) throw error;
}

export async function setDailyFocusRewardTarget(dailyFocusTargetMinutes: number, timezone: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const target = Math.max(5, Math.min(600, Math.round(dailyFocusTargetMinutes)));
  const { error } = await supabase.rpc('set_daily_focus_reward_target', {
    p_daily_focus_target_minutes: target,
    p_timezone: timezone || 'UTC',
  });
  if (error) throw error;
}


export type ActivityRewardGrant = { grant_id: string; action: string; amount: number };

export type SeasonWalletRewardGrant = { grant_id: string; kind: string; amount: number; leaderboard_points: number };

export async function reserveSeasonWalletRewardGrants(deviceId: string): Promise<SeasonWalletRewardGrant[]> {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('reserve_reward_grants_with_points', { p_device: deviceId });
  if (error) throw error;
  return (Array.isArray(data) ? data : []).map((row: Record<string, unknown>) => ({
    grant_id: String(row.grant_id),
    kind: String(row.kind),
    amount: Number(row.amount),
    leaderboard_points: Number(row.leaderboard_points ?? 0),
  }));
}

export async function commitSeasonWalletRewardDelivery(grantId: string, deviceId: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('commit_reward_delivery', {
    p_grant: grantId,
    p_device: deviceId,
  });
  if (error) throw error;
  return data === true;
}

export async function confirmSeasonWalletRewardDelivery(grantId: string, deviceId: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('confirm_reward_delivery', {
    p_grant: grantId,
    p_device: deviceId,
  });
  if (error) throw error;
  return data === true;
}

export async function reserveActivityRewardGrants(deviceId: string): Promise<ActivityRewardGrant[]> {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('reserve_activity_reward_grants', { p_device: deviceId });
  if (error) throw error;
  return (Array.isArray(data) ? data : []) as ActivityRewardGrant[];
}

export async function commitActivityRewardDelivery(grantId: string, deviceId: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('commit_activity_reward_delivery', {
    p_grant: grantId, p_device: deviceId,
  });
  if (error) throw error;
  return data === true;
}

export async function confirmActivityRewardDelivery(grantId: string, deviceId: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('confirm_activity_reward_delivery', {
    p_grant: grantId, p_device: deviceId,
  });
  if (error) throw error;
  return data === true;
}

export type ActivityRewardNotification = { grant_id: string; action: string; points: number; coins: number; season_points_awarded: boolean };

export async function reserveActivityRewardNotifications(deviceId: string): Promise<ActivityRewardNotification[]> {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('reserve_activity_reward_notifications', { p_device: deviceId });
  if (error) throw error;
  return (Array.isArray(data) ? data : []).map((row: Record<string, unknown>) => ({
    grant_id: String(row.grant_id),
    action: String(row.action),
    points: Number(row.points ?? 0),
    coins: Number(row.coins ?? 0),
    season_points_awarded: row.season_points_awarded === true,
  }));
}

export async function markActivityRewardNotificationSent(grantId: string, deviceId: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('mark_activity_reward_notification_sent', {
    p_grant: grantId, p_device: deviceId,
  });
  if (error) throw error;
  return data === true;
}

export async function claimActivityReward(action: 'daily_checkin' | 'daily_focus_goal' | 'three_focus_sessions' | 'weekly_consistency'): Promise<ActivityRewardResult> {
  if (!supabase) return { points: 0, coins: 0, claimed: false, alreadyClaimed: false, seasonPointsAwarded: false };
  const { data, error } = await supabase.rpc('claim_activity_reward', { p_action: action });
  if (error) throw error;
  const row = (data ?? {}) as Record<string, unknown>;
  const result = {
    points: Number(row.points ?? 0),
    coins: Number(row.coins ?? 0),
    claimed: Boolean(row.claimed),
    alreadyClaimed: Boolean(row.already_claimed),
    seasonPointsAwarded: row.season_points_awarded === true,
  };
  return result;
}

export async function updateProfileEquippedFrame(frameId: string) {
  if (!supabase) return;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('You are not signed in.');
  const valid = /^frame:[a-z0-9-]+$/.test(frameId) ? frameId : 'frame:classic';
  const { error } = await supabase
    .from('profiles')
    .update({ equipped_frame: valid, updated_at: new Date().toISOString() })
    .eq('id', auth.user.id);
  if (error) throw error;
}

export async function setProfileOnlineStatus(enabled: boolean) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('You are not signed in.');
  const { error } = await supabase.rpc('set_profile_online_status', { p_enabled: enabled });
  if (error) throw error;
}

export async function exchangeBalanceCoinsForPoints(coins: number, exchangeId: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  if (!Number.isFinite(coins) || coins < 10 || coins > 3000 || coins % 10 !== 0) {
    throw new Error('Exchange Balance Coins in multiples of 10.');
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(exchangeId)) {
    throw new Error('Could not verify this exchange. Please try again.');
  }
  const args = { p_coins: Math.round(coins), p_exchange_id: exchangeId };
  let { data, error } = await supabase.rpc('exchange_balance_coins_for_points', args);
  // Retry once with the same ID so a lost response cannot create a second credit.
  if (error) ({ data, error } = await supabase.rpc('exchange_balance_coins_for_points', args));
  if (error) throw error;
  return Number(data ?? 0);
}
export async function updateProfileDisplayName(displayName: string) {
  if (!supabase) return;
  const clean = displayName.trim().slice(0, 28);
  if (!clean) throw new Error('Choose a display name first.');
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('You are not signed in.');
  const { error } = await supabase
    .from('profiles')
    .update({ display_name: clean, updated_at: new Date().toISOString() })
    .eq('id', auth.user.id);
  if (error) throw error;
}

export type LbptsRecipient = { user_id: string; username: string | null; display_name: string | null; avatar_path: string | null; is_verified: boolean };
export type LbptsTransfer = { id: string; sender_id: string; recipient_id: string; amount: number; status: 'pending'|'accepted'|'declined'|'cancelled'|'expired'; season_points_awarded: number; created_at: string; expires_at: string; sender_name?: string; recipient_name?: string };
export type LbptsTransferNotification = { id: string; transfer_id: string; event_type: string; title: string; body: string; created_at: string; read_at: string | null };

export async function searchLbptsRecipients(query: string): Promise<LbptsRecipient[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('search_lbpts_recipients', { p_query: query.trim() });
  if (error) throw error;
  return (data ?? []) as LbptsRecipient[];
}

export async function createLbptsTransfer(recipientId: string, amount: number): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('create_lbpts_transfer', { p_recipient: recipientId, p_amount: amount });
  if (error) throw error;
  return String(data);
}

export async function respondLbptsTransfer(transferId: string, accept: boolean) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('respond_lbpts_transfer', { p_transfer: transferId, p_accept: accept });
  if (error) throw error;
  return data?.[0] ?? null;
}

export async function cancelLbptsTransfer(transferId: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('cancel_lbpts_transfer', { p_transfer: transferId });
  if (error) throw error;
  return data === true;
}

export async function fetchLbptsTransfers(): Promise<LbptsTransfer[]> {
  if (!supabase) return [];
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return [];
  const { data, error } = await supabase
    .from('lbpts_transfers')
    .select('id,sender_id,recipient_id,amount,status,season_points_awarded,created_at,expires_at')
    .or('sender_id.eq.' + auth.user.id + ',recipient_id.eq.' + auth.user.id)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  const ids = [...new Set((data ?? []).flatMap(row => [row.sender_id, row.recipient_id]))];
  const { data: profiles, error: profileError } = await supabase
    .from('profiles').select('id,username,display_name').in('id', ids);
  if (profileError) throw profileError;
  const names = new Map((profiles ?? []).map(profile => [profile.id, profile.display_name || profile.username || 'Liba Bilancia user']));
  return (data ?? []).map(row => ({
    ...row,
    status: row.status as LbptsTransfer['status'],
    sender_name: names.get(row.sender_id) ?? 'Liba Bilancia user',
    recipient_name: names.get(row.recipient_id) ?? 'Liba Bilancia user',
  }));
}

export async function fetchLbptsTransferNotifications(): Promise<LbptsTransferNotification[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('get_lbpts_transfer_notifications');
  if (error) throw error;
  return (data ?? []) as LbptsTransferNotification[];
}

export async function markLbptsTransferNotificationRead(notificationId: string) {
  if (!supabase) return;
  const { error } = await supabase.from('lbpts_transfer_notifications')
    .update({ read_at: new Date().toISOString() }).eq('id', notificationId);
  if (error) throw error;
}

export async function fetchLeaderboard() {
  if (!supabase) return [];

  const primary = await supabase
    .from('profiles')
    .select('user_id:id, display_name, total_points:points, created_at, avatar_path, equipped_frame, is_verified, show_online_status, last_seen_at')
    .order('points', { ascending: false })
    .limit(50);

  let data = primary.data;
  let error = primary.error;

  if (error) {
    const fallback = await supabase
      .from('profiles')
      .select('user_id:id, display_name, total_points:points, created_at, avatar_path, is_verified, show_online_status, last_seen_at')
      .order('points', { ascending: false })
      .limit(50);

  // @ts-ignore -- intentional migration fallback: legacy profiles may not have equipped_frame yet.
    data = fallback.data;
    error = fallback.error;
  }

  if (error) throw error;

  return await Promise.all((data ?? []).map(async (row) => ({
    ...row,
    avatar_url: await signedAvatarUrl(row.avatar_path),
  })));
}
// Leaderboard points are awarded only from server-timed Focus sessions.
// Offline Focus remains available locally, but cannot mint leaderboard points.
export async function startVerifiedFocusSession(mode: 'Casual' | 'Smart' | 'Deep Focus', plannedMinutes: number) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const safeMode = mode === 'Casual' || mode === 'Deep Focus' ? mode : 'Smart';
  const safeMinutes = Math.max(5, Math.min(480, Math.round(plannedMinutes)));
  const { data, error } = await supabase.rpc('start_verified_focus_session', {
    p_mode: safeMode,
    p_planned_minutes: safeMinutes,
  });
  if (error) throw error;
  if (typeof data !== 'string' || !data) throw new Error('The server did not create a verified Focus session.');
  return data;
}

export async function heartbeatVerifiedFocusSession(sessionId: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('heartbeat_verified_focus_session', { p_session_id: sessionId });
  if (error) throw error;
  return data === true;
}

export async function pauseVerifiedFocusSession(sessionId: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('pause_verified_focus_session', { p_session_id: sessionId });
  if (error) throw error;
  return data === true;
}

export async function resumeVerifiedFocusSession(sessionId: string): Promise<{ resumed: boolean; remainingSeconds: number | null }> {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('resume_verified_focus_session_with_time', { p_session_id: sessionId });
  if (error) throw error;
  const result = (data ?? {}) as Record<string, unknown>;
  return {
    resumed: result.resumed === true,
    remainingSeconds: typeof result.remaining_seconds === 'number'
      ? Math.max(0, Math.floor(result.remaining_seconds))
      : null,
  };
}

export async function completeVerifiedFocusSession(sessionId: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('complete_verified_focus_session', { p_session_id: sessionId });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function cancelVerifiedFocusSession(sessionId: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('cancel_verified_focus_session', { p_session_id: sessionId });
  if (error) throw error;
  return data === true;
}


export type FeedbackCategory = 'bug' | 'concern' | 'suggestion' | 'general';

export type FeedbackAttachment = { filename: string; contentType: string; contentBase64: string };

export async function submitFeedback(category: FeedbackCategory, message: string, attachments: FeedbackAttachment[] = []) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const clean = message.trim();
  if (clean.length < 5) throw new Error('Please write a little more so the feedback is useful.');
  if (clean.length > 2000) throw new Error('Feedback must be 2000 characters or fewer.');
  const allowed: FeedbackCategory[] = ['bug', 'concern', 'suggestion', 'general'];
  if (!allowed.includes(category)) throw new Error('Choose a valid feedback type.');

  if (attachments.length > 2) throw new Error('You can attach up to two images.');
  const { data, error } = await supabase.functions.invoke('submit-feedback', {
    body: { category, message: clean, attachments },
  });

  if (error) throw error;
  if (!data?.ok) throw new Error('Feedback could not be submitted.');
  return data;
}

export type WalletPurchaseInventoryItem = {
  source_type: string;
  source_id: string;
  purchase_scope: string;
  price: number;
  purchased_at: string;
};

export async function getWalletPurchaseInventory(): Promise<WalletPurchaseInventoryItem[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('wallet_get_purchase_inventory', {
    p_device_id: getWalletDeviceId(),
  });
  if (error) throw error;
  if (!Array.isArray(data)) return [];
  return data.map((row: Record<string, unknown>) => ({
    source_type: String(row.source_type ?? ''),
    source_id: String(row.source_id ?? ''),
    purchase_scope: String(row.purchase_scope ?? ''),
    price: Number(row.price ?? 0),
    purchased_at: String(row.purchased_at ?? ''),
  }));
}


export type ChallengePointClaimResult = {
  eligible: boolean;
  claimed: boolean;
  alreadyClaimed: boolean;
  points: number;
  seasonPointsAwarded: boolean;
};

export async function claimChallengePoints(challengeType: string): Promise<ChallengePointClaimResult> {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error('Sign in to claim leaderboard points.');
  const { data, error } = await supabase.rpc('claim_challenge_points', {
    p_challenge_type: challengeType,
  });
  if (error) throw error;
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    eligible: row.eligible === true,
    claimed: row.claimed === true,
    alreadyClaimed: row.already_claimed === true,
    points: Number(row.points ?? 0),
    seasonPointsAwarded: row.season_points_awarded === true,
  };
}

export type WellbeingPointResult = {
  completed: boolean;
  alreadyCompleted: boolean;
  points: number;
  remainingSeconds: number;
  seasonPointsAwarded: boolean;
};

export async function startWellbeingPointSession(activityId: string): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('start_wellbeing_point_session', {
    p_activity_id: activityId,
  });
  if (error) throw error;
  if (typeof data !== 'string' || !data) throw new Error('The server did not create a wellbeing session.');
  return data;
}

export async function pauseWellbeingPointSession(sessionId: string): Promise<boolean> {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('pause_wellbeing_point_session', { p_session_id: sessionId });
  if (error) throw error;
  return data === true;
}

export async function resumeWellbeingPointSession(sessionId: string): Promise<boolean> {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('resume_wellbeing_point_session', { p_session_id: sessionId });
  if (error) throw error;
  return data === true;
}

export async function cancelWellbeingPointSession(sessionId: string): Promise<boolean> {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('cancel_wellbeing_point_session', { p_session_id: sessionId });
  if (error) throw error;
  return data === true;
}

export async function completeWellbeingPointSession(sessionId: string): Promise<WellbeingPointResult> {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('complete_wellbeing_point_session', { p_session_id: sessionId });
  if (error) throw error;
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    completed: row.completed === true,
    alreadyCompleted: row.already_completed === true,
    points: Number(row.points ?? 0),
    remainingSeconds: Number(row.remaining_seconds ?? 0),
    seasonPointsAwarded: row.season_points_awarded === true,
  };
}
