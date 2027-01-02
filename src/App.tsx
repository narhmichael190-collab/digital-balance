import { Component, useEffect, useMemo, useRef, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { CSSProperties, ErrorInfo, ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { getVersion } from '@tauri-apps/api/app';
import { clearDiagnostics, getDiagnosticReport, recordDiagnosticEvent, reportDiagnostic, setDiagnosticContext } from './lib/diagnostics';
import WellbeingVisual from './components/WellbeingVisual';
import SeasonWrapped from './components/SeasonWrapped';
import { resolveResource } from '@tauri-apps/api/path';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import { check, type Update } from '@tauri-apps/plugin-updater';
import {
  startVerifiedFocusSession,
  heartbeatVerifiedFocusSession,
  pauseVerifiedFocusSession,
  resumeVerifiedFocusSession,
  completeVerifiedFocusSession,
  cancelVerifiedFocusSession,
  claimActivityReward,
  claimChallengePoints,
  startWellbeingPointSession,
  pauseWellbeingPointSession,
  resumeWellbeingPointSession,
  cancelWellbeingPointSession,
  completeWellbeingPointSession,
  syncActivityRewardSettings,
  setDailyFocusRewardTarget,
  reserveActivityRewardGrants,
  reserveSeasonWalletRewardGrants,
  commitSeasonWalletRewardDelivery,
  confirmSeasonWalletRewardDelivery,
  commitActivityRewardDelivery,
  confirmActivityRewardDelivery,
  reserveActivityRewardNotifications,
  markActivityRewardNotificationSent,
  ensureProfile,
  getCurrentProfile,
  isUsernameAvailable,
  updateProfileUsername,
  fetchLeaderboard,
  searchLbptsRecipients,
  createLbptsTransfer,
  respondLbptsTransfer,
  cancelLbptsTransfer,
  fetchLbptsTransfers,
  fetchLbptsTransferNotifications,
  markLbptsTransferNotificationRead,
  setupDeepLinkAuth,
  signInWithGoogle,
  signInWithAzure,
  signInWithEmailPassword,
  signUpWithEmailPassword,
  resetPasswordForEmail,
  updatePassword,
  changeEmailPassword,
  supabase,
  supabaseConfigured,
  supabaseConfigIssue,
  updateProfileDisplayName,
  setProfileOnlineStatus,
  uploadProfileAvatar,
  removeProfileAvatar,
  submitFeedback,
  fetchCurrentSeasonProgress,
  fetchFirstLightProgress,
  FIRST_LIGHT_GOAL,
  CURRENT_SEASON_GOAL,
  CURRENT_SEASON_FINALE_COINS,
  claimCurrentSeasonReward,
  exchangeBalanceCoinsForPoints,
  getWalletDeviceId,
  getLegacyWalletImportStatus,
  importLegacyWalletBalance,
  registerWalletDevice,
  getServerWalletState,
  getWalletPurchaseInventory,
  reserveOfflineWalletAllowance,
  applyOfflineWalletSpend,
  applyOfflineWalletCredit,
  syncDeliveredActivityRewardCredits,
  syncDeliveredSeasonRewardGrants,
  updateProfileEquippedFrame,
} from './lib/supabase';
import {
  completeFocusSession,
  applyActivityRewardGrant,
  acknowledgeWalletOutboxTransactions,
  applyChallengeReward,
  queueBalanceCoinExchange,
  cancelPendingWalletExchange,
  refundPendingWalletPurchase,
  claimWalletOwner,
  setWalletDeviceBlocked,
  applyServerWalletSnapshot,
  syncServerWalletInventory,
  setWalletOfflineAllowance,
  spendBalanceCoinsOffline,
  deleteLocalData,
  equipReward,
  exportLocalData,
  getTrackerData,
  getRunningApps,
  hideToTray,
  quitApp,
  purchaseReward,
  removeAppLimit,
  saveAppLimit,
  saveSettings,
  setFocusProtection,
  setTrackingPaused,
} from './lib/tauri';
import type { AppLimit, AppMode, AppSettings, Category, LeaderboardRow, LimitAction, LimitScope, Reward, TrackerData } from './lib/types';
import { PROFILE_MILESTONES, getCurrentProfileMilestone, getNextProfileMilestone, getProfileMilestones, type ProfileMilestone } from './lib/progression';

type PendingFocusRewardAction = 'daily_checkin' | 'daily_focus_goal' | 'three_focus_sessions' | 'weekly_consistency';
type PendingFocusRewardClaim = { action: PendingFocusRewardAction; periodKey: string };
const PENDING_FOCUS_REWARDS_KEY = 'liba-bilancia:pending-focus-rewards:v1';

const PENDING_CHALLENGE_POINTS_KEY = 'liba-bilancia:pending-challenge-points:v1';

const PENDING_WELLBEING_POINTS_KEY = 'liba-bilancia:pending-wellbeing-points:v1';
function queuePendingWellbeingPointCompletion(userId: string, sessionId: string) {
  try {
    const key = PENDING_WELLBEING_POINTS_KEY + ':' + userId;
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    const pending = Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : [];
    if (!pending.includes(sessionId)) pending.push(sessionId);
    localStorage.setItem(key, JSON.stringify(pending));
  } catch (error) {
    console.warn('Could not save pending wellbeing point completion:', error);
  }
}

type PendingChallengePointClaim = { challengeType: string; periodKey: string };
const WEEKLY_CHALLENGE_TYPES = new Set([
  'five-days-week','three-sessions-week','five-sessions-week','one-eighty-minutes-week','ten-sessions-week'
]);
function challengePointPeriodKey(challengeType: string, now = new Date()) {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (WEEKLY_CHALLENGE_TYPES.has(challengeType)) {
    const day = date.getDay();
    date.setDate(date.getDate() + (day === 0 ? -6 : 1 - day));
  }
  return String(date.getFullYear()) + '-' + String(date.getMonth()+1).padStart(2,'0') + '-' + String(date.getDate()).padStart(2,'0');
}
function pendingChallengePointsStorageKey(userId: string) {
  return PENDING_CHALLENGE_POINTS_KEY + ':' + userId;
}
function queuePendingChallengePointClaim(userId: string, challengeType: string) {
  try {
    const key = pendingChallengePointsStorageKey(userId);
    const parsed = JSON.parse(localStorage.getItem(key) ?? '[]') as PendingChallengePointClaim[];
    const pending = Array.isArray(parsed) ? parsed.filter(item =>
      item && typeof item.challengeType === 'string' && typeof item.periodKey === 'string'
    ) : [];
    const periodKey = challengePointPeriodKey(challengeType);
    if (!pending.some(item => item.challengeType === challengeType && item.periodKey === periodKey)) {
      pending.push({ challengeType, periodKey });
    }
    localStorage.setItem(key, JSON.stringify(pending));
  } catch (error) {
    console.warn('Could not save pending challenge point claim:', error);
  }
}


function focusRewardPeriodKey(action: PendingFocusRewardAction, now = new Date()) {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (action === 'weekly_consistency') {
    const day = date.getDay();
    date.setDate(date.getDate() + (day === 0 ? -6 : 1 - day));
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function readPendingFocusRewardClaims(userId: string): PendingFocusRewardClaim[] {
  try {
    const raw = localStorage.getItem(`${PENDING_FOCUS_REWARDS_KEY}:${userId}`);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter((value): value is PendingFocusRewardClaim =>
      Boolean(value) &&
      typeof value === 'object' &&
      ((value as PendingFocusRewardClaim).action === 'daily_checkin' ||
        (value as PendingFocusRewardClaim).action === 'daily_focus_goal' ||
        (value as PendingFocusRewardClaim).action === 'three_focus_sessions' ||
        (value as PendingFocusRewardClaim).action === 'weekly_consistency') &&
      typeof (value as PendingFocusRewardClaim).periodKey === 'string'
    );
    const current = valid.filter(item => item.periodKey === focusRewardPeriodKey(item.action));
    return current.filter((item, index) =>
      current.findIndex(other => other.action === item.action && other.periodKey === item.periodKey) === index
    );
  } catch {
    return [];
  }
}

function savePendingFocusRewardClaims(userId: string, claims: PendingFocusRewardClaim[]) {
  try {
    const key = `${PENDING_FOCUS_REWARDS_KEY}:${userId}`;
    if (claims.length) localStorage.setItem(key, JSON.stringify(claims));
    else localStorage.removeItem(key);
  } catch (error) {
    console.warn('Could not persist pending Focus reward claims:', error);
  }
}

function queuePendingFocusRewardAction(userId: string, action: PendingFocusRewardAction) {
  const pending = readPendingFocusRewardClaims(userId);
  if (pending.some(item => item.action === action && item.periodKey === focusRewardPeriodKey(action))) return;
  savePendingFocusRewardClaims(userId, [...pending, { action, periodKey: focusRewardPeriodKey(action) }]);
}

const PENDING_DAILY_FOCUS_TARGET_KEY = 'liba-bilancia:pending-explicit-daily-focus-target:v1';
type PendingDailyFocusTarget = { target: number; timezone: string; localDate: string };
function pendingDailyFocusTargetStorageKey(userId: string) {
  return `${PENDING_DAILY_FOCUS_TARGET_KEY}:${userId}`;
}
function readPendingDailyFocusTarget(userId: string): PendingDailyFocusTarget | null {
  try {
    const raw = localStorage.getItem(pendingDailyFocusTargetStorageKey(userId));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PendingDailyFocusTarget>;
    if (typeof value.target !== 'number' || !Number.isFinite(value.target) ||
        value.target < 5 || value.target > 600 ||
        typeof value.timezone !== 'string' || !value.timezone ||
        typeof value.localDate !== 'string') return null;
    return value as PendingDailyFocusTarget;
  } catch {
    return null;
  }
}
function queuePendingDailyFocusTarget(userId: string, target: number, timezone: string) {
  const key = pendingDailyFocusTargetStorageKey(userId);
  // Preserve the first explicit change of the day if multiple edits happen offline.
  if (localStorage.getItem(key)) return;
  const now = new Date();
  const localDate = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
  localStorage.setItem(key, JSON.stringify({ target, timezone, localDate } satisfies PendingDailyFocusTarget));
}
function clearPendingDailyFocusTarget(userId: string) {
  try { localStorage.removeItem(pendingDailyFocusTargetStorageKey(userId)); } catch {}
}

function getActivityRewardDeviceId() {
  return getWalletDeviceId();
}
const modes: AppMode[] = ['Casual', 'Smart', 'Deep Focus'];

const appIconCache = new Map<string, string>();
const appIconMisses = new Set<string>();
const appIconRequests = new Map<string, Promise<string | null>>();

// Vite bundles these SVGs into the app. They are available immediately and
// continue working with no internet connection.
const bundledAppIcons = import.meta.glob('./assets/app-icons/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

const APP_BRAND_SLUGS: Record<string, string> = {
  msedge: 'microsoftedge', edge: 'microsoftedge', 'microsoft edge': 'microsoftedge', brave: 'brave', 'brave browser': 'brave', opera: 'opera', dropbox: 'dropbox',
  chrome: 'googlechrome', 'google chrome': 'googlechrome',
  firefox: 'firefoxbrowser', 'mozilla firefox': 'firefoxbrowser',
  discord: 'discord', spotify: 'spotify', steam: 'steam', steamwebhelper: 'steam',
  telegram: 'telegram', whatsapp: 'whatsapp', vlc: 'vlcmediaplayer', 'vlc media player': 'vlcmediaplayer',
  code: 'visualstudiocode', vscode: 'visualstudiocode', 'visual studio code': 'visualstudiocode',
  notion: 'notion', obsidian: 'obsidian', zoom: 'zoom', zoomworkplace: 'zoom', 'zoom workplace': 'zoom',
  robloxplayerbeta: 'roblox', roblox: 'roblox',
  minecraftlauncher: 'minecraft', minecraft: 'minecraft',
  epicgameslauncher: 'epicgames', 'epic games launcher': 'epicgames',
  'battle.net': 'battledotnet', 'battle net': 'battledotnet', battlenet: 'battledotnet', 'battle.net launcher': 'battledotnet',
  galaxyclient: 'gogdotcom', 'gog galaxy': 'gogdotcom',
  teams: 'microsoftteams', msteams: 'microsoftteams', 'ms teams': 'microsoftteams', 'microsoft teams': 'microsoftteams',
  outlook: 'microsoftoutlook', outlooknew: 'microsoftoutlook', olk: 'microsoftoutlook',
  winword: 'microsoftword', word: 'microsoftword', excel: 'microsoftexcel',
  powerpnt: 'microsoftpowerpoint', powerpoint: 'microsoftpowerpoint',
  onenote: 'microsoftonenote', onedrive: 'onedrive', 'one drive': 'onedrive', 'microsoft onedrive': 'onedrive', googledrivefs: 'googledrive',
  youtube: 'youtube', twitch: 'twitch', reddit: 'reddit', instagram: 'instagram',
  tiktok: 'tiktok', netflix: 'netflix', slack: 'slack', github: 'github', gitlab: 'gitlab',
  figma: 'figma', postman: 'postman', blender: 'blender', obs64: 'obsstudio', obs: 'obsstudio',
  canva: 'canva', photoshop: 'adobephotoshop', illustrator: 'adobeillustrator',
  premiere: 'adobepremierepro', premierepro: 'adobepremierepro',
  python: 'python', pythonw: 'python', fsquirt: 'bluetooth',
  'bluetooth file transfer': 'bluetooth',
  chatgpt: 'chatgpt', 'chat gpt': 'chatgpt', openai: 'chatgpt', 'openai chatgpt': 'chatgpt',
  gmail: 'gmail', 'google mail': 'gmail', 'gmail desktop': 'gmail', googlemeet: 'googlemeet', 'google meet': 'googlemeet', googlecalendar: 'googlecalendar', 'google calendar': 'googlecalendar', googledrive: 'googledrive', 'google drive': 'googledrive', googledocs: 'googledocs', 'google docs': 'googledocs', googlesheets: 'googlesheets', 'google sheets': 'googlesheets', googleslides: 'googleslides', 'google slides': 'googleslides',
  
};

function normalizeAppIdentity(value: string) {
  return value.toLowerCase()
    .replace(/\.exe$/i, '')
    .replace(/[®™]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function getAppBrandSlug(exe: string, name: string) {
  const candidates = [exe, name].map(normalizeAppIdentity);
  for (const candidate of candidates) {
    const compact = candidate.replace(/\s/g, '');
    const match = APP_BRAND_SLUGS[candidate] || APP_BRAND_SLUGS[compact];
    if (match) return match;
    const prefixAlias = Object.keys(APP_BRAND_SLUGS)
      .map(alias => [normalizeAppIdentity(alias), APP_BRAND_SLUGS[alias]] as const)
      .sort((a, b) => b[0].length - a[0].length)
      .find(([alias]) => alias && candidate.startsWith(alias + ' '));
    if (prefixAlias) return prefixAlias[1];
  }
  return null;
}

function AppIcon({exe,name,className='app-icon'}:{exe:string;name:string;className?:string}) {
  const key = exe.toLowerCase();
  const brandSlug = getAppBrandSlug(exe, name);
  const bundledBrandSvg = brandSlug
    ? bundledAppIcons[`./assets/app-icons/${brandSlug}.svg`] ?? null
    : null;
  const bundledBrandIcon = bundledBrandSvg
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(bundledBrandSvg)}`
    : null;
  const [icon, setIcon] = useState<string | null>(() =>
    bundledBrandIcon ?? appIconCache.get(key) ?? null
  );
  const [source, setSource] = useState<'loading'|'native'|'brand'|'fallback'>(() =>
    bundledBrandIcon ? 'brand' : appIconCache.has(key) ? 'native' : 'loading'
  );

  useEffect(() => {
    let alive = true;

    // Brand assets are local package files: render them before asking Windows
    // to inspect a process or executable. No network request is ever needed.
    if (bundledBrandIcon) {
      setIcon(bundledBrandIcon);
      setSource('brand');
      return () => { alive = false; };
    }

    const cached = appIconCache.get(key);
    if (cached) {
      setIcon(cached);
      setSource('native');
      return () => { alive = false; };
    }
    if (appIconMisses.has(key)) {
      setIcon(null);
      setSource('fallback');
      return () => { alive = false; };
    }

    setIcon(null);
    setSource('loading');

    let request = appIconRequests.get(key);
    if (!request) {
      request = invoke<string | null>('get_app_icon', { exe })
        .then(value => {
          const src = value ? `data:image/png;base64,${value}` : null;
          if (src) appIconCache.set(key, src);
          else appIconMisses.add(key);
          return src;
        })
        .catch(() => {
          appIconMisses.add(key);
          return null;
        })
        .finally(() => { appIconRequests.delete(key); });
      appIconRequests.set(key, request);
    }

    void request.then(value => {
      if (!alive) return;
      setIcon(value);
      setSource(value ? 'native' : 'fallback');
    });

    return () => { alive = false; };
  }, [key, exe, bundledBrandIcon]);

  const handleNativeError = () => {
    appIconCache.delete(key);
    appIconMisses.add(key);
    setIcon(null);
    setSource('fallback');
  };

  return (
    <span className={className} data-icon-source={source}>
      {icon && source !== 'fallback'
        ? <img src={icon} alt="" draggable={false} onError={handleNativeError} />
        : <span className="app-icon-fallback">{(name || exe).trim().slice(0, 1).toUpperCase()}</span>}
    </span>
  );
}

type FocusAlarmDefinition = {
  id: string;
  name: string;
  description: string;
  price: number;
  soundFile: string;
  previewPath: string;
  glyph: string;
};

const FOCUS_ALARMS: FocusAlarmDefinition[] = [
  {
    id: "focus-alarm:aurora-rise",
    name: "Aurora Rise",
    description: "Liba's standard Focus completion alarm.",
    price: 250,
    soundFile: "resources/focus-alarms/aurora-rise.wav",
    previewPath: "/focus-alarms/aurora-rise.wav",
    glyph: "◌"
  },
  {
    id: "focus-alarm:aurora",
    name: "Aurora",
    description: "Focus completion alarm — Aurora.",
    price: 200,
    soundFile: "resources/focus-alarms/aurora.wav",
    previewPath: "/focus-alarms/aurora.wav",
    glyph: "⌁"
  },
  {
    id: "focus-alarm:calm-steps",
    name: "Calm Steps",
    description: "Focus completion alarm — Calm Steps.",
    price: 250,
    soundFile: "resources/focus-alarms/calm-steps.wav",
    previewPath: "/focus-alarms/calm-steps.wav",
    glyph: "✦"
  },
  {
    id: "focus-alarm:deep-chime",
    name: "Deep Chime",
    description: "Focus completion alarm — Deep Chime.",
    price: 250,
    soundFile: "resources/focus-alarms/deep-chime.wav",
    previewPath: "/focus-alarms/deep-chime.wav",
    glyph: "◈"
  },
  {
    id: "focus-alarm:default",
    name: "Default",
    description: "Focus completion alarm — Default.",
    price: 0,
    soundFile: "resources/focus-alarms/default.wav",
    previewPath: "/focus-alarms/default.wav",
    glyph: "✧"
  },
  {
    id: "focus-alarm:digital-chime",
    name: "Digital Chime",
    description: "Focus completion alarm — Digital Chime.",
    price: 150,
    soundFile: "resources/focus-alarms/digital-chime.wav",
    previewPath: "/focus-alarms/digital-chime.wav",
    glyph: "◍"
  },
  {
    id: "focus-alarm:double-bell",
    name: "Double Bell",
    description: "Focus completion alarm — Double Bell.",
    price: 350,
    soundFile: "resources/focus-alarms/double-bell.wav",
    previewPath: "/focus-alarms/double-bell.wav",
    glyph: "◇"
  },
  {
    id: "focus-alarm:focus-tone",
    name: "Focus Tone",
    description: "Focus completion alarm — Focus Tone.",
    price: 350,
    soundFile: "resources/focus-alarms/focus-tone.wav",
    previewPath: "/focus-alarms/focus-tone.wav",
    glyph: "✺"
  },
  {
    id: "focus-alarm:gentle-pulse",
    name: "Gentle Pulse",
    description: "Focus completion alarm — Gentle Pulse.",
    price: 350,
    soundFile: "resources/focus-alarms/gentle-pulse.wav",
    previewPath: "/focus-alarms/gentle-pulse.wav",
    glyph: "❖"
  },
  {
    id: "focus-alarm:glass-tick",
    name: "Glass Tick",
    description: "Focus completion alarm — Glass Tick.",
    price: 500,
    soundFile: "resources/focus-alarms/glass-tick.wav",
    previewPath: "/focus-alarms/glass-tick.wav",
    glyph: "◉"
  },
  {
    id: "focus-alarm:horizon-bell",
    name: "Horizon Bell",
    description: "Focus completion alarm — Horizon Bell.",
    price: 500,
    soundFile: "resources/focus-alarms/horizon-bell.wav",
    previewPath: "/focus-alarms/horizon-bell.wav",
    glyph: "◌"
  },
  {
    id: "focus-alarm:morning-glow",
    name: "Morning Glow",
    description: "Focus completion alarm — Morning Glow.",
    price: 500,
    soundFile: "resources/focus-alarms/morning-glow.wav",
    previewPath: "/focus-alarms/morning-glow.wav",
    glyph: "⌁"
  },
  {
    id: "focus-alarm:orbit-chime",
    name: "Orbit Chime",
    description: "Focus completion alarm — Orbit Chime.",
    price: 500,
    soundFile: "resources/focus-alarms/orbit-chime.wav",
    previewPath: "/focus-alarms/orbit-chime.wav",
    glyph: "✦"
  },
  {
    id: "focus-alarm:quiet-echo",
    name: "Quiet Echo",
    description: "Focus completion alarm — Quiet Echo.",
    price: 700,
    soundFile: "resources/focus-alarms/quiet-echo.wav",
    previewPath: "/focus-alarms/quiet-echo.wav",
    glyph: "◈"
  },
  {
    id: "focus-alarm:silver-bell",
    name: "Silver Bell",
    description: "Focus completion alarm — Silver Bell.",
    price: 700,
    soundFile: "resources/focus-alarms/silver-bell.wav",
    previewPath: "/focus-alarms/silver-bell.wav",
    glyph: "✧"
  },
  {
    id: "focus-alarm:soft-bell",
    name: "Soft Bell",
    description: "Focus completion alarm — Soft Bell.",
    price: 100,
    soundFile: "resources/focus-alarms/soft-bell.wav",
    previewPath: "/focus-alarms/soft-bell.wav",
    glyph: "◍"
  },
  {
    id: "focus-alarm:soft-triple",
    name: "Soft Triple",
    description: "Focus completion alarm — Soft Triple.",
    price: 700,
    soundFile: "resources/focus-alarms/soft-triple.wav",
    previewPath: "/focus-alarms/soft-triple.wav",
    glyph: "◇"
  },
  {
    id: "focus-alarm:starlight",
    name: "Starlight",
    description: "Focus completion alarm — Starlight.",
    price: 900,
    soundFile: "resources/focus-alarms/starlight.wav",
    previewPath: "/focus-alarms/starlight.wav",
    glyph: "✺"
  },
  {
    id: "focus-alarm:velvet-bloom",
    name: "Velvet Bloom",
    description: "Focus completion alarm — Velvet Bloom.",
    price: 900,
    soundFile: "resources/focus-alarms/velvet-bloom.wav",
    previewPath: "/focus-alarms/velvet-bloom.wav",
    glyph: "❖"
  },
  {
    id: "focus-alarm:warm-pulse",
    name: "Warm Pulse",
    description: "Focus completion alarm — Warm Pulse.",
    price: 900,
    soundFile: "resources/focus-alarms/warm-pulse.wav",
    previewPath: "/focus-alarms/warm-pulse.wav",
    glyph: "◉"
  },
  {
    id: "focus-alarm:zen-gong",
    name: "Zen Gong",
    description: "Focus completion alarm — Zen Gong.",
    price: 900,
    soundFile: "resources/focus-alarms/zen-gong.wav",
    previewPath: "/focus-alarms/zen-gong.wav",
    glyph: "◌"
  }
];

const FOCUS_ALARM_STORAGE_KEY = 'liba-bilancia-focus-alarm-v1';

function focusAlarmStorageKey(ownerId: string) {
  return FOCUS_ALARM_STORAGE_KEY + ':' + ownerId;
}

function focusAlarmById(id: string) {
  return FOCUS_ALARMS.find(item => item.id === id) ?? FOCUS_ALARMS[0];
}const MODE_META: Record<AppMode, { short: string; action: string; idlePhase: string; phases: Record<'dawn' | 'flow' | 'deep' | 'late' | 'finish', string> }> = {
  Casual: {
    short: 'Warn only',
    action: 'Start gently',
    idlePhase: 'READY WHEN YOU ARE',
    phases: { dawn: 'EASE IN', flow: 'FIND YOUR RHYTHM', deep: 'STEADY FOCUS', late: 'KEEP IT GOING', finish: 'WRAP IT UP' },
  },
  Smart: {
    short: 'Close protected apps',
    action: 'Start focus',
    idlePhase: 'READY',
    phases: { dawn: 'SETTLING IN', flow: 'FIND YOUR RHYTHM', deep: 'DEEP WORK', late: 'HOLD THE LINE', finish: 'FINAL STRETCH' },
  },
  'Deep Focus': {
    short: 'Block protected apps',
    action: 'Enter Deep Focus',
    idlePhase: 'LOCK IN READY',
    phases: { dawn: 'LOCK IN', flow: 'BUILD MOMENTUM', deep: 'DEEP WORK', late: 'STAY WITH IT', finish: 'FINAL PUSH' },
  },
};
async function resendSignupConfirmation(email: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const cleanEmail = email.trim();
  if (!cleanEmail) throw new Error('Enter your email first.');
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: cleanEmail,
    options: { emailRedirectTo: 'digitalbalance://auth/callback' },
  });
  if (error) throw error;
}

function authProviderLabel(user: User | null): { key: string; label: string; passwordManagedHere: boolean; manageUrl?: string; manageLabel?: string; securityDescription?: string } {
  if (!user) return { key: 'offline', label: 'Local profile', passwordManagedHere: false };
  const identities = Array.isArray(user.identities) ? user.identities.map(identity => String(identity.provider ?? '').toLowerCase()) : [];
  if (identities.includes('email')) {
    return {
      key: 'email',
      label: 'Email & password',
      passwordManagedHere: true,
      securityDescription: 'Your Liba password is managed securely by Liba Bilancia.'
    };
  }
  if (identities.includes('google')) {
    return {
      key: 'google',
      label: 'Google',
      passwordManagedHere: false,
      manageUrl: 'https://myaccount.google.com/security',
      manageLabel: 'Manage Google account',
      securityDescription: 'This account uses Google sign-in. Your Google password is managed by Google.'
    };
  }
  if (identities.some(provider => provider === 'azure' || provider === 'azure_ad' || provider === 'microsoft')) {
    return {
      key: 'microsoft',
      label: 'Microsoft',
      passwordManagedHere: false,
      manageUrl: 'https://account.microsoft.com/security',
      manageLabel: 'Manage Microsoft account',
      securityDescription: 'This account uses Microsoft sign-in. Your Microsoft password is managed by Microsoft.'
    };
  }
  const provider = String(user.app_metadata?.provider ?? user.app_metadata?.providers?.[0] ?? 'email').toLowerCase();
  if (provider === 'google') return { key: 'google', label: 'Google', passwordManagedHere: false, manageUrl: 'https://myaccount.google.com/security', manageLabel: 'Manage Google account', securityDescription: 'This account uses Google sign-in. Your Google password is managed by Google.' };
  return { key: 'email', label: 'Email & password', passwordManagedHere: true, securityDescription: 'Your Liba password is managed securely by Liba Bilancia.' };
}

function formatPoints(value: number): string {
  if (!Number.isFinite(value)) return '0';

  if (value < 1000) {
    return Math.round(value).toLocaleString();
  }

  return new Intl.NumberFormat('en', {
    notation: 'compact',
    maximumFractionDigits: 1
  })
    .format(value)
    .replace(/([KMBT])$/, unit => unit.toLowerCase());
}

const PROFILE_MILESTONE_NOTICE_KEY = 'liba-bilancia-profile-milestone-notified-v1';

function notifyProfileMilestone(userId: string | null | undefined, points: number, setNotice: (message: string) => void) {
  if (!userId || !Number.isFinite(points)) return;

  const unlocked = getProfileMilestones(Math.max(0, points));
  if (!unlocked.length) return;

  let lastNotifiedPoints = 0;
  try {
    lastNotifiedPoints = Number(localStorage.getItem(`${PROFILE_MILESTONE_NOTICE_KEY}:${userId}`) || '0');
  } catch {
    lastNotifiedPoints = 0;
  }

  const newlyUnlocked = unlocked.filter(item => item.points > lastNotifiedPoints);
  if (!newlyUnlocked.length) return;

  const highest = newlyUnlocked[newlyUnlocked.length - 1];

  try {
    localStorage.setItem(`${PROFILE_MILESTONE_NOTICE_KEY}:${userId}`, String(highest.points));
  } catch {
    // The feature still works for this session even if localStorage is unavailable.
  }

  if (newlyUnlocked.length === 1) {
    setNotice(`🏆 Milestone unlocked — ${highest.label}! You reached ${formatPoints(highest.points)} leaderboard points. Your public profile prestige is now visible to everyone.`);
  } else {
    setNotice(`🏆 ${newlyUnlocked.length} milestones unlocked — ${highest.label} is now yours! Your public profile prestige is visible to everyone.`);
  }
}

type InboxNotification = {
  id: string;
  kind: 'milestone' | 'update' | 'sync' | 'system';
  title: string;
  body: string;
  createdAt: number;
  unread: boolean;
  action?: 'update';
  remoteId?: string;
};

const NOTIFICATION_STORAGE_KEY = 'liba-bilancia-notification-inbox-v3';
const RELEASE_NOTE_SEEN_PREFIX = 'liba-bilancia-release-note-seen-v1';

const RELEASE_NOTES: Record<string, { title: string; body: string }> = {
  '2.0.0': {
    title: 'A new chapter begins — Liba Bilancia 2.0.0',
    body: 'Liba Bilancia 2.0.0 brings the Season Archive, so you can revisit previous season Wrapped experiences, plus the launch of Second Light with its own season progress. This release also improves wallet reliability, verified Focus recovery, reward delivery and leaderboard point refreshing. Update to the latest version and open the app to explore what is new.',
  },
  '1.9.0': {
    title: 'Meet your new Profile — Liba Bilancia 1.9.0',
    body: 'Your top avatar now opens a full Profile hub for your identity and progress: avatar/frame, username, rank, Season progress, milestones, achievements and equipped cosmetics. Verified accounts and progression crests are now separate, and Focus resume + account security have also been tightened up.',
  },
};
const NOTIFICATION_MILESTONE_KEY = 'liba-bilancia-notification-milestone-v3';

function readInboxNotifications(ownerId: string): InboxNotification[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(`${NOTIFICATION_STORAGE_KEY}:${ownerId}`) || '[]') as InboxNotification[];
    return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
  } catch {
    return [];
  }
}

function saveInboxNotifications(ownerId: string, items: InboxNotification[]) {
  try {
    localStorage.setItem(`${NOTIFICATION_STORAGE_KEY}:${ownerId}`, JSON.stringify(items.slice(0, 40)));
  } catch {}
}

function notificationAge(timestamp: number) {
  const diff = Math.max(0, Date.now() - timestamp);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
const DAILY_TARGET_PRESETS = [30, 60, 90, 120, 180] as const;
type View = 'Home' | 'Focus' | 'Insights' | 'Control' | 'Wellbeing' | 'Challenges' | 'Season' | 'Rewards' | 'Leaderboard' | 'Journal' | 'Settings' | 'Profile';
const VIEW_ORDER: View[] = ['Home','Focus','Insights','Control','Wellbeing','Challenges','Season','Rewards','Leaderboard','Journal','Settings'];

const PROTECTED_EXES = new Set([
  'digital-balance.exe','liba-bilancia.exe','explorer.exe','system','system idle process',
  'smss.exe','csrss.exe','wininit.exe','winlogon.exe','services.exe','lsass.exe','svchost.exe',
  'dwm.exe','lockapp.exe','shellhost.exe','shellexperiencehost.exe','startmenuexperiencehost.exe',
  'searchhost.exe','searchapp.exe','applicationframehost.exe','textinputhost.exe','runtimebroker.exe',
  'dllhost.exe','conhost.exe','fontdrvhost.exe','sihost.exe','ctfmon.exe','taskhostw.exe',
  'wmiprvse.exe','searchindexer.exe','spoolsv.exe','smartscreen.exe','msedgewebview2.exe',
  'backgroundtaskhost.exe','widgetservice.exe','widgets.exe','securityhealthservice.exe',
  'securityhealthsystray.exe','audiodg.exe','registry','memory compression',
  'credentialuibroker.exe','gamingservicesui.exe','mmc.exe','msdt.exe','openwith.exe',
  'pcaui.exe','pickerhost.exe','systemsettingsadminflows.exe','werfault.exe',
  'innoupdater.exe','inno-updater.exe','inno_updater.exe'
].map(value => value.toLowerCase()));
const AESTHETIC_NAMES = [
  'Midnight Atlas','Velvet Raven','Quiet Nova','Neon Sage','Lunar Fox','Cobalt Drift','Ivory Orbit','Solar Echo','Ghost Signal','Arctic Bloom',
  'Night Shift','Static Bloom','Chrome Vale','Violet Run','Ember Sky','Pixel Tide','Silver Moss','Golden Hour','Aster Nova','Blue Hour',
  'Cosmic Vale','Frost Circuit','Crimson Arc','Glass Harbor','Wild Orbit','Sapphire Mist','Astral Bloom','Cloud Runner','Neon Harbor','Moonline',
  'Deep Current','Prism Wolf','Nova Field','Midnight Bloom','Copper Signal','Aurora Lane','Soft Static','Pulse Atlas','Zero Hour','Velvet Grid',
];
const QUOTES = [
  'You do not need another tab. You need another decision.',
  'Your attention is expensive. Stop giving it away for free.',
  'Another scroll will not finish what you started.',
  'You already know what happens if you open it again. Choose differently.',
  'Busy is not the same thing as productive.',
  'The distraction is asking for five minutes. Your goal is asking for the hour.',
  'You can come back later. Your focus deserves a turn now.',
  'Autopilot is comfortable. Progress usually is not.',
  'You said you wanted better habits. This is the rep that counts.',
  'Stop feeding the loop. Start feeding the goal.',
  'Protect the next ten minutes. They add up.',
  'You are one deliberate click away from getting back on track.',
];

const BASE_THEME_NAMES = [
  'Obsidian','Aurora','Ember','Forest','Ocean','Violet','Rose','Sunset','Cyber','Glass',
  'Nebula','Graphite','Titanium','Arctic','Crimson','Sapphire','Amethyst','Emerald','Ruby','Solar',
  'Lunar','Plasma','Midnight','Storm','Monsoon','Velvet','Cobalt','Magenta','Icefire','Toxic',
  'Quartz','Halo','Nova','Circuit','Horizon','Dusk','Dawn','Mirage','Eclipse','Flux',
  'Lagoon','Boreal','Onyx','Pearl','Copper','Indigo','Jade','Scarlet','Polar','Astral',
];
const THEME_MODES = ['Core','Flux'];
const FREE_THEME_IDS = ['theme:obsidian','theme:aurora','theme:ember','theme:forest','theme:ocean','theme:violet','theme:rose','theme:sunset'];

const THEME_PALETTES: Record<string, { accent: string; accent2: string; bg: string; panel: string; panel2: string; line: string }> = {
  Obsidian: { accent: '#60a5fa', accent2: '#8b5cf6', bg: '#070b12', panel: '#101722', panel2: '#0b111a', line: '#202b39' },
  Aurora: { accent: '#67e8f9', accent2: '#a78bfa', bg: '#071017', panel: '#0d171f', panel2: '#09121a', line: '#1e3340' },
  Ember: { accent: '#fb923c', accent2: '#f43f5e', bg: '#120b08', panel: '#1b110d', panel2: '#130c0a', line: '#352018' },
  Forest: { accent: '#4ade80', accent2: '#22c55e', bg: '#071109', panel: '#0d1810', panel2: '#09130c', line: '#1c3324' },
  Ocean: { accent: '#22d3ee', accent2: '#3b82f6', bg: '#061018', panel: '#0c1823', panel2: '#08121b', line: '#1b3242' },
  Violet: { accent: '#a78bfa', accent2: '#ec4899', bg: '#0d0916', panel: '#161025', panel2: '#100b1b', line: '#302244' },
  Rose: { accent: '#fb7185', accent2: '#f472b6', bg: '#16090e', panel: '#1b0d14', panel2: '#12090f', line: '#3a1c2a' },
  Sunset: { accent: '#f97316', accent2: '#facc15', bg: '#180d07', panel: '#20120b', panel2: '#160d08', line: '#3a2416' },
  Cyber: { accent: '#a3e635', accent2: '#22c55e', bg: '#071007', panel: '#0d180b', panel2: '#091208', line: '#20331b' },
  Glass: { accent: '#334155', accent2: '#38bdf8', bg: '#eaf0f6', panel: 'rgba(255,255,255,.72)', panel2: 'rgba(255,255,255,.54)', line: '#cbd5e1' },
  Nebula: { accent: '#8b5cf6', accent2: '#22d3ee', bg: '#09071a', panel: '#15112a', panel2: '#0f0c20', line: '#2b2450' },
  Graphite: { accent: '#94a3b8', accent2: '#64748b', bg: '#090b0f', panel: '#13171d', panel2: '#0e1217', line: '#252c36' },
  Titanium: { accent: '#cbd5e1', accent2: '#60a5fa', bg: '#0b0f14', panel: '#171d25', panel2: '#11171e', line: '#2b3643' },
  Arctic: { accent: '#7dd3fc', accent2: '#e0f2fe', bg: '#071018', panel: '#0e1a24', panel2: '#0a141d', line: '#213b4e' },
  Crimson: { accent: '#ef4444', accent2: '#f97316', bg: '#160708', panel: '#1f0d10', panel2: '#15090c', line: '#3c1b20' },
  Sapphire: { accent: '#3b82f6', accent2: '#06b6d4', bg: '#070c17', panel: '#0d1625', panel2: '#09111e', line: '#203452' },
  Amethyst: { accent: '#c084fc', accent2: '#8b5cf6', bg: '#110919', panel: '#1a1028', panel2: '#120c1d', line: '#342248' },
  Emerald: { accent: '#34d399', accent2: '#10b981', bg: '#06110d', panel: '#0d1a14', panel2: '#09130f', line: '#1e3a2c' },
  Ruby: { accent: '#f43f5e', accent2: '#fb7185', bg: '#16070c', panel: '#1f0d14', panel2: '#14090f', line: '#3b1b27' },
  Solar: { accent: '#facc15', accent2: '#f97316', bg: '#171008', panel: '#20170b', panel2: '#150f07', line: '#3b2c12' },
  Lunar: { accent: '#dbeafe', accent2: '#93c5fd', bg: '#090d16', panel: '#141b29', panel2: '#0e141f', line: '#26344a' },
  Plasma: { accent: '#e879f9', accent2: '#8b5cf6', bg: '#130718', panel: '#20102a', panel2: '#170b20', line: '#3e1f4f' },
  Midnight: { accent: '#818cf8', accent2: '#22d3ee', bg: '#050711', panel: '#0d1221', panel2: '#090e19', line: '#1e2942' },
  Storm: { accent: '#93c5fd', accent2: '#64748b', bg: '#080e16', panel: '#111a25', panel2: '#0d151e', line: '#263646' },
  Monsoon: { accent: '#2dd4bf', accent2: '#38bdf8', bg: '#06110f', panel: '#0d1b19', panel2: '#091411', line: '#1e3a35' },
  Velvet: { accent: '#d946ef', accent2: '#f472b6', bg: '#160811', panel: '#21101b', panel2: '#170b13', line: '#3e1d32' },
  Cobalt: { accent: '#2563eb', accent2: '#60a5fa', bg: '#060b16', panel: '#0d1627', panel2: '#09111f', line: '#1e3354' },
  Magenta: { accent: '#f472b6', accent2: '#e879f9', bg: '#140812', panel: '#201020', panel2: '#170c18', line: '#3b1d3a' },
  Icefire: { accent: '#67e8f9', accent2: '#f97316', bg: '#0a0e14', panel: '#14191f', panel2: '#0f1318', line: '#2d3942' },
  Quartz: { accent: '#e2e8f0', accent2: '#94a3b8', bg: '#0a0d12', panel: '#171c23', panel2: '#10151b', line: '#29333f' },
  Halo: { accent: '#f8fafc', accent2: '#fde68a', bg: '#0b0d12', panel: '#181b23', panel2: '#11141a', line: '#2d313b' },
  Nova: { accent: '#60a5fa', accent2: '#e879f9', bg: '#090817', panel: '#141127', panel2: '#0e0b1e', line: '#2c2450' },
  Circuit: { accent: '#84cc16', accent2: '#22c55e', bg: '#07100a', panel: '#0d1810', panel2: '#091309', line: '#20351f' },
  Horizon: { accent: '#2dd4bf', accent2: '#fb923c', bg: '#08100f', panel: '#111b18', panel2: '#0c1512', line: '#243b32' },
  Dusk: { accent: '#c084fc', accent2: '#fb923c', bg: '#110b13', panel: '#1a1320', panel2: '#120c17', line: '#352542' },
  Dawn: { accent: '#fde68a', accent2: '#fb7185', bg: '#170f0b', panel: '#21170f', panel2: '#160f0a', line: '#3d2a1a' },
  Mirage: { accent: '#67e8f9', accent2: '#c084fc', bg: '#071016', panel: '#101925', panel2: '#0b121c', line: '#25364a' },
  Eclipse: { accent: '#a78bfa', accent2: '#475569', bg: '#05060a', panel: '#0e1017', panel2: '#090b10', line: '#1f2430' },
  Flux: { accent: '#22d3ee', accent2: '#a3e635', bg: '#06100f', panel: '#0f1b1b', panel2: '#0a1414', line: '#203b3b' },
  Lagoon: { accent: '#2dd4bf', accent2: '#06b6d4', bg: '#06100f', panel: '#0d1a19', panel2: '#091311', line: '#1d3735' },
  Boreal: { accent: '#22c55e', accent2: '#84cc16', bg: '#07100a', panel: '#0d1a10', panel2: '#09130c', line: '#1d3822' },
  Onyx: { accent: '#94a3b8', accent2: '#475569', bg: '#050608', panel: '#0e1116', panel2: '#080a0d', line: '#1e252d' },
  Pearl: { accent: '#f8fafc', accent2: '#cbd5e1', bg: '#0c0f14', panel: '#171c23', panel2: '#11151c', line: '#2a333e' },
  Copper: { accent: '#fb923c', accent2: '#d97706', bg: '#120b07', panel: '#1c110b', panel2: '#130c08', line: '#372015' },
  Indigo: { accent: '#6366f1', accent2: '#3b82f6', bg: '#090a17', panel: '#11152a', panel2: '#0c1020', line: '#272e4b' },
  Jade: { accent: '#10b981', accent2: '#22c55e', bg: '#06100d', panel: '#0d1914', panel2: '#09140f', line: '#1e382b' },
  Scarlet: { accent: '#ef4444', accent2: '#fb7185', bg: '#150709', panel: '#1f0e12', panel2: '#150a0d', line: '#3a1b22' },
  Polar: { accent: '#bae6fd', accent2: '#93c5fd', bg: '#071018', panel: '#0f1a24', panel2: '#0a141e', line: '#223b4d' },
  Astral: { accent: '#a78bfa', accent2: '#67e8f9', bg: '#0b0716', panel: '#141024', panel2: '#0d0b1a', line: '#2c2143' },
};
const PAID_FONT_STACKS = [
  'Bahnschrift, "Open Sans", sans-serif',
  '"Segoe UI Semibold", "Open Sans", sans-serif',
  'Trebuchet MS, "Open Sans", sans-serif',
  'Consolas, "Open Sans", monospace',
  'Arial Narrow, "Open Sans", sans-serif',
  'Cambria, "Open Sans", serif',
  'Franklin Gothic Medium, "Open Sans", sans-serif',
  'Candara, "Open Sans", sans-serif',
];
const THEME_FONTS: Record<string,string> = {
  Aurora: '"Trebuchet MS", "Open Sans", sans-serif', Sunset: 'Georgia, "Open Sans", serif', Cyber: 'Consolas, "Open Sans", monospace', Violet: '"Segoe UI", "Open Sans", sans-serif', Nebula: '"Trebuchet MS", "Open Sans", sans-serif', Velvet: 'Georgia, "Open Sans", serif', Copper: '"Trebuchet MS", "Open Sans", sans-serif', Quartz: '"Segoe UI Light", "Open Sans", sans-serif', Pearl: '"Segoe UI Light", "Open Sans", sans-serif', Onyx: 'Bahnschrift, "Open Sans", sans-serif', Circuit: 'Consolas, "Open Sans", monospace', Prism: '"Trebuchet MS", "Open Sans", sans-serif'
};
function themeForIndex(index: number, name?: string) {
  const baseName = name ?? BASE_THEME_NAMES[(Math.max(1,index)-1) % BASE_THEME_NAMES.length];
  const palette = THEME_PALETTES[baseName] ?? THEME_PALETTES.Obsidian;
  const flux = index > BASE_THEME_NAMES.length;
  return flux
    ? { ...palette, accent: palette.accent2, accent2: palette.accent, bg: `color-mix(in srgb, ${palette.bg} 88%, ${palette.accent2} 12%)`, panel: `color-mix(in srgb, ${palette.panel} 90%, ${palette.accent2} 10%)`, panel2: `color-mix(in srgb, ${palette.panel2} 88%, ${palette.accent} 12%)`, text: baseName === 'Glass' ? '#0f172a' : '#e8eef7', font: THEME_FONTS[baseName] ?? '"Open Sans", "Segoe UI", sans-serif' }
    : { ...palette, text: baseName === 'Glass' ? '#0f172a' : '#e8eef7', font: THEME_FONTS[baseName] ?? '"Open Sans", "Segoe UI", sans-serif' };
}

const THEME_CATALOG: Reward[] = Array.from({ length: 100 }, (_, index) => {
  const n = index + 1;
  const id = index < 8 ? FREE_THEME_IDS[index] : `theme:theme-${String(n).padStart(3, '0')}`;
  const base = BASE_THEME_NAMES[index % BASE_THEME_NAMES.length];
  const mode = THEME_MODES[Math.floor(index / BASE_THEME_NAMES.length) % THEME_MODES.length];
  const style = themeForIndex(index + 1, base);
  const price = index < 8 ? 0 : index >= 92 ? 3000 + (index - 92) * 260 : 180 + Math.floor((index - 8) / 8) * 170 + ((index - 8) % 8) * 35;
  return { id, name: index < 8 ? base : `${base} ${mode}`, description: index < 8 ? 'Free core theme with a polished Liba Bilancia finish.' : `A collectible ${base.toLowerCase()} skin with ${mode.toLowerCase()} lighting and contrast.`, price, kind: 'theme', accent: style.accent };
});

const EXTRA_REWARDS: Reward[] = [
  { id: 'frame:neon', name: 'Neon Frame', description: 'Animated glow around your identity chip.', price: 300, kind: 'frame', accent: '#22d3ee' },
  { id: 'frame:gold', name: 'Gold Frame', description: 'Premium animated-gold profile edge.', price: 450, kind: 'frame', accent: '#facc15' },
  { id: 'frame:prism', name: 'Prism Frame', description: 'Color-shifting frame with a soft spectrum glow.', price: 900, kind: 'frame', accent: '#c084fc' },
  { id: 'frame:aurora', name: 'Aurora Frame', description: 'Cool aurora glow that follows your public identity.', price: 650, kind: 'frame', accent: '#34d399' },
  { id: 'frame:ember', name: 'Ember Frame', description: 'Warm ember edge for a bold public profile.', price: 800, kind: 'frame', accent: '#fb923c' },
  { id: 'frame:cyber', name: 'Cyber Frame', description: 'Electric lime profile edge with a sharp tech glow.', price: 1100, kind: 'frame', accent: '#a3e635' },
  { id: 'frame:crystal', name: 'Crystal Frame', description: 'An icy crystalline edge with a bright glass-like shimmer.', price: 1250, kind: 'frame', accent: '#a5f3fc' },
  { id: 'frame:royal', name: 'Royal Frame', description: 'A rich violet-and-gold frame for a regal profile finish.', price: 1450, kind: 'frame', accent: '#c4b5fd' },
  { id: 'frame:inferno', name: 'Inferno Frame', description: 'A fiery orange edge with a warm ember glow.', price: 1350, kind: 'frame', accent: '#f97316' },
  { id: 'frame:celestial', name: 'Celestial Frame', description: 'A soft starlit gold frame with a luminous halo.', price: 1650, kind: 'frame', accent: '#fde68a' },
  { id: 'frame:shadow', name: 'Shadow Frame', description: 'A dark graphite frame with a cool silver outline.', price: 950, kind: 'frame', accent: '#94a3b8' },
  { id: 'frame:electric', name: 'Electric Frame', description: 'A vivid electric-magenta edge with a charged glow.', price: 1550, kind: 'frame', accent: '#e879f9' },
  { id: 'effect:orbit', name: 'Orbit Focus', description: 'Orbit rings around the Focus timer.', price: 400, kind: 'effect', accent: '#818cf8' },
  { id: 'effect:pulse', name: 'Pulse Focus', description: 'Rhythmic focus glow while a session runs.', price: 350, kind: 'effect', accent: '#34d399' },
  { id: 'effect:matrix', name: 'Matrix Focus', description: 'Sharper scanline motion around the timer.', price: 750, kind: 'effect', accent: '#a3e635' },
  { id: 'effect:nebula', name: 'Nebula Drift', description: 'Premium multi-orb ambience that slowly shifts through the session.', price: 1200, kind: 'effect', accent: '#8b5cf6' },
  { id: 'effect:prism', name: 'Prism Bloom', description: 'A soft chromatic bloom that changes palette as focus progresses.', price: 1500, kind: 'effect', accent: '#22d3ee' },
  { id: 'effect:golden', name: 'Golden Hour', description: 'Warm breathing light that intensifies near the final stretch.', price: 1800, kind: 'effect', accent: '#f59e0b' },
  { id: 'effect:aurora', name: 'Aurora Waves', description: 'Flowing northern-light ribbons drift around your Focus timer.', price: 1050, kind: 'effect', accent: '#34d399' },
  { id: 'effect:starfield', name: 'Starfield', description: 'A quiet field of stars brings a little cosmic atmosphere to Focus.', price: 1350, kind: 'effect', accent: '#93c5fd' },
  { id: 'effect:solar', name: 'Solar Flare', description: 'A warm radiant halo gives your timer a burst of energy.', price: 1450, kind: 'effect', accent: '#fb923c' },
  { id: 'effect:crystal', name: 'Crystal Pulse', description: 'A crisp crystalline pulse ripples gently around the timer.', price: 1600, kind: 'effect', accent: '#a5f3fc' },
  { id: 'effect:cosmic', name: 'Cosmic Rings', description: 'Layered orbital rings create a calm celestial timer scene.', price: 1750, kind: 'effect', accent: '#c084fc' },
];
const rewards: Reward[] = [...THEME_CATALOG, ...EXTRA_REWARDS];

const iconPaths: Record<string, string> = {
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  focus: 'M12 3v3M21 12h-3M12 21v-3M3 12h3M16.2 7.8a6 6 0 1 0 0 8.4',
  insights: 'M5 19V9M12 19V5M19 19V3M3 19h18',
  trophy: 'M8 4h8v4a4 4 0 0 1-8 0V4ZM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 12v4M8 20h8M9 16h6',
  control: 'M4 7h10M18 7h2M4 12h2M10 12h10M4 17h10M18 17h2M14 5v4M8 10v4M14 15v4',
  shop: 'M4 8h16l-1 12H5L4 8ZM8 8a4 4 0 0 1 8 0M8 12h.01M16 12h.01',
  settings: 'M19.14 12.94c.04-.31.06-.62.06-.94s-.02-.63-.07-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.28 7.28 0 0 0-1.63-.94l-.36-2.54A.49.49 0 0 0 13.88 2h-3.76a.49.49 0 0 0-.49.42L9.27 4.96c-.59.23-1.13.55-1.63.94l-2.39-.96a.5.5 0 0 0-.61.22L2.72 8.48a.5.5 0 0 0 .12.64l2.03 1.58c-.05.31-.07.63-.07.94s.02.63.07.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .61.22l2.39-.96c.5.39 1.04.71 1.63.94l.36 2.54a.49.49 0 0 0 .49.42h3.76a.49.49 0 0 0 .49-.42l.36-2.54c.59-.23 1.13-.55 1.63-.94l2.39.96a.5.5 0 0 0 .61-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.02-1.58zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
  target: 'M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 11a1 1 0 1 0 1 1',
  sparkles: 'M12 3l1.7 4.3L18 9l-4.3 1.7L12 15l-1.7-4.3L6 9l4.3-1.7L12 3zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z',
  'book-open': 'M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5zM20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5A2.5 2.5 0 0 1 20 22V5.5z',
  activity: 'M12 3v18M3 12h18M7 7l10 10M17 7 7 17',
  menu: 'M4 7h16M4 12h16M4 17h16',
  spark: 'M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2z',
  'log-out': 'M10 17l5-5-5-5M15 12H3M21 19V5a2 2 0 0 0-2-2h-5',
};
function Icon({ name, size = 17 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={iconPaths[name] ?? iconPaths.grid} /></svg>;
}
function BrandMark({ big = false }: { big?: boolean }) {
  return <div className={`brand-mark ${big ? 'big' : ''}`} aria-label="Liba Bilancia"><img src="/liba-bilancia-icon.png" alt="" /></div>;
}

type SmartSelectProps = { value: string; onChange: (value: string) => void; options: { value: string; label: string }[]; placeholder?: string; ariaLabel?: string };
function SmartSelect({ value, onChange, options, placeholder = 'Choose…', ariaLabel }: SmartSelectProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const onDoc = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc); return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  const selected = options.find(option => option.value === value);
  return <div className={`smart-select ${open ? 'open' : ''}`} ref={ref}>
    <button type="button" className="smart-select-trigger" aria-label={ariaLabel} aria-expanded={open} onClick={() => setOpen(v => !v)}><span>{selected?.label ?? placeholder}</span><span className="smart-select-chevron">⌄</span></button>
    {open && <div className="smart-select-menu">{options.map(option => <button type="button" key={option.value} className={`smart-select-option ${option.value === value ? 'selected' : ''}`} onClick={() => { onChange(option.value); setOpen(false); }}>{option.label}</button>)}</div>}
  </div>;
}
const time = (seconds: number) => { const total = Math.max(0, Math.round(seconds)); const h = Math.floor(total / 3600); const m = Math.floor((total % 3600) / 60); const s = total % 60; if (h) return `${h}h ${m}m`; if (m) return `${m}m ${s}s`; return `${s}s`; };
const minutes = (seconds: number) => Math.round(seconds / 60);
function formatUpdaterBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}
const randomName = () => AESTHETIC_NAMES[Math.floor(Math.random() * AESTHETIC_NAMES.length)];
const themeIndexFromId = (id: string) => { const m = id.match(/theme-(\d+)/); return m ? Number(m[1]) : Math.max(1, FREE_THEME_IDS.indexOf(id) + 1); };
const themeById = (id: string) => THEME_CATALOG.find((theme) => theme.id === id) ?? THEME_CATALOG[0];

function focusStreak(data: TrackerData) { const dates = new Set(data.focus_sessions.map((s) => new Date(s.completed_at).toDateString())); let count = 0; const cursor = new Date(); cursor.setHours(12,0,0,0); while (dates.has(cursor.toDateString())) { count += 1; cursor.setDate(cursor.getDate()-1); } return count; }
function scoreFor(data: TrackerData) { const day = new Date().toDateString(); const sessions = data.sessions.filter((s) => new Date(s.started_at).toDateString() === day); const productive = sessions.filter((s) => s.category === 'Productive').reduce((a,s) => a+s.duration_secs,0); const distracting = sessions.filter((s) => s.category === 'Distracting').reduce((a,s) => a+s.duration_secs,0); const focus = data.focus_sessions.filter((s) => new Date(s.completed_at).toDateString() === day).reduce((a,s) => a+s.minutes,0); const limit = Math.max(1,data.settings.dailyDistractionLimitMinutes); const target = Math.max(1,data.settings.dailyFocusTargetMinutes); const balance = distracting/60 <= limit ? 100 : Math.max(25,100-((distracting/60-limit)*4)); const focusScore = Math.min(100,(focus/target)*100); const productiveRatio = productive+distracting>0 ? (productive/(productive+distracting))*100 : 70; return Math.round(balance*.45+focusScore*.35+productiveRatio*.2); }

const COMMON_TARGETS = [
  { name: 'Microsoft Edge', exe: 'msedge.exe', category: 'Neutral' as Category },
  { name: 'Google Chrome', exe: 'chrome.exe', category: 'Neutral' as Category },
  { name: 'Mozilla Firefox', exe: 'firefox.exe', category: 'Neutral' as Category },
  { name: 'Discord', exe: 'discord.exe', category: 'Communication' as Category },
  { name: 'Spotify', exe: 'spotify.exe', category: 'Media' as Category },
  { name: 'Steam', exe: 'steam.exe', category: 'Media' as Category },
  { name: 'Telegram', exe: 'telegram.exe', category: 'Communication' as Category },
  { name: 'WhatsApp', exe: 'WhatsApp.exe', category: 'Communication' as Category },
  { name: 'VLC media player', exe: 'vlc.exe', category: 'Media' as Category },
  { name: 'Visual Studio Code', exe: 'Code.exe', category: 'Productive' as Category },
  { name: 'Python', exe: 'python.exe', category: 'Productive' as Category },
  { name: 'Notion', exe: 'Notion.exe', category: 'Productive' as Category },
  { name: 'Obsidian', exe: 'Obsidian.exe', category: 'Productive' as Category },
  { name: 'Zoom', exe: 'Zoom.exe', category: 'Communication' as Category },
  { name: 'Roblox', exe: 'RobloxPlayerBeta.exe', category: 'Media' as Category },
  { name: 'Minecraft Launcher', exe: 'MinecraftLauncher.exe', category: 'Media' as Category },
  { name: 'Epic Games Launcher', exe: 'EpicGamesLauncher.exe', category: 'Media' as Category },
  { name: 'Battle.net', exe: 'Battle.net.exe', category: 'Media' as Category },
  { name: 'GOG Galaxy', exe: 'GalaxyClient.exe', category: 'Media' as Category },
];
function isProtectedCandidate(exe: string) {
  const key = exe.toLowerCase();
  if (!key || PROTECTED_EXES.has(key)) return false;
  if (key.startsWith('unins')) return false;
  if (key.startsWith('inno') && (key.includes('update') || key.includes('setup'))) return false;
  return true;
}
function friendlyAppName(name: string, exe = '') {
  const exeKey = normalizeAppIdentity(exe);
  const nameKey = normalizeAppIdentity(name);
  const canonical: Record<string, string> = {
    'chat gpt': 'ChatGPT', chatgpt: 'ChatGPT', openai: 'ChatGPT',
    gmail: 'Gmail', 'google mail': 'Gmail',
    'google chrome': 'Google Chrome', chrome: 'Google Chrome',
    'microsoft edge': 'Microsoft Edge', edge: 'Microsoft Edge', msedge: 'Microsoft Edge',
    'mozilla firefox': 'Mozilla Firefox', firefox: 'Mozilla Firefox',
    'visual studio code': 'Visual Studio Code', vscode: 'Visual Studio Code', code: 'Visual Studio Code',
    'battle net': 'Battle.net', battlenet: 'Battle.net',
    'gog galaxy': 'GOG Galaxy', galaxyclient: 'GOG Galaxy',
    'bluetooth file transfer': 'Bluetooth File Transfer', fsquirt: 'Bluetooth File Transfer',
    'vlc media player': 'VLC media player', vlc: 'VLC media player',
    'microsoft teams': 'Microsoft Teams', teams: 'Microsoft Teams', 'ms teams': 'Microsoft Teams', msteams: 'Microsoft Teams',
    'microsoft outlook': 'Microsoft Outlook', outlook: 'Microsoft Outlook', outlooknew: 'Microsoft Outlook', olk: 'Microsoft Outlook',
    'microsoft word': 'Microsoft Word', winword: 'Microsoft Word', word: 'Microsoft Word',
    'microsoft excel': 'Microsoft Excel', excel: 'Microsoft Excel',
    'microsoft powerpoint': 'Microsoft PowerPoint', powerpnt: 'Microsoft PowerPoint', powerpoint: 'Microsoft PowerPoint',
    'microsoft onenote': 'Microsoft OneNote', onenote: 'Microsoft OneNote',
    'windows terminal': 'Windows Terminal', windowsterminal: 'Windows Terminal',
    python: 'Python', pythonw: 'Python',
    obsidian: 'Obsidian', discord: 'Discord', spotify: 'Spotify', steam: 'Steam',
    telegram: 'Telegram', whatsapp: 'WhatsApp', notion: 'Notion', zoom: 'Zoom',
    'zoom workplace': 'Zoom Workplace', roblox: 'Roblox',
    'minecraft launcher': 'Minecraft Launcher', minecraft: 'Minecraft',
    'epic games launcher': 'Epic Games Launcher', epicgameslauncher: 'Epic Games Launcher',
    'obs studio': 'OBS Studio', obs64: 'OBS Studio', obs: 'OBS Studio',
    adobephotoshop: 'Adobe Photoshop', photoshop: 'Adobe Photoshop',
    adobeillustrator: 'Adobe Illustrator', illustrator: 'Adobe Illustrator',
    premierepro: 'Adobe Premiere Pro', 'adobe premiere pro': 'Adobe Premiere Pro',
    onedrive: 'OneDrive', 'one drive': 'OneDrive',
    'google drive': 'Google Drive', googledrive: 'Google Drive',
    'google docs': 'Google Docs', googledocs: 'Google Docs',
    'google sheets': 'Google Sheets', googlesheets: 'Google Sheets',
    'google slides': 'Google Slides', googleslides: 'Google Slides', brave: 'Brave', 'brave browser': 'Brave', opera: 'Opera', dropbox: 'Dropbox', googledrivefs: 'Google Drive', 'google meet': 'Google Meet', googlemeet: 'Google Meet', 'google calendar': 'Google Calendar', googlecalendar: 'Google Calendar',
  };
  // Prefer the shortcut/product label for browser-hosted apps such as Gmail
  // and ChatGPT; their executable is only Chrome/Edge's shared PWA host.
  const browserHost = ['chrome', 'msedge', 'chrome proxy', 'msedge proxy', 'firefox'].includes(exeKey);
  const nameAlias = Object.keys(canonical)
    .sort((a, b) => b.length - a.length)
    .find(alias => nameKey === alias || nameKey.startsWith(alias + ' '));
  if (browserHost && nameAlias) return canonical[nameAlias];
  if (canonical[exeKey]) return canonical[exeKey];
  if (nameAlias) return canonical[nameAlias];

  const raw = (name || exe || 'Unknown app')
    .replace(/\.exe$/i, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) return 'Unknown app';
  return raw.split(' ').map(word => {
    const lower = word.toLowerCase();
    if (['vpn','pdf','obs','ai','usb','gpu','cpu','ui','ide'].includes(lower)) return lower.toUpperCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }).join(' ');
}


type ActivityDefinition = {
  id: string;
  category: 'BREATHE' | 'FLOW' | 'ENERGISE' | 'UNPLUG' | 'RESET';
  title: string;
  summary: string;
  minutes: number;
  purpose: string;
  steps: { title: string; detail: string }[];
};

const ACTIVITY_LIBRARY: ActivityDefinition[] = [
  { id:'box-breathing', category:'BREATHE', title:'Breathing Reset', summary:'A gentle guided breathing rhythm for busy moments.', minutes:3, purpose:'Slow the pace, notice your breathing, and lower mental tension.', steps:[
    {title:'Settle',detail:'Sit comfortably. Drop your shoulders and let your hands rest.'},
    {title:'Breathe in',detail:'Breathe in gently and comfortably as the timer guides you.'},
    {title:'Settle',detail:'Let the breath turn naturally without forcing or holding it.'},
    {title:'Breathe out',detail:'Breathe out slowly and let your shoulders soften.'}
  ]},
  { id:'grounding-5', category:'BREATHE', title:'Five-senses grounding', summary:'A short mindfulness reset you can do anywhere.', minutes:4, purpose:'Bring attention back to the present moment when your mind feels crowded.', steps:[
    {title:'See',detail:'Let your eyes travel slowly across the room and notice five things.'},
    {title:'Hear',detail:'Pause and notice three sounds, near or far. The app is not listening.'},
    {title:'Feel',detail:'Notice four physical sensations, like your feet or the chair.'},
    {title:'Smell',detail:'Notice a scent in the air, or simply the quality of the air around you.'},
    {title:'Taste',detail:'Notice a lingering taste or the feeling of your mouth at rest.'}
  ]},
  { id:'desk-stretch', category:'FLOW', title:'Neck & shoulder reset', summary:'Gentle mobility for study sessions and screen-heavy days.', minutes:6, purpose:'Release stiffness and build awareness of posture.', steps:[
    {title:'Shoulder rolls',detail:'Roll both shoulders slowly backward, then forward.'},
    {title:'Neck release',detail:'Tilt your head gently toward one shoulder, then switch sides.'},
    {title:'Upper-back reach',detail:'Reach your arms forward and let the upper back broaden.'},
    {title:'Reset posture',detail:'Sit or stand tall, relax your shoulders, and take three calm breaths.'}
  ]},
  { id:'morning-flow', category:'FLOW', title:'Gentle morning flow', summary:'A simple full-body mobility sequence.', minutes:8, purpose:'Wake up stiff areas and ease into movement.', steps:[
    {title:'Reach',detail:'Reach both arms overhead, then lower them slowly.'},
    {title:'Side flow',detail:'Lean gently to each side while keeping both feet grounded.'},
    {title:'Fold',detail:'Hinge forward comfortably and let your arms relax.'},
    {title:'Stand tall',detail:'Rise slowly, roll your shoulders back, and finish with three breaths.'}
  ]},
  { id:'march-break', category:'ENERGISE', title:'March & move', summary:'A low-impact movement break for between study blocks.', minutes:5, purpose:'Break up sedentary time and refresh alertness.', steps:[
    {title:'March',detail:'March gently on the spot at a comfortable pace.'},
    {title:'Arms',detail:'Add slow arm circles while continuing to move.'},
    {title:'Squat',detail:'Add a few controlled, comfortable half-squats.'},
    {title:'Balance',detail:'Slow down and practice a calm standing balance on each side.'}
  ]},
  { id:'balance-break', category:'ENERGISE', title:'Balance break', summary:'A small coordination challenge with no equipment.', minutes:4, purpose:'Wake up attention through controlled, simple movement.', steps:[
    {title:'Find your base',detail:'Stand comfortably with feet about hip-width apart.'},
    {title:'Shift',detail:'Shift your weight gently from one foot to the other.'},
    {title:'Hold',detail:'Try a short single-leg balance on each side, using support if needed.'},
    {title:'Reset',detail:'Return both feet to the floor and take a slow breath.'}
  ]},
  { id:'walk-reset', category:'UNPLUG', title:'Short outdoor walk', summary:'Step away from the screen and move at an easy pace.', minutes:10, purpose:'Create a real break from screens and reconnect with your surroundings.', steps:[
    {title:'Step out',detail:'Leave the screen behind and begin an easy walk.'},
    {title:'Notice',detail:'Notice three things you can see and two things you can hear.'},
    {title:'Breathe',detail:'Let your pace stay comfortable and take a few slower breaths.'},
    {title:'Return',detail:'Finish your walk deliberately instead of immediately reopening the screen.'}
  ]},
  { id:'desk-reset', category:'RESET', title:'Screen reset', summary:'A one-minute posture, eye, and hydration check.', minutes:3, purpose:'Create a practical pause before the next screen block.', steps:[
    {title:'Look away',detail:'Look at something farther away for a comfortable moment.'},
    {title:'Move',detail:'Stand up, roll your shoulders, and loosen your hands.'},
    {title:'Hydrate',detail:'Take a few sips of water if you have some nearby.'},
    {title:'Choose',detail:'Decide intentionally whether to return to the task or take a longer break.'}
  ]},
];

type ActivityRecord = { id:string; completedAt:string; durationSecs:number; coins:number };
function dayKey(date=new Date()) { return date.toDateString(); }
function activityDefinition(id:string) { return ACTIVITY_LIBRARY.find(item=>item.id===id) ?? ACTIVITY_LIBRARY[0]; }
const ACTIVITY_GROUP_META: Record<ActivityDefinition['category'], {label:string; emoji:string; description:string}> = {
  BREATHE: {label:'Breathe', emoji:'🌿', description:'Calm your breathing and settle your attention.'},
  FLOW: {label:'Stretch & flow', emoji:'🧘', description:'Loosen up with gentle movement and stretching.'},
  ENERGISE: {label:'Energise', emoji:'☀️', description:'Wake up your body with light movement.'},
  UNPLUG: {label:'Unplug', emoji:'🌳', description:'Step away from the screen and reconnect with the world around you.'},
  RESET: {label:'Reset', emoji:'✨', description:'Small practical resets for posture, eyes, hydration, and attention.'}
};
function activityMeta(category: ActivityDefinition['category']) { return ACTIVITY_GROUP_META[category]; }

type ActivityPhaseKind = 'guided' | 'inhale' | 'exhale';
type ActivityPhase = { title:string; detail:string; duration:number; kind:ActivityPhaseKind; cycle?:number; cue?:string; };

function buildBreathingPhases(totalSeconds:number): ActivityPhase[] {
  const cycles = 15;
  const phases: ActivityPhase[] = [{ title:'Settle', detail:'Sit comfortably and let your shoulders soften before the rhythm begins.', duration:8, kind:'guided' }];
  let used = 8;
  for (let i = 0; i < cycles; i += 1) {
    const progress = i / Math.max(1, cycles - 1);
    const inhale = Math.max(4, Math.min(6, Math.round(4 + progress * 1.5)));
    const exhale = Math.max(5, Math.min(7, Math.round(5 + progress * 1.8)));
    phases.push({ title:'Breathe in', detail:'Breathe in gently. Let the countdown lead you rather than forcing the pace.', duration:inhale, kind:'inhale', cycle:i + 1 });
    phases.push({ title:'Breathe out', detail:'Breathe out slowly and comfortably, then let the next cycle begin naturally.', duration:exhale, kind:'exhale', cycle:i + 1 });
    used += inhale + exhale;
  }
  phases.push({ title:'Finish', detail:'Let your breathing return to its normal rhythm before you leave the activity.', duration:Math.max(1, totalSeconds - used), kind:'guided' });
  return phases;
}

function activityPhasePlan(activity:ActivityDefinition): ActivityPhase[] {
  if (activity.id === 'box-breathing') return buildBreathingPhases(activity.minutes * 60);

  const total = activity.minutes * 60;
  const count = activity.steps.length;
  const weights = activity.id === 'grounding-5'
    ? Array.from({length:count},()=>1)
    : activity.category === 'ENERGISE'
    ? [0.21, 0.24, 0.26, 0.29]
    : activity.category === 'FLOW'
      ? [0.23, 0.24, 0.26, 0.27]
      : activity.category === 'UNPLUG'
        ? [0.22, 0.24, 0.26, 0.28]
        : [0.25, 0.25, 0.25, 0.25];
  const normalized = count > weights.length ? Array.from({length:count},()=>1) : weights.slice(0, count);
  const weightSum = normalized.reduce((sum, value) => sum + value, 0) || count;
  const durations = normalized.map((value) => Math.max(1, Math.round(total * (value / weightSum))));
  let drift = total - durations.reduce((sum, value) => sum + value, 0);
  for (let i = durations.length - 1; drift !== 0 && i >= 0; i -= 1) {
    const delta = drift > 0 ? 1 : -1;
    if (durations[i] + delta >= 1) { durations[i] += delta; drift -= delta; }
  }

  return activity.steps.map((step, index) => {
    const later = index >= Math.floor(count / 2);
    const cue = activity.category === 'ENERGISE'
      ? (later ? 'The pace stays comfortable, with a little more time in this part.' : 'Keep the movement easy and controlled.')
      : activity.category === 'FLOW'
        ? (later ? 'Stay gentle and let this part last a little longer.' : 'Move slowly and stay within a comfortable range.')
        : activity.category === 'UNPLUG'
          ? (later ? 'Give yourself a little more time to notice what is around you.' : 'There is nothing to rush here.')
          : 'Let the timer carry the pace — no manual step changes needed.';
    return {
      title: step.title,
      detail: step.detail,
      duration: durations[index],
      kind:'guided' as const,
      cycle:index + 1,
      cue,
    };
  });
}

function activityPhaseAtElapsed(activity:ActivityDefinition, elapsed:number) {
  const phases = activityPhasePlan(activity);
  let cursor = 0;
  for (let index = 0; index < phases.length; index += 1) {
    const phase = phases[index];
    const end = cursor + phase.duration;
    if (elapsed < end || index === phases.length - 1) {
      return { ...phase, index, elapsedInPhase:Math.max(0, elapsed - cursor), remaining:Math.max(0, end - elapsed), progress:Math.min(100, Math.max(0, ((elapsed - cursor) / Math.max(1, phase.duration)) * 100)), totalPhases:phases.length };
    }
    cursor = end;
  }
  return { ...phases[phases.length - 1], index:phases.length - 1, elapsedInPhase:phases[phases.length - 1].duration, remaining:0, progress:100, totalPhases:phases.length };
}

type AppearancePreference = 'system' | 'light' | 'dark';
const APPEARANCE_STORAGE_KEY = 'liba-bilancia-appearance';
function readAppearancePreference(): AppearancePreference {
  try {
    const value = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
  } catch { return 'system'; }
}

const OFFLINE_PROFILE_KEY = 'liba-bilancia-offline-profile-v1';
const OFFLINE_FOCUS_QUEUE_KEY = 'liba-bilancia-offline-focus-points-v1';
const OFFLINE_GUEST_PREFIX = 'offline:';

type OfflineProfileSnapshot = {
  id: string;
  displayName: string;
  avatarUrl: string;
  savedAt: number;
};

type PendingOfflineFocusEvent = {
  id: string;
  userId: string;
  minutes: number;
  mode: AppMode;
  createdAt: string;
};

function readOfflineProfile(): OfflineProfileSnapshot | null {
  try {
    const raw = localStorage.getItem(OFFLINE_PROFILE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<OfflineProfileSnapshot>;
    if (!value.id || typeof value.id !== 'string') return null;
    return {
      id: value.id,
      displayName: typeof value.displayName === 'string' ? value.displayName : 'Liba Bilancia',
      avatarUrl: typeof value.avatarUrl === 'string' ? value.avatarUrl : '',
      savedAt: Number(value.savedAt ?? 0),
    };
  } catch {
    return null;
  }
}

function saveOfflineProfile(value: OfflineProfileSnapshot) {
  try { localStorage.setItem(OFFLINE_PROFILE_KEY, JSON.stringify(value)); } catch {}
}

function clearOfflineProfile() {
  try { localStorage.removeItem(OFFLINE_PROFILE_KEY); } catch {}
}

function migrateOfflineFocusQueueOwner(fromUserId: string, toUserId: string) {
  if (!fromUserId || !toUserId || fromUserId === toUserId) return;
  const queue = readOfflineFocusQueue();
  if (!queue.length) return;
  saveOfflineFocusQueue(
    queue.map(item => item.userId === fromUserId ? { ...item, userId: toUserId } : item)
  );
}
function readOfflineFocusQueue(): PendingOfflineFocusEvent[] {
  try {
    const raw = localStorage.getItem(OFFLINE_FOCUS_QUEUE_KEY);
    const value = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is PendingOfflineFocusEvent =>
      Boolean(item && typeof item.id === 'string' && typeof item.userId === 'string' &&
      typeof item.createdAt === 'string' && Number.isFinite(Date.parse(item.createdAt)) &&
      Number.isFinite(Number(item.minutes)) && Number(item.minutes) >= 5)
    ).map(item => ({
      ...item,
      mode: item.mode === 'Casual' || item.mode === 'Deep Focus' || item.mode === 'Smart' ? item.mode : 'Smart',
      minutes: Math.max(5, Math.min(480, Math.round(Number(item.minutes)))),
    }));
  } catch {
    return [];
  }
}

function saveOfflineFocusQueue(queue: PendingOfflineFocusEvent[]) {
  try { localStorage.setItem(OFFLINE_FOCUS_QUEUE_KEY, JSON.stringify(queue)); } catch {}
}

function queueOfflineFocusPoints(userId: string, minutes: number, mode: AppMode, id?: string, createdAt?: string) {
  const event: PendingOfflineFocusEvent = {
    id: id || crypto.randomUUID?.() || `offline-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    userId,
    minutes: Math.max(5, Math.min(480, Math.round(minutes))),
    mode: mode === 'Casual' || mode === 'Deep Focus' ? mode : 'Smart',
    createdAt: createdAt || new Date().toISOString(),
  };
  const queue = readOfflineFocusQueue();
  queue.push(event);
  saveOfflineFocusQueue(queue);
}

const FOCUS_DRAFT_PREFIX = 'liba-bilancia-focus-draft-v1';
const FOCUS_RESUME_PENDING_PREFIX = 'liba-bilancia-focus-resume-pending-v1';

function focusResumePendingKeys(userId?: string | null, offlineId?: string | null) {
  const keys: string[] = [];
  for (const owner of [userId, offlineId, 'local-device']) {
    if (owner) {
      const key = `${FOCUS_RESUME_PENDING_PREFIX}:${owner}`;
      if (!keys.includes(key)) keys.push(key);
    }
  }
  return keys;
}

function markFocusResumePending(userId?: string | null, offlineId?: string | null) {
  try {
    const owner = userId ?? offlineId ?? 'local-device';
    localStorage.setItem(`${FOCUS_RESUME_PENDING_PREFIX}:${owner}`, String(Date.now()));
  } catch {}
}

function consumeFocusResumePending(userId?: string | null, offlineId?: string | null): boolean {
  try {
    for (const key of focusResumePendingKeys(userId, offlineId)) {
      if (localStorage.getItem(key)) {
        localStorage.removeItem(key);
        return true;
      }
    }
  } catch {}
  return false;
}
type FocusDraft = { minutes: number; remaining: number; mode: AppMode; focusApps: string[]; savedAt: number; sessionId?: string | null };

function focusDraftStorageKeys(userId?: string | null, offlineId?: string | null) {
  const keys: string[] = [];
  for (const owner of [userId, offlineId, 'local-device']) {
    if (owner) {
      const key = `${FOCUS_DRAFT_PREFIX}:${owner}`;
      if (!keys.includes(key)) keys.push(key);
    }
  }
  return keys;
}

function readFocusDraft(userId?: string | null, offlineId?: string | null): FocusDraft | null {
  try {
    for (const key of focusDraftStorageKeys(userId, offlineId)) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<FocusDraft>;
      const minutes = Number(parsed.minutes);
      const remaining = Number(parsed.remaining);
      const mode = parsed.mode;
      const focusApps = Array.isArray(parsed.focusApps) ? parsed.focusApps.filter((value): value is string => typeof value === 'string') : [];
      if (!Number.isFinite(minutes) || minutes < 5 || minutes > 480) continue;
      if (!Number.isFinite(remaining) || remaining <= 0 || remaining > minutes * 60) continue;
      if (mode !== 'Casual' && mode !== 'Smart' && mode !== 'Deep Focus') continue;
      return { minutes, remaining: Math.floor(remaining), mode, focusApps, savedAt: Number(parsed.savedAt) || Date.now(), sessionId: typeof parsed.sessionId === 'string' ? parsed.sessionId : null };
    }
  } catch {}
  return null;
}

function clearFocusDraft(userId?: string | null, offlineId?: string | null) {
  try {
    for (const key of focusDraftStorageKeys(userId, offlineId)) localStorage.removeItem(key);
  } catch {}
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!supabaseConfigured);
  const [view, setView] = useState<View>('Home');
  const [data, setData] = useState<TrackerData | null>(null);
  const dataRef = useRef<TrackerData | null>(null);

  useEffect(() => { setDiagnosticContext({ view }); }, [view]);
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      void reportDiagnostic('window.error', event.error ?? event.message, {
        file: event.filename || undefined, line: event.lineno || undefined,
        column: event.colno || undefined, view,
      });
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      void reportDiagnostic('unhandledrejection', event.reason, { view });
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, [view]);

  const [appearance, setAppearance] = useState<AppearancePreference>(readAppearancePreference);
  const [systemPrefersDark, setSystemPrefersDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true);
  const resolvedAppearance = appearance === 'system' ? (systemPrefersDark ? 'dark' : 'light') : appearance;
  const [runningApps, setRunningApps] = useState<{ name: string; exe: string }[]>([]);
  const [runningAppsLoading, setRunningAppsLoading] = useState(false);
  const [runningAppsError, setRunningAppsError] = useState('');
  const [protectionApps, setProtectionApps] = useState<{ name: string; exe: string; installed?: boolean }[]>([]);
  const [protectionAppsLoading, setProtectionAppsLoading] = useState(false);
  const [protectionAppsError, setProtectionAppsError] = useState('');
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(()=>new Set());
  const [seasonProgress, setSeasonProgress] = useState({ points: 0, rewardClaimed: false });
  const [firstLightProgress, setFirstLightProgress] = useState({ points: 0, rewardClaimed: false });
  const [seasonLoading, setSeasonLoading] = useState(false);
  const [seasonError, setSeasonError] = useState('');
  const [seasonClaimBusy, setSeasonClaimBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<InboxNotification[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [closePrompt, setClosePrompt] = useState(false);
  const [focusMinutes, setFocusMinutes] = useState(25);
  const [focusRemaining, setFocusRemaining] = useState(25 * 60);
  const [focusRunning, setFocusRunning] = useState(false);
  const [focusCompleted, setFocusCompleted] = useState(false);
  const [equippedFocusAlarmId, setEquippedFocusAlarmId] = useState('focus-alarm:default');
    const focusAlarmAudioRef = useRef<HTMLAudioElement | null>(null);
  const focusEndAtRef = useRef<number | null>(null);
  const focusCompletionLockRef = useRef(false);
  const focusStartInFlightRef = useRef(false);
  const verifiedFocusSessionIdRef = useRef<string | null>(null);
  const [focusApps, setFocusApps] = useState<string[]>([]);
  const focusRemainingRef = useRef(focusRemaining);
  const focusMinutesRef = useRef(focusMinutes);
  const focusRunningRef = useRef(focusRunning);
  const focusAppsRef = useRef(focusApps);
  const focusModeRef = useRef<AppMode>(data?.settings.mode ?? 'Smart');
  const focusDraftRestoredRef = useRef(false);

  useEffect(() => { focusRemainingRef.current = focusRemaining; }, [focusRemaining]);
  useEffect(() => { focusMinutesRef.current = focusMinutes; }, [focusMinutes]);
  useEffect(() => { focusRunningRef.current = focusRunning; }, [focusRunning]);
  useEffect(() => { focusAppsRef.current = focusApps; }, [focusApps]);
  useEffect(() => { if (data?.settings.mode) focusModeRef.current = data.settings.mode; }, [data?.settings.mode]);

  function saveFocusDraft(remainingOverride?: number) {
    const owner = user?.id ?? offlineProfile?.id ?? 'local-device';
    const minutes = Math.max(5, Math.min(480, Math.floor(focusMinutesRef.current)));
    let remaining = Math.max(0, Math.min(minutes * 60, Math.floor(remainingOverride ?? focusRemainingRef.current)));
    if (focusRunningRef.current && focusEndAtRef.current) {
      remaining = Math.max(0, Math.ceil((focusEndAtRef.current - Date.now()) / 1000));
    }
    if (remaining <= 0 || focusCompletionLockRef.current) return clearFocusDraft(user?.id, offlineProfile?.id);
    try {
      localStorage.setItem(`${FOCUS_DRAFT_PREFIX}:${owner}`, JSON.stringify({
        minutes, remaining, mode: focusModeRef.current, focusApps: focusAppsRef.current, savedAt: Date.now(), sessionId: verifiedFocusSessionIdRef.current,
      } satisfies FocusDraft));
    } catch {}
  }

  const [shopFilter, setShopFilter] = useState<'theme'|'frame'|'effect'|'alarm'>('theme');
  const [themeSearch, setThemeSearch] = useState('');
  const [themePreview, setThemePreview] = useState<string | null>(null);
  const [quote, setQuote] = useState<string | null>(null);
  const allowCloseRef = useRef(false);
  const nextQuoteRef = useRef(Date.now() + 8 * 60 * 1000);
  const focusRestoreSizeRef = useRef<{ width: number; height: number } | null>(null);
  const focusRestoreFullscreenRef = useRef(false);
  const [focusFullscreen, setFocusFullscreen] = useState(false);
  const modeChangeRef = useRef(0);
  const [activityRecords, setActivityRecords] = useState<ActivityRecord[]>([]);
  const [activitySession, setActivitySession] = useState<{id:string;startedAt:number;elapsed:number;step:number;paused:boolean;serverSessionId:string|null} | null>(null);
  useEffect(() => {
    setDiagnosticContext({ activeWellbeingActivity: activitySession?.id ?? null });
  }, [activitySession?.id]);

  const activityTimerRef = useRef<number | null>(null);
  const activityBackendStepRef = useRef(0);
  const activityBackendSyncRef = useRef(false);

  const [update, setUpdate] = useState<Update | null>(null);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateDownloaded, setUpdateDownloaded] = useState(false);
  const [updateDownloadedBytes, setUpdateDownloadedBytes] = useState(0);
  const [updateContentLength, setUpdateContentLength] = useState<number | null>(null);
  const [updatePhase, setUpdatePhase] = useState<'idle' | 'downloading' | 'ready' | 'installing'>('idle');
  const [updateError, setUpdateError] = useState('');
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);


  useEffect(() => {
    if (!user?.id || !supabase || !isOnline) return;
    const storageKey = PENDING_WELLBEING_POINTS_KEY + ':' + user.id;
    let active = true;
    const syncPendingWellbeingPoints = async () => {
      let pending: string[] = [];
      try {
        const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
        if (Array.isArray(parsed)) pending = parsed.filter((value): value is string => typeof value === 'string');
      } catch { pending = []; }
      if (!active || !pending.length) return;
      const remaining: string[] = [];
      for (const sessionId of pending) {
        try {
          const result = await completeWellbeingPointSession(sessionId);
          if (!result.completed && !result.alreadyCompleted) remaining.push(sessionId);
        } catch (error) {
          console.warn('Pending wellbeing point completion will retry:', error);
          remaining.push(sessionId);
        }
      }
      if (active) {
        try {
          if (remaining.length) localStorage.setItem(storageKey, JSON.stringify(remaining));
          else localStorage.removeItem(storageKey);
        } catch {}
      }
    };
    void syncPendingWellbeingPoints();
    const retry = window.setInterval(() => void syncPendingWellbeingPoints(), 60_000);
    return () => { active = false; window.clearInterval(retry); };
  }, [user?.id, isOnline]);
  useEffect(() => {
    if (!user?.id || !supabase || !isOnline) return;
    const storageKey = pendingChallengePointsStorageKey(user.id);
    let active = true;
    const syncPendingChallengePoints = async () => {
      let pending: PendingChallengePointClaim[] = [];
      try {
        const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
        if (Array.isArray(parsed)) pending = parsed.filter((item): item is PendingChallengePointClaim =>
          Boolean(item) && typeof item === 'object' &&
          typeof (item as PendingChallengePointClaim).challengeType === 'string' &&
          typeof (item as PendingChallengePointClaim).periodKey === 'string' &&
          (item as PendingChallengePointClaim).periodKey === challengePointPeriodKey((item as PendingChallengePointClaim).challengeType)
        );
      } catch { pending = []; }
      if (!active || !pending.length) return;
      const remaining: PendingChallengePointClaim[] = [];
      for (const item of pending) {
        try {
          const result = await claimChallengePoints(item.challengeType);
          if (!result.claimed && !result.alreadyClaimed && !result.eligible) remaining.push(item);
        } catch (error) {
          console.warn('Pending challenge point claim will retry:', error);
          remaining.push(item);
        }
      }
      if (active) {
        try {
          if (remaining.length) localStorage.setItem(storageKey, JSON.stringify(remaining));
          else localStorage.removeItem(storageKey);
        } catch {}
      }
    };
    void syncPendingChallengePoints();
    const retry = window.setInterval(() => void syncPendingChallengePoints(), 60_000);
    return () => { active = false; window.clearInterval(retry); };
  }, [user?.id, isOnline]);

  const previewTimerRef = useRef<number | null>(null);
  const activityCheckinClaimedRef = useRef(false);
  const activityCheckinInFlightRef = useRef(false);
  const pendingFocusRewardSyncRef = useRef(false);
  const activityRewardDeliveryInFlightRef = useRef(false);
  const seasonRewardDeliveryInFlightRef = useRef(false);
  const activityRewardDeliveryFailedRef = useRef(false);
  const seasonRewardDeliveryFailedRef = useRef(false);
  const seasonRewardDeliveryRequestedRef = useRef(false);
  const walletBootstrapPromiseRef = useRef<Promise<boolean> | null>(null);
  const walletSpendSyncInFlightRef = useRef(false);
  const walletBootstrapUserRef = useRef<string | null>(null);
  const walletAccountBlockedUsersRef = useRef<Set<string>>(new Set());
  const walletDeviceBlockedUsersRef = useRef<Set<string>>(new Set());
  const activityRewardDeliveryRequestedRef = useRef(false);
  const activityRewardSettingsSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [profileReady, setProfileReady] = useState(!supabaseConfigured);
  const [needsUsername, setNeedsUsername] = useState(false);
  const [profileDisplayName, setProfileDisplayName] = useState('');
  const [profileUsername, setProfileUsername] = useState('');
  const [profileAvatarUrl, setProfileAvatarUrl] = useState('');
  const [profilePoints, setProfilePoints] = useState(0);
  const [profileVerified, setProfileVerified] = useState(false);
  const [profileShowOnlineStatus, setProfileShowOnlineStatus] = useState(true);
  const [profileReturnView, setProfileReturnView] = useState<View>('Home');
  const [settingsActiveSection, setSettingsActiveSection] = useState('appearance');
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [offlineProfile, setOfflineProfile] = useState<OfflineProfileSnapshot | null>(() => readOfflineProfile());

  // Load the account-scoped Focus completion alarm after auth/profile hydration.
  useEffect(() => {
    const ownerId = user?.id ?? offlineProfile?.id;
    if (!ownerId) { setEquippedFocusAlarmId('focus-alarm:default'); return; }
    try {
      const saved = localStorage.getItem(focusAlarmStorageKey(ownerId));
      setEquippedFocusAlarmId(FOCUS_ALARMS.some(item => item.id === saved) ? String(saved) : 'focus-alarm:default');
    } catch {
      setEquippedFocusAlarmId('focus-alarm:default');
    }
  }, [user?.id, offlineProfile?.id]);

  useEffect(() => { dataRef.current = data; }, [data]);
  useEffect(() => {
    if (!data || !user?.id) return;
    let active = true;
    void claimWalletOwner(user.id).then(ownedData => {
      if (!active) return;
      walletAccountBlockedUsersRef.current.delete(user.id);
      setData(ownedData);
      dataRef.current = ownedData;
    }).catch(ownershipError => {
      if (!active) return;
      const message = ownershipError instanceof Error
        ? ownershipError.message
        : String(ownershipError);
      if (message.includes('belongs to another signed-in account')) {
        walletAccountBlockedUsersRef.current.add(user.id);
      }
      setNotice(message);
    });
    return () => { active = false; };
  }, [data?.wallet_owner_user_id, user?.id]);

  const notificationOwnerId = user?.id ?? 'local-device';

  useEffect(() => {
    setNotifications(readInboxNotifications(notificationOwnerId));
  }, [notificationOwnerId]);

  useEffect(() => {
    const client = supabase;
    if (!user?.id || !client) return;
    let active = true;
    const loadRemoteInbox = async () => {
      const { data: rows, error } = await client
        .from('user_notifications')
        .select('id, kind, title, body, created_at, read_at')
        .eq('user_id', user.id)
        .is('dismissed_at', null)
        .order('created_at', { ascending: false })
        .limit(40);
      if (!active || error || !rows) return;
      const remoteItems: InboxNotification[] = rows.map(row => ({
        id: `server:${row.id}`,
        remoteId: row.id,
        kind: row.kind as InboxNotification['kind'],
        title: row.title,
        body: row.body,
        createdAt: new Date(row.created_at).getTime(),
        unread: !row.read_at,
      }));
      setNotifications(current => [...remoteItems, ...current.filter(item => !item.remoteId)].slice(0, 40));
    };
    void loadRemoteInbox();
    const timer = window.setInterval(() => void loadRemoteInbox(), 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [user?.id]);

  useEffect(() => {
    saveInboxNotifications(notificationOwnerId, notifications);
  }, [notificationOwnerId, notifications]);

  function pushInboxNotification(item: Omit<InboxNotification, 'createdAt' | 'unread'>) {
    setNotifications(current => {
      if (current.some(existing => existing.id === item.id)) return current;
      return [
        { ...item, createdAt: Date.now(), unread: true },
        ...current,
      ].slice(0, 40);
    });
  }

  function markAllNotificationsRead() {
    setNotifications(current => current.map(item => ({ ...item, unread: false })));
    if (user?.id && supabase) {
      void supabase.from('user_notifications').update({ read_at: new Date().toISOString() })
        .eq('user_id', user.id).is('read_at', null).is('dismissed_at', null);
    }
  }

  function markNotificationRead(id: string) {
    setNotifications(current => current.map(item =>
      item.id === id ? { ...item, unread: false } : item
    ));
    const remoteId = notifications.find(item => item.id === id)?.remoteId;
    if (remoteId && user?.id && supabase) {
      void supabase.from('user_notifications').update({ read_at: new Date().toISOString() })
        .eq('id', remoteId).eq('user_id', user.id);
    }
  }

  async function dismissNotification(id: string) {
    const item = notifications.find(entry => entry.id === id);
    setNotifications(current => current.filter(entry => entry.id !== id));
    const remoteId = item?.remoteId;
    if (!remoteId || !user?.id || !supabase) return;

    try {
      const { data: dismissed, error } = await supabase.rpc('dismiss_user_notification', {
        p_notification_id: remoteId,
      });
      if (error) throw error;
      if (Number(dismissed ?? 0) !== 1) {
        throw new Error('The inbox message could not be dismissed on the server.');
      }
    } catch (error) {
      console.warn('Could not persist inbox dismissal:', error);
      setNotice('This inbox message could not be dismissed permanently. Check your connection and try again.');
    }
  }

  const unreadNotificationCount = notifications.filter(item => item.unread).length;

  useEffect(() => {
    let active = true;
    void getVersion().then(version => {
      if (!active) return;
      const note = RELEASE_NOTES[version];
      if (!note) return;

      let seen = false;
      try {
        seen = localStorage.getItem(`${RELEASE_NOTE_SEEN_PREFIX}:${version}`) === '1';
      } catch {}

      if (seen) return;

      pushInboxNotification({
        id: `release-note:${version}`,
        kind: 'update',
        title: note.title,
        body: note.body,
      });

      try {
        localStorage.setItem(`${RELEASE_NOTE_SEEN_PREFIX}:${version}`, '1');
      } catch {}
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!update) return;

    pushInboxNotification({
      id: `release:${update.version}`,
      kind: 'update',
      title: `Liba Bilancia ${update.version} is available`,
      body: 'A new release is ready. Open this notification to download or install it.',
      action: 'update',
    });
  }, [update?.version]);

  useEffect(() => {
    if (!user?.id || !leaderboard.length) return;

    const me = leaderboard.find(row => row.user_id === user.id);
    if (!me) return;

    const points = Number(me.total_points ?? 0);
    const unlocked = getProfileMilestones(points);
    if (!unlocked.length) return;

    let lastNotifiedPoints = 0;
    try {
      lastNotifiedPoints = Number(localStorage.getItem(`${NOTIFICATION_MILESTONE_KEY}:${user.id}`) || '0');
    } catch {}

    const newlyUnlocked = unlocked.filter(item => item.points > lastNotifiedPoints);
    if (!newlyUnlocked.length) return;

    const highest = newlyUnlocked[newlyUnlocked.length - 1];

    try {
      localStorage.setItem(`${NOTIFICATION_MILESTONE_KEY}:${user.id}`, String(highest.points));
    } catch {}

    pushInboxNotification({
      id: `milestone:${user.id}:${highest.id}`,
      kind: 'milestone',
      title: newlyUnlocked.length === 1
        ? `Milestone unlocked — ${highest.label}`
        : 'Multiple milestones unlocked',
      body: newlyUnlocked.length === 1
        ? `You reached ${formatPoints(highest.points)} leaderboard points. Your ${highest.title} prestige is now visible to everyone.`
        : `You unlocked ${newlyUnlocked.map(item => item.label).join(', ')}. Your public profile prestige is now visible to everyone.`,
    });
  }, [leaderboard, user?.id]);
  useEffect(() => {
    let alive = true;
    void invoke<ActivityRecord[]>('get_wellbeing_records').then(records => { if (alive) setActivityRecords(records); }).catch(error => { console.warn('Could not load wellbeing history:', error); });
    return () => { alive = false; };
  }, []);
  useEffect(() => () => { if (activityTimerRef.current) window.clearInterval(activityTimerRef.current); }, []);
  useEffect(() => {
    if (activitySession && view !== 'Wellbeing') setView('Wellbeing');
  }, [activitySession, view]);

  useEffect(() => {
    if (!activitySession || activitySession.paused) return;
    if (activityTimerRef.current) window.clearInterval(activityTimerRef.current);
    activityTimerRef.current = window.setInterval(() => {
      setActivitySession(current => current ? { ...current, elapsed: Math.max(0, (Date.now() - current.startedAt) / 1000) } : current);
    }, 250);
    return () => { if (activityTimerRef.current) window.clearInterval(activityTimerRef.current); };
  }, [activitySession?.id, activitySession?.startedAt, activitySession?.paused]);

  useEffect(() => {
    if (!activitySession) return;
    const activity = activityDefinition(activitySession.id);
    const total = activity.minutes * 60;
    const targetBackendStep = Math.min(3, Math.floor((activitySession.elapsed / Math.max(1, total)) * 4));
    if (targetBackendStep <= activityBackendStepRef.current || activityBackendSyncRef.current) return;
    let cancelled = false;
    activityBackendSyncRef.current = true;
    void (async () => {
      try {
        while (activityBackendStepRef.current < targetBackendStep) {
          await invoke('advance_wellbeing_step');
          activityBackendStepRef.current += 1;
        }
        if (!cancelled) setActivitySession(current => current ? { ...current, step: activityBackendStepRef.current } : current);
      } catch (error) {
        console.warn('Could not advance wellbeing activity automatically:', error);
      } finally {
        activityBackendSyncRef.current = false;
      }
    })();
    return () => { cancelled = true; };
  }, [activitySession?.id, activitySession?.elapsed]);


  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const sync = () => setSystemPrefersDark(media.matches);
    media.addEventListener?.('change', sync);
    return () => media.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    const themeId = themePreview ?? data?.settings.theme ?? 'theme:obsidian';
    const index = themeIndexFromId(themeId);
    const named = themeById(themeId);
    const baseName = named.name.replace(/ (Core|Flux)$/,'');
    const styleTheme = themeForIndex(index, baseName);
    const root = document.documentElement;
    root.dataset.theme = themeId.replace('theme:', '');
    root.dataset.appearance = resolvedAppearance;
    root.dataset.frame = data?.settings.equippedFrame ?? 'frame:classic';
    root.dataset.effect = data?.settings.equippedEffect ?? 'effect:clean';
    root.dataset.mode = (data?.settings.mode ?? 'Smart').replace(' ', '-');

    // Reward themes control the accent and typography. Appearance controls the
    // surfaces independently so a reward can never force a dark/light mode.
    root.style.setProperty('--accent', named?.accent ?? styleTheme.accent);
    root.style.setProperty('--accent2', styleTheme.accent2);
    const surface = resolvedAppearance === 'light'
      ? {
          bg: `color-mix(in srgb, #eef2f5 94%, ${styleTheme.accent} 6%)`,
          panel: `color-mix(in srgb, #f8fafb 96%, ${styleTheme.accent} 4%)`,
          panel2: `color-mix(in srgb, #f0f4f6 96%, ${styleTheme.accent2} 4%)`,
          line: `color-mix(in srgb, #cbd3dc 88%, ${styleTheme.accent} 12%)`,
          text: '#263142',
          muted: '#697789'
        }
      : {
          bg: styleTheme.bg,
          panel: styleTheme.panel,
          panel2: styleTheme.panel2,
          line: styleTheme.line,
          text: styleTheme.text,
          muted: '#a8b2c3'
        };
    root.style.setProperty('--bg', surface.bg);
    root.style.setProperty('--panel', surface.panel);
    root.style.setProperty('--panel2', surface.panel2);
    root.style.setProperty('--line', surface.line);
    root.style.setProperty('--text', surface.text);
    root.style.setProperty('--muted', surface.muted);

    const paidFont = named.price > 0 ? PAID_FONT_STACKS[index % PAID_FONT_STACKS.length] : '"Open Sans", "Segoe UI", sans-serif';
    const themeFont = THEME_FONTS[baseName] ?? ['"Segoe UI Variable Text", "Segoe UI", sans-serif','Aptos, "Segoe UI", sans-serif','Candara, "Segoe UI", sans-serif','Trebuchet MS, "Segoe UI", sans-serif','Bahnschrift, "Segoe UI", sans-serif','Cambria, "Segoe UI", sans-serif'][Math.max(0,index)%6] ?? paidFont;
    root.style.setProperty('--app-font', themeFont);
    root.style.setProperty('--display-font', themeFont);
    const FONT_SCALE: Record<string, number> = { Aurora: .98, Sunset: .94, Cyber: .94, Violet: 1, Nebula: .98, Velvet: .94, Copper: .98, Quartz: .96, Pearl: .96, Onyx: .98, Circuit: .94, Prism: .98 };
    root.style.setProperty('--font-scale', String(FONT_SCALE[baseName] ?? 1));
    root.style.setProperty('--theme-accent-soft', `color-mix(in srgb, ${named?.accent ?? styleTheme.accent} 13%, transparent)`);
    root.style.setProperty('--theme-accent-faint', `color-mix(in srgb, ${styleTheme.accent2} 9%, transparent)`);
  }, [data?.settings.theme, data?.settings.equippedFrame, data?.settings.equippedEffect, themePreview, resolvedAppearance]);

  function changeAppearance(value: AppearancePreference) {
    setAppearance(value);
    try { localStorage.setItem(APPEARANCE_STORAGE_KEY, value); } catch { /* preference remains in memory for this session */ }
  }


  useEffect(() => { if (data?.settings.deepFocusBlockedApps) setFocusApps(data.settings.deepFocusBlockedApps.filter(isProtectedCandidate)); }, [data?.settings.deepFocusBlockedApps]);

  async function refreshProtectionApps() {
    setProtectionAppsLoading(true);
    setProtectionAppsError('');
    try {
      const apps = await invoke<{ name: string; exe: string; installed?: boolean }[]>('get_protection_apps');
      setProtectionApps(apps.filter(app => isProtectedCandidate(app.exe)));
    } catch (error) {
      console.error('Could not load installed apps:', error);
      setProtectionAppsError(error instanceof Error ? error.message : String(error));
    } finally {
      setProtectionAppsLoading(false);
    }
  }

  async function refreshRunningApps() {
    setRunningAppsLoading(true);
    setRunningAppsError('');
    try {
      const apps = await getRunningApps();
      // The chooser shows only apps with visible windows right now. Keep the
      // user's saved blocklist separately so a selected app stays protected
      // if it is reopened after Focus begins.
      setRunningApps(apps);
    } catch (error) {
      console.error('Could not load currently running apps:', error);
      setRunningAppsError(error instanceof Error ? error.message : String(error));
    } finally { setRunningAppsLoading(false); }
  }

  useEffect(() => {
    if (view !== 'Focus') return;
    void refreshRunningApps();
  }, [view]);
  useEffect(() => {
    if (view !== 'Control') return;
    void refreshProtectionApps();
  }, [view]);
  useEffect(() => () => { if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current); }, []);

  useEffect(() => {
    const sync = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => { window.removeEventListener('online', sync); window.removeEventListener('offline', sync); };
  }, []);

  useEffect(() => {
    if (!isOnline) return;
    let alive = true;
    void check({ timeout: 45000 }).then((next) => {
      if (alive && next) setUpdate(next);
    }).catch(() => {
      // Automatic checks stay quiet; Settings has the explicit diagnostic path.
    });
    return () => { alive = false; };
  }, [isOnline]);

  useEffect(() => {
    if (!user || !profileReady || needsUsername) return;
    const key = `liba-bilancia-onboarding-v1:${user.id}`;
    try {
      if (localStorage.getItem(key) === 'done') return;
    } catch { return; }
    const createdAt = Date.parse(user.created_at ?? '');
    const lastSignIn = Date.parse(user.last_sign_in_at ?? '');
    const recentlyCreated = Number.isFinite(createdAt) && Date.now() - createdAt < 24 * 60 * 60 * 1000;
    const firstSignIn = !Number.isFinite(lastSignIn) || (Number.isFinite(createdAt) && Math.abs(lastSignIn - createdAt) < 24 * 60 * 60 * 1000);
    if (recentlyCreated && firstSignIn) setShowOnboarding(true);
  }, [user?.id, user?.created_at, user?.last_sign_in_at, profileReady, needsUsername]);

  function finishOnboarding() {
    if (user) {
      try { localStorage.setItem(`liba-bilancia-onboarding-v1:${user.id}`, 'done'); } catch { /* onboarding still closes */ }
    }
    setShowOnboarding(false);
  }

  function restartWorkshop() {
    if (!user) return;
    try { localStorage.removeItem(`liba-bilancia-onboarding-v1:${user.id}`); } catch { /* workshop can still open */ }
    setView('Home');
    setShowOnboarding(true);
    setNotice('Workshop restarted.');
  }


  async function dismissAvailableUpdate() {
    if (updateBusy) return;
    const pending = update;
    setUpdate(null);
    setUpdateDownloaded(false);
    setUpdateDownloadedBytes(0);
    setUpdateContentLength(null);
    setUpdatePhase('idle');
    setUpdateError('');
    if (pending) { try { await pending.close(); } catch (error) { console.warn('Could not release the dismissed update:', error); } }
  }

  function updaterErrorMessage(error: unknown) {
    if (error instanceof Error) return `${error.name}: ${error.message}${error.stack ? `\n${error.stack}` : ''}`;
    if (typeof error === 'string') return error;
    try { return JSON.stringify(error, Object.getOwnPropertyNames((error ?? {}) as object), 2); }
    catch { return String(error); }
  }

  async function downloadAvailableUpdate() {
    if (!update || updateBusy || updateDownloaded) return;
    if (!isOnline) { setUpdateError('Connect to the internet before downloading the update.'); return; }
    setUpdateBusy(true);
    setUpdatePhase('downloading');
    setUpdateError('');
    setUpdateDownloadedBytes(0);
    setUpdateContentLength(null);
    let downloadedBytes = 0;
    let totalBytes: number | null = null;
    try {
      await update.download((event) => {
        if (event.event === 'Started') {
          totalBytes = event.data.contentLength ?? null;
          setUpdateContentLength(totalBytes);
          setNotice(`Downloading Liba Bilancia ${update.version}…`);
        } else if (event.event === 'Progress') {
          downloadedBytes += event.data.chunkLength;
          setUpdateDownloadedBytes(downloadedBytes);
        } else if (event.event === 'Finished') {
          setNotice('Download complete. The update is ready to install.');
        }
      }, { timeout: 300000 });
      setUpdateDownloadedBytes(totalBytes && totalBytes > 0 ? totalBytes : downloadedBytes);
      setUpdateDownloaded(true);
      setUpdatePhase('ready');
      setNotice(`Liba Bilancia ${update.version} downloaded. Install it when you are ready.`);
    } catch (error) {
      console.error('Liba Bilancia updater download failed:', error);
      setUpdatePhase('idle');
      setUpdateError(updaterErrorMessage(error));
      setNotice('The update download failed. Details are shown in the update panel.');
    } finally { setUpdateBusy(false); }
  }

  async function installAvailableUpdate() {
    if (!update || !updateDownloaded || updateBusy) return;
    setUpdateBusy(true);
    setUpdatePhase('installing');
    setUpdateError('');
    setNotice('Starting the Windows installer. Liba Bilancia will close while the update is applied.');
    try {
      await update.install();
    } catch (error) {
      console.error('Liba Bilancia updater installation failed:', error);
      setUpdatePhase('ready');
      setUpdateError(updaterErrorMessage(error));
      setNotice('The installer could not be started. Your downloaded update is still ready to retry.');
      setUpdateBusy(false);
    }
  }

  async function checkForUpdates() {
    if (!isOnline) { setNotice('You are offline. Liba Bilancia can still track locally, but update checks need internet.'); return; }
    setUpdateBusy(true);
    try {
      const next = await check({ timeout: 45000 });
      if (next) {
        if (update) { try { await update.close(); } catch { /* ignore old updater resource */ } }
        setUpdate(next);
        setUpdateDownloaded(false);
        setUpdateDownloadedBytes(0);
        setUpdateContentLength(null);
        setUpdatePhase('idle');
        setUpdateError('');
        setNotice(`Liba Bilancia ${next.version} is available.`);
      } else {
        if (update) { try { await update.close(); } catch { /* ignore old updater resource */ } }
        setUpdate(null);
        setUpdateDownloaded(false);
        setUpdateDownloadedBytes(0);
        setUpdateContentLength(null);
        setUpdatePhase('idle');
        setUpdateError('');
        setNotice('Liba Bilancia is up to date.');
      }
    } catch (error) {
      console.error('Liba Bilancia update check failed:', error);
      setNotice(`Update check failed. ${updaterErrorMessage(error)}`);
    } finally { setUpdateBusy(false); }
  }


  useEffect(() => {
    let dispose: () => void = () => undefined;
    let alive = true;

    const applyOfflineSnapshot = (snapshot: OfflineProfileSnapshot | null, nextUser?: User | null) => {
      const fallbackDisplay = snapshot?.displayName ||
        nextUser?.user_metadata?.name ||
        nextUser?.user_metadata?.full_name ||
        nextUser?.email?.split('@')[0] ||
        'Liba Bilancia';
      setOfflineProfile(snapshot);
      setProfileDisplayName(fallbackDisplay);
      setProfileUsername('');
      setProfileAvatarUrl(snapshot?.avatarUrl || '');
      setProfilePoints(0);
      setProfileVerified(Boolean(nextUser?.email_confirmed_at));
      setProfileShowOnlineStatus(true);
      setNeedsUsername(false);
      setProfileReady(true);
    };

    const hydrateProfile = async (nextSession: Session | null) => {
      if (!alive) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setAuthReady(true);

      const cached = readOfflineProfile();

      if (!nextSession?.user || !supabase) {
        if (cached) {
          applyOfflineSnapshot(cached, null);
        } else {
          setOfflineProfile(null);
          setNeedsUsername(false);
          setProfileDisplayName('');
          setProfileUsername('');
          setProfileAvatarUrl('');
          setProfilePoints(0);
          setProfileVerified(false);
          setProfileShowOnlineStatus(true);
          setProfileReady(true);
        }
        return;
      }

      if (!navigator.onLine) {
        applyOfflineSnapshot(cached, nextSession.user);
        return;
      }

      setOfflineProfile(null);
      setProfileReady(false);

      if (cached?.id?.startsWith(OFFLINE_GUEST_PREFIX) && cached.id !== nextSession.user.id) {
        migrateOfflineFocusQueueOwner(cached.id, nextSession.user.id);
      }

      try {
        await ensureProfile(nextSession.user);
        const profile = await getCurrentProfile();
        if (!alive) return;

        const username = profile?.username?.trim() ?? '';
        const generatedUsername = /^user_[0-9a-f]{8}$/i.test(username);
        setProfileUsername(username);
        setNeedsUsername(!username || generatedUsername);

        if (profile) {
          setProfileAvatarUrl(profile.avatar_url ?? '');
          setProfilePoints(Number(profile.points ?? 0));
          setProfileVerified(Boolean(profile.is_verified ?? nextSession.user.email_confirmed_at));
          setProfileShowOnlineStatus(profile.show_online_status !== false);
          const googleNames = new Set([
            nextSession.user.user_metadata?.full_name,
            nextSession.user.user_metadata?.name,
            nextSession.user.email?.split('@')[0],
            'Liba Bilancia user',
            'Liba Bilancia User',
          ].filter(Boolean).map((value) => String(value)));

          const nextDisplay = googleNames.has(profile.display_name) && !generatedUsername
            ? (profile.username || profile.display_name)
            : (profile.display_name || username);

          if (nextDisplay && nextDisplay !== profile.display_name) {
            try { await updateProfileDisplayName(nextDisplay); } catch {}
          }

          setProfileDisplayName(nextDisplay);
          saveOfflineProfile({
            id: nextSession.user.id,
            displayName: nextDisplay,
            avatarUrl: profile.avatar_url ?? '',
            savedAt: Date.now(),
          });
        } else {
          const fallback = nextSession.user.user_metadata?.name ||
            nextSession.user.user_metadata?.full_name ||
            nextSession.user.email?.split('@')[0] ||
            'Liba Bilancia';
          setProfileDisplayName(fallback);
          setProfileUsername('');
          setProfilePoints(0);
          setProfileVerified(Boolean(nextSession.user.email_confirmed_at));
          setProfileShowOnlineStatus(true);
          saveOfflineProfile({
            id: nextSession.user.id,
            displayName: fallback,
            avatarUrl: '',
            savedAt: Date.now(),
          });
        }
      } catch (error) {
        console.warn('Profile hydration failed; using local profile snapshot:', error);
        const snapshot = cached || {
          id: nextSession.user.id,
          displayName: nextSession.user.user_metadata?.name ||
            nextSession.user.user_metadata?.full_name ||
            nextSession.user.email?.split('@')[0] ||
            'Liba Bilancia',
          avatarUrl: '',
          savedAt: Date.now(),
        };
        applyOfflineSnapshot(snapshot, nextSession.user);
      } finally {
        if (alive) setProfileReady(true);
      }
    };

    if (!supabase) {
      setAuthReady(true);
      setOfflineProfile(readOfflineProfile());
      setProfileReady(true);
      return () => { alive = false; dispose(); };
    }

    const { data: listener } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
        setNotice('Choose a new password to finish resetting your account.');
      } else if (event === 'SIGNED_OUT') {
        setPasswordRecovery(false);
        setOfflineProfile(null);
        setProfileUsername('');
        setProfilePoints(0);
        setProfileShowOnlineStatus(true);
        clearOfflineProfile();
      }
      void hydrateProfile(next);
    });

    void setupDeepLinkAuth().then((cleanup) => { dispose = cleanup; });
    const current = supabase.auth.getSession().then(({ data: result }) => hydrateProfile(result.session));
    return () => { alive = false; dispose(); void current; listener.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    activityCheckinClaimedRef.current = false;
  }, [new Date().toDateString()]);

  useEffect(() => {
    if (!data || !user || !supabase || !isOnline || activityCheckinClaimedRef.current) return;
    void claimDailyCheckin();
  }, [data, user?.id, isOnline]);

  useEffect(() => {
    if (!data || !user || !supabase || !isOnline) return;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    void syncActivityRewardSettingsInOrder(data.settings.dailyFocusTargetMinutes, timezone)
      .catch(error => console.warn('Activity reward settings sync will retry:', error));
  }, [data?.settings.dailyFocusTargetMinutes, user?.id, isOnline]);

  useEffect(() => {
    if (!user || !isOnline) return;
    const pending = readPendingDailyFocusTarget(user.id);
    if (!pending) return;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
    if (pending.localDate !== todayKey) {
      clearPendingDailyFocusTarget(user.id);
      return;
    }
    void setDailyFocusRewardTarget(pending.target, pending.timezone || timezone)
      .then(() => clearPendingDailyFocusTarget(user.id))
      .catch(error => console.warn('Pending explicit daily Focus target will retry:', error));
  }, [user?.id, isOnline]);

  useEffect(() => {
    if (!data || !user || !supabase || !isOnline) return;
    void syncPendingActivityRewardGrants();
  }, [data, user?.id, isOnline]);

  useEffect(() => {
    if (!data || !user || !supabase || !isOnline) return;
    void syncPendingSeasonWalletRewardGrants();
  }, [data, user?.id, isOnline]);

  async function deliverPendingActivityGrantsBeforeWalletImport(deviceId: string) {
    const grants = await reserveActivityRewardGrants(deviceId);
    for (const grant of grants) {
      const committed = await commitActivityRewardDelivery(grant.grant_id, deviceId);
      if (!committed) continue;
      const next = await applyActivityRewardGrant(grant.grant_id, grant.amount);
      setData(next);
      dataRef.current = next;
      const confirmed = await confirmActivityRewardDelivery(grant.grant_id, deviceId);
      if (!confirmed) throw new Error('A pending activity reward could not be confirmed before wallet import.');
    }
  }

  async function deliverPendingSeasonGrantsBeforeWalletImport(deviceId: string) {
    const grants = await reserveSeasonWalletRewardGrants(deviceId);
    for (const grant of grants) {
      const committed = await commitSeasonWalletRewardDelivery(grant.grant_id, deviceId);
      if (!committed) continue;
      const next = await applyActivityRewardGrant(grant.grant_id, grant.amount);
      setData(next);
      dataRef.current = next;
      const confirmed = await confirmSeasonWalletRewardDelivery(grant.grant_id, deviceId);
      if (!confirmed) throw new Error('A pending season reward could not be confirmed before wallet import.');
    }
  }

  function walletOwnerMatchesCurrentUser(): boolean {
    const userId = user?.id;
    if (userId && (
      walletAccountBlockedUsersRef.current.has(userId)
      || walletDeviceBlockedUsersRef.current.has(userId)
      || dataRef.current?.wallet_device_blocked_user_id === userId
      || data?.wallet_device_blocked_user_id === userId
    )) return false;
    const owner = dataRef.current?.wallet_owner_user_id ?? data?.wallet_owner_user_id ?? null;
    return !owner || (!!userId && owner === userId);
  }

  function walletUserIdForLocalReward(): string | null {
    const userId = user?.id;
    if (userId && (
      walletAccountBlockedUsersRef.current.has(userId)
      || walletDeviceBlockedUsersRef.current.has(userId)
      || dataRef.current?.wallet_device_blocked_user_id === userId
      || data?.wallet_device_blocked_user_id === userId
    )) return null;
    return userId ?? null;
  }

  async function syncWalletPurchaseInventory() {
    if (!user || !supabase || !isOnline) return;
    const inventory = await getWalletPurchaseInventory();
    const rewardIds = inventory
      .filter(item => item.source_type === 'reward_purchase' && item.purchase_scope === 'account')
      .map(item => item.source_id)
      .filter(id => ['theme:', 'frame:', 'effect:', 'focus-alarm:'].some(prefix => id.startsWith(prefix)));
    const next = await syncServerWalletInventory(user.id, rewardIds);
    setData(next);
    dataRef.current = next;
  }

  async function ensureServerWalletBootstrap(): Promise<boolean> {
    if (!dataRef.current || !user || !supabase || !isOnline) return false;
    if (walletAccountBlockedUsersRef.current.has(user.id)) return false;
    if (walletBootstrapUserRef.current === user.id) return true;
    if (walletBootstrapPromiseRef.current) return walletBootstrapPromiseRef.current;

    const task = (async () => {
      try {
        const ownedData = await claimWalletOwner(user.id);
        setData(ownedData);
        dataRef.current = ownedData;
      } catch (ownershipError) {
        const message = ownershipError instanceof Error
          ? ownershipError.message
          : String(ownershipError);
        if (message.includes('belongs to another signed-in account')) {
          walletAccountBlockedUsersRef.current.add(user.id);
        }
        setNotice(message || 'This local wallet could not be claimed by the signed-in account.');
        return false;
      }
      await registerWalletDevice();
      let status = await getLegacyWalletImportStatus();

      if (!status?.imported) {
        // Drain already-claimed grants before measuring the legacy opening
        // balance. This avoids both losing undelivered rewards and double
        // crediting a grant that was applied locally before a crash.
        const deviceId = getWalletDeviceId();
        await deliverPendingActivityGrantsBeforeWalletImport(deviceId);
        await deliverPendingSeasonGrantsBeforeWalletImport(deviceId);

        const localData = dataRef.current;
        if (!localData) return false;
        const pendingCredits = localData.wallet_outbox
          .filter(item => item.transaction_type === 'pending_credit')
          .reduce((sum, item) => sum + item.amount, 0);
        const pendingDebits = localData.wallet_outbox
          .filter(item => item.transaction_type === 'pending_debit' || item.transaction_type === 'pending_exchange')
          .reduce((sum, item) => sum + item.amount, 0);
        const openingBalance = Math.max(0, localData.settings.coins - pendingCredits + pendingDebits);
        const importKey = `liba-bilancia:wallet-legacy-import:v1:${user.id}`;
        let importId = localStorage.getItem(importKey);
        if (!importId) {
          importId = crypto.randomUUID();
          localStorage.setItem(importKey, importId);
        }
        await importLegacyWalletBalance(openingBalance, importId);
        status = await getLegacyWalletImportStatus();
      }

      if (!status?.imported) {
        throw new Error('The server did not confirm the opening Balance Coin import.');
      }

      const isLegacyImportDevice = status.imported_device_id === getWalletDeviceId();
      const hasPendingWalletTransactions = (dataRef.current?.wallet_outbox ?? []).length > 0;
      const hasEnrolledServerWallet = dataRef.current?.wallet_server_version != null;

      if (!hasPendingWalletTransactions) {
        const snapshot = await getServerWalletState();
        try {
          const reconciledData = await applyServerWalletSnapshot(
            user.id,
            snapshot.account_balance,
            snapshot.wallet_version,
            isLegacyImportDevice,
          );
          setData(reconciledData);
          dataRef.current = reconciledData;
        } catch (snapshotError) {
          if (!isLegacyImportDevice && !hasEnrolledServerWallet) {
            walletDeviceBlockedUsersRef.current.add(user.id);
            try {
              const blockedData = await setWalletDeviceBlocked(user.id);
              setData(blockedData);
              dataRef.current = blockedData;
            } catch (blockError) {
              console.warn('Could not persist the wallet device block:', blockError);
            }
            setNotice('This device has an older local Balance Coin balance or unsynced progress. Nothing was overwritten. Open the original device and sync it first; this device needs a safe reconciliation before it can use the shared wallet.');
            return false;
          }
          throw snapshotError;
        }
      } else if (!isLegacyImportDevice && !hasEnrolledServerWallet) {
        walletDeviceBlockedUsersRef.current.add(user.id);
        try {
          const blockedData = await setWalletDeviceBlocked(user.id);
          setData(blockedData);
          dataRef.current = blockedData;
        } catch (blockError) {
          console.warn('Could not persist the wallet device block:', blockError);
        }
        setNotice('This device has pending local wallet transactions. They must be reconciled before it can join the shared wallet. Nothing was overwritten.');
        return false;
      }

      if (dataRef.current?.wallet_server_version != null) {
        try {
          await syncWalletPurchaseInventory();
        } catch (inventoryError) {
          console.warn('Could not refresh purchased reward ownership yet:', inventoryError);
        }
      }

      if (dataRef.current?.wallet_device_blocked_user_id) {
        const unblockedData = await setWalletDeviceBlocked(null);
        setData(unblockedData);
        dataRef.current = unblockedData;
      }
      walletDeviceBlockedUsersRef.current.delete(user.id);

      let serverState = await getServerWalletState();
      const localCoins = dataRef.current?.settings.coins;
      if (localCoins != null && serverState.account_balance !== localCoins) {
        // Never overwrite local coins while older transaction paths are still
        // being migrated to the central ledger.
        setNotice('Your Balance Coin wallet is registered, but local and server balances differ. Your local balance has been kept safe while pending transactions are reconciled.');
      }

      const pendingLocalSpends = (dataRef.current?.wallet_outbox ?? [])
        .filter(item => item.transaction_type === 'pending_debit')
        .reduce((sum, item) => sum + item.amount, 0);
      const targetReserve = Math.min(500, Math.ceil(serverState.account_balance * 0.25));
      const requiredReserve = targetReserve + pendingLocalSpends;
      if (serverState.device_reserved_remaining < requiredReserve) {
        const reserveAmount = requiredReserve - serverState.device_reserved_remaining;
        if (reserveAmount > 0) {
          try {
            serverState = await reserveOfflineWalletAllowance(reserveAmount);
          } catch (reserveError) {
            console.warn('Could not top up the offline wallet allowance yet:', reserveError);
          }
        }
      }
      const localAllowance = Math.max(0, serverState.device_reserved_remaining - pendingLocalSpends);
      const allowanceData = await setWalletOfflineAllowance(localAllowance);
      setData(allowanceData);
      dataRef.current = allowanceData;

      walletAccountBlockedUsersRef.current.delete(user.id);
      walletDeviceBlockedUsersRef.current.delete(user.id);
      walletBootstrapUserRef.current = user.id;
      return true;
    })();

    walletBootstrapPromiseRef.current = task;
    try {
      return await task;
    } catch (bootstrapError) {
      console.warn('Server wallet bootstrap will retry:', bootstrapError);
      setNotice(bootstrapError instanceof Error
        ? bootstrapError.message
        : 'The Balance Coin wallet could not be prepared yet. Your local balance has been kept unchanged.');
      return false;
    } finally {
      if (walletBootstrapPromiseRef.current === task) walletBootstrapPromiseRef.current = null;
    }
  }

  useEffect(() => {
    if (!data || !user || !supabase || !isOnline ||
        walletBootstrapUserRef.current === user.id) return;
    void ensureServerWalletBootstrap().catch(error => {
      console.warn('Server wallet bootstrap will retry:', error);
    });
  }, [data?.settings.coins, user?.id, isOnline]);

  async function syncPendingWalletSpends() {
    if (!user || !supabase || !isOnline || walletSpendSyncInFlightRef.current) return;
    walletSpendSyncInFlightRef.current = true;
    const processedIds = new Set<string>();
    let syncFailed = false;
    try {
      if (!await ensureServerWalletBootstrap()) { syncFailed = true; return; }
      const pending = [...(dataRef.current?.wallet_outbox ?? [])];
      for (const item of pending) {
        let reservedRemaining: number;
        let exchangedPoints: number | null = null;

        if (item.transaction_type === 'pending_debit') {
          const result = await applyOfflineWalletSpend({
            transactionId: item.transaction_id,
            amount: item.amount,
            sourceType: item.source_type,
            sourceId: item.source_id,
            metadata: item.metadata,
          });
          reservedRemaining = result.device_reserved_remaining;
          if (result.already_owned) {
            const refunded = await refundPendingWalletPurchase(item.transaction_id);
            setData(refunded);
            dataRef.current = refunded;
            const remainingPendingDebits = refunded.wallet_outbox
              .filter(entry => entry.transaction_type === 'pending_debit')
              .reduce((sum, entry) => sum + entry.amount, 0);
            const reconciled = await setWalletOfflineAllowance(
              Math.max(0, reservedRemaining - remainingPendingDebits),
            );
            setData(reconciled);
            dataRef.current = reconciled;
            processedIds.add(item.transaction_id);
            setNotice('This item was already unlocked. Your Balance Coins have been restored.');
            continue;
          }
        } else if (item.transaction_type === 'pending_credit') {
          const result = await applyOfflineWalletCredit({
            transactionId: item.transaction_id,
            amount: item.amount,
            sourceType: item.source_type as 'focus_session' | 'wellbeing_completion' | 'challenge_reward',
            sourceId: item.source_id,
            metadata: item.metadata,
          });
          reservedRemaining = result.device_reserved_remaining;
        } else if (item.transaction_type === 'pending_exchange') {
          try {
            exchangedPoints = await exchangeBalanceCoinsForPoints(item.amount, item.transaction_id);
          } catch (exchangeError) {
            const code = exchangeError && typeof exchangeError === 'object' && 'code' in exchangeError
              ? (exchangeError as { code?: unknown }).code
              : null;
            if (typeof code === 'string' && code.length > 0) {
              try {
                const restored = await cancelPendingWalletExchange(item.transaction_id);
                processedIds.add(item.transaction_id);
                setData(restored);
                dataRef.current = restored;
                const message = exchangeError && typeof exchangeError === 'object' && 'message' in exchangeError
                  && typeof (exchangeError as { message?: unknown }).message === 'string'
                  ? (exchangeError as { message: string }).message
                  : 'The server rejected this exchange. Your Balance Coins were restored.';
                setNotice(message);
                continue;
              } catch (rollbackError) {
                console.error('Rejected exchange could not be restored locally:', rollbackError);
              }
            }
            throw exchangeError;
          }
          const state = await getServerWalletState();
          reservedRemaining = state.device_reserved_remaining;
        } else {
          console.warn('Unknown wallet outbox transaction type; leaving it queued:', item.transaction_type);
          syncFailed = true;
          continue;
        }

        if (item.transaction_type === 'pending_debit'
            && item.source_type === 'journal_cosmetic_purchase' && user?.id) {
          const cosmetic = JOURNAL_COSMETICS.find(entry => entry.id === item.source_id);
          if (!cosmetic) {
            throw new Error('A purchased Journal cosmetic is no longer in the local catalogue; its transaction remains queued.');
          }
          const currentCosmetics = readJournalCosmetics(user.id);
          if (!currentCosmetics.owned.includes(cosmetic.id)) {
            const nextCosmetics: JournalCosmeticsState = {
              ...currentCosmetics,
              owned: [...currentCosmetics.owned, cosmetic.id],
            };
            if (cosmetic.kind === 'cover') nextCosmetics.cover = cosmetic.id;
            if (cosmetic.kind === 'background') nextCosmetics.background = cosmetic.id;
            if (cosmetic.kind === 'font') nextCosmetics.font = cosmetic.id;
            localStorage.setItem(journalCosmeticsStorageKey(user.id), JSON.stringify(nextCosmetics));
            if (!readJournalCosmetics(user.id).owned.includes(cosmetic.id)) {
              throw new Error('The purchased Journal cosmetic could not be saved locally yet.');
            }
            window.dispatchEvent(new CustomEvent('journal-cosmetics-updated', { detail: { userId: user.id } }));
          }
        }

        const acknowledged = await acknowledgeWalletOutboxTransactions([item.transaction_id]);
        const remainingPendingDebits = acknowledged.wallet_outbox
          .filter(entry => entry.transaction_type === 'pending_debit')
          .reduce((sum, entry) => sum + entry.amount, 0);
        const next = await setWalletOfflineAllowance(
          Math.max(0, reservedRemaining - remainingPendingDebits),
        );
        setData(next);
        dataRef.current = next;
        processedIds.add(item.transaction_id);

        if (exchangedPoints !== null) {
          setNotice('Exchange complete — ' + item.amount.toLocaleString() + ' Balance Coins became ' + exchangedPoints.toLocaleString() + ' leaderboard points.');
          void refreshLeaderboard();
          void refreshSeasonProgress();
        }
      }

      if (!syncFailed
          && (dataRef.current?.wallet_outbox ?? []).length === 0
          && !activityRewardDeliveryInFlightRef.current
          && !seasonRewardDeliveryInFlightRef.current
          && !activityRewardDeliveryFailedRef.current
          && !seasonRewardDeliveryFailedRef.current
          && !activityRewardDeliveryRequestedRef.current
          && !seasonRewardDeliveryRequestedRef.current) {
        let rewardCreditsSynced = true;
        try {
          await syncDeliveredActivityRewardCredits();
        } catch (walletError) {
          rewardCreditsSynced = false;
          console.warn('Activity reward wallet credits must sync before refreshing the balance:', walletError);
        }
        try {
          const seasonRewardSync = await syncDeliveredSeasonRewardGrants();
          if (seasonRewardSync.credited_points > 0) void refreshLeaderboard();
          if (seasonRewardSync.credited_count > 0 || seasonRewardSync.credited_points > 0) {
            window.dispatchEvent(new Event('season-reward-grant-updated'));
          }
        } catch (walletError) {
          rewardCreditsSynced = false;
          console.warn('Season reward wallet credits and leaderboard points must sync before refreshing the balance:', walletError);
        }

        if (rewardCreditsSynced
            && !activityRewardDeliveryInFlightRef.current
            && !seasonRewardDeliveryInFlightRef.current
            && !activityRewardDeliveryFailedRef.current
            && !seasonRewardDeliveryFailedRef.current
            && !activityRewardDeliveryRequestedRef.current
            && !seasonRewardDeliveryRequestedRef.current
            && (dataRef.current?.wallet_outbox ?? []).length === 0) {
          const [snapshot, importStatus] = await Promise.all([
            getServerWalletState(),
            getLegacyWalletImportStatus(),
          ]);
          const reconciledData = await applyServerWalletSnapshot(
            user.id,
            snapshot.account_balance,
            snapshot.wallet_version,
            importStatus?.imported_device_id === getWalletDeviceId(),
          );
          setData(reconciledData);
          dataRef.current = reconciledData;
          try {
            await syncWalletPurchaseInventory();
          } catch (inventoryError) {
            console.warn('Could not refresh purchased reward ownership yet:', inventoryError);
          }
        }
      }
    } catch (error) {
      syncFailed = true;
      console.warn('Pending offline wallet transactions will retry:', error);
    } finally {
      walletSpendSyncInFlightRef.current = false;
      const hasNewTransactions = (dataRef.current?.wallet_outbox ?? [])
        .some(item => !processedIds.has(item.transaction_id));
      if (!syncFailed && hasNewTransactions && user && supabase && isOnline) {
        window.setTimeout(() => { void syncPendingWalletSpends(); }, 0);
      }
    }
  }

  async function ensureOfflineWalletAllowance(amount: number): Promise<boolean> {
    if (!data || amount <= 0) return true;
    const currentOwner = dataRef.current?.wallet_owner_user_id ?? data.wallet_owner_user_id;
    if (!walletOwnerMatchesCurrentUser()) return false;
    if (currentOwner && (!user || currentOwner !== user.id)) return false;
    if (user && supabase && currentOwner !== user.id) {
      if (!isOnline || !await ensureServerWalletBootstrap()) return false;
    }

    const currentAllowance = dataRef.current?.wallet_offline_allowance ?? data.wallet_offline_allowance;
    if (currentAllowance >= amount) return true;
    if (!user || !supabase || !isOnline) return false;
    if (!await ensureServerWalletBootstrap()) return false;

    const state = await getServerWalletState();
    const pending = (dataRef.current?.wallet_outbox ?? [])
      .filter(item => item.transaction_type === 'pending_debit')
      .reduce((sum, item) => sum + item.amount, 0);
    const shortfall = amount + pending - state.device_reserved_remaining;
    if (shortfall > 0) {
      const reserved = await reserveOfflineWalletAllowance(shortfall);
      const next = await setWalletOfflineAllowance(
        Math.max(0, reserved.device_reserved_remaining - pending),
      );
      setData(next);
      dataRef.current = next;
      return next.wallet_offline_allowance >= amount;
    }
    const next = await setWalletOfflineAllowance(Math.max(0, state.device_reserved_remaining - pending));
    setData(next);
    dataRef.current = next;
    return next.wallet_offline_allowance >= amount;
  }

  async function spendCoinsForOfflinePurchase(amount: number, sourceType: string, sourceId: string) {
    if (!data || !await ensureOfflineWalletAllowance(amount)) {
      throw new Error(isOnline
        ? 'The server could not reserve enough coins for this purchase.'
        : 'You do not have enough reserved coins for this offline purchase. Connect once to reserve an offline spending allowance.');
    }
    const next = await spendBalanceCoinsOffline(
      amount, crypto.randomUUID(), sourceType, sourceId,
      { source: sourceType, item_id: sourceId },
    );
    setData(next);
    dataRef.current = next;
    if (user && supabase && isOnline) void syncPendingWalletSpends();
    return next;
  }


  useEffect(() => {
    if (!data || !user || !supabase || !isOnline) return;
    void syncPendingWalletSpends();
  }, [data?.wallet_outbox.length, user?.id, isOnline]);

  useEffect(() => {
    if (!user?.id || !supabase || !isOnline) return;
    const refreshWalletWhenVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncPendingActivityRewardGrants();
        void syncPendingSeasonWalletRewardGrants();
        void syncPendingWalletSpends();
      }
    };
    window.addEventListener('focus', refreshWalletWhenVisible);
    document.addEventListener('visibilitychange', refreshWalletWhenVisible);
    return () => {
      window.removeEventListener('focus', refreshWalletWhenVisible);
      document.removeEventListener('visibilitychange', refreshWalletWhenVisible);
    };
  }, [user?.id, isOnline]);


  useEffect(() => {
    if (!data || !user || !supabase || !isOnline || pendingFocusRewardSyncRef.current) return;
    const pending = readPendingFocusRewardClaims(user.id);
    if (!pending.length) return;

    pendingFocusRewardSyncRef.current = true;
    void (async () => {
      const remaining: PendingFocusRewardClaim[] = [];
      let pointsClaimed = false;

      if (!await ensureServerWalletBootstrap()) {
        savePendingFocusRewardClaims(user.id, pending);
        return;
      }

      for (const claim of pending) {
        const { action } = claim;
        try {
          const current = dataRef.current ?? data;
          await syncActivityRewardSettingsInOrder(current.settings.dailyFocusTargetMinutes, Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
          const reward = await claimActivityReward(action);
          if (reward.claimed) {
            if (reward.points > 0) applyLeaderboardPointsDelta(reward.points);
            pointsClaimed = pointsClaimed || reward.points > 0;
          }
        } catch (error) {
          console.warn(`Pending activity reward ${action} will retry later:`, error);
          remaining.push(claim);
        }
      }

      savePendingFocusRewardClaims(user.id, remaining);
      await syncPendingActivityRewardGrants();
      if (pointsClaimed) {
        void refreshLeaderboard();
        void refreshSeasonProgress();
      }
    })().finally(() => {
      pendingFocusRewardSyncRef.current = false;
    });
  }, [data, user?.id, isOnline]);

  useEffect(()=>{
    if(!isOnline||!user||!supabase){setOnlineUserIds(new Set());return;}
    let active=true;
    const channel=supabase.channel('leaderboard-presence',{config:{presence:{key:user.id}}});
    let subscribed=false;
    const updatePresence=()=>{
      const ids=new Set<string>();
      for(const presences of Object.values(channel.presenceState())){
        for(const presence of presences){
          const id=(presence as {user_id?:unknown}).user_id;
          if(typeof id==='string')ids.add(id);
        }
      }
      if(active)setOnlineUserIds(ids);
    };
    const updateActivity=()=>{
      if(!subscribed)return;
      if(profileShowOnlineStatus&&document.visibilityState==='visible'&&document.hasFocus()){
        void channel.track({user_id:user.id,active_at:new Date().toISOString()});
      }else{
        void channel.untrack();
      }
    };
    channel.on('presence',{event:'sync'},updatePresence).subscribe(status=>{
      if(status==='SUBSCRIBED'){subscribed=true;updateActivity();}
    });
    document.addEventListener('visibilitychange',updateActivity);
    window.addEventListener('focus',updateActivity);
    window.addEventListener('blur',updateActivity);
    return()=>{active=false;subscribed=false;document.removeEventListener('visibilitychange',updateActivity);window.removeEventListener('focus',updateActivity);window.removeEventListener('blur',updateActivity);void channel.untrack();void supabase?.removeChannel(channel);};
  },[isOnline,user?.id,profileShowOnlineStatus]);

  useEffect(() => {
    const unlisten = listen<{ app: string; warning: number }>('focus-warning', (event) => {
      const count = Number(event.payload?.warning ?? 1);
      const label = count > 1 ? `Warning ${count}` : 'Casual Focus warning';
      setNotice(`${label} — ${event.payload?.app ?? 'That app'} is protected. Casual Focus will warn you, not close it.`);
    });

    return () => { void unlisten.then((off) => off()); };
  }, []);
  useEffect(() => {
    let alive = true;
    const tick = async () => { if (document.hidden) return; try { const next = await getTrackerData(); if (alive) setData(next); } catch (error) { console.error(error); } };
    void tick();
    const id = window.setInterval(tick, 5000);
    return () => { alive = false; window.clearInterval(id); };
  }, []);

  useEffect(() => {
    const unlisten = listen<{ exe: string; app: string; reason: string; usedMinutes: number; limitMinutes: number }>('app-limit-hit', (event) => {
      setNotice(event.payload.limitMinutes > 0 ? `${event.payload.app} reached its ${event.payload.limitMinutes} min protection. ${event.payload.reason}.` : `${event.payload.app} was closed by Liba Bilancia. ${event.payload.reason}.`);
      setQuote(QUOTES[Math.floor(Math.random() * QUOTES.length)]);
      nextQuoteRef.current = Date.now() + 12 * 60 * 1000;
      void getTrackerData().then(setData).catch(() => undefined);
    });
    return () => { void unlisten.then((off) => off()); };
  }, []);

  useEffect(() => {
    if (!data?.settings.motivationalNudges || !data.settings.notificationsEnabled) return;
    const id = window.setInterval(() => {
      if (dataRef.current?.current_category === 'Distracting' && (dataRef.current.current_session_secs ?? 0) >= 10 * 60 && Date.now() >= nextQuoteRef.current) {
        setQuote(QUOTES[Math.floor(Math.random() * QUOTES.length)]);
        nextQuoteRef.current = Date.now() + (10 + Math.floor(Math.random() * 8)) * 60 * 1000;
      }
    }, 60 * 1000);
    return () => window.clearInterval(id);
  }, [data?.settings.motivationalNudges, data?.settings.notificationsEnabled]);

  useEffect(() => {
    // Wait until auth has resolved so we read the account-scoped draft key,
    // rather than prematurely consuming the restore attempt as a guest.
    if (!data || !authReady || focusDraftRestoredRef.current) return;
    const draft = readFocusDraft(user?.id, offlineProfile?.id);
    if (!draft) {
      // Keep the interruption marker until a matching draft is available.
      focusDraftRestoredRef.current = true;
      return;
    }
    const resumePending = consumeFocusResumePending(user?.id, offlineProfile?.id);
    focusDraftRestoredRef.current = true;
    // A verified server session ID is itself evidence of a resumable session.
    // This covers Tauri shutdown paths where beforeunload does not fire.
    if (!resumePending && !draft.sessionId) return;

    setFocusMinutes(draft.minutes);
    setFocusRemaining(draft.remaining);
    verifiedFocusSessionIdRef.current = draft.sessionId ?? null;
    setFocusApps(draft.focusApps);
    focusModeRef.current = draft.mode;
    setData(current => current ? { ...current, settings: { ...current.settings, mode: draft.mode } } : current);
    setNotice('Your previous Focus session is ready to resume.');
  }, [data, authReady, user?.id, offlineProfile?.id, setData]);

  useEffect(() => {
    if (!focusRunning && focusRemaining > 0 && focusRemaining < focusMinutes * 60) saveFocusDraft();
  }, [focusRunning, focusRemaining, focusMinutes, focusApps, data?.settings.mode, user?.id, offlineProfile?.id]);

  useEffect(() => {
    if (!focusRunning) return;
    const persist = () => saveFocusDraft();
    persist();
    const id = window.setInterval(persist, 1000);
    return () => window.clearInterval(id);
  }, [focusRunning, user?.id, offlineProfile?.id]);

  useEffect(() => {
    const markInterruptedSession = () => {
      const minutes = Math.max(5, Math.min(480, Math.floor(focusMinutesRef.current)));
      const remaining = Math.max(0, Math.min(minutes * 60, Math.floor(focusRemainingRef.current)));
      const incomplete = !focusCompletionLockRef.current && (focusRunningRef.current || (remaining > 0 && remaining < minutes * 60));
      if (!incomplete) return;
      saveFocusDraft();
      markFocusResumePending(user?.id, offlineProfile?.id);
    };

    // beforeunload only fires when the WebView is genuinely leaving. A
    // close-request listener also fires when the user chooses "keep in tray",
    // which must not mark a still-running Focus session as interrupted.
    window.addEventListener('beforeunload', markInterruptedSession);
    return () => window.removeEventListener('beforeunload', markInterruptedSession);
  }, [user?.id, offlineProfile?.id]);

  useEffect(() => {
    if (!focusRunning || !verifiedFocusSessionIdRef.current || !user || !supabase) return;
    const id = window.setInterval(() => {
      const sessionId = verifiedFocusSessionIdRef.current;
      if (!sessionId) return;
      void heartbeatVerifiedFocusSession(sessionId).then((alive) => {
        if (!alive && verifiedFocusSessionIdRef.current === sessionId) {
          verifiedFocusSessionIdRef.current = null;
          saveFocusDraft();
          setNotice('The server could not verify the full Focus session. You can keep focusing, but this session will not add leaderboard points.');
        }
      }).catch((error) => {
        // Temporary connection loss is tolerated. The server rejects stale
        // sessions if heartbeats stop for more than three minutes.
        console.warn('Focus heartbeat missed:', error);
      });
    }, 20000);
    return () => window.clearInterval(id);
  }, [focusRunning, user?.id, isOnline]);

  useEffect(() => {
    if (!focusRunning) return;

    const tick = () => {
      const endAt = focusEndAtRef.current;
      if (!endAt) return;
      const remaining = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      setFocusRemaining(remaining);
      if (remaining <= 0) {
        if (!focusCompletionLockRef.current) void finishFocus();
        return;
      }
    };

    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [focusRunning]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setPaletteOpen((value) => !value); }
      if (event.key === 'Escape') { setPaletteOpen(false); setQuote(null); setClosePrompt(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);


    useEffect(() => {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    let off: (() => void) | undefined;

    void win.onCloseRequested((event) => {
      if (allowCloseRef.current) return;

      if (focusRemainingRef.current > 0 && (focusRunningRef.current || focusRemainingRef.current < focusMinutesRef.current * 60)) {
        saveFocusDraft();
      }

      // A closed main window must never leave an invisible tray-only process
      // when the user intended to close the application.
      if (dataRef.current?.settings.closeToTray === true) {
        event.preventDefault();
        setClosePrompt(true);
        return;
      }

      event.preventDefault();
      // This is a real application exit, not a send-to-tray action.
      // Persist the Focus draft and its restore handshake before quitting.
      saveFocusDraft();
      markFocusResumePending(user?.id, offlineProfile?.id);
      allowCloseRef.current = true;
      void quitApp().catch((error) => {
        allowCloseRef.current = false;
        setNotice(error instanceof Error ? error.message : 'Could not close Liba Bilancia.');
      });
    }).then((cleanup) => {
      off = cleanup;
    });

    return () => {
      off?.();
    };
  }, []);

  const today = useMemo(() => {
    if (!data) return { tracked: 0, productive: 0, distracting: 0, focus: 0 };
    const key = new Date().toDateString(); const sessions = data.sessions.filter((s) => new Date(s.started_at).toDateString() === key);
    return { tracked: sessions.reduce((a,s)=>a+s.duration_secs,0)+data.current_session_secs, productive: sessions.filter((s)=>s.category==='Productive').reduce((a,s)=>a+s.duration_secs,0), distracting: sessions.filter((s)=>s.category==='Distracting').reduce((a,s)=>a+s.duration_secs,0), focus: data.focus_sessions.filter((s)=>new Date(s.completed_at).toDateString()===key).reduce((a,s)=>a+s.minutes,0) };
  }, [data]);

  const topApps = useMemo(() => {
    if (!data) return [];
    const map = new Map<string,{name:string;exe:string;category:Category;secs:number}>();
    for (const s of data.sessions) {
      if (!isProtectedCandidate(s.exe)) continue;
      const row = map.get(s.exe) ?? { name: friendlyAppName(s.app_name, s.exe), exe:s.exe, category:s.category, secs:0 };
      row.secs += s.duration_secs; row.category = s.category; map.set(s.exe,row);
    }
    if (data.current_exe && isProtectedCandidate(data.current_exe)) {
      const row=map.get(data.current_exe) ?? {name:friendlyAppName(data.current_app ?? data.current_exe,data.current_exe),exe:data.current_exe,category:data.current_category ?? 'Neutral',secs:0};
      row.secs += data.current_session_secs; map.set(data.current_exe,row);
    }
    return [...map.values()].sort((a,b)=>b.secs-a.secs).slice(0,16);
  }, [data]);

  const appOptions = topApps.filter(app => isProtectedCandidate(app.exe));
  const weekly = useMemo(() => !data ? [] : Array.from({length:7},(_,index)=>{ const date=new Date(); date.setHours(12,0,0,0); date.setDate(date.getDate()-(6-index)); const key=date.toDateString(); const rows=data.sessions.filter(s=>new Date(s.started_at).toDateString()===key); const productive=rows.filter(s=>s.category==='Productive').reduce((a,s)=>a+s.duration_secs,0); const distracting=rows.filter(s=>s.category==='Distracting').reduce((a,s)=>a+s.duration_secs,0); return {label:date.toLocaleDateString(undefined,{weekday:'short'}),productive,distracting,total:productive+distracting}; }), [data]);
  const streak = data ? focusStreak(data) : 0;
  const score = data ? scoreFor(data) : 0;
  const displayName = profileDisplayName || data?.settings.displayName || user?.user_metadata?.name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Liba Bilancia';

  function applyLeaderboardPointsDelta(delta: number) {
    const points = Math.max(0, Math.round(delta));
    if (!user || points === 0) return;

    // Reflect server-confirmed awards immediately; the following leaderboard
    // refresh reconciles this display with the authoritative total.
    setProfilePoints(current => current + points);
    setLeaderboard(current => current.map(row => row.user_id === user.id
      ? { ...row, total_points: Number(row.total_points ?? 0) + points }
      : row
    ));
  }

  async function refreshLeaderboard() {
    if (!supabase || !user || !isOnline) return;

    setLeaderboardLoading(true);
    try {
      const nextLeaderboard = await fetchLeaderboard();
      setLeaderboard(nextLeaderboard);

      const me = nextLeaderboard.find(row => row.user_id === user.id);
      if (me) {
        const points = Number(me.total_points ?? 0);
        setProfilePoints(points);
        notifyProfileMilestone(me.user_id, points, setNotice);
      }
    } catch (error) {
      console.error('Leaderboard refresh failed:', error);
      setNotice('Could not refresh the global leaderboard. Check your connection and try again.');
    } finally {
      setLeaderboardLoading(false);
    }
  }
  useEffect(() => { if (!user || !isOnline) return; void refreshLeaderboard(); }, [user?.id, isOnline]);
  useEffect(() => { if (view === 'Leaderboard' && user) void refreshLeaderboard(); }, [view, user?.id]);

  async function syncActivityRewardSettingsInOrder(targetMinutes: number, timezone: string) {
    const task = activityRewardSettingsSyncQueueRef.current.then(() =>
      syncActivityRewardSettings(targetMinutes, timezone)
    );
    activityRewardSettingsSyncQueueRef.current = task.then(() => undefined, () => undefined);
    return task;
  }

  async function refreshSeasonProgress() {
    if (!user || !supabase || !isOnline) return;
    setSeasonLoading(true);
    setSeasonError('');
    try {
      const [current, firstLight] = await Promise.all([
        fetchCurrentSeasonProgress(),
        fetchFirstLightProgress(),
      ]);
      setSeasonProgress(current);
      setFirstLightProgress(firstLight);
    }
    catch (error) {
      console.error('Could not load season progress:', error);
      setSeasonError(error instanceof Error ? error.message : 'Season progress could not be loaded. Check the season configuration in Testing.');
    }
    finally { setSeasonLoading(false); }
  }
  useEffect(() => { if (view === 'Season' && user) void refreshSeasonProgress(); }, [view, user, isOnline]);

  async function claimSeasonFinale() {
    if (!data || seasonClaimBusy || firstLightProgress.points < FIRST_LIGHT_GOAL || firstLightProgress.rewardClaimed) return;
    setSeasonClaimBusy(true);
    try {
      if (!await ensureServerWalletBootstrap()) {
        setNotice('Your Balance Coin wallet is not ready on this device yet. The season reward has not been claimed.');
        return;
      }
      const result = await claimCurrentSeasonReward();
      if (!result.claimed) {
        await refreshSeasonProgress();
        setNotice(result.alreadyClaimed ? 'The First Light milestone has already been claimed on this account.' : `Reach ${FIRST_LIGHT_GOAL.toLocaleString()} Season Points in First Light to claim this milestone.`);
        return;
      }
      await syncPendingSeasonWalletRewardGrants();
      await refreshSeasonProgress();
      setNotice(`First Light milestone claimed — ${result.coins.toLocaleString()} Balance Coins added.`);
    } catch (error) {
      console.error('Season reward claim failed:', error);
      setNotice(error instanceof Error ? error.message : 'Could not claim the season reward.');
    } finally { setSeasonClaimBusy(false); }
  }


  async function syncPendingActivityRewardGrants() {
    if (!user || !supabase || !isOnline) return;
    if (activityRewardDeliveryInFlightRef.current) {
      activityRewardDeliveryRequestedRef.current = true;
      return;
    }
    activityRewardDeliveryInFlightRef.current = true;
    const deviceId = getActivityRewardDeviceId();
    let deliveryCompleted = false;
    let walletSyncSucceeded = true;
    const rewardDetails: Record<string, string> = {
      daily_checkin: 'Daily check-in complete!',
      daily_focus_goal: 'Daily Focus goal reached!',
      three_focus_sessions: 'Three Focus sessions complete!',
      weekly_consistency: 'Weekly consistency achieved!',
    };
    try {
      if (!await ensureServerWalletBootstrap()) return;
      const grants = await reserveActivityRewardGrants(deviceId);
      for (const grant of grants) {
        const committed = await commitActivityRewardDelivery(grant.grant_id, deviceId);
        if (!committed) continue;
        const next = await applyActivityRewardGrant(grant.grant_id, grant.amount);
        setData(next);
        dataRef.current = next;
        const confirmed = await confirmActivityRewardDelivery(grant.grant_id, deviceId);
        if (!confirmed) throw new Error('An activity reward could not be confirmed after local delivery.');
      }

      // Once the legacy opening balance exists, credit newly confirmed
      // activity grants into the central ledger. Pre-import claims are
      // excluded server-side because they are represented in the opening total.
      try {
        await syncDeliveredActivityRewardCredits();
      } catch (walletError) {
        walletSyncSucceeded = false;
        console.warn('Activity reward wallet ledger sync will retry:', walletError);
      }

      try {
        await syncDeliveredSeasonRewardGrants();
      } catch (walletError) {
        walletSyncSucceeded = false;
        console.warn('Season reward wallet ledger sync will retry:', walletError);
      }

      // Notifications are separately acknowledged on the server. If the app
      // closes after wallet delivery but before showing the alert, it retries
      // the notification on the next launch without crediting coins twice.
      const pendingNotifications = await reserveActivityRewardNotifications(deviceId);
      for (const reward of pendingNotifications) {
        const title = rewardDetails[reward.action] ?? 'Activity reward received!';
        setNotice(`${title} +${reward.points} LBPTS and +${reward.coins} Balance Coins added.${reward.season_points_awarded ? ' Season Points were also added.' : ' No Season Points were added because this reward fell outside an eligible season window.'}`);
        const currentData = dataRef.current ?? data;

        if (currentData?.settings.notificationsEnabled) {
          try {
            let granted = await isPermissionGranted();
            if (!granted) granted = (await requestPermission()) === 'granted';
            if (granted) {
              await sendNotification({
                title,
                body: `+${reward.points} leaderboard points and +${reward.coins} Balance Coins added.${reward.season_points_awarded ? ' Season Points were also added.' : ' No Season Points were added because this reward fell outside an eligible season window.'}`,
              });
            }
          } catch (error) {
            console.warn('Activity reward notification could not be shown:', error);
          }
        }

        await markActivityRewardNotificationSent(reward.grant_id, deviceId);
        void refreshSeasonProgress();
      }
      deliveryCompleted = walletSyncSucceeded;
    } catch (error) {
      // Keep unconfirmed grants on the server; the same device can safely retry.
      console.warn('Activity reward coin delivery will retry:', error);
    } finally {
      activityRewardDeliveryInFlightRef.current = false;
      activityRewardDeliveryFailedRef.current = !deliveryCompleted;
      if (activityRewardDeliveryRequestedRef.current) {
        activityRewardDeliveryRequestedRef.current = false;
        void syncPendingActivityRewardGrants();
      } else if (deliveryCompleted && user && supabase && isOnline) {
        void syncPendingWalletSpends();
      }
    }
  }


  async function syncPendingSeasonWalletRewardGrants() {
    if (!user || !supabase || !isOnline) return;
    if (seasonRewardDeliveryInFlightRef.current) {
      seasonRewardDeliveryRequestedRef.current = true;
      return;
    }
    seasonRewardDeliveryInFlightRef.current = true;
    const deviceId = getWalletDeviceId();
    let deliveryCompleted = false;
    try {
      if (!await ensureServerWalletBootstrap()) return;
      const grants = await reserveSeasonWalletRewardGrants(deviceId);
      for (const grant of grants) {
        const committed = await commitSeasonWalletRewardDelivery(grant.grant_id, deviceId);
        if (!committed) continue;
        const next = await applyActivityRewardGrant(grant.grant_id, grant.amount);
        setData(next);
        dataRef.current = next;
        const confirmed = await confirmSeasonWalletRewardDelivery(grant.grant_id, deviceId);
        if (!confirmed) throw new Error('A season reward could not be confirmed after local delivery.');
      }

      const seasonRewardSync = await syncDeliveredSeasonRewardGrants();
      if (seasonRewardSync.credited_points > 0) void refreshLeaderboard();
      if (seasonRewardSync.credited_count > 0 || seasonRewardSync.credited_points > 0) {
        window.dispatchEvent(new Event('season-reward-grant-updated'));
      }
      deliveryCompleted = true;
    } catch (error) {
      console.warn('Season reward grant delivery will retry:', error);
    } finally {
      seasonRewardDeliveryInFlightRef.current = false;
      seasonRewardDeliveryFailedRef.current = !deliveryCompleted;
      if (seasonRewardDeliveryRequestedRef.current) {
        seasonRewardDeliveryRequestedRef.current = false;
        void syncPendingSeasonWalletRewardGrants();
      } else if (deliveryCompleted && user && supabase && isOnline) {
        void syncPendingWalletSpends();
      }
    }
  }


  useEffect(() => {
    const requestSeasonGiftDelivery = () => { void syncPendingSeasonWalletRewardGrants(); };
    window.addEventListener('season-transition-gift-created', requestSeasonGiftDelivery);
    return () => window.removeEventListener('season-transition-gift-created', requestSeasonGiftDelivery);
  }, [user?.id, isOnline]);

  async function claimProgressRewards(current: TrackerData) {
    if (!user || !supabase) return current;
    // The server owns the locked daily target snapshot and all reward eligibility.
    // Ask it to evaluate each Focus milestone after every completed session.
    const eligibleActions = ['daily_focus_goal', 'three_focus_sessions', 'weekly_consistency'] as const;

    if (!isOnline || !await ensureServerWalletBootstrap()) {
      for (const action of eligibleActions) queuePendingFocusRewardAction(user.id, action);
      return current;
    }

    try {
      await syncActivityRewardSettingsInOrder(current.settings.dailyFocusTargetMinutes, Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    } catch (error) {
      console.warn('Activity reward settings could not sync; eligible claims are queued:', error);
      for (const action of eligibleActions) queuePendingFocusRewardAction(user.id, action);
      return current;
    }

    for (const action of eligibleActions) {
      try {
        const reward = await claimActivityReward(action);
        if (reward.claimed) {
          if (reward.points > 0) applyLeaderboardPointsDelta(reward.points);
          void syncPendingActivityRewardGrants();
        }
      } catch (error) {
        console.warn(`Activity reward ${action} failed; it will retry when online:`, error);
        if (user) queuePendingFocusRewardAction(user.id, action);
      }
    }
    return current;
  }

  async function claimDailyCheckin() {
    if (activityCheckinClaimedRef.current || activityCheckinInFlightRef.current || !user || !supabase) return;
    if (!isOnline) {
      queuePendingFocusRewardAction(user.id, 'daily_checkin');
      return;
    }
    activityCheckinInFlightRef.current = true;
    try {
      if (!await ensureServerWalletBootstrap()) {
        queuePendingFocusRewardAction(user.id, 'daily_checkin');
        return;
      }
      const current = dataRef.current;
      if (current) await syncActivityRewardSettingsInOrder(current.settings.dailyFocusTargetMinutes, Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
      const reward = await claimActivityReward('daily_checkin');
      if (reward.claimed || reward.alreadyClaimed) activityCheckinClaimedRef.current = true;
      if (reward.claimed) {
        if (reward.points > 0) applyLeaderboardPointsDelta(reward.points);
        void syncPendingActivityRewardGrants();
        void refreshLeaderboard();
        void refreshSeasonProgress();
      }
    } catch (error) {
      console.warn('Daily check-in reward unavailable', error);
      if (user) queuePendingFocusRewardAction(user.id, 'daily_checkin');
    }
    finally { activityCheckinInFlightRef.current = false; }
  }

  async function enterFocusWindow() {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    try {
      focusRestoreFullscreenRef.current = await win.isFullscreen();
      if (focusRestoreFullscreenRef.current) await win.setFullscreen(false);
      const size = await win.innerSize();
      const scale = await win.scaleFactor();
      const logical = size.toLogical(scale);
      focusRestoreSizeRef.current = { width: logical.width, height: logical.height };
      await win.setSize(new LogicalSize(760, 540));
      await win.center();
      setFocusFullscreen(false);
    } catch (error) { console.warn('Focus mini-player resize skipped', error); }
  }

  async function restoreFocusWindow() {
    if (!isTauri()) {
      focusRestoreSizeRef.current = null;
      focusRestoreFullscreenRef.current = false;
      setFocusFullscreen(false);
      return;
    }
    const win = getCurrentWindow();
    try {
      if (await win.isFullscreen()) await win.setFullscreen(false);
      if (focusRestoreSizeRef.current) {
        await win.setSize(new LogicalSize(focusRestoreSizeRef.current.width, focusRestoreSizeRef.current.height));
        await win.center();
      }
      if (focusRestoreFullscreenRef.current) await win.setFullscreen(true);
    } catch (error) { console.warn('Focus window restore skipped', error); }
    focusRestoreSizeRef.current = null;
    focusRestoreFullscreenRef.current = false;
    setFocusFullscreen(false);
  }

  async function toggleFocusFullscreen() {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    try {
      const next = !(await win.isFullscreen());
      await win.setFullscreen(next);
      setFocusFullscreen(next);
    } catch (error) { console.warn('Fullscreen toggle failed', error); }
  }

  async function finishFocus() {
    if (focusCompletionLockRef.current) return;
    if (!focusRunning && focusRemaining > 0) return;
    focusCompletionLockRef.current = true;
    const completedMinutes = focusMinutes;
    setFocusRunning(false);
    focusEndAtRef.current = null;
    await setFocusProtection(false, focusApps, data?.settings.mode ?? 'Smart').catch(()=>undefined);
    try {
      const walletOwnerMatches = walletOwnerMatchesCurrentUser();
      const result = await completeFocusSession(focusMinutes, data?.settings.mode ?? 'Smart', crypto.randomUUID(), walletUserIdForLocalReward());
      let nextData = result.data;
      const coinMessage = result.coins > 0
        ? `+${result.coins} Balance Coins`
        : 'No Balance Coins were added because this device wallet belongs to another account';
      let cloudMessage = `${coinMessage}.`;
      let verificationPending = false;
      const verifiedSessionId = verifiedFocusSessionIdRef.current;
      if (verifiedSessionId && user && supabase) {
        try {
          const awardedPoints = await completeVerifiedFocusSession(verifiedSessionId);
          if (awardedPoints > 0) {
            verifiedFocusSessionIdRef.current = null;
            applyLeaderboardPointsDelta(awardedPoints);
            nextData = await claimProgressRewards(nextData);
            await refreshSeasonProgress();
            void refreshLeaderboard();
            cloudMessage = `${coinMessage} and +${awardedPoints} verified leaderboard points secured.`;
          } else {
            // A zero result can mean the server safely paused a stale session.
            // Preserve its ID so the user can resume the remaining verified time.
            verificationPending = true;
            setFocusRemaining(1);
            focusCompletionLockRef.current = false;
            saveFocusDraft(1);
            cloudMessage = `${coinMessage}. Leaderboard points are pending verification; resume this session online to continue with server-verified time.`;
          }
        } catch (error) {
          console.warn('Verified Focus completion failed; preserving the server session for recovery:', error);
          // Keep the server session ID and a tiny local placeholder. On the next
          // Resume, the server supplies the authoritative remaining time. If the
          // completion committed but its response was lost, retrying completion
          // is idempotent and returns the points already awarded.
          verificationPending = true;
          setFocusRemaining(1);
          focusCompletionLockRef.current = false;
          saveFocusDraft(1);
          cloudMessage = `${coinMessage}. Leaderboard points are pending server verification; resume this session online to recover it.`;
        }
      } else {
        cloudMessage = `${coinMessage}. Offline or guest sessions do not earn leaderboard points.`;
      }
      setNotice(`Focus complete — ${cloudMessage}`);
      void notifyFocusCompletion(completedMinutes, equippedFocusAlarmId);
      setFocusCompleted(!verificationPending);
      setFocusRemaining(verificationPending ? 1 : completedMinutes * 60);
      setData(nextData);
      if (!verificationPending) clearFocusDraft(user?.id, offlineProfile?.id);
      window.setTimeout(()=>{ setFocusCompleted(false); void restoreFocusWindow(); },3200);
    } catch(error){ console.error(error); focusCompletionLockRef.current = false; setNotice('Focus finished, but the local session could not be saved.'); await restoreFocusWindow(); }
  }
  function focusAlarmOwnerId() { return user?.id ?? offlineProfile?.id ?? 'local'; }

  async function previewFocusAlarm(alarm: FocusAlarmDefinition) {
    // Browser playback is used for previews so a new selection can interrupt
    // the current sound immediately. The native PowerShell preview is
    // intentionally reserved for completion alerts because PlaySync cannot
    // be cancelled once its child process has started.
    const previousAudio = focusAlarmAudioRef.current;
    if (previousAudio) {
      previousAudio.pause();
      previousAudio.currentTime = 0;
    }

    const audio = new Audio(alarm.previewPath);
    audio.preload = 'auto';
    audio.volume = 0.9;
    focusAlarmAudioRef.current = audio;

    try {
      await audio.play();
    } catch (error) {
      console.warn('Focus alarm preview failed:', error);
    }
  }
  function equipFocusAlarm(id: string) {
    const alarm = focusAlarmById(id);
    const isOwned = id === 'focus-alarm:default' || Boolean(data?.settings.ownedRewards.includes(id));
    if (!isOwned) { setNotice('Buy this Focus alarm before equipping it.'); return; }
    const ownerId = focusAlarmOwnerId();
    try { localStorage.setItem(focusAlarmStorageKey(ownerId), id); } catch {}
    setEquippedFocusAlarmId(alarm.id);
    setNotice(`${alarm.name} is now your Focus completion alarm.`);
  }

  async function buyFocusAlarm(alarm: FocusAlarmDefinition) {
    if (!data) return;
    if (alarm.id === 'focus-alarm:default') { equipFocusAlarm(alarm.id); return; }
    if (data.settings.ownedRewards.includes(alarm.id)) { equipFocusAlarm(alarm.id); return; }
    if (data.settings.coins < alarm.price) { setNotice(`You need ${formatPoints(alarm.price - data.settings.coins)} more Balance Coins.`); return; }
    try {
      if (!await ensureOfflineWalletAllowance(alarm.price)) {
        setNotice('Connect to the internet once to reserve enough coins for this purchase.');
        return;
      }
      const next = await purchaseReward(alarm.id);
      setData(next);
      dataRef.current = next;
      if(user&&supabase&&isOnline)void syncPendingWalletSpends();
      const ownerId = focusAlarmOwnerId();
      try { localStorage.setItem(focusAlarmStorageKey(ownerId), alarm.id); } catch {}
      setEquippedFocusAlarmId(alarm.id);
      setNotice(`${alarm.name} unlocked and equipped.`);
    } catch (error) {
      console.error('Focus alarm purchase failed:', error);
      setNotice(error instanceof Error ? error.message : 'Could not purchase this Focus alarm.');
    }
  }

  async function ensureFocusNotificationPermission() {
    if (!data?.settings.notificationsEnabled) return false;
    try {
      if (await isPermissionGranted()) return true;
      return (await requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }

  async function notifyFocusCompletion(minutes: number, alarmId: string) {
      const alarm = focusAlarmById(alarmId);

      try {
        const resolved = await resolveResource(alarm.soundFile);

        await invoke('play_focus_alarm', {
          path: resolved
        });
      } catch (error) {
        console.warn('Native Focus completion alarm failed:', error);

        try {
          const audio =
            focusAlarmAudioRef.current ??
            new Audio(alarm.previewPath);

          audio.volume = 0.9;
          audio.currentTime = 0;
          void audio.play().catch(() => {});
        } catch {}
      }

      if (!data?.settings.notificationsEnabled) return;

      try {
        let granted = await isPermissionGranted();

        if (!granted) {
          const permission = await requestPermission();
          granted = permission === 'granted';
        }

        if (!granted) return;

        const sound =
          await resolveResource(alarm.soundFile).catch(() => '');

        sendNotification({
          title: 'Focus session complete',
          body:
            String(minutes) +
            ' ' +
            (minutes === 1 ? 'minute' : 'minutes') +
            ' of focused time achieved.',
          ...(sound ? { sound } : {})
        });
      } catch (error) {
        console.warn('Focus completion notification failed:', error);
      }
    }
  async function startFocus() {
    if (focusStartInFlightRef.current) return;
    focusStartInFlightRef.current = true;
    try {
      if(activitySession){ setNotice('Finish the current wellbeing activity before starting Focus.'); return; }
      if(!data)return;
    let nextRemaining = focusRemaining > 0 ? Math.min(focusMinutes * 60, focusRemaining) : focusMinutes * 60;

    // A server session is created only for a fresh, signed-in, online session.
    // Existing session IDs are resumed after a pause or app restart. The server's
    // verified remaining time is authoritative because stale recovery deliberately
    // discards the interval after the last heartbeat.
    const recoveringExistingSession = Boolean(verifiedFocusSessionIdRef.current);
    if (user && supabase && isOnline) {
      try {
        if (verifiedFocusSessionIdRef.current) {
          const sessionId = verifiedFocusSessionIdRef.current;
          const resumed = await resumeVerifiedFocusSession(sessionId);
          if (!resumed.resumed) {
            // The server may have committed completion while the response was
            // lost. Completion is idempotent, so check it before retaining the
            // pending session. Never fall through into a fresh local session.
            const recoveredPoints = await completeVerifiedFocusSession(sessionId);
            if (recoveredPoints > 0) {
              verifiedFocusSessionIdRef.current = null;
              applyLeaderboardPointsDelta(recoveredPoints);
              void refreshLeaderboard();
              await refreshSeasonProgress();
              await claimProgressRewards(data);
              return;
            }

            focusRemainingRef.current = 1;
            setFocusRemaining(1);
            focusCompletionLockRef.current = false;
            saveFocusDraft();
            setNotice('Your previous Focus session is not resumable yet. No new session was started; your pending recovery has been kept.');
            return;
          }

          if (resumed.remainingSeconds === null) {
            focusRemainingRef.current = 1;
            setFocusRemaining(1);
            focusCompletionLockRef.current = false;
            saveFocusDraft();
            setNotice('The server did not return the remaining time for your previous Focus session. No new session was started; please retry while online.');
            return;
          }

          // Resume only the server-authoritative remainder. This may be close
          // to the original duration if the connection was lost before the
          // server received enough heartbeats; it is still the same session.
          nextRemaining = Math.max(0, Math.min(focusMinutes * 60, resumed.remainingSeconds));
          setFocusRemaining(nextRemaining);
        } else {
          verifiedFocusSessionIdRef.current = await startVerifiedFocusSession(data.settings.mode, focusMinutes);
        }
      } catch (error) {
        console.warn('Could not start or resume a server-verified Focus session:', error);
        if (recoveringExistingSession) {
          focusCompletionLockRef.current = false;
          focusRemainingRef.current = 1;
          setFocusRemaining(1);
          saveFocusDraft();
          setNotice('Could not reach the server to recover your previous Focus session. No new session was started; retry when online.');
          return;
        }
        verifiedFocusSessionIdRef.current = null;
        setNotice('Focus will run normally, but leaderboard points need an online verified session.');
      }
    } else {
      if (recoveringExistingSession) {
        focusCompletionLockRef.current = false;
        focusRemainingRef.current = 1;
        setFocusRemaining(1);
        saveFocusDraft();
        setNotice('Your previous verified Focus session is still pending. Reconnect to the internet to recover it; no new session was started.');
        return;
      }
      verifiedFocusSessionIdRef.current = null;
    }

    await enterFocusWindow();
    void ensureFocusNotificationPermission();
    go('Focus');
    focusCompletionLockRef.current = false;
    focusModeRef.current = data.settings.mode;
    focusEndAtRef.current = Date.now() + nextRemaining * 1000;
    setFocusRemaining(nextRemaining);
    setFocusRunning(true);
    saveFocusDraft();
    await setFocusProtection(true,focusApps,data.settings.mode).then(setData).catch(()=>undefined);
    } finally {
      focusStartInFlightRef.current = false;
    }
  }
  async function pauseFocus() {
    if (focusEndAtRef.current) {
      setFocusRemaining(Math.max(0, Math.ceil((focusEndAtRef.current - Date.now()) / 1000)));
    }
    focusEndAtRef.current = null;
    setFocusRunning(false);
    if (verifiedFocusSessionIdRef.current && user && supabase && isOnline) {
      try { await pauseVerifiedFocusSession(verifiedFocusSessionIdRef.current); }
      catch (error) { console.warn('Verified Focus pause could not reach the server:', error); }
    }
    saveFocusDraft();
    await setFocusProtection(false,focusApps,data?.settings.mode ?? 'Smart').catch(()=>undefined);
  }
  async function changeMode(mode: AppMode) {
    if(!data || data.settings.mode===mode) return;
    if(focusRunning){
      setNotice('Pause Focus before changing modes.');
      return;
    }
    if (verifiedFocusSessionIdRef.current) {
      const oldSessionId = verifiedFocusSessionIdRef.current;
      if (user && supabase && isOnline) {
        try { await cancelVerifiedFocusSession(oldSessionId); }
        catch (error) { console.warn('Could not cancel the previous verified Focus session:', error); }
      }
      verifiedFocusSessionIdRef.current = null;
      saveFocusDraft();
    }
    const requestId=++modeChangeRef.current;
    const previous=data;
    const optimistic={...data,settings:{...data.settings,mode}};
    setData(optimistic);
    try {
      const saved=await saveSettings({...data.settings,mode});
      if(requestId===modeChangeRef.current) setData(saved);
    } catch(error) {
      if(requestId===modeChangeRef.current) setData(previous);
      setNotice(error instanceof Error?error.message:'Could not change Focus mode.');
    }
  }
  async function togglePause() { if(!data)return; try{setData(await setTrackingPaused(!data.tracking_paused));}catch(error){setNotice(error instanceof Error?error.message:'Could not update tracking.');} }
  const activityTodayRecords = activityRecords.filter(item => dayKey(new Date(item.completedAt)) === dayKey());
  const activityPointsToday = activityTodayRecords.reduce((sum,item)=>sum+item.coins,0);
  function wellbeingErrorMessage(error: unknown, fallback = 'Couldn’t start this activity. Please try again.') {
    const raw = error instanceof Error ? error.message : String(error);
    console.error('Wellbeing activity error:', error);
    if (/missing required key id|invalid args.*id|Unknown wellbeing activity/i.test(raw)) return fallback;
    if (/already running/i.test(raw)) return 'Another wellbeing activity is already running.';
    if (/daily wellbeing reward limit/i.test(raw)) return 'You have reached today’s wellbeing reward limit.';
    if (/twice today/i.test(raw)) return 'You have already completed this activity twice today.';
    return fallback;
  }
  async function startActivity(id:string) {
    const activity = activityDefinition(id);
    const todayCount = activityTodayRecords.filter(item=>item.id===id).length;
    if (activityTodayRecords.length >= 3) { setNotice('Daily wellbeing limit reached. Come back tomorrow for more activity rewards.'); return; }
    if (todayCount >= 2) { setNotice('You can complete the same activity twice per day. Try a different reset next.'); return; }
    try {
      recordDiagnosticEvent('wellbeing.start.requested', { activityId: id, view: 'Wellbeing' });
      const started = await invoke<{ id:string; durationSecs:number; completedSteps:number; progress:number }>('start_wellbeing_activity', { id });
      let serverSessionId: string | null = null;
      if (user && supabase && isOnline) {
        try { serverSessionId = await startWellbeingPointSession(id); }
        catch (serverError) { console.warn('Wellbeing leaderboard session could not start; local activity and Balance Coin rewards remain available:', serverError); }
      }
      recordDiagnosticEvent('wellbeing.start.returned', { activityId: id, completedSteps: started.completedSteps, serverVerified: Boolean(serverSessionId) });
      activityBackendStepRef.current = started.completedSteps;
      activityBackendSyncRef.current = false;
      const startedAt = Date.now();
      setPaletteOpen(false);
      setView('Wellbeing');
      setActivitySession({id, startedAt, elapsed:0, step:started.completedSteps, paused:false, serverSessionId});
    } catch (error) {
      void reportDiagnostic('wellbeing.start', error, { activityId: id });
      setNotice(wellbeingErrorMessage(error));
    }
  }
  function stopActivity() {
    if (activityTimerRef.current) window.clearInterval(activityTimerRef.current);
    activityTimerRef.current = null;
    activityBackendStepRef.current = 0;
    activityBackendSyncRef.current = false;
    const serverSessionId = activitySession?.serverSessionId;
    if (serverSessionId && user && supabase && isOnline) void cancelWellbeingPointSession(serverSessionId).catch(error => console.warn('Could not cancel server wellbeing session:', error));
    setActivitySession(null);
    void invoke('cancel_wellbeing_activity').catch(error => console.warn('Could not cancel wellbeing activity:', error));
  }
  async function toggleActivityPause(){
    if(!activitySession)return;
    const paused=!activitySession.paused;
    try{
      let serverSessionId = activitySession.serverSessionId;
      if (serverSessionId && user && supabase && isOnline) {
        try {
          const synced = paused
            ? await pauseWellbeingPointSession(serverSessionId)
            : await resumeWellbeingPointSession(serverSessionId);
          if (!synced) serverSessionId = null;
        } catch (serverError) {
          console.warn('Wellbeing server timer sync failed; this activity will not earn leaderboard points:', serverError);
          serverSessionId = null;
        }
      } else if (serverSessionId && !isOnline) {
        serverSessionId = null;
      }
      const elapsed=await invoke<number>('set_wellbeing_paused',{paused});
      setActivitySession(current=>current?{...current,elapsed,paused,serverSessionId,startedAt:paused?current.startedAt:Date.now()-elapsed*1000}:current);
    }catch(error){setNotice(wellbeingErrorMessage(error,'Could not pause this activity. Please try again.'));}
  }
  async function completeActivity() {
    if (!data || !activitySession) return;
    const activity = activityDefinition(activitySession.id);
    const required = activity.minutes * 60;
    if (activitySession.elapsed < required || activityBackendStepRef.current < 3) { setNotice('Stay with the guided activity until the timer is complete.'); return; }
    try {
      const walletOwnerMatches = walletOwnerMatchesCurrentUser();
      let wellbeingLeaderboardPoints = 0;
      let wellbeingSeasonPointsAwarded = false;
      if (activitySession.serverSessionId && user && supabase) {
        if (!isOnline) {
          queuePendingWellbeingPointCompletion(user.id, activitySession.serverSessionId);
        } else {
          try {
            const pointResult = await completeWellbeingPointSession(activitySession.serverSessionId);
            if (pointResult.completed) {
              wellbeingLeaderboardPoints = pointResult.points;
              wellbeingSeasonPointsAwarded = pointResult.seasonPointsAwarded;
            } else if (pointResult.remainingSeconds > 0) {
              setNotice(`The server timer still needs ${Math.ceil(pointResult.remainingSeconds / 60)} more minute(s) before leaderboard points can be verified.`);
              return;
            }
          } catch (serverError) {
            console.warn('Wellbeing leaderboard point verification failed; completion will retry:', serverError);
            queuePendingWellbeingPointCompletion(user.id, activitySession.serverSessionId);
          }
        }
      }
      const result = await invoke<{ coins:number; record:ActivityRecord; data:TrackerData }>('complete_wellbeing_activity', { transactionId: crypto.randomUUID(), walletUserId: walletUserIdForLocalReward() });
      const records = await invoke<ActivityRecord[]>('get_wellbeing_records');
      const nextData = await getTrackerData();
      setActivityRecords(records);
      setData(nextData);
      if (wellbeingLeaderboardPoints > 0) {
        applyLeaderboardPointsDelta(wellbeingLeaderboardPoints);
        void refreshLeaderboard();
      }
      const verifiedPointMessage = wellbeingLeaderboardPoints > 0
        ? ` +${wellbeingLeaderboardPoints} LBPTS${wellbeingSeasonPointsAwarded ? ' and +1 Season Point' : ''}.`
        : '';
      const seasonGapMessage = wellbeingLeaderboardPoints > 0 && !wellbeingSeasonPointsAwarded
        ? ' No Season Point was added because this activity fell outside an eligible season window.'
        : '';
      setNotice(result.coins > 0
        ? `${activity.title} complete — +${result.coins} Balance Coins secured.${verifiedPointMessage}${seasonGapMessage}`
        : !walletOwnerMatches
          ? `${activity.title} complete. Balance Coins were not added because this device wallet belongs to another account.`
          : `${activity.title} complete. Today's wellbeing reward cap has been reached.`);
      if (activityTimerRef.current) window.clearInterval(activityTimerRef.current);
      activityTimerRef.current = null;
      setActivitySession(null);
    } catch (error) {
      setNotice(wellbeingErrorMessage(error, 'Couldn’t complete this activity. Please try again.'));
    }
  }
  async function saveLimit(exe:string, limit:AppLimit) { if(!data)return; try{setData(await saveAppLimit(exe,limit));setNotice(`${friendlyAppName(exe,exe)} protection saved.`);}catch(error){console.error(error);setNotice(error instanceof Error?error.message:'Could not save that app protection.');} }
  async function removeLimit(exe:string){ if(!data)return; setData(await removeAppLimit(exe)); setNotice(`${friendlyAppName(exe,exe)} protection removed.`); }
  async function buyReward(reward:Reward){
    if(!data)return;
    try{
      if(!await ensureOfflineWalletAllowance(reward.price)){
        setNotice('Connect to the internet once to reserve enough coins for this purchase.');
        return;
      }
      const next=await purchaseReward(reward.id);
      setData(next);
      dataRef.current=next;
      setNotice(`${reward.name} unlocked.`);
      if(user&&supabase&&isOnline)void syncPendingWalletSpends();
    }catch(error){setNotice(error instanceof Error?error.message:'You need more Balance Coins.');}
  }
  async function equip(reward:Reward){
    if(!data)return;
    try{
      const next=await equipReward(reward.id);
      setData(next);
      if(reward.kind==='frame'&&user&&supabase&&isOnline){
        try{await updateProfileEquippedFrame(reward.id);}
        catch(error){console.warn('Public profile frame sync failed:',error);setNotice(`${reward.name} equipped locally. Public profile sync will retry when available.`);return;}
      }
      setNotice(`${reward.name} equipped.`);
    }catch(error){setNotice(error instanceof Error?error.message:'Could not equip that reward.');}
  }
  async function exchangeCoinsForLeaderboardPoints(coins:number){
    if(!data)return;
    if(!user||!supabase||!isOnline){
      setNotice('Connect to the internet to exchange Balance Coins for leaderboard points.');
      return;
    }
    const amount=Math.floor(Number(coins));
    if(!Number.isFinite(amount)||amount<10||amount>3000||amount%10!==0){
      setNotice('Choose a Balance Coin amount from 10 to 3,000 in multiples of 10.');
      return;
    }
    if(amount>data.settings.coins){
      setNotice('You need ' + (amount-data.settings.coins).toLocaleString() + ' more Balance Coins.');
      return;
    }
    try{
      if(!await ensureServerWalletBootstrap()){
        setNotice('Your server wallet is not ready on this device yet. Your Balance Coins have not been changed.');
        return;
      }
      const exchangeId=crypto.randomUUID();
      const queued=await queueBalanceCoinExchange(amount,exchangeId);
      setData(queued);
      dataRef.current=queued;
      await syncPendingWalletSpends();

      const stillPending=dataRef.current?.wallet_outbox.some(item=>item.transaction_id===exchangeId) ?? true;
      if(stillPending){
        setNotice('Your exchange is safely queued. The coins are held locally and the exchange will retry when the server confirms it.');
      }else{
        void refreshLeaderboard();
        void refreshSeasonProgress();
      }
    }catch(error){
      console.error('Balance Coin exchange could not be queued:',error);
      const failureMessage = typeof error==='string'
        ? error
        : error&&typeof error==='object'&&'message' in error&&typeof error.message==='string'
          ? error.message
          : 'Could not queue this Balance Coin exchange.';
      setNotice(failureMessage);
    }
  }

  function previewWindowKey(now = new Date()) { const d = new Date(now); const day = d.getDay(); const mondayOffset = day === 0 ? -6 : 1 - day; d.setDate(d.getDate() + mondayOffset); return d.toISOString().slice(0,10); }
  function previewState() {
    try { const raw = localStorage.getItem('liba-bilancia-theme-previews'); const parsed = raw ? JSON.parse(raw) as { week?: string; dates?: string[] } : {}; const week = previewWindowKey(); const dates = parsed.week === week ? (parsed.dates ?? []) : []; return { week, dates }; } catch { return { week: previewWindowKey(), dates: [] as string[] }; }
  }
  function beginThemePreview(themeId:string) {
    const theme = themeById(themeId);
    if (theme.price <= 0) { setNotice('Free themes do not use your weekly preview allowance.'); return; }
    if (themePreview) return;
    const today = new Date().toDateString();
    const state = previewState();
    if (state.dates.length >= 2) { setNotice('You have used both theme previews for this week.'); return; }
    if (state.dates.includes(today)) { setNotice('You can preview once per day, up to twice per week.'); return; }
    const nextDates = [...state.dates, today];
    localStorage.setItem('liba-bilancia-theme-previews', JSON.stringify({ week: state.week, dates: nextDates }));
    setThemePreview(themeId);
    if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
    previewTimerRef.current = window.setTimeout(()=>setThemePreview(null), 15000);
  }
  function endThemePreview() { if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current); previewTimerRef.current = null; setThemePreview(null); }
  async function applyTheme(themeId:string){ if(!data)return; endThemePreview(); setData(await saveSettings({...data.settings,theme:themeId})); setNotice(`${themeById(themeId).name} equipped.`); }
  async function saveDisplayName(name:string){
    if(!data)return;
    const clean=name.trim().slice(0,28);
    if(!clean){setNotice('Choose a display name first.');return;}
    setData(await saveSettings({...data.settings,displayName:clean}));
    setProfileDisplayName(clean);
    if(user&&supabase){
      try{
        await updateProfileDisplayName(clean);
        void refreshLeaderboard();
      }catch(error){
        console.error(error);
        setNotice('Saved locally, but cloud profile update failed.');
        return;
      }
    }
    setNotice(`Identity set to ${clean}.`);
  }

  async function saveProfileUsername(username:string){
    if(!user||!supabase) return;
    const clean=username.trim().toLowerCase();
    if(!/^[a-z0-9_]{3,20}$/.test(clean)){
      setNotice('Username must be 3–20 characters using lowercase letters, numbers, or underscores.');
      return;
    }
    if(clean===profileUsername) return;
    await updateProfileUsername(clean);
    setProfileUsername(clean);
    void refreshLeaderboard();
    setNotice(`Username changed to @${clean}.`);
  }

  async function changeProfileOnlineStatus(enabled:boolean){
    const previous=profileShowOnlineStatus;
    setProfileShowOnlineStatus(enabled);
    if(!user||!supabase){
      setNotice(enabled?'Online status shown locally.':'Online status hidden locally.');
      return;
    }
    try{
      await setProfileOnlineStatus(enabled);
      setLeaderboard(current=>current.map(row=>row.user_id===user.id?{...row,show_online_status:enabled}:row));
      setNotice(enabled?'Online status is now visible.':'Online status is now private.');
    }catch(error){
      setProfileShowOnlineStatus(previous);
      setNotice(error instanceof Error?error.message:'Could not update online status.');
    }
  }

  function activateOfflineMode() {
    const existing = readOfflineProfile();
    const snapshot: OfflineProfileSnapshot = existing ?? {
      id: `${OFFLINE_GUEST_PREFIX}${crypto.randomUUID?.() || `guest-${Date.now()}-${Math.random().toString(16).slice(2)}`}`,
      displayName: 'Offline user',
      avatarUrl: '',
      savedAt: Date.now(),
    };

    saveOfflineProfile(snapshot);
    setOfflineProfile(snapshot);
    setProfileDisplayName(snapshot.displayName);
    setProfileAvatarUrl(snapshot.avatarUrl);
    setNeedsUsername(false);
    setProfileReady(true);
    setNotice('Offline mode - activity stays on this device until you sign in and sync.');
  }
  if(!authReady) return <Splash/>;
  if(!supabaseConfigured && isOnline) return <CloudSetupScreen issue={supabaseConfigIssue ?? 'Cloud authentication is not configured.'}/>;
  if(!session && !offlineProfile) return <LoginScreen onGoogleLogin={signInWithGoogle} onMicrosoftLogin={signInWithAzure} onContinueOffline={()=>activateOfflineMode()} notice={notice}/>;
  if(passwordRecovery && user) return <PasswordRecoveryScreen user={user} onComplete={async()=>{ try { await supabase?.auth.signOut(); } finally { setPasswordRecovery(false); setNotice('Password changed successfully. Sign in with your new password.'); } }} onCancel={async()=>{ try { await supabase?.auth.signOut(); } finally { setPasswordRecovery(false); setNotice('Password reset cancelled.'); } }} />;
  if(needsUsername && user) return <UsernameSetup user={user} onComplete={async(username)=>{ await updateProfileUsername(username); setProfileUsername(username); setProfileDisplayName(data?.settings.displayName || profileDisplayName || username); setNeedsUsername(false); setShowOnboarding(true); setNotice(`Welcome, ${username}.`); }} />;

  if(!profileReady || !data) return <Splash/>;

  const appName=data.current_exe ? friendlyAppName(data.current_app ?? data.current_exe, data.current_exe) : 'No foreground app';
  const currentLimit=data.current_exe?data.settings.appLimits[data.current_exe]:undefined;
  const currentRemaining=currentLimit?Math.max(0,currentLimit.dailyMinutes-minutes(todayForExe(data,data.current_exe!))):null;
  const go=(next:View)=>{
    if(activitySession && next!=='Wellbeing') return;
    setPaletteOpen(false);
    setView(next);
  };
  const openProfile=()=>{
    if(activitySession) return;
    if(view!=='Profile') setProfileReturnView(view);
    setPaletteOpen(false);
    setNotificationsOpen(false);
    void refreshLeaderboard();
    void refreshSeasonProgress();
    setView('Profile');
  };
  const handleProfileAvatarSaved=(url:string)=>{
    setProfileAvatarUrl(url);
    if(user&&isOnline) void refreshLeaderboard();
  };
  const returnFromProfile=()=>{
    setView(profileReturnView==='Profile'?'Home':profileReturnView);
  };
  const rootClass=`app-shell ${sidebarCollapsed?'sidebar-collapsed':''} ${(focusRunning || focusCompleted)?'focus-active':''}`;

return <div className={rootClass} data-mode={data.settings.mode.replace(' ', '-')} data-view={view} onContextMenu={event=>event.preventDefault()}>
    <aside className="sidebar">
      <div className="brand-row"><div className="brand" data-onboarding-target="brand"><BrandMark />{!sidebarCollapsed&&<div><strong>Liba Bilancia</strong><span>Own your screen time.</span></div>}</div><button className="sidebar-toggle" onClick={()=>setSidebarCollapsed(v=>!v)} title={sidebarCollapsed?'Show sidebar':'Hide sidebar'} aria-label={sidebarCollapsed?'Show sidebar':'Hide sidebar'}><Icon name="menu" size={17}/></button></div>
            <div className="sidebar-nav-scroll"><nav className="nav-list">{([['Home','grid'],['Focus','focus'],['Insights','insights'],['Control','control'],['Wellbeing','activity'],['Challenges','target'],['Season','sparkles'],['Rewards','shop'],['Leaderboard','trophy'],['Journal','book-open'],['Settings','settings']] as [View,string][]).map(([id,icon])=>{const locked=Boolean(activitySession&&id!=='Wellbeing');return <button key={id} disabled={locked} className={`nav-item ${view===id?'active':''} ${locked?'session-locked-nav':''}`} onClick={()=>go(id)} title={locked?'Finish the current wellbeing activity first':id}><Icon name={icon}/>{!sidebarCollapsed&&<span>{id==='Rewards'?'Vault':id}</span>}</button>})}</nav></div>
      <div className="sidebar-progress" data-onboarding-target="daily-focus" aria-label="Daily focus progress"><div className="sidebar-progress-head"><span>Daily Focus</span><strong>{today.focus>=data.settings.dailyFocusTargetMinutes?'Complete':`${Math.round(Math.min(100,(today.focus/Math.max(1,data.settings.dailyFocusTargetMinutes))*100))}%`}</strong></div><div className="sidebar-progress-bar"><span style={{width:`${Math.min(100,(today.focus/Math.max(1,data.settings.dailyFocusTargetMinutes))*100)}%`}}/></div><div className="sidebar-progress-row"><span>{today.focus>=data.settings.dailyFocusTargetMinutes?'Target met - keep building':`${today.focus} / ${data.settings.dailyFocusTargetMinutes} min`}</span><strong className="sidebar-streak">Streak {streak}d</strong></div></div>
      <div className="sidebar-bottom"><div className="coin-mini"><span>{sidebarCollapsed?'Coins':'Balance Coins'}</span><strong>{formatPoints(data.settings.coins)}</strong></div><button className="pause-btn" onClick={()=>void togglePause()}>{sidebarCollapsed?(data.tracking_paused?'Resume':'Pause'):(data.tracking_paused?'Resume tracking':'Pause tracking')}</button></div>
    </aside>

    <main className="main-pane">
      <header className="topbar">
        <div><h1>{view==='Profile'?'Your Profile':view}</h1></div>
        <div className="top-actions">
          <div className="notification-zone">
            <button
              type="button"
              className={`notification-bell ${notificationsOpen ? 'open' : ''}`}
              disabled={Boolean(activitySession)}
              aria-label={unreadNotificationCount ? `${unreadNotificationCount} unread notifications` : 'Notifications'}
              aria-expanded={notificationsOpen}
              onClick={()=>{
                const next=!notificationsOpen;
                setNotificationsOpen(next);
                if(next&&unreadNotificationCount>0) markAllNotificationsRead();
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>
              </svg>
              {unreadNotificationCount>0&&<span className="notification-bell-dot" aria-hidden="true"/>}
            </button>

            {notificationsOpen&&<div className="notification-popover" role="dialog" aria-label="Notifications">
              <div className="notification-popover-head">
                <div>
                  <span className="section-label">INBOX</span>
                  <h3>Notifications</h3>
                </div>
                <div className="notification-popover-actions">
                  {unreadNotificationCount>0&&<button type="button" className="notification-mark-btn" onClick={markAllNotificationsRead}>Mark read</button>}
                  <button type="button" className="notification-close-btn" aria-label="Close notifications" onClick={()=>setNotificationsOpen(false)}>x</button>
                </div>
              </div>

              <div className="notification-list">
                {notifications.length
                  ? notifications.map(item=><article key={item.id} className={`notification-item ${item.unread?'unread':''}`}>
                      <button type="button" className="notification-item-main" onClick={()=>markNotificationRead(item.id)}>
                        <span className={`notification-item-icon ${item.kind}`} aria-hidden="true">
                          {item.kind==='milestone'?'M':item.kind==='update'?'U':item.kind==='sync'?'S':'i'}
                        </span>
                        <span className="notification-item-copy">
                          <strong>{item.title}</strong>
                          <span>{item.body}</span>
                          <small>{notificationAge(item.createdAt)}</small>
                        </span>
                        {item.unread&&<i className="notification-unread-dot" aria-hidden="true"/>}
                      </button>
                      <div className="notification-item-actions">
                        {item.action==='update'&&update&&<button
                          type="button"
                          className="primary-btn small"
                          onClick={()=>{
                            markNotificationRead(item.id);
                            setNotificationsOpen(false);
                            void (updateDownloaded ? installAvailableUpdate() : downloadAvailableUpdate());
                          }}
                        >
                          {updateDownloaded?'Install':'View update'}
                        </button>}
                        <button type="button" className="notification-dismiss" onClick={()=>dismissNotification(item.id)} aria-label={`Dismiss ${item.title}`}>x</button>
                      </div>
                    </article>)
                  : <div className="notification-empty">
                      <div className="notification-empty-bell">!</div>
                      <strong>You are all caught up.</strong>
                      <span>Milestones, releases, and important events will appear here.</span>
                    </div>}
              </div>
            </div>}
          </div>

          <div className="mode-switch">{modes.map(mode=><button key={mode} disabled={Boolean(activitySession)||focusRunning} className={data.settings.mode===mode?'selected':''} onClick={()=>void changeMode(mode)}>{mode}</button>)}</div>
          <button type="button" className="balance-pill" data-onboarding-target="balance-coins" title="Open Vault" onClick={()=>go('Rewards')}><span className="balance-pill-icon" aria-hidden="true"><Icon name="sparkles" size={13}/></span><span className="balance-pill-copy"><strong>{formatPoints(data.settings.coins)}</strong><small>Balance Coins</small></span></button><div className="leaderboard-points-pill" title="Your leaderboard points" aria-label={`Leaderboard points: ${formatPoints(profilePoints)}`}><span className="leaderboard-points-icon" aria-hidden="true"><Icon name="trophy" size={12}/></span><span className="leaderboard-points-copy"><strong>{formatPoints(profilePoints)}</strong><small>Leaderboard pts</small></span></div>
          <span className={`connection-pill ${isOnline?'online':'offline'}`} role="status" title={isOnline?'Cloud features available':'Tracking continues locally; cloud features need internet'}><i aria-hidden="true"/>{isOnline?'Online':'Offline'}</span>
          <div className="profile-chip"><button type="button" className="profile-main" title="Open Profile" aria-label={`Open ${displayName}'s profile`} data-onboarding-target="profile-entry" onClick={openProfile}><AvatarWithFrame row={{user_id:user?.id??'local-user',display_name:displayName,total_points:profilePoints,created_at:user?.created_at??'',avatar_url:profileAvatarUrl||null,equipped_frame:data.settings.equippedFrame,is_verified:profileVerified,show_online_status:profileShowOnlineStatus}} size="row"/><strong>{displayName}</strong>{profileVerified&&<VerifiedBadge size="sm"/>}</button><button className="signout" disabled={Boolean(activitySession)} onClick={()=>void supabase?.auth.signOut()}>Sign out</button></div>
        </div>
      </header>

      {!isOnline&&<div className="offline-banner"><strong>Offline mode</strong><span>Liba Bilancia keeps tracking locally. Sign-in, leaderboard sync, activity rewards and updates need an internet connection.</span></div>}
      {notice&&<button className="notice" onClick={()=>setNotice('')}><span>{notice}</span><span>x</span></button>}

      {update&&<div className={`update-banner ${updatePhase==='downloading'?'is-downloading':''}`} role="status">
        <div className="update-copy">
          <span className="section-label">{updatePhase==='downloading'?'Downloading update':updateDownloaded?'Update downloaded':updatePhase==='installing'?'Installing update':'Update available'}</span>
          <strong>Liba Bilancia {update.version} is available.</strong>
          <small>{updatePhase==='downloading'?'Your current version remains usable while the update downloads.':updateDownloaded?'The download is ready. Install and restart when convenient.':updatePhase==='installing'?'Windows is applying the update. The app will close during installation.':'Download the update first. You can continue using Liba Bilancia while it downloads.'}</small>
          {updatePhase==='downloading'&&<div className="update-download-status">
            <div className="update-progress" role="progressbar" aria-label="Update download progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={updateContentLength&&updateContentLength>0?Math.min(100,Math.round(updateDownloadedBytes/updateContentLength*100)):undefined}>
              <span className={updateContentLength&&updateContentLength>0?'':'indeterminate'} style={updateContentLength&&updateContentLength>0?{width:`${Math.min(100,(updateDownloadedBytes/updateContentLength)*100)}%`}:undefined}/>
            </div>
            <small>{updateContentLength&&updateContentLength>0?`${Math.min(100,Math.round(updateDownloadedBytes/updateContentLength*100))}% - ${formatUpdaterBytes(updateDownloadedBytes)} of ${formatUpdaterBytes(updateContentLength)}`:`${formatUpdaterBytes(updateDownloadedBytes)} downloaded - preparing progress total`}</small>
          </div>}
          {updateDownloaded&&<small className="update-complete-meta">Download complete - {formatUpdaterBytes(updateDownloadedBytes)}</small>}
          {updateError&&<div className="update-error" role="alert"><strong>Update failed</strong><pre>{updateError}</pre></div>}
        </div>
        <div className="update-actions">
          <button className="ghost-btn small" onClick={()=>void dismissAvailableUpdate()} disabled={updateBusy}>Later</button>
          <button className="primary-btn small" onClick={()=>void (updateDownloaded?installAvailableUpdate():downloadAvailableUpdate())} disabled={updateBusy||updatePhase==='installing'}>{updatePhase==='downloading'?'Downloading...':updatePhase==='installing'?'Installing...':updateDownloaded?'Install & restart':'Download update'}</button>
        </div>
      </div>}

      {quote&&<div className="motivation-toast"><div><span className="section-label">Lock In</span><strong>{quote}</strong><small>Liba Bilancia noticed a distraction pattern.</small></div><div className="motivation-actions"><button className="ghost-btn small" onClick={()=>setQuote(null)}>Dismiss</button><button className="primary-btn small" onClick={()=>{setQuote(null);void startFocus();}}>Start Focus</button></div></div>}

      {view==='Home'&&<Overview data={data} score={score} today={today} topApps={topApps} streak={streak} onStartFocus={()=>void startFocus()} onGo={go} currentRemaining={currentRemaining} appName={appName}/>}
      {view==='Focus'&&<FocusPage data={data} minutes={focusMinutes} remaining={focusRemaining} running={focusRunning} completed={focusCompleted} focusApps={focusApps} setFocusApps={setFocusApps} knownApps={[...protectionApps, ...runningApps.filter(app => !protectionApps.some(installed => installed.exe.toLowerCase() === app.exe.toLowerCase()))]} runningAppsLoading={runningAppsLoading} runningAppsError={runningAppsError} onRefreshApps={refreshRunningApps} onDuration={v=>{if(verifiedFocusSessionIdRef.current){const id=verifiedFocusSessionIdRef.current;verifiedFocusSessionIdRef.current=null;if(user&&supabase&&isOnline)void cancelVerifiedFocusSession(id).catch(()=>undefined);}setFocusMinutes(v);setFocusRemaining(v*60)}} onChangeMode={changeMode} onStart={startFocus} onPause={pauseFocus} onReset={()=>{focusCompletionLockRef.current=false;focusEndAtRef.current=null;setFocusRunning(false);const sessionId=verifiedFocusSessionIdRef.current;verifiedFocusSessionIdRef.current=null;if(sessionId&&user&&supabase&&isOnline)void cancelVerifiedFocusSession(sessionId).catch(()=>undefined);setFocusRemaining(focusMinutes*60);clearFocusDraft(user?.id, offlineProfile?.id);consumeFocusResumePending(user?.id, offlineProfile?.id);setNotice('');void setFocusProtection(false,focusApps,data.settings.mode).then(()=>restoreFocusWindow()).catch(()=>restoreFocusWindow())}} onToggleFullscreen={toggleFocusFullscreen} fullscreen={focusFullscreen}/>}
      {view==='Insights'&&<Insights data={data} weekly={weekly} topApps={topApps}/>}
      {view==='Control'&&<ControlPage data={data} topApps={appOptions} runningApps={runningApps} protectionApps={protectionApps} protectionAppsLoading={protectionAppsLoading} protectionAppsError={protectionAppsError} onRefreshProtectionApps={refreshProtectionApps} onSaveLimit={saveLimit} onRemoveLimit={removeLimit} focusApps={focusApps} setFocusApps={setFocusApps}/>}
      {view==='Wellbeing'&&<WellbeingPage records={activityRecords} todayRecords={activityTodayRecords} todayPoints={activityPointsToday} session={activitySession} onStart={startActivity} onComplete={completeActivity} onCancel={stopActivity} onTogglePause={()=>void toggleActivityPause()}/>}
      {view==='Challenges'&&<ChallengesPage userId={user?.id ?? offlineProfile?.id ?? 'local-user'} data={data} setData={setData} streak={streak}/>}
      {view==='Season'&&<SeasonPage progress={seasonProgress} firstLightProgress={firstLightProgress} loading={seasonLoading} error={seasonError} online={isOnline} claiming={seasonClaimBusy} userId={user?.id ?? ''} onRefresh={refreshSeasonProgress} onClaim={claimSeasonFinale}/> }
      {view==='Rewards'&&<RewardsPage data={data} rewards={rewards} filter={shopFilter} setFilter={setShopFilter} search={themeSearch} setSearch={setThemeSearch} preview={themePreview} onPreview={beginThemePreview} onBuy={buyReward} onEquip={equip} onApplyTheme={applyTheme} onResetPreview={endThemePreview} onExchange={exchangeCoinsForLeaderboardPoints} focusAlarms={FOCUS_ALARMS} equippedFocusAlarmId={equippedFocusAlarmId} onPreviewFocusAlarm={previewFocusAlarm} onBuyFocusAlarm={buyFocusAlarm} onEquipFocusAlarm={equipFocusAlarm}/>} 
      {view==='Leaderboard'&&<Leaderboard data={leaderboard} userId={user?.id ?? ''} onlineUserIds={onlineUserIds} refresh={refreshLeaderboard} loading={leaderboardLoading}/>}
      {view==='Journal'&&data&&<JournalPage userId={user?.id ?? 'local-user'} data={data} setData={setData} onSpend={spendCoinsForOfflinePurchase}/>}
      {view==='Profile'&&<ProfilePage
        user={user}
        data={data}
        displayName={displayName}
        username={profileUsername}
        avatarUrl={profileAvatarUrl}
        profilePoints={profilePoints}
        profileVerified={profileVerified}
        profileShowOnlineStatus={profileShowOnlineStatus}
        leaderboard={leaderboard}
        seasonProgress={seasonProgress}
        streak={streak}
        equippedFocusAlarmId={equippedFocusAlarmId}
        onlineUserIds={onlineUserIds}
        onBack={returnFromProfile}
        onAvatarSaved={handleProfileAvatarSaved}
        onSaveDisplayName={saveDisplayName}
        onSaveUsername={saveProfileUsername}
        onSignOut={async()=>{await supabase?.auth.signOut();}}
      />}
      {view==='Settings'&&<SettingsPage
        data={data}
        setData={setData}
        user={user}
        appearance={appearance}
        onAppearanceChange={changeAppearance}
        onCheckForUpdates={checkForUpdates}
        updateCheckBusy={updateBusy}
        profileShowOnlineStatus={profileShowOnlineStatus}
        onProfileOnlineStatusChange={changeProfileOnlineStatus}
        onRestartWorkshop={restartWorkshop}
        onOpenProfile={()=>{setProfileReturnView('Settings');setSettingsActiveSection('profile');setPaletteOpen(false);setNotificationsOpen(false);void refreshLeaderboard();void refreshSeasonProgress();setView('Profile');}}
        settingsActiveSection={settingsActiveSection}
        setSettingsActiveSection={setSettingsActiveSection}
      />}
    </main>

    <SeasonWrapped showArchive={view === 'Season'} />
    {paletteOpen&&<CommandPalette onClose={()=>setPaletteOpen(false)} onGo={go} onStartFocus={()=>{setPaletteOpen(false);void startFocus();}}/>}
    {showOnboarding&&user&&<Onboarding onDone={finishOnboarding} onNavigate={go} currentView={view}/>}
    {closePrompt&&<ClosePrompt onDismiss={()=>setClosePrompt(false)} onBackground={async()=>{setClosePrompt(false);try{await hideToTray();}catch(error){setNotice(error instanceof Error?error.message:'Could not move Liba Bilancia to the system tray.');}}} onQuit={async()=>{setClosePrompt(false);saveFocusDraft();markFocusResumePending(user?.id, offlineProfile?.id);allowCloseRef.current=true;try{await quitApp();}catch(error){setNotice(error instanceof Error?error.message:'Could not close Liba Bilancia.');}}}/>}

  </div>;
}


class DiagnosticErrorBoundary extends Component<{children:ReactNode},{hasError:boolean}> {
  state={hasError:false};
  static getDerivedStateFromError() { return {hasError:true}; }
  componentDidCatch(error:unknown, info:ErrorInfo) {
    void reportDiagnostic('react.error-boundary', error, { componentStack: info.componentStack || undefined });
  }
  render() {
    if (!this.state.hasError) return this.props.children;
    return <div className="app-shell" style={{minHeight:'100vh',display:'grid',placeItems:'center',padding:24}}>
      <section className="panel" style={{maxWidth:620,width:'100%',textAlign:'center',padding:32}}>
        <span className="section-label">RECOVERY MODE</span>
        <h2>Liba Bilancia hit an interface error.</h2>
        <p className="muted-copy">Your local tracking data is still stored. Restart the interface, then copy the diagnostic report from Settings if the problem happens again.</p>
        <div style={{display:'flex',justifyContent:'center',gap:10,flexWrap:'wrap'}}>
          <button type="button" className="primary-btn" onClick={()=>window.location.reload()}>Restart interface</button>
          <button type="button" className="ghost-btn" onClick={async()=>{try{const report=await getDiagnosticReport();await navigator.clipboard.writeText(report.text);}catch{}}}>Copy diagnostics</button>
        </div>
      </section>
    </div>;
  }
}
export default function AppRoot() { return <DiagnosticErrorBoundary><App/></DiagnosticErrorBoundary>; }

function todayForExe(data:TrackerData,exe:string){const key=new Date().toDateString();let total=data.sessions.filter(s=>s.exe===exe&&new Date(s.started_at).toDateString()===key).reduce((a,s)=>a+s.duration_secs,0);if(data.current_exe===exe)total+=data.current_session_secs;return total;}
function Splash(){return <div className="splash"><div className="loader-orbit"/><strong>Starting Liba Bilancia</strong><span>Bringing the tracker online…</span></div>;}
function CloudSetupScreen({issue}:{issue:string}){return <div className="login-screen"><div className="login-card"><BrandMark big /><div className="eyebrow">Cloud setup needed</div><h1>One last connection.</h1><p>Liba Bilancia requires its Supabase connection before anyone can use the account and global leaderboard.</p><div className="setup-error"><strong>{issue}</strong><code>Create <b>.env</b> beside package.json with VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.</code></div><button className="primary-btn wide" onClick={()=>window.location.reload()}>Retry connection</button></div></div>;}
function PasswordRecoveryScreen({user,onComplete,onCancel}:{user:User;onComplete:()=>Promise<void>;onCancel:()=>Promise<void>}){
  const [password,setPassword]=useState('');
  const [confirmPassword,setConfirmPassword]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');

  const submit=async()=>{
    if(busy) return;
    const clean=password.trim();
    if(clean.length<8){setMessage('Use a password with at least 8 characters.');return;}
    if(clean!==confirmPassword){setMessage('Your passwords do not match.');return;}
    setBusy(true);setMessage('');
    try{await updatePassword(clean);await onComplete();}
    catch(error){setMessage(error instanceof Error?error.message:'Could not update your password.');}
    finally{setBusy(false);}
  };

  return <div className="login-screen username-screen">
    <div className="login-card username-card password-recovery-card">
      <BrandMark big/>
      <div className="eyebrow">Password recovery</div>
      <h1>Set a new password.</h1>
      <p>We’ve verified the recovery link for <strong>{user.email ?? 'your account'}</strong>. Choose a new password below.</p>
      <label className="field"><span>New password</span><input autoFocus type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void submit()}} placeholder="At least 8 characters"/></label>
      <label className="field"><span>Confirm new password</span><input type="password" autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void submit()}} placeholder="Repeat your new password"/></label>
      {message&&<div className="login-error">{message}</div>}
      <button className="primary-btn wide" disabled={busy} onClick={()=>void submit()}>{busy?'Updating password…':'Update password'}</button>
      <button className="text-btn" disabled={busy} onClick={()=>void onCancel()}>Cancel and return to sign in</button>
      <div className="privacy-note">After the change, you’ll return to sign in so you can verify the new password.</div>
    </div>
  </div>;
}

function UsernameSetup({user,onComplete}:{user:User;onComplete:(username:string)=>Promise<void>}){
  const [value,setValue]=useState('');
  const [status,setStatus]=useState<'idle'|'checking'|'available'|'taken'|'invalid'|'error'>('idle');
  const [message,setMessage]=useState('Choose a unique username for Liba Bilancia.');
  const [busy,setBusy]=useState(false);

  useEffect(()=>{
    const clean=value.trim().toLowerCase();
    if(!clean){setStatus('idle');setMessage('Choose a unique username for Liba Bilancia.');return;}
    if(!/^[a-z0-9_]{3,20}$/.test(clean)){setStatus('invalid');setMessage('Use 3–20 lowercase letters, numbers, or underscores.');return;}
    setStatus('checking');setMessage('Checking availability…');
    const id=window.setTimeout(()=>{
      void isUsernameAvailable(clean).then(ok=>{setStatus(ok?'available':'taken');setMessage(ok?'Username available.':'That username is already taken.');}).catch(()=>{setStatus('error');setMessage('Could not check availability right now.');});
    },320);
    return ()=>window.clearTimeout(id);
  },[value]);

  const canContinue=status==='available'&&!busy;
  const submit=async()=>{
    if(!canContinue)return;
    setBusy(true);
    try{await onComplete(value.trim().toLowerCase());}
    catch(error){setStatus('error');setMessage(error instanceof Error?error.message:'Could not save that username.');}
    finally{setBusy(false);}
  };

  return <div className="login-screen username-screen"><div className="login-card username-card"><BrandMark big/><div className="eyebrow">One-time setup</div><h1>Choose your username.</h1><p>This is the name Liba Bilancia will use for your profile and leaderboard identity.</p><label className="field"><span>Username</span><input autoFocus maxLength={20} value={value} onChange={e=>setValue(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g,''))} onKeyDown={e=>{if(e.key==='Enter')void submit()}} placeholder="your_username"/></label><div className={`username-status ${status}`}><span className="status-dot"/>{message}</div><button className="primary-btn wide" disabled={!canContinue} onClick={()=>void submit()}>{busy?'Saving…':'Continue'}</button><div className="privacy-note">Signed in as {user.email ?? 'your Google account'}.</div></div></div>;}

function LoginScreen({onGoogleLogin,onMicrosoftLogin,onContinueOffline,notice}:{onGoogleLogin:()=>Promise<void>;onMicrosoftLogin:()=>Promise<void>;onContinueOffline:()=>void;notice:string}){
  const [method,setMethod]=useState<'choices'|'email'>('choices');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [confirmPassword,setConfirmPassword]=useState('');
  const [mode,setMode]=useState<'signin'|'signup'>('signin');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [pendingConfirmationEmail,setPendingConfirmationEmail]=useState('');
  const [resetCooldown,setResetCooldown]=useState<number>(0);
  const run=async(action:()=>Promise<void>)=>{
    if(busy)return;
    setBusy(true);setMessage('');
    try{await action();}
    catch(error){
  const raw = error instanceof Error ? error.message : '';

  if (raw.includes('Unsupported provider') && raw.includes('not enabled')){
    setMessage('Microsoft sign-in is not available yet. Please use Google, Email, or Offline mode.');
  } else if (raw.toLowerCase().includes('invalid login credentials')) {
    setMessage('The email or password is incorrect.');
  } else if (raw.toLowerCase().includes('email not confirmed')) {
    setMessage('Please confirm your email address first, then sign in again.');
  } else {
    setMessage(raw || 'Could not complete that request.');
  }
}
    finally{setBusy(false);}
  };

useEffect(()=>{
  if(resetCooldown<=0)return;
  const timer=window.setInterval(
    ()=>setResetCooldown(value=>Math.max(0,value-1)),
    1000
  );
  return()=>window.clearInterval(timer);
},[resetCooldown]);

  const submitEmail=async()=>{
    const clean=email.trim();
    if(!clean||!password){setMessage('Enter your email and password.');return;}
    setPendingConfirmationEmail('');
    if(mode==='signup'&&password!==confirmPassword){setMessage('Your passwords do not match.');return;}
    await run(async()=>{
      if(mode==='signin'){
        await signInWithEmailPassword(clean,password);
      }else{
        const result=await signUpWithEmailPassword(clean,password);
        if(!result.session){
          setPendingConfirmationEmail(clean);
          setMessage('Account created. Check your confirmation email, then return here and sign in.');
        }
      }
    });
  };

  const forgot=async()=>{
    if(resetCooldown>0){setMessage(`Wait ${resetCooldown}s before requesting another reset email.`);return;}
    if(!email.trim()){setMessage('Enter your email first.');return;}
    await run(async()=>{
      await resetPasswordForEmail(email);
      setResetCooldown(60);
      setMessage('Password reset link sent. Check your email. You can request another one after the cooldown if needed.');
    });
  };

  const resendConfirmation=async()=>{
    if(!pendingConfirmationEmail)return;
    await run(async()=>{
      await resendSignupConfirmation(pendingConfirmationEmail);
      setMessage('Confirmation email sent again. Check your inbox and spam folder.');
    });
  };

  return <div className="login-screen"><div className="login-card login-card-auth"><BrandMark big/><div className="eyebrow">Liba Bilancia</div><h1>A smarter relationship with your screen.</h1><p>Track Windows usage, set real limits, earn rewards, run Focus, and compare progress without sending detailed activity to the cloud.</p>
    {method==='choices'?<>
      <button className="google-btn" disabled={busy} onClick={()=>void run(onGoogleLogin)}><span>G</span> Continue with Google</button>
      <button className="microsoft-btn" disabled={busy} onClick={()=>void run(onMicrosoftLogin)}><span className="microsoft-mark"><i/><i/><i/><i/></span> Continue with Microsoft</button>
      <button className="email-login-btn" disabled={busy} onClick={()=>{setMethod('email');setMessage('');}}><span>✉</span> Continue with Email</button>
      <button className="offline-mode-btn" disabled={busy} onClick={onContinueOffline}><span aria-hidden="true">&#8599;</span> Continue offline</button>
    </>:<>
      <div className="auth-back-row"><button className="text-btn" onClick={()=>{setMethod('choices');setMessage('');}}>← All sign-in options</button></div>
      <div className="auth-mode-tabs"><button className={mode==='signin'?'active':''} onClick={()=>{setMode('signin');setMessage('');}}>Sign in</button><button className={mode==='signup'?'active':''} onClick={()=>{setMode('signup');setMessage('');}}>Create account</button></div>
      <label className="field"><span>Email</span><input autoFocus type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" onKeyDown={e=>{if(e.key==='Enter')void submitEmail()}}/></label>
      <label className="field"><span>Password</span><input type="password" autoComplete={mode==='signin'?'current-password':'new-password'} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters" onKeyDown={e=>{if(e.key==='Enter')void submitEmail()}}/></label>
      {mode==='signup'&&<label className="field"><span>Confirm password</span><input type="password" autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} placeholder="Repeat your password" onKeyDown={e=>{if(e.key==='Enter')void submitEmail()}}/></label>}
      <button className="primary-btn wide" disabled={busy} onClick={()=>void submitEmail()}>{busy?(mode==='signin'?'Signing in…':'Creating account…'):(mode==='signin'?'Sign in':'Create account')}</button>
      {mode==='signin'&&<button className="forgot-btn" disabled={busy||resetCooldown>0} onClick={()=>void forgot()}>{resetCooldown>0?('Resend reset email in '+resetCooldown+'s'):'Forgot your password?'}</button>}
      {pendingConfirmationEmail&&<button className="text-btn wide" disabled={busy} onClick={()=>void resendConfirmation()}>Resend confirmation email</button>}
    </>}
    <div className="privacy-note">Detailed activity remains local. Only the minimum leaderboard data is synchronized.</div>
    {(message||notice)&&<div className="login-error">{message||notice}</div>}
  </div></div>;
}

type WeatherState = {
  status:'loading'|'ready'|'stale'|'unavailable';
  temperature:number|null;
  code:number|null;
  isDay:number;
  place:string;
  source:'device'|'approximate'|'cached'|'none';
  label:string;
  emoji:string;
  updatedAt:number|null;
};
const WEATHER_STORAGE_KEY = 'liba-bilancia-weather-v2';

type WeatherLocation = { latitude:number; longitude:number; place:string; source:'device'|'approximate' };

function weatherLabel(code:number|null, isDay:number) {
  if (code === 0) return { label:isDay ? 'Clear skies' : 'Clear night', emoji:isDay ? '☀️' : '🌙' };
  if (code !== null && [1,2,3].includes(code)) return { label:'Partly cloudy', emoji:'⛅' };
  if (code !== null && [45,48].includes(code)) return { label:'Foggy', emoji:'🌫️' };
  if (code !== null && [51,53,55,56,57].includes(code)) return { label:'Drizzle', emoji:'🌦️' };
  if (code !== null && [61,63,65,66,67,80,81,82].includes(code)) return { label:'Rainy', emoji:'🌧️' };
  if (code !== null && [71,73,75,77,85,86].includes(code)) return { label:'Snowy', emoji:'❄️' };
  if (code !== null && [95,96,99].includes(code)) return { label:'Stormy', emoji:'⛈️' };
  return { label:'Current weather', emoji:'🌤️' };
}

function timezonePlaceName() {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const last = zone.split('/').pop() || '';
    const cleaned = last.replace(/_/g,' ').trim();
    return cleaned || 'Local area';
  } catch { return 'Local area'; }
}

async function fetchWithTimeout(url:string, timeoutMs:number) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {headers:{Accept:'application/json'}, signal:controller.signal});
  } finally {
    window.clearTimeout(timer);
  }
}

async function getApproximateWeatherLocation(): Promise<WeatherLocation|null> {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const place = timezonePlaceName();
  if (!place || place === 'Local area') return null;

  const params = new URLSearchParams({name:place,count:'5',language:'en',format:'json'});
  const response = await fetchWithTimeout(`https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`, 5000);
  if (!response.ok) throw new Error(`Geocoding request failed: ${response.status}`);
  const payload = await response.json() as {results?:Array<{latitude?:number;longitude?:number;name?:string;timezone?:string;country?:string;population?:number}>};
  const results = Array.isArray(payload.results) ? payload.results : [];
  const matchingTimezone = results.find(item => item.timezone === timezone);
  const selected = matchingTimezone ?? results.sort((a,b)=>(b.population ?? 0)-(a.population ?? 0))[0];
  if (!selected || typeof selected.latitude !== 'number' || typeof selected.longitude !== 'number') return null;
  const label = selected.name && selected.country ? `${selected.name}, ${selected.country}` : (selected.name || place);
  return {latitude:selected.latitude, longitude:selected.longitude, place:label, source:'approximate'};
}

async function getDeviceWeatherLocation(): Promise<WeatherLocation|null> {
  if (!navigator.geolocation) return null;
  return await new Promise(resolve => {
    navigator.geolocation.getCurrentPosition(
      position => resolve({
        latitude:position.coords.latitude,
        longitude:position.coords.longitude,
        place:'Current location',
        source:'device'
      }),
      () => resolve(null),
      {enableHighAccuracy:false,timeout:4500,maximumAge:30*60*1000}
    );
  });
}

function WeatherPill(){
  const [state,setState]=useState<WeatherState>(()=>{
    try{
      const raw=localStorage.getItem(WEATHER_STORAGE_KEY);
      if(raw){
        const cached=JSON.parse(raw) as WeatherState;
        if(typeof cached.temperature==='number') return {...cached,status:'stale',source:'cached'};
      }
    }catch{}
    return {status:'loading',temperature:null,code:null,isDay:1,place:timezonePlaceName(),source:'none',label:'Getting weather…',emoji:'🌤️',updatedAt:null};
  });
  const [attempt,setAttempt]=useState(0);

  useEffect(()=>{
    let alive=true;
    const load=async()=>{
      if(alive) setState(current => current.temperature===null ? {...current,status:'loading'} : {...current,status:'stale'});
      try{
        const location = await getDeviceWeatherLocation() ?? await getApproximateWeatherLocation();
        if(!location) throw new Error('No weather location available.');

        const params = new URLSearchParams({
          latitude:String(location.latitude),
          longitude:String(location.longitude),
          current:'temperature_2m,weather_code,is_day',
          timezone:'auto'
        });
        const response = await fetchWithTimeout(`https://api.open-meteo.com/v1/forecast?${params.toString()}`, 6500);
        if(!response.ok) throw new Error(`Weather request failed: ${response.status}`);
        const payload=await response.json() as { current?: { temperature_2m?:number; weather_code?:number; is_day?:number } };
        const temperature=typeof payload.current?.temperature_2m==='number'?payload.current.temperature_2m:null;
        if(temperature===null) throw new Error('Weather response did not include temperature.');
        const code=typeof payload.current?.weather_code==='number'?payload.current.weather_code:null;
        const isDay=payload.current?.is_day===0?0:1;
        const meta=weatherLabel(code,isDay);
        const next:WeatherState={status:'ready',temperature,code,isDay,place:location.place,source:location.source,label:meta.label,emoji:meta.emoji,updatedAt:Date.now()};
        if(!alive)return;
        setState(next);
        try{localStorage.setItem(WEATHER_STORAGE_KEY,JSON.stringify(next));}catch{}
      }catch(error){
        console.warn('Weather could not be refreshed:', error);
        if(!alive)return;
        try{
          const raw=localStorage.getItem(WEATHER_STORAGE_KEY);
          const cached=raw?JSON.parse(raw) as WeatherState:null;
          if(cached && typeof cached.temperature==='number'){
            setState({...cached,status:'stale',source:'cached'});
            return;
          }
        }catch{}
        setState(current=>({...current,status:'unavailable',temperature:null,source:'none',place:timezonePlaceName(),label:'Weather unavailable'}));
      }
    };
    void load();
    const refresh=window.setInterval(()=>void load(),30*60*1000);
    return()=>{alive=false;window.clearInterval(refresh);};
  },[attempt]);

  if(state.temperature===null){
    return <button type="button" className="weather-pill weather-pill-loading" onClick={()=>setAttempt(value=>value+1)} aria-label="Retry weather">
      <span aria-hidden="true">{state.status==='loading'?'🌤️':'↻'}</span>
      <div><strong>{state.status==='loading'?'Updating weather':'Weather unavailable'}</strong><small>{state.status==='loading'?'Finding your area':`${state.place} · Tap to retry`}</small></div>
    </button>;
  }

  const placeLabel=state.place || timezonePlaceName();
  const sourceLabel=state.source==='approximate'?'Approx. ':'';
  const statusLabel=state.status==='stale'?'Last known':'Current';
  return <div className="weather-pill" title={state.status==='stale'?'Showing the last successful weather update.':''}>
    <span className="weather-pill-icon" aria-hidden="true">{state.emoji}</span>
    <div><strong>{Math.round(state.temperature)}°C</strong><small>{sourceLabel}{state.label} · {placeLabel} · {statusLabel}</small></div>
  </div>;
}

function Overview({data,score,today,topApps,streak,onStartFocus,onGo,currentRemaining,appName}:{data:TrackerData;score:number;today:{tracked:number;productive:number;distracting:number;focus:number};topApps:{name:string;exe:string;category:Category;secs:number}[];streak:number;onStartFocus:()=>void;onGo:(view:View)=>void;currentRemaining:number|null;appName:string}){
  const progress=Math.min(100,(today.focus/Math.max(1,data.settings.dailyFocusTargetMinutes))*100);
  const [clock,setClock]=useState(()=>new Date());
  useEffect(()=>{const id=window.setInterval(()=>setClock(new Date()),30000);return()=>window.clearInterval(id)},[]);
  const hour=clock.getHours();
  const greeting=hour<5||hour>=18?'Good evening':hour<12?'Good morning':'Good afternoon';
  const greetingEmoji=hour<5||hour>=18?'🌙':hour<12?'👋':'🌤️';
  const todayKey=clock.toDateString();
  const focusSessionsToday=data.focus_sessions.filter(item=>new Date(item.completed_at).toDateString()===todayKey).length;
  const dailyTargetMinutes=Math.max(1,data.settings.dailyFocusTargetMinutes);
  const focusTargetLabel=dailyTargetMinutes<60?`${dailyTargetMinutes}m`:`${Math.floor(dailyTargetMinutes/60)}h ${dailyTargetMinutes%60?`${dailyTargetMinutes%60}m`:''}`.trim();

  const dayLabels=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const weekBars=dayLabels.map((label,index)=>{
    const day=new Date(clock);
    const dayOfWeek=day.getDay()===0?7:day.getDay();
    const delta=dayOfWeek-(index+1);
    day.setDate(day.getDate()-delta);
    day.setHours(0,0,0,0);
    const next=new Date(day); next.setDate(day.getDate()+1);
    let secs=data.sessions
      .filter(session=>{const end=new Date(session.ended_at);return end>=day&&end<next;})
      .reduce((sum,session)=>sum+session.duration_secs,0);
    if(index===dayLabels.length-1 && new Date().toDateString()===day.toDateString()) secs=Math.max(secs,today.tracked);
    return {label,secs};
  });
  const maxWeek=Math.max(1,...weekBars.map(item=>item.secs));

  const toolItems:[View,string,string][]=[
    ['Wellbeing','activity','Wellbeing'],
    ['Journal','spark','Journal'],
    ['Challenges','trophy','Challenges'],
    ['Rewards','shop','Vault'],
  ];

  return <div className="content-grid home-v2">
    <section className="home-greeting" aria-label="Dashboard greeting">
      <div className="home-greeting-copy">
        <h2>{greeting}, {data.settings.displayName||'there'} <span className="home-greeting-mark" aria-hidden="true">{greetingEmoji}</span></h2>
        <p>Take control. Live more intentionally.</p><div className="home-glow-bars" aria-hidden="true" data-active="true"><i/><i/><i/><i/><i/><i/><i/></div>
      </div>
      <div className="home-greeting-actions">
        <div className="home-date-chip"><span aria-hidden="true">▣</span><strong>{clock.toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'})}</strong></div>
        <WeatherPill/>
      </div>
      <div className="home-visual-accent" aria-hidden="true"><span/><span/><span/><span className="active"/><span/><span/><span/></div>
    </section>

    <section className="home-stats-row" aria-label="Today at a glance">
      <article className="stat-card home-stat-card">
        <div className="home-stat-head"><span className="home-stat-icon home-stat-icon-theme"><Icon name="activity" size={20}/></span><span>Screen Time Today</span></div>
        <strong>{time(today.tracked)}</strong>
        <small>{minutes(today.productive)}m productive · {minutes(today.distracting)}m distracting</small>
        <div className="home-stat-sparkline" aria-hidden="true"><span/><span/><span/><span/><span/></div>
      </article>
      <article className="stat-card home-stat-card">
        <div className="home-stat-head"><span className="home-stat-icon home-stat-icon-theme"><Icon name="focus" size={20}/></span><span>Focus Sessions</span></div>
        <strong>{focusSessionsToday}</strong>
        <small>{time(today.focus*60)} focused today · {Math.round(progress)}% of target</small>
        <div className="home-stat-progress"><span style={{width:`${progress}%`}}/></div>
      </article>
      <article className="stat-card home-stat-card">
        <div className="home-stat-head"><span className="home-stat-icon home-stat-icon-theme"><Icon name="trophy" size={20}/></span><span>Current Streak</span></div>
        <strong>{streak} day{streak===1?'':'s'}</strong>
        <small>{streak>0?'Keep it going.':'Complete a Focus session today.'}</small>
        <div className="home-streak-bars" aria-hidden="true"><i/><i/><i/><i/><i/></div>
      </article>
    </section>

    <section className="hero-card hero-main home-primary-focus">
      <div className="home-primary-copy">
        <span className="section-label">FOCUS MODE</span>
        <h2>Ready to focus?</h2>
        <p>Block distractions and get things done with a focused session built around your day.</p>
        <div className="hero-actions"><button className="primary-btn" onClick={onStartFocus}>▶&nbsp; Start Focus</button></div>
      </div>
      <div className="home-primary-score">
        <div className="score-ring" style={{'--score':`${Math.max(0,Math.min(100,score))}%`} as CSSProperties} aria-label={`Balance score ${score} out of 100`}>
          <span>{focusTargetLabel}</span><small>Focus Time</small>
        </div>
      </div>
      <div className="home-primary-accent" aria-hidden="true"><span/><span/><span/></div>
    </section>

    <section className="home-support-grid">
      <article className="panel home-support-card home-insights-card">
        <div className="home-support-head"><div><span className="section-label">YOUR INSIGHTS</span><h3>Today at a glance</h3></div><button className="text-btn" onClick={()=>onGo('Insights')}>View details →</button></div>
        <div className="home-week-chart">
          <div className="home-week-bars">
            {weekBars.map((item,index)=><div className="home-week-bar" key={item.label}><div className="home-week-bar-track"><i style={{height:`${Math.max(12,(item.secs/maxWeek)*100)}%`}} className={index===new Date().getDay()-1?'active':''}/></div><span>{item.label}</span></div>)}
          </div>
          <div className="home-insight-tip"><div className="home-tip-icon">⌁</div><div><strong>{today.focus>0?`${Math.max(0,dailyTargetMinutes-today.focus)} min left today`:'Start with one focused block'}</strong><small>{appName!=='No foreground app'?`Currently using ${appName}.`:'Your real usage history updates as you use the computer.'}</small></div></div>
        </div>
      </article>

      <article className="panel home-support-card home-tools-card">
        <div className="home-support-head"><div><span className="section-label">WELLBEING</span><h3>Quick actions</h3></div><button className="text-btn" onClick={()=>onGo('Wellbeing')}>Open wellbeing →</button></div>
        <div className="home-tool-grid">
          {toolItems.map(([view,icon,label])=><button className="home-tool" key={view} onClick={()=>onGo(view)}><span className="home-tool-icon"><Icon name={icon} size={20}/></span><strong>{label}</strong></button>)}
        </div>
      </article>
    </section>
  </div>;
}

function FocusPage({
  data,
  minutes: focusMinutes,
  remaining,
  running,
  completed,
  focusApps,
  setFocusApps,
  knownApps,
  runningAppsLoading,
  runningAppsError,
  onRefreshApps,
  onDuration,
  onChangeMode,
  onStart,
  onPause,
  onReset,
  onToggleFullscreen,
  fullscreen
}: {
  data: TrackerData;
  minutes: number;
  remaining: number;
  running: boolean;
  completed: boolean;
  focusApps: string[];
  setFocusApps: (v: string[]) => void;
  knownApps: { name: string; exe: string }[];
  runningAppsLoading: boolean;
  runningAppsError: string;
  onRefreshApps: () => Promise<void>;
  onDuration: (v: number) => void;
  onChangeMode: (mode: AppMode) => Promise<void> | void;
  onStart: () => void;
  onPause: () => void;
  onReset: () => void;
  onToggleFullscreen: () => void;
  fullscreen: boolean;
}) {
  const [appSearch, setAppSearch] = useState('');
  const [customDuration, setCustomDuration] = useState(String(focusMinutes));
  useEffect(() => setCustomDuration(String(focusMinutes)), [focusMinutes]);
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0');
  const ss = String(remaining % 60).padStart(2, '0');
  const totalSeconds = Math.max(1, focusMinutes * 60);
  const pct = Math.min(100, Math.max(0, 100 - (remaining / totalSeconds) * 100));
  const phase = pct < 18 ? 'dawn' : pct < 40 ? 'flow' : pct < 65 ? 'deep' : pct < 88 ? 'late' : 'finish';
  const mode = data.settings.mode;
  const modeMeta = MODE_META[mode];
  const paused = !running && !completed && remaining > 0 && remaining < focusMinutes * 60;
  const phaseText = running ? modeMeta.phases[phase] : completed ? 'SESSION COMPLETE' : paused ? 'SESSION PAUSED' : modeMeta.idlePhase;
  const effect = (data.settings.equippedEffect || 'effect:clean').replace('effect:', '');
  const modeCards: { id: AppMode; title: string; description: string; detail: string; glyph: string }[] = [
    { id: 'Casual', title: 'Gentle guard', description: 'A little nudge, not a hard stop.', detail: 'Warn only', glyph: '○' },
    { id: 'Smart', title: 'Active guard', description: 'Selected apps close when they distract you.', detail: 'Close protected apps', glyph: '◈' },
    { id: 'Deep Focus', title: 'Strongest guard', description: 'Block selected apps while you work.', detail: 'Block protected apps', glyph: '◆' }
  ];
  const visibleApps = knownApps.filter(app => {
    const query = appSearch.trim().toLowerCase();
    return !query || friendlyAppName(app.name, app.exe).toLowerCase().includes(query) || app.exe.toLowerCase().includes(query);
  });

  const updateDuration = (value: number) => {
    if (!Number.isFinite(value)) return;
    const next = Math.min(480, Math.max(5, Math.floor(value)));
    setCustomDuration(String(next));
    onDuration(next);
  };

  const commitCustomDuration = () => {
    const value = Number(customDuration);
    if (!customDuration.trim() || !Number.isFinite(value)) {
      setCustomDuration(String(focusMinutes));
      return;
    }
    updateDuration(value);
  };

  return (
    <div
      className={'focus-session-page focus-clean-page focus-cockpit-page mode-' + (mode === 'Deep Focus' ? 'deep' : mode.toLowerCase()) + (running ? ' is-running' : '') + ' effect-' + effect}
      data-phase={phase}
      data-focus-mode={mode}
    >
      <div className="focus-ambient" aria-hidden="true">
        <span className="ambient-orb orb-a" />
        <span className="ambient-orb orb-b" />
        <span className="ambient-orb orb-c" />
        <span className="ambient-orb orb-d" />
        <span className="ambient-vignette" />
      </div>

      <div className="focus-cockpit">
        <header className="focus-cockpit-header">
          <div className="focus-cockpit-heading">
            <div className="focus-cockpit-eyebrow">
              <span className="section-label">LIBA BILANCIA · FOCUS</span>
              <span className={'focus-cockpit-live ' + (running ? 'active' : completed ? 'complete' : '')}>
                <i />{running ? 'IN SESSION' : completed ? 'COMPLETED' : paused ? 'PAUSED' : 'YOUR FOCUS SPACE'}
              </span>
            </div>
            <h2>{running ? 'Stay in your zone.' : completed ? 'That’s a wrap.' : 'Make room for your best work.'}</h2>
            <p>{running ? 'Your focus session is underway. Let Liba handle the distractions.' : completed ? 'You showed up for your focus time. Take a moment to enjoy that.' : 'Choose how much support you want, set your time, and get into it.'}</p>
          </div>
          <div className="focus-cockpit-header-actions">
            <div className="focus-protected-total"><span className="focus-shield-glyph">✦</span><strong>{focusApps.length}</strong><small>protected apps</small></div>
            <button type="button" className="ghost-btn small" onClick={onToggleFullscreen}>{fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</button>
          </div>
        </header>

        <section className="focus-mode-deck" data-onboarding-target="focus-modes" aria-label="Choose your Focus mode">
          <div className="focus-mode-deck-heading">
            <div><span className="section-label">PICK YOUR GUARDRAILS</span><h3>How much backup do you want?</h3></div>
            <span className="focus-mode-order">GENTLE <i>→</i> STRONG</span>
          </div>
          <div className="focus-mode-card-grid">
            {modeCards.map((card, index) => (
              <button
                key={card.id}
                type="button"
                className={'focus-mode-card focus-mode-card-' + index + (mode === card.id ? ' selected' : '')}
                aria-pressed={mode === card.id}
                disabled={running}
                onClick={() => void onChangeMode(card.id)}
              >
                <span className="focus-mode-card-top"><span className="focus-mode-symbol">{card.glyph}</span><span className="focus-mode-selected">{mode === card.id ? 'SELECTED' : 'CHOOSE'}</span></span>
                <strong>{card.id}</strong>
                <span className="focus-mode-card-title">{card.title}</span>
                <p>{card.description}</p>
                <span className="focus-mode-card-rule"><i />{card.detail}</span>
              </button>
            ))}
          </div>
        </section>

        <section className={'focus-session-hub ' + (running ? 'is-running' : '')}>
          <div className="focus-session-visual">
            <div className="focus-session-visual-top"><span className="section-label">{running ? 'YOU’RE IN THE ZONE' : completed ? 'SESSION FINISHED' : 'YOUR FOCUS TIMER'}</span><span className="focus-phase-chip">{phaseText}</span></div>
            <div className="focus-cockpit-orbit orbit-one" />
            <div className="focus-cockpit-orbit orbit-two" />
            <div className="focus-cockpit-ring" style={{ '--progress': pct + '%' } as CSSProperties}>
              <div className="focus-cockpit-ring-inner">
                <span className="focus-timer-caption">{running ? 'TIME LEFT' : completed ? 'WELL DONE' : paused ? 'PAUSED AT' : 'READY WHEN YOU ARE'}</span>
                <strong>{mm}:{ss}</strong>
                <small>{running ? 'KEEP YOUR MOMENTUM' : completed ? 'YOU DID IT' : focusMinutes + ' MIN SESSION'}</small>
              </div>
            </div>
            <div className="focus-session-progress-copy"><span>{running ? 'Session progress' : 'A little focused time adds up'}</span><strong>{Math.round(pct)}%</strong></div>
            <div className="focus-session-progress-track"><i style={{ width: pct + '%' }} /></div>
          </div>

          <div className="focus-session-setup">
            <div className="focus-session-setup-heading">
              <span className="section-label">{running ? 'KEEP YOUR MOMENTUM' : completed ? 'READY FOR ANOTHER?' : 'SET YOUR SESSION'}</span>
              <h3>{running ? 'One thing at a time.' : completed ? 'Take the win.' : 'How long do you want to focus?'}</h3>
              <p>{running ? 'You can pause whenever you need to. Your remaining time will be saved.' : 'Choose a quick sprint or make a little more room for deep work.'}</p>
            </div>

            <div className="focus-duration-picker">
              <div className="focus-duration-label"><span>DURATION</span><strong>{focusMinutes}<small> min</small></strong></div>
              <div className="focus-duration-presets">
                {[15, 25, 50, 90, 120].map(value => (
                  <button type="button" key={value} disabled={running} className={focusMinutes === value ? 'selected' : ''} onClick={() => updateDuration(value)}>{value}<small>m</small></button>
                ))}
              </div>
              <label className="focus-duration-custom"><span>Custom session</span><div><input id="focus-custom-minutes" type="number" min="5" max="480" step="1" value={customDuration} disabled={running} onChange={event => setCustomDuration(event.target.value)} onBlur={commitCustomDuration} onKeyDown={event => { if (event.key === 'Enter') commitCustomDuration(); }} /><small>minutes · 5–480</small></div></label>
            </div>

            <div className="focus-session-action-row">
              <button type="button" className="primary-btn focus-session-primary" onClick={running ? onPause : onStart}>
                <span>{running ? 'Ⅱ' : paused ? '▶' : completed ? '↻' : '✦'}</span>{running ? 'Pause session' : paused ? 'Resume focus' : completed ? 'Start another' : modeMeta.action}
              </button>
              <button type="button" className="ghost-btn focus-session-reset" onClick={onReset}>Reset</button>
            </div>
            <div className="focus-session-footnote"><span><i />{running ? 'Protection is active' : paused ? 'Your session is safely paused' : 'Your settings are ready'}</span><span>{mode} · {focusMinutes} min</span></div>
          </div>
        </section>

        {completed && <div className="focus-completion-celebration"><span>✦</span><div><strong>Focus session complete!</strong><small>Session secured. Your rewards have been delivered.</small></div></div>}

        {!running && <section className="focus-protection-hub panel">
          <div className="focus-protection-heading">
            <div><span className="section-label">DISTRACTION SHIELD</span><h3>Choose what stays out of your way.</h3><p>Pick the open apps you want Liba to watch during your Focus session.</p></div>
            <div className="focus-protection-heading-actions"><span className="focus-app-count"><strong>{focusApps.length}</strong> selected</span><button type="button" className="ghost-btn small" onClick={() => void onRefreshApps()} disabled={runningAppsLoading}>{runningAppsLoading ? 'Refreshing…' : '↻ Refresh apps'}</button></div>
          </div>
          <div className="focus-app-toolbar">
            <label className="focus-app-search"><span>⌕</span><input type="search" value={appSearch} onChange={event => setAppSearch(event.target.value)} placeholder="Find an open app…" aria-label="Search open apps" /><kbd>SEARCH</kbd></label>
            <span className="focus-app-available">{knownApps.length} open app{knownApps.length === 1 ? '' : 's'} detected</span>
          </div>
          {runningAppsError ? (
            <div className="empty focus-app-empty">Could not load running apps. {runningAppsError}</div>
          ) : visibleApps.length ? (
            <div className="focus-protected-app-grid">
              {visibleApps.map(app => {
                const selected = focusApps.includes(app.exe);
                return <button type="button" key={app.exe} title={app.exe} aria-pressed={selected} className={'focus-protected-app ' + (selected ? 'selected' : '')} onClick={() => setFocusApps(selected ? focusApps.filter(value => value !== app.exe) : [...focusApps, app.exe])}>
                  <AppIcon exe={app.exe} name={app.name} className="focus-protected-app-icon" />
                  <span className="focus-protected-app-name">{friendlyAppName(app.name, app.exe)}</span>
                  <span className="focus-protected-app-check">{selected ? '✓' : '+'}</span>
                </button>;
              })}
            </div>
          ) : (
            <div className="focus-app-empty">{appSearch.trim() ? 'No open apps match that search.' : 'No open apps found. Open the apps you want to protect, then refresh this list.'}</div>
          )}
          <div className="focus-protection-note"><span>✦</span><p><strong>{mode} mode:</strong> {mode === 'Casual' ? 'Liba will gently warn you when you open a protected app.' : mode === 'Smart' ? 'Liba will close the selected apps while your Focus session is active.' : 'Liba will block the selected apps while your Deep Focus session is active.'}</p></div>
        </section>}
      </div>
    </div>
  );
}

function Insights({data,weekly,topApps}:{data:TrackerData;weekly:{label:string;productive:number;distracting:number;total:number}[];topApps:{name:string;exe:string;category:Category;secs:number}[]}) {
  const max=Math.max(1,...weekly.map(x=>x.total));
  const consistency=Array.from({length:14},(_,index)=>{
    const date=new Date();
    date.setHours(12,0,0,0);
    date.setDate(date.getDate()-(13-index));
    const key=date.toDateString();
    const minutes=data.focus_sessions.filter(s=>new Date(s.completed_at).toDateString()===key).reduce((a,s)=>a+s.minutes,0);
    return {key,label:date.toLocaleDateString(undefined,{weekday:'short'}),day:date.getDate(),minutes};
  });
  const recentFocus=[...data.focus_sessions].sort((a,b)=>new Date(b.completed_at).getTime()-new Date(a.completed_at).getTime()).slice(0,8);
  const weekTotal=weekly.reduce((sum,day)=>sum+day.total,0);
  const activeDays=consistency.filter(day=>day.minutes>0).length;
  const focusCoins=data.focus_sessions.reduce((sum,session)=>sum+session.coins,0);
  return <div className="insights-studio" data-onboarding-target="insights">
    <section className="insights-hero">
      <div className="insights-hero-copy">
        <span className="section-label">YOUR PROGRESS, MADE CLEAR</span>
        <h2>Your week in focus <span aria-hidden="true">✦</span></h2>
        <p>A clearer look at your screen habits, focus sessions and the little wins adding up over time.</p>
      </div>
      <div className="insights-hero-stats">
        <div><span>Tracked this week</span><strong>{time(weekTotal*60)}</strong></div>
        <div><span>Focus sessions</span><strong>{data.focus_sessions.length}</strong></div>
        <div><span>Active days</span><strong>{activeDays}<small>/ 14</small></strong></div>
      </div>
      <div className="insights-hero-orbit" aria-hidden="true"><span>✦</span><i/><b/></div>
    </section>
    <div className="insights-grid">
    <section className="panel">
      <div className="panel-head">
        <div><span className="section-label">Last 7 Days</span><h3>Usage rhythm</h3></div>
        <span className="mini-pill">Live</span>
      </div>
      <div className="week-chart">
        {weekly.map(day=><div className="week-day" key={day.label}>
          <div className="stack">
            <i className="productive" style={{height:`${(day.productive/max)*190}px`}}/>
            <i className="distracting" style={{height:`${(day.distracting/max)*190}px`}}/>
          </div>
          <small>{day.label}</small>
        </div>)}
      </div>
      <div className="week-chart-legend">
        <span><i className="productive"/> Productive time</span>
        <span><i className="distracting"/> Distracting time</span>
      </div>
    </section>
    <section className="panel">
      <div className="panel-head">
        <div><span className="section-label">Your routine</span><h3>Session Patterns <span className="insights-heading-icon" aria-hidden="true">🎯</span></h3></div>
      </div>
      <div className="metric-list">
        <div><span>Longest session</span><strong>{time(Math.max(0,...data.sessions.map(s=>s.duration_secs)))}</strong></div>
        <div><span>Most-used app</span><strong>{topApps[0]?.name??'No data yet'}</strong></div>
        <div><span>Focus completions</span><strong>{data.focus_sessions.length}</strong></div>
        <div><span>Coins earned</span><strong>{data.focus_sessions.reduce((a,s)=>a+s.coins,0)}</strong></div>
      </div>
    </section>
    <section className="panel">
      <div className="panel-head">
        <div><span className="section-label">Focus Consistency</span><h3>Last 14 days</h3></div>
        <span className="mini-pill">{consistency.filter(d=>d.minutes>0).length} active days</span>
      </div>
      <div className="consistency-grid">
        {consistency.map(day=><div className={`consistency-day ${day.minutes>0?'active':''}`} key={day.key} title={`${day.label} ${day.day}: ${day.minutes} min`}>
          <span>{day.day}</span>
        </div>)}
      </div>
      <div className="consistency-legend">
        <span><i className="consistency-dot"/> Focus completed</span>
        <span>{consistency.reduce((a,d)=>a+d.minutes,0)} min total</span>
      </div>
    </section>
    <section className="panel">
      <div className="panel-head">
        <div><span className="section-label">Recent Focus</span><h3>Latest completed sessions</h3></div>
        <span className="mini-pill">{recentFocus.length} shown</span>
      </div>
      <div className="focus-history-list">
        {recentFocus.length?recentFocus.map((item,index)=><div className="focus-history-row" key={`${item.completed_at}-${index}`}>
          <div><strong>{item.minutes} min · {item.mode}</strong><small>{new Date(item.completed_at).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</small></div>
          <div><span>{item.coins} coins</span><b>{item.points} focus pts</b></div>
        </div>):<div className="empty">Complete a Focus session and your history will appear here.</div>}
      </div>
    </section>
    <section className="panel">
      <div className="panel-head"><div><span className="section-label">Top Apps</span><h3>Where your time goes</h3></div></div>
      <div className="rank-list">{topApps.slice(0,10).map((app,i)=><div key={app.exe}>
        <span className="rank-num">#{String(i+1).padStart(2,'0')}</span>
        <AppIcon exe={app.exe} name={app.name} className="rank-app-icon"/><div className="rank-app-copy"><strong>{friendlyAppName(app.name, app.exe)}</strong><small>{app.category}</small></div>
        <b>{time(app.secs)}</b>
      </div>)}</div>
    </section>
    </div>
  </div>;
}

function AppPicker({apps,value,onChange,onClose,onRefresh,loading,error}:{apps:{name:string;exe:string;category?:Category;secs?:number;running?:boolean;recent?:boolean;installed?:boolean}[];value:string;onChange:(exe:string)=>void;onClose:()=>void;onRefresh:()=>Promise<void>;loading:boolean;error:string}){
  const [query,setQuery]=useState('');
  const [tab,setTab]=useState<'all'|'installed'|'running'|'recent'>('all');
  const q=query.trim().toLowerCase();
  const filtered=apps.filter(app=>isProtectedCandidate(app.exe)).filter(app=>!q || friendlyAppName(app.name, app.exe).toLowerCase().includes(q) || app.exe.toLowerCase().includes(q)).filter(app=>{ if(tab==='installed') return app.installed; if(tab==='running') return app.running; if(tab==='recent') return Boolean(app.recent); return true; });
  const manualTarget = q.toLowerCase().endsWith('.exe') ? q : `${q}.exe`;
  const canUseManual = /^[a-z0-9][a-z0-9._-]{0,155}\.exe$/i.test(manualTarget) && isProtectedCandidate(manualTarget);
  const grouped=filtered.slice(0,60);
  return <div className="app-picker-backdrop" role="dialog" aria-modal="true" aria-labelledby="app-picker-title" onClick={onClose}>
    <div className="app-picker" onClick={e=>e.stopPropagation()}>
      <div className="app-picker-head"><div><span className="section-label">APP LIBRARY</span><h3 id="app-picker-title">Choose an app</h3><p>Search installed desktop apps, recent apps, or currently running apps.</p><small className="app-picker-count">{apps.length} available targets {loading ? '· refreshing…' : ''}</small></div><div className="app-picker-head-actions"><button className="ghost-btn small" onClick={()=>void onRefresh()} disabled={loading}>{loading?'Refreshing…':'Refresh library'}</button><button className="icon-close" onClick={onClose} aria-label="Close app picker">×</button></div></div>
      <div className="app-picker-search"><span>⌕</span><input autoFocus value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();onClose();}}} placeholder="Search apps…"/><kbd>ESC</kbd></div>
      <div className="app-picker-tabs">{([['all','All apps'],['installed','Installed'],['running','Running now'],['recent','Recently used']] as const).map(([id,label])=><button key={id} className={tab===id?'active':''} onClick={()=>setTab(id)}>{label}</button>)}</div>
      <div className="app-picker-grid">{grouped.map(app=><button key={app.exe} className={`app-picker-item ${value.toLowerCase()===app.exe.toLowerCase()?'selected':''}`} onClick={()=>{onChange(app.exe);onClose();}}><AppIcon exe={app.exe} name={app.name} className="app-picker-icon"/><span><strong>{friendlyAppName(app.name, app.exe)}</strong><small>{app.running?'Running now':app.installed?'Installed on this PC':app.recent?'Recently used':'Available target'}</small></span>{value.toLowerCase()===app.exe.toLowerCase()&&<b>✓</b>}</button>)}
      {!grouped.length&&<div className="app-picker-empty"><strong>{loading?'Loading app library…':'No matching app'}</strong><span>{error || 'Search by app name or executable. Installed apps can be selected even while closed.'}</span>{canUseManual&&<button className="ghost-btn small" onClick={()=>{onChange(manualTarget);onClose();}}>Use {manualTarget} as target</button>}</div>}</div>
    </div>
  </div>;
}

function ControlPage({data,topApps,runningApps,protectionApps,protectionAppsLoading,protectionAppsError,onRefreshProtectionApps,onSaveLimit,onRemoveLimit,focusApps,setFocusApps}:{data:TrackerData;topApps:{name:string;exe:string;category:Category;secs:number}[];runningApps:{name:string;exe:string}[];protectionApps:{name:string;exe:string;installed?:boolean}[];protectionAppsLoading:boolean;protectionAppsError:string;onRefreshProtectionApps:()=>Promise<void>;onSaveLimit:(exe:string,limit:AppLimit)=>Promise<void>;onRemoveLimit:(exe:string)=>Promise<void>;focusApps:string[];setFocusApps:(v:string[])=>void}){
  const [selected,setSelected]=useState(topApps[0]?.exe ?? COMMON_TARGETS[0].exe);
  const [pickerOpen,setPickerOpen]=useState(false);
  const [limit,setLimit]=useState(data.settings.appLimits[selected]?.dailyMinutes??30);
  const [action,setAction]=useState<LimitAction>(data.settings.appLimits[selected]?.action??'Block');
  const [scope,setScope]=useState<LimitScope>(data.settings.appLimits[selected]?.scope??'Daily');
  const [expiresAt,setExpiresAt]=useState(data.settings.appLimits[selected]?.expiresAt?.slice(0,16)??'');
  useEffect(()=>{const rule=selected?data.settings.appLimits[selected]:undefined;setLimit(rule?.dailyMinutes??30);setAction(rule?.action??'Block');setScope(rule?.scope??'Daily');setExpiresAt(rule?.expiresAt?.slice(0,16)??'');},[selected]);
  const configured=Object.entries(data.settings.appLimits);
  const appCatalog=useMemo(()=>{
    const map=new Map<string,{name:string;exe:string;category?:Category;secs?:number;running?:boolean;recent?:boolean;installed?:boolean}>();
    for(const app of COMMON_TARGETS) map.set(app.exe.toLowerCase(),{...app});
    for(const app of protectionApps) map.set(app.exe.toLowerCase(),{...app,installed:Boolean(app.installed)});
    for(const app of topApps) { const key=app.exe.toLowerCase(); map.set(key,{...map.get(key),...app,recent:true}); }
    for(const app of runningApps) { const key=app.exe.toLowerCase(); const installed=Boolean(map.get(key)?.installed); map.set(key,{...map.get(key),...app,installed,running:true}); }
    for(const session of data.sessions) if(isProtectedCandidate(session.exe) && !map.has(session.exe.toLowerCase())) map.set(session.exe.toLowerCase(),{name:friendlyAppName(session.exe,session.exe),exe:session.exe,recent:true});
    return [...map.values()].filter(app=>isProtectedCandidate(app.exe)).sort((a,b)=>a.name.localeCompare(b.name));
  },[data.sessions,topApps,runningApps,protectionApps]);
  const selectedName=friendlyAppName(selected,selected);
  const handleSave=()=>{if(!selected)return;if(scope==='UntilDate'&&!expiresAt)return;void onSaveLimit(selected,{dailyMinutes:Math.max(1,Math.floor(limit)),action,enabled:true,scope,startedAt:new Date().toISOString(),expiresAt:scope==='UntilDate'?new Date(expiresAt).toISOString():undefined});};
  return <div className="control-v2 control-studio">
    <section className="control-hero panel control-studio-hero"><div><span className="section-label">CONTROL CENTER</span><h2>Protect the apps that pull you away.</h2><p>Rules stay local to this device. Choose an app, set the limit, then decide exactly how Liba Bilancia responds.</p></div><div className="control-summary"><strong>{configured.length}</strong><span>active rules</span></div></section>
    <section className="control-builder panel control-studio-builder" data-onboarding-target="control-protection"><div className="builder-head"><div><span className="section-label">PROTECTION STUDIO</span><h3>Build an app rule</h3><p className="control-section-hint">Choose an app, set its allowance, and decide what happens when time runs out.</p></div><span className="mini-pill">APP TARGETS</span></div>
      <button className="app-picker-trigger" type="button" onClick={()=>setPickerOpen(true)} aria-haspopup="dialog" aria-expanded={pickerOpen}><AppIcon exe={selected} name={selectedName} className="app-picker-trigger-icon"/><span><strong>{selectedName}</strong><small>{selected}</small></span><span className="app-picker-trigger-arrow">⌄</span></button>
      <div className="control-fields"><label><span>{scope==='Daily'?'Minutes / day':'Total minutes'}</span><input type="number" min="1" step="1" value={limit} onChange={e=>setLimit(Number(e.target.value))}/></label><label><span>Scope</span><SmartSelect value={scope} onChange={v=>setScope(v as LimitScope)} options={[{value:'Daily',label:'Daily'},{value:'UntilDate',label:'Until date'}]}/></label><label><span>Action</span><SmartSelect value={action} onChange={v=>setAction(v as LimitAction)} options={[{value:'Warn',label:'Warn — 3 chances'},{value:'Close',label:'Close'},{value:'Block',label:'Block'}]}/></label>{scope==='UntilDate'&&<label><span>Deadline</span><input type="datetime-local" value={expiresAt} onChange={e=>setExpiresAt(e.target.value)}/></label>}</div>
      <div className="quick-times"><button onClick={()=>setLimit(15)}>15m</button><button onClick={()=>setLimit(30)}>30m</button><button onClick={()=>setLimit(60)}>1h</button><button onClick={()=>setLimit(120)}>2h</button></div><button className="primary-btn" disabled={!selected || (scope==='UntilDate'&&!expiresAt)} onClick={handleSave}>Save protection</button>
      <div className="control-note"><strong>Warn mode</strong><span>Opening the app triggers 1/3 → 2/3 → 3/3. The fourth opening is blocked.</span></div>
    </section>
    <section className="panel protection-rules control-active-rules"><div className="panel-head"><div><span className="section-label">YOUR GUARDRAILS</span><h3>Active app rules</h3><p className="control-section-hint">Everything Liba is currently watching on this device.</p></div><span className="mini-pill">{configured.length} rules</span></div>{configured.length?configured.map(([exe,rule])=><div className="protection-row" key={exe}><div className="protection-app"><AppIcon exe={exe} name={friendlyAppName(exe,exe)} className="protection-icon"/><div><strong>{friendlyAppName(exe,exe)}</strong><small>{rule.dailyMinutes.toLocaleString()} min · {rule.scope==='UntilDate'?'until '+new Date(rule.expiresAt??'').toLocaleString():'per day'}</small></div></div><div className="protection-status"><span className={`action-dot ${String(rule.action).toLowerCase()}`}/>{rule.action}<button className="text-btn danger-text" onClick={()=>void onRemoveLimit(exe)}>Remove</button></div></div>):<div className="empty">No protection rules yet. Liba Bilancia itself is never offered as a target.</div>}</section>
    <section className="panel focus-blocklist control-focus-shield"><div className="panel-head"><div><span className="section-label">FOCUS SHIELD</span><h3>Apps to protect during Focus</h3><p className="control-section-hint">These selections are separate from your everyday app limits.</p></div><span className="mini-pill">{focusApps.length} selected</span></div><p className="muted-copy">Choose which apps Focus should protect. The active Focus mode decides the enforcement: Casual warns, Smart closes, and Deep Focus blocks. These settings are separate from your normal Control rules.</p><div className="chip-grid">{appCatalog.slice(0,18).map(app=><button key={app.exe} className={`app-chip ${focusApps.includes(app.exe)?'selected':''}`} onClick={()=>setFocusApps(focusApps.includes(app.exe)?focusApps.filter(x=>x!==app.exe):[...focusApps,app.exe])}><AppIcon exe={app.exe} name={app.name} className="app-chip-icon"/>{friendlyAppName(app.name, app.exe)}</button>)}</div></section>
    {pickerOpen&&<AppPicker apps={appCatalog} value={selected} onChange={setSelected} onClose={()=>setPickerOpen(false)} onRefresh={onRefreshProtectionApps} loading={protectionAppsLoading} error={protectionAppsError}/>}
  </div>;
}

function WellbeingPage({records,todayRecords,todayPoints,session,onStart,onComplete,onCancel,onTogglePause}:{records:ActivityRecord[];todayRecords:ActivityRecord[];todayPoints:number;session:{id:string;startedAt:number;elapsed:number;step:number;paused:boolean}|null;onStart:(id:string)=>void;onComplete:()=>void;onCancel:()=>void;onTogglePause:()=>void}){
  if(session){
    const activity=activityDefinition(session.id);
    const total=activity.minutes*60;
    const progress=Math.min(100,(session.elapsed/Math.max(1,total))*100);
    const phase=activityPhaseAtElapsed(activity,session.elapsed);
    const phaseCountdown=Math.max(0,Math.ceil(phase.remaining));
    const remaining=Math.max(0,Math.ceil(total-session.elapsed));
    const finished=session.elapsed>=total && session.step>=3;
    const isBreathing=activity.id==='box-breathing';
    const stepProgress=isBreathing?Math.min(4,Math.max(1,Math.floor(((phase.cycle??1)-1)/4)+1)):Math.min(activity.steps.length,phase.index+1);
    const minutesLeft=String(Math.floor(remaining/60)).padStart(2,'0');
    const secondsLeft=String(remaining%60).padStart(2,'0');
    return <div className={'wellbeing-page wellbeing-session-page ' + (session.paused?'session-paused':'')}>
      <section className="wellbeing-session-intro">
        <div><span className="wellbeing-eyebrow">YOUR RESET SPACE</span><h2>Take this moment at your own pace.</h2><p>This is your time. Follow the guidance, pause whenever you need, and keep it comfortable.</p></div>
        <div className="wellbeing-session-controls"><button className="ghost-btn small" onClick={onTogglePause}>{session.paused?'Resume activity':'Pause activity'}</button><button className="ghost-btn small" onClick={onCancel}>Exit activity</button></div>
      </section>
      <section className={'wellbeing-session-card wellbeing-category-' + activity.category.toLowerCase()}>
        <div className="wellbeing-session-top">
          <div className="wellbeing-session-heading">
            <div className={'wellbeing-session-kicker wellbeing-category-' + activity.category.toLowerCase()}><span>{activityMeta(activity.category).emoji}</span>{activityMeta(activity.category).label}</div>
            <h2>{activity.title}</h2><p>{activity.purpose}</p>
          </div>
          <div className="wellbeing-total-clock" aria-label={minutesLeft + ' minutes ' + secondsLeft + ' seconds remaining'}><span>TIME LEFT</span><strong>{minutesLeft}:{secondsLeft}</strong><small>{activity.minutes} minute session</small></div>
        </div>
        <div className="wellbeing-session-progress-head"><span>Session progress</span><strong>{Math.round(progress)}%</strong></div>
        <div className="wellbeing-progress wellbeing-progress-soft"><span style={{width:progress + '%'}}/></div>
        <div className={'wellbeing-guided-stage wellbeing-category-' + activity.category.toLowerCase()}>
          <WellbeingVisualErrorBoundary key={activity.id} activityId={activity.id}><WellbeingVisual activityId={activity.id} phase={phase} paused={session.paused}/></WellbeingVisualErrorBoundary>
          <div className="wellbeing-stage-copy">
            <span className="guided-overline">{isBreathing ? (phase.kind==='inhale'?'BREATHING · INHALE':phase.kind==='exhale'?'BREATHING · EXHALE':phase.title==='Finish'?'BREATHING · REST':'BREATHING · SETTLE') : 'STEP ' + stepProgress + ' OF ' + activity.steps.length}</span>
            <h3>{phase.title}</h3><p>{phase.detail}</p>
            <small>{session.paused?'Paused · resume whenever you are ready.':phase.cue ?? 'Move gently and stay within a comfortable range. There is no need to rush.'}</small>
            {isBreathing&&phase.cycle&&<span className="wellbeing-cycle-note">Cycle {phase.cycle} of 15 · keep the rhythm comfortable</span>}
          </div>
          <div className="wellbeing-phase-clock"><span>THIS STEP</span><strong>{String(phaseCountdown).padStart(2,'0')}</strong><small>SECONDS</small></div>
        </div>
        <div className="wellbeing-step-heading"><span>YOUR ACTIVITY PATH</span><small>{isBreathing?'Breathing cycles':'Move through each step'}</small></div>
        {isBreathing
          ? <div className="breathing-cycle-strip wellbeing-cycle-strip" aria-label={'Breathing cycle ' + (phase.cycle??1) + ' of 15'}>{Array.from({length:15},(_,index)=><span key={index} className={(index < (phase.cycle??1)-1?'done ':'') + (index === (phase.cycle??1)-1?'current':'')}/>)}</div>
          : <div className="activity-step-list activity-step-list-soft">{activity.steps.map((step,i)=><div key={step.title} className={'activity-step-dot ' + (i<stepProgress-1?'done ':'') + (i===stepProgress-1?'current':'')}><span>{i<stepProgress-1?'✓':String(i+1)}</span><strong>{step.title}</strong></div>)}</div>}
        <div className="wellbeing-session-footer"><div><strong>{session.paused?'Your activity is paused':finished?'You made it through the full reset':'One step at a time.'}</strong><small>{finished?'Complete your activity to save this session and collect any available reward.':'The timer and step guidance stay in sync while your activity is running.'}</small></div><button className="primary-btn" disabled={!finished||session.paused} onClick={onComplete}>{finished?'Complete activity':'Keep going'}</button></div>
      </section>
    </div>;
  }

  const groups=(['BREATHE','FLOW','ENERGISE','UNPLUG','RESET'] as const).map(category=>({category,items:ACTIVITY_LIBRARY.filter(activity=>activity.category===category)}));
  const recentRecords=[...records].sort((a,b)=>new Date(b.completedAt).getTime()-new Date(a.completedAt).getTime()).slice(0,3);
  const dailyProgress=Math.min(100,(todayRecords.length/3)*100);
  return <div className="wellbeing-page wellbeing-library">
    <section className="wellbeing-hero-v3">
      <div className="wellbeing-hero-v3-copy"><span className="wellbeing-eyebrow">A MOMENT FOR YOU</span><h2>Make a little room to feel good.</h2><p>Step away from the screen, reset your attention, and come back feeling a little more refreshed. Pick the kind of break you need right now.</p><div className="wellbeing-hero-tags"><span>🌿 Small, guided breaks</span><span>✦ At your own pace</span></div></div>
      <div className="wellbeing-hero-art" aria-hidden="true"><span className="wellbeing-hero-sun"/><span className="wellbeing-hero-leaf leaf-one">✦</span><span className="wellbeing-hero-leaf leaf-two">✧</span><div className="wellbeing-hero-botanical"><span className="botanical-stem botanical-stem-main"/><span className="botanical-stem botanical-stem-side"/><span className="botanical-leaf botanical-leaf-a"/><span className="botanical-leaf botanical-leaf-b"/><span className="botanical-leaf botanical-leaf-c"/><span className="botanical-leaf botanical-leaf-d"/><span className="botanical-leaf botanical-leaf-e"/><span className="botanical-bloom"><i/><i/><i/><i/><i/><b/></span><span className="botanical-ground"/></div><span className="wellbeing-hero-art-label">PAUSE. RESET. RETURN.</span></div>
    </section>
    <section className="wellbeing-overview-row">
      <article className="wellbeing-today-card">
        <div className="wellbeing-today-top"><div><span className="wellbeing-eyebrow">YOUR DAY, SO FAR</span><h3>A healthier little rhythm</h3></div><span className="wellbeing-today-mark">✦</span></div>
        <div className="wellbeing-today-stats"><div><strong>{todayRecords.length}<small>/3</small></strong><span>sessions today</span></div><div><strong>{todayPoints}</strong><span>Balance Coins</span></div><div><strong>{records.length}</strong><span>all-time resets</span></div></div>
        <div className="wellbeing-daily-track"><span style={{width:dailyProgress + '%'}}/></div><small className="wellbeing-daily-caption">{todayRecords.length>=3?'Today’s rewarded activity limit reached. Take a break just for you.':(3-todayRecords.length) + ' rewarded session' + (3-todayRecords.length===1?'':'s') + ' available today'}</small>
      </article>
      {recentRecords.length>0&&<article className="wellbeing-recent-card"><div className="wellbeing-recent-head"><div><span className="wellbeing-eyebrow">RECENTLY COMPLETED</span><h3>Your recent resets</h3></div><span className="wellbeing-recent-mark">↗</span></div><div className="wellbeing-recent-list">{recentRecords.map(record=><div className="wellbeing-recent-item" key={record.id + '-' + record.completedAt}><span className={'wellbeing-recent-icon wellbeing-category-' + activityDefinition(record.id).category.toLowerCase()}>{activityMeta(activityDefinition(record.id).category).emoji}</span><div><strong>{activityDefinition(record.id).title}</strong><small>{new Date(record.completedAt).toLocaleDateString(undefined,{month:'short',day:'numeric'})}</small></div><b>+{record.coins}</b></div>)}</div></article>}
    </section>
    <section className="wellbeing-library-heading"><div><span className="wellbeing-eyebrow">FIND YOUR RESET</span><h3>What would feel good right now?</h3><p>Choose a category and find a short guided activity that fits the moment.</p></div><span className="wellbeing-library-count">{ACTIVITY_LIBRARY.length} guided activities</span></section>
    {groups.map(group=><section className={'wellbeing-category-section wellbeing-category-' + group.category.toLowerCase()} key={group.category}>
      <div className="wellbeing-category-heading"><div className="wellbeing-category-symbol">{activityMeta(group.category).emoji}</div><div><span className="wellbeing-eyebrow">{activityMeta(group.category).label.toUpperCase()}</span><h3>{activityMeta(group.category).description}</h3></div><span className="wellbeing-category-count">{group.items.length}</span></div>
      <div className="wellbeing-activity-grid">{group.items.map(activity=><article className={'wellbeing-activity-card wellbeing-category-' + activity.category.toLowerCase()} key={activity.id}>
        <div className="wellbeing-activity-card-top"><span className="wellbeing-activity-icon">{activityMeta(activity.category).emoji}</span><span className="wellbeing-activity-duration">{activity.minutes} min</span></div>
        <h4>{activity.title}</h4><p>{activity.summary}</p>
        <div className="wellbeing-activity-purpose"><span>GOOD FOR</span><strong>{activity.purpose}</strong></div>
        <div className="wellbeing-activity-card-bottom"><span>{activity.minutes<=4?'QUICK RESET':activity.minutes<=6?'SHORT BREAK':'TAKE YOUR TIME'}</span><button type="button" onClick={()=>onStart(activity.id)}>Start activity <span aria-hidden="true">↗</span></button></div>
      </article>)}</div>
    </section>)}
  </div>;
}



class WellbeingVisualErrorBoundary extends Component<{activityId:string;children:ReactNode},{hasError:boolean}> {
  state={hasError:false};
  static getDerivedStateFromError() { return {hasError:true}; }
  componentDidCatch(error:unknown, info:ErrorInfo) {
    void reportDiagnostic('wellbeing.visual', error, {
      activityId:this.props.activityId,
      componentStack:info.componentStack || undefined,
    });
  }
  render() {
    if (!this.state.hasError) return this.props.children;
    return <div className="wellbeing-activity-visual wellbeing-visual-fallback" role="status">
      <span aria-hidden="true">🌿</span>
      <strong>Visual paused</strong>
      <small>YOUR ACTIVITY GUIDANCE IS STILL RUNNING</small>
    </div>;
  }
}

function RewardsPage({
  onExchange,data,rewards:catalog,filter,setFilter,search,setSearch,preview,onPreview,onBuy,onEquip,onApplyTheme,onResetPreview,focusAlarms,equippedFocusAlarmId,onPreviewFocusAlarm,onBuyFocusAlarm,onEquipFocusAlarm}:{data:TrackerData;rewards:Reward[];filter:'theme'|'frame'|'effect'|'alarm';setFilter:(v:'theme'|'frame'|'effect'|'alarm')=>void;search:string;setSearch:(v:string)=>void;preview:string|null;onPreview:(id:string)=>void;onBuy:(r:Reward)=>Promise<void>;onEquip:(r:Reward)=>Promise<void>;onApplyTheme:(id:string)=>Promise<void>;onResetPreview:()=>void;onExchange:(coins:number)=>Promise<void>;focusAlarms:FocusAlarmDefinition[];equippedFocusAlarmId:string;onPreviewFocusAlarm:(alarm:FocusAlarmDefinition)=>void;onBuyFocusAlarm:(alarm:FocusAlarmDefinition)=>Promise<void>;onEquipFocusAlarm:(id:string)=>void}) {
  const [exchangePoints,setExchangePoints]=useState(10);
  const [inventoryView,setInventoryView]=useState<'all'|'owned'|'available'>('all');
  const [sortMode,setSortMode]=useState<'featured'|'price-low'|'price-high'|'rarity'>('featured');
  const [exchangeBusy,setExchangeBusy]=useState(false);
  const exchangeCoinsNeeded=Math.max(0,Math.min(3000,Math.floor(Number(exchangePoints)||0)*10));
  const exchangeValidation=exchangePoints<1?'Enter at least 1 leaderboard point.':exchangePoints>300?'The daily exchange limit is 300 leaderboard points.':exchangeCoinsNeeded>data.settings.coins?`Insufficient Balance Coins - you have ${formatPoints(data.settings.coins)}, but need ${formatPoints(exchangeCoinsNeeded)}.`:'';
  const exchangeCanSubmit=!exchangeBusy&&!exchangeValidation&&exchangeCoinsNeeded>=10&&exchangeCoinsNeeded<=data.settings.coins;
  const owned=new Set(data.settings.ownedRewards);
  const collectionRef=useRef<HTMLElement|null>(null);
  const searchRef=useRef<HTMLInputElement|null>(null);
  const browseThemes=()=>{
    setFilter('theme');
    requestAnimationFrame(()=>{
      collectionRef.current?.scrollIntoView({behavior:'smooth',block:'start'});
      window.setTimeout(()=>searchRef.current?.focus(),240);
    });
  };
  const clearSearch=()=>{
    setSearch('');
    requestAnimationFrame(()=>{
      collectionRef.current?.scrollIntoView({behavior:'smooth',block:'start'});
      window.setTimeout(()=>searchRef.current?.focus(),160);
    });
  }; const filteredBase=filter==='alarm'?[]:catalog.filter(r=>r.kind===filter && (!search.trim()||r.name.toLowerCase().includes(search.toLowerCase()))); const filtered=filteredBase.filter(r=>inventoryView==='all'||(inventoryView==='owned'?(owned.has(r.id)||r.price===0):(!owned.has(r.id)&&r.price>0))).sort((a,b)=>sortMode==='price-low'?a.price-b.price:sortMode==='price-high'?b.price-a.price:sortMode==='rarity'?b.price-a.price:0); const tabs=[['theme','Themes'],['frame','Profile frames'],['effect','Focus effects'],['alarm','Alarms']] as const;
  const featured=filtered.find(r=>r.price>0&&!owned.has(r.id)) ?? filtered[0];
  const previewInfo=(()=>{try{const raw=localStorage.getItem('liba-bilancia-theme-previews');const parsed=raw?JSON.parse(raw) as {week?:string;dates?:string[]}:{};const day=new Date();const weekday=day.getDay();const mondayOffset=weekday===0?-6:1-weekday;day.setDate(day.getDate()+mondayOffset);const week=day.toISOString().slice(0,10);const dates=parsed.week===week?(parsed.dates??[]):[];return {used:dates.length,today:dates.includes(new Date().toDateString())};}catch{return {used:0,today:false};}})();
  return <div className="rewards-page rewards-v2">
    <section className="reward-hero panel vault-hero" data-onboarding-target="rewards"><div><span className="section-label">THE VAULT · YOUR COSMETIC COLLECTION</span><h2>Make your Liba experience unmistakably yours.</h2><p>Discover expressive themes, profile frames, Focus effects and completion alarms. Earn Balance Coins through your progress, then unlock pieces that make every session feel a little more personal.</p><div className="reward-hero-actions"><button type="button" className="primary-btn" onClick={browseThemes}>Explore themes</button><button type="button" className="ghost-btn" onClick={clearSearch}>Reset search</button></div><div className="vault-category-pills"><span>🎨 100 themes</span><span>🏅 12 frames</span><span>✨ 11 Focus effects</span><span>🔔 21 alarms</span></div></div><div className="reward-wallet"><span>YOUR BALANCE</span><strong>{formatPoints(data.settings.coins)}</strong><small>{owned.size} cosmetics collected</small></div></section>
    <div className="coin-point-exchange">
  <section className="coin-exchange-panel-v3 panel">
  <div className="coin-exchange-v3-head">
    <div>
      <span className="section-label">LEADERBOARD EXCHANGE</span>
      <h3>Choose your leaderboard points</h3>
      <p>Exchange up to 300 leaderboard points per day. Every 1 point costs 10 Balance Coins.</p>
    </div>
    <div className="coin-exchange-v3-rate"><span>RATE</span><strong>10</strong><small>coins / point</small></div>
  </div>
  <div className="coin-exchange-v3-grid">
    <div className="coin-exchange-v3-input-card">
      <div className="coin-exchange-v3-label">LEADERBOARD POINTS</div>
      <div className="coin-exchange-v3-input-wrap">
        <span className="coin-exchange-v3-mark">✦</span>
        <input type="number" min="1" max="300" step="1" value={exchangePoints} onChange={e=>setExchangePoints(Math.max(0,Math.min(300,Math.floor(Number(e.target.value)||0))))} aria-label="Leaderboard points to exchange" />
        <span className="coin-exchange-v3-unit">PTS</span>
      </div>
      <div className="coin-exchange-v3-presets">
        {[10,25,50,100,300].map(value=><button type="button" key={value} className={exchangePoints===value?'selected':''} onClick={()=>setExchangePoints(value)}>{value}</button>)}
      </div>
      <small className="coin-exchange-v3-hint">Choose an amount within your 300-point daily allowance.</small>
    </div>
    <div className="coin-exchange-v3-summary">
      <div className="coin-exchange-v3-summary-row"><span>YOU RECEIVE</span><strong>+{formatPoints(exchangePoints)}<small> leaderboard pts</small></strong></div>
      <div className="coin-exchange-v3-divider"/>
      <div className="coin-exchange-v3-summary-row"><span>YOU SPEND</span><strong>{formatPoints(exchangeCoinsNeeded)}<small> Balance Coins</small></strong></div>
      <div className="coin-exchange-v3-balance">Your balance: {formatPoints(data.settings.coins)} coins</div>
      {exchangeValidation&&<div className="coin-exchange-v3-error">{exchangeValidation}</div>}
      <button type="button" className="primary-btn coin-exchange-v3-submit" disabled={!exchangeCanSubmit} onClick={async()=>{setExchangeBusy(true);try{await onExchange(exchangeCoinsNeeded);}finally{setExchangeBusy(false);}}}><span>{exchangeBusy?'Exchanging…':'Exchange'}</span><b>→</b></button>
    </div>
  </div>
</section>
</div>
    <section className="reward-collection panel" style={{marginTop:18, ...(filter==='alarm'?{}:{display:'none'})}}>
      <div className="reward-toolbar-v2 vault-toolbar">
        <div className="reward-tabs">{tabs.map(([id,label])=><button type="button" key={id} className={filter===id?'active':''} onClick={()=>{setFilter(id);setInventoryView('all');}}>{label}<small>{id==='alarm'?focusAlarms.length:catalog.filter(r=>r.kind===id).length}</small></button>)}</div>
        <div>
          <span className="section-label">SOUND LIBRARY · 21 SOUNDS</span>
          <h3 style={{margin:'4px 0 2px'}}>Choose your Focus finish</h3>
          <p style={{margin:0,maxWidth:760}}>Preview each sound before unlocking it. Your chosen alarm plays when a Focus session completes, including through the native Windows notification flow.</p>
        </div>
        <span className="mini-pill">{focusAlarmById(equippedFocusAlarmId).name} equipped</span>
      </div>
      <div className="reward-grid-v2">
        {focusAlarms.map(alarm=>{
          const isDefault = alarm.id === 'focus-alarm:default';
          const isOwned = isDefault || data.settings.ownedRewards.includes(alarm.id);
          const isEquipped = equippedFocusAlarmId === alarm.id;
          const insufficient = data.settings.coins < alarm.price;
          return <article key={alarm.id} className={`reward-card-v2 ${isEquipped?'equipped':''}`}>
            <div className="reward-card-art vault-alarm-art"><span aria-hidden="true">{alarm.glyph}</span><small>SOUND</small></div>
            <div className="reward-card-copy">
              <div className="reward-card-title"><strong>{alarm.name}</strong>{isEquipped&&<em>Equipped</em>}</div>
              <p>{alarm.description}</p>
              <div className="reward-card-bottom">
                <span>{alarm.price===0?'Free':`${alarm.price.toLocaleString()} coins`}</span>
                <div>
                  <button type="button" className="text-btn" onClick={()=>onPreviewFocusAlarm(alarm)}>Preview</button>
                  {isOwned ? <button type="button" className="primary-btn small" disabled={isEquipped} onClick={()=>onEquipFocusAlarm(alarm.id)}>{isEquipped?'Equipped':'Equip'}</button> : <button type="button" className="primary-btn small" disabled={insufficient} onClick={()=>void onBuyFocusAlarm(alarm)}>{insufficient?'Need '+(alarm.price-data.settings.coins).toLocaleString():'Buy'}</button>}
                </div>
              </div>
            </div>
          </article>;
        })}
      </div>
    </section>
    <section ref={collectionRef} className="reward-collection panel" style={filter==='alarm'?{display:'none'}:undefined} id="reward-collection"><div className="reward-toolbar-v2 vault-toolbar"><div className="reward-tabs">{tabs.map(([id,label])=><button key={id} className={filter===id?'active':''} onClick={()=>{setFilter(id);setInventoryView('all');}}>{label}<small>{id==='alarm'?focusAlarms.length:catalog.filter(r=>r.kind===id).length}</small></button>)}</div><div className="reward-search"><span aria-hidden="true">⌕</span><input ref={searchRef} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search the Vault…" aria-label="Search Vault items"/>{search&&<button type="button" onClick={()=>setSearch('')} aria-label="Clear search">×</button>}</div></div><div className="vault-inventory-controls"><div className="vault-inventory-filters">{([['all','Everything'],['owned','Owned'],['available','Not owned']] as const).map(([id,label])=><button type="button" key={id} className={inventoryView===id?'active':''} onClick={()=>setInventoryView(id)}>{label}</button>)}</div><label className="vault-sort-label"><span>Sort</span><select value={sortMode} onChange={e=>setSortMode(e.target.value as typeof sortMode)}><option value="featured">Featured</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option><option value="rarity">Rarity</option></select></label></div><div className="reward-status-row"><span><Icon name="spark" size={14}/> {filtered.length} items shown · Paid theme previews: {previewInfo.used}/2 this week{previewInfo.today?' · used today':''}</span>{preview&&<button className="ghost-btn small" onClick={onResetPreview}>End preview</button>}</div>
    {featured&&<div className="reward-feature" style={{'--reward-accent':featured.accent} as CSSProperties}><div className="reward-feature-art"><div className="reward-glow"/><span className="vault-feature-sigil">{featured.kind==='theme'?'✦':featured.kind==='frame'?'◇':'◉'}</span><small>{featured.kind==='theme'?'THEME':featured.kind==='frame'?'PROFILE FRAME':'FOCUS EFFECT'}</small></div><div className="reward-feature-copy"><span className="section-label">FEATURED</span><h3>{featured.name}</h3><p>{featured.description}</p><div className="reward-feature-meta"><strong>{featured.price===0?'Free':`${featured.price.toLocaleString()} coins`}</strong>{owned.has(featured.id)||featured.price===0?<button className="primary-btn small" onClick={()=>void (featured.kind==='theme'?onApplyTheme(featured.id):onEquip(featured))}>{featured.kind==='theme'&&data.settings.theme===featured.id?'Active':'Equip'}</button>:<button className="primary-btn small" disabled={data.settings.coins<featured.price} onClick={()=>void onBuy(featured)}>{data.settings.coins<featured.price?'Not enough coins':'Unlock'}</button>}</div></div></div>}
    <div className="reward-grid-v2">{filtered.map(reward=>{const isOwned=owned.has(reward.id)||reward.price===0;const isEquipped=reward.kind==='theme'?data.settings.theme===reward.id:reward.kind==='frame'?data.settings.equippedFrame===reward.id:data.settings.equippedEffect===reward.id;const insufficient=data.settings.coins<reward.price;const canPreview=reward.kind==='theme'&&reward.price>0&&!isOwned;const previewBlocked=previewInfo.used>=2||previewInfo.today;const previewBaseName=reward.name.replace(/ (Core|Flux)$/,'');const previewTheme=reward.kind==='theme'?themeForIndex(themeIndexFromId(reward.id),previewBaseName):null;const rewardStyle={'--reward-accent':previewTheme?.accent??reward.accent,...(previewTheme?{'--reward-preview-bg':previewTheme.bg,'--reward-preview-panel':previewTheme.panel,'--reward-preview-panel2':previewTheme.panel2,'--reward-preview-line':previewTheme.line,'--reward-preview-accent2':previewTheme.accent2,'--reward-preview-text':previewBaseName==='Glass'?'#0f172a':'#e8eef7'}:{})} as CSSProperties;const cardClass=`reward-card-v2 ${isEquipped?'equipped':''} ${reward.kind==='theme'?'reward-theme-card':''}`;return <article key={reward.id} className={cardClass} style={rewardStyle}><div className={`reward-card-art ${reward.kind==='theme'?'reward-theme-art':''} ${reward.kind==='frame'?'vault-frame-art':''} ${reward.kind==='effect'?'vault-effect-art':''}`} style={{'--reward-accent':reward.accent} as CSSProperties}>{reward.kind==='theme'?<span className="reward-theme-sigil" aria-hidden="true"><i/><b/></span>:<span className="vault-cosmetic-sigil" aria-hidden="true">{reward.kind==='frame'?'◇':'✧'}</span>}</div><div className="reward-card-copy"><div className="reward-card-title"><strong>{reward.name}</strong><span className={`vault-rarity rarity-${reward.price>=1400?'legendary':reward.price>=850?'epic':reward.price>=500?'rare':'common'}`}>{reward.price>=1400?'Legendary':reward.price>=850?'Epic':reward.price>=500?'Rare':'Common'}</span>{isEquipped&&<em>Equipped</em>}</div><p>{reward.description}</p><div className="reward-card-bottom"><span>{reward.price===0?'Free':`${reward.price.toLocaleString()} coins`}</span><div>{canPreview&&<button className="text-btn" disabled={previewBlocked} onClick={()=>onPreview(reward.id)}>{previewBlocked?'Preview used':'Preview'}</button>}{isOwned?<button className="primary-btn small" onClick={()=>void (reward.kind==='theme'?onApplyTheme(reward.id):onEquip(reward))}>{isEquipped?'Active':'Equip'}</button>:<button className="primary-btn small" disabled={insufficient} onClick={()=>void onBuy(reward)}>{insufficient?`Need ${(reward.price-data.settings.coins).toLocaleString()}`:'Unlock'}</button>}</div></div></div></article>})}</div></section>
  </div>;
}

function ChallengesPage({userId,data,setData,streak}:{userId:string;data:TrackerData;setData:(value:TrackerData|null)=>void;streak:number}){
  const todayKey=new Date().toDateString();
  const focusToday=data.focus_sessions.filter(item=>new Date(item.completed_at).toDateString()===todayKey);
  const completedThirty=focusToday.filter(item=>item.minutes>=30).length;
  const distinctDays=new Set(data.focus_sessions.map(item=>new Date(item.completed_at).toDateString()));
  const dayCursor=new Date(); dayCursor.setHours(12,0,0,0);
  let currentRun=0;
  while(distinctDays.has(dayCursor.toDateString())){currentRun+=1;dayCursor.setDate(dayCursor.getDate()-1);}
  const weekStart=new Date(); weekStart.setHours(0,0,0,0); const weekDay=weekStart.getDay(); weekStart.setDate(weekStart.getDate()+(weekDay===0?-6:1-weekDay));
  const weekDays=new Set(data.focus_sessions.filter(item=>new Date(item.completed_at).getTime()>=weekStart.getTime()).map(item=>new Date(item.completed_at).toDateString())).size;
  const challengeWeek=weekStart.toISOString().slice(0,10);
  const weekChallengeKey=`liba-challenge-week-${challengeWeek}`;
  const challengeRotationKey = 'liba-bilancia-challenge-rotation-v1';

  type ChallengeSlot = {
    type: string;
    version: number;
  };

  const challengePool = [
    {
      type: 'two-strong-sessions',
      eyebrow: 'FOCUS',
      title: 'Two strong sessions',
      detail: 'Complete 2 Focus sessions of at least 30 minutes today.',
      goal: 2,
      reward: 80,
      icon: '\u26A1',
      progress: completedThirty
    },
    {
      type: 'three-sessions-today',
      eyebrow: 'FOCUS',
      title: 'Three sessions today',
      detail: 'Complete 3 Focus sessions today.',
      goal: 3,
      reward: 90,
      icon: '\uD83C\uDFAF',
      progress: Math.min(3, focusToday.length)
    },
    {
      type: 'ninety-minutes-today',
      eyebrow: 'FOCUS',
      title: 'Ninety-minute push',
      detail: 'Complete 90 minutes of Focus today.',
      goal: 90,
      reward: 110,
      icon: '\u23F1',
      progress: Math.min(90, focusToday.reduce((sum, item) => sum + Math.max(0, item.minutes || 0), 0))
    },
    {
      type: 'sixty-minutes-today',
      eyebrow: 'FOCUS',
      title: 'One-hour lock-in',
      detail: 'Complete 60 minutes of Focus today.',
      goal: 60,
      reward: 75,
      icon: '\u23F1',
      progress: Math.min(60, focusToday.reduce((sum, item) => sum + Math.max(0, item.minutes || 0), 0))
    },
    {
      type: 'streak-builder',
      eyebrow: 'STREAK',
      title: 'Keep the fire alive',
      detail: 'Complete Focus sessions on 3 consecutive days.',
      goal: 3,
      reward: 120,
      icon: '\uD83D\uDD25',
      progress: Math.min(3, Math.max(0, currentRun))
    },
    {
      type: 'five-day-streak',
      eyebrow: 'STREAK',
      title: 'Five-day rhythm',
      detail: 'Complete Focus sessions on 5 consecutive days.',
      goal: 5,
      reward: 180,
      icon: '\uD83D\uDD25',
      progress: Math.min(5, Math.max(0, currentRun))
    },
    {
      type: 'five-days-week',
      eyebrow: 'WEEKLY',
      title: 'Five-day week',
      detail: 'Complete at least one Focus session on 5 different days this week.',
      goal: 5,
      reward: 200,
      icon: '\uD83C\uDFC6',
      progress: Math.min(5, weekDays)
    },
    {
      type: 'three-sessions-week',
      eyebrow: 'WEEKLY',
      title: 'Three-session week',
      detail: 'Complete Focus sessions on 3 different days this week.',
      goal: 3,
      reward: 100,
      icon: '\uD83D\uDCC5',
      progress: Math.min(
        3,
        new Set(
          data.focus_sessions
            .filter(item => new Date(item.completed_at).getTime() >= weekStart.getTime())
            .map(item => new Date(item.completed_at).toDateString())
        ).size
      )
    },
    {
      type: 'five-sessions-week',
      eyebrow: 'WEEKLY',
      title: 'Five-session week',
      detail: 'Complete 5 Focus sessions this week.',
      goal: 5,
      reward: 130,
      icon: '\u26A1',
      progress: Math.min(
        5,
        data.focus_sessions.filter(
          item => new Date(item.completed_at).getTime() >= weekStart.getTime()
        ).length
      )
    },
    {
      type: 'one-eighty-minutes-week',
      eyebrow: 'WEEKLY',
      title: 'Three-hour week',
      detail: 'Complete 180 minutes of Focus this week.',
      goal: 180,
      reward: 160,
      icon: '\u23F1',
      progress: Math.min(
        180,
        data.focus_sessions
          .filter(item => new Date(item.completed_at).getTime() >= weekStart.getTime())
          .reduce((sum, item) => sum + Math.max(0, item.minutes || 0), 0)
      )
    },
    {
      type: 'ten-sessions-week',
      eyebrow: 'WEEKLY',
      title: 'Ten-session week',
      detail: 'Complete 10 Focus sessions this week.',
      goal: 10,
      reward: 220,
      icon: '\uD83D\uDE80',
      progress: Math.min(
        10,
        data.focus_sessions.filter(
          item => new Date(item.completed_at).getTime() >= weekStart.getTime()
        ).length
      )
    },
    {
      type: 'two-hours-today',
      eyebrow: 'FOCUS',
      title: 'Two-hour deep work',
      detail: 'Complete 120 minutes of Focus today.',
      goal: 120,
      reward: 150,
      icon: '\uD83E\uDDE0',
      progress: Math.min(
        120,
        focusToday.reduce((sum, item) => sum + Math.max(0, item.minutes || 0), 0)
      )
    }
  ];

  const [challengeRotation, setChallengeRotation] = useState<{
    slots: ChallengeSlot[];
    cursor: number;
  }>(() => {
    try {
      const raw = localStorage.getItem(challengeRotationKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          slots?: ChallengeSlot[];
          cursor?: number;
        };

        if (
          Array.isArray(parsed.slots) &&
          parsed.slots.length === 3 &&
          parsed.slots.every(
            item =>
              item &&
              typeof item.type === 'string' &&
              typeof item.version === 'number' &&
              challengePool.some(challenge => challenge.type === item.type)
          )
        ) {
          return {
            slots: parsed.slots,
            cursor: Number.isFinite(parsed.cursor) ? parsed.cursor! : 0
          };
        }
      }
    } catch {
      // Fall back to the initial challenge rotation.
    }

    return {
      slots: [
        { type: 'two-strong-sessions', version: 0 },
        { type: 'streak-builder', version: 0 },
        { type: 'five-days-week', version: 0 }
      ],
      cursor: 0
    };
  });

  const persistChallengeRotation = (
    next: {
      slots: ChallengeSlot[];
      cursor: number;
    }
  ) => {
    localStorage.setItem(
      challengeRotationKey,
      JSON.stringify(next)
    );
    setChallengeRotation(next);
  };

  const buildChallenge = (
    slot: ChallengeSlot,
    slotIndex: number
  ) => {
    const template =
      challengePool.find(item => item.type === slot.type) ??
      challengePool[0];

    return {
      ...template,
      id: `slot${slotIndex}:${slot.type}:${slot.version}`
    };
  };

  const challenges = challengeRotation.slots.map(
    (slot, index) => buildChallenge(slot, index)
  );

  const claimed: Record<string, boolean> = {};
  const [claimingId, setClaimingId] = useState<string | null>(null);

  const claim = async (id: string, reward: number) => {
    if (claimingId) return;

    const match = id.match(/^slot(\d+):/);
    if (!match) return;

    const slotIndex = Number(match[1]);

    if (
      !Number.isInteger(slotIndex) ||
      slotIndex < 0 ||
      slotIndex >= challengeRotation.slots.length
    ) {
      return;
    }

    const currentChallenge = challenges[slotIndex];

    if (!currentChallenge || currentChallenge.id !== id) {
      return;
    }

    const done = currentChallenge.progress >= currentChallenge.goal;

    if (!done) {
      return;
    }

    setClaimingId(id);

    try {
      const transactionKey = `liba-bilancia:challenge-wallet-credit:v1:${userId}:${id}`;
      let transactionId = localStorage.getItem(transactionKey);
      if (!transactionId) {
        transactionId = crypto.randomUUID();
        localStorage.setItem(transactionKey, transactionId);
      }
      const nextData = await applyChallengeReward(
        transactionId,
        id,
        currentChallenge.type,
        reward,
        userId,
      );
      let leaderboardNotice = '';
      try {
        const pointsClaim = await claimChallengePoints(currentChallenge.type);
        if (pointsClaim.claimed) {
          leaderboardNotice = pointsClaim.seasonPointsAwarded
            ? ` +${pointsClaim.points} LBPTS and Season Points.`
            : ` +${pointsClaim.points} LBPTS. No Season Points were added because this challenge fell outside an eligible season window.`;
        } else if (pointsClaim.alreadyClaimed) leaderboardNotice = ' Leaderboard points for this period were already claimed.';
        else {
          queuePendingChallengePointClaim(userId, currentChallenge.type);
          leaderboardNotice = ' Balance Coins were claimed; leaderboard verification is pending and will retry.';
        }
      } catch (pointsError) {
        console.warn('Challenge leaderboard point claim failed:', pointsError);
        queuePendingChallengePointClaim(userId, currentChallenge.type);
        leaderboardNotice = ' Balance Coins were claimed; the leaderboard point claim is saved to retry when the server is available.';
      }
      setData(nextData);

      const currentTypes = challengeRotation.slots.map(
        slot => slot.type
      );

      let nextCursor = challengeRotation.cursor + 1;
      let nextType = challengePool[
        nextCursor % challengePool.length
      ].type;

      let attempts = 0;

      while (
        currentTypes.includes(nextType) &&
        attempts < challengePool.length
      ) {
        nextCursor += 1;
        nextType = challengePool[
          nextCursor % challengePool.length
        ].type;
        attempts += 1;
      }

      const nextSlots = challengeRotation.slots.map(
        (slot, index) =>
          index === slotIndex
            ? {
                type: nextType,
                version: slot.version + 1
              }
            : slot
      );

      persistChallengeRotation({
        slots: nextSlots,
        cursor: nextCursor
      });

      setData(nextData);
      setNoticeForChallenge(
        `Challenge complete — +${reward} Balance Coins.${leaderboardNotice} A new challenge is ready.`
      );
    } catch (error) {
      console.error('Challenge reward claim failed:', error);
      setNoticeForChallenge(
        typeof error === 'string'
          ? error
          : error instanceof Error
            ? error.message
            : 'Could not claim this challenge reward. Your challenge is still available.'
      );
    } finally {
      setClaimingId(null);
    }
  };

  const [message, setMessage] = useState('');

  function setNoticeForChallenge(value: string) {
    setMessage(value);
    window.setTimeout(
      () =>
        setMessage(current =>
          current === value ? '' : current
        ),
      3200
    );
  }
  const dailyChallenges = challenges.filter(challenge => challenge.eyebrow !== 'WEEKLY');
  const weeklyChallenges = challenges.filter(challenge => challenge.eyebrow === 'WEEKLY');
  const readyCount = challenges.filter(challenge => challenge.progress >= challenge.goal).length;
  const renderChallenge = (challenge: typeof challenges[number]) => {
    const done = challenge.progress >= challenge.goal;
    const wasClaimed = Boolean(claimed[challenge.id]);
    const percent = Math.min(100, Math.round((challenge.progress / challenge.goal) * 100));
    return <article className={`quest-card panel ${done ? 'complete' : ''}`} key={challenge.id}>
      <div className="quest-card-top"><span className="quest-art" aria-hidden="true">{challenge.icon}</span><span className="quest-category">{challenge.eyebrow === 'WEEKLY' ? 'WEEKLY QUEST' : challenge.eyebrow === 'STREAK' ? 'STREAK QUEST' : 'DAILY QUEST'}</span><span className={`quest-status ${done ? 'ready' : ''}`}>{done ? '✓ READY' : 'IN PROGRESS'}</span></div>
      <h3>{challenge.title}</h3><p>{challenge.detail}</p>
      <div className="quest-progress-meta"><span>YOUR PROGRESS</span><strong>{challenge.progress.toLocaleString()} <i>/ {challenge.goal.toLocaleString()}</i></strong></div>
      <div className="quest-progress-track" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={`${challenge.title} progress`}><span style={{width:`${percent}%`}}/></div>
      <div className="quest-card-bottom"><span className="quest-reward">✦ +{challenge.reward} <small>Balance Coins</small></span>{done && !wasClaimed ? <button className="primary-btn small quest-claim" onClick={()=>void claim(challenge.id,challenge.reward)} disabled={claimingId===challenge.id}>{claimingId===challenge.id?'Saving…':'Claim reward →'}</button> : <small className="quest-hint">{wasClaimed?'Reward claimed':done?'Completed':'Keep it moving'}</small>}</div>
    </article>;
  };
  return <div className="challenges-page quest-page" data-onboarding-target="challenges">
    <section className="quest-hero panel"><div className="quest-hero-copy"><span className="section-label">THE QUEST BOARD</span><h2>Little wins. <em>Big momentum.</em></h2><p>Turn your Focus sessions into quests, build a streak and collect Balance Coins along the way.</p><div className="quest-hero-stats"><div><strong>{challenges.length}</strong><span>Active quests</span></div><div><strong>{readyCount}</strong><span>Ready to claim</span></div><div><strong>{weekDays}<i>/7</i></strong><span>Days focused this week</span></div></div></div>
      <div className="quest-streak-panel"><div className="quest-streak-orbit"><span>🔥</span><i>✦</i><b>✧</b></div><span className="quest-streak-label">YOUR CURRENT STREAK</span><strong>{streak} <small>{streak === 1 ? 'day' : 'days'}</small></strong><p>{streak===0?'Your first Focus day starts the streak.':streak===1?'A great start. Keep the rhythm going.':'You’re building a strong rhythm.'}</p></div>
    </section>
    <section className="quest-week-strip panel"><div className="quest-week-copy"><span className="section-label">WEEKLY RHYTHM</span><strong>{weekDays} of 7 days</strong><small>Complete a Focus session on different days to fill your week.</small></div><div className="quest-week-dots" aria-label={`${weekDays} of 7 days with Focus sessions`}>{Array.from({length:7},(_,index)=><span key={index} className={index<weekDays?'filled':''}>{index<weekDays?'✓':index+1}</span>)}</div></section>
    {dailyChallenges.length>0&&<section className="quest-section"><div className="quest-section-heading"><div><span className="section-label">FRESH EVERY DAY</span><h3>Daily quests <span>{dailyChallenges.length}</span></h3><p>Small targets to keep today's momentum moving.</p></div><span className="quest-section-mark">☀️</span></div><div className="quest-grid">{dailyChallenges.map(challenge=>renderChallenge(challenge))}</div></section>}
    {weeklyChallenges.length>0&&<section className="quest-section"><div className="quest-section-heading"><div><span className="section-label">THE LONGER GAME</span><h3>Weekly quests <span>{weeklyChallenges.length}</span></h3><p>Build consistency across the whole week.</p></div><span className="quest-section-mark">🏆</span></div><div className="quest-grid">{weeklyChallenges.map(challenge=>renderChallenge(challenge))}</div></section>}
    <details className="quest-how panel"><summary><span>💡</span><strong>How challenges work</strong><small>Tap to learn more</small></summary><div className="quest-how-grid"><p><b>Focus counts.</b> Completed Focus sessions build your daily progress and streak.</p><p><b>Stay protected.</b> Focus sessions use your existing protection settings.</p><p><b>Keep earning.</b> Claim a completed quest and a fresh challenge takes its place.</p></div></details>
    {message&&<button className="notice challenge-notice" onClick={()=>setMessage('')}><span>{message}</span><span>×</span></button>}
  </div>;
}

const SECOND_LIGHT_START = new Date('2026-12-31T23:59:59Z');
const SECOND_LIGHT_END = new Date('2027-01-31T23:59:59Z');
function SeasonPage({progress,firstLightProgress,loading,error,online,claiming,userId,onRefresh,onClaim}:{progress:{points:number;rewardClaimed:boolean};firstLightProgress:{points:number;rewardClaimed:boolean};loading:boolean;error:string;online:boolean;claiming:boolean;userId:string;onRefresh:()=>Promise<void>;onClaim:()=>Promise<void>}){
  const [firstLightWrappedSeen,setFirstLightWrappedSeen] = useState(() => Boolean(userId && localStorage.getItem(`liba-wrapped-seen:${userId}:season-01-first-light`)));
  useEffect(() => {
    setFirstLightWrappedSeen(Boolean(userId && localStorage.getItem(`liba-wrapped-seen:${userId}:season-01-first-light`)));
    const onWrappedViewed = (event: Event) => {
      const detail = (event as CustomEvent<{userId?:string;seasonId?:string}>).detail;
      if (detail?.userId === userId && detail?.seasonId === 'season-01-first-light') setFirstLightWrappedSeen(true);
    };
    window.addEventListener('season-wrapped-viewed', onWrappedViewed);
    return () => window.removeEventListener('season-wrapped-viewed', onWrappedViewed);
  }, [userId]);

  const now=Date.now();
  const seasonStarted=now>=SECOND_LIGHT_START.getTime();
  const daysLeft=Math.max(0,Math.ceil((SECOND_LIGHT_END.getTime()-now)/(1000*60*60*24)));
  const revealSecondLight=seasonStarted && (firstLightWrappedSeen || firstLightProgress.points <= 0);

  const firstLightGoal=FIRST_LIGHT_GOAL;
  const firstLightPoints=Math.max(0,firstLightProgress.points);
  const firstLightPercent=Math.min(100,Math.round(firstLightPoints/firstLightGoal*100));
  const firstLightMilestones=[
    {points:1000,label:'First signal',copy:'Your First Light journey is underway.',icon:'✦'},
    {points:2500,label:'Steady momentum',copy:'Build your consistency.',icon:'⚡'},
    {points:4000,label:'Strong signal',copy:'The finish line is getting closer.',icon:'◈'},
    {points:firstLightGoal,label:'First Light complete',copy:'Reach the 6,000-point season goal.',icon:'✧'},
  ];

  const goal=CURRENT_SEASON_GOAL;
  const points=Math.max(0,progress.points);
  const percent=Math.min(100,Math.round(points/goal*100));
  const secondLightMilestones=[
    {points:1000,label:'First signal',copy:'Your season is underway.',icon:'✦'},
    {points:2500,label:'Steady momentum',copy:'Build your consistency.',icon:'⚡'},
    {points:4000,label:'Strong signal',copy:'The goal is getting closer.',icon:'◈'},
    {points:goal,label:'Season goal',copy:'Reach the 7,000-point season goal.',icon:'✧'},
  ];
  const firstLightReached=firstLightPoints>=FIRST_LIGHT_GOAL;
  const firstLightClaimed=firstLightProgress.rewardClaimed;

  return <div className="season-page">
    {!revealSecondLight&&<>
      <section className="season-hero panel" data-onboarding-target="season">
        <div className="season-hero-copy">
          <span className="section-label">LIBA BILANCIA · SEASON 01</span>
          <div className="season-kicker">THE FIRST CHAPTER</div>
          <h2>FIRST LIGHT</h2>
          <p>The season that started it all. Build your Season Score through verified Focus sessions and eligible activity rewards. Every point counts.</p>
          <div className="season-dates"><span>SEASON ONE</span><i/> <span>6,000-POINT GOAL</span><b>First Light</b></div>
        </div>
        <div className="season-emblem" aria-hidden="true"><span>✦</span><i/><b>01</b></div>
      </section>

      <section className="season-progress-card panel">
        <div className="season-progress-head">
          <div><span className="section-label">YOUR FIRST LIGHT SCORE</span><h3>{firstLightPoints.toLocaleString()} <span>/ {firstLightGoal.toLocaleString()} points</span></h3></div>
          <strong className="season-percent">{firstLightPercent}%</strong>
        </div>
        <div className="season-track" role="progressbar" aria-label="First Light progress" aria-valuemin={0} aria-valuemax={firstLightGoal} aria-valuenow={Math.min(firstLightGoal,firstLightPoints)}><span style={{width:`${firstLightPercent}%`}}/></div>
        <div className="season-progress-foot"><span>{Math.max(0,firstLightGoal-firstLightPoints).toLocaleString()} points to the First Light goal</span><button className="text-btn" onClick={()=>void onRefresh()} disabled={loading}>{loading?'Refreshing…':'Refresh progress'}</button></div>
        {!online&&<p className="season-offline-note">Connect to the internet to sync Season Points. Offline sessions remain local until the normal cloud reward flow runs.</p>}
        {error&&<p className="season-error-note">Season data could not load: {error}. Check the season configuration in Supabase Testing.</p>}
      </section>

      <section className="season-milestones panel">
        <div className="panel-head"><div><span className="section-label">THE FIRST LIGHT PATH</span><h3>Season milestones</h3></div><span className="mini-pill">4 milestones</span></div>
        <div className="season-milestone-list">{firstLightMilestones.map((milestone)=>{const reached=firstLightPoints>=milestone.points;return <div className={`season-milestone ${reached?'reached':''}`} key={milestone.points}><span className="season-milestone-icon">{reached?'✓':milestone.icon}</span><div className="season-milestone-copy"><strong>{milestone.label}</strong><small>{milestone.copy}</small></div><b>{milestone.points.toLocaleString()}</b></div>})}</div>
      </section>
    </>}

    {revealSecondLight&&<>
      <section className="season-hero panel" data-onboarding-target="season">
        <div className="season-hero-copy">
          <span className="section-label">LIBA BILANCIA · SEASON 02</span>
          <div className="season-kicker">A NEW SIGNAL HAS ARRIVED</div>
          <h2>SECOND LIGHT</h2>
          <p>A fresh chapter. Build your Season Score through verified Focus sessions and eligible activity rewards. Every point moves the signal forward.</p>
          <div className="season-dates"><span>31 DEC 2026</span><i/> <span>31 JAN 2027</span><b>{daysLeft} days left</b></div>
        </div>
        <div className="season-emblem" aria-hidden="true"><span>✦</span><i/><b>02</b></div>
      </section>

      <section className="season-progress-card panel">
        <div className="season-progress-head">
          <div><span className="section-label">YOUR SECOND LIGHT SCORE</span><h3>{points.toLocaleString()} <span>/ {goal.toLocaleString()} points</span></h3></div>
          <strong className="season-percent">{percent}%</strong>
        </div>
        <div className="season-track" role="progressbar" aria-label="Second Light progress" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(goal,points)}><span style={{width:`${percent}%`}}/></div>
        <div className="season-progress-foot"><span>{Math.max(0,goal-points).toLocaleString()} points to the season goal</span><button className="text-btn" onClick={()=>void onRefresh()} disabled={loading}>{loading?'Refreshing…':'Refresh progress'}</button></div>
        {!online&&<p className="season-offline-note">Connect to the internet to sync Season Points. Offline sessions remain local until the normal cloud reward flow runs.</p>}
        {error&&<p className="season-error-note">Season data could not load: {error}. Check the season configuration in Supabase Testing.</p>}
      </section>

      <section className="season-milestones panel">
        <div className="panel-head"><div><span className="section-label">THE PATH</span><h3>Season milestones</h3></div><span className="mini-pill">4 milestones</span></div>
        <div className="season-milestone-list">{secondLightMilestones.map((milestone)=>{const reached=points>=milestone.points;return <div className={`season-milestone ${reached?'reached':''}`} key={milestone.points}><span className="season-milestone-icon">{reached?'✓':milestone.icon}</span><div className="season-milestone-copy"><strong>{milestone.label}</strong><small>{milestone.copy}</small></div><b>{milestone.points.toLocaleString()}</b></div>})}</div>
      </section>
    </>}

    {firstLightReached&&<section className={`season-cache panel ${firstLightReached?'unlocked':''} ${firstLightClaimed?'claimed':''}`}>
      <div className="season-cache-seal" aria-hidden="true">{firstLightClaimed?'✓':'✦'}</div>
      <div className="season-cache-copy">
        <span className="section-label">{firstLightClaimed?'MILESTONE CLAIMED':'FIRST LIGHT · MILESTONE UNLOCKED'}</span>
        <h3>{firstLightClaimed?'Your First Light milestone is claimed.':'You reached 6,000 Season Points in First Light.'}</h3>
        <p>{firstLightClaimed?'The separate Season 01 milestone reward has already been claimed on this account.':"This reward is separate from the next season’s progress and the Season 01 progress-based transition gift."}</p>
        {!firstLightClaimed&&<button className="primary-btn season-reveal-btn" onClick={()=>void onClaim()} disabled={claiming}>{claiming?'Claiming…':'Claim First Light milestone'}</button>}
        {firstLightClaimed&&<div className="season-reward-revealed"><strong>+{CURRENT_SEASON_FINALE_COINS.toLocaleString()} Balance Coins</strong><span>FIRST LIGHT · 6,000-POINT MILESTONE</span></div>}
      </div>
      <div className="season-cache-side"><span>SEASON 01 MILESTONE</span><strong>{firstLightClaimed?'CLAIMED':'READY'}</strong><small>{firstLightClaimed?'Added to your Balance Coins':'Separate from the next season'}</small></div>
    </section>}

    <section className="season-footnote"><span>✦</span><p>Only points actually awarded by Liba Bilancia count. Balance Coins, purchases and journal activity do not increase your Season Score. First Light’s 72-hour sync grace allowed verified Focus sessions started by 28 Dec 2026, 23:59:59 UTC to finish by 31 Dec 2026, 23:59:59 UTC and still count toward Season 01.</p></section>
  </div>;
}


type AvatarLeaderboardRow = LeaderboardRow & {
  avatar_url?: string | null;
  created_at?: string | null;
  equipped_frame?: string | null;
  is_verified?: boolean;
};

function AvatarImage({url,name,className}:{url?:string|null;name:string;className:string}){
  return <span className={className}>{url?<img src={url} alt=""/>:name.slice(0,1).toUpperCase()}</span>;
}

function VerifiedBadge({size='sm'}:{size?:'sm'|'md'}){
  return <span className={'profile-verified-badge '+size} title="Verified account" aria-label="Verified account">✓</span>;
}

function ProgressionBadge({milestone,size='md',showTitle=false,points}:{milestone:ProfileMilestone|null;size?:'sm'|'md'|'lg';showTitle?:boolean;points?:number}){
  if(!milestone){
    const first=PROFILE_MILESTONES[0];
    const current=Math.max(0,Math.round(points??0));
    const buildingLabel=`Building toward ${first.label} at ${formatPoints(first.points)} leaderboard points`;
    return <span className={'progression-building '+size} title={buildingLabel} aria-label={buildingLabel}>
      {size==='sm'
        ? <><strong>Building</strong><small>{formatPoints(current)} / {formatPoints(first.points)}</small></>
        : <span className="progression-building-mark" aria-hidden="true"><svg viewBox="0 0 48 48"><path d="M24 4 42 14v19L24 44 6 33V14z"/><path d="M16 27h16M16 22h16M20 17h8"/></svg></span>}
    </span>;
  }
  return <span className={'progression-badge '+size+' tone-'+milestone.tone+' tier-'+milestone.id} title={showTitle?milestone.title:undefined} aria-label={showTitle?milestone.title:undefined}>
    <svg viewBox="0 0 72 72" aria-hidden="true">
      {milestone.id==='established'&&<>
        <circle className="progression-ring" cx="36" cy="36" r="28"/>
        <circle className="progression-core" cx="36" cy="36" r="20"/>
        <path className="progression-glyph" d="M25 36l7 7 16-17"/>
      </>}
      {milestone.id==='focused'&&<>
        <circle className="progression-ring" cx="36" cy="36" r="29"/>
        <path className="progression-shell" d="M36 8 56 18v21c0 11-8 20-20 25-12-5-20-14-20-25V18z"/>
        <path className="progression-glyph" d="m24 35 8 8 17-18"/>
      </>}
      {milestone.id==='locked-in'&&<>
        <path className="progression-shell" d="M36 6 59 19 51 53 36 66 21 53 13 19z"/>
        <path className="progression-ring" d="M36 14 50 22 46 47 36 57 26 47 22 22z"/>
        <path className="progression-glyph" d="M26 36h20M36 26v20"/>
      </>}
      {milestone.id==='elite'&&<>
        <path className="progression-shell" d="M36 4 62 18 56 49 36 67 16 49 10 18z"/>
        <path className="progression-ring" d="m36 12 17 9-4 21-13 12-13-12-4-21z"/>
        <path className="progression-glyph" d="M26 40 36 24l10 16-10-5z"/>
      </>}
      {milestone.id==='legend'&&<>
        <path className="progression-shell" d="M36 3 44 12 57 10 59 23 68 29 59 38 57 52 44 50 36 69 28 50 15 52 13 38 4 29 13 23 15 10 28 12z"/>
        <path className="progression-ring" d="M36 15 50 22 47 39 36 51 25 39 22 22z"/>
        <path className="progression-glyph" d="m25 36 7 7 15-18"/>
      </>}
    </svg>
    {showTitle&&<span className="progression-badge-label">{milestone.label}</span>}
  </span>;
}

function AvatarWithFrame({row,size='row',milestone}:{row:AvatarLeaderboardRow;size?:'row'|'podium'|'profile';milestone?:string}){
  return <span className={'avatar-with-frame avatar-with-frame-'+size} data-frame={row.equipped_frame||'frame:classic'}>
    <AvatarImage url={row.avatar_url} name={row.display_name} className="avatar-with-frame-image"/>
  </span>;
}

function Leaderboard({data,userId,onlineUserIds,refresh,loading}:{data:LeaderboardRow[];userId:string;onlineUserIds:Set<string>;refresh:()=>Promise<void>;loading:boolean}){
  const rows=data as AvatarLeaderboardRow[];
  const meIndex=rows.findIndex(row=>row.user_id===userId);
  const me=meIndex>=0?rows[meIndex]:undefined;
  const topThree=rows.slice(0,3);
  const visibleRows=rows.slice(0,25);
  if(me&&meIndex>=25)visibleRows.push(me);

  const [profile,setProfile]=useState<{row:AvatarLeaderboardRow;rank:number}|null>(null);
  const [transferSearch,setTransferSearch]=useState('');
  const [transferResults,setTransferResults]=useState<Awaited<ReturnType<typeof searchLbptsRecipients>>>([]);
  const [transferRecipient,setTransferRecipient]=useState<Awaited<ReturnType<typeof searchLbptsRecipients>>[number]|null>(null);
  const [transferAmount,setTransferAmount]=useState('50');
  const [transfers,setTransfers]=useState<Awaited<ReturnType<typeof fetchLbptsTransfers>>>([]);
  const [transferNotifications,setTransferNotifications]=useState<Awaited<ReturnType<typeof fetchLbptsTransferNotifications>>>([]);
  const [transferBusy,setTransferBusy]=useState(false);
  const [transferMessage,setTransferMessage]=useState('');
  const [transferError,setTransferError]=useState('');
  const refreshTransfers=async()=>{
    try{
      const [nextTransfers,nextNotifications]=await Promise.all([fetchLbptsTransfers(),fetchLbptsTransferNotifications()]);
      setTransfers(nextTransfers);setTransferNotifications(nextNotifications);
    }catch(error){setTransferError(error instanceof Error?error.message:'Could not load transfer activity.');}
  };
  useEffect(()=>{void refreshTransfers();},[userId]);
  useEffect(()=>{
    const query=transferSearch.trim();
    if(query.length<2){setTransferResults([]);return;}
    let active=true;
    const timer=window.setTimeout(()=>{void searchLbptsRecipients(query).then(rows=>{if(active)setTransferResults(rows)}).catch(error=>{if(active)setTransferError(error instanceof Error?error.message:'Could not search users.')})},250);
    return()=>{active=false;window.clearTimeout(timer)};
  },[transferSearch]);
  const sendTransfer=async()=>{
    if(!transferRecipient)return;
    const amount=Number(transferAmount);
    if(!Number.isInteger(amount)||amount<1||amount>400){setTransferError('Enter a whole-number amount from 1 to 400 LBPTS.');return;}
    setTransferBusy(true);setTransferError('');setTransferMessage('');
    try{await createLbptsTransfer(transferRecipient.user_id,amount);setTransferMessage('Request sent. '+amount+' LBPTS have been reserved until the recipient responds.');setTransferRecipient(null);setTransferSearch('');setTransferAmount('50');await Promise.all([refreshTransfers(),refresh()]);}
    catch(error){setTransferError(error instanceof Error?error.message:'Could not send the transfer request.');}
    finally{setTransferBusy(false);}
  };
  const respondTransfer=async(id:string,accept:boolean)=>{
    setTransferBusy(true);setTransferError('');setTransferMessage('');
    try{await respondLbptsTransfer(id,accept);setTransferMessage(accept?'Transfer accepted. LBPTS added to your leaderboard total.':'Request declined. The sender has their LBPTS back.');await Promise.all([refreshTransfers(),refresh()]);}
    catch(error){setTransferError(error instanceof Error?error.message:'Could not respond to this request.');}
    finally{setTransferBusy(false);}
  };
  const cancelTransfer=async(id:string)=>{
    setTransferBusy(true);setTransferError('');
    try{await cancelLbptsTransfer(id);setTransferMessage('Request cancelled and LBPTS returned.');await Promise.all([refreshTransfers(),refresh()]);}
    catch(error){setTransferError(error instanceof Error?error.message:'Could not cancel this request.');}
    finally{setTransferBusy(false);}
  };
  const openProfile=(row:AvatarLeaderboardRow)=>setProfile({row,rank:rows.findIndex(item=>item.user_id===row.user_id)+1});

  useEffect(()=>{
    if(!profile)return;
    const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')setProfile(null)};
    window.addEventListener('keydown',onKey);
    return()=>window.removeEventListener('keydown',onKey);
  },[profile]);

  const memberSince=profile?.row.created_at
    ? new Date(profile.row.created_at).toLocaleDateString(undefined,{month:'long',year:'numeric'})
    : 'Member';
  const profilePoints=profile?Number(profile.row.total_points??0):0;
  const currentMilestone=profile?getCurrentProfileMilestone(profilePoints):null;
  const nextMilestone=profile?getNextProfileMilestone(profilePoints):null;
  const base=currentMilestone?.points??0;
  const target=nextMilestone?.points??base;
  const progress=nextMilestone?Math.max(0,Math.min(100,((profilePoints-base)/Math.max(1,target-base))*100)):100;

  return <div className="leaderboard-v2">
    <section className="leaderboard-hero panel" data-onboarding-target="leaderboard">
      <div><span className="section-label">LEADERBOARD</span><h2>Progress is better with people around you.</h2><p>Keep your focus, consistency, and healthy routines moving forward. Spending Balance Coins never lowers your rank.</p></div>
      <div className="leaderboard-me"><span>Your rank</span><strong>{me?'#'+(meIndex+1):'—'}</strong><small>{me?formatPoints(me.total_points)+' points':'No rank yet'}</small></div>
    </section>

    <section className="panel" style={{padding:20,marginBottom:18}}>
      <div className="panel-head"><div><span className="section-label">LBPTS TRANSFERS</span><h3>Share points with the community</h3><p>Send up to 400 LBPTS per day. You can forward received points, but they never earn Season Score again.</p></div><button className="ghost-btn small" disabled={transferBusy} onClick={()=>void refreshTransfers()}>Refresh</button></div>
      <div style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) minmax(120px,160px) auto',gap:10,alignItems:'end'}}>
        <label style={{display:'grid',gap:6}}>Find a member<input value={transferSearch} onChange={e=>{setTransferSearch(e.target.value);setTransferRecipient(null)}} placeholder="Search username or display name" /></label>
        <label style={{display:'grid',gap:6}}>Amount (LBPTS)<input type="number" min="1" max="400" step="1" value={transferAmount} onChange={e=>setTransferAmount(e.target.value)} /></label>
        <button className="primary-btn" disabled={transferBusy||!transferRecipient} onClick={()=>void sendTransfer()}>{transferBusy?'Please wait…':'Send request'}</button>
      </div>
      {transferResults.length>0&&!transferRecipient&&<div style={{display:'grid',gap:6,marginTop:10}}>{transferResults.map(person=><button key={person.user_id} type="button" className="leader-row-v2" onClick={()=>{setTransferRecipient(person);setTransferSearch(person.display_name||person.username||'')}}><span>{person.display_name||person.username||'Liba Bilancia user'}{person.is_verified?' ✓':''}</span><small>@{person.username||'member'}</small><b>Select</b></button>)}</div>}
      {transferRecipient&&<p style={{margin:'10px 0 0'}}>Sending to <strong>{transferRecipient.display_name||transferRecipient.username}</strong>. <button className="ghost-btn small" onClick={()=>setTransferRecipient(null)}>Change</button></p>}
      {transferMessage&&<p role="status" style={{color:'var(--success,#24845a)',marginTop:10}}>{transferMessage}</p>}
      {transferError&&<p role="alert" style={{color:'var(--danger,#b33)',marginTop:10}}>{transferError}</p>}
      {transferNotifications.length>0&&<div style={{marginTop:16}}><h4>Transfer notifications</h4>{transferNotifications.slice(0,5).map(n=><div key={n.id} style={{display:'flex',justifyContent:'space-between',gap:12,padding:'8px 0',borderTop:'1px solid var(--border-color,rgba(120,120,120,.2))'}}><span><strong>{n.title}</strong><br/><small>{n.body}</small></span>{!n.read_at&&<button className="ghost-btn small" onClick={()=>void markLbptsTransferNotificationRead(n.id).then(refreshTransfers)}>Mark read</button>}</div>)}</div>}
      {transfers.length>0&&<div style={{marginTop:16}}><h4>Transfer history</h4>{transfers.slice(0,12).map(t=>{
        const incoming=t.recipient_id===userId;
        const pending=t.status==='pending';
        return <div key={t.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,padding:'10px 0',borderTop:'1px solid var(--border-color,rgba(120,120,120,.2))'}}>
          <div><strong>{incoming?'From '+t.sender_name:'To '+t.recipient_name}</strong><br/><small>{new Date(t.created_at).toLocaleDateString()} · {t.status==='pending'?'Awaiting response':t.status}</small></div>
          <div style={{textAlign:'right'}}><strong>{incoming?'+':'−'}{t.amount} LBPTS</strong>{t.season_points_awarded>0&&<small style={{display:'block'}}>+{t.season_points_awarded} Season Score</small>}
            {pending&&incoming&&<div style={{display:'flex',gap:6,marginTop:6}}><button className="primary-btn small" disabled={transferBusy} onClick={()=>void respondTransfer(t.id,true)}>Accept</button><button className="ghost-btn small" disabled={transferBusy} onClick={()=>void respondTransfer(t.id,false)}>Decline</button></div>}
            {pending&&!incoming&&<button className="ghost-btn small" disabled={transferBusy} onClick={()=>void cancelTransfer(t.id)}>Cancel</button>}
          </div>
        </div>;
      })}</div>}
    </section>
    <section className="leaderboard-podium panel"><div className="podium-grid">
      {topThree.map((row,index)=>{
        return <button type="button" className={'podium-card place-'+(index+1)} key={row.user_id} onClick={()=>openProfile(row)} aria-label={'View '+row.display_name+' public profile'}>
          <span className={'podium-medal medal-'+(index+1)} aria-label={(index===0?'Gold':index===1?'Silver':'Bronze')+' medal'}>{index===0?'🥇':index===1?'🥈':'🥉'}</span>
          <span className="podium-place">#{index+1}</span>
          <AvatarWithFrame row={row} size="podium"/>
          <strong>{row.display_name}{row.is_verified&&<VerifiedBadge size="sm"/>}{row.show_online_status !== false && onlineUserIds.has(row.user_id)&&<i className="leaderboard-presence-dot" title="Online" aria-label="Online"/>}</strong>
          <div className="podium-progression"><ProgressionBadge milestone={getCurrentProfileMilestone(Number(row.total_points??0))} points={Number(row.total_points??0)} size="sm"/><small>{formatPoints(row.total_points)} pts</small></div>
        </button>;
      })}
    </div></section>

    <section className="panel leader-main-v2">
      <div className="panel-head"><div><span className="section-label">GLOBAL</span><h3>People building better habits</h3></div><button className="ghost-btn small" disabled={loading} onClick={()=>void refresh()}>{loading?'Refreshing…':'Refresh'}</button></div>
      {rows.length?visibleRows.map(row=>{
        const rowPoints=Number(row.total_points??0);
        const rowMilestone=getCurrentProfileMilestone(rowPoints);
        return <button type="button" className={'leader-row-v2 '+(row.user_id===userId?'me':'')} key={row.user_id} onClick={()=>openProfile(row)} aria-label={'View '+row.display_name+' public profile'}>
          <span className="rank-badge">{String(rows.findIndex(item=>item.user_id===row.user_id)+1).padStart(2,'0')}</span>
          <span className="leader-identity-cluster">
            <AvatarWithFrame row={row}/>
            <span className="leader-copy"><strong>{row.display_name}{row.is_verified&&<VerifiedBadge size="sm"/>}{row.show_online_status !== false && onlineUserIds.has(row.user_id)&&<i className="leaderboard-presence-dot" title="Online" aria-label="Online"/>}</strong><small>{row.user_id===userId?'You':'Liba Bilancia member'}</small></span>
            <span className="leader-crest-slot"><ProgressionBadge milestone={rowMilestone} points={rowPoints} size="sm"/></span>
          </span>
          <b>{formatPoints(row.total_points)} pts</b>
        </button>;
      }):<div className="empty">No leaderboard rows yet.</div>}
    </section>

    {profile&&<div className="leader-profile-backdrop" role="presentation" onClick={()=>setProfile(null)}>
      <section className="leader-profile-card panel" role="dialog" aria-modal="true" aria-labelledby="leader-profile-title" onClick={event=>event.stopPropagation()}>
        <button type="button" className="close-dialog-dismiss leader-profile-close" onClick={()=>setProfile(null)} aria-label="Close profile">×</button>
        <div className="leader-profile-top">
          <AvatarWithFrame row={profile.row} size="profile"/>
          <div className="leader-profile-identity"><span className="section-label">PUBLIC PROFILE</span><div className="leader-profile-name-row"><h3 id="leader-profile-title">{profile.row.display_name}</h3>{profile.row.is_verified&&<VerifiedBadge size="md"/>}</div><div className="leader-profile-crest-line"><ProgressionBadge milestone={currentMilestone} points={profilePoints} size="md"/><div><strong>{currentMilestone?.label??'Building'}</strong><small>{currentMilestone?.description??'Building toward the first public milestone.'}</small></div></div><span className="leader-profile-meta">Member since {memberSince}</span></div>
        </div>

        <div className="leader-profile-stats"><div><span>LEADERBOARD RANK</span><strong>#{profile.rank}</strong></div><div><span>PROGRESSION</span><strong>{formatPoints(profilePoints)} pts</strong></div></div>

        {nextMilestone&&<div className="leader-profile-progress"><small>{formatPoints(nextMilestone.points-profilePoints)} points to {nextMilestone.label}</small><div className="leader-profile-progress-track"><span style={{width:`${progress}%`}}/></div></div>}

        <p className="leader-profile-note">Progression is earned automatically from leaderboard points. Frames are Balance Coin cosmetics and are visible to other leaderboard members.</p>
      </section>
    </div>}
  </div>;
}

function AvatarPicker({user,currentUrl,onSaved}:{user:User|null;currentUrl:string;onSaved:(url:string)=>void}){
  const [open,setOpen]=useState(false);
  const [cameraActive,setCameraActive]=useState(false);
  const [cameraReady,setCameraReady]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const fileRef=useRef<HTMLInputElement|null>(null);
  const videoRef=useRef<HTMLVideoElement|null>(null);
  const streamRef=useRef<MediaStream|null>(null);

  const stopCamera=()=>{
    streamRef.current?.getTracks().forEach(track=>track.stop());
    streamRef.current=null;
    if(videoRef.current){
      videoRef.current.pause();
      videoRef.current.srcObject=null;
    }
    setCameraReady(false);
    setCameraActive(false);
  };
  useEffect(()=>()=>stopCamera(),[]);
  useEffect(()=>{ if(!open) return; const previous=document.body.style.overflow; document.body.style.overflow='hidden'; return()=>{document.body.style.overflow=previous;}; },[open]);

  const normalizeAvatar=async(source:Blob)=>{
    const bitmap=await createImageBitmap(source);
    const size=Math.min(bitmap.width,bitmap.height);
    const sx=(bitmap.width-size)/2;const sy=(bitmap.height-size)/2;
    const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;
    const ctx=canvas.getContext('2d');if(!ctx){bitmap.close();throw new Error('Could not prepare that image.');}
    ctx.drawImage(bitmap,sx,sy,size,size,0,0,512,512);bitmap.close();
    const result=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Could not encode that image.')),'image/webp',0.88));
    return result;
  };

  const saveBlob=async(blob:Blob)=>{
    if(!user||!supabase)throw new Error('Sign in to set a profile picture.');
    setBusy(true);setError('');
    try{const optimized=await normalizeAvatar(blob);const url=await uploadProfileAvatar(optimized);if(!url)throw new Error('The picture was saved, but a preview URL could not be created.');onSaved(url);setOpen(false);stopCamera();}
    catch(err){setError(err instanceof Error?err.message:'Could not save that picture.');}
    finally{setBusy(false);}
  };

  const chooseDevice=()=>fileRef.current?.click();
  const handleFile=(file:File|null)=>{if(!file)return;if(!file.type.startsWith('image/')){setError('Choose an image file.');return;}if(file.size>10*1024*1024){setError('Choose an image under 10 MB.');return;}void saveBlob(file);};
  useEffect(()=>{
    if(!cameraActive) return;
    const video=videoRef.current;
    const stream=streamRef.current;
    if(!video||!stream) return;
    let cancelled=false;
    const attachAndPlay=async()=>{
      try{
        video.autoplay=true;
        video.muted=true;
        video.playsInline=true;
        video.srcObject=stream;
        if(video.readyState < 2){
          await new Promise<void>(resolve=>{
            const done=()=>{video.removeEventListener('loadedmetadata',done);resolve();};
            video.addEventListener('loadedmetadata',done,{once:true});
          });
        }
        await video.play();
        if(!cancelled) setCameraReady(Boolean(video.videoWidth && video.videoHeight));
      }catch(err){
        if(!cancelled){
          setCameraReady(false);
          setError('The camera is on, but the live preview could not start. Try Retry camera.');
        }
      }
    };
    void attachAndPlay();
    const frameCheck=window.setTimeout(()=>{
      if(!cancelled && video.videoWidth===0){
        setCameraReady(false);
        setError('The camera is connected, but Windows did not provide video frames. Try Retry camera.');
      }
    },1800);
    return()=>{cancelled=true;window.clearTimeout(frameCheck);};
  },[cameraActive]);

  const startCamera=async()=>{
    setError('');
    setCameraReady(false);
    try{
      if(!navigator.mediaDevices?.getUserMedia) throw new Error('This device does not provide camera access.');
      stopCamera();
      let stream:MediaStream;
      try{
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:1280},height:{ideal:720}},audio:false});
      }catch{
        stream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});
      }
      streamRef.current=stream;
      setCameraActive(true);
    }catch(err){
      setError(err instanceof Error ? 'Camera access could not start. Check Windows camera permissions and try again.' : 'Camera access could not start.');
      setCameraActive(false);
    }
  };
  const takePhoto=async()=>{
    const video=videoRef.current;
    if(!video||!cameraReady||video.videoWidth===0||video.videoHeight===0){
      setError('The live preview is not ready yet. Try again in a moment.');
      return;
    }
    const canvas=document.createElement('canvas');
    canvas.width=video.videoWidth;
    canvas.height=video.videoHeight;
    const ctx=canvas.getContext('2d');
    if(!ctx){setError('Could not capture the camera frame.');return;}
    ctx.translate(canvas.width,0);
    ctx.scale(-1,1);
    ctx.drawImage(video,0,0,canvas.width,canvas.height);
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.92));
    if(blob) await saveBlob(blob);
  };
  const remove=async()=>{setBusy(true);setError('');try{await removeProfileAvatar();onSaved('');setOpen(false);stopCamera();}catch(err){setError(err instanceof Error?err.message:'Could not remove the profile picture.');}finally{setBusy(false);}};

  return <>{<div className="profile-picture-panel" data-onboarding-target="profile-picture"><div className="profile-picture-preview">{currentUrl?<img src={currentUrl} alt="Profile"/>:user?.email?.slice(0,1).toUpperCase()||'L'}</div><div className="profile-picture-copy"><strong>Profile picture</strong><p>Use a picture from this device or take a selfie with your webcam. Your avatar is shown to signed-in members on the leaderboard.</p><div className="profile-picture-actions"><button type="button" className="primary-btn" onClick={()=>{setError('');setOpen(true)}}>Change picture</button>{currentUrl&&<button type="button" className="ghost-btn" onClick={()=>{setError('');void remove()}} disabled={busy}>Remove</button>}</div></div></div>}
  <input ref={fileRef} type="file" accept="image/*" hidden onChange={e=>{handleFile(e.target.files?.[0]??null);e.currentTarget.value='';}}/>
  {open&&<div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="avatar-picker-title"><div className="avatar-picker-modal"><div className="panel-head"><div><span className="section-label">PROFILE PICTURE</span><h3 id="avatar-picker-title">Choose your picture</h3></div><button className="close-dialog-dismiss" onClick={()=>{setOpen(false);stopCamera();}} aria-label="Close">×</button></div><p className="avatar-picker-note">Pick a device image or use your webcam. Liba Bilancia crops it to a clean square and stores it in your private profile-picture area.</p>{!cameraActive?<div className="avatar-choice-grid"><button type="button" className="avatar-choice-card" onClick={chooseDevice}><span>🖼️</span><strong>Choose from device</strong><small>PNG, JPG, WEBP and other image files.</small></button><button type="button" className="avatar-choice-card" onClick={()=>void startCamera()}><span>📷</span><strong>Use webcam</strong><small>Take a fresh selfie inside Liba Bilancia.</small></button></div>:<div className="camera-box"><div className={`camera-preview ${cameraReady?'ready':''}`}><video ref={videoRef} autoPlay muted playsInline/><div className="camera-frame" aria-hidden="true"/><span className="camera-status">{cameraReady?'Live preview ready':'Starting camera…'}</span></div><div className="camera-actions"><button type="button" className="primary-btn" onClick={()=>void takePhoto()} disabled={busy}>Take photo</button><button type="button" className="ghost-btn" onClick={stopCamera} disabled={busy}>Back</button><button type="button" className="ghost-btn" onClick={()=>void startCamera()} disabled={busy}>Retry camera</button></div></div>}{error&&<div className="login-error avatar-error">{error}</div>}{busy&&<div className="avatar-uploading">Saving profile picture…</div>}</div></div>}
</>;
}

function FeedbackHub({user}:{user:User|null}){
  const [category,setCategory]=useState<'bug'|'concern'|'suggestion'|'general'>('suggestion');
  const [message,setMessage]=useState('');
  const [attachments,setAttachments]=useState<File[]>([]);
  const [attachmentPreviews,setAttachmentPreviews]=useState<string[]>([]);
  const [attachmentError,setAttachmentError]=useState('');
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<string|null>(null);
  const fileRef=useRef<HTMLInputElement|null>(null);
  const maxLength=2000;
  const maxAttachmentBytes=1.5*1024*1024;
  useEffect(()=>{
    const urls=attachments.map(file=>URL.createObjectURL(file));
    setAttachmentPreviews(urls);
    return()=>urls.forEach(url=>URL.revokeObjectURL(url));
  },[attachments]);
  function addAttachments(files:FileList|File[]){
    const incoming=Array.from(files);
    setAttachmentError('');
    const accepted:File[]=[];
    for(const file of incoming){
      if(attachments.length+accepted.length>=2){setAttachmentError('You can attach up to two images.');break;}
      if(!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)){setAttachmentError('Choose a PNG, JPG, WEBP, or GIF image.');continue;}
      if(file.size>maxAttachmentBytes){setAttachmentError('Each image must be 1.5 MB or smaller.');continue;}
      accepted.push(file);
    }
    if(accepted.length)setAttachments(current=>[...current,...accepted].slice(0,2));
  }
  async function submit(){
    const clean=message.trim();
    setResult(null);
    if(!user){setResult('Sign in to send feedback.');return;}
    if(clean.length<5){setResult('Please write a little more so the feedback is useful.');return;}
    setBusy(true);
    try{
      const encoded=await Promise.all(attachments.map(async file=>({filename:file.name,contentType:file.type,contentBase64:await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error('Could not read an attached image.'));reader.onload=()=>{const value=String(reader.result??'');const comma=value.indexOf(',');if(comma<0){reject(new Error('Could not prepare an attached image.'));return;}resolve(value.slice(comma+1));};reader.readAsDataURL(file);})})));
      await submitFeedback(category,clean,encoded);
      setMessage('');setAttachments([]);setAttachmentError('');
      setResult('Thanks — your feedback was sent successfully.');
    }catch(error){
      console.error(error);
      setResult(error instanceof Error?error.message:'Could not send feedback right now.');
    }finally{setBusy(false);}
  }
  return <section className="panel full-width feedback-panel" data-onboarding-target="feedback-hub">
    <div className="panel-head"><div><span className="section-label">FEEDBACK HUB</span><h3>Help shape Liba Bilancia</h3></div><span className="mini-pill">Private channel</span></div>
    <p className="muted-copy feedback-intro">Found a bug, have a concern, or have an idea that would make Liba Bilancia better? Send it here. Your message is linked to your signed-in account so it can be followed up without putting an email password inside the app.</p>
    <div className="feedback-grid">
      <label className="field"><span>Feedback type</span><select value={category} onChange={e=>setCategory(e.target.value as typeof category)}><option value="suggestion">Suggestion</option><option value="bug">Bug report</option><option value="concern">Concern</option><option value="general">General feedback</option></select></label>
      <div className="feedback-account"><span className="section-label">SIGNED-IN ACCOUNT</span><strong>{user?.email||'Not signed in'}</strong><small>Used only so feedback can be tied to your account.</small></div>
    </div>
    <label className="field feedback-message-field"><span>Your message</span><textarea value={message} onChange={e=>setMessage(e.target.value.slice(0,maxLength))} onPaste={e=>{const images=Array.from(e.clipboardData.items).filter(item=>item.type.startsWith('image/')).map(item=>item.getAsFile()).filter((file):file is File=>Boolean(file));if(images.length){e.preventDefault();addAttachments(images);}}} maxLength={maxLength} rows={6} placeholder="Tell us what happened, what you would change, or what you would love to see next…"/></label>
    <div className="feedback-attachments"><div className="feedback-attachment-copy"><strong>Screenshots</strong><small>Add up to two images, or paste one from your clipboard.</small></div><input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={e=>{if(e.target.files)addAttachments(e.target.files);e.currentTarget.value='';}}/><button type="button" className="ghost-btn small" onClick={()=>fileRef.current?.click()} disabled={attachments.length>=2}>＋ Add images</button></div>
    {attachments.length>0&&<div className="feedback-attachment-list">{attachments.map((file,index)=><div className="feedback-attachment-card" key={`${file.name}-${file.lastModified}-${index}`}><img src={attachmentPreviews[index]} alt={`Screenshot attachment ${index+1}`}/><div><strong>{file.name}</strong><small>{(file.size/1024).toFixed(0)} KB</small></div><button type="button" className="ghost-btn small" aria-label={`Remove ${file.name}`} onClick={()=>setAttachments(current=>current.filter((_,i)=>i!==index))}>Remove</button></div>)}</div>}
    {attachmentError&&<div className="feedback-result error" role="alert">{attachmentError}</div>}
    <div className="feedback-footer"><span className="feedback-counter">{message.length.toLocaleString()} / {maxLength}</span><button type="button" className="primary-btn" onClick={()=>void submit()} disabled={busy||!user||message.trim().length<5}>{busy?'Sending…':'Send feedback'}</button></div>
    {result&&<div className={`feedback-result ${result.startsWith('Thanks')?'success':'error'}`} role="status">{result}</div>}
  </section>;
}


function ProfilePage({
  user,data,displayName,username,avatarUrl,profilePoints,profileVerified,profileShowOnlineStatus,leaderboard,seasonProgress,streak,equippedFocusAlarmId,onlineUserIds,
  onBack,onAvatarSaved,onSaveDisplayName,onSaveUsername,onSignOut,
}:{
  user:User|null; data:TrackerData; displayName:string; username:string; avatarUrl:string; profilePoints:number; profileVerified:boolean;
  profileShowOnlineStatus:boolean; leaderboard:LeaderboardRow[]; seasonProgress:{points:number;rewardClaimed:boolean}; streak:number;
  equippedFocusAlarmId:string; onlineUserIds:Set<string>; onBack:()=>void; onAvatarSaved:(url:string)=>void;
  onSaveDisplayName:(name:string)=>Promise<void>; onSaveUsername:(username:string)=>Promise<void>; onSignOut:()=>Promise<void>;
}){
  const [editorOpen,setEditorOpen]=useState(false);
  const [passwordOpen,setPasswordOpen]=useState(false);
  const [providerSecurityOpen,setProviderSecurityOpen]=useState(false);
  const me=leaderboard.find(row=>row.user_id===user?.id);
  const points=Math.max(0,Number(me?.total_points ?? profilePoints ?? 0));
  const rank=me?leaderboard.findIndex(row=>row.user_id===me.user_id)+1:0;
  const currentMilestone=getCurrentProfileMilestone(points);
  const nextMilestone=getNextProfileMilestone(points);
  const base=currentMilestone?.points??0;
  const target=nextMilestone?.points??base;
  const milestoneProgress=nextMilestone?Math.max(0,Math.min(100,((points-base)/Math.max(1,target-base))*100)):100;
  const seasonPoints=Math.max(0,Number(seasonProgress.points||0));
  const seasonGoal=CURRENT_SEASON_GOAL;
  const seasonPercent=Math.min(100,Math.round((seasonPoints/seasonGoal)*100));
  const seasonMilestones=[1000,2500,4000,seasonGoal];
  const nextSeasonTarget=seasonMilestones.find(value=>seasonPoints<value)??null;
  const focusMinutes=Math.round(data.focus_sessions.reduce((total,session)=>total+Number(session.minutes||0),0));
  const frameReward=rewards.find(item=>item.id===data.settings.equippedFrame);
  const themeReward=rewards.find(item=>item.id===data.settings.theme);
  const effectReward=rewards.find(item=>item.id===data.settings.equippedEffect);
  const alarm=focusAlarmById(equippedFocusAlarmId);
  const provider=authProviderLabel(user);
  const avatarRow:AvatarLeaderboardRow={
    user_id:user?.id??'local-user',display_name:displayName,total_points:points,created_at:me?.created_at??user?.created_at??'',
    avatar_url:avatarUrl||null,equipped_frame:data.settings.equippedFrame,is_verified:profileVerified,show_online_status:profileShowOnlineStatus,last_seen_at:me?.last_seen_at??null
  };
  const memberSince=me?.created_at?new Date(me.created_at).toLocaleDateString(undefined,{month:'long',year:'numeric'}):user?.created_at?new Date(user.created_at).toLocaleDateString(undefined,{month:'long',year:'numeric'}):'Local profile';
  const statusLabel=!user?'Offline profile':onlineUserIds.has(user.id)?'Online':'Offline';
  const statusClass=!user?'offline':onlineUserIds.has(user.id)?'online':'offline';
  const accountEmail=user?.email??'Offline profile';
  const securityAction=provider.passwordManagedHere
    ? 'Change password'
    : provider.manageLabel ?? 'Account security';
  const securityDescription=provider.securityDescription ?? 'Your account security settings are managed by your sign-in provider.';

  return <div className="liba-profile-page">
    <button type="button" className="profile-back-btn" onClick={onBack}>← Back</button>

    <section className="liba-profile-hero panel" data-onboarding-target="profile-hero">
      <div className="liba-profile-hero-glow" aria-hidden="true"/>
      <div className="liba-profile-hero-main">
        <AvatarWithFrame row={avatarRow} size="profile"/>
        <div className="liba-profile-identity-copy">
          <div className="liba-profile-kicker">
            <span className="section-label">YOUR LIBA IDENTITY</span>
            {user&&profileShowOnlineStatus&&<span className={'liba-profile-presence '+statusClass}><i/>{statusLabel}</span>}
          </div>
          <div className="liba-profile-name-row">
            <h2>{displayName}</h2>
            {profileVerified&&<VerifiedBadge size="md"/>}
          </div>
          <p className="liba-profile-handle">{username?'@'+username:'Local profile'} <span>·</span> Member since {memberSince}</p>

          <div className="liba-profile-rank-line">
            <div>
              <span className="section-label">LIBA LEVEL</span>
              <div className="liba-profile-level-copy">
                <ProgressionBadge milestone={currentMilestone} points={points} size="md"/>
                <div><strong>{currentMilestone?.label??'Building'}</strong><small>{currentMilestone?currentMilestone.description:'Your first public milestone begins at 1,000 leaderboard points.'}</small></div>
              </div>
            </div>
            <div className="liba-profile-level-points">
              <strong>{points.toLocaleString()}</strong>
              <span>Leaderboard Points</span>
              <small>{rank?'Rank #'+rank:'Not in the current top 50'}</small>
            </div>
          </div>

          <p className="liba-profile-summary">Daily Focus target: <strong>{data.settings.dailyFocusTargetMinutes} min</strong><span>·</span>Focus streak: <strong>{streak} day{streak===1?'':'s'}</strong><span>·</span>Focus completed: <strong>{focusMinutes.toLocaleString()} min</strong></p>
          <div className="liba-profile-actions">
            <button type="button" className="primary-btn" disabled={!user} onClick={()=>setEditorOpen(true)}>Edit profile</button>
            {user&&<button type="button" className="ghost-btn" onClick={()=>void onSignOut()}>Sign out</button>}
          </div>
          {!user&&<small className="liba-profile-offline-note">You are using a local profile. Sign in to sync identity, leaderboard progress, and profile customization.</small>}
        </div>
      </div>

      <div className="liba-profile-stat-grid">
        <div className="liba-profile-stat"><span>LEADERBOARD POINTS</span><strong>{points.toLocaleString()}</strong><small>current progression</small></div>
        <div className="liba-profile-stat"><span>LEADERBOARD RANK</span><strong>{rank?'#'+rank:'—'}</strong><small>{rank?'current standing':'not in current top 50'}</small></div>
        <div className="liba-profile-stat"><span>BALANCE</span><strong>{formatPoints(data.settings.coins)}</strong><small>Balance Coins</small></div>
        <div className="liba-profile-stat"><span>SEASON</span><strong>{seasonPoints.toLocaleString()}</strong><small>of {seasonGoal.toLocaleString()} points</small></div>
      </div>
    </section>

    <section className="liba-profile-section">
      <div className="liba-profile-section-head"><div><span className="section-label">YOUR PROGRESSION</span><h3>Current level → next level</h3></div><span className="mini-pill">{nextMilestone?formatPoints(nextMilestone.points-points)+' to go':'All levels unlocked'}</span></div>
      <article className="liba-profile-level-card panel">
        <div className="liba-profile-level-step current">
          <ProgressionBadge milestone={currentMilestone} points={points} size="lg" showTitle/>
          <div><span>CURRENT LEVEL</span><strong>{currentMilestone?.label??'Building'}</strong><small>{currentMilestone?currentMilestone.points.toLocaleString()+' points reached':'No public milestone reached yet'}</small></div>
        </div>
        <div className="liba-profile-level-connector"><span/><b>{points.toLocaleString()} / {nextMilestone?nextMilestone.points.toLocaleString():points.toLocaleString()} pts</b><i style={{width:milestoneProgress+'%'}}/></div>
        <div className="liba-profile-level-step next">
          <ProgressionBadge milestone={nextMilestone} size="lg" showTitle/>
          <div><span>NEXT MILESTONE</span><strong>{nextMilestone?.label??'Complete'}</strong><small>{nextMilestone?formatPoints(nextMilestone.points-points)+' points remaining':'Every public milestone is unlocked.'}</small></div>
        </div>
      </article>
    </section>

    <section className="liba-profile-section">
      <div className="liba-profile-section-head"><div><span className="section-label">SEASON 01</span><h3>First Light progress</h3></div></div>
      <article className="liba-profile-progress-card panel">
        <div className="liba-profile-progress-head"><div><span>SEASON SCORE</span><strong>{seasonPoints.toLocaleString()} / {seasonGoal.toLocaleString()}</strong></div><b>{seasonPercent}%</b></div>
        <div className="liba-profile-progress-track"><span style={{width:seasonPercent+'%'}}/></div>
        <div className="liba-profile-journey">
          <div className="reached"><small>YOU'VE REACHED</small><strong>{seasonPoints.toLocaleString()} points</strong></div>
          <div className="next"><small>NEXT PUBLIC TARGET</small><strong>{nextSeasonTarget?nextSeasonTarget.toLocaleString()+' points':'Season target complete'}</strong></div>
        </div>
        <div className="liba-profile-season-path">{seasonMilestones.map(value=><span key={value} className={seasonPoints>=value?'reached':''}><i/>{value.toLocaleString()}</span>)}</div>
        {nextSeasonTarget&&<p>{(nextSeasonTarget-seasonPoints).toLocaleString()} points to your next Season milestone.</p>}
      </article>
    </section>

    <div className="liba-profile-lower-grid">
      <section className="panel liba-profile-badges">
        <div className="liba-profile-section-head"><div><span className="section-label">ACHIEVEMENTS</span><h3>Your progression archive</h3></div><span className="mini-pill">{getProfileMilestones(points).length}/{PROFILE_MILESTONES.length} reached</span></div>
        <div className="liba-profile-badge-grid">
          {PROFILE_MILESTONES.map(item=>{
            const earned=points>=item.points;
            return <article className={'liba-profile-badge '+(earned?'earned':'locked')} key={item.id}>
              <ProgressionBadge milestone={item} size="sm"/>
              <div><strong>{item.label}</strong><small>{earned?item.description:item.points.toLocaleString()+' points to unlock this identity tier.'}</small></div>
              {earned&&<span>Reached</span>}
            </article>;
          })}
        </div>
      </section>

      <section className="panel liba-profile-customization">
        <div className="liba-profile-section-head"><div><span className="section-label">EQUIPPED</span><h3>Your current setup</h3></div></div>
        <div className="liba-profile-cosmetic-list">
          <article><div className="liba-profile-cosmetic-art frame"><AvatarWithFrame row={avatarRow} size="row"/></div><div><span>FRAME</span><strong>{frameReward?.name??'Classic Frame'}</strong><small>{frameReward?.description??'Your default profile frame.'}</small></div></article>
          <article><div className="liba-profile-cosmetic-art theme"><span style={{background:themeReward?.accent||'var(--accent)'}}/></div><div><span>THEME</span><strong>{themeReward?.name??data.settings.theme}</strong><small>{themeReward?.description??'Your active Liba appearance.'}</small></div></article>
          <article><div className="liba-profile-cosmetic-art effect"><span>✦</span></div><div><span>FOCUS EFFECT</span><strong>{effectReward?.name??'Clean Focus'}</strong><small>{effectReward?.description??'Your active Focus visual effect.'}</small></div></article>
          <article><div className="liba-profile-cosmetic-art alarm"><span>{alarm.glyph}</span></div><div><span>FOCUS ALARM</span><strong>{alarm.name}</strong><small>{alarm.description}</small></div></article>
        </div>
        <p className="liba-profile-custom-note">Customization is managed in Vault. This page shows what is equipped right now.</p>
      </section>
    </div>

    <section className="liba-profile-account">
      <div className="liba-profile-account-head">
        <div><span className="section-label">ACCOUNT</span><h3>Sign-in & security</h3></div>
        {user&&<span className="liba-profile-provider-pill">{provider.label}</span>}
      </div>
      <div className="liba-profile-account-row">
        <div className="liba-profile-account-item"><span>ACCOUNT EMAIL</span><strong>{accountEmail}</strong><small>{user?'Your authenticated account identity.':'Data stays on this device.'}</small></div>
        <div className="liba-profile-account-item"><span>USERNAME</span><strong>{username?'@'+username:'Not set'}</strong><small>Your public Liba identity.</small></div>
        {user&&<div className="liba-profile-account-actions">
          <div className="liba-profile-security-copy"><strong>{securityAction}</strong><small>{securityDescription}</small></div>
          {provider.passwordManagedHere
            ? <button type="button" className="ghost-btn" onClick={()=>setPasswordOpen(true)}>{securityAction}</button>
            : provider.manageUrl
              ? <button type="button" className="ghost-btn" onClick={()=>setProviderSecurityOpen(true)}>Security details</button>
              : null}
          <button type="button" className="danger-btn inline" onClick={()=>void onSignOut()}>Sign out</button>
        </div>}
      </div>
    </section>

    {editorOpen&&user&&<ProfileEditDialog user={user} displayName={displayName} username={username} avatarUrl={avatarUrl} equippedFrame={data.settings.equippedFrame} onAvatarSaved={onAvatarSaved} onSaveDisplayName={onSaveDisplayName} onSaveUsername={onSaveUsername} onClose={()=>setEditorOpen(false)}/>}
    {passwordOpen&&user&&provider.passwordManagedHere&&<ChangePasswordDialog user={user} onClose={()=>setPasswordOpen(false)}/>}
    {providerSecurityOpen&&user&&!provider.passwordManagedHere&&provider.manageUrl&&<ProviderSecurityDialog provider={provider} onClose={()=>setProviderSecurityOpen(false)}/>}
  </div>;
}


function ProfileEditDialog({user,displayName,username,avatarUrl,equippedFrame,onAvatarSaved,onSaveDisplayName,onSaveUsername,onClose}:{
  user:User; displayName:string; username:string; avatarUrl:string; equippedFrame:string; onAvatarSaved:(url:string)=>void;
  onSaveDisplayName:(name:string)=>Promise<void>; onSaveUsername:(username:string)=>Promise<void>; onClose:()=>void;
}){
  const [name,setName]=useState(displayName);
  const [handle,setHandle]=useState(username);
  const [usernameState,setUsernameState]=useState<'idle'|'checking'|'available'|'taken'|'error'>('idle');
  const [usernameMessage,setUsernameMessage]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{setName(displayName);setHandle(username);},[displayName,username]);
  useEffect(()=>{
    const clean=handle.trim().toLowerCase();
    if(!clean||clean===username){setUsernameState('idle');setUsernameMessage('');return;}
    if(!/^[a-z0-9_]{3,20}$/.test(clean)){setUsernameState('error');setUsernameMessage('Use 3–20 lowercase letters, numbers, or underscores.');return;}
    setUsernameState('checking');setUsernameMessage('Checking availability…');
    const id=window.setTimeout(()=>{void isUsernameAvailable(clean).then(ok=>{setUsernameState(ok?'available':'taken');setUsernameMessage(ok?'Username available.':'That username is already taken.');}).catch(()=>{setUsernameState('error');setUsernameMessage('Could not check username availability.');});},320);
    return ()=>window.clearTimeout(id);
  },[handle,username]);
  const handleChanged=handle.trim().toLowerCase()!==username;
  const canSave=Boolean(name.trim())&&!busy&&usernameState!=='checking'&&usernameState!=='taken'&&usernameState!=='error'&&(!handleChanged||usernameState==='available');
  const submit=async()=>{
    const cleanName=name.trim().slice(0,28);
    const cleanHandle=handle.trim().toLowerCase();
    if(!cleanName){setUsernameMessage('Choose a display name first.');return;}
    if(!/^[a-z0-9_]{3,20}$/.test(cleanHandle)){setUsernameMessage('Choose a valid username.');return;}
    if(handleChanged&&usernameState!=='available'){setUsernameMessage('Choose an available username before saving.');return;}
    if(busy)return;
    setBusy(true);
    try{if(cleanName!==displayName)await onSaveDisplayName(cleanName);if(cleanHandle!==username)await onSaveUsername(cleanHandle);onClose();}catch(error){setUsernameState('error');setUsernameMessage(error instanceof Error?error.message:'Could not save your profile changes.');}finally{setBusy(false);}
  };
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="profile-edit-title">
    <section className="liba-profile-edit-card panel">
      <div className="panel-head"><div><span className="section-label">EDIT PROFILE</span><h3 id="profile-edit-title">Shape your Liba identity.</h3></div><button type="button" className="close-dialog-dismiss" onClick={onClose} aria-label="Close">×</button></div>
      <div className="liba-profile-edit-avatar"><AvatarWithFrame row={{user_id:user.id,display_name:name,total_points:0,created_at:user.created_at,avatar_url:avatarUrl||null,equipped_frame:equippedFrame}} size="profile"/></div>
      <div className="liba-profile-edit-copy"><p>Update your display name, username, or profile picture. The existing camera/device picker is reused here.</p></div>
      <div className="liba-profile-edit-grid">
        <label className="field"><span>Display name</span><input maxLength={28} value={name} onChange={e=>setName(e.target.value)} placeholder="Your display name"/></label>
        <label className="field"><span>Username</span><input maxLength={20} value={handle} onChange={e=>setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g,''))} placeholder="your_username"/></label>
      </div>
      {handleChanged&&<div className={'liba-profile-username-status '+usernameState}><i/>{usernameMessage}</div>}
      <AvatarPicker user={user} currentUrl={avatarUrl} onSaved={onAvatarSaved}/>
      <div className="liba-profile-edit-actions"><button type="button" className="ghost-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="button" className="primary-btn" onClick={()=>void submit()} disabled={!canSave}>{busy?'Saving…':'Save changes'}</button></div>
    </section>
  </div>;
}

function ProviderSecurityDialog({provider,onClose}:{provider:{label:string;manageUrl?:string;manageLabel?:string;securityDescription?:string};onClose:()=>void}){
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="provider-security-title">
    <section className="liba-profile-security-card panel">
      <div className="panel-head">
        <div><span className="section-label">ACCOUNT SECURITY</span><h3 id="provider-security-title">{provider.label} sign-in</h3></div>
        <button type="button" className="close-dialog-dismiss" onClick={onClose} aria-label="Close">×</button>
      </div>
      <div className="liba-profile-provider-dialog-copy">
        <div className="liba-profile-provider-dialog-icon">↗</div>
        <strong>{provider.securityDescription}</strong>
        <p>Liba Bilancia does not receive or store your {provider.label} password. To change that credential, use your provider's security controls.</p>
        <div className="liba-profile-edit-actions">
          <button type="button" className="ghost-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="primary-btn" onClick={()=>{ if(provider.manageUrl) void openUrl(provider.manageUrl); }}>{provider.manageLabel??'Open provider security'}</button>
        </div>
      </div>
    </section>
  </div>;
}


function ChangePasswordDialog({user,onClose}:{user:User;onClose:()=>void}){
  const [currentPassword,setCurrentPassword]=useState('');
  const [password,setPassword]=useState('');
  const [confirm,setConfirm]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [success,setSuccess]=useState(false);

  const submit=async()=>{
    if(busy)return;
    if(!currentPassword){setMessage('Enter your current password first.');return;}
    if(password.length<8){setMessage('Use a password with at least 8 characters.');return;}
    if(password!==confirm){setMessage('Your passwords do not match.');return;}
    setBusy(true);
    setMessage('');
    try{
      await changeEmailPassword(currentPassword,password,user.email ?? '');
      setPassword('');
      setConfirm('');
      setSuccess(true);
    }catch(error){
      setMessage(error instanceof Error?error.message:'Could not update your password right now.');
    }finally{
      setBusy(false);
    }
  };

  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="profile-password-title">
    <section className="liba-profile-security-card panel">
      <div className="panel-head">
        <div><span className="section-label">ACCOUNT SECURITY</span><h3 id="profile-password-title">Change your password</h3></div>
        <button type="button" className="close-dialog-dismiss" onClick={onClose} aria-label="Close">×</button>
      </div>
      {success
        ? <div className="liba-profile-password-success">
            <div className="liba-profile-password-success-icon">✓</div>
            <strong>Password updated</strong>
            <p>Your new password is active. You can close this window and continue using Liba Bilancia.</p>
            <button type="button" className="primary-btn" onClick={onClose}>Done</button>
          </div>
        : <>
            <p className="muted-copy">Verify your current password, then choose a new password. Liba Bilancia never stores your password locally.</p>
            <label className="field"><span>Current password</span><input autoFocus type="password" autoComplete="current-password" value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)} placeholder="Your current password" onKeyDown={e=>{if(e.key==='Enter')void submit()}} disabled={busy}/></label>
            <label className="field"><span>New password</span><input autoFocus type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters" onKeyDown={e=>{if(e.key==='Enter')void submit()}} disabled={busy}/></label>
            <label className="field"><span>Confirm new password</span><input type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)} placeholder="Enter it again" onKeyDown={e=>{if(e.key==='Enter')void submit()}} disabled={busy}/></label>
            {message&&<div className="login-error" role="alert">{message}</div>}
            <div className="liba-profile-edit-actions">
              <button type="button" className="ghost-btn" onClick={onClose} disabled={busy}>Cancel</button>
              <button type="button" className="primary-btn" onClick={()=>void submit()} disabled={busy}>{busy?'Updating…':'Update password'}</button>
            </div>
          </>}
    </section>
  </div>;
}


function SettingsPage({
  data,setData,user,appearance,onAppearanceChange,onCheckForUpdates,updateCheckBusy,profileShowOnlineStatus,onProfileOnlineStatusChange,onRestartWorkshop,onOpenProfile,settingsActiveSection,setSettingsActiveSection,
}:{
  data:TrackerData; setData:(data:TrackerData)=>void; user:User|null; appearance:AppearancePreference; onAppearanceChange:(value:AppearancePreference)=>void;
  onCheckForUpdates:()=>Promise<void>; updateCheckBusy:boolean; profileShowOnlineStatus:boolean; onProfileOnlineStatusChange:(enabled:boolean)=>Promise<void>; onRestartWorkshop:()=>void; onOpenProfile:()=>void; settingsActiveSection:string; setSettingsActiveSection:(section:string)=>void;
}){
  const [busy,setBusy]=useState(false);
  const [appVersion,setAppVersion]=useState('—');
  const [diagnosticNotice,setDiagnosticNotice]=useState('');
  const [dailyFocusTargetDraft,setDailyFocusTargetDraft]=useState(String(data.settings.dailyFocusTargetMinutes));
  useEffect(()=>setDailyFocusTargetDraft(String(data.settings.dailyFocusTargetMinutes)),[data.settings.dailyFocusTargetMinutes]);
  const [activeSection,setActiveSection]=useState(settingsActiveSection);
  const [expandedGroup,setExpandedGroup]=useState(settingsActiveSection==='profile'?'account':'general');
  useEffect(()=>{let alive=true;void getVersion().then(version=>{if(alive)setAppVersion(version)}).catch(()=>{});return()=>{alive=false}},[]);
  async function update(patch:Partial<AppSettings>){
    setBusy(true);
    try {
      const next = await saveSettings({...data.settings,...patch});
      setData(next);
      if (patch.dailyFocusTargetMinutes !== undefined && user) {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        try {
          const pending = readPendingDailyFocusTarget(user.id);
          if (pending) {
            const now = new Date();
            const todayKey = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
            if (pending.localDate === todayKey) {
              // Deliver the first offline edit before later edits so the first
              // explicit target change remains the day's locked threshold.
              await setDailyFocusRewardTarget(pending.target, pending.timezone);
            }
            clearPendingDailyFocusTarget(user.id);
          }
          await setDailyFocusRewardTarget(patch.dailyFocusTargetMinutes, timezone);
        } catch (error) {
          queuePendingDailyFocusTarget(user.id, patch.dailyFocusTargetMinutes, timezone);
          console.warn('Explicit daily Focus reward target could not sync yet:', error);
        }
      }
    } finally {
      setBusy(false);
    }
  }
  const groups=[
    {id:'general',label:'General',icon:'⚙️',items:[{id:'appearance',label:'Appearance',icon:'🎨'},{id:'workshop',label:'Guided tour',icon:'🧭'}]},
    {id:'account',label:'Account',icon:'👤',items:[{id:'profile',label:'Profile',icon:'✨'}]},
    {id:'focus',label:'Focus & Behaviour',icon:'🎯',items:[{id:'focus-rules',label:'Daily rules',icon:'⏱️'}]},
    {id:'notifications',label:'Notifications',icon:'🔔',items:[{id:'notification-preferences',label:'Preferences',icon:'💬'}]},
    {id:'privacy',label:'Privacy',icon:'🛡️',items:[{id:'privacy-presence',label:'Privacy & presence',icon:'👁️'}]},
    {id:'windows',label:'Windows & Integration',icon:'🖥️',items:[{id:'windows-app',label:'App behaviour',icon:'⚡'}]},
    {id:'diagnostics',label:'Diagnostics',icon:'🧰',items:[{id:'stability',label:'Stability & reports',icon:'🩺'}]},
  ];
  const activeItem=groups.flatMap(group=>group.items).find(item=>item.id===activeSection);
  const sectionTitle=activeItem?.label??'Appearance';
  const sectionDescriptions:Record<string,string>={
    appearance:'Make Liba Bilancia feel like your own workspace.',
    workshop:'A quick guided tour of the features around the app.',
    'focus-rules':'Set the daily boundaries that help you stay intentional.',
    'notification-preferences':'Choose when Liba Bilancia should get your attention.',
    'privacy-presence':'Choose what other members can see and understand how your private data is handled.',
    'windows-app':'Choose how Liba Bilancia behaves on this Windows device.',
    stability:'Tools that help investigate crashes and keep the app healthy.',
  };
  function selectItem(id:string){
    setActiveSection(id);
    setSettingsActiveSection(id);
    const parent=groups.find(group=>group.items.some(item=>item.id===id));
    if(parent)setExpandedGroup(parent.id);
  }
  return <div className="settings-control-room">
    <aside className="settings-navigation panel" aria-label="Settings navigation">
      <div className="settings-nav-heading"><span className="section-label">YOUR CONTROL ROOM</span><h2>Settings</h2><p>Make Liba work your way.</p></div>
      <nav className="settings-nav-groups">
        {groups.map(group=><div className="settings-nav-group" key={group.id}>
          <button type="button" className={'settings-nav-group-toggle '+(expandedGroup===group.id?'expanded':'')} aria-expanded={expandedGroup===group.id} onClick={()=>setExpandedGroup(current=>current===group.id?'':group.id)}>
            <span className="settings-nav-group-icon">{group.icon}</span><strong>{group.label}</strong><span className="settings-nav-chevron">{expandedGroup===group.id?'⌃':'⌄'}</span>
          </button>
          {expandedGroup===group.id&&<div className="settings-nav-items">
            {group.items.map(item=><button type="button" key={item.id} className={'settings-nav-item '+(activeSection===item.id?'active':'')} aria-current={activeSection===item.id?'page':undefined} onClick={()=>selectItem(item.id)}>
              <span>{item.icon}</span>{item.label}{item.id==='profile'&&<span className="settings-nav-external">↗</span>}
            </button>)}
          </div>}
        </div>)}
      </nav>
      <div className="settings-nav-footer"><span className="settings-nav-status-dot"/><div><strong>Liba Bilancia</strong><small>Personal wellbeing space</small></div></div>
    </aside>
    <section className="settings-content">
      <header className="settings-content-header"><div><span className="section-label">SETTINGS / {activeItem?.label.toUpperCase()}</span><h1>{sectionTitle}</h1><p>{sectionDescriptions[activeSection]}</p></div>{busy&&<span className="mini-pill">Saving…</span>}</header>
      {activeSection==='profile'&&<div className="settings-section-stack"><section className="panel"><div className="panel-head"><div><span className="section-label">ACCOUNT / PROFILE</span><h3>Your Liba Bilancia profile</h3></div><span className="settings-feature-emoji">✨</span></div><p className="muted-copy">Your profile is managed in one place, whether you open it from Settings or the shortcut in the top bar.</p><button type="button" className="primary-btn small" onClick={onOpenProfile}>Open profile</button></section></div>}
      {activeSection==='appearance'&&<div className="settings-section-stack">
        <section className="panel settings-feature-panel" data-onboarding-target="settings-appearance"><div className="panel-head"><div><span className="section-label">APPEARANCE STUDIO</span><h3>Choose your workspace look</h3></div><span className="settings-feature-emoji">🎨</span></div><p className="muted-copy">Pick a light or dark workspace, or let Liba Bilancia follow your Windows appearance.</p><div className="appearance-options" role="group" aria-label="App appearance">{([['light','Light'],['dark','Dark'],['system','System']] as [AppearancePreference,string][]).map(([value,label])=><button type="button" key={value} className={appearance===value?'selected':''} aria-pressed={appearance===value} onClick={()=>onAppearanceChange(value)}><span className={'appearance-swatch '+value}/><strong>{label}</strong><small>{value==='system'?'Follow Windows':value==='light'?'Bright surfaces':'Low-light surfaces'}</small></button>)}</div><p className="appearance-note">Reward themes still change accent colours and typography. Your appearance choice always controls the background and panels, so rewards will not force dark mode.</p></section>
      </div>}
      {activeSection==='workshop'&&<div className="settings-section-stack"><section className="panel settings-workshop-panel"><div className="panel-head"><div><span className="section-label">QUICK TOUR</span><h3>Find your way around Liba</h3></div><span className="settings-feature-emoji">🧭</span></div><p className="muted-copy">Walk through the real Liba Bilancia interface and see where the important controls live. You can skip it whenever you like.</p><div className="settings-action-row"><span className="mini-pill">15 steps</span><button type="button" className="primary-btn small" onClick={onRestartWorkshop}>Start workshop</button></div></section></div>}
      {activeSection==='focus-rules'&&<div className="settings-section-stack"><section className="panel"><div className="panel-head"><div><span className="section-label">DAILY BOUNDARIES</span><h3>Shape your Focus routine</h3></div><span className="settings-feature-emoji">🎯</span></div><label className="field"><span>Distraction limit (minutes)</span><input type="number" min="1" value={data.settings.dailyDistractionLimitMinutes} onChange={e=>void update({dailyDistractionLimitMinutes:Math.max(1,Math.floor(Number(e.target.value)||1))})}/></label><div className="daily-target-settings-block"><div className="daily-target-settings-copy"><span className="section-label">DAILY TARGET</span><h4>How much Focus do you want today?</h4><p>Choose a target that feels right for today. Your first target change each day sets that day's reward threshold. If you leave it unchanged, your current target is used. Later changes won't reset the reward threshold.</p></div><div className="daily-target-presets">{DAILY_TARGET_PRESETS.map(value=><button type="button" key={value} className={data.settings.dailyFocusTargetMinutes===value?'selected':''} onClick={()=>void update({dailyFocusTargetMinutes:value})}>{value<60?value+'m':value/60+'h'}</button>)}</div><label className="field"><span>Custom target (minutes)</span><input type="number" min="5" max="600" step="5" value={dailyFocusTargetDraft} onChange={e=>setDailyFocusTargetDraft(e.target.value)} onBlur={()=>{const value=Number(dailyFocusTargetDraft);if(Number.isFinite(value))void update({dailyFocusTargetMinutes:Math.min(600,Math.max(5,Math.floor(value||5)))})}}/></label></div><label className="field"><span>Idle threshold (seconds)</span><input type="number" min="15" value={data.settings.idleThresholdSeconds} onChange={e=>void update({idleThresholdSeconds:Math.max(15,Math.floor(Number(e.target.value)||15))})}/></label><div className="setting-toggle"><div><strong>Deep Focus auto-block</strong><small>Enforce your Focus blocklist when Deep Focus starts.</small></div><button type="button" aria-pressed={data.settings.deepFocusAutoBlock} className={'toggle '+(data.settings.deepFocusAutoBlock?'on':'')} onClick={()=>void update({deepFocusAutoBlock:!data.settings.deepFocusAutoBlock})}><span/></button></div></section></div>}
      {activeSection==='notification-preferences'&&<div className="settings-section-stack"><section className="panel"><div className="panel-head"><div><span className="section-label">STAY IN THE LOOP</span><h3>Choose your reminders</h3></div><span className="settings-feature-emoji">🔔</span></div><div className="setting-toggle"><div><strong>Notifications</strong><small>Allow Liba Bilancia nudges and important alerts.</small></div><button type="button" aria-pressed={data.settings.notificationsEnabled} className={'toggle '+(data.settings.notificationsEnabled?'on':'')} onClick={()=>void update({notificationsEnabled:!data.settings.notificationsEnabled})}><span/></button></div><div className="setting-toggle"><div><strong>Motivational nudges</strong><small>Occasional firm reminders when distraction runs long.</small></div><button type="button" aria-pressed={data.settings.motivationalNudges} className={'toggle '+(data.settings.motivationalNudges?'on':'')} onClick={()=>void update({motivationalNudges:!data.settings.motivationalNudges})}><span/></button></div></section></div>}
      {activeSection==='privacy-presence'&&<div className="settings-section-stack"><section className="panel"><div className="panel-head"><div><span className="section-label">PRIVACY & PRESENCE</span><h3>Control your visibility</h3></div><span className="settings-feature-emoji">🛡️</span></div><div className="setting-toggle"><div><strong>Show online status</strong><small>Let other Liba Bilancia members see when you are active.</small></div><button type="button" aria-pressed={profileShowOnlineStatus} className={'toggle '+(profileShowOnlineStatus?'on':'')} onClick={()=>void onProfileOnlineStatusChange(!profileShowOnlineStatus)}><span/></button></div><div className="privacy-setting-note"><span>Private journal</span><small>Your journal entries remain encrypted locally and are not part of your public profile.</small></div></section></div>}
      {activeSection==='windows-app'&&<div className="settings-section-stack"><section className="panel"><div className="panel-head"><div><span className="section-label">WINDOWS & APPLICATION</span><h3>How Liba runs on this PC</h3></div><span className="settings-feature-emoji">🖥️</span></div><div className="setting-toggle"><div><strong>Start with Windows</strong><small>Launch the tracker when you sign in.</small></div><button type="button" aria-pressed={data.settings.autostartEnabled} className={'toggle '+(data.settings.autostartEnabled?'on':'')} onClick={()=>void update({autostartEnabled:!data.settings.autostartEnabled})}><span/></button></div><div className="setting-toggle"><div><strong>Ask before closing</strong><small>Offer to keep Liba Bilancia running quietly in the tray.</small></div><button type="button" aria-pressed={data.settings.closeToTray} className={'toggle '+(data.settings.closeToTray?'on':'')} onClick={()=>void update({closeToTray:!data.settings.closeToTray})}><span/></button></div><div className="setting-toggle version-row"><div><strong>Current version</strong><small>Liba Bilancia installed on this device.</small></div><span className="version-badge">v{appVersion}</span></div><div className="setting-toggle updates-row"><div><strong>Updates</strong><small>Check GitHub for a newer Liba Bilancia release.</small></div><button type="button" className="ghost-btn" onClick={()=>void onCheckForUpdates()} disabled={updateCheckBusy}>{updateCheckBusy?'Checking…':'Check for updates'}</button></div><div className="settings-danger-zone"><strong>Local data</strong><p>These actions affect data stored on this device.</p><button type="button" className="danger-btn" onClick={async()=>{if(window.confirm('Delete all local Liba Bilancia activity?'))setData(await deleteLocalData())}}>Delete local activity</button><button type="button" className="ghost-btn full" onClick={async()=>{await navigator.clipboard.writeText(await exportLocalData())}}>Copy privacy export JSON</button></div></section></div>}
      {activeSection==='stability'&&<div className="settings-section-stack"><section className="panel"><div className="panel-head"><div><span className="section-label">DIAGNOSTICS</span><h3>Stability & crash reports</h3></div><span className="mini-pill">Local only</span></div><p className="muted-copy">Technical errors are recorded locally so repeated crashes can be investigated. Reports do not include your journal entries, activity history, passwords, or private messages.</p><div className="settings-action-row"><button type="button" className="primary-btn small" onClick={async()=>{try{const report=await getDiagnosticReport();await navigator.clipboard.writeText(report.text);setDiagnosticNotice(report.previousCrashDetected?'Diagnostic report copied. A previous crash was detected.':'Diagnostic report copied.');}catch(error){console.error(error);setDiagnosticNotice('Could not copy the diagnostic report.');}}}>Copy diagnostic report</button><button type="button" className="ghost-btn small" onClick={()=>{void clearDiagnostics();setDiagnosticNotice('Local diagnostics cleared.');}}>Clear reports</button></div>{diagnosticNotice&&<small className="settings-diagnostic-notice" role="status">{diagnosticNotice}</small>}</section><FeedbackHub user={user}/></div>}
    </section>
  </div>;
}


type JournalMood = 'Reflecting' | 'Grateful' | 'Focused' | 'Stressed' | 'Hopeful' | 'Calm' | 'Happy' | 'Inspired' | 'Tired' | 'Frustrated' | 'Low' | 'Loved' | 'Other';
const JOURNAL_MOODS: Array<{id:JournalMood; label:string; emoji:string}> = [
  {id:'Reflecting', label:'Reflecting', emoji:'🪞'},
  {id:'Grateful', label:'Grateful', emoji:'🙏'},
  {id:'Focused', label:'Focused', emoji:'🎯'},
  {id:'Stressed', label:'Stressed', emoji:'😵‍💫'},
  {id:'Hopeful', label:'Hopeful', emoji:'🌱'},
  {id:'Calm', label:'Calm', emoji:'😌'},
  {id:'Happy', label:'Happy', emoji:'😊'},
  {id:'Inspired', label:'Inspired', emoji:'✨'},
  {id:'Tired', label:'Tired', emoji:'😴'},
  {id:'Frustrated', label:'Frustrated', emoji:'😤'},
  {id:'Low', label:'Low', emoji:'🌧️'},
  {id:'Loved', label:'Loved', emoji:'❤️'},
  {id:'Other', label:'Other', emoji:'💭'}
];
function journalMoodMeta(mood: JournalMood) { return JOURNAL_MOODS.find(item=>item.id===mood) ?? JOURNAL_MOODS[JOURNAL_MOODS.length-1]; }
type JournalEntry = {
  id: string;
  title: string;
  body: string;
  mood: JournalMood;
  createdAt: string;
  updatedAt: string;
};
type JournalEnvelope = {
  version: 1;
  algorithm: 'PBKDF2-SHA256+A256GCM';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
  updatedAt: string;
};
type JournalLoadResult = { vault: JournalEnvelope | null; invalid: boolean };

const JOURNAL_KDF_ITERATIONS = 310000;
type JournalUnlockGuard = {failedAttempts:number; lockedUntil:number};
const JOURNAL_LOCKOUT_MS = 60 * 60 * 1000;
function journalUnlockGuardKey(storageKey:string){return storageKey+'::unlock-guard-v1';}
function readJournalUnlockGuard(key:string):JournalUnlockGuard{
  try{
    const value=JSON.parse(localStorage.getItem(key)||'{}') as Partial<JournalUnlockGuard>;
    const lockedUntil=typeof value.lockedUntil==='number'&&Number.isFinite(value.lockedUntil)&&value.lockedUntil>Date.now()?value.lockedUntil:0;
    const failedAttempts=typeof value.failedAttempts==='number'&&Number.isFinite(value.failedAttempts)?Math.max(0,Math.min(3,Math.floor(value.failedAttempts))):0;
    return {failedAttempts:lockedUntil?failedAttempts:failedAttempts===3?0:failedAttempts,lockedUntil};
  }catch{return {failedAttempts:0,lockedUntil:0};}
}
function saveJournalUnlockGuard(key:string,value:JournalUnlockGuard){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}
function formatJournalLockRemaining(ms:number){
  const totalSeconds=Math.max(0,Math.ceil(ms/1000));
  return String(Math.floor(totalSeconds/60)).padStart(2,'0')+':'+String(totalSeconds%60).padStart(2,'0');
}

function readJournalEnvelope(storageKey: string): JournalLoadResult {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { vault: null, invalid: false };
    const value = JSON.parse(raw) as Partial<JournalEnvelope>;
    if (value.version !== 1 || value.algorithm !== 'PBKDF2-SHA256+A256GCM' ||
        typeof value.salt !== 'string' || typeof value.iv !== 'string' ||
        typeof value.ciphertext !== 'string' || typeof value.iterations !== 'number') {
      return { vault: null, invalid: true };
    }
    return { vault: value as JournalEnvelope, invalid: false };
  } catch {
    return { vault: null, invalid: true };
  }
}

function journalBytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function journalBase64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveJournalKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  if (!globalThis.crypto?.subtle) throw new Error('This device does not support the secure encryption needed by Journal.');
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase) as unknown as BufferSource,
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function encryptJournalEntries(entries: JournalEntry[], key: CryptoKey, salt: Uint8Array, iterations: number): Promise<JournalEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(entries));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    plaintext as unknown as BufferSource,
  );
  return {
    version: 1,
    algorithm: 'PBKDF2-SHA256+A256GCM',
    iterations,
    salt: journalBytesToBase64(salt),
    iv: journalBytesToBase64(iv),
    ciphertext: journalBytesToBase64(new Uint8Array(ciphertext)),
    updatedAt: new Date().toISOString(),
  };
}

async function decryptJournalEntries(vault: JournalEnvelope, key: CryptoKey): Promise<JournalEntry[]> {
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: journalBase64ToBytes(vault.iv) as unknown as BufferSource },
    key,
    journalBase64ToBytes(vault.ciphertext) as unknown as BufferSource,
  );
  const value = JSON.parse(new TextDecoder().decode(plaintext)) as unknown;
  if (!Array.isArray(value)) throw new Error('The saved journal format is invalid.');
  return value as JournalEntry[];
}

type JournalCosmeticKind = 'cover' | 'background' | 'font';
type JournalCosmetic = { id:string; kind:JournalCosmeticKind; name:string; description:string; price:number };
type JournalCosmeticsState = { cover:string; background:string; font:string; owned:string[] };
const JOURNAL_COSMETICS_KEY = 'liba-bilancia-journal-cosmetics-v1';
const JOURNAL_COSMETICS: JournalCosmetic[] = [
  {id:'cover-classic',kind:'cover',name:'Classic',description:'Clean, quiet, and always in style.',price:0},
  {id:'cover-midnight',kind:'cover',name:'Midnight',description:'A darker cover for late-night thoughts.',price:90},
  {id:'cover-linen',kind:'cover',name:'Linen',description:'Soft paper texture with a calm feel.',price:120},
  {id:'cover-dusk',kind:'cover',name:'Dusk',description:'A subtle evening tone with a little character.',price:150},
  {id:'cover-atlas',kind:'cover',name:'Atlas',description:'A structured editorial look for big ideas.',price:220},
  {id:'cover-aurora',kind:'cover',name:'Aurora Nights',description:'A luminous northern-light glow for your late-night pages.',price:340},
  {id:'cover-celestial',kind:'cover',name:'Celestial',description:'A deep-space cover dusted with a quiet constellation shimmer.',price:420},
  {id:'cover-velvet',kind:'cover',name:'Velvet Bloom',description:'Plum velvet tones with a soft rose-gold glow.',price:380},
  {id:'background-clean',kind:'background',name:'Clean',description:'The original journal surface.',price:0},
  {id:'background-paper',kind:'background',name:'Paper',description:'A warm paper texture without the noise.',price:80},
  {id:'background-ruled',kind:'background',name:'Ruled',description:'Soft writing lines to keep thoughts tidy.',price:110},
  {id:'background-grid',kind:'background',name:'Grid',description:'A subtle planning grid for structured notes.',price:140},
  {id:'background-night',kind:'background',name:'Night',description:'A low-light writing surface for evening use.',price:180},
  {id:'background-aurora',kind:'background',name:'Aurora Glass',description:'A cool glassy page with an aurora wash around the edges.',price:300},
  {id:'background-starlight',kind:'background',name:'Starlight',description:'A midnight page with tiny luminous guide points.',price:320},
  {id:'background-rose',kind:'background',name:'Rose Atelier',description:'Warm blush paper with a soft editorial finish.',price:280},
  {id:'background-sunset',kind:'background',name:'Sunset Wash',description:'A warm peach-and-amber page for bright reflections.',price:300},
  {id:'background-ocean',kind:'background',name:'Ocean Depths',description:'A cool blue writing surface with a quiet tidal glow.',price:320},
  {id:'background-meadow',kind:'background',name:'Meadow',description:'A soft botanical green page with gentle organic tones.',price:300},
  {id:'background-parchment',kind:'background',name:'Antique Parchment',description:'A richly warmed, bookish paper surface.',price:340},
  {id:'background-lavender',kind:'background',name:'Lavender Haze',description:'A dreamy lilac page with a calm violet wash.',price:340},
  {id:'font-system',kind:'font',name:'System',description:'Clean, crisp and quietly modern.',price:0},
  {id:'font-serif',kind:'font',name:'Palatino',description:'An elegant book serif with open, graceful shapes.',price:100},
  {id:'font-rounded',kind:'font',name:'Trebuchet',description:'A friendly humanist sans with a warm personality.',price:140},
  {id:'font-mono',kind:'font',name:'Consolas',description:'A precise developer-style typeface for clean logs.',price:120},
  {id:'font-writer',kind:'font',name:'Segoe Script',description:'A flowing handwritten look for personal reflections.',price:220},
  {id:'font-editorial',kind:'font',name:'Cambria',description:'A polished editorial serif with confident structure.',price:240},
  {id:'font-notebook',kind:'font',name:'Comic Notebook',description:'A casual handwritten-style face with playful character.',price:260},
  {id:'font-garamond',kind:'font',name:'Garamond',description:'A timeless literary face with delicate contrast.',price:320},
  {id:'font-handwritten',kind:'font',name:'Pen & Ink',description:'A softer script-inspired look for expressive pages.',price:360},
  {id:'font-typewriter',kind:'font',name:'Courier Prime',description:'A vintage typewriter rhythm with unmistakable spacing.',price:300},
  {id:'font-bodoni',kind:'font',name:'Bodoni Luxe',description:'High-contrast fashion-editorial lettering.',price:420},
  {id:'font-calligraphy',kind:'font',name:'Calligraphy',description:'A flowing script for beautifully personal entries.',price:440},
  {id:'font-modernist',kind:'font',name:'Modernist',description:'Geometric, minimal and gallery-clean.',price:380},
  {id:'font-classic',kind:'font',name:'Book Antiqua',description:'A warm old-world book face with soft character.',price:360},
  {id:'font-grotesk',kind:'font',name:'Grotesk',description:'A bold, contemporary magazine-style sans.',price:380},
];
const JOURNAL_FONT_PREVIEW_STACKS: Record<string,string> = {
  'font-system':'"Segoe UI",Arial,sans-serif',
  'font-serif':'"Palatino Linotype",Palatino,Georgia,serif',
  'font-rounded':'"Trebuchet MS",Arial,sans-serif',
  'font-mono':'Consolas,"Courier New",monospace',
  'font-writer':'"Segoe Script","Segoe Print",cursive',
  'font-editorial':'Cambria,Georgia,serif',
  'font-notebook':'"Comic Sans MS","Segoe Print",cursive',
  'font-garamond':'Garamond,"Palatino Linotype",Georgia,serif',
  'font-handwritten':'"Segoe Print","Bradley Hand",cursive',
  'font-typewriter':'"Courier New",Consolas,monospace',
  'font-bodoni':'"Bodoni MT",Didot,"Times New Roman",serif',
  'font-calligraphy':'"Segoe Script","Brush Script MT",cursive',
  'font-modernist':'"Century Gothic","Arial",sans-serif',
  'font-classic':'"Book Antiqua","Palatino Linotype",serif',
  'font-grotesk':'"Franklin Gothic Medium","Arial",sans-serif',
};
const JOURNAL_COSMETIC_DEFAULTS: JournalCosmeticsState = {cover:'cover-classic',background:'background-clean',font:'font-system',owned:['cover-classic','background-clean','font-system']};
function journalCosmeticsStorageKey(userId:string){return `${JOURNAL_COSMETICS_KEY}:${userId}`;}
function readJournalCosmetics(userId:string):JournalCosmeticsState{
  try{
    const parsed=JSON.parse(localStorage.getItem(journalCosmeticsStorageKey(userId))||'{}') as Partial<JournalCosmeticsState>;
    const owned=Array.from(new Set([...JOURNAL_COSMETIC_DEFAULTS.owned,...(Array.isArray(parsed.owned)?parsed.owned.filter((id):id is string=>typeof id==='string'):[])]));
    return {
      cover:typeof parsed.cover==='string'&&JOURNAL_COSMETICS.some(i=>i.id===parsed.cover&&i.kind==='cover')?parsed.cover:JOURNAL_COSMETIC_DEFAULTS.cover,
      background:typeof parsed.background==='string'&&JOURNAL_COSMETICS.some(i=>i.id===parsed.background&&i.kind==='background')?parsed.background:JOURNAL_COSMETIC_DEFAULTS.background,
      font:typeof parsed.font==='string'&&JOURNAL_COSMETICS.some(i=>i.id===parsed.font&&i.kind==='font')?parsed.font:JOURNAL_COSMETIC_DEFAULTS.font,
      owned
    };
  }catch{return JOURNAL_COSMETIC_DEFAULTS;}
}
function saveJournalCosmetics(userId:string,value:JournalCosmeticsState){try{localStorage.setItem(journalCosmeticsStorageKey(userId),JSON.stringify(value));}catch{}}

function JournalPage({ userId, data, setData, onSpend }: { userId:string; data:TrackerData; setData:(value:TrackerData|null)=>void; onSpend:(amount:number,sourceType:string,sourceId:string)=>Promise<TrackerData> }) {
  const storageKey = `liba-bilancia-journal-v1:${userId}`;
  const [initialLoad] = useState<JournalLoadResult>(() => readJournalEnvelope(storageKey));
  const [vault, setVault] = useState<JournalEnvelope | null>(initialLoad.vault);
  const [vaultLoadError, setVaultLoadError] = useState(initialLoad.invalid ? 'The saved journal file could not be read. You can keep the data and try again, or delete this local vault to start fresh.' : '');
  const [journalKey, setJournalKey] = useState<CryptoKey | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const unlockGuardKey=journalUnlockGuardKey(storageKey);
  const [unlockGuard,setUnlockGuard]=useState<JournalUnlockGuard>(()=>readJournalUnlockGuard(unlockGuardKey));
  const [lockoutClock,setLockoutClock]=useState(()=>Date.now());
  const unlockLockRemaining=Math.max(0,unlockGuard.lockedUntil-lockoutClock);
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftMood, setDraftMood] = useState<JournalMood>('Reflecting');
  const [cosmetics,setCosmetics]=useState<JournalCosmeticsState>(()=>readJournalCosmetics(userId));
  const [customizerOpen,setCustomizerOpen]=useState(false);
  const [customizerTab,setCustomizerTab]=useState<JournalCosmeticKind>('cover');
  const [cosmeticPreviewId,setCosmeticPreviewId]=useState<string|null>(null);
  const [cosmeticBusy,setCosmeticBusy]=useState(false);
  useEffect(()=>{setCosmetics(readJournalCosmetics(userId));setCosmeticPreviewId(null);},[userId]);
  useEffect(()=>{
    const handleCosmeticsUpdated=(event:Event)=>{
      const detail=(event as CustomEvent<{userId?:string}>).detail;
      if(detail?.userId===userId){setCosmetics(readJournalCosmetics(userId));setCosmeticPreviewId(null);}
    };
    window.addEventListener('journal-cosmetics-updated',handleCosmeticsUpdated);
    return()=>window.removeEventListener('journal-cosmetics-updated',handleCosmeticsUpdated);
  },[userId]);
  useEffect(()=>{if(!unlockGuard.lockedUntil)return;const timer=window.setInterval(()=>{const now=Date.now();setLockoutClock(now);if(now>=unlockGuard.lockedUntil)window.clearInterval(timer);},1000);return()=>window.clearInterval(timer);},[unlockGuard.lockedUntil]);


  const effectiveCosmetics=useMemo(()=>{const next={...cosmetics};const preview=cosmeticPreviewId?JOURNAL_COSMETICS.find(i=>i.id===cosmeticPreviewId):null;if(preview){if(preview.kind==='cover')next.cover=preview.id;if(preview.kind==='background')next.background=preview.id;if(preview.kind==='font')next.font=preview.id;}return next;},[cosmetics,cosmeticPreviewId]);
  const cosmeticGroups=JOURNAL_COSMETICS.filter(i=>i.kind===customizerTab);
  const ownedCosmetics=new Set(cosmetics.owned);
  function persistCosmetics(next:JournalCosmeticsState){setCosmetics(next);saveJournalCosmetics(userId,next);}
  function equipJournalCosmetic(item:JournalCosmetic){if(!ownedCosmetics.has(item.id)&&item.price>0)return;const next={...cosmetics};if(item.kind==='cover')next.cover=item.id;if(item.kind==='background')next.background=item.id;if(item.kind==='font')next.font=item.id;persistCosmetics(next);setCosmeticPreviewId(null);setNotice(`${item.name} is now equipped in your journal.`);setError('');}
  async function unlockJournalCosmetic(item:JournalCosmetic){
    if(ownedCosmetics.has(item.id)||item.price===0){equipJournalCosmetic(item);return;}
    if(data.settings.coins<item.price){setError(`You need ${item.price-data.settings.coins} more Balance Coins to unlock ${item.name}.`);setNotice('');return;}
    if(cosmeticBusy)return;
    setCosmeticBusy(true);setError('');setNotice('');
    try{
      const nextData=await onSpend(item.price,'journal_cosmetic_purchase',item.id);
      const nextCosmetics={...cosmetics,owned:Array.from(new Set([...cosmetics.owned,item.id]))};
      if(item.kind==='cover')nextCosmetics.cover=item.id;if(item.kind==='background')nextCosmetics.background=item.id;if(item.kind==='font')nextCosmetics.font=item.id;
      localStorage.setItem(journalCosmeticsStorageKey(userId),JSON.stringify(nextCosmetics));
      if(!readJournalCosmetics(userId).owned.includes(item.id))throw new Error('The Journal cosmetic could not be saved locally. Your purchase remains queued for a safe retry.');
      setCosmetics(nextCosmetics);
      window.dispatchEvent(new CustomEvent('journal-cosmetics-updated',{detail:{userId}}));
      setData(nextData);setCosmeticPreviewId(null);setNotice(`${item.name} unlocked for ${item.price.toLocaleString()} Balance Coins.`);
    }catch(err){setError(err instanceof Error?err.message:'Could not unlock that journal cosmetic.');}
    finally{setCosmeticBusy(false);}
  }

  const visibleEntries = entries
    .slice()
    .filter(entry => !search.trim() || `${entry.title} ${entry.body} ${entry.mood}`.toLowerCase().includes(search.trim().toLowerCase()));
  const selectedEntry = editingId ? entries.find(entry => entry.id === editingId) ?? null : null;

  function clearDraft() {
    setEditingId(null);
    setCreating(false);
    setDraftTitle('');
    setDraftBody('');
    setDraftMood('Reflecting');
  }

  async function createVault() {
    setError(''); setNotice('');
    if (passphrase.length < 10) { setError('Use a journal passphrase with at least 10 characters. A memorable sentence works well.'); return; }
    if (passphrase !== confirmPassphrase) { setError('The two passphrases do not match.'); return; }
    setBusy(true);
    try {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await deriveJournalKey(passphrase, salt, JOURNAL_KDF_ITERATIONS);
      const envelope = await encryptJournalEntries([], key, salt, JOURNAL_KDF_ITERATIONS);
      localStorage.setItem(storageKey, JSON.stringify(envelope));
      try{localStorage.removeItem(unlockGuardKey);}catch{} setUnlockGuard({failedAttempts:0,lockedUntil:0});
      setVault(envelope); setJournalKey(key); setEntries([]); setUnlocked(true);
      setPassphrase(''); setConfirmPassphrase(''); setVaultLoadError('');
      setNotice('Your private journal is ready on this device.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create your encrypted journal.');
    } finally { setBusy(false); }
  }

  async function unlockVault() {
    setError(''); setNotice('');
    if (!vault) return;
    const currentGuard=readJournalUnlockGuard(unlockGuardKey);
    const remaining=currentGuard.lockedUntil-Date.now();
    if (remaining>0) { setUnlockGuard(currentGuard); setError('Journal temporarily locked. Try again in '+formatJournalLockRemaining(remaining)+'.'); return; }
    if (currentGuard.lockedUntil) { try{localStorage.removeItem(unlockGuardKey);}catch{} setUnlockGuard({failedAttempts:0,lockedUntil:0}); }
    if (!passphrase) { setError('Enter your journal passphrase.'); return; }
    setBusy(true);
    try {
      const salt = journalBase64ToBytes(vault.salt);
      const key = await deriveJournalKey(passphrase, salt, vault.iterations || JOURNAL_KDF_ITERATIONS);
      const decrypted = await decryptJournalEntries(vault, key);
      try{localStorage.removeItem(unlockGuardKey);}catch{}
      setUnlockGuard({failedAttempts:0,lockedUntil:0});
      setJournalKey(key); setEntries(decrypted); setUnlocked(true); setPassphrase(''); setVaultLoadError('');
    } catch {
      const failedAttempts=currentGuard.failedAttempts+1;
      if(failedAttempts>=3){
        const nextGuard={failedAttempts:3,lockedUntil:Date.now()+JOURNAL_LOCKOUT_MS};
        saveJournalUnlockGuard(unlockGuardKey,nextGuard);setUnlockGuard(nextGuard);setLockoutClock(Date.now());
        setError('Incorrect passphrase. The journal is locked for 1 hour after 3 incorrect attempts.');
      }else{
        const nextGuard={failedAttempts,lockedUntil:0};
        saveJournalUnlockGuard(unlockGuardKey,nextGuard);setUnlockGuard(nextGuard);
        setError('Incorrect passphrase. '+(3-failedAttempts)+' attempts remaining.');
      }
    } finally { setBusy(false); }
  }

  async function persistEntries(nextEntries: JournalEntry[]) {
    if (!journalKey || !vault) throw new Error('Unlock your journal again before saving.');
    const salt = journalBase64ToBytes(vault.salt);
    const nextVault = await encryptJournalEntries(nextEntries, journalKey, salt, vault.iterations || JOURNAL_KDF_ITERATIONS);
    localStorage.setItem(storageKey, JSON.stringify(nextVault));
    setVault(nextVault);
    setEntries(nextEntries);
  }

  function startNewEntry() {
    setError(''); setNotice(''); setEditingId(null); setCreating(true);
    setDraftTitle(''); setDraftBody(''); setDraftMood('Reflecting');
  }

  function openEntry(entry: JournalEntry) {
    setError(''); setNotice(''); setCreating(false); setEditingId(entry.id);
    setDraftTitle(entry.title); setDraftBody(entry.body); setDraftMood(entry.mood);
  }

  async function saveEntry() {
    const body = draftBody.trim();
    if (!body) { setError('Write something in your entry before saving.'); return; }
    if (!journalKey || !vault) { setError('Unlock your journal before saving.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const now = new Date().toISOString();
      const existing = editingId ? entries.find(entry => entry.id === editingId) : undefined;
      const entry: JournalEntry = {
        id: existing?.id ?? (crypto.randomUUID?.() || `entry-${Date.now()}-${Math.random().toString(16).slice(2)}`),
        title: draftTitle.trim().slice(0, 90) || 'Untitled entry',
        body,
        mood: draftMood,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      const nextEntries = existing ? entries.map(item => item.id === entry.id ? entry : item) : [entry, ...entries];
      await persistEntries(nextEntries);
      setEditingId(entry.id); setCreating(false); setNotice('Entry encrypted and saved on this device.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this journal entry.');
    } finally { setBusy(false); }
  }

  async function deleteEntry() {
    if (!editingId || !journalKey || !vault) return;
    if (!window.confirm('Delete this journal entry permanently from this device?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await persistEntries(entries.filter(entry => entry.id !== editingId));
      clearDraft(); setNotice('Journal entry deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete this entry.');
    } finally { setBusy(false); }
  }

  function lockJournal() {
    setCosmeticPreviewId(null);
    setUnlocked(false); setJournalKey(null); setEntries([]); setPassphrase(''); setConfirmPassphrase('');
    clearDraft(); setSearch(''); setError(''); setNotice('Journal locked.');
  }

  function deleteVault() {
    if (!window.confirm('This permanently deletes every encrypted journal entry on this device. This cannot be undone. Continue?')) return;
    try { localStorage.removeItem(storageKey); localStorage.removeItem(unlockGuardKey); } catch { /* handled by resetting this view */ }
    setVault(null); setJournalKey(null); setEntries([]); setUnlocked(false); setPassphrase(''); setConfirmPassphrase(''); setUnlockGuard({failedAttempts:0,lockedUntil:0});
    clearDraft(); setVaultLoadError(''); setError(''); setNotice('The local journal vault was deleted.');
  }

  const dateLabel = (value: string) => new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

  if (!unlocked) {
    return <div className="journal-page">
      <section className="journal-lock-card panel" data-journal-cover={effectiveCosmetics.cover}>
        <div className="journal-lock-icon" aria-hidden="true">🔐</div>
        <span className="section-label">PRIVATE JOURNAL</span>
        <h2>{vault ? 'Welcome back to your journal.' : 'A space that stays yours.'}</h2>
        <p className="journal-lock-copy">Your entries are encrypted on this device before they are saved. They are not uploaded to Supabase or included in leaderboard data.</p>
        {vaultLoadError && <div className="journal-message error">{vaultLoadError}</div>}
        {error&&<div className="journal-message error" role="alert">{error}</div>}
        {vault&&unlockLockRemaining>0&&<div className="journal-lockout" role="status"><strong>Journal temporarily locked</strong><span>Too many incorrect passphrases. Try again in {formatJournalLockRemaining(unlockLockRemaining)}.</span></div>}
        <div className="journal-lock-form">
          <label className="field"><span>{vault ? 'Journal passphrase' : 'Create a journal passphrase'}</span><input type="password" value={passphrase} onChange={e=>setPassphrase(e.target.value)} autoComplete={vault ? 'current-password' : 'new-password'} disabled={Boolean(vault&&unlockLockRemaining>0)} onKeyDown={e=>{if(e.key==='Enter'&&!busy)void (vault?unlockVault():createVault())}} placeholder="At least 10 characters"/></label>
          {!vault && <label className="field"><span>Confirm passphrase</span><input type="password" value={confirmPassphrase} onChange={e=>setConfirmPassphrase(e.target.value)} autoComplete="new-password" onKeyDown={e=>{if(e.key==='Enter'&&!busy)void createVault()}} placeholder="Enter it again"/></label>}
          <button className="primary-btn" type="button" disabled={busy||Boolean(vaultLoadError)||!passphrase||(!vault&&!confirmPassphrase)||unlockLockRemaining>0} onClick={()=>void (vault?unlockVault():createVault())}>{busy ? 'Please wait…' : vault ? 'Unlock journal' : 'Create private journal'}</button>
        </div>
        <div className="journal-security-note"><strong>Important:</strong> Your passphrase is never stored. If you forget it, the encrypted entries cannot be recovered. Keep it somewhere safe. This journal is local to this Windows user profile and does not sync to other devices.</div>
        {(vault || vaultLoadError) && <button type="button" className="journal-reset-link" disabled={unlockLockRemaining>0} onClick={deleteVault}>Delete this encrypted journal and start over</button>}
      </section>
    </div>;
  }

  return <div className="journal-page">
    <section className="journal-hero panel" data-onboarding-target="journal" data-journal-cover={effectiveCosmetics.cover} data-journal-background={effectiveCosmetics.background} data-journal-font={effectiveCosmetics.font}>
      <div className="journal-hero-copy"><span className="section-label">PRIVATE JOURNAL</span><h2>Your space. Your thoughts.</h2><p>Write things down, reflect on your day, and keep the entries private to this device.</p>
        <div className="journal-style-summary"><span>{JOURNAL_COSMETICS.find(i=>i.id===effectiveCosmetics.cover)?.name} cover</span><i>·</i><span>{JOURNAL_COSMETICS.find(i=>i.id===effectiveCosmetics.background)?.name} page</span><i>·</i><span>{JOURNAL_COSMETICS.find(i=>i.id===effectiveCosmetics.font)?.name} type</span>{cosmeticPreviewId&&<em>Previewing</em>}</div>
      </div>
      <div className="journal-hero-actions"><span className="journal-encrypted-pill">🔒 Encrypted on this device</span><button type="button" className="ghost-btn small" data-onboarding-target="journal-customization" onClick={()=>setCustomizerOpen(v=>!v)}>{customizerOpen?'Close customization':'Customize journal'}</button><button type="button" className="ghost-btn small" onClick={lockJournal}>Lock journal</button><button type="button" className="primary-btn" onClick={startNewEntry}>＋ New entry</button></div>
    </section>
    {customizerOpen&&<section className="journal-customizer panel">
      <div className="journal-customizer-head"><div><span className="section-label">JOURNAL CUSTOMIZATION</span><h3>Make your pages feel like yours.</h3><p>Preview any style first. Unlock it with Balance Coins when you are ready.</p></div>{cosmeticPreviewId&&<button type="button" className="ghost-btn small" onClick={()=>setCosmeticPreviewId(null)}>Clear preview</button>}</div>
      <div className="journal-customizer-tabs" role="tablist" aria-label="Journal customization">{(['cover','background','font'] as JournalCosmeticKind[]).map(kind=><button key={kind} type="button" className={customizerTab===kind?'active':''} onClick={()=>setCustomizerTab(kind)} role="tab" aria-selected={customizerTab===kind}>{kind==='cover'?'Covers':kind==='background'?'Pages':'Fonts'}</button>)}</div>
      <div className="journal-cosmetic-grid">{cosmeticGroups.map(item=>{const owned=ownedCosmetics.has(item.id);const active=item.id===(item.kind==='cover'?cosmetics.cover:item.kind==='background'?cosmetics.background:cosmetics.font);const previewing=cosmeticPreviewId===item.id;return <article className={`journal-cosmetic-card ${active?'active':''} ${previewing?'previewing':''}`} key={item.id}>
        <button type="button" className={`journal-cosmetic-art ${item.id}`} onClick={()=>setCosmeticPreviewId(item.id)} aria-label={`Preview ${item.name}`}><span style={item.kind==='font'?{fontFamily:JOURNAL_FONT_PREVIEW_STACKS[item.id]||'inherit'}:undefined}>{item.kind==='cover'?'✦':item.kind==='background'?'▦':'Ag'}</span></button>
        <div className="journal-cosmetic-copy"><strong>{item.name}</strong><small>{item.description}</small></div>
        <div className="journal-cosmetic-meta"><span>{owned?'Owned':item.price===0?'Free':`${item.price.toLocaleString()} coins`}</span>{active?<button type="button" className="ghost-btn small" disabled>Equipped</button>:owned?<button type="button" className="ghost-btn small" onClick={()=>equipJournalCosmetic(item)}>Equip</button>:<button type="button" className="primary-btn small" disabled={cosmeticBusy} onClick={()=>void unlockJournalCosmetic(item)}>{cosmeticBusy?'Unlocking…':'Unlock'}</button>}</div>
      </article>})}</div>
      <div className="journal-customizer-note">Cosmetics are saved on this device. They never change or re-encrypt your journal entries.</div>
    </section>}
    <div className="journal-workspace">
      <aside className="journal-library panel">
        <div className="journal-library-head"><div><span className="section-label">YOUR ENTRIES</span><strong>{entries.length} {entries.length===1?'entry':'entries'}</strong></div></div>
        <input className="journal-search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search your entries…" aria-label="Search journal entries"/>
        <div className="journal-entry-list">
          {visibleEntries.length ? visibleEntries.map(entry=><button type="button" key={entry.id} className={`journal-entry-item ${editingId===entry.id?'selected':''}`} onClick={()=>openEntry(entry)}><span className="journal-entry-topline"><strong>{entry.title}</strong><small>{dateLabel(entry.updatedAt)}</small></span><span className="journal-entry-mood">{journalMoodMeta(entry.mood).emoji} {journalMoodMeta(entry.mood).label}</span><span className="journal-entry-excerpt">{entry.body.replace(/\\s+/g,' ').slice(0,105)}</span></button>) : <div className="journal-empty-list">{entries.length?'No entries match that search.':'No entries yet. Start with a thought, a win, or something you want to remember.'}</div>}
        </div>
      </aside>
      <section className="journal-editor panel" data-journal-cover={effectiveCosmetics.cover} data-journal-background={effectiveCosmetics.background} data-journal-font={effectiveCosmetics.font}>
        {(creating || selectedEntry) ? <>
          <div className="journal-editor-head"><div><span className="section-label">{creating?'NEW ENTRY':'EDITING ENTRY'}</span><strong>{creating?'A fresh page':selectedEntry?.createdAt?`Created ${dateLabel(selectedEntry.createdAt)}`:'Journal entry'}</strong></div>{editingId&&<button type="button" className="journal-delete-btn" onClick={()=>void deleteEntry()} disabled={busy}>Delete entry</button>}</div>
          <label className="field"><span>Title</span><input maxLength={90} value={draftTitle} onChange={e=>setDraftTitle(e.target.value)} placeholder="Give this entry a title…"/></label>
          <label className="field journal-body-field"><span>What's on your mind?</span><textarea value={draftBody} onChange={e=>setDraftBody(e.target.value)} rows={13} placeholder="Start wherever you are. It doesn't need to be perfect…"/></label>
          <div className="journal-editor-footer"><label className="field journal-mood-field"><span>Mood</span><SmartSelect value={draftMood} onChange={value=>setDraftMood(value as JournalMood)} options={JOURNAL_MOODS.map(mood=>({value:mood.id,label:`${mood.emoji} ${mood.label}`}))} ariaLabel="Entry mood"/></label><button type="button" className="primary-btn" onClick={()=>void saveEntry()} disabled={busy||!draftBody.trim()}>{busy?'Encrypting…':'Save entry'}</button></div>
        </> : <div className="journal-empty-editor"><div aria-hidden="true">✍️</div><h3>Your next page is waiting.</h3><p>Choose an entry on the left or start a new one. Your writing is encrypted before it is saved.</p><button type="button" className="primary-btn" onClick={startNewEntry}>Write an entry</button></div>}
        {error&&<div className="journal-message error">{error}</div>}
        {notice&&<div className="journal-message success">{notice}</div>}
      </section>
    </div>
  </div>;
}

function Onboarding({onDone,onNavigate,currentView}:{onDone:()=>void;onNavigate:(view:View)=>void;currentView:View}){
  type TourStep = {
    id:string;
    view:View;
    title:string;
    body:string;
    target?:string;
    placement?:'top'|'right'|'bottom'|'left'|'center';
    icon:string;
  };

  const steps:TourStep[]=[
    {id:'welcome',view:'Home',icon:'✦',title:'Welcome to Liba Bilancia',body:'This is your guided tour. I’ll take you through the real interface, one feature at a time, so you know where everything lives.',target:'brand',placement:'right'},
    {id:'daily-focus',view:'Home',icon:'🎯',title:'Start with a daily target',body:'Daily Focus gives your day a clear target. Your completed Focus time fills this progress, and reaching the target can unlock your daily reward.',target:'daily-focus',placement:'right'},
    {id:'focus',view:'Focus',icon:'◈',title:'Focus has three personalities',body:'Casual gives you a 10-minute grace period, Smart uses balanced protection, and Deep Focus protects immediately. Pick the level that fits the moment.',target:'focus-modes',placement:'bottom'},
    {id:'control',view:'Control',icon:'🛡',title:'Control what pulls you away',body:'Set app limits here and choose what Liba Bilancia should do when a limit is reached. Focus Protection also uses these app targets.',target:'control-protection',placement:'bottom'},
    {id:'insights',view:'Insights',icon:'◌',title:'See the pattern, not just the number',body:'Insights turns your tracked time into useful patterns so you can see what is helping, what is distracting, and where your habits are changing.',target:'insights',placement:'bottom'},
    {id:'wellbeing',view:'Wellbeing',icon:'🌿',title:'Take a real break',body:'Wellbeing gives you guided activities, including 3–4 minute Quick Resets for busy days. These are optional breaks, not another productivity test.',target:'quick-wellbeing',placement:'bottom'},
    {id:'challenges',view:'Challenges',icon:'🔥',title:'Turn consistency into rewards',body:'Challenges give your Focus sessions extra goals. Your streak grows from consistent Focus days, and completed challenges can earn Balance Coins.',target:'challenges',placement:'bottom'},
    {id:'rewards',view:'Rewards',icon:'💎',title:'Explore your Vault',body:'The Vault is where your Balance Coins become themes, profile frames, Focus effects, and completion alarms. Your theme also changes the look and typography across the app.',target:'rewards',placement:'bottom'},
    {id:'season',view:'Season',icon:'✦',title:'Season is the long game',body:'Season Points track your verified progress toward the current Season finale. The Season page shows the goal, milestones, and final reward.',target:'season',placement:'bottom'},
    {id:'leaderboard',view:'Leaderboard',icon:'🏆',title:'See where you stand',body:'The leaderboard compares verified progress with other Liba Bilancia members. Your rank is about the habits you build, not how many coins you spend.',target:'leaderboard',placement:'bottom'},
    {id:'journal',view:'Journal',icon:'📖',title:'Keep a private space',body:'Your journal is encrypted on this device. Your passphrase is never stored, so keep it somewhere safe—you cannot recover an encrypted journal without it.',target:'journal',placement:'bottom'},
    {id:'journal-style',view:'Journal',icon:'🎨',title:'Style the journal pages',body:'Open customization to choose a cover, page texture, and typeface. Your chosen cover also sets the look of the locked journal screen.',target:'journal-customization',placement:'bottom'},
    {id:'settings',view:'Settings',icon:'⚙',title:'Make Liba Bilancia yours',body:'Settings is for how Liba Bilancia behaves: appearance, Focus rules, notifications, privacy, Windows integration, updates, and diagnostics.',target:'settings-appearance',placement:'bottom'},
    {id:'feedback',view:'Settings',icon:'💬',title:'Share feedback with context',body:'Use the Feedback Hub to send a suggestion, concern, or bug report. You can attach up to two screenshots or paste them from your clipboard.',target:'feedback-hub',placement:'top'},
    {id:'profile',view:'Profile',icon:'◉',title:'This is you inside Liba Bilancia',body:'Open your personal identity and progression hub: avatar, milestones, leaderboard standing, Season progress, badges, and equipped customization.',target:'profile-hero',placement:'bottom'},
  ];

  const [step,setStep]=useState(0);
  const current=steps[step];
  const [targetRect,setTargetRect]=useState<DOMRect|null>(null);
  const [cardRect,setCardRect]=useState<DOMRect|null>(null);
  const cardRef=useRef<HTMLElement|null>(null);

  const findTarget=()=>{
    if(!current.target) return null;
    return document.querySelector<HTMLElement>(`[data-onboarding-target="${current.target}"]`);
  };

  const measure=()=>{
    const el=findTarget();
    if(!el){setTargetRect(null);return;}
    setTargetRect(el.getBoundingClientRect());
    if(cardRef.current) setCardRect(cardRef.current.getBoundingClientRect());
  };

  useEffect(()=>{
    if(current.view!==currentView){
      setTargetRect(null);
      onNavigate(current.view);
      return;
    }
    const el=findTarget();
    if(el){
      el.scrollIntoView({block:'center',inline:'nearest',behavior:'auto'});
    }
    let tries=0;
    let raf=0;
    const settle=()=>{
      tries+=1;
      const target=findTarget();
      if(target){
        setTargetRect(target.getBoundingClientRect());
        if(cardRef.current) setCardRect(cardRef.current.getBoundingClientRect());
      }
      if(!target&&tries<12) raf=requestAnimationFrame(settle);
    };
    raf=requestAnimationFrame(settle);
    const onResize=()=>measure();
    window.addEventListener('resize',onResize);
    window.addEventListener('scroll',onResize,true);
    return()=>{
      cancelAnimationFrame(raf);
      window.removeEventListener('resize',onResize);
      window.removeEventListener('scroll',onResize,true);
    };
  },[step,current.view,current.target,currentView]);

  useEffect(()=>{
    const id=window.setTimeout(()=>{
      if(cardRef.current) setCardRect(cardRef.current.getBoundingClientRect());
      measure();
    },40);
    return()=>window.clearTimeout(id);
  },[step,targetRect?.top,targetRect?.left]);

  useEffect(()=>{
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape') onDone();
      if(event.key==='ArrowRight' || event.key==='Enter') setStep(value=>Math.min(steps.length-1,value+1));
      if(event.key==='ArrowLeft') setStep(value=>Math.max(0,value-1));
    };
    window.addEventListener('keydown',onKey);
    return()=>window.removeEventListener('keydown',onKey);
  },[onDone]);

  const next=()=>step===steps.length-1?onDone():setStep(value=>value+1);
  const previous=()=>setStep(value=>Math.max(0,value-1));

  const cardWidth=Math.min(370,Math.max(300,window.innerWidth-28));
  let cardStyle:CSSProperties={width:`${cardWidth}px`,left:`${Math.max(14,(window.innerWidth-cardWidth)/2)}px`,top:`${Math.max(24,(window.innerHeight-(cardRect?.height??330))/2)}px`};
  if(targetRect&&cardRect){
    const gap=18;
    const placements=current.placement==='center'?['center']:([current.placement||'bottom','bottom','top','right','left'] as const);
    const fits=(left:number,top:number)=>left>=14&&top>=14&&left+cardWidth<=window.innerWidth-14&&top+cardRect.height<=window.innerHeight-14;
    let chosen:{left:number;top:number}|null=null;
    for(const placement of placements){
      if(placement==='right'){
        const left=targetRect.right+gap;
        const top=Math.min(Math.max(14,targetRect.top),window.innerHeight-cardRect.height-14);
        if(fits(left,top)){chosen={left,top};break;}
      }else if(placement==='left'){
        const left=targetRect.left-cardWidth-gap;
        const top=Math.min(Math.max(14,targetRect.top),window.innerHeight-cardRect.height-14);
        if(fits(left,top)){chosen={left,top};break;}
      }else if(placement==='top'){
        const left=Math.min(Math.max(14,targetRect.left+(targetRect.width-cardWidth)/2),window.innerWidth-cardWidth-14);
        const top=targetRect.top-cardRect.height-gap;
        if(fits(left,top)){chosen={left,top};break;}
      }else if(placement==='bottom'){
        const left=Math.min(Math.max(14,targetRect.left+(targetRect.width-cardWidth)/2),window.innerWidth-cardWidth-14);
        const top=targetRect.bottom+gap;
        if(fits(left,top)){chosen={left,top};break;}
      }else{
        chosen={left:Math.max(14,(window.innerWidth-cardWidth)/2),top:Math.max(14,(window.innerHeight-cardRect.height)/2)};break;
      }
    }
    if(chosen) cardStyle={width:`${cardWidth}px`,left:`${chosen.left}px`,top:`${chosen.top}px`};
  }

  const spotlightStyle=targetRect?{left:`${Math.max(6,targetRect.left-8)}px`,top:`${Math.max(6,targetRect.top-8)}px`,width:`${Math.min(window.innerWidth-12,targetRect.width+16)}px`,height:`${Math.min(window.innerHeight-12,targetRect.height+16)}px`}:undefined;

  return <div className="tour-layer" role="dialog" aria-modal="true" aria-labelledby="tour-title">
    <div className="tour-dim" aria-hidden="true"/>
    {targetRect&&<div className="tour-spotlight" style={spotlightStyle} aria-hidden="true"/>}
    <section ref={cardRef} className={`tour-card placement-${current.placement||'bottom'}`} style={cardStyle}>
      <div className="tour-card-top">
        <span className="tour-icon" aria-hidden="true">{current.icon}</span>
        <button type="button" className="tour-skip" onClick={onDone}>Skip workshop</button>
      </div>
      <span className="section-label">GUIDED TOUR · {String(step+1).padStart(2,'0')} / {String(steps.length).padStart(2,'0')}</span>
      <h2 id="tour-title">{current.title}</h2>
      <p>{current.body}</p>
      <div className="tour-progress" aria-hidden="true">{steps.map((item,index)=><span key={item.id} className={index===step?'active':''}/>)}</div>
      <div className="tour-actions">
        <button type="button" className="ghost-btn" onClick={previous} disabled={step===0}>Back</button>
        <button type="button" className="primary-btn" onClick={next}>{step===steps.length-1?'Finish workshop':'Next'}</button>
      </div>
      <small className="tour-hint">Use ← / → to move through the tour · Esc to skip</small>
    </section>
  </div>;
}

function CommandPalette({onClose,onGo,onStartFocus}:{onClose:()=>void;onGo:(v:View)=>void;onStartFocus:()=>void}){const actions:[string,View|'focus'][]=[['Open Home','Home'],['Open Focus','Focus'],['Open Insights','Insights'],['Open Control Center','Control'],['Open Wellbeing','Wellbeing'],['Open Challenges','Challenges'],['Open Season Track','Season'],['Open Rewards','Rewards'],['Open Leaderboard','Leaderboard'],['Open Journal','Journal'],['Open Settings','Settings'],['Start Focus now','focus']];return <div className="palette-backdrop" onClick={onClose}><div className="palette" onClick={e=>e.stopPropagation()}><div className="palette-input"><span>⌕</span><input autoFocus placeholder="Jump to a feature…"/></div>{actions.map(([label,target])=><button key={label} onClick={()=>target==='focus'?onStartFocus():onGo(target)}><span>{label}</span><kbd>↵</kbd></button>)}</div></div>;}
function ClosePrompt({onDismiss,onBackground,onQuit}:{onDismiss:()=>void;onBackground:()=>Promise<void>;onQuit:()=>Promise<void>}){
  return <div className="modal-backdrop">
    <div className="close-card" role="dialog" aria-modal="true" aria-labelledby="close-prompt-title">
      <button
        type="button"
        className="close-dialog-dismiss"
        onClick={onDismiss}
        aria-label="Return to app"
        title="Return to app"
      >
        <span aria-hidden="true">x</span>
      </button>
      <BrandMark />
      <span className="section-label">Keep Liba Bilancia Working</span>
      <h2 id="close-prompt-title">Run quietly in the background?</h2>
      <p>Closing the window does not have to stop tracking. Liba Bilancia can hide to the system tray and keep the monitor event-driven with a lightweight periodic check.</p>
      <div className="close-actions">
        <button className="primary-btn" onClick={()=>void onBackground()}>Keep running in background</button>
        <button className="ghost-btn" onClick={()=>void onQuit()}>Close completely</button>
      </div>
    </div>
  </div>;
}

