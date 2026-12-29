#![allow(non_snake_case)]

use chrono::{DateTime, Local, Utc};
use once_cell::sync::OnceCell;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
#[cfg(windows)]
use std::os::windows::process::CommandExt;

use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_autostart::ManagerExt as AutoStartManagerExt;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub enum AppMode {
    Casual,
    Smart,
    #[serde(rename = "Deep Focus")]
    DeepFocus,
}
impl Default for AppMode {
    fn default() -> Self {
        Self::Smart
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub enum Category {
    Productive,
    Distracting,
    Communication,
    Media,
    Neutral,
}
impl Default for Category {
    fn default() -> Self {
        Self::Neutral
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub enum LimitAction {
    Warn,
    Close,
    Block,
}
impl Default for LimitAction {
    fn default() -> Self {
        Self::Block
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum LimitScope {
    Daily,
    UntilDate,
}
impl Default for LimitScope {
    fn default() -> Self {
        Self::Daily
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppLimit {
    pub dailyMinutes: u32,
    #[serde(default)]
    pub action: LimitAction,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub scope: LimitScope,
    #[serde(default)]
    pub startedAt: Option<String>,
    #[serde(default)]
    pub expiresAt: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub dailyDistractionLimitMinutes: u32,
    pub dailyFocusTargetMinutes: u32,
    pub idleThresholdSeconds: u64,
    pub mode: AppMode,
    pub notificationsEnabled: bool,
    pub autostartEnabled: bool,
    #[serde(default = "default_true")]
    pub closeToTray: bool,
    #[serde(default = "default_true")]
    pub motivationalNudges: bool,
    #[serde(default = "default_display_name")]
    pub displayName: String,
    pub categoryOverrides: HashMap<String, Category>,
    #[serde(default)]
    pub appLimits: HashMap<String, AppLimit>,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default)]
    pub purchasedThemes: Vec<String>,
    #[serde(default)]
    pub coins: u32,
    #[serde(default)]
    pub ownedRewards: Vec<String>,
    #[serde(default = "default_frame")]
    pub equippedFrame: String,
    #[serde(default = "default_effect")]
    pub equippedEffect: String,
    #[serde(default)]
    pub deepFocusBlockedApps: Vec<String>,
    #[serde(default = "default_true")]
    pub deepFocusAutoBlock: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            dailyDistractionLimitMinutes: 90,
            dailyFocusTargetMinutes: 60,
            idleThresholdSeconds: 120,
            mode: AppMode::Smart,
            notificationsEnabled: true,
            autostartEnabled: false,
            closeToTray: true,
            motivationalNudges: true,
            displayName: "Liba Bilancia".into(),
            categoryOverrides: HashMap::new(),
            appLimits: HashMap::new(),
            theme: "theme:obsidian".into(),
            purchasedThemes: vec!["theme:obsidian".into()],
            coins: 0,
            ownedRewards: free_theme_ids(),
            equippedFrame: "frame:classic".into(),
            equippedEffect: "effect:clean".into(),
            deepFocusBlockedApps: Vec::new(),
            deepFocusAutoBlock: true,
        }
    }
}

fn default_true() -> bool { true }
fn default_display_name() -> String { "Liba Bilancia".into() }
fn default_theme() -> String { "theme:obsidian".into() }
fn default_frame() -> String { "frame:classic".into() }
fn default_effect() -> String { "effect:clean".into() }

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionRecord {
    pub app_name: String,
    pub exe: String,
    pub category: Category,
    pub started_at: String,
    pub ended_at: String,
    pub duration_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FocusSession {
    #[serde(default)]
    pub id: String,
    pub minutes: u32,
    pub points: u32,
    pub coins: u32,
    pub completed_at: String,
    pub mode: AppMode,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletOutboxItem {
    pub transaction_id: String,
    pub transaction_type: String,
    pub source_type: String,
    pub source_id: String,
    pub amount: u32,
    pub created_at: String,
    #[serde(default)]
    pub metadata: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrackerData {
    pub sessions: Vec<SessionRecord>,
    pub focus_sessions: Vec<FocusSession>,
    #[serde(default)]
    pub wallet_outbox: Vec<WalletOutboxItem>,
    #[serde(default)]
    pub wallet_offline_allowance: u32,
    #[serde(default)]
    pub wallet_owner_user_id: Option<String>,
    #[serde(default)]
    pub wallet_device_blocked_user_id: Option<String>,
    #[serde(default)]
    pub wallet_server_version: Option<u64>,
    #[serde(default)]
    pub wellbeing_records: Vec<WellbeingRecord>,
    pub current_app: Option<String>,
    pub current_exe: Option<String>,
    pub current_category: Option<Category>,
    pub current_session_secs: u64,
    pub tracking_paused: bool,
    #[serde(default)]
    pub applied_activity_reward_grants: Vec<String>,
    #[serde(default)]
    pub applied_wallet_credit_transactions: Vec<String>,
    pub settings: AppSettings,
}

impl Default for TrackerData {
    fn default() -> Self {
        Self {
            sessions: Vec::new(),
            focus_sessions: Vec::new(),
            wallet_outbox: Vec::new(),
            wallet_offline_allowance: 0,
            wallet_owner_user_id: None,
            wallet_device_blocked_user_id: None,
            wallet_server_version: None,
            wellbeing_records: Vec::new(),
            current_app: None,
            current_exe: None,
            current_category: None,
            current_session_secs: 0,
            tracking_paused: false,
            applied_activity_reward_grants: Vec::new(),
            applied_wallet_credit_transactions: Vec::new(),
            settings: AppSettings::default(),
        }
    }
}

#[derive(Debug, Clone)]
struct ActiveSession {
    exe: String,
    app_name: String,
    category: Category,
    pid: u32,
    started: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WellbeingRecord {
    pub id: String,
    pub completed_at: String,
    pub duration_secs: u64,
    pub coins: u32,
}

#[derive(Debug, Clone)]
struct ActiveWellbeing {
    id: String,
    started: Instant,
    completed_steps: u8,
    paused_at: Option<Instant>,
    paused_total: Duration,
}

impl ActiveWellbeing {
    fn elapsed(&self) -> Duration {
        let end = self.paused_at.unwrap_or_else(Instant::now);
        end.duration_since(self.started).saturating_sub(self.paused_total)
    }
}

#[derive(Debug)]
struct Tracker {
    data: TrackerData,
    path: PathBuf,
    active: Option<ActiveSession>,
    focus_active: bool,
    focus_mode: Option<AppMode>,
    focus_started: Option<DateTime<Utc>>,
    focus_apps: HashSet<String>,
    casual_focus_started: HashMap<String, DateTime<Utc>>,
    warn_observed: HashSet<String>,
    warn_reopen_counts: HashMap<String, u8>,
    warning_active: Option<(String, u32)>,
    close_triggered: HashSet<String>,
    wellbeing_active: Option<ActiveWellbeing>,
    closed_date: String,
}

#[derive(Clone)]
pub struct AppState(Arc<Mutex<Tracker>>);

static GLOBAL_TRACKER: OnceCell<Arc<Mutex<Tracker>>> = OnceCell::new();
static GLOBAL_APP: OnceCell<AppHandle> = OnceCell::new();

fn local_day() -> String {
    Local::now().date_naive().to_string()
}

fn safe_exe(exe: &str) -> bool {
    let lower = exe.to_ascii_lowercase();
    if exe.is_empty() || exe.len() > 160 || !lower.ends_with(".exe") {
        return false;
    }
    if lower.starts_with("unins")
        || (lower.starts_with("inno") && (lower.contains("update") || lower.contains("setup")))
    {
        return false;
    }
    if !exe
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
    {
        return false;
    }

    // These are Windows shell, settings, diagnostics, service and updater
    // helpers, not user-facing apps that should appear in protection lists.
    !matches!(
        lower.as_str(),
        "system.exe"
            | "system idle process.exe"
            | "smss.exe"
            | "csrss.exe"
            | "wininit.exe"
            | "winlogon.exe"
            | "services.exe"
            | "lsass.exe"
            | "svchost.exe"
            | "dwm.exe"
            | "explorer.exe"
            | "digital-balance.exe"
            | "liba-bilancia.exe"
            | "lockapp.exe"
            | "shellhost.exe"
            | "shellexperiencehost.exe"
            | "startmenuexperiencehost.exe"
            | "searchhost.exe"
            | "searchapp.exe"
            | "applicationframehost.exe"
            | "textinputhost.exe"
            | "runtimebroker.exe"
            | "dllhost.exe"
            | "conhost.exe"
            | "fontdrvhost.exe"
            | "sihost.exe"
            | "ctfmon.exe"
            | "taskhostw.exe"
            | "wmiprvse.exe"
            | "searchindexer.exe"
            | "spoolsv.exe"
            | "smartscreen.exe"
            | "msedgewebview2.exe"
            | "backgroundtaskhost.exe"
            | "widgetservice.exe"
            | "widgets.exe"
            | "securityhealthservice.exe"
            | "securityhealthsystray.exe"
            | "audiodg.exe"
            | "credentialuibroker.exe"
            | "gamingservicesui.exe"
            | "mmc.exe"
            | "msdt.exe"
            | "openwith.exe"
            | "pcaui.exe"
            | "pickerhost.exe"
            | "systemsettingsadminflows.exe"
            | "werfault.exe"
            | "innoupdater.exe"
            | "inno-updater.exe"
            | "inno_updater.exe"
            | "innoupdate.exe"
    )
}

fn normalize_exe_target(exe: &str) -> String {
    std::path::Path::new(exe)
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase()
}

fn wellbeing_duration_secs(id: &str) -> Option<u64> {
    match id {
        "box-breathing" => Some(180),
        "grounding-5" => Some(240),
        "desk-stretch" => Some(360),
        "morning-flow" => Some(480),
        "march-break" => Some(300),
        "balance-break" => Some(240),
        "walk-reset" => Some(600),
        "desk-reset" => Some(180),
        _ => None,
    }
}

fn wellbeing_coins(duration_secs: u64) -> u32 {
    (duration_secs / 60).saturating_mul(2).clamp(1, 20) as u32
}

fn wellbeing_day_records(records: &[WellbeingRecord]) -> Vec<WellbeingRecord> {
    let today = local_day();
    records
        .iter()
        .filter(|r| r.completed_at.get(..10).unwrap_or("") == today)
        .cloned()
        .collect()
}

fn free_theme_ids() -> Vec<String> {
    [
        "theme:obsidian",
        "theme:aurora",
        "theme:ember",
        "theme:forest",
        "theme:ocean",
        "theme:violet",
        "theme:rose",
        "theme:sunset",
    ]
    .into_iter()
    .map(str::to_string)
    .collect()
}

fn reward_price(id: &str) -> Option<u32> {
    if let Some(raw) = id.strip_prefix("theme:theme-") {
        if let Ok(index) = raw.parse::<u32>() {
            if (1..=100).contains(&index) {
                let price = if index <= 8 {
                    0
                } else if index >= 93 {
                    3000 + (index - 93) * 260
                } else {
                    180 + ((index - 9) / 8) * 170 + ((index - 9) % 8) * 35
                };
                return Some(price);
            }
        }
    }

    Some(match id {
        "theme:obsidian" | "theme:aurora" | "theme:ember" | "theme:forest"
        | "theme:ocean" | "theme:violet" | "theme:rose" | "theme:sunset" => 0,

        "frame:neon" => 300,
        "frame:gold" => 450,
        "frame:prism" => 900,
        "frame:aurora" => 650,
        "frame:ember" => 800,
        "frame:cyber" => 1100,
        "frame:crystal" => 1250,
        "frame:royal" => 1450,
        "frame:inferno" => 1350,
        "frame:celestial" => 1650,
        "frame:shadow" => 950,
        "frame:electric" => 1550,

        "effect:orbit" => 400,
        "effect:pulse" => 350,
        "effect:matrix" => 750,
        "effect:nebula" => 1200,
        "effect:prism" => 1500,
        "effect:golden" => 1800,
        "effect:aurora" => 1050,
        "effect:starfield" => 1350,
        "effect:solar" => 1450,
        "effect:crystal" => 1600,
        "effect:cosmic" => 1750,

        "focus-alarm:default" => 0,
        "focus-alarm:soft-bell" => 100,
        "focus-alarm:digital-chime" => 150,
        "focus-alarm:aurora" => 200,
        "focus-alarm:aurora-rise" => 250,
        "focus-alarm:calm-steps" => 250,
        "focus-alarm:deep-chime" => 250,
        "focus-alarm:double-bell" => 350,
        "focus-alarm:focus-tone" => 350,
        "focus-alarm:gentle-pulse" => 350,
        "focus-alarm:glass-tick" => 500,
        "focus-alarm:horizon-bell" => 500,
        "focus-alarm:morning-glow" => 500,
        "focus-alarm:orbit-chime" => 500,
        "focus-alarm:quiet-echo" => 700,
        "focus-alarm:silver-bell" => 700,
        "focus-alarm:soft-triple" => 700,
        "focus-alarm:starlight" => 900,
        "focus-alarm:velvet-bloom" => 900,
        "focus-alarm:warm-pulse" => 900,
        "focus-alarm:zen-gong" => 900,
        _ => return None,
    })
}

fn persist_tracker_data_atomically(path: &std::path::Path, data: &TrackerData) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Could not create app data directory: {}", error))?;
    }

    let raw = serde_json::to_vec_pretty(data)
        .map_err(|error| format!("Could not serialize app data: {}", error))?;
    let file_name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "tracker-data".to_string());
    let temp_path = path.with_file_name(format!(
        ".{}.{}.{}.tmp",
        file_name,
        std::process::id(),
        Utc::now().timestamp_nanos_opt().unwrap_or_default()
    ));

    let mut file = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp_path)
        .map_err(|error| format!("Could not create temporary app data file: {}", error))?;

    use std::io::Write;
    if let Err(error) = file.write_all(&raw).and_then(|_| file.sync_all()) {
        drop(file);
        let _ = fs::remove_file(&temp_path);
        return Err(format!("Could not write temporary app data file: {}", error));
    }
    drop(file);

    if let Err(error) = fs::rename(&temp_path, path) {
        let _ = fs::remove_file(&temp_path);
        return Err(format!("Could not replace app data file: {}", error));
    }

    Ok(())
}

impl Tracker {
    fn load(path: PathBuf) -> Self {
        let mut data = fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<TrackerData>(&raw).ok())
            .unwrap_or_default();

        if data.settings.purchasedThemes.is_empty() {
            data.settings.purchasedThemes = free_theme_ids();
        }

        let mut owned = if data.settings.ownedRewards.is_empty() {
            data.settings.purchasedThemes.clone()
        } else {
            data.settings.ownedRewards.clone()
        };

        for id in free_theme_ids() {
            if !owned.contains(&id) {
                owned.push(id);
            }
        }

        data.settings.ownedRewards = owned;

        if data.settings.displayName.trim().is_empty()
            || data.settings.displayName == "Digital Balance"
        {
            data.settings.displayName = "Liba Bilancia".into();
        }

        if data.settings.theme.is_empty() {
            data.settings.theme = "theme:obsidian".into();
        }

        Self {
            data,
            path,
            active: None,
            focus_active: false,
            focus_mode: None,
            focus_started: None,
            focus_apps: HashSet::new(),
            casual_focus_started: HashMap::new(),
            warn_observed: HashSet::new(),
            warn_reopen_counts: HashMap::new(),
            warning_active: None,
            close_triggered: HashSet::new(),
            wellbeing_active: None,
            closed_date: local_day(),
        }
    }

    fn persist_checked(&self) -> Result<(), String> {
        persist_tracker_data_atomically(&self.path, &self.data)
    }

    fn persist(&self) {
        let _ = self.persist_checked();
    }

    fn normalize_day(&mut self) {
        let now = local_day();

        if now != self.closed_date {
            self.closed_date = now;
            self.warn_observed.clear();
            self.warn_reopen_counts.clear();
            self.close_triggered.clear();
            self.warning_active = None;
            hide_limit_overlay();
        }
    }

    fn category_for(&self, exe: &str) -> Category {
        self.data
            .settings
            .categoryOverrides
            .get(exe)
            .cloned()
            .unwrap_or_else(|| auto_category(exe))
    }

    fn finish_active(&mut self) {
        if let Some(active) = self.active.take() {
            let seconds = (Utc::now() - active.started).num_seconds().max(0) as u64;
            self.data.current_session_secs = 0;

            if seconds >= 1 {
                self.data.sessions.push(SessionRecord {
                    app_name: active.app_name,
                    exe: active.exe,
                    category: active.category,
                    started_at: active.started.to_rfc3339(),
                    ended_at: Utc::now().to_rfc3339(),
                    duration_secs: seconds,
                });

                if self.data.sessions.len() > 4000 {
                    let drain = self.data.sessions.len() - 4000;
                    self.data.sessions.drain(0..drain);
                }

                self.persist();
            }
        }
    }

    fn usage_today(&self, exe: &str) -> u64 {
        let day = Local::now().date_naive();
        let mut total = 0u64;

        for session in self
            .data
            .sessions
            .iter()
            .filter(|s| s.exe.eq_ignore_ascii_case(exe))
        {
            if let (Ok(start), Ok(end)) = (
                DateTime::parse_from_rfc3339(&session.started_at),
                DateTime::parse_from_rfc3339(&session.ended_at),
            ) {
                if start.with_timezone(&Local).date_naive() == day {
                    total = total.saturating_add(
                        (end - start).num_seconds().max(0) as u64
                    );
                }
            }
        }

        if let Some(active) = &self.active {
            if active.exe.eq_ignore_ascii_case(exe) {
                total = total.saturating_add(
                    (Utc::now() - active.started).num_seconds().max(0) as u64
                );
            }
        }

        total
    }

    fn usage_since(&self, exe: &str, since: DateTime<Utc>) -> u64 {
        let now = Utc::now();
        let mut total = 0u64;

        for session in self
            .data
            .sessions
            .iter()
            .filter(|s| s.exe.eq_ignore_ascii_case(exe))
        {
            if let (Ok(start), Ok(end)) = (
                DateTime::parse_from_rfc3339(&session.started_at),
                DateTime::parse_from_rfc3339(&session.ended_at),
            ) {
                let start = start.with_timezone(&Utc);
                let end = end.with_timezone(&Utc);
                let effective_start = if start < since { since } else { start };
                let effective_end = if end > now { now } else { end };

                if effective_end > effective_start {
                    total = total.saturating_add(
                        (effective_end - effective_start).num_seconds().max(0) as u64
                    );
                }
            }
        }

        if let Some(active) = &self.active {
            if active.exe.eq_ignore_ascii_case(exe) {
                let effective_start = if active.started < since {
                    since
                } else {
                    active.started
                };

                if now > effective_start {
                    total = total.saturating_add(
                        (now - effective_start).num_seconds().max(0) as u64
                    );
                }
            }
        }

        total
    }

    fn usage_for_rule(&self, exe: &str, rule: &AppLimit) -> u64 {
        match rule.scope {
            LimitScope::Daily => self.usage_today(exe),
            LimitScope::UntilDate => {
                let since = rule
                    .startedAt
                    .as_deref()
                    .and_then(|raw| DateTime::parse_from_rfc3339(raw).ok())
                    .map(|dt| dt.with_timezone(&Utc))
                    .unwrap_or_else(Utc::now);

                self.usage_since(exe, since)
            }
        }
    }

    fn refresh_foreground(&mut self) {
        if self.data.tracking_paused {
            return;
        }

        if let Some(info) = current_identity() {
            if self.active.as_ref().map(|x| x.pid) != Some(info.pid) {
                self.finish_active();

                let category = self.category_for(&info.exe);

                self.active = Some(ActiveSession {
                    exe: info.exe.clone(),
                    app_name: info.app_name.clone(),
                    category: category.clone(),
                    pid: info.pid,
                    started: Utc::now(),
                });

                self.data.current_app = Some(info.app_name);
                self.data.current_exe = Some(info.exe.clone());
                self.data.current_category = Some(category);
                self.data.current_session_secs = 0;
                self.persist();
            }
        }
    }

    // Return a cheap UI snapshot only. Foreground tracking and process enforcement
    // run on the dedicated background worker, never as a side effect of a UI read.
    fn current_data(&self) -> TrackerData {
        let mut out = self.data.clone();

        if let Some(active) = &self.active {
            out.current_session_secs =
                (Utc::now() - active.started).num_seconds().max(0) as u64;
        } else {
            out.current_session_secs = 0;
        }

        out.tracking_paused = self.data.tracking_paused;
        out
    }

    fn enforce_active(&mut self) {
        self.normalize_day();

        if self.data.tracking_paused {
            return;
        }

        // Avoid enumerating every Windows process and window when there is
        // nothing to enforce. Foreground usage tracking continues separately.
        let has_enabled_limits = self
            .data
            .settings
            .appLimits
            .values()
            .any(|rule| rule.enabled);
        // Focus protection has nothing to scan when no blocked apps are selected.
        // This keeps a plain Focus timer from triggering a full Windows process scan.
        let has_focus_targets = self.focus_active && !self.focus_apps.is_empty();
        if !has_focus_targets
            && !has_enabled_limits
            && self.warning_active.is_none()
        {
            return;
        }

        let processes = enumerate_processes();
        let visible_pids = enumerate_visible_process_ids();

        let visible_exes: HashSet<String> = processes
            .iter()
            .filter(|p| visible_pids.contains(&p.pid))
            .map(|p| p.exe.to_ascii_lowercase())
            .collect();

        self.warn_observed
            .retain(|key| visible_exes.contains(key));

        self.close_triggered
            .retain(|key| visible_exes.contains(key));

        if let Some((warning_exe, warning_pid)) = self.warning_active.clone() {
            if !visible_exes.contains(&warning_exe) || !process_exists(warning_pid) {
                self.warning_active = None;
                hide_limit_overlay();
            }
        }

        if self.focus_active {
            let mode = self.focus_mode.clone().unwrap_or(AppMode::Smart);

            for blocked in self.focus_apps.clone() {
                let visible = processes
                    .iter()
                    .any(|p| {
                    let running_path = std::path::Path::new(&p.exe);
                    let protected_path = std::path::Path::new(&blocked);

                    let running_name = running_path
                        .file_name()
                        .and_then(|name| name.to_str())
                        .unwrap_or(&p.exe);

                    let protected_name = protected_path
                        .file_name()
                        .and_then(|name| name.to_str())
                        .unwrap_or(&blocked);

                    p.exe.eq_ignore_ascii_case(&blocked)
                        || running_name.eq_ignore_ascii_case(protected_name)
                });

                if !visible {
                    continue;
                }

                match mode {
                    AppMode::Smart | AppMode::DeepFocus => {
                        self.close_matching_exe(&blocked, "Focus protection");
                    }
                    AppMode::Casual => {
                        if !self.warn_observed.contains(&blocked) {
                            self.warn_observed.insert(blocked.clone());

                            let warning_number = {
                                let entry = self
                                    .warn_reopen_counts
                                    .entry(blocked.clone())
                                    .or_insert(0);
                                *entry = entry.saturating_add(1);
                                *entry
                            };

                            if let Some(handle) = GLOBAL_APP.get() {
                                let _ = handle.emit(
                                    "focus-warning",
                                    serde_json::json!({
                                        "app": friendly_process_name(&blocked),
                                        "warning": warning_number,
                                        "mode": "Casual"
                                    }),
                                );
                            }

                        }
                    }
                }
            }
        }

        let rules: Vec<(String, AppLimit)> = self
            .data
            .settings
            .appLimits
            .iter()
            .map(|(exe, rule)| (exe.clone(), rule.clone()))
            .collect();

        for (configured_exe, rule) in rules {
            if !rule.enabled {
                continue;
            }

            if rule.scope == LimitScope::UntilDate {
                if let Some(expires) = rule
                    .expiresAt
                    .as_deref()
                    .and_then(|raw| DateTime::parse_from_rfc3339(raw).ok())
                {
                    if Utc::now() >= expires.with_timezone(&Utc) {
                        continue;
                    }
                }
            }

            let key = normalize_exe_target(&configured_exe);

            let matches: Vec<ProcessInfo> = processes
                .iter()
                .filter(|p| p.exe.eq_ignore_ascii_case(&configured_exe))
                .cloned()
                .collect();

            if matches.is_empty() {
                continue;
            }

            let visible_matches: Vec<ProcessInfo> = matches
                .iter()
                .filter(|p| visible_pids.contains(&p.pid))
                .cloned()
                .collect();

            let used_seconds = self.usage_for_rule(&configured_exe, &rule);
            let limit_seconds = u64::from(rule.dailyMinutes).saturating_mul(60);

            if used_seconds < limit_seconds {
                continue;
            }

            match rule.action {
                LimitAction::Warn => {
                    if !self.warn_observed.contains(&key) && !visible_matches.is_empty() {
                        let count = {
                            let entry =
                                self.warn_reopen_counts.entry(key.clone()).or_insert(0);
                            *entry = entry.saturating_add(1);
                            *entry
                        };

                        self.warn_observed.insert(key.clone());

                        if count > 3 {
                            self.close_matching_exe(
                                &configured_exe,
                                "Three warnings used - protection is now blocking this app",
                            );
                            self.warning_active = None;
                            hide_limit_overlay();
                        } else {
                            let pid = visible_matches[0].pid;
                            self.warning_active = Some((key.clone(), pid));

                            let app_name = friendly_process_name(&configured_exe);

                            show_limit_overlay(
                                &configured_exe,
                                &app_name,
                                pid,
                                count,
                            );

                            self.emit_limit(
                                configured_exe.clone(),
                                app_name,
                                format!(
                                    "Warning {} of 3 - close this app to continue",
                                    count
                                ),
                                used_seconds,
                                limit_seconds,
                            );
                        }
                    }
                }

                LimitAction::Close => {
                    if !self.close_triggered.contains(&key) {
                        self.close_triggered.insert(key.clone());
                        self.close_matching_exe(
                            &configured_exe,
                            "Limit reached - app closed",
                        );
                    }
                }

                LimitAction::Block => {
                    self.close_matching_exe(
                        &configured_exe,
                        "Limit reached - app blocked until the rule resets",
                    );
                }
            }
        }
    }

    fn emit_limit(
        &self,
        exe: String,
        app: String,
        reason: String,
        used: u64,
        limit: u64,
    ) {
        if let Some(handle) = GLOBAL_APP.get() {
            let _ = handle.emit(
                "app-limit-hit",
                serde_json::json!({
                    "exe": exe,
                    "app": app,
                    "reason": reason,
                    "usedMinutes": used / 60,
                    "limitMinutes": limit / 60
                }),
            );
        }
    }

    fn close_matching_exe(&mut self, exe: &str, reason: &str) {
        let exe = normalize_exe_target(exe);

        if !safe_exe(&exe) {
            return;
        }

        let pids: Vec<u32> = enumerate_processes()
            .into_iter()
            .filter(|p| p.exe.eq_ignore_ascii_case(&exe))
            .map(|p| p.pid)
            .collect();

        for pid in pids {
            terminate_process_tree(pid, &exe);
        }

        let should_finish = self
            .active
            .as_ref()
            .map(|active| {
                active.exe.eq_ignore_ascii_case(&exe)
                    || !process_exists(active.pid)
            })
            .unwrap_or(false);

        if should_finish {
            self.finish_active();
            self.active = None;
            self.data.current_app = None;
            self.data.current_exe = None;
            self.data.current_category = None;
            self.data.current_session_secs = 0;
        }

        let (used, limit) = self
            .data
            .settings
            .appLimits
            .iter()
            .find(|(configured, _)| normalize_exe_target(configured) == exe)
            .map(|(_, rule)| {
                (
                    self.usage_for_rule(&exe, rule),
                    u64::from(rule.dailyMinutes).saturating_mul(60),
                )
            })
            .unwrap_or((0, 0));

        self.emit_limit(
            exe.clone(),
            friendly_process_name(&exe),
            reason.to_string(),
            used,
            limit,
        );
    }
}

fn encode_url(input: &str) -> String {
    input
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.') {
                (b as char).to_string()
            } else {
                format!("%{:02X}", b)
            }
        })
        .collect()
}

