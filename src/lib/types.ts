export type AppMode = 'Casual' | 'Smart' | 'Deep Focus';
export type Category = 'Productive' | 'Distracting' | 'Communication' | 'Media' | 'Neutral';
export type LimitAction = 'Warn' | 'Close' | 'Block';
export type LimitScope = 'Daily' | 'UntilDate';

export type AppLimit = {
  dailyMinutes: number;
  action: LimitAction;
  enabled: boolean;
  scope?: LimitScope;
  startedAt?: string;
  expiresAt?: string;
};

export type AppSettings = {
  dailyDistractionLimitMinutes: number;
  dailyFocusTargetMinutes: number;
  idleThresholdSeconds: number;
  mode: AppMode;
  notificationsEnabled: boolean;
  autostartEnabled: boolean;
  closeToTray: boolean;
  motivationalNudges: boolean;
  displayName: string;
  categoryOverrides: Record<string, Category>;
  appLimits: Record<string, AppLimit>;
  theme: string;
  purchasedThemes: string[];
  coins: number;
  ownedRewards: string[];
  equippedFrame: string;
  equippedEffect: string;
  deepFocusBlockedApps: string[];
  deepFocusAutoBlock: boolean;
};

export type SessionRecord = {
  app_name: string;
  exe: string;
  category: Category;
  started_at: string;
  ended_at: string;
  duration_secs: number;
};

export type FocusSession = {
  id: string;
  minutes: number;
  points: number;
  coins: number;
  completed_at: string;
  mode: AppMode;
};

export type WellbeingRecord = {
  id: string;
  completed_at: string;
  duration_secs: number;
  coins: number;
};

export type WalletOutboxItem = {
  transaction_id: string;
  transaction_type: 'pending_credit' | 'pending_debit' | 'pending_exchange';
  source_type: string;
  source_id: string;
  amount: number;
  created_at: string;
  metadata: Record<string, unknown>;
};

export type TrackerData = {
  sessions: SessionRecord[];
  focus_sessions: FocusSession[];
  wallet_outbox: WalletOutboxItem[];
  wallet_offline_allowance: number;
  wallet_owner_user_id: string | null;
  wallet_device_blocked_user_id: string | null;
  wallet_server_version: number | null;
  wellbeing_records: WellbeingRecord[];
  current_app: string | null;
  current_exe: string | null;
  current_category: Category | null;
  current_session_secs: number;
  tracking_paused: boolean;
  applied_activity_reward_grants: string[];
  applied_wallet_credit_transactions: string[];
  settings: AppSettings;
};

export type LeaderboardRow = {
  user_id: string;
  display_name: string;
  total_points: number;
  created_at: string;
  avatar_path?: string | null;
  avatar_url?: string | null;
  equipped_frame?: string | null;
  is_verified?: boolean;
  show_online_status?: boolean;
  last_seen_at?: string | null;
};

export type Reward = {
  id: string;
  name: string;
  description: string;
  price: number;
  kind: 'theme' | 'frame' | 'effect';
  accent: string;
};

export type RunningApp = { name: string; exe: string };
