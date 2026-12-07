const fs = require('fs');
const path = require('path');

const root = process.cwd();
const appPath = path.join(root, 'src', 'App.tsx');
const cssPath = path.join(root, 'src', 'app.css');
const rustPath = path.join(root, 'src-tauri', 'src', 'lib.rs');
const resourceDir = path.join(root, 'src-tauri', 'resources', 'focus-alarms');
const assetSourceDir = path.join(__dirname, 'focus-alarms');
const migrationDir = path.join(root, 'supabase', 'migrations');
const migrationPath = path.join(migrationDir, '20261206152022_atomic_focus_and_exchange_season_points_v1.sql');

const alarmCatalog = [
  ['alarm:default','Default','default.wav',0,'A gentle two-tone completion chime.'],
  ['alarm:soft-bell','Soft Bell','soft-bell.wav',100,'Warm, rounded bell tones.'],
  ['alarm:double-bell','Double Bell','double-bell.wav',125,'A bright double-ring finish.'],
  ['alarm:digital-chime','Digital Chime','digital-chime.wav',150,'A clean three-note digital chime.'],
  ['alarm:gentle-pulse','Gentle Pulse','gentle-pulse.wav',175,'A soft pulsing completion tone.'],
  ['alarm:aurora-rise','Aurora Rise','aurora-rise.wav',200,'A smooth rising finish.'],
  ['alarm:glass-tick','Glass Tick','glass-tick.wav',225,'A light glass-like tick sequence.'],
  ['alarm:orbit-chime','Orbit Chime','orbit-chime.wav',250,'A spacious alternating chime.'],
  ['alarm:focus-tone','Focus Tone','focus-tone.wav',275,'A confident, focused finish.'],
  ['alarm:silver-bell','Silver Bell','silver-bell.wav',300,'A crisp high bell finish.'],
  ['alarm:warm-pulse','Warm Pulse','warm-pulse.wav',325,'A rounded warm pulse sequence.'],
  ['alarm:deep-chime','Deep Chime','deep-chime.wav',350,'A low resonant completion tone.'],
  ['alarm:morning-glow','Morning Glow','morning-glow.wav',400,'A bright uplifting finish.'],
  ['alarm:soft-triple','Soft Triple','soft-triple.wav',450,'Three quiet rounded notes.'],
  ['alarm:horizon-bell','Horizon Bell','horizon-bell.wav',500,'A wide airy bell sequence.'],
  ['alarm:quiet-echo','Quiet Echo','quiet-echo.wav',550,'A subtle echo-like finish.'],
  ['alarm:calm-steps','Calm Steps','calm-steps.wav',575,'Three steady focus steps.'],
  ['alarm:starlight','Starlight','starlight.wav',600,'A sparkling high chime.'],
  ['alarm:velvet-bloom','Velvet Bloom','velvet-bloom.wav',625,'A soft rounded bloom.'],
  ['alarm:zen-gong','Zen Gong','zen-gong.wav',650,'A low calm gong-like finish.'],
];

for (const file of [appPath, cssPath, rustPath]) {
  if (!fs.existsSync(file)) throw new Error(`Missing required file: ${file}`);
}
if (!fs.existsSync(assetSourceDir)) throw new Error(`Missing bundled focus alarm assets: ${assetSourceDir}`);

function timestamp() {
  return new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
}
function backup(file, label) {
  const out = `${file}.bak-v1.8.0-${label}-${timestamp()}`;
  fs.copyFileSync(file, out);
  console.log(`Backup: ${out}`);
}
function writeUtf8(file, value) {
  fs.writeFileSync(file, value, 'utf8');
}
function count(text, needle) {
  return text.split(needle).length - 1;
}
function mustFind(text, needle, label) {
  const n = count(text, needle);
  if (n !== 1) throw new Error(`Expected exactly one '${label}' anchor; found ${n}. No files were changed.`);
}

console.log('==============================================');
console.log('LIBA BILANCIA V1.8.0 ALARMS + SEASON REPAIR');
console.log('==============================================');