fn show_limit_overlay(exe: &str, app_name: &str, pid: u32, reopen: u8) {
    let Some(app) = GLOBAL_APP.get() else {
        return;
    };

    let _ = app
        .get_webview_window("limit-warning")
        .map(|w| w.close());

    let url = format!(
        "overlay.html?type=limit&app={}&exe={}&pid={}&reopen={}",
        encode_url(app_name),
        encode_url(exe),
        pid,
        reopen
    );

    let _ = WebviewWindowBuilder::new(
        app,
        "limit-warning",
        WebviewUrl::App(url.into()),
    )
    .decorations(false)
    .resizable(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(true)
    .fullscreen(true)
    .build();
}

fn hide_limit_overlay() {
    if let Some(app) = GLOBAL_APP.get() {
        let _ = app
            .get_webview_window("limit-warning")
            .map(|w| w.close());
    }
}

fn process_exists(pid: u32) -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::{
            OpenProcess,
            PROCESS_QUERY_LIMITED_INFORMATION,
        };

        unsafe {
            match OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                Ok(handle) => {
                    let _ = CloseHandle(handle);
                    true
                }
                Err(_) => false,
            }
        }
    }

    #[cfg(not(windows))]
    {
        let _ = pid;
        false
    }
}

#[derive(Clone, Debug)]
struct ProcessInfo {
    pid: u32,
    exe: String,
}

