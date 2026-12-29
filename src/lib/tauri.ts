import { invoke } from '@tauri-apps/api/core';
import type { AppLimit, AppSettings, RunningApp, TrackerData } from './types';

export async function getTrackerData() { return invoke<TrackerData>('get_tracker_data'); }
export async function getRunningApps() { return invoke<RunningApp[]>('get_running_apps'); }
export async function getProtectionApps() { return invoke<RunningApp[]>('get_protection_apps'); }
export async function saveSettings(settings: AppSettings) { return invoke<TrackerData>('save_settings', { settings }); }
export async function applyActivityRewardGrant(grantId: string, coins: number) { return invoke<TrackerData>('apply_activity_reward_grant', { grantId, coins }); }
export async function applyChallengeReward(transactionId: string, challengeId: string, challengeType: string, amount: number, walletUserId: string | null) { return invoke<TrackerData>('apply_challenge_reward', { transactionId, challengeId, challengeType, amount, walletUserId }); }
export async function cancelPendingWalletExchange(transactionId: string) { return invoke<TrackerData>('cancel_pending_wallet_exchange', { transactionId }); }
export async function refundPendingWalletPurchase(transactionId: string) { return invoke<TrackerData>('refund_pending_wallet_purchase', { transactionId }); }
export async function queueBalanceCoinExchange(amount: number, transactionId: string) { return invoke<TrackerData>('queue_balance_coin_exchange', { amount, transactionId }); }
export async function acknowledgeWalletOutboxTransactions(transactionIds: string[]) { return invoke<TrackerData>('acknowledge_wallet_outbox_transactions', { transactionIds }); }
export async function setWalletDeviceBlocked(userId: string | null) { return invoke<TrackerData>('set_wallet_device_blocked', { userId }); }
export async function claimWalletOwner(userId: string) { return invoke<TrackerData>('claim_wallet_owner', { userId }); }
export async function applyServerWalletSnapshot(userId: string, balance: number, version: number, allowLegacyImport: boolean) { return invoke<TrackerData>('apply_server_wallet_snapshot', { userId, balance, version, allowLegacyImport }); }
export async function syncServerWalletInventory(userId: string, rewardIds: string[]) { return invoke<TrackerData>('sync_server_wallet_inventory', { userId, rewardIds }); }
export async function setWalletOfflineAllowance(amount: number) { return invoke<TrackerData>('set_wallet_offline_allowance', { amount }); }
export async function spendBalanceCoinsOffline(amount: number, transactionId: string, sourceType: string, sourceId: string, metadata: Record<string, unknown> = {}) { return invoke<TrackerData>('spend_balance_coins_offline', { amount, transactionId, sourceType, sourceId, metadata }); }
export async function saveCategory(exe: string, category: string) { return invoke<TrackerData>('save_category', { exe, category }); }
export async function setTrackingPaused(paused: boolean) { return invoke<TrackerData>('set_tracking_paused', { paused }); }
export async function completeFocusSession(minutes: number, mode: string, transactionId: string, walletUserId: string | null) { return invoke<{ points: number; coins: number; data: TrackerData }>('complete_focus_session', { minutes, mode, transactionId, walletUserId }); }
export async function setFocusProtection(active: boolean, blockedApps: string[], mode: string) { return invoke<TrackerData>('set_focus_protection', { active, blockedApps, mode }); }
export async function saveAppLimit(exe: string, limit: AppLimit) { return invoke<TrackerData>('save_app_limit', { exe, limit }); }
export async function removeAppLimit(exe: string) { return invoke<TrackerData>('remove_app_limit', { exe }); }
export async function purchaseReward(rewardId: string, transactionId = crypto.randomUUID()) { return invoke<TrackerData>('purchase_reward', { rewardId, transactionId }); }
export async function forceClosePolicyTarget(pid: number, exe: string) { return invoke<void>('force_close_policy_target', { pid, exe }); }
export async function closePolicyOverlay() { return invoke<void>('close_policy_overlay'); }
export async function equipReward(rewardId: string) { return invoke<TrackerData>('equip_reward', { rewardId }); }
export async function deleteLocalData() { return invoke<TrackerData>('delete_local_data'); }
export async function exportLocalData() { return invoke<string>('export_local_data'); }
export async function hideToTray() { return invoke<void>('hide_to_tray'); }
export async function quitApp() { return invoke<void>('quit_app'); }