// ---------------------------------------------------------------------------
// 1) Original sound assets.
// ---------------------------------------------------------------------------
fs.mkdirSync(resourceDir, { recursive: true });
for (const [, , fileName] of alarmCatalog) {
  const src = path.join(assetSourceDir, fileName);
  if (!fs.existsSync(src)) throw new Error(`Missing alarm asset: ${fileName}`);
  fs.copyFileSync(src, path.join(resourceDir, fileName));
}
console.log(`Copied ${alarmCatalog.length} original WAV alarms into src-tauri/resources/focus-alarms.`);

// ---------------------------------------------------------------------------
// 2) Rust native Windows WAV playback. This is separate from the WebView and
//    therefore continues to work when the app is minimized/backgrounded.
// ---------------------------------------------------------------------------
let rust = fs.readFileSync(rustPath, 'utf8').replace(/\r\n/g, '\n');
if (!rust.includes('fn play_liba_focus_alarm(')) {
  const anchor = '#[tauri::command]\nfn hide_to_tray';
  mustFind(rust, anchor, 'hide_to_tray command');
  const command = String.raw`
#[tauri::command]
fn play_liba_focus_alarm(app: AppHandle, file_name: String) -> Result<(), String> {
    if file_name.is_empty()
        || file_name.len() > 128
        || file_name.contains("..")
        || file_name.contains('\\')
        || file_name.contains('/')
        || !file_name.to_ascii_lowercase().ends_with(".wav")
    {
        return Err("Invalid Focus alarm file.".into());
    }

    let mut candidates = Vec::new();
    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("focus-alarms").join(&file_name));
        candidates.push(resource_dir.join("resources").join("focus-alarms").join(&file_name));
    }
    if let Ok(current_dir) = std::env::current_dir() {
        candidates.push(current_dir.join("src-tauri").join("resources").join("focus-alarms").join(&file_name));
        candidates.push(current_dir.join("resources").join("focus-alarms").join(&file_name));
    }

    let sound_path = candidates
        .into_iter()
        .find(|candidate| candidate.is_file())
        .ok_or_else(|| format!("Focus alarm sound was not found: {}", file_name))?;

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                "$p=[Environment]::GetEnvironmentVariable('LIBA_FOCUS_ALARM'); $sp=New-Object System.Media.SoundPlayer; $sp.SoundLocation=$p; $sp.Load(); $sp.PlaySync();",
            ])
            .env("LIBA_FOCUS_ALARM", sound_path.to_string_lossy().to_string())
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|error| format!("Could not start Focus alarm audio: {}", error))?;
        return Ok(());
    }

    #[cfg(not(windows))]
    {
        let _ = sound_path;
        Err("Native Focus alarm audio is currently supported on Windows only.".into())
    }
}

`;
  rust = rust.replace(anchor, command + anchor);
}

if (!rust.includes('            play_liba_focus_alarm')) {
  const handlerAnchor = '            quit_app\n        ])';
  mustFind(rust, handlerAnchor, 'Tauri generate_handler quit_app entry');
  rust = rust.replace(handlerAnchor, '            quit_app,\n            play_liba_focus_alarm\n        ])');
}

// ---------------------------------------------------------------------------
// 3) App.tsx alarm catalog, native sound trigger, and dedicated tab.
// ---------------------------------------------------------------------------
let app = fs.readFileSync(appPath, 'utf8').replace(/\r\n/g, '\n');
const appOriginal = app;
const catalogText = `const LIBA_FOCUS_ALARMS = [\n${alarmCatalog.map(([id,name,file,price,description]) => `  { id: '${id}', name: '${name}', file: '${file}', price: ${price}, description: '${description}' },`).join('\n')}\n] as const;\ntype LibaFocusAlarm = (typeof LIBA_FOCUS_ALARMS)[number];\n\nfunction libaFocusAlarmOwnedKey(userId?: string | null) {\n  return \`liba-bilancia-focus-alarm-owned-v3:\${userId || 'local-device'}\`;\n}\nfunction libaFocusAlarmEquippedKey(userId?: string | null) {\n  return \`liba-bilancia-focus-alarm-equipped-v3:\${userId || 'local-device'}\`;\n}\nfunction readLibaFocusAlarmOwned(userId?: string | null) {\n  try {\n    const raw = localStorage.getItem(libaFocusAlarmOwnedKey(userId));\n    const parsed = raw ? JSON.parse(raw) as string[] : [];\n    return new Set(Array.isArray(parsed) ? parsed : []);\n  } catch {\n    return new Set<string>();\n  }\n}\nfunction readLibaFocusAlarmEquipped(userId?: string | null) {\n  try {\n    const value = localStorage.getItem(libaFocusAlarmEquippedKey(userId));\n    return value && LIBA_FOCUS_ALARMS.some(item => item.id === value) ? value : 'alarm:default';\n  } catch {\n    return 'alarm:default';\n  }\n}\nasync function playLibaFocusAlarm(userId?: string | null, alarmId?: string) {\n  const selected = alarmId || readLibaFocusAlarmEquipped(userId);\n  const alarm = LIBA_FOCUS_ALARMS.find(item => item.id === selected) || LIBA_FOCUS_ALARMS[0];\n  try {\n    await invoke('play_liba_focus_alarm', { fileName: alarm.file });\n  } catch (error) {\n    console.warn('Focus alarm sound failed:', error);\n  }\n}\n`;