#[cfg(windows)]
fn enumerate_processes() -> Vec<ProcessInfo> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot,
        Process32FirstW,
        Process32NextW,
        PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    let snapshot =
        unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };

    let Ok(snapshot) = snapshot else {
        return Vec::new();
    };

    let mut entry = PROCESSENTRY32W {
        dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };

    let mut result = Vec::new();

    unsafe {
        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let end = entry
                    .szExeFile
                    .iter()
                    .position(|c| *c == 0)
                    .unwrap_or(entry.szExeFile.len());

                let exe =
                    String::from_utf16_lossy(&entry.szExeFile[..end]);

                if entry.th32ProcessID != 0 && safe_exe(&exe) {
                    result.push(ProcessInfo {
                        pid: entry.th32ProcessID,
                        exe,
                    });
                }

                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }

        let _ = CloseHandle(snapshot);
    }

    result
}

#[cfg(not(windows))]
fn enumerate_processes() -> Vec<ProcessInfo> {
    Vec::new()
}

#[cfg(windows)]
fn terminate_process_tree(pid: u32, exe: &str) {
    if !safe_exe(exe) || pid == 0 {
        return;
    }

    let killed = std::process::Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .creation_flags(0x08000000)
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false);

    if killed {
        return;
    }

    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess,
        TerminateProcess,
        PROCESS_QUERY_LIMITED_INFORMATION,
        PROCESS_TERMINATE,
    };

    unsafe {
        if let Ok(handle) = OpenProcess(
            PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION,
            false,
            pid,
        ) {
            let _ = TerminateProcess(handle, 1);
            let _ = CloseHandle(handle);
        }
    }
}

#[cfg(not(windows))]
fn terminate_process_tree(pid: u32, _exe: &str) {
    let _ = std::process::Command::new("kill")
        .args(["-9", &pid.to_string()])
        .status();
}

#[derive(Clone)]
struct ForegroundInfo {
    exe: String,
    app_name: String,
    pid: u32,
}

fn auto_category(exe: &str) -> Category {
    let x = exe.to_ascii_lowercase();

    if [
        "code.exe",
        "devenv.exe",
        "idea64.exe",
        "pycharm64.exe",
        "notepad.exe",
        "excel.exe",
        "winword.exe",
        "powershell.exe",
        "cmd.exe",
    ]
    .iter()
    .any(|v| x == *v)
    {
        return Category::Productive;
    }

    if ["discord.exe", "whatsapp.exe", "telegram.exe", "slack.exe"]
        .iter()
        .any(|v| x == *v)
    {
        return Category::Communication;
    }

    if ["spotify.exe", "vlc.exe", "wmplayer.exe"]
        .iter()
        .any(|v| x == *v)
    {
        return Category::Media;
    }

    if ["chrome.exe", "msedge.exe", "firefox.exe", "opera.exe", "brave.exe"]
        .iter()
        .any(|v| x == *v)
    {
        return Category::Neutral;
    }

    Category::Neutral
}

#[cfg(windows)]
fn current_identity() -> Option<ForegroundInfo> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess,
        QueryFullProcessImageNameW,
        PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow,
        GetWindowThreadProcessId,
    };

    unsafe {
        let hwnd = GetForegroundWindow();

        if hwnd.is_invalid() {
            return None;
        }

        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));

        if pid == 0 {
            return None;
        }

        let handle =
            OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;

        let mut buffer = [0u16; 1024];
        let mut size = buffer.len() as u32;

        let ok = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            windows::core::PWSTR(buffer.as_mut_ptr()),
            &mut size,
        )
        .is_ok();

        let _ = CloseHandle(handle);

        if !ok {
            return None;
        }

        let path =
            String::from_utf16_lossy(&buffer[..size as usize]);

        let exe = std::path::Path::new(&path)
            .file_name()?
            .to_string_lossy()
            .to_string();

        if !safe_exe(&exe) {
            return None;
        }

        let app_name = std::path::Path::new(&exe)
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();

        Some(ForegroundInfo {
            exe,
            app_name,
            pid,
        })
    }
}

#[cfg(not(windows))]
fn current_identity() -> Option<ForegroundInfo> {
    None
}

#[cfg(windows)]
fn start_windows_hook() {
    use windows::Win32::UI::Accessibility::SetWinEventHook;
    use windows::Win32::UI::WindowsAndMessaging::{
        EVENT_SYSTEM_FOREGROUND,
        GetMessageW,
        MSG,
        WINEVENT_OUTOFCONTEXT,
    };

    unsafe {
        let _hook = SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            None,
            Some(win_event_proc),
            0,
            0,
            WINEVENT_OUTOFCONTEXT,
        );

        let mut msg = MSG::default();

        while GetMessageW(&mut msg, None, 0, 0).as_bool() {}
    }
}

#[cfg(windows)]
unsafe extern "system" fn win_event_proc(
    _: windows::Win32::UI::Accessibility::HWINEVENTHOOK,
    event: u32,
    _: windows::Win32::Foundation::HWND,
    _: i32,
    _: i32,
    _: u32,
    _: u32,
) {
    use windows::Win32::UI::WindowsAndMessaging::EVENT_SYSTEM_FOREGROUND;

    if event != EVENT_SYSTEM_FOREGROUND {
        return;
    }

    if let Some(shared) = GLOBAL_TRACKER.get() {
        if let Ok(mut tracker) = shared.try_lock() {
            // The 1-second worker handles enforcement. Keep this event hook cheap
            // and non-blocking so Windows foreground events never wait on process work.
            tracker.refresh_foreground();
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RunningApp {
    name: String,
    exe: String,
    installed: bool,
}

fn friendly_process_name(exe: &str) -> String {
    match exe.to_ascii_lowercase().as_str() {
        "chrome.exe" => "Google Chrome".into(),
        "msedge.exe" => "Microsoft Edge".into(),
        "firefox.exe" => "Mozilla Firefox".into(),
        "code.exe" => "Visual Studio Code".into(),
        "powerpnt.exe" => "PowerPoint".into(),
        "winword.exe" => "Word".into(),
        "excel.exe" => "Excel".into(),
        "vlc.exe" => "VLC media player".into(),
        "snippingtool.exe" => "Snipping Tool".into(),
        "windowsterminal.exe" => "Windows Terminal".into(),
        "telegram.exe" => "Telegram".into(),
        "discord.exe" => "Discord".into(),
        "spotify.exe" => "Spotify".into(),
        "steam.exe" => "Steam".into(),
        "battle.net.exe" | "battlenet.exe" => "Battle.net".into(),
        "galaxyclient.exe" => "GOG Galaxy".into(),
        "obsidian.exe" => "Obsidian".into(),
        "python.exe" | "pythonw.exe" => "Python".into(),
        "fsquirt.exe" => "Bluetooth File Transfer".into(),
        _ => std::path::Path::new(exe)
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string(),
    }
}

#[cfg(windows)]
fn enumerate_visible_process_ids() -> HashSet<u32> {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows,
        GetWindowTextLengthW,
        GetWindowThreadProcessId,
        IsWindowVisible,
    };

    unsafe extern "system" fn collect(
        hwnd: HWND,
        context: LPARAM,
    ) -> BOOL {
        if IsWindowVisible(hwnd).as_bool() && GetWindowTextLengthW(hwnd) > 0 {
            let mut pid = 0u32;

            GetWindowThreadProcessId(hwnd, Some(&mut pid));

            if pid != 0 {
                let ids =
                    &mut *(context.0 as *mut HashSet<u32>);
                ids.insert(pid);
            }
        }

        BOOL(1)
    }

    let mut ids = HashSet::new();

    unsafe {
        let _ = EnumWindows(
            Some(collect),
            LPARAM(&mut ids as *mut HashSet<u32> as isize),
        );
    }

    ids
}

#[cfg(not(windows))]
fn enumerate_visible_process_ids() -> HashSet<u32> {
    HashSet::new()
}

#[cfg(windows)]
fn running_apps_for_windows() -> Vec<RunningApp> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess,
        QueryFullProcessImageNameW,
        PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    let pids = enumerate_visible_process_ids();
    let mut apps: HashMap<String, RunningApp> = HashMap::new();

    for pid in pids {
        unsafe {
            let Ok(handle) =
                OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
            else {
                continue;
            };

            let mut buffer = [0u16; 1024];
            let mut size = buffer.len() as u32;

            let result = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                windows::core::PWSTR(buffer.as_mut_ptr()),
                &mut size,
            );

            let _ = CloseHandle(handle);

            if result.is_err() {
                continue;
            }

            let path =
                String::from_utf16_lossy(&buffer[..size as usize]);

            // Keep built-in Windows tools out of the user app catalogue.
            // Bluetooth File Transfer is deliberately retained as a named utility.
            let windows_root = std::env::var("WINDIR")
                .unwrap_or_else(|_| "C:\\Windows".to_string())
                .to_ascii_lowercase();
            let normalized_path = path.to_ascii_lowercase();
            let windows_prefix = format!("{}\\", windows_root.trim_end_matches('\\'));
            if normalized_path.starts_with(&windows_prefix)
                && !path.to_ascii_lowercase().ends_with("\\fsquirt.exe")
            {
                continue;
            }

            let exe = std::path::Path::new(&path)
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string();

            if !safe_exe(&exe) {
                continue;
            }

            let key = exe.to_ascii_lowercase();

            apps.entry(key).or_insert_with(|| RunningApp {
                name: friendly_process_name(&exe),
                exe,
                installed: false,
            });
        }
    }

    let mut result: Vec<RunningApp> = apps.into_values().collect();

    result.sort_by(|a, b| {
        a.name
            .to_ascii_lowercase()
            .cmp(&b.name.to_ascii_lowercase())
    });

    result
}

#[cfg(not(windows))]
fn running_apps_for_windows() -> Vec<RunningApp> {
    Vec::new()
}

#[cfg(windows)]
fn installed_apps_for_windows() -> Vec<RunningApp> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let script = r#"
$roots = @(
  "$env:APPDATA\Microsoft\Windows\Start Menu\Programs",
  "$env:USERPROFILE\Desktop",
  "$env:ProgramData\Microsoft\Windows\Start Menu\Programs",
  "$env:PUBLIC\Desktop"
) | Where-Object { Test-Path $_ } | Select-Object -Unique

$ws = New-Object -ComObject WScript.Shell

$items = foreach ($root in $roots) {
  Get-ChildItem -Path $root -Filter *.lnk -File -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      $shortcut = $ws.CreateShortcut($_.FullName)
      $target = $shortcut.TargetPath

      if (
        $target -and
        [IO.Path]::GetExtension($target) -ieq '.exe' -and
        ($target -notlike "$env:WINDIR\*")
      ) {
        $exe = [IO.Path]::GetFileName($target)

        if ($exe -notmatch '^(?i:uninstall|unins.*|setup|update|updater|bootstrapper).*\.exe$') {
          [PSCustomObject]@{
            Name = $_.BaseName
            Exe  = $exe
          }
        }
      }
    } catch {}
  }
}

# Add apps that register their executable in Windows uninstall metadata
# even when they do not create a Start Menu shortcut.
$uninstallRoots = @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
)
$registryItems = foreach ($root in $uninstallRoots) {
  if (Test-Path $root) {
    foreach ($entryKey in (Get-ChildItem -Path $root -ErrorAction SilentlyContinue)) {
      try {
        $entry = Get-ItemProperty -LiteralPath $entryKey.PSPath -ErrorAction Stop
        $displayName = [string]$entry.DisplayName
        $displayIcon = [string]$entry.DisplayIcon
        if ($displayName -and $displayIcon) {
          $iconPath = $displayIcon.Trim()
          if ($iconPath.StartsWith('"')) {
            $iconPath = ($iconPath -split '"')[1]
          } else {
            $iconPath = $iconPath -replace ',\s*-?\d+$', ''
          }
          if (
            $iconPath -and
            [IO.Path]::GetExtension($iconPath) -ieq '.exe' -and
            (Test-Path -LiteralPath $iconPath) -and
            ($iconPath -notlike "$env:WINDIR\*")
          ) {
            $exe = [IO.Path]::GetFileName($iconPath)
            if ($exe -notmatch '^(?i:uninstall|unins.*|setup|update|updater|bootstrapper).*\.exe$') {
              [PSCustomObject]@{ Name = $displayName; Exe = $exe }
            }
          }
        }
      } catch {}
    }
  }
}
$items = @($items) + @($registryItems)

@($items | Where-Object { $_.Exe }) |
  Sort-Object Exe -Unique |
  ConvertTo-Json -Compress
"#;

    let output = std::process::Command::new("powershell.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-WindowStyle",
            "Hidden",
            "-Command",
            script,
        ])
        .output();

    let Ok(output) = output else {
        return Vec::new();
    };

    if !output.status.success() {
        return Vec::new();
    }

    let text = String::from_utf8_lossy(&output.stdout);

    let value: serde_json::Value =
        serde_json::from_str(text.trim())
            .unwrap_or(serde_json::Value::Array(Vec::new()));

    let array = match value {
        serde_json::Value::Array(items) => items,
        serde_json::Value::Object(_) => vec![value],
        _ => Vec::new(),
    };

    let mut apps = Vec::new();

    for item in array {
        let Some(exe) = item.get("Exe").and_then(|v| v.as_str()) else {
            continue;
        };

        let name = item
            .get("Name")
            .and_then(|v| v.as_str())
            .unwrap_or(exe);

        if safe_exe(exe) {
            let friendly = friendly_process_name(exe);
            let executable_label = std::path::Path::new(exe)
                .file_stem()
                .unwrap_or_default()
                .to_string_lossy();
            let canonical_label = match exe.to_ascii_lowercase().as_str() {
                "python.exe" | "pythonw.exe" => Some("Python"),
                "battle.net.exe" | "battlenet.exe" => Some("Battle.net"),
                "galaxyclient.exe" => Some("GOG Galaxy"),
                "obsidian.exe" => Some("Obsidian"),
                "fsquirt.exe" => Some("Bluetooth File Transfer"),
                _ => None,
            };
            let display_name = if let Some(label) = canonical_label {
                label.to_string()
            } else if !friendly.eq_ignore_ascii_case(&executable_label) || name.trim().is_empty() {
                friendly
            } else {
                name.to_string()
            };

            apps.push(RunningApp {
                name: display_name,
                exe: exe.to_string(),
                installed: true,
            });
        }
    }

    apps
}

#[cfg(not(windows))]
fn installed_apps_for_windows() -> Vec<RunningApp> {
    Vec::new()
}

