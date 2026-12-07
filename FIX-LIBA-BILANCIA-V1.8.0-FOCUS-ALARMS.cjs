const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = process.cwd();
const APP = path.join(ROOT, 'src', 'App.tsx');
const CARGO = path.join(ROOT, 'src-tauri', 'Cargo.toml');
const LIB = path.join(ROOT, 'src-tauri', 'src', 'lib.rs');
const TAURI = path.join(ROOT, 'src-tauri', 'tauri.conf.json');
const CAP_DIR = path.join(ROOT, 'src-tauri', 'capabilities');
const RES_DIR = path.join(ROOT, 'src-tauri', 'resources', 'focus-alarms');
const PUBLIC_DIR = path.join(ROOT, 'public', 'focus-alarms');

const ASSET_DIR = path.join(__dirname, 'focus-alarms');
const NOTIFICATION_VERSION = '2.3.1';
const alarms = [
  { id: 'focus-alarm:default', name: 'Default', price: 0 },
  { id: 'focus-alarm:soft-bell', name: 'Soft Bell', price: 100 },
  { id: 'focus-alarm:digital-chime', name: 'Digital Chime', price: 150 },
  { id: 'focus-alarm:aurora', name: 'Aurora', price: 200 },
];

function fail(message) {
  throw new Error(message);
}