if (!app.includes('const LIBA_FOCUS_ALARMS')) {
  const anchor = "const modes: AppMode[] = ['Casual', 'Smart', 'Deep Focus'];";
  mustFind(app, anchor, 'modes declaration');
  app = app.replace(anchor, anchor + '\n' + catalogText);
} else if (!app.includes('play_liba_focus_alarm')) {
  // Keep any existing v1.8 alarm UI intact; add the native playback helpers only.
  const typeAnchor = 'type LibaFocusAlarm';
  mustFind(app, typeAnchor, 'LibaFocusAlarm type');
  const insertAfter = app.indexOf('\n', app.indexOf(typeAnchor));
  app = app.slice(0, insertAfter + 1) + catalogText.slice(catalogText.indexOf('\n\nfunction')) + app.slice(insertAfter + 1);
}

// Ensure completion triggers native sound once.
if (!app.includes('play_liba_focus_alarm') && !app.includes('playLibaFocusAlarm(alarmUserId')) {
  const completion = "const result = await completeFocusSession(focusMinutes, data?.settings.mode ?? 'Smart');";
  mustFind(app, completion, 'Focus completion call');
  app = app.replace(completion, completion + "\n      const alarmUserId = user?.id || offlineProfile?.id || 'local-device';\n      void playLibaFocusAlarm(alarmUserId);");
} else if (!app.includes('playLibaFocusAlarm(alarmUserId')) {
  const completion = "const result = await completeFocusSession(focusMinutes, data?.settings.mode ?? 'Smart');";
  mustFind(app, completion, 'Focus completion call');
  app = app.replace(completion, completion + "\n      const alarmUserId = user?.id || offlineProfile?.id || 'local-device';\n      void playLibaFocusAlarm(alarmUserId);");
}