fn protection_apps_for_windows() -> Vec<RunningApp> {
    let mut merged: HashMap<String, RunningApp> = HashMap::new();

    // Prefer installed shortcut metadata when an app is both installed and running.
    for app in installed_apps_for_windows()
        .into_iter()
        .chain(running_apps_for_windows())
    {
        if !safe_exe(&app.exe) {
            continue;
        }

        let key = app.exe.to_ascii_lowercase();
        merged.entry(key).or_insert(app);
    }

    for app in [
        RunningApp {
            name: "Google Chrome".into(),
            exe: "chrome.exe".into(),
            installed: false,
        },
        RunningApp {
            name: "Microsoft Edge".into(),
            exe: "msedge.exe".into(),
            installed: false,
        },
        RunningApp {
            name: "Mozilla Firefox".into(),
            exe: "firefox.exe".into(),
            installed: false,
        },
        RunningApp {
            name: "Discord".into(),
            exe: "discord.exe".into(),
            installed: false,
        },
        RunningApp {
            name: "Spotify".into(),
            exe: "spotify.exe".into(),
            installed: false,
        },
        RunningApp {
            name: "Steam".into(),
            exe: "steam.exe".into(),
            installed: false,
        },
        RunningApp {
            name: "Telegram".into(),
            exe: "telegram.exe".into(),
            installed: false,
        },
        RunningApp {
            name: "VLC media player".into(),
            exe: "vlc.exe".into(),
            installed: false,
        },
        RunningApp {
            name: "Battle.net".into(),
            exe: "Battle.net.exe".into(),
            installed: false,
        },
        RunningApp {
            name: "GOG Galaxy".into(),
            exe: "GalaxyClient.exe".into(),
            installed: false,
        },
        RunningApp {
            name: "Obsidian".into(),
            exe: "Obsidian.exe".into(),
            installed: false,
        },
        RunningApp {
            name: "Python".into(),
            exe: "python.exe".into(),
            installed: false,
        },
    ] {
        merged.entry(app.exe.to_ascii_lowercase()).or_insert(app);
    }

    let mut result: Vec<RunningApp> = merged.into_values().collect();

    result.sort_by(|a, b| {
        a.name
            .to_ascii_lowercase()
            .cmp(&b.name.to_ascii_lowercase())
    });

    result
}

#[tauri::command]
async fn get_protection_apps() -> Vec<RunningApp> {
    tauri::async_runtime::spawn_blocking(protection_apps_for_windows)
        .await
        .unwrap_or_default()
}

#[tauri::command]
fn get_running_apps() -> Vec<RunningApp> {
    running_apps_for_windows()
}

#[cfg(windows)]
fn extract_app_icon_base64(exe: String) -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    // safe_exe() restricts this value to simple executable filenames, so it is
    // safe to insert into this PowerShell single-quoted assignment.
    let script = r#"
Add-Type -AssemblyName System.Drawing
$path = $null

# First choice: the exact executable path of a currently running app.
try {
  $processName = [IO.Path]::GetFileNameWithoutExtension($Exe)
  $process = Get-Process -Name $processName -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and (Split-Path $_.Path -Leaf) -ieq $Exe } |
    Select-Object -First 1
  if ($process) { $path = $process.Path }

  # Elevated and packaged processes may hide Get-Process.Path.
  if (-not $path) {
    $process = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -ieq $Exe -and $_.ExecutablePath } |
      Select-Object -First 1
    if ($process) { $path = $process.ExecutablePath }
  }
} catch {}

# Resolve installed apps through the Windows App Paths registry.
if (-not $path) {
  $registryRoots = @(
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths'
  )
  foreach ($root in $registryRoots) {
    try {
      $candidate = (Get-ItemProperty -LiteralPath (Join-Path $root $Exe) -ErrorAction Stop).'(default)'
      if (-not $candidate) {
        $candidate = (Get-Item -LiteralPath (Join-Path $root $Exe) -ErrorAction Stop).GetValue('')
      }
      if ($candidate -and (Test-Path -LiteralPath $candidate)) { $path = $candidate; break }
    } catch {}
  }
}

# Resolve registered app icons when the executable has no App Paths entry.
if (-not $path) {
  $uninstallRoots = @(
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
  )
  foreach ($root in $uninstallRoots) {
    if (-not (Test-Path $root)) { continue }
    foreach ($entryKey in (Get-ChildItem -Path $root -ErrorAction SilentlyContinue)) {
      try {
        $entry = Get-ItemProperty -LiteralPath $entryKey.PSPath -ErrorAction Stop
        $iconText = [string]$entry.DisplayIcon
        if ($iconText) {
          $iconPath = $iconText.Trim()
          if ($iconPath.StartsWith('"')) {
            $iconPath = ($iconPath -split '"')[1]
          } else {
            $iconPath = $iconPath -replace ',\s*-?\d+$', ''
          }
          if (
            $iconPath -and
            [IO.Path]::GetExtension($iconPath) -ieq '.exe' -and
            [IO.Path]::GetFileName($iconPath) -ieq $Exe -and
            (Test-Path -LiteralPath $iconPath)
          ) {
            $path = $iconPath
            break
          }
        }
      } catch {}
    }
    if ($path) { break }
  }
}

# Last choice: resolve a Start Menu or Desktop shortcut to its target.
if (-not $path) {
  $roots = @(
    "$env:APPDATA\Microsoft\Windows\Start Menu\Programs",
    "$env:USERPROFILE\Desktop",
    "$env:ProgramData\Microsoft\Windows\Start Menu\Programs",
    "$env:PUBLIC\Desktop"
  ) | Where-Object { Test-Path -LiteralPath $_ }
  try { $shell = New-Object -ComObject WScript.Shell } catch { $shell = $null }
  if ($shell) {
    foreach ($root in $roots) {
      foreach ($file in (Get-ChildItem -LiteralPath $root -Filter '*.lnk' -File -Recurse -ErrorAction SilentlyContinue)) {
        try {
          $shortcut = $shell.CreateShortcut($file.FullName)
          if ($shortcut.TargetPath -and ([IO.Path]::GetFileName($shortcut.TargetPath) -ieq $Exe)) {
            $iconLocation = [string]$shortcut.IconLocation
            if ($iconLocation) {
              $iconCandidate = ($iconLocation -split ',')[0].Trim().Trim('"')
              if ($iconCandidate -and (Test-Path -LiteralPath $iconCandidate)) {
                $path = $iconCandidate
              }
            }
            if (-not $path -and (Test-Path -LiteralPath $shortcut.TargetPath)) {
              $path = $shortcut.TargetPath
            }
            if ($path) { break }
          }
        } catch {}
      }
      if ($path) { break }
    }
  }
}

if (-not $path -or -not (Test-Path -LiteralPath $path)) { exit 0 }
try {
  $icon = [Drawing.Icon]::ExtractAssociatedIcon($path)
  if (-not $icon) { exit 0 }
  $bitmap = $icon.ToBitmap()
  $stream = New-Object IO.MemoryStream
  $bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
  [Console]::Out.Write([Convert]::ToBase64String($stream.ToArray()))
  $stream.Dispose()
  $bitmap.Dispose()
  $icon.Dispose()
} catch { exit 0 }
"#;

    let command = format!("$Exe = '{}';\n{}", exe, script);
    let output = std::process::Command::new("powershell.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-WindowStyle",
            "Hidden",
            "-Command",
            &command,
        ])
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }
    let value = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if value.is_empty() || value.len() > 2_000_000 {
        None
    } else {
        Some(value)
    }
}

#[cfg(not(windows))]
fn extract_app_icon_base64(_exe:String)->Option<String>{None}

#[tauri::command]
async fn get_app_icon(exe:String)->Option<String>{
    if !safe_exe(&exe){return None;}
    tauri::async_runtime::spawn_blocking(move||extract_app_icon_base64(exe)).await.unwrap_or(None)
}

#[tauri::command]
async fn get_tracker_data(state: State<'_, AppState>) -> Result<TrackerData, String> {
    let shared = state.0.clone();

    tauri::async_runtime::spawn_blocking(move || {
        shared
            .lock()
            .map(|tracker| tracker.current_data())
            .map_err(|_| "The tracker data lock is unavailable.".to_string())
    })
    .await
    .map_err(|_| "The tracker data worker failed.".to_string())?
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    state: State<AppState>,
    mut settings: AppSettings,
) -> TrackerData {
    let arc = state.0.clone();

    settings.displayName = settings
        .displayName
        .trim()
        .chars()
        .take(28)
        .collect();

    if settings.displayName.is_empty() {
        settings.displayName = "Liba Bilancia".into();
    }

    let autostart_changed = {
        let mut tracker = arc.lock().unwrap();

        let coins = tracker.data.settings.coins;
        let owned_rewards = tracker.data.settings.ownedRewards.clone();
        let autostart_changed = tracker.data.settings.autostartEnabled != settings.autostartEnabled;

        settings.coins = coins;
        settings.ownedRewards = owned_rewards;

        tracker.data.settings = settings.clone();
        tracker.persist();
        autostart_changed
    };

    // Theme, display-name, and other setting saves should not call into the
    // Windows startup manager. Only update autostart when that option changed.
    if autostart_changed {
        let manager = app.autolaunch();
        if settings.autostartEnabled {
            let _ = manager.enable();
        } else {
            let _ = manager.disable();
        }
    }

    let data = {
        let tracker = arc.lock().unwrap();
        tracker.current_data()
    };

    data
}

#[tauri::command]
fn apply_activity_reward_grant(
    state: State<AppState>,
    grant_id: String,
    coins: u32,
) -> Result<TrackerData, String> {
    if grant_id.len() != 36
        || !grant_id.chars().all(|ch| ch.is_ascii_hexdigit() || ch == '-')
        || coins == 0
        || coins > 10_000
    {
        return Err("Invalid activity reward grant.".into());
    }

    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    if tracker.data.applied_activity_reward_grants.iter().any(|id| id == &grant_id) {
        // A previous attempt may have updated memory but failed to persist.
        // Retry the durable save before allowing the server to confirm delivery.
        tracker.persist_checked()?;
        return Ok(tracker.current_data());
    }

    tracker.data.settings.coins = tracker.data.settings.coins.saturating_add(coins);
    tracker.data.applied_activity_reward_grants.push(grant_id);
    // The caller confirms the server-side grant only after this durable save succeeds.
    tracker.persist_checked()?;
    Ok(tracker.current_data())
}

#[tauri::command]
fn save_category(
    state: State<AppState>,
    exe: String,
    category: String,
) -> TrackerData {
    let mut tracker = state.0.lock().unwrap();

    let parsed = match category.as_str() {
        "Productive" => Category::Productive,
        "Distracting" => Category::Distracting,
        "Communication" => Category::Communication,
        "Media" => Category::Media,
        _ => Category::Neutral,
    };

    let key = normalize_exe_target(&exe);

    tracker
        .data
        .settings
        .categoryOverrides
        .insert(key.clone(), parsed.clone());

    if let Some(active) = tracker.active.as_mut() {
        if normalize_exe_target(&active.exe) == key {
            active.category = parsed.clone();
            tracker.data.current_category = Some(parsed);
        }
    }

    tracker.persist();
    tracker.current_data()
}

#[tauri::command]
fn set_tracking_paused(
    state: State<AppState>,
    paused: bool,
) -> TrackerData {
    let mut tracker = state.0.lock().unwrap();

    if paused {
        tracker.finish_active();
        tracker.data.tracking_paused = true;
        tracker.data.current_app = None;
        tracker.data.current_exe = None;
        tracker.data.current_category = None;
        tracker.data.current_session_secs = 0;
        tracker.active = None;
    } else {
        tracker.data.tracking_paused = false;
        tracker.refresh_foreground();
    }

    tracker.persist();
    tracker.current_data()
}

fn wallet_owner_matches_user(
    data: &mut TrackerData,
    wallet_user_id: Option<&str>,
) -> Result<bool, String> {
    if let Some(user_id) = wallet_user_id {
        if user_id.len() != 36
            || !user_id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
            return Err("Invalid wallet account identifier.".into());
        }
    }
    if let Some(blocked_user) = data.wallet_device_blocked_user_id.as_deref() {
        match wallet_user_id {
            Some(current_user) if blocked_user == current_user => return Ok(false),
            None => return Ok(false),
            _ => {}
        }
    }
    match (data.wallet_owner_user_id.as_deref(), wallet_user_id) {
        (Some(owner), Some(user_id)) => Ok(owner == user_id),
        (Some(_), None) => Ok(false),
        (None, Some(user_id)) => {
            if user_id.len() != 36
                || !user_id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
            {
                return Err("Invalid wallet account identifier.".into());
            }
            data.wallet_owner_user_id = Some(user_id.to_string());
            Ok(true)
        }
        (None, None) => Ok(true),
    }
}

#[tauri::command]
fn complete_focus_session(
    _app: AppHandle,
    state: State<AppState>,
    minutes: u32,
    mode: String,
    transaction_id: String,
    wallet_user_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let mut tracker = state
        .0
        .lock()
        .map_err(|_| "tracker lock failed")?;

    if transaction_id.len() < 16 || transaction_id.len() > 80
        || !transaction_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Invalid Focus reward transaction ID.".into());
    }

    if tracker.data.applied_wallet_credit_transactions.iter().any(|id| id == &transaction_id)
        || tracker.data.wallet_outbox.iter().any(|item| item.transaction_id == transaction_id)
        || tracker.data.focus_sessions.iter().any(|item| item.id == transaction_id)
    {
        return Err("This Focus reward transaction has already been recorded.".into());
    }

    let safe_minutes = minutes.clamp(5, 480);
    let recent_streak =
        tracker.data.focus_sessions.iter().rev().take(7).count() as u32;

    // Focus reward weighting: Casual = 1.0x, Smart = 1.5x, Deep Focus = 2.0x.
    // Keep the calculation integer-based so online and offline rewards stay deterministic.
    let points = match mode.as_str() {
        "Deep Focus" => safe_minutes.saturating_mul(2),
        "Casual" => safe_minutes,
        _ => safe_minutes.saturating_mul(3).saturating_add(1) / 2,
    };
    let previous_data = tracker.data.clone();
    let wallet_owner_matches = wallet_owner_matches_user(&mut tracker.data, wallet_user_id.as_deref())?;
    let coins = if wallet_owner_matches {
        points.saturating_mul(2).saturating_add(recent_streak.saturating_mul(5))
    } else {
        0
    };

    let mode_enum = match mode.as_str() {
        "Deep Focus" => AppMode::DeepFocus,
        "Casual" => AppMode::Casual,
        _ => AppMode::Smart,
    };

    tracker.data.focus_sessions.push(FocusSession {
        id: transaction_id.clone(),
        minutes: safe_minutes,
        points,
        coins,
        completed_at: Utc::now().to_rfc3339(),
        mode: mode_enum,
    });

    tracker.data.settings.coins =
        tracker.data.settings.coins.saturating_add(coins);
    tracker.data.applied_wallet_credit_transactions.push(transaction_id.clone());
    if tracker.data.applied_wallet_credit_transactions.len() > 5000 {
        let drain = tracker.data.applied_wallet_credit_transactions.len() - 5000;
        tracker.data.applied_wallet_credit_transactions.drain(0..drain);
    }
    if coins > 0 {
        tracker.data.wallet_outbox.push(WalletOutboxItem {
            transaction_id: transaction_id.clone(),
            transaction_type: "pending_credit".into(),
            source_type: "focus_session".into(),
            source_id: transaction_id,
            amount: coins,
            created_at: Utc::now().to_rfc3339(),
            metadata: serde_json::json!({
                "minutes": safe_minutes,
                "points": points,
                "recent_streak": recent_streak.min(7),
                "mode": mode,
            }),
        });
    }

    if tracker.data.focus_sessions.len() > 1000 {
        let drain = tracker.data.focus_sessions.len() - 1000;
        tracker.data.focus_sessions.drain(0..drain);
    }

    if let Err(error) = tracker.persist_checked() {
        tracker.data = previous_data;
        return Err(error);
    }

    let data = tracker.current_data();

    Ok(serde_json::json!({
        "points": points,
        "coins": coins,
        "data": data
    }))
}