function read(file) {
  if (!fs.existsSync(file)) fail(`Missing required file: ${file}`);
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

function write(file, value) {
  fs.writeFileSync(file, value, 'utf8');
}

function backup(file) {
  if (!fs.existsSync(file)) return;
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const target = `${file}.bak-v1.8.0-focus-alarms-${stamp}`;
  fs.copyFileSync(file, target);
  console.log(`Backup: ${target}`);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyAssets() {
  ensureDir(RES_DIR);
  ensureDir(PUBLIC_DIR);
  for (const alarm of ['default.wav', 'soft-bell.wav', 'digital-chime.wav', 'aurora.wav']) {
    const src = path.join(ASSET_DIR, alarm);
    if (!fs.existsSync(src)) fail(`Missing bundled alarm asset: ${src}`);
    fs.copyFileSync(src, path.join(RES_DIR, alarm));
    fs.copyFileSync(src, path.join(PUBLIC_DIR, alarm));
  }
}

function patchPackage() {
  const pkgPath = path.join(ROOT, 'package.json');
  const pkg = JSON.parse(read(pkgPath));
  pkg.dependencies = pkg.dependencies || {};
  if (pkg.dependencies['@tauri-apps/plugin-notification'] !== NOTIFICATION_VERSION) {
    pkg.dependencies['@tauri-apps/plugin-notification'] = NOTIFICATION_VERSION;
    write(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
    console.log(`Changed package.json: @tauri-apps/plugin-notification ${NOTIFICATION_VERSION}`);
  } else {
    console.log('package.json already has the notification plugin.');
  }
}

function patchCargo() {
  let cargo = read(CARGO);
  if (!/tauri-plugin-notification\s*=/.test(cargo)) {
    const anchor = 'tauri-plugin-opener = "2"';
    if (!cargo.includes(anchor)) fail('Could not find Cargo.toml dependency anchor for Tauri plugins.');
    cargo = cargo.replace(anchor, `${anchor}\ntauri-plugin-notification = "=${NOTIFICATION_VERSION}"`);
    write(CARGO, cargo);
    console.log(`Changed Cargo.toml: tauri-plugin-notification = =${NOTIFICATION_VERSION}`);
  } else {
    console.log('Cargo.toml already references tauri-plugin-notification.');
  }
}

function patchLibRs() {
  let rust = read(LIB);
  if (!rust.includes('tauri_plugin_notification::init()')) {
    const anchor = '.plugin(tauri_plugin_opener::init())';
    if (!rust.includes(anchor)) fail('Could not find Tauri plugin initialization anchor in lib.rs.');
    rust = rust.replace(anchor, `${anchor}\n        .plugin(tauri_plugin_notification::init())`);
    write(LIB, rust);
    console.log('Changed src-tauri/src/lib.rs: notification plugin initialized.');
  } else {
    console.log('src-tauri/src/lib.rs already initializes notifications.');
  }
}

function patchTauriConfig() {
  if (!fs.existsSync(TAURI)) fail(`Missing required Tauri config: ${TAURI}`);
  const raw = read(TAURI);
  const config = JSON.parse(raw);
  config.bundle = config.bundle || {};
  const resourcePath = 'resources/focus-alarms/';
  if (!config.bundle.resources) {
    config.bundle.resources = [resourcePath];
  } else if (Array.isArray(config.bundle.resources)) {
    if (!config.bundle.resources.includes(resourcePath)) config.bundle.resources.push(resourcePath);
  } else if (typeof config.bundle.resources === 'object') {
    if (!Object.prototype.hasOwnProperty.call(config.bundle.resources, resourcePath)) {
      config.bundle.resources[resourcePath] = '';
    }
  } else {
    fail('Unsupported tauri.conf.json bundle.resources shape.');
  }
  write(TAURI, JSON.stringify(config, null, 2) + '\n');
  console.log('Changed src-tauri/tauri.conf.json: bundled Focus alarm WAV resources.');
}

function patchCapabilityFile(file) {
  let raw;
  try { raw = read(file); } catch { return false; }
  let cap;
  try { cap = JSON.parse(raw); } catch { return false; }
  cap.permissions = Array.isArray(cap.permissions) ? cap.permissions : [];
  const windows = Array.isArray(cap.windows) ? cap.windows : ['*'];
  const targetsMain = windows.includes('*') || windows.includes('main');
  if (!targetsMain) return false;
  if (!cap.permissions.includes('notification:default')) {
    cap.permissions.push('notification:default');
    write(file, JSON.stringify(cap, null, 2) + '\n');
    console.log(`Changed capability: ${path.relative(ROOT, file)}`);
    return true;
  }
  return true;
}

function patchCapabilities() {
  let patched = false;
  if (fs.existsSync(CAP_DIR)) {
    for (const name of fs.readdirSync(CAP_DIR)) {
      if (!name.endsWith('.json')) continue;
      patched = patchCapabilityFile(path.join(CAP_DIR, name)) || patched;
    }
  }

  const tauriConfig = JSON.parse(read(TAURI));
  const explicit = tauriConfig?.app?.security?.capabilities;
  if (!patched) {
    const capPath = path.join(CAP_DIR, 'focus-alarms.json');
    ensureDir(CAP_DIR);
    const capability = {
      $schema: '../gen/schemas/desktop-schema.json',
      identifier: 'focus-alarms',
      description: 'Allows the Liba Bilancia main window to send Focus completion notifications.',
      windows: ['main'],
      permissions: ['notification:default'],
    };
    write(capPath, JSON.stringify(capability, null, 2) + '\n');
    console.log('Created src-tauri/capabilities/focus-alarms.json.');

    if (Array.isArray(explicit) && !explicit.includes('focus-alarms')) {
      explicit.push('focus-alarms');
      write(TAURI, JSON.stringify(tauriConfig, null, 2) + '\n');
      console.log('Enabled the focus-alarms capability in tauri.conf.json.');
    }
  }
}

function patchRustRewardPrices() {
  let rust = read(LIB);
  const rewardAnchor = /"effect:golden"\s*=>\s*1800,\s*\n\s*_ => return None,/;
  if (!rewardAnchor.test(rust)) {
    if (rust.includes('focus-alarm:soft-bell')) {
      console.log('Rust reward prices already include Focus alarms.');
      return;
    }
    fail('Could not find reward_price() insertion anchor in lib.rs.');
  }
  const replacement = '"effect:golden" => 1800,\n        "focus-alarm:default" => 0,\n        "focus-alarm:soft-bell" => 100,\n        "focus-alarm:digital-chime" => 150,\n        "focus-alarm:aurora" => 200,\n        _ => return None,';
  rust = rust.replace(rewardAnchor, replacement);
  write(LIB, rust);
  console.log('Changed lib.rs: Focus alarm prices now use the existing Balance Coin reward wallet.');
}

function patchApp() {
  let app = read(APP);
  if (app.includes('const FOCUS_ALARMS')) {
    console.log('src/App.tsx already contains the Focus alarm feature; skipping duplicate App.tsx patch.');
    return;
  }

  if (!app.includes("@tauri-apps/plugin-notification")) {
    const anchor = "import { getVersion } from '@tauri-apps/api/app';";
    if (!app.includes(anchor)) fail('Could not find App.tsx Tauri API import anchor.');
    app = app.replace(anchor, `${anchor}\nimport { resolveResource } from '@tauri-apps/api/path';\nimport { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';`);
  }

  if (!app.includes('const FOCUS_ALARMS')) {
    const anchor = "const modes: AppMode[] = ['Casual', 'Smart', 'Deep Focus'];";
    if (!app.includes(anchor)) fail('Could not find Focus mode constant anchor in App.tsx.');
    const block = `${anchor}\n\ntype FocusAlarmDefinition = { id: string; name: string; description: string; price: number; soundFile: string; previewPath: string; glyph: string };\nconst FOCUS_ALARMS: FocusAlarmDefinition[] = [\n  { id: 'focus-alarm:default', name: 'Default', description: 'Liba\\'s clean native completion tone.', price: 0, soundFile: 'resources/focus-alarms/default.wav', previewPath: '/focus-alarms/default.wav', glyph: '◌' },\n  { id: 'focus-alarm:soft-bell', name: 'Soft Bell', description: 'A warm, gentle two-note finish signal.', price: 100, soundFile: 'resources/focus-alarms/soft-bell.wav', previewPath: '/focus-alarms/soft-bell.wav', glyph: '◍' },\n  { id: 'focus-alarm:digital-chime', name: 'Digital Chime', description: 'A crisp three-step digital cadence.', price: 150, soundFile: 'resources/focus-alarms/digital-chime.wav', previewPath: '/focus-alarms/digital-chime.wav', glyph: '⌁' },\n  { id: 'focus-alarm:aurora', name: 'Aurora', description: 'A soft rising arpeggio for a calm finish.', price: 200, soundFile: 'resources/focus-alarms/aurora.wav', previewPath: '/focus-alarms/aurora.wav', glyph: '✦' },\n];\nconst FOCUS_ALARM_STORAGE_KEY = 'liba-bilancia-focus-alarm-v1';\nfunction focusAlarmStorageKey(ownerId: string) { return FOCUS_ALARM_STORAGE_KEY + ':' + ownerId; }\nfunction focusAlarmById(id: string) { return FOCUS_ALARMS.find(item => item.id === id) ?? FOCUS_ALARMS[0]; }`;
    app = app.replace(anchor, block);
  }

  const stateAnchor = "  const [focusRunning, setFocusRunning] = useState(false);\n  const [focusCompleted, setFocusCompleted] = useState(false);";
  if (!app.includes(stateAnchor)) fail('Could not find Focus state anchor in App.tsx.');
  if (!app.includes('focusEndAtRef')) {
    app = app.replace(stateAnchor, `${stateAnchor}\n  const [equippedFocusAlarmId, setEquippedFocusAlarmId] = useState('focus-alarm:default');\n  const focusEndAtRef = useRef<number | null>(null);\n  const focusCompletionLockRef = useRef(false);`);
  }

  const focusLoadAnchor = "  const [focusApps, setFocusApps] = useState<string[]>([]);";
  if (!app.includes(focusLoadAnchor)) fail('Could not find Focus app state anchor in App.tsx.');
  if (!app.includes('load the equipped Focus completion alarm')) {
    const block = `${focusLoadAnchor}\n\n  // Load the account-scoped Focus completion alarm after auth/profile hydration.\n  useEffect(() => {\n    const ownerId = user?.id ?? offlineProfile?.id;\n    if (!ownerId) { setEquippedFocusAlarmId('focus-alarm:default'); return; }\n    try {\n      const saved = localStorage.getItem(focusAlarmStorageKey(ownerId));\n      setEquippedFocusAlarmId(FOCUS_ALARMS.some(item => item.id === saved) ? String(saved) : 'focus-alarm:default');\n    } catch {\n      setEquippedFocusAlarmId('focus-alarm:default');\n    }\n  }, [user?.id, offlineProfile?.id]);`;
    app = app.replace(focusLoadAnchor, block);
  }

  const timerOld = `  useEffect(() => {\n    if (!focusRunning) return;\n    if (focusRemaining <= 0) { void finishFocus(); return; }\n    const id = window.setInterval(() => setFocusRemaining((value) => Math.max(0, value - 1)), 1000);\n    return () => window.clearInterval(id);\n  }, [focusRunning, focusRemaining]);`;
  const timerNew = `  useEffect(() => {\n    if (!focusRunning) return;\n\n    const tick = () => {\n      const endAt = focusEndAtRef.current;\n      if (!endAt) return;\n      const remaining = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));\n      setFocusRemaining(remaining);\n      if (remaining <= 0) void finishFocus();\n    };\n\n    tick();\n    const id = window.setInterval(tick, 250);\n    return () => window.clearInterval(id);\n  }, [focusRunning]);`;
  if (app.includes(timerOld)) app = app.replace(timerOld, timerNew);
  else if (!app.includes('Math.ceil((endAt - Date.now()) / 1000)')) fail('Could not find the existing Focus timer effect in App.tsx.');

  const finishAnchor = `  async function finishFocus() {\n    if (!focusRunning && focusRemaining > 0) return;\n    setFocusRunning(false);`;
  if (!app.includes(finishAnchor)) fail('Could not find finishFocus() anchor.');
  if (!app.includes('focusCompletionLockRef.current = true;')) {
    app = app.replace(finishAnchor, `  async function finishFocus() {\n    if (focusCompletionLockRef.current) return;\n    if (!focusRunning && focusRemaining > 0) return;\n    focusCompletionLockRef.current = true;\n    const completedMinutes = focusMinutes;\n    setFocusRunning(false);\n    focusEndAtRef.current = null;`);
  }

  const completeNoticeAnchor = `      setNotice(\`Focus complete — \${cloudMessage}\`);\n      setFocusCompleted(true);\n      setFocusRemaining(focusMinutes * 60);`;
  if (!app.includes(completeNoticeAnchor)) fail('Could not find Focus completion state update anchor.');
  app = app.replace(completeNoticeAnchor, `      setNotice(\`Focus complete — \${cloudMessage}\`);\n      void notifyFocusCompletion(completedMinutes, equippedFocusAlarmId);\n      setFocusCompleted(true);\n      setFocusRemaining(completedMinutes * 60);`);

  const finishCatch = `    } catch(error){ console.error(error); setNotice('Focus finished, but the local session could not be saved.'); await restoreFocusWindow(); }`;
  if (!app.includes(finishCatch)) fail('Could not find finishFocus() error handler.');
  app = app.replace(finishCatch, `    } catch(error){ console.error(error); focusCompletionLockRef.current = false; setNotice('Focus finished, but the local session could not be saved.'); await restoreFocusWindow(); }`);

  const startAnchor = `    go('Focus');\n    setFocusRemaining(focusRemaining<=0?focusMinutes*60:focusRemaining);\n    setFocusRunning(true);`;
  if (!app.includes(startAnchor)) fail('Could not find startFocus() timer anchor.');
  app = app.replace(startAnchor, `    void ensureFocusNotificationPermission();\n    go('Focus');\n    const nextRemaining = focusRemaining > 0 ? Math.min(focusMinutes * 60, focusRemaining) : focusMinutes * 60;\n    focusCompletionLockRef.current = false;\n    focusEndAtRef.current = Date.now() + nextRemaining * 1000;\n    setFocusRemaining(nextRemaining);\n    setFocusRunning(true);`);

  const pauseAnchor = `  async function pauseFocus() { setFocusRunning(false); await setFocusProtection(false,focusApps,data?.settings.mode ?? 'Smart').catch(()=>undefined); }`;
  if (!app.includes(pauseAnchor)) fail('Could not find pauseFocus() anchor.');
  app = app.replace(pauseAnchor, `  async function pauseFocus() {\n    if (focusEndAtRef.current) {\n      setFocusRemaining(Math.max(0, Math.ceil((focusEndAtRef.current - Date.now()) / 1000)));\n    }\n    focusEndAtRef.current = null;\n    setFocusRunning(false);\n    await setFocusProtection(false,focusApps,data?.settings.mode ?? 'Smart').catch(()=>undefined);\n  }`);

  const resetInline = `onReset={()=>{setFocusRunning(false);setFocusRemaining(focusMinutes*60);void setFocusProtection(false,focusApps,data.settings.mode).then(()=>restoreFocusWindow()).catch(()=>restoreFocusWindow())}}`;
  if (!app.includes(resetInline)) fail('Could not find Focus reset handler.');
  app = app.replace(resetInline, `onReset={()=>{focusCompletionLockRef.current=false;focusEndAtRef.current=null;setFocusRunning(false);setFocusRemaining(focusMinutes*60);void setFocusProtection(false,focusApps,data.settings.mode).then(()=>restoreFocusWindow()).catch(()=>restoreFocusWindow())}}`);

  const rewardsSignatureOld = `function RewardsPage({\n  onExchange,data,rewards:catalog,filter,setFilter,search,setSearch,preview,onPreview,onBuy,onEquip,onApplyTheme,onResetPreview}:{data:TrackerData;rewards:Reward[];filter:'theme'|'frame'|'effect';setFilter:(v:'theme'|'frame'|'effect')=>void;search:string;setSearch:(v:string)=>void;preview:string|null;onPreview:(id:string)=>void;onBuy:(r:Reward)=>Promise<void>;onEquip:(r:Reward)=>Promise<void>;onApplyTheme:(id:string)=>Promise<void>;onResetPreview:()=>void;onExchange:(coins:number)=>Promise<void>}) {`;
  const rewardsSignatureNew = `function RewardsPage({\n  onExchange,data,rewards:catalog,filter,setFilter,search,setSearch,preview,onPreview,onBuy,onEquip,onApplyTheme,onResetPreview,focusAlarms,equippedFocusAlarmId,onPreviewFocusAlarm,onBuyFocusAlarm,onEquipFocusAlarm}:{data:TrackerData;rewards:Reward[];filter:'theme'|'frame'|'effect';setFilter:(v:'theme'|'frame'|'effect')=>void;search:string;setSearch:(v:string)=>void;preview:string|null;onPreview:(id:string)=>void;onBuy:(r:Reward)=>Promise<void>;onEquip:(r:Reward)=>Promise<void>;onApplyTheme:(id:string)=>Promise<void>;onResetPreview:()=>void;onExchange:(coins:number)=>Promise<void>;focusAlarms:FocusAlarmDefinition[];equippedFocusAlarmId:string;onPreviewFocusAlarm:(alarm:FocusAlarmDefinition)=>void;onBuyFocusAlarm:(alarm:FocusAlarmDefinition)=>Promise<void>;onEquipFocusAlarm:(id:string)=>void}) {`;
  if (app.includes(rewardsSignatureOld)) app = app.replace(rewardsSignatureOld, rewardsSignatureNew);
  else if (!app.includes('onBuyFocusAlarm')) fail('Could not find RewardsPage signature.');

  const alarmSectionAnchor = `    <section ref={collectionRef} className="reward-collection panel" id="reward-collection">`;
  const collectionIndex = app.indexOf(alarmSectionAnchor);
  if (collectionIndex < 0) fail('Could not find RewardsPage collection anchor.');
  if (!app.includes('Focus completion alarms')) {
    const alarmSection = `    <section className="reward-collection panel" style={{marginTop:18}}>\n      <div className="reward-toolbar-v2">\n        <div>\n          <span className="section-label">FOCUS COMPLETION</span>\n          <h3 style={{margin:'4px 0 2px'}}>Focus completion alarms</h3>\n          <p style={{margin:0,maxWidth:760}}>Your alarm is delivered as a native Windows notification, so it can still alert you while Liba is minimized or behind another app.</p>\n        </div>\n        <span className="mini-pill">{focusAlarmById(equippedFocusAlarmId).name} equipped</span>\n      </div>\n      <div className="reward-grid-v2">\n        {focusAlarms.map(alarm=>{\n          const isDefault = alarm.id === 'focus-alarm:default';\n          const isOwned = isDefault || data.settings.ownedRewards.includes(alarm.id);\n          const isEquipped = equippedFocusAlarmId === alarm.id;\n          const insufficient = data.settings.coins < alarm.price;\n          return <article key={alarm.id} className={\`reward-card-v2 \${isEquipped?'equipped':''}\`}>\n            <div className="reward-card-art"><span aria-hidden="true">{alarm.glyph}</span></div>\n            <div className="reward-card-copy">\n              <div className="reward-card-title"><strong>{alarm.name}</strong>{isEquipped&&<em>Equipped</em>}</div>\n              <p>{alarm.description}</p>\n              <div className="reward-card-bottom">\n                <span>{alarm.price===0?'Free':\`\${alarm.price.toLocaleString()} coins\`}</span>\n                <div>\n                  <button type="button" className="text-btn" onClick={()=>onPreviewFocusAlarm(alarm)}>Preview</button>\n                  {isOwned ? <button type="button" className="primary-btn small" disabled={isEquipped} onClick={()=>onEquipFocusAlarm(alarm.id)}>{isEquipped?'Equipped':'Equip'}</button> : <button type="button" className="primary-btn small" disabled={insufficient} onClick={()=>void onBuyFocusAlarm(alarm)}>{insufficient?'Need '+(alarm.price-data.settings.coins).toLocaleString():'Buy'}</button>}\n                </div>\n              </div>\n            </div>\n          </article>;\n        })}\n      </div>\n    </section>\n    <section ref={collectionRef} className="reward-collection panel" id="reward-collection">`;
    app = app.slice(0, collectionIndex) + alarmSection + app.slice(collectionIndex + alarmSectionAnchor.length);
  }

  const rewardsRenderRegex = /\{view==='Rewards'&&<RewardsPage data=\{data\} rewards=\{rewards\} filter=\{shopFilter\} setFilter=\{setShopFilter\} search=\{themeSearch\} setSearch=\{setThemeSearch\} preview=\{themePreview\} onPreview=\{beginThemePreview\} onBuy=\{buyReward\} onEquip=\{equip\} onApplyTheme=\{applyTheme\} onResetPreview=\{endThemePreview\} onExchange=\{exchangeCoinsForLeaderboardPoints\}\/\>\}/;
  if (rewardsRenderRegex.test(app) && !app.includes('onBuyFocusAlarm={buyFocusAlarm}')) {
    app = app.replace(rewardsRenderRegex, `{view==='Rewards'&&<RewardsPage data={data} rewards={rewards} filter={shopFilter} setFilter={setShopFilter} search={themeSearch} setSearch={setThemeSearch} preview={themePreview} onPreview={beginThemePreview} onBuy={buyReward} onEquip={equip} onApplyTheme={applyTheme} onResetPreview={endThemePreview} onExchange={exchangeCoinsForLeaderboardPoints} focusAlarms={FOCUS_ALARMS} equippedFocusAlarmId={equippedFocusAlarmId} onPreviewFocusAlarm={previewFocusAlarm} onBuyFocusAlarm={buyFocusAlarm} onEquipFocusAlarm={equipFocusAlarm}/>} `);
  } else if (!app.includes('onBuyFocusAlarm={buyFocusAlarm}')) {
    fail('Could not find the RewardsPage render call.');
  }

  // Main-page alarm helpers are placed immediately before startFocus so the feature stays with the Focus flow.
  const helperAnchor = `  async function startFocus() {`;
  if (!app.includes(helperAnchor)) fail('Could not find startFocus() helper insertion point.');
  if (!app.includes('async function notifyFocusCompletion')) {
    const helpers = `  function focusAlarmOwnerId() { return user?.id ?? offlineProfile?.id ?? 'local'; }\n\n  function previewFocusAlarm(alarm: FocusAlarmDefinition) {\n    try {\n      const audio = new Audio(alarm.previewPath);\n      audio.volume = 0.72;\n      void audio.play().catch(() => setNotice('Preview unavailable — the alarm is still available for Focus completion notifications.'));\n    } catch {\n      setNotice('Preview unavailable — the alarm is still available for Focus completion notifications.');\n    }\n  }\n\n  function equipFocusAlarm(id: string) {\n    const alarm = focusAlarmById(id);\n    const isOwned = id === 'focus-alarm:default' || Boolean(data?.settings.ownedRewards.includes(id));\n    if (!isOwned) { setNotice('Buy this Focus alarm before equipping it.'); return; }\n    const ownerId = focusAlarmOwnerId();\n    try { localStorage.setItem(focusAlarmStorageKey(ownerId), id); } catch {}\n    setEquippedFocusAlarmId(alarm.id);\n    setNotice(\`\${alarm.name} is now your Focus completion alarm.\`);\n  }\n\n  async function buyFocusAlarm(alarm: FocusAlarmDefinition) {\n    if (!data) return;\n    if (alarm.id === 'focus-alarm:default') { equipFocusAlarm(alarm.id); return; }\n    if (data.settings.ownedRewards.includes(alarm.id)) { equipFocusAlarm(alarm.id); return; }\n    if (data.settings.coins < alarm.price) { setNotice(\`You need \${formatPoints(alarm.price - data.settings.coins)} more Balance Coins.\`); return; }\n    try {\n      const next = await purchaseReward(alarm.id);\n      setData(next);\n      const ownerId = focusAlarmOwnerId();\n      try { localStorage.setItem(focusAlarmStorageKey(ownerId), alarm.id); } catch {}\n      setEquippedFocusAlarmId(alarm.id);\n      setNotice(\`\${alarm.name} unlocked and equipped.\`);\n    } catch (error) {\n      console.error('Focus alarm purchase failed:', error);\n      setNotice(error instanceof Error ? error.message : 'Could not purchase this Focus alarm.');\n    }\n  }\n\n  async function ensureFocusNotificationPermission() {\n    if (!data?.settings.notificationsEnabled) return false;\n    try {\n      if (await isPermissionGranted()) return true;\n      return (await requestPermission()) === 'granted';\n    } catch {\n      return false;\n    }\n  }\n\n  async function notifyFocusCompletion(minutes: number, alarmId: string) {\n    if (!data?.settings.notificationsEnabled) return;\n    try {\n      let granted = await isPermissionGranted();\n      if (!granted) {\n        const permission = await requestPermission();\n        granted = permission === 'granted';\n      }\n      if (!granted) return;\n      const alarm = focusAlarmById(alarmId);\n      const sound = await resolveResource(alarm.soundFile).catch(() => '');\n      sendNotification({\n        title: 'Focus session complete',\n        body: \`\${minutes} \${minutes === 1 ? 'minute' : 'minutes'} of focused time achieved.\`,\n        ...(sound ? { sound } : {}),\n      });\n    } catch (error) {\n      console.warn('Native Focus completion notification failed:', error);\n    }\n  }\n\n`;
    app = app.replace(helperAnchor, helpers + helperAnchor);
  }

  write(APP, app);
  console.log('Changed src/App.tsx: Focus alarm shop, ownership/equipment, native notification, and deadline-based timer added.');
}

function runCommand(command, args) {
  console.log(`Running: ${command} ${args.join(' ')}`);
  cp.execFileSync(command, args, { cwd: ROOT, stdio: 'inherit' });
}

function main() {
  console.log('==============================================');
  console.log('LIBA BILANCIA V1.8.0 FOCUS ALARMS');
  console.log('==============================================');

  for (const file of [APP, CARGO, LIB, TAURI]) backup(file);
  patchPackage();
  patchCargo();
  patchLibRs();
  patchRustRewardPrices();
  patchTauriConfig();
  patchCapabilities();
  copyAssets();
  patchApp();

  // Sync the JS dependency now so package-lock.json stays consistent.
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  runCommand(npm, ['install', `@tauri-apps/plugin-notification@${NOTIFICATION_VERSION}`, '--save-exact']);

  console.log('');
  console.log('Focus alarm feature installed.');
  console.log('Default alarm: free. Soft Bell: 100 coins. Digital Chime: 150 coins. Aurora: 200 coins.');
  console.log('Focus completion now uses a deadline-based timer and native Windows notifications.');
  console.log('Next: npm.cmd run build');
  console.log('Then: npm.cmd run tauri build');
}

main();