// RewardsPage signature: add setData + userId while preserving the current prop API.
const rewardSignature = /function RewardsPage\(\{[\s\S]*?\}:\{data:TrackerData;rewards:Reward\[\];filter:'theme'\|'frame'\|'effect';[\s\S]*?onExchange:\(coins:number\)=>Promise<void>\}\)\s*\{/;
if (!rewardSignature.test(app)) throw new Error('Could not find the current RewardsPage signature. No files were changed.');
app = app.replace(rewardSignature, `function RewardsPage({onExchange,data,setData,userId,rewards:catalog,filter,setFilter,search,setSearch,preview,onPreview,onBuy,onEquip,onApplyTheme,onResetPreview}:{data:TrackerData;setData:(value:TrackerData|null)=>void;userId:string;rewards:Reward[];filter:'theme'|'frame'|'effect';setFilter:(v:'theme'|'frame'|'effect')=>void;search:string;setSearch:(v:string)=>void;preview:string|null;onPreview:(id:string)=>void;onBuy:(r:Reward)=>Promise<void>;onEquip:(r:Reward)=>Promise<void>;onApplyTheme:(id:string)=>Promise<void>;onResetPreview:()=>void;onExchange:(coins:number)=>Promise<void>}) {`);

if (!app.includes('const [libaAlarmTab,setLibaAlarmTab]')) {
  const anchor = 'const owned=new Set(data.settings.ownedRewards);';
  mustFind(app, anchor, 'RewardsPage owned rewards');
  app = app.replace(anchor, 'const [libaAlarmTab,setLibaAlarmTab]=useState(false);\n  ' + anchor);
}

const oldTabs = "const tabs=[['theme','Themes'],['frame','Frames'],['effect','Focus effects']] as const;";
if (app.includes(oldTabs)) {
  app = app.replace(oldTabs, "const tabs=[['theme','Themes'],['frame','Frames'],['effect','Focus effects'],['alarm','Focus alarms']] as const;");
}

const oldTabsMarkup = '<div className="reward-tabs">{tabs.map(([id,label])=><button key={id} className={filter===id?\'active\':\'\'} onClick={()=>setFilter(id)}>{label}<small>{catalog.filter(r=>r.kind===id).length}</small></button>)}</div><div className="reward-search">';
const newTabsMarkup = '<div className="reward-tabs">{tabs.map(([id,label])=><button key={id} className={(id===\'alarm\'?libaAlarmTab:!libaAlarmTab&&filter===id)?\'active\':\'\'} onClick={()=>{if(id===\'alarm\'){setLibaAlarmTab(true);}else{setLibaAlarmTab(false);setFilter(id);}}}>{label}<small>{id===\'alarm\'?LIBA_FOCUS_ALARMS.length:catalog.filter(r=>r.kind===id).length}</small></button>)}</div><div className="reward-search">';
if (app.includes(oldTabsMarkup)) app = app.replace(oldTabsMarkup, newTabsMarkup);
else if (!app.includes("id==='alarm'?libaAlarmTab")) throw new Error('Could not find the current Reward Lab tabs markup. No files were changed.');

const rewardWrapper = 'return <div className="rewards-page rewards-v2">';
if (app.includes(rewardWrapper)) app = app.replace(rewardWrapper, "return <div className={`rewards-page rewards-v2 ${libaAlarmTab?'alarm-tab-active':''}`}>");

if (!app.includes('<LibaFocusAlarmPanel')) {
  const featuredAnchor = '{featured&&<div className="reward-feature"';
  mustFind(app, featuredAnchor, 'Reward Lab featured section');
  const panel = `
    <LibaFocusAlarmPanel data={data} setData={setData} userId={userId} active={libaAlarmTab} />\n    `;
  app = app.replace(featuredAnchor, panel + featuredAnchor);
}

const rewardsRender = "{view==='Rewards'&&<RewardsPage data={data} rewards={rewards} filter={shopFilter} setFilter={setShopFilter} search={themeSearch} setSearch={setThemeSearch} preview={themePreview} onPreview={beginThemePreview} onBuy={buyReward} onEquip={equip} onApplyTheme={applyTheme} onResetPreview={endThemePreview} onExchange={exchangeCoinsForLeaderboardPoints}/>}";
if (app.includes(rewardsRender)) {
  app = app.replace(rewardsRender, "{view==='Rewards'&&<RewardsPage data={data} setData={setData} userId={user?.id ?? offlineProfile?.id ?? 'local-device'} rewards={rewards} filter={shopFilter} setFilter={setShopFilter} search={themeSearch} setSearch={setThemeSearch} preview={themePreview} onPreview={beginThemePreview} onBuy={buyReward} onEquip={equip} onApplyTheme={applyTheme} onResetPreview={endThemePreview} onExchange={exchangeCoinsForLeaderboardPoints}/>}" );
} else if (!app.includes('user?.id ?? offlineProfile?.id ?? \'local-device\'} rewards={rewards}')) {
  throw new Error('Could not find main RewardsPage render call. No files were changed.');
}

if (!app.includes('function LibaFocusAlarmPanel(')) {
  const anchor = 'function ChallengesPage({';
  mustFind(app, anchor, 'ChallengesPage insertion');
  const panel = String.raw`
function LibaFocusAlarmPanel({data,setData,userId,active}:{data:TrackerData;setData:(value:TrackerData|null)=>void;userId:string;active:boolean}){
  const [owned,setOwned]=useState<Set<string>>(()=>readLibaFocusAlarmOwned(userId));
  const [equipped,setEquipped]=useState(()=>readLibaFocusAlarmEquipped(userId));
  const [busyId,setBusyId]=useState<string|null>(null);
  useEffect(()=>{
    setOwned(readLibaFocusAlarmOwned(userId));
    setEquipped(readLibaFocusAlarmEquipped(userId));
  },[userId]);
  if(!active) return null;
  const persistOwned=(next:Set<string>)=>{
    setOwned(next);
    localStorage.setItem(libaFocusAlarmOwnedKey(userId),JSON.stringify(Array.from(next)));
  };
  const equipAlarm=(id:string)=>{
    if(id!=='alarm:default'&&!owned.has(id)) return;
    localStorage.setItem(libaFocusAlarmEquippedKey(userId),id);
    setEquipped(id);
  };
  const buyAlarm=async(alarm:LibaFocusAlarm)=>{
    if(alarm.price===0||owned.has(alarm.id)){equipAlarm(alarm.id);return;}
    if(data.settings.coins<alarm.price||busyId) return;
    setBusyId(alarm.id);
    try{
      const nextData=await saveSettings({...data.settings,coins:data.settings.coins-alarm.price});
      const nextOwned=new Set(owned); nextOwned.add(alarm.id);
      persistOwned(nextOwned); setData(nextData); equipAlarm(alarm.id);
    }catch(error){ console.error('Focus alarm purchase failed:',error); }
    finally{setBusyId(null);}
  };
  return <section className="focus-alarm-lab panel" data-onboarding-target="focus-alarms">
    <div className="focus-alarm-lab-head"><div><span className="section-label">FOCUS COMPLETION ALARMS</span><h3>Choose how your Focus session ends.</h3><p>20 original Liba Bilancia tones. Preview any sound, unlock the ones you like, and equip one for the next Focus completion.</p></div><span className="mini-pill">{LIBA_FOCUS_ALARMS.length} sounds</span></div>
    <div className="focus-alarm-current"><div><span className="section-label">EQUIPPED</span><strong>{LIBA_FOCUS_ALARMS.find(item=>item.id===equipped)?.name||'Default'}</strong></div><button type="button" className="ghost-btn small" onClick={()=>void playLibaFocusAlarm(userId,equipped)}>Preview equipped</button></div>
    <div className="focus-alarm-grid">{LIBA_FOCUS_ALARMS.map(alarm=>{const isOwned=alarm.price===0||owned.has(alarm.id);const isEquipped=equipped===alarm.id;const insufficient=!isOwned&&data.settings.coins<alarm.price;return <article key={alarm.id} className={'focus-alarm-card panel '+(isEquipped?'equipped':'')}><button type="button" className="focus-alarm-art" onClick={()=>void playLibaFocusAlarm(userId,alarm.id)} aria-label={'Preview '+alarm.name}><span>♪</span></button><div className="focus-alarm-copy"><strong>{alarm.name}</strong><p>{alarm.description}</p></div><div className="focus-alarm-meta"><span>{alarm.price===0?'Free':alarm.price.toLocaleString()+' coins'}</span>{isEquipped?<button type="button" className="ghost-btn small" disabled>Equipped</button>:isOwned?<button type="button" className="ghost-btn small" onClick={()=>equipAlarm(alarm.id)}>Equip</button>:<button type="button" className="primary-btn small" disabled={insufficient||busyId!==null} onClick={()=>void buyAlarm(alarm)}>{busyId===alarm.id?'Unlocking…':insufficient?'Need '+(alarm.price-data.settings.coins).toLocaleString():'Unlock · '+alarm.price.toLocaleString()}</button>}</div></article>})}</div>
  </section>;
}
`;
  app = app.replace(anchor, panel + anchor);
}

// ---------------------------------------------------------------------------
// 4) CSS for the dedicated alarm tab.
// ---------------------------------------------------------------------------
let css = fs.readFileSync(cssPath, 'utf8').replace(/\r\n/g, '\n');
const cssMarker = '/* Liba Bilancia v1.8 Focus Alarm Lab v2 */';
if (!css.includes(cssMarker)) {
  css += `\n\n${cssMarker}\n.focus-alarm-lab{margin-top:16px;padding:17px!important}.focus-alarm-lab-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:14px}.focus-alarm-lab-head h3{margin:4px 0 5px;font-size:18px;letter-spacing:-.02em}.focus-alarm-lab-head p{margin:0;color:var(--muted);font-size:11px;max-width:680px;line-height:1.5}.focus-alarm-current{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:12px 13px;margin-bottom:14px;border:1px solid color-mix(in srgb,var(--accent) 26%,var(--line));border-radius:13px;background:color-mix(in srgb,var(--accent) 7%,var(--panel2))}.focus-alarm-current strong{display:block;margin-top:2px}.focus-alarm-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.focus-alarm-card{padding:11px!important;display:flex;flex-direction:column;gap:9px;min-width:0;transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease}.focus-alarm-card.equipped{border-color:color-mix(in srgb,var(--accent) 48%,var(--line));box-shadow:0 0 0 1px color-mix(in srgb,var(--accent) 15%,transparent),0 10px 28px rgba(0,0,0,.12)}.focus-alarm-art{width:100%;aspect-ratio:1.7;border:1px solid var(--line);border-radius:11px;background:linear-gradient(135deg,color-mix(in srgb,var(--accent) 18%,var(--panel2)),var(--panel2));color:var(--accent);font-size:28px;cursor:pointer;display:grid;place-items:center}.focus-alarm-copy{display:grid;gap:4px;min-height:72px}.focus-alarm-copy strong{font-size:12px}.focus-alarm-copy p{margin:0;color:var(--muted);font-size:9px;line-height:1.4}.focus-alarm-meta{display:flex;align-items:center;justify-content:space-between;gap:7px}.focus-alarm-meta>span{font-size:10px;font-weight:850;color:var(--text);white-space:nowrap}.rewards-v2.alarm-tab-active .reward-feature,.rewards-v2.alarm-tab-active .reward-status-row,.rewards-v2.alarm-tab-active .reward-grid-v2,.rewards-v2.alarm-tab-active .reward-search{display:none!important}@media (max-width:980px){.focus-alarm-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}@media (max-width:760px){.focus-alarm-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.focus-alarm-lab-head,.focus-alarm-current{align-items:flex-start;flex-direction:column}}@media (max-width:520px){.focus-alarm-grid{grid-template-columns:1fr}}\n`;
}

// ---------------------------------------------------------------------------
// 5) Local copy of the live Supabase migration for source-control parity.
//    It is already applied in the live project as 20261206152022.
// ---------------------------------------------------------------------------
const migrationSql = `-- Applied live as 20261206152022_atomic_focus_and_exchange_season_points_v1\n-- Focus and Balance-Coin exchanges now atomically advance Season Points.\n\ncreate or replace function public.award_focus_points(p_minutes integer)\nreturns integer\nlanguage plpgsql\nsecurity definer\nset search_path to 'public'\nas $function$\ndeclare\n  awarded integer;\n  v_user_id uuid := auth.uid();\nbegin\n  if v_user_id is null then raise exception 'Not authenticated'; end if;\n  if p_minutes is null or p_minutes <= 0 then return 0; end if;\n  awarded := least(p_minutes, 120);\n  update public.profiles set points = coalesce(points, 0) + awarded, updated_at = now() where id = v_user_id;\n  if not found then raise exception 'Profile not found.'; end if;\n  insert into public.season_progress (user_id, season_id, season_points, reward_claimed, updated_at)\n  values (v_user_id, 'season-01-first-light', awarded, false, now())\n  on conflict (user_id, season_id) do update set season_points = public.season_progress.season_points + excluded.season_points, updated_at = now();\n  return awarded;\nend;\n$function$;\nrevoke all on function public.award_focus_points(integer) from anon;\ngrant execute on function public.award_focus_points(integer) to authenticated;\n\ncreate or replace function public.exchange_balance_coins_for_points(p_coins integer, p_exchange_id uuid)\nreturns integer\nlanguage plpgsql\nsecurity definer\nset search_path to 'public'\nas $function$\ndeclare\n  v_user_id uuid := auth.uid();\n  v_exchange_date date := (now() at time zone 'utc')::date;\n  v_points integer;\n  v_used integer;\n  v_previous_coins integer;\n  v_previous_points integer;\nbegin\n  if v_user_id is null then raise exception 'You must be signed in.'; end if;\n  if p_exchange_id is null then raise exception 'Exchange could not be verified. Please try again.'; end if;\n  if p_coins is null or p_coins < 10 or p_coins > 3000 or mod(p_coins, 10) <> 0 then raise exception 'Exchange between 1 and 300 points using multiples of 10 Balance Coins.'; end if;\n  v_points := p_coins / 10;\n  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));\n  select coins_spent, points_awarded into v_previous_coins, v_previous_points from public.leaderboard_exchange_receipts where user_id = v_user_id and exchange_id = p_exchange_id;\n  if found then\n    if v_previous_coins <> p_coins then raise exception 'This exchange receipt was already used.'; end if;\n    return v_previous_points;\n  end if;\n  insert into public.leaderboard_exchange_daily_usage (user_id, exchange_date, points_exchanged) values (v_user_id, v_exchange_date, 0) on conflict (user_id, exchange_date) do nothing;\n  select points_exchanged into v_used from public.leaderboard_exchange_daily_usage where user_id = v_user_id and exchange_date = v_exchange_date for update;\n  if v_used + v_points > 300 then raise exception 'Daily exchange limit reached. You can exchange up to 300 leaderboard points per UTC day.'; end if;\n  update public.leaderboard_exchange_daily_usage set points_exchanged = v_used + v_points where user_id = v_user_id and exchange_date = v_exchange_date;\n  update public.profiles set points = coalesce(points, 0) + v_points, updated_at = now() where id = v_user_id;\n  if not found then raise exception 'Profile not found.'; end if;\n  insert into public.season_progress (user_id, season_id, season_points, reward_claimed, updated_at) values (v_user_id, 'season-01-first-light', v_points, false, now()) on conflict (user_id, season_id) do update set season_points = public.season_progress.season_points + excluded.season_points, updated_at = now();\n  insert into public.leaderboard_exchange_receipts (user_id, exchange_id, exchange_date, coins_spent, points_awarded) values (v_user_id, p_exchange_id, v_exchange_date, p_coins, v_points);\n  return v_points;\nend;\n$function$;\nrevoke all on function public.exchange_balance_coins_for_points(integer, uuid) from anon;\ngrant execute on function public.exchange_balance_coins_for_points(integer, uuid) to authenticated;\n`;

const changed = app !== appOriginal || css !== fs.readFileSync(cssPath, 'utf8') || !fs.existsSync(path.join(root, 'src-tauri', 'resources', 'focus-alarms', 'default.wav')) || !rust.includes('fn play_liba_focus_alarm(');
if (!changed) throw new Error('No safe changes detected; refusing to write.');

backup(appPath, 'alarms-season');
backup(cssPath, 'alarms-season');
backup(rustPath, 'alarms-season');
writeUtf8(appPath, app);
writeUtf8(cssPath, css);
writeUtf8(rustPath, rust);
fs.mkdirSync(migrationDir, { recursive: true });
if (!fs.existsSync(migrationPath)) writeUtf8(migrationPath, migrationSql);

for (const [file, marker] of [[appPath,'LIBA_FOCUS_ALARMS'],[appPath,'LibaFocusAlarmPanel'],[appPath,'playLibaFocusAlarm'],[rustPath,'fn play_liba_focus_alarm'],[cssPath,'Liba Bilancia v1.8 Focus Alarm Lab v2']]) {
  if (!fs.readFileSync(file,'utf8').includes(marker)) throw new Error(`Post-write validation failed: ${marker}`);
}
console.log('');
console.log('Focus Alarm + Season repair applied.');
console.log(`Added ${alarmCatalog.length} original alarm sounds.`);
console.log('Alarm tab is now separate from Themes, Frames, and Focus effects.');
console.log('Focus completion uses native Windows WAV playback.');
console.log('Season progression now includes Focus points and Balance-Coin exchange points.');
console.log('Affected account remains server-authoritative; no email-specific UI logic was added.');
console.log('Next: npm.cmd run build');
console.log('Then: npm.cmd run tauri dev');