#[tauri::command]
fn set_focus_protection(
    _app: AppHandle,
    state: State<AppState>,
    active: bool,
    blockedApps: Vec<String>,
    mode: String,
) -> TrackerData {
    let mut tracker = state.0.lock().unwrap();

    tracker.focus_active = active;

    tracker.focus_mode = if active {
        Some(match mode.as_str() {
            "Deep Focus" => AppMode::DeepFocus,
            "Casual" => AppMode::Casual,
            _ => AppMode::Smart,
        })
    } else {
        None
    };

    tracker.focus_started =
        if active { Some(Utc::now()) } else { None };

    tracker.focus_apps = blockedApps
        .into_iter()
        .map(|x| normalize_exe_target(&x))
        .filter(|x| safe_exe(x))
        .collect();

    tracker.casual_focus_started.clear();

    tracker.data.settings.deepFocusBlockedApps =
        tracker.focus_apps.iter().cloned().collect();

    tracker.persist();

    if !active {
        hide_limit_overlay();
    }
    // Do not enumerate Windows processes synchronously in this UI command.
    // The background tracking worker applies Focus protection on its next
    // enforcement pass, keeping session startup responsive.

    tracker.current_data()
}

#[tauri::command]
fn force_close_policy_target(
    state: State<AppState>,
    pid: u32,
    exe: String,
) -> Result<(), String> {
    let mut tracker = state
        .0
        .lock()
        .map_err(|_| "tracker lock failed")?;

    let exe = normalize_exe_target(&exe);

    if !safe_exe(&exe) {
        return Err(
            "That process is not an allowed protection target.".into()
        );
    }

    terminate_process_tree(pid, &exe);
    tracker.close_matching_exe(
        &exe,
        "Closed by Liba Bilancia warning",
    );

    tracker.warning_active = None;
    hide_limit_overlay();

    Ok(())
}

#[tauri::command]
fn close_policy_overlay() -> Result<(), String> {
    hide_limit_overlay();
    Ok(())
}

#[tauri::command]
async fn save_app_limit(
    state: State<'_, AppState>,
    exe: String,
    limit: AppLimit,
) -> Result<TrackerData, String> {
    let key = normalize_exe_target(&exe);

    if !safe_exe(&key) {
        return Err(
            "That executable is not allowed as a protection target.".into()
        );
    }

    if limit.scope == LimitScope::UntilDate {
        let Some(expires) = limit.expiresAt.as_deref() else {
            return Err(
                "Choose an expiry date for this protection.".into()
            );
        };

        let expires = DateTime::parse_from_rfc3339(expires)
            .map_err(|_| "Invalid expiry date.")?;

        if expires.with_timezone(&Utc) <= Utc::now() {
            return Err(
                "The expiry date must be in the future.".into()
            );
        }
    }

    let shared = state.0.clone();

    tauri::async_runtime::spawn_blocking(move || -> Result<TrackerData, String> {
        let mut tracker = shared
            .lock()
            .map_err(|_| "tracker lock failed".to_string())?;

        let normalized = AppLimit {
            dailyMinutes: limit.dailyMinutes.max(1),
            action: limit.action,
            enabled: limit.enabled,
            scope: limit.scope,
            startedAt: Some(Utc::now().to_rfc3339()),
            expiresAt: limit.expiresAt,
        };

        tracker
            .data
            .settings
            .appLimits
            .retain(|existing, _| normalize_exe_target(existing) != key);

        tracker
            .data
            .settings
            .appLimits
            .insert(key.clone(), normalized);

        tracker.warn_observed.remove(&key);
        tracker.warn_reopen_counts.remove(&key);
        tracker.close_triggered.remove(&key);
        tracker.warning_active = None;

        // The background worker applies the changed rule. Do not scan processes
        // or close apps inside this UI command.
        tracker.persist();
        Ok(tracker.current_data())
    })
    .await
    .map_err(|_| "The app-protection update worker failed.".to_string())?
}

#[tauri::command]
async fn remove_app_limit(
    state: State<'_, AppState>,
    exe: String,
) -> Result<TrackerData, String> {
    let shared = state.0.clone();
    let key = normalize_exe_target(&exe);

    tauri::async_runtime::spawn_blocking(move || -> Result<TrackerData, String> {
        let mut tracker = shared
            .lock()
            .map_err(|_| "The tracker data lock is unavailable.".to_string())?;

        let existing = tracker
            .data
            .settings
            .appLimits
            .keys()
            .find(|k| normalize_exe_target(k) == key)
            .cloned();

        if let Some(existing) = existing {
            tracker.data.settings.appLimits.remove(&existing);
        }

        tracker.close_triggered.remove(&key);
        tracker.warn_observed.remove(&key);
        tracker.warn_reopen_counts.remove(&key);

        // Removing a rule is a settings-only operation. Enforcement remains on
        // the background worker and is not run while the UI is waiting.
        tracker.persist();
        Ok(tracker.current_data())
    })
    .await
    .map_err(|_| "The app-protection removal worker failed.".to_string())?
}

#[tauri::command]
fn purchase_reward(
    state: State<AppState>,
    reward_id: String,
    transaction_id: String,
) -> Result<TrackerData, String> {
    let price = reward_price(&reward_id)
        .ok_or_else(|| "Unknown reward.".to_string())?;
    if transaction_id.len() < 16 || transaction_id.len() > 80
        || !transaction_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Invalid wallet purchase transaction ID.".into());
    }

    let mut tracker = state.0.lock().unwrap();
    if tracker.data.settings.ownedRewards.iter().any(|x| x == &reward_id) {
        return Ok(tracker.current_data());
    }
    if tracker.data.wallet_outbox.iter().any(|item| item.transaction_id == transaction_id) {
        return Err("This wallet purchase transaction has already been recorded.".into());
    }
    if tracker.data.settings.coins < price {
        return Err("You need more Balance Coins.".into());
    }
    if price > 0 && tracker.data.wallet_offline_allowance < price {
        return Err("Not enough offline spending allowance. Connect to the internet to reserve coins, or try a smaller purchase.".into());
    }

    let previous_data = tracker.data.clone();
    tracker.data.settings.coins -= price;
    tracker.data.settings.ownedRewards.push(reward_id.clone());
    if reward_id.starts_with("theme:") {
        tracker.data.settings.purchasedThemes.push(reward_id.clone());
    }
    if price > 0 {
        tracker.data.wallet_offline_allowance -= price;
        tracker.data.wallet_outbox.push(WalletOutboxItem {
            transaction_id,
            transaction_type: "pending_debit".into(),
            source_type: "reward_purchase".into(),
            source_id: reward_id.clone(),
            amount: price,
            created_at: Utc::now().to_rfc3339(),
            metadata: serde_json::json!({ "reward_id": reward_id }),
        });
    }

    if let Err(error) = tracker.persist_checked() {
        tracker.data = previous_data;
        return Err(error);
    }
    Ok(tracker.current_data())
}

#[tauri::command]
fn equip_reward(
    state: State<AppState>,
    rewardId: String,
) -> Result<TrackerData, String> {
    if reward_price(&rewardId).is_none() {
        return Err("Unknown reward.".into());
    }

    let mut tracker = state.0.lock().unwrap();

    if !tracker
        .data
        .settings
        .ownedRewards
        .contains(&rewardId)
    {
        return Err("Unlock this reward first.".into());
    }

    if rewardId.starts_with("theme:") {
        tracker.data.settings.theme = rewardId.clone();
    } else if rewardId.starts_with("frame:") {
        tracker.data.settings.equippedFrame = rewardId.clone();
    } else if rewardId.starts_with("effect:") {
        tracker.data.settings.equippedEffect = rewardId.clone();
    }

    tracker.persist();
    Ok(tracker.current_data())
}

fn wellbeing_progress(
    active: &ActiveWellbeing,
    duration: u64,
) -> u8 {
    let elapsed = active.started.elapsed().as_secs();

    ((elapsed.saturating_mul(100) / duration.max(1)).min(100)) as u8
}

#[tauri::command]
fn get_wellbeing_records(
    state: State<AppState>,
) -> Vec<WellbeingRecord> {
    state.0.lock().unwrap().data.wellbeing_records.clone()
}

fn record_wellbeing_start_stage(app: &AppHandle, id: &str, stage: &str) {
    if let Ok(path) = diagnostics_file_path(app) {
        let _ = append_diagnostics_line(
            &path,
            &format!(
                "{} | wellbeing.start.{} | activity={}",
                Utc::now().to_rfc3339(),
                stage,
                id
            ),
        );
    }
}

#[tauri::command]
fn start_wellbeing_activity(
    app: AppHandle,
    state: State<AppState>,
    id: String,
) -> Result<serde_json::Value, String> {
    record_wellbeing_start_stage(&app, &id, "native_enter");

    let duration = wellbeing_duration_secs(&id)
        .ok_or_else(|| "Unknown wellbeing activity.".to_string())?;
    record_wellbeing_start_stage(&app, &id, "duration_ready");

    record_wellbeing_start_stage(&app, &id, "lock_wait");
    let mut tracker = state
        .0
        .lock()
        .map_err(|_| "tracker lock failed")?;
    record_wellbeing_start_stage(&app, &id, "lock_acquired");

    let today = wellbeing_day_records(&tracker.data.wellbeing_records);
    record_wellbeing_start_stage(&app, &id, "records_checked");

    if today.len() >= 3 {
        return Err("Daily wellbeing reward limit reached.".into());
    }

    if today.iter().filter(|r| r.id == id).count() >= 2 {
        return Err(
            "You have already completed this activity twice today.".into(),
        );
    }

    if tracker.wellbeing_active.is_some() {
        return Err("A wellbeing activity is already running.".into());
    }

    tracker.wellbeing_active = Some(ActiveWellbeing {
        id: id.clone(),
        started: Instant::now(),
        completed_steps: 0,
        paused_at: None,
        paused_total: Duration::ZERO,
    });
    record_wellbeing_start_stage(&app, &id, "session_created");

    // Do not hold the shared tracker mutex while writing the final diagnostic.
    drop(tracker);
    record_wellbeing_start_stage(&app, &id, "native_ready");

    Ok(serde_json::json!({
        "id": id,
        "durationSecs": duration,
        "completedSteps": 0,
        "progress": 0
    }))
}

#[tauri::command]
fn advance_wellbeing_step(
    state: State<AppState>,
) -> Result<serde_json::Value, String> {
    let mut tracker = state
        .0
        .lock()
        .map_err(|_| "tracker lock failed")?;

    let Some(active) = tracker.wellbeing_active.as_mut() else {
        return Err(
            "No wellbeing activity is running.".into()
        );
    };

    let duration =
        wellbeing_duration_secs(&active.id).unwrap_or(180);

    let progress = {
        let elapsed = active.elapsed().as_secs();
        ((elapsed.saturating_mul(100) / duration.max(1)).min(100))
            as u8
    };

    let required = match active.completed_steps {
        0 => 25,
        1 => 50,
        2 => 75,
        _ => 100,
    };

    if progress < required {
        return Err(format!(
            "Complete at least {}% of the activity before continuing.",
            required
        ));
    }

    if active.completed_steps < 3 {
        active.completed_steps += 1;
    }

    Ok(serde_json::json!({
        "id": active.id,
        "durationSecs": duration,
        "completedSteps": active.completed_steps,
        "progress": progress
    }))
}

#[tauri::command]
fn set_wellbeing_paused(state: State<AppState>, paused: bool) -> Result<f64, String> {
    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    let Some(active) = tracker.wellbeing_active.as_mut() else {
        return Err("No wellbeing activity is running.".into());
    };
    if paused {
        if active.paused_at.is_none() {
            active.paused_at = Some(Instant::now());
        }
    } else if let Some(paused_at) = active.paused_at.take() {
        active.paused_total += paused_at.elapsed();
    }
    Ok(active.elapsed().as_secs_f64())
}

#[tauri::command]
fn cancel_wellbeing_activity(
    state: State<AppState>,
) -> Result<(), String> {
    let mut tracker = state
        .0
        .lock()
        .map_err(|_| "tracker lock failed")?;

    tracker.wellbeing_active = None;
    Ok(())
}

#[tauri::command]
fn complete_wellbeing_activity(
    state: State<AppState>,
    transaction_id: String,
    wallet_user_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let mut tracker = state
        .0
        .lock()
        .map_err(|_| "tracker lock failed")?;

    if transaction_id.len() < 16 || transaction_id.len() > 80
        || !transaction_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Invalid wellbeing reward transaction ID.".into());
    }

    if tracker.data.applied_wallet_credit_transactions.iter().any(|id| id == &transaction_id)
        || tracker.data.wallet_outbox.iter().any(|item| item.transaction_id == transaction_id) {
        return Err("This wellbeing reward transaction has already been recorded.".into());
    }

    let Some(active) = tracker.wellbeing_active.clone() else {
        return Err(
            "No wellbeing activity is running.".into()
        );
    };

    let duration =
        wellbeing_duration_secs(&active.id).unwrap_or(180);

    let elapsed = active.elapsed().as_secs();
    let progress =
        ((elapsed.saturating_mul(100) / duration.max(1)).min(100))
            as u8;

    if progress < 100 || active.completed_steps < 3 {
        return Err(
            "Finish the full activity and all steps first.".into()
        );
    }

    let today =
        wellbeing_day_records(&tracker.data.wellbeing_records);

    if today.len() >= 3 {
        tracker.wellbeing_active = None;
        return Err(
            "Daily wellbeing reward limit reached.".into()
        );
    }

    if today.iter().filter(|r| r.id == active.id).count() >= 2 {
        tracker.wellbeing_active = None;
        return Err(
            "This activity has already been rewarded twice today."
                .into(),
        );
    }

    let previous_data = tracker.data.clone();
    let wallet_owner_matches = wallet_owner_matches_user(&mut tracker.data, wallet_user_id.as_deref())?;
    let coins = if wallet_owner_matches { wellbeing_coins(duration) } else { 0 };

    let record = WellbeingRecord {
        id: active.id.clone(),
        completed_at: Utc::now().to_rfc3339(),
        duration_secs: duration,
        coins,
    };

    tracker.data.wellbeing_records.push(record.clone());
    tracker.data.settings.coins =
        tracker.data.settings.coins.saturating_add(coins);
    tracker.data.applied_wallet_credit_transactions.push(transaction_id.clone());
    if tracker.data.applied_wallet_credit_transactions.len() > 5000 {
        let drain = tracker.data.applied_wallet_credit_transactions.len() - 5000;
        tracker.data.applied_wallet_credit_transactions.drain(0..drain);
    }
    if coins > 0 {
        tracker.data.wallet_outbox.push(WalletOutboxItem {
            transaction_id: transaction_id.clone(),
            transaction_type: "pending_credit".into(),
            source_type: "wellbeing_completion".into(),
            source_id: format!("{}:{}", active.id, transaction_id),
            amount: coins,
            created_at: record.completed_at.clone(),
            metadata: serde_json::json!({
                "activity_id": active.id.clone(),
                "duration_secs": duration,
            }),
        });
    }
    tracker.wellbeing_active = None;

    if tracker.data.wellbeing_records.len() > 1000 {
        let drain =
            tracker.data.wellbeing_records.len() - 1000;
        tracker.data.wellbeing_records.drain(0..drain);
    }

    if let Err(error) = tracker.persist_checked() {
        tracker.data = previous_data;
        tracker.wellbeing_active = Some(active);
        return Err(error);
    }

    Ok(serde_json::json!({
        "record": record,
        "coins": coins,
        "data": tracker.current_data()
    }))
}

#[tauri::command]
fn apply_challenge_reward(
    state: State<AppState>,
    transaction_id: String,
    challenge_id: String,
    challenge_type: String,
    amount: u32,
    wallet_user_id: Option<String>,
) -> Result<TrackerData, String> {
    let expected = match challenge_type.as_str() {
        "two-strong-sessions" => 80,
        "three-sessions-today" => 90,
        "ninety-minutes-today" => 110,
        "sixty-minutes-today" => 75,
        "streak-builder" => 120,
        "five-day-streak" => 180,
        "five-days-week" => 200,
        "three-sessions-week" => 100,
        "five-sessions-week" => 130,
        "one-eighty-minutes-week" => 160,
        "ten-sessions-week" => 220,
        "two-hours-today" => 150,
        _ => return Err("Unknown challenge reward.".into()),
    };
    if amount != expected
        || transaction_id.len() < 16 || transaction_id.len() > 80
        || !transaction_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        || challenge_id.is_empty() || challenge_id.len() > 160
    {
        return Err("Invalid challenge reward transaction.".into());
    }

    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    if tracker.data.applied_wallet_credit_transactions.iter().any(|id| id == &transaction_id) {
        return Ok(tracker.current_data());
    }
    if tracker.data.wallet_outbox.iter().any(|item| item.transaction_id == transaction_id) {
        return Ok(tracker.current_data());
    }

    let previous_data = tracker.data.clone();
    if !wallet_owner_matches_user(&mut tracker.data, wallet_user_id.as_deref())? {
        return Err("This device's Balance Coin wallet belongs to a different signed-in account. Switch to the original account to claim this reward.".into());
    }
    tracker.data.settings.coins = tracker.data.settings.coins.saturating_add(amount);
    tracker.data.applied_wallet_credit_transactions.push(transaction_id.clone());
    if tracker.data.applied_wallet_credit_transactions.len() > 5000 {
        let drain = tracker.data.applied_wallet_credit_transactions.len() - 5000;
        tracker.data.applied_wallet_credit_transactions.drain(0..drain);
    }
    tracker.data.wallet_outbox.push(WalletOutboxItem {
        transaction_id,
        transaction_type: "pending_credit".into(),
        source_type: "challenge_reward".into(),
        source_id: challenge_id.clone(),
        amount,
        created_at: Utc::now().to_rfc3339(),
        metadata: serde_json::json!({
            "challenge_type": challenge_type,
            "challenge_id": challenge_id,
        }),
    });

    if let Err(error) = tracker.persist_checked() {
        tracker.data = previous_data;
        return Err(error);
    }
    Ok(tracker.current_data())
}

#[tauri::command]
fn claim_wallet_owner(
    state: State<AppState>,
    user_id: String,
) -> Result<TrackerData, String> {
    if user_id.len() != 36
        || !user_id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
    {
        return Err("Invalid wallet account identifier.".into());
    }

    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    if let Some(owner) = tracker.data.wallet_owner_user_id.as_deref() {
        if owner != user_id {
            return Err("This local Balance Coin wallet belongs to another signed-in account. Sign in with the original account on this device.".into());
        }
        return Ok(tracker.current_data());
    }

    let previous_data = tracker.data.clone();
    tracker.data.wallet_owner_user_id = Some(user_id);
    if let Err(error) = tracker.persist_checked() {
        tracker.data = previous_data;
        return Err(error);
    }
    Ok(tracker.current_data())
}

#[tauri::command]
fn set_wallet_device_blocked(
    state: State<AppState>,
    user_id: Option<String>,
) -> Result<TrackerData, String> {
    if let Some(ref id) = user_id {
        if id.len() != 36 || !id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
            return Err("Invalid wallet account identifier.".into());
        }
    }
    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    let previous_data = tracker.data.clone();
    tracker.data.wallet_device_blocked_user_id = user_id;
    if let Err(error) = tracker.persist_checked() {
        tracker.data = previous_data;
        return Err(error);
    }
    Ok(tracker.current_data())
}

fn is_pristine_secondary_wallet(data: &TrackerData) -> bool {
    data.settings.coins == 0
        && data.wallet_outbox.is_empty()
        && data.wallet_offline_allowance == 0
        && data.applied_activity_reward_grants.is_empty()
        && data.applied_wallet_credit_transactions.is_empty()
        && data.focus_sessions.is_empty()
        && data.wellbeing_records.is_empty()
        && data.settings.ownedRewards == free_theme_ids()
        && data.settings.purchasedThemes == vec!["theme:obsidian".to_string()]
}

fn apply_server_wallet_snapshot_data(
    data: &mut TrackerData,
    user_id: &str,
    balance: u64,
    version: u64,
    allow_legacy_import: bool,
) -> Result<(), String> {
    if user_id.len() != 36
        || !user_id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err("Invalid wallet account identifier.".into());
    }
    if balance > 2_000_000_000 {
        return Err("The server returned an invalid Balance Coin balance.".into());
    }
    if data.wallet_owner_user_id.as_deref() != Some(user_id) {
        return Err("The local wallet is not bound to this signed-in account.".into());
    }
    if !data.wallet_outbox.is_empty() {
        return Err("Pending wallet transactions must sync before the server balance can be applied.".into());
    }
    if data.wallet_server_version.is_none()
        && !allow_legacy_import
        && !is_pristine_secondary_wallet(data) {
        return Err("This device has an older local wallet that needs reconciliation before it can join the server wallet.".into());
    }

    data.settings.coins = balance as u32;
    data.wallet_server_version = Some(version);
    data.wallet_device_blocked_user_id = None;
    Ok(())
}

#[tauri::command]
fn apply_server_wallet_snapshot(
    state: State<AppState>,
    user_id: String,
    balance: u64,
    version: u64,
    allow_legacy_import: bool,
) -> Result<TrackerData, String> {
    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    let previous_data = tracker.data.clone();
    apply_server_wallet_snapshot_data(
        &mut tracker.data,
        &user_id,
        balance,
        version,
        allow_legacy_import,
    )?;
    if let Err(error) = tracker.persist_checked() {
        tracker.data = previous_data;
        return Err(error);
    }
    Ok(tracker.current_data())
}

fn merge_server_reward_inventory_data(
    data: &mut TrackerData,
    user_id: &str,
    reward_ids: &[String],
) -> Result<bool, String> {
    if data.wallet_owner_user_id.as_deref() != Some(user_id)
        || data.wallet_server_version.is_none()
        || data.wallet_device_blocked_user_id.as_deref() == Some(user_id) {
        return Err("The server wallet must be enrolled before syncing reward ownership.".into());
    }
    if reward_ids.len() > 500 {
        return Err("The server returned too many purchased rewards.".into());
    }

    let mut changed = false;
    for reward_id in reward_ids {
        let valid_prefix = ["theme:", "frame:", "effect:", "focus-alarm:"]
            .iter()
            .any(|prefix| reward_id.starts_with(prefix) && reward_id.len() > prefix.len());
        if reward_id.len() > 160 || !valid_prefix {
            return Err("The server returned an invalid reward identifier.".into());
        }
        if !data.settings.ownedRewards.contains(reward_id) {
            data.settings.ownedRewards.push(reward_id.clone());
            changed = true;
        }
        if reward_id.starts_with("theme:")
            && !data.settings.purchasedThemes.contains(reward_id) {
            data.settings.purchasedThemes.push(reward_id.clone());
            changed = true;
        }
    }
    Ok(changed)
}

#[tauri::command]
fn sync_server_wallet_inventory(
    state: State<AppState>,
    user_id: String,
    reward_ids: Vec<String>,
) -> Result<TrackerData, String> {
    if user_id.len() != 36
        || !user_id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err("Invalid wallet account identifier.".into());
    }
    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    let previous_data = tracker.data.clone();
    let changed = merge_server_reward_inventory_data(
        &mut tracker.data,
        &user_id,
        &reward_ids,
    )?;
    if changed {
        if let Err(error) = tracker.persist_checked() {
            tracker.data = previous_data;
            return Err(error);
        }
    }
    Ok(tracker.current_data())
}

#[tauri::command]
fn set_wallet_offline_allowance(
    state: State<AppState>,
    amount: u32,
) -> Result<TrackerData, String> {
    if amount > 50_000 {
        return Err("Invalid offline spending allowance.".into());
    }
    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    let previous_data = tracker.data.clone();
    tracker.data.wallet_offline_allowance = amount;
    if let Err(error) = tracker.persist_checked() {
        tracker.data = previous_data;
        return Err(error);
    }
    Ok(tracker.current_data())
}

#[tauri::command]
fn queue_balance_coin_exchange(
    state: State<AppState>,
    amount: u32,
    transaction_id: String,
) -> Result<TrackerData, String> {
    if amount < 10 || amount > 3000 || amount % 10 != 0
        || transaction_id.len() < 16 || transaction_id.len() > 80
        || !transaction_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Choose a valid Balance Coin exchange.".into());
    }

    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    if let Some(existing) = tracker.data.wallet_outbox.iter().find(|item| item.transaction_id == transaction_id) {
        if existing.transaction_type == "pending_exchange"
            && existing.amount == amount
            && existing.source_type == "leaderboard_exchange" {
            return Ok(tracker.current_data());
        }
        return Err("This wallet transaction ID is already in use.".into());
    }
    if tracker.data.settings.coins < amount {
        return Err("You do not have enough Balance Coins.".into());
    }

    let previous_data = tracker.data.clone();
    tracker.data.settings.coins -= amount;
    tracker.data.wallet_outbox.push(WalletOutboxItem {
        transaction_id: transaction_id.clone(),
        transaction_type: "pending_exchange".into(),
        source_type: "leaderboard_exchange".into(),
        source_id: transaction_id,
        amount,
        created_at: Utc::now().to_rfc3339(),
        metadata: serde_json::json!({ "points": amount / 10 }),
    });

    if let Err(error) = tracker.persist_checked() {
        tracker.data = previous_data;
        return Err(error);
    }
    Ok(tracker.current_data())
}

#[tauri::command]
fn cancel_pending_wallet_exchange(
    state: State<AppState>,
    transaction_id: String,
) -> Result<TrackerData, String> {
    if transaction_id.len() < 16 || transaction_id.len() > 80
        || !transaction_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Invalid wallet exchange transaction ID.".into());
    }

    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    let Some(index) = tracker.data.wallet_outbox.iter().position(|item| {
        item.transaction_id == transaction_id && item.transaction_type == "pending_exchange"
    }) else {
        return Ok(tracker.current_data());
    };

    let previous_data = tracker.data.clone();
    let item = tracker.data.wallet_outbox.remove(index);
    tracker.data.settings.coins = tracker.data.settings.coins.saturating_add(item.amount);
    if let Err(error) = tracker.persist_checked() {
        tracker.data = previous_data;
        return Err(error);
    }
    Ok(tracker.current_data())
}

fn refund_pending_wallet_purchase_data(
    data: &mut TrackerData,
    transaction_id: &str,
) -> Result<bool, String> {
    let Some(index) = data.wallet_outbox.iter().position(|item| {
        item.transaction_id == transaction_id && item.transaction_type == "pending_debit"
    }) else {
        // Idempotent local retry: a previously resolved transaction is a no-op.
        return Ok(false);
    };

    let item = data.wallet_outbox[index].clone();
    if item.source_type != "reward_purchase" && item.source_type != "journal_cosmetic_purchase" {
        return Err("Only a pending catalogue purchase can be refunded this way.".into());
    }

    data.wallet_outbox.remove(index);
    data.settings.coins = data.settings.coins.saturating_add(item.amount);
    data.wallet_offline_allowance = data.wallet_offline_allowance.saturating_add(item.amount);
    Ok(true)
}

#[tauri::command]
fn refund_pending_wallet_purchase(
    state: State<AppState>,
    transaction_id: String,
) -> Result<TrackerData, String> {
    if transaction_id.len() < 16 || transaction_id.len() > 80
        || !transaction_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Invalid wallet purchase transaction ID.".into());
    }

    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    let previous_data = tracker.data.clone();
    let changed = refund_pending_wallet_purchase_data(&mut tracker.data, &transaction_id)?;
    if !changed {
        return Ok(tracker.current_data());
    }

    if let Err(error) = tracker.persist_checked() {
        tracker.data = previous_data;
        return Err(error);
    }
    Ok(tracker.current_data())
}

#[tauri::command]
fn spend_balance_coins_offline(
    state: State<AppState>,
    amount: u32,
    transaction_id: String,
    source_type: String,
    source_id: String,
    metadata: serde_json::Value,
) -> Result<TrackerData, String> {
    if amount == 0 || amount > 50_000
        || transaction_id.len() < 16 || transaction_id.len() > 80
        || !transaction_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        || source_type.is_empty() || source_type.len() > 60
        || source_id.is_empty() || source_id.len() > 160
        || !metadata.is_object() || metadata.to_string().len() > 4096
    {
        return Err("Invalid offline Balance Coin purchase.".into());
    }

    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    if tracker.data.wallet_outbox.iter().any(|item| item.transaction_id == transaction_id) {
        return Err("This wallet transaction has already been recorded.".into());
    }
    if tracker.data.settings.coins < amount {
        return Err("You do not have enough Balance Coins.".into());
    }
    if tracker.data.wallet_offline_allowance < amount {
        return Err("Not enough offline spending allowance. Connect to the internet to reserve coins.".into());
    }

    let previous_data = tracker.data.clone();
    tracker.data.settings.coins -= amount;
    tracker.data.wallet_offline_allowance -= amount;
    tracker.data.wallet_outbox.push(WalletOutboxItem {
        transaction_id,
        transaction_type: "pending_debit".into(),
        source_type,
        source_id,
        amount,
        created_at: Utc::now().to_rfc3339(),
        metadata,
    });

    if let Err(error) = tracker.persist_checked() {
        tracker.data = previous_data;
        return Err(error);
    }
    Ok(tracker.current_data())
}

#[tauri::command]
fn acknowledge_wallet_outbox_transactions(
    state: State<AppState>,
    transaction_ids: Vec<String>,
) -> Result<TrackerData, String> {
    if transaction_ids.is_empty() || transaction_ids.len() > 100 {
        return Err("Choose between 1 and 100 wallet transactions to acknowledge.".into());
    }
    if transaction_ids.iter().any(|id| {
        id.len() < 16 || id.len() > 80
            || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    }) {
        return Err("Invalid wallet transaction ID.".into());
    }

    let ids: HashSet<String> = transaction_ids.into_iter().collect();
    let mut tracker = state.0.lock().map_err(|_| "tracker lock failed")?;
    let previous_data = tracker.data.clone();
    tracker.data.wallet_outbox.retain(|item| !ids.contains(&item.transaction_id));

    if tracker.data.wallet_outbox.len() != previous_data.wallet_outbox.len() {
        if let Err(error) = tracker.persist_checked() {
            tracker.data = previous_data;
            return Err(error);
        }
    }

    Ok(tracker.current_data())
}

#[tauri::command]
fn delete_local_data(
    state: State<AppState>,
) -> TrackerData {
    let mut tracker = state.0.lock().unwrap();

    tracker.data.sessions.clear();
    tracker.data.focus_sessions.clear();
    tracker.data.settings.appLimits.clear();
    tracker.data.wellbeing_records.clear();
    tracker.wellbeing_active = None;
    tracker.close_triggered.clear();
    tracker.warn_observed.clear();
    tracker.warn_reopen_counts.clear();

    tracker.data.current_app = None;
    tracker.data.current_exe = None;
    tracker.data.current_category = None;
    tracker.data.current_session_secs = 0;

    tracker.persist();
    tracker.current_data()
}

#[tauri::command]
fn export_local_data(
    state: State<AppState>,
) -> String {
    serde_json::to_string_pretty(
        &state.0.lock().unwrap().data,
    )
    .unwrap_or_else(|_| "{}".into())
}

#[tauri::command]
fn hide_to_tray(
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn play_focus_alarm(path: String) -> Result<(), String> {
  #[cfg(target_os = "windows")]
  {
    let escaped = path.replace("'", "''");

    let script = format!(
      "$player = New-Object System.Media.SoundPlayer;        $player.SoundLocation = '{}';        $player.Load();        $player.PlaySync();",
      escaped
    );

    std::process::Command::new("powershell.exe")
      .args([
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        &script
      ])
      .spawn()
      .map(|_| ())
      .map_err(|e| format!("Could not start Focus alarm playback: {}", e))
  }

  #[cfg(not(target_os = "windows"))]
  {
    let _ = path;
    Err("Focus alarm playback is implemented for Windows.".to_string())
  }
}


fn diagnostics_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|dir| dir.join("diagnostics.log"))
        .map_err(|e| format!("Could not resolve diagnostics directory: {}", e))
}
fn append_diagnostics_line(path: &PathBuf, line: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    use std::io::Write;
    let safe_line: String = line.chars()
        .filter(|character| *character != '\n' && *character != '\r')
        .take(20_000)
        .collect();
    let mut file = fs::OpenOptions::new().create(true).append(true).open(path).map_err(|e| e.to_string())?;
    file.write_all(safe_line.as_bytes()).map_err(|e| e.to_string())?;
    file.write_all(b"\n").map_err(|e| e.to_string())?;
    file.sync_data().map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
fn write_diagnostic_log(app: AppHandle, payload: String) -> Result<(), String> {
    let path = diagnostics_file_path(&app)?;
    append_diagnostics_line(&path, &format!("{} | {}", Utc::now().to_rfc3339(), payload))
}
#[tauri::command]
fn read_diagnostic_log(app: AppHandle) -> Result<String, String> {
    let path = diagnostics_file_path(&app)?;
    if !path.exists() { return Ok(String::new()); }
    let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let lines: Vec<&str> = raw.lines().rev().take(200).collect();
    Ok(lines.into_iter().rev().collect::<Vec<_>>().join("\n"))
}
#[tauri::command]
fn clear_diagnostic_log(app: AppHandle) -> Result<(), String> {
    let path = diagnostics_file_path(&app)?;
    if path.exists() { fs::remove_file(path).map_err(|e| e.to_string())?; }
    Ok(())
}

fn show_or_restore_main_window(app: &AppHandle) -> Result<(), String> {
    let window = if let Some(existing) = app.get_webview_window("main") {
        existing
    } else {
        WebviewWindowBuilder::new(
            app,
            "main",
            WebviewUrl::App("index.html".into()),
        )
        .title("Liba Bilancia")
        .inner_size(1380.0, 860.0)
        .min_inner_size(1180.0, 720.0)
        .resizable(true)
        .visible(true)
        .build()
        .map_err(|error| format!("Could not recreate the main window: {}", error))?
    };

    window.show().map_err(|error| format!("Could not show the main window: {}", error))?;
    let _ = window.unminimize();
    window.set_focus().map_err(|error| format!("Could not focus the main window: {}", error))?;
    Ok(())
}


#[cfg(test)]
mod diagnostics_persistence_tests {
    use super::*;

    #[test]
    fn diagnostic_entry_is_readable_after_reopening_the_file() {
        let path = std::env::temp_dir().join(format!(
            "liba-bilancia-diagnostics-test-{}-{}.log",
            std::process::id(),
            Utc::now().timestamp_millis()
        ));

        append_diagnostics_line(&path, "diagnostic.test | persistent-write-check")
            .expect("diagnostic append should succeed");

        let reopened = fs::read_to_string(&path)
            .expect("diagnostic log should be readable after reopening");
        assert!(reopened.contains("diagnostic.test | persistent-write-check"));

        let _ = fs::remove_file(path);
    }
}



#[cfg(test)]
mod tracker_persistence_tests {
    use super::*;

    #[test]
    fn legacy_tracker_json_defaults_missing_wallet_outbox_and_focus_ids() {
        let legacy = serde_json::json!({
            "sessions": [],
            "focus_sessions": [{
                "minutes": 25,
                "points": 25,
                "coins": 50,
                "completed_at": "2026-01-01T00:00:00Z",
                "mode": "Casual"
            }],
            "current_app": null,
            "current_exe": null,
            "current_category": null,
            "current_session_secs": 0,
            "tracking_paused": false,
            "applied_activity_reward_grants": [],
            "settings": AppSettings::default()
        });
        let parsed: TrackerData = serde_json::from_value(legacy)
            .expect("legacy tracker data should remain readable");
        assert!(parsed.wallet_outbox.is_empty());
        assert!(parsed.wellbeing_records.is_empty());
        assert_eq!(parsed.wallet_offline_allowance, 0);
        assert_eq!(parsed.wallet_owner_user_id, None);
        assert_eq!(parsed.wallet_device_blocked_user_id, None);
        assert_eq!(parsed.focus_sessions[0].id, "");
    }

    #[test]
    fn server_wallet_snapshot_supports_clean_secondary_and_enrolled_devices() {
        let owner = "98b714b7-599a-4d7a-a3d6-16382acd8703";
        let mut data = TrackerData::default();
        data.wallet_owner_user_id = Some(owner.to_string());

        apply_server_wallet_snapshot_data(&mut data, owner, 708, 4, false)
            .expect("a clean secondary device should adopt the server balance");
        assert_eq!(data.settings.coins, 708);
        assert_eq!(data.wallet_server_version, Some(4));

        apply_server_wallet_snapshot_data(&mut data, owner, 650, 5, false)
            .expect("an enrolled device should refresh from the server");
        assert_eq!(data.settings.coins, 650);
        assert_eq!(data.wallet_server_version, Some(5));
    }

    #[test]
    fn server_wallet_snapshot_rejects_ambiguous_legacy_and_pending_state() {
        let owner = "98b714b7-599a-4d7a-a3d6-16382acd8703";
        let mut legacy = TrackerData::default();
        legacy.wallet_owner_user_id = Some(owner.to_string());
        legacy.settings.coins = 125;
        assert!(apply_server_wallet_snapshot_data(&mut legacy, owner, 708, 4, false).is_err());

        let mut pending = TrackerData::default();
        pending.wallet_owner_user_id = Some(owner.to_string());
        pending.wallet_outbox.push(WalletOutboxItem {
            transaction_id: "pending-wallet-transaction-0001".into(),
            transaction_type: "pending_debit".into(),
            source_type: "reward_purchase".into(),
            source_id: "theme:theme-011".into(),
            amount: 250,
            created_at: "2026-12-29T00:00:00Z".into(),
            metadata: serde_json::json!({}),
        });
        assert!(apply_server_wallet_snapshot_data(&mut pending, owner, 708, 4, true).is_err());
    }

    #[test]
    fn first_import_device_can_adopt_server_snapshot_without_overwriting_other_accounts() {
        let owner = "98b714b7-599a-4d7a-a3d6-16382acd8703";
        let other = "11111111-2222-4333-8444-555555555555";
        let mut data = TrackerData::default();
        data.wallet_owner_user_id = Some(owner.to_string());
        data.settings.coins = 500;
        apply_server_wallet_snapshot_data(&mut data, owner, 450, 7, true)
            .expect("the original import device should reconcile to the server balance");
        assert_eq!(data.settings.coins, 450);
        assert!(apply_server_wallet_snapshot_data(&mut data, other, 999, 8, true).is_err());
    }

    #[test]
    fn server_reward_inventory_merges_account_purchases_idempotently() {
        let owner = "98b714b7-599a-4d7a-a3d6-16382acd8703";
        let mut data = TrackerData::default();
        data.wallet_owner_user_id = Some(owner.to_string());
        data.wallet_server_version = Some(4);
        let ids = vec![
            "theme:theme-011".to_string(),
            "frame:frame-gold".to_string(),
            "focus-alarm:soft-bell".to_string(),
        ];

        assert!(merge_server_reward_inventory_data(&mut data, owner, &ids).unwrap());
        assert!(data.settings.ownedRewards.contains(&"theme:theme-011".to_string()));
        assert!(data.settings.purchasedThemes.contains(&"theme:theme-011".to_string()));
        assert!(data.settings.ownedRewards.contains(&"focus-alarm:soft-bell".to_string()));
        assert!(!merge_server_reward_inventory_data(&mut data, owner, &ids).unwrap());
    }

    #[test]
    fn server_reward_inventory_requires_enrollment_and_valid_catalogue_ids() {
        let owner = "98b714b7-599a-4d7a-a3d6-16382acd8703";
        let mut unregistered = TrackerData::default();
        unregistered.wallet_owner_user_id = Some(owner.to_string());
        assert!(merge_server_reward_inventory_data(
            &mut unregistered,
            owner,
            &["theme:theme-011".to_string()],
        ).is_err());

        let mut enrolled = TrackerData::default();
        enrolled.wallet_owner_user_id = Some(owner.to_string());
        enrolled.wallet_server_version = Some(1);
        assert!(merge_server_reward_inventory_data(
            &mut enrolled,
            owner,
            &["untrusted:reward".to_string()],
        ).is_err());
    }

    #[test]
    fn wallet_owner_binding_and_device_block_are_enforced() {
        let mut data = TrackerData::default();
        let owner = "98b714b7-599a-4d7a-a3d6-16382acd8703";
        let other = "11111111-2222-4333-8444-555555555555";

        assert!(wallet_owner_matches_user(&mut data, Some(owner)).unwrap());
        assert_eq!(data.wallet_owner_user_id.as_deref(), Some(owner));
        assert!(!wallet_owner_matches_user(&mut data, Some(other)).unwrap());
        assert!(!wallet_owner_matches_user(&mut data, None).unwrap());

        data.wallet_device_blocked_user_id = Some(owner.to_string());
        assert!(!wallet_owner_matches_user(&mut data, Some(owner)).unwrap());
        assert!(!wallet_owner_matches_user(&mut data, None).unwrap());
        assert!(wallet_owner_matches_user(&mut data, Some(other)).unwrap() == false);
    }

    #[test]
    fn wallet_outbox_survives_atomic_tracker_persistence() {
        let directory = std::env::temp_dir().join(format!(
            "liba-bilancia-wallet-outbox-test-{}-{}",
            std::process::id(),
            Utc::now().timestamp_millis()
        ));
        fs::create_dir_all(&directory).expect("test directory should be created");
        let path = directory.join("digital-balance.json");
        let mut data = TrackerData::default();
        data.wellbeing_records.push(WellbeingRecord {
            id: "box-breathing".into(),
            completed_at: "2026-01-01T00:00:00Z".into(),
            duration_secs: 180,
            coins: 6,
        });
        data.wallet_outbox.push(WalletOutboxItem {
            transaction_id: "test-wallet-transaction-0001".into(),
            transaction_type: "pending_credit".into(),
            source_type: "focus_session".into(),
            source_id: "test-wallet-transaction-0001".into(),
            amount: 50,
            created_at: "2026-01-01T00:00:00Z".into(),
            metadata: serde_json::json!({"minutes": 25, "mode": "Casual"}),
        });
        data.wallet_offline_allowance = 250;
        data.wallet_outbox.push(WalletOutboxItem {
            transaction_id: "test-wallet-spend-transaction-0002".into(),
            transaction_type: "pending_debit".into(),
            source_type: "reward_purchase".into(),
            source_id: "frame:gold".into(),
            amount: 45,
            created_at: "2026-01-01T00:01:00Z".into(),
            metadata: serde_json::json!({"reward_id": "frame:gold"}),
        });
        data.wallet_owner_user_id = Some("98b714b7-599a-4d7a-a3d6-16382acd8703".into());
        data.wallet_outbox.push(WalletOutboxItem {
            transaction_id: "test-wallet-exchange-transaction-0003".into(),
            transaction_type: "pending_exchange".into(),
            source_type: "leaderboard_exchange".into(),
            source_id: "test-wallet-exchange-transaction-0003".into(),
            amount: 100,
            created_at: "2026-01-01T00:02:00Z".into(),
            metadata: serde_json::json!({"points": 10}),
        });
        persist_tracker_data_atomically(&path, &data)
            .expect("wallet outbox should persist atomically");
        let reopened: TrackerData = serde_json::from_slice(
            &fs::read(&path).expect("wallet file should be readable")
        ).expect("wallet outbox should deserialize");
        assert_eq!(reopened.wallet_outbox.len(), 3);
        assert_eq!(reopened.wallet_outbox[0].amount, 50);
        assert_eq!(reopened.wallet_outbox[1].transaction_type, "pending_debit");
        assert_eq!(reopened.wallet_outbox[2].transaction_type, "pending_exchange");
        assert_eq!(reopened.wallet_owner_user_id.as_deref(), Some("98b714b7-599a-4d7a-a3d6-16382acd8703"));
        assert_eq!(reopened.wallet_offline_allowance, 250);
        assert_eq!(reopened.wellbeing_records.len(), 1);
        assert_eq!(reopened.wellbeing_records[0].id, "box-breathing");
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn atomic_tracker_persist_replaces_existing_file_with_valid_json() {
        let directory = std::env::temp_dir().join(format!(
            "liba-bilancia-atomic-persist-test-{}-{}",
            std::process::id(),
            Utc::now().timestamp_millis()
        ));
        fs::create_dir_all(&directory).expect("test directory should be created");
        let path = directory.join("digital-balance.json");
        fs::write(&path, b"{previous file content").expect("existing file should be created");

        let mut data = TrackerData::default();
        data.settings.coins = 1234;
        persist_tracker_data_atomically(&path, &data)
            .expect("atomic persistence should replace the existing file");

        let saved = fs::read_to_string(&path).expect("saved file should be readable");
        let reopened: TrackerData =
            serde_json::from_str(&saved).expect("saved file should contain valid tracker JSON");
        assert_eq!(reopened.settings.coins, 1234);

        let entries = fs::read_dir(&directory)
            .expect("test directory should be readable")
            .count();
        assert_eq!(entries, 1, "temporary file should be renamed away");

        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn pending_catalogue_purchase_refund_restores_coins_and_allowance_once() {
        let mut data = TrackerData::default();
        data.settings.coins = 500;
        data.wallet_offline_allowance = 75;
        data.wallet_outbox.push(WalletOutboxItem {
            transaction_id: "test-refund-purchase-transaction-0001".into(),
            transaction_type: "pending_debit".into(),
            source_type: "reward_purchase".into(),
            source_id: "focus-alarm:digital-chime".into(),
            amount: 150,
            created_at: "2026-12-29T13:00:00Z".into(),
            metadata: serde_json::json!({"item_id": "focus-alarm:digital-chime"}),
        });

        assert!(refund_pending_wallet_purchase_data(
            &mut data,
            "test-refund-purchase-transaction-0001",
        ).unwrap());
        assert_eq!(data.settings.coins, 650);
        assert_eq!(data.wallet_offline_allowance, 225);
        assert!(data.wallet_outbox.is_empty());

        assert!(!refund_pending_wallet_purchase_data(
            &mut data,
            "test-refund-purchase-transaction-0001",
        ).unwrap());
        assert_eq!(data.settings.coins, 650);
        assert_eq!(data.wallet_offline_allowance, 225);
        assert!(data.wallet_outbox.is_empty());
    }

    #[test]
    fn pending_journal_cosmetic_purchase_can_be_refunded() {
        let mut data = TrackerData::default();
        data.settings.coins = 100;
        data.wallet_offline_allowance = 20;
        data.wallet_outbox.push(WalletOutboxItem {
            transaction_id: "test-refund-journal-transaction-0002".into(),
            transaction_type: "pending_debit".into(),
            source_type: "journal_cosmetic_purchase".into(),
            source_id: "journal-cover:midnight".into(),
            amount: 30,
            created_at: "2026-12-29T13:00:00Z".into(),
            metadata: serde_json::json!({}),
        });

        assert!(refund_pending_wallet_purchase_data(
            &mut data,
            "test-refund-journal-transaction-0002",
        ).unwrap());
        assert_eq!(data.settings.coins, 130);
        assert_eq!(data.wallet_offline_allowance, 50);
        assert!(data.wallet_outbox.is_empty());
    }

    #[test]
    fn pending_non_purchase_debit_cannot_use_catalogue_refund() {
        let mut data = TrackerData::default();
        data.settings.coins = 100;
        data.wallet_offline_allowance = 20;
        data.wallet_outbox.push(WalletOutboxItem {
            transaction_id: "test-refund-invalid-transaction-0003".into(),
            transaction_type: "pending_debit".into(),
            source_type: "leaderboard_exchange".into(),
            source_id: "exchange-transaction".into(),
            amount: 30,
            created_at: "2026-12-29T13:00:00Z".into(),
            metadata: serde_json::json!({}),
        });

        let result = refund_pending_wallet_purchase_data(
            &mut data,
            "test-refund-invalid-transaction-0003",
        );
        assert!(result.is_err());
        assert_eq!(data.settings.coins, 100);
        assert_eq!(data.wallet_offline_allowance, 20);
        assert_eq!(data.wallet_outbox.len(), 1);
    }

    #[test]
    fn reward_price_matches_all_paid_profile_and_focus_catalogue_items() {
        let expected = [
            ("frame:neon", 300), ("frame:gold", 450), ("frame:prism", 900),
            ("frame:aurora", 650), ("frame:ember", 800), ("frame:cyber", 1100),
            ("frame:crystal", 1250), ("frame:royal", 1450), ("frame:inferno", 1350),
            ("frame:celestial", 1650), ("frame:shadow", 950), ("frame:electric", 1550),
            ("effect:orbit", 400), ("effect:pulse", 350), ("effect:matrix", 750),
            ("effect:nebula", 1200), ("effect:prism", 1500), ("effect:golden", 1800),
            ("effect:aurora", 1050), ("effect:starfield", 1350), ("effect:solar", 1450),
            ("effect:crystal", 1600), ("effect:cosmic", 1750),
            ("focus-alarm:default", 0), ("focus-alarm:soft-bell", 100),
            ("focus-alarm:digital-chime", 150), ("focus-alarm:aurora", 200),
            ("focus-alarm:aurora-rise", 250), ("focus-alarm:calm-steps", 250),
            ("focus-alarm:deep-chime", 250), ("focus-alarm:double-bell", 350),
            ("focus-alarm:focus-tone", 350), ("focus-alarm:gentle-pulse", 350),
            ("focus-alarm:glass-tick", 500), ("focus-alarm:horizon-bell", 500),
            ("focus-alarm:morning-glow", 500), ("focus-alarm:orbit-chime", 500),
            ("focus-alarm:quiet-echo", 700), ("focus-alarm:silver-bell", 700),
            ("focus-alarm:soft-triple", 700), ("focus-alarm:starlight", 900),
            ("focus-alarm:velvet-bloom", 900), ("focus-alarm:warm-pulse", 900),
            ("focus-alarm:zen-gong", 900),
        ];
        for (id, price) in expected {
            assert_eq!(reward_price(id), Some(price), "catalogue price mismatch for {id}");
        }
    }

    #[test]
    fn reward_price_keeps_theme_tiers_and_rejects_unknown_items() {
        assert_eq!(reward_price("theme:obsidian"), Some(0));
        assert_eq!(reward_price("theme:theme-011"), Some(250));
        assert_eq!(reward_price("theme:theme-093"), Some(3000));
        assert_eq!(reward_price("theme:theme-100"), Some(4820));
        assert_eq!(reward_price("theme:theme-101"), None);
        assert_eq!(reward_price("frame:not-a-real-frame"), None);
        assert_eq!(reward_price("focus-alarm:not-a-real-alarm"), None);
    }

}


pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Err(error) = show_or_restore_main_window(app) {
                if let Ok(path) = diagnostics_file_path(app) {
                    let _ = append_diagnostics_line(&path, &format!("{} | window.restore.error | {}", Utc::now().to_rfc3339(), error));
                }
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .setup(|app| {
            #[cfg(windows)]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let _ = app.deep_link().register_all();
            }

            let open_item =
                MenuItemBuilder::with_id(
                    "open",
                    "Open Liba Bilancia",
                )
                .build(app)?;

            let quit_item =
                MenuItemBuilder::with_id(
                    "quit",
                    "Quit Liba Bilancia",
                )
                .build(app)?;

            let tray_menu = MenuBuilder::new(app)
                .item(&open_item)
                .separator()
                .item(&quit_item)
                .build()?;

            let tray_icon = app
                .default_window_icon()
                .cloned()
                .expect(
                    "Liba Bilancia default icon is required for the system tray",
                );

            TrayIconBuilder::with_id(
                "digital-balance-tray",
            )
            .icon(tray_icon)
            .tooltip(
                "Liba Bilancia - running in the background",
            )
            .menu(&tray_menu)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, event| match event.id().as_ref() {
                "open" => {
                    if let Err(error) = show_or_restore_main_window(app) {
                        if let Ok(path) = diagnostics_file_path(app) {
                            let _ = append_diagnostics_line(&path, &format!("{} | window.restore.error | {}", Utc::now().to_rfc3339(), error));
                        }
                    }
                }
                "quit" => app.exit(0),
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    let app = tray.app_handle();
                    if let Err(error) = show_or_restore_main_window(&app) {
                        if let Ok(path) = diagnostics_file_path(&app) {
                            let _ = append_diagnostics_line(&path, &format!("{} | window.restore.error | {}", Utc::now().to_rfc3339(), error));
                        }
                    }
                }
            })
            .build(app)?;

            let path =
                app.path().app_data_dir()?.join(
                    "digital-balance.json",
                );

            let tracker = Tracker::load(path);
            let shared = Arc::new(Mutex::new(tracker));

            app.manage(AppState(shared.clone()));
            {
                let diagnostics_path = app.path().app_data_dir()?.join("diagnostics.log");
                if let Some(parent) = diagnostics_path.parent() { let _ = fs::create_dir_all(parent); }

                // A marker remains on disk if Windows or the process terminates
                // before Tauri emits a normal Exit event.
                let session_marker = app.path().app_data_dir()?.join("session.active");
                if session_marker.exists() {
                    let previous = fs::read_to_string(&session_marker).unwrap_or_else(|_| "previous session marker unreadable".to_string());
                    let _ = append_diagnostics_line(&diagnostics_path, &format!("{} | app.previous_session_unclean | {}", Utc::now().to_rfc3339(), previous));
                }
                let started_at = Utc::now().to_rfc3339();
                let _ = fs::write(&session_marker, format!("started_at={}", started_at));
                if let Ok(marker_file) = fs::OpenOptions::new().write(true).open(&session_marker) {
                    let _ = marker_file.sync_all();
                }
                let _ = append_diagnostics_line(&diagnostics_path, &format!("{} | app.session_started | started_at={}", started_at, started_at));

                let previous_hook = std::panic::take_hook();
                std::panic::set_hook(Box::new(move |panic_info| {
                    let raw_payload = if let Some(message) = panic_info.payload().downcast_ref::<&str>() {
                        (*message).to_string()
                    } else if let Some(message) = panic_info.payload().downcast_ref::<String>() {
                        message.clone()
                    } else { "Rust panic with non-string payload".to_string() };
                    let lower_payload = raw_payload.to_ascii_lowercase();
                    let payload = if ["password", "token", "secret", "authorization", "cookie", "api_key", "api-key"]
                        .iter()
                        .any(|sensitive| lower_payload.contains(sensitive))
                        || raw_payload.contains("eyJ")
                    {
                        "[redacted panic payload]".to_string()
                    } else {
                        raw_payload.replace('\n', " ").replace('\r', " ").chars().take(1000).collect()
                    };
                    let location = panic_info.location()
                        .map(|loc| format!("{}:{}:{}", loc.file(), loc.line(), loc.column()))
                        .unwrap_or_else(|| "unknown-location".to_string());
                    let line = format!("{} | rust.panic | {} | {}", Utc::now().to_rfc3339(), location, payload);
                    let _ = append_diagnostics_line(&diagnostics_path, &line);
                    previous_hook(panic_info);
                }));
            }


            let _ = GLOBAL_TRACKER.set(shared.clone());
            let _ = GLOBAL_APP.set(app.handle().clone());

            #[cfg(windows)]
            {
                thread::spawn(start_windows_hook);
            }

            thread::spawn(|| {
                let mut last_enforcement = Instant::now();

                loop {
                    thread::sleep(Duration::from_millis(1000));

                    if let Some(shared) = GLOBAL_TRACKER.get() {
                        // Keep foreground usage responsive every second, but run
                        // process/window enforcement less frequently. The scan
                        // performs multiple Windows API calls while holding the
                        // tracker lock, so doing it every second can starve UI work.
                        if let Ok(mut tracker) = shared.try_lock() {
                            tracker.refresh_foreground();

                            if last_enforcement.elapsed() >= Duration::from_secs(3) {
                                tracker.enforce_active();
                                last_enforcement = Instant::now();
                            }
                        }
                    }
                }
            });

            Ok(())
        });

    builder
        .invoke_handler(tauri::generate_handler![
            get_tracker_data,
            get_running_apps,
            get_protection_apps,
            get_app_icon,
            save_settings,
            apply_activity_reward_grant,
            save_category,
            set_tracking_paused,
            complete_focus_session,
            set_focus_protection,
            force_close_policy_target,
            close_policy_overlay,
            save_app_limit,
            remove_app_limit,
            purchase_reward,
            equip_reward,
            get_wellbeing_records,
            start_wellbeing_activity,
            advance_wellbeing_step,
            set_wellbeing_paused,
            cancel_wellbeing_activity,
            complete_wellbeing_activity,
            acknowledge_wallet_outbox_transactions,
            apply_challenge_reward,
            claim_wallet_owner,
            set_wallet_device_blocked,
            apply_server_wallet_snapshot,
            sync_server_wallet_inventory,
            set_wallet_offline_allowance,
            queue_balance_coin_exchange,
            cancel_pending_wallet_exchange,
            refund_pending_wallet_purchase,
            spend_balance_coins_offline,
            delete_local_data,
            export_local_data,
            hide_to_tray,
            quit_app,
      play_focus_alarm,
            write_diagnostic_log,
            read_diagnostic_log,
            clear_diagnostic_log,
])
        .build(tauri::generate_context!())
        .expect("error while building Liba Bilancia")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                if let Ok(data_dir) = app_handle.path().app_data_dir() {
                    let diagnostics_path = data_dir.join("diagnostics.log");
                    let _ = append_diagnostics_line(
                        &diagnostics_path,
                        &format!("{} | app.session_exit_clean | process_exit", Utc::now().to_rfc3339()),
                    );
                    let _ = fs::remove_file(data_dir.join("session.active"));
                }
            }
        });
}
