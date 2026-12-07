const fs = require('fs');
const path = require('path');

const root = process.cwd();
const appPath = path.join(root, 'src', 'App.tsx');
const libPath = path.join(root, 'src-tauri', 'src', 'lib.rs');
const publicAlarmDir = path.join(root, 'public', 'focus-alarms');
const resourceAlarmDir = path.join(root, 'src-tauri', 'resources', 'focus-alarms');

function fail(message) {
  console.error(`\nERROR: ${message}\n`);
  process.exit(1);
}

function backup(file, tag) {
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const target = `${file}.bak-v1.8.0-final-fix-${tag}-${stamp}`;
  fs.copyFileSync(file, target);
  console.log(`Backup: ${target}`);
}

if (!fs.existsSync(appPath)) fail(`Could not find ${appPath}.`);
if (!fs.existsSync(libPath)) fail(`Could not find ${libPath}.`);

const appOriginal = fs.readFileSync(appPath, 'utf8');
const libOriginal = fs.readFileSync(libPath, 'utf8');

const appNewline = appOriginal.includes('\r\n') ? '\r\n' : '\n';
const libNewline = libOriginal.includes('\r\n') ? '\r\n' : '\n';

let app = appOriginal.replace(/\r\n/g, '\n');
let lib = libOriginal.replace(/\r\n/g, '\n');

/* ============================================================
   1. Synchronize all Focus-alarm WAV assets.
============================================================ */
fs.mkdirSync(publicAlarmDir, { recursive: true });
fs.mkdirSync(resourceAlarmDir, { recursive: true });

const initialWavs = new Set([
  ...fs.readdirSync(publicAlarmDir).filter(n => /\.wav$/i.test(n)),
  ...fs.readdirSync(resourceAlarmDir).filter(n => /\.wav$/i.test(n)),
]);

if (initialWavs.size === 0) {
  fail('No WAV files were found in public/focus-alarms or src-tauri/resources/focus-alarms.');
}

for (const name of initialWavs) {
  const pub = path.join(publicAlarmDir, name);
  const res = path.join(resourceAlarmDir, name);

  if (fs.existsSync(pub) && !fs.existsSync(res)) fs.copyFileSync(pub, res);
  if (fs.existsSync(res) && !fs.existsSync(pub)) fs.copyFileSync(res, pub);
}

const wavNames = [...new Set([
  ...fs.readdirSync(publicAlarmDir).filter(n => /\.wav$/i.test(n)),
  ...fs.readdirSync(resourceAlarmDir).filter(n => /\.wav$/i.test(n)),
])].sort((a, b) => a.localeCompare(b));

if (wavNames.length < 5) {
  console.warn(`WARNING: Only ${wavNames.length} WAV alarms were found. The app will use all available files.`);
}

/* ============================================================
   2. Rebuild the Focus-alarm catalog from every WAV.
============================================================ */
function slug(filename, index) {
  const base = filename
    .replace(/\.wav$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `alarm-${index + 1}`;
  return base;
}

function displayName(filename) {
  return filename
    .replace(/\.wav$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
}

function price(filename, index) {
  const name = filename.replace(/\.wav$/i, '').toLowerCase();
  if (name === 'default') return 0;
  if (name === 'soft-bell') return 100;
  if (name === 'digital-chime') return 150;
  if (name === 'aurora') return 200;
  if (index <= 4) return 250;
  if (index <= 8) return 350;
  if (index <= 12) return 500;
  if (index <= 16) return 700;
  return 900;
}

function glyph(index) {
  return ['◌', '⌁', '✦', '◈', '✧', '◍', '◇', '✺', '❖', '◉'][index % 10];
}

const seenIds = new Set();
const alarmEntries = wavNames.map((filename, index) => {
  let id = `focus-alarm:${slug(filename, index)}`;
  if (seenIds.has(id)) {
    let n = 2;
    while (seenIds.has(`${id}-${n}`)) n++;
    id = `${id}-${n}`;
  }
  seenIds.add(id);

  const name = displayName(filename);
  const cost = price(filename, index);

  return `  { id: ${JSON.stringify(id)}, name: ${JSON.stringify(name)}, description: ${JSON.stringify(cost === 0 ? "Liba's standard Focus completion alarm." : `Original Focus completion sound — ${name}.`)}, price: ${cost}, soundFile: ${JSON.stringify(`resources/focus-alarms/${filename}`)}, previewPath: ${JSON.stringify(`/focus-alarms/${filename}`)}, glyph: ${JSON.stringify(glyph(index))} }`;
}).join(',\n');

const alarmDefinitionRegex =
  /type FocusAlarmDefinition\s*=\s*\{[\s\S]*?\};\s*const FOCUS_ALARMS:\s*FocusAlarmDefinition\[\]\s*=\s*\[[\s\S]*?\];\s*const FOCUS_ALARM_STORAGE_KEY\s*=\s*['"]liba-bilancia-focus-alarm-v1['"];\s*function focusAlarmStorageKey\([\s\S]*?function focusAlarmById\([\s\S]*?\);/;

if (!alarmDefinitionRegex.test(app)) {
  fail('Could not locate the existing Focus-alarm definition block. No files changed.');
}

const alarmDefinition =
`type FocusAlarmDefinition = { id: string; name: string; description: string; price: number; soundFile: string; previewPath: string; glyph: string };
const FOCUS_ALARMS: FocusAlarmDefinition[] = [
${alarmEntries}
];
const FOCUS_ALARM_STORAGE_KEY = 'liba-bilancia-focus-alarm-v1';
function focusAlarmStorageKey(ownerId: string) { return FOCUS_ALARM_STORAGE_KEY + ':' + ownerId; }
function focusAlarmById(id: string) { return FOCUS_ALARMS.find(item => item.id === id) ?? FOCUS_ALARMS[0]; }`;

app = app.replace(alarmDefinitionRegex, alarmDefinition);

/* ============================================================
   3. Rewards filter/tab support for 'alarm'.
============================================================ */
const filterStateRegex =
  /const \[shopFilter, setShopFilter\] = useState<'theme'\s*\|\s*'frame'\s*\|\s*'effect'>\('theme'\);/;

if (!filterStateRegex.test(app)) {
  fail('Could not locate shopFilter state. No files changed.');
}

app = app.replace(
  filterStateRegex,
  "const [shopFilter, setShopFilter] = useState<'theme'|'frame'|'effect'|'alarm'>('theme');"
);

const rewardsPropRegex =
  /filter:\s*'theme'\s*\|\s*'frame'\s*\|\s*'effect';\s*setFilter:\s*\(v:\s*'theme'\s*\|\s*'frame'\s*\|\s*'effect'\)\s*=>\s*void;/;

if (!rewardsPropRegex.test(app)) {
  fail('Could not locate RewardsPage filter prop types. No files changed.');
}

app = app.replace(
  rewardsPropRegex,
  "filter:'theme'|'frame'|'effect'|'alarm';setFilter:(v:'theme'|'frame'|'effect'|'alarm')=>void;"
);

const tabsRegex =
  /const tabs=\[\['theme','Themes'\],\['frame','Frames'\],\['effect','Focus effects'\]\]\s*as const;/;

if (!tabsRegex.test(app)) {
  fail('Could not locate the Rewards tabs array. No files changed.');
}

app = app.replace(
  tabsRegex,
  "const tabs=[['theme','Themes'],['frame','Frames'],['effect','Focus effects'],['alarm','Focus alarms']] as const;"
);

/* Count alarms correctly and make the main reward list empty in alarm mode. */
const filteredRegex =
  /const filtered=catalog\.filter\(r=>r\.kind===filter && \(!search\.trim\(\)\|\|r\.name\.toLowerCase\(\)\.includes\(search\.toLowerCase\(\)\)\)\);/;

if (!filteredRegex.test(app)) {
  fail('Could not locate the main Rewards filtered expression. No files changed.');
}

app = app.replace(
  filteredRegex,
  "const filtered=filter==='alarm'?[]:catalog.filter(r=>r.kind===filter && (!search.trim()||r.name.toLowerCase().includes(search.toLowerCase())));"
);

const tabCountRegex =
  /<small>\{catalog\.filter\(r=>r\.kind===id\)\.length\}<\/small><\/button>/;

if (!tabCountRegex.test(app)) {
  fail('Could not locate the Rewards tab count expression. No files changed.');
}

app = app.replace(
  tabCountRegex,
  "<small>{id==='alarm'?focusAlarms.length:catalog.filter(r=>r.kind===id).length}</small></button>"
);

/* ============================================================
   4. Make tab clicks scroll to the correct collection.
============================================================ */
const basicTabClick =
  /onClick=\{\(\)=>setFilter\(id\)\}/;

if (!basicTabClick.test(app)) {
  fail('Could not locate the reward-tab click handler. No files changed.');
}

app = app.replace(
  basicTabClick,
  "onClick={()=>{setFilter(id);requestAnimationFrame(()=>{if(id==='alarm') document.getElementById('focus-alarms-panel')?.scrollIntoView({behavior:'smooth',block:'start'});else collectionRef.current?.scrollIntoView({behavior:'smooth',block:'start'});});}}"
);

/* ============================================================
   5. Put the current alarm section under the alarm-tab state.
   We keep it in the page structure but hide the normal shop
   content whenever alarm is selected.
============================================================ */
const alarmHeadingToken = '<h3 style={{margin:\'4px 0 2px\'}}>Focus completion alarms</h3>';
const alarmHeading = app.indexOf(alarmHeadingToken);

if (alarmHeading < 0) {
  fail('Could not locate the Focus completion alarm heading. No files changed.');
}

const alarmStart = app.lastIndexOf('<section className="reward-collection panel"', alarmHeading);
const normalCollectionStart = app.indexOf('<section ref={collectionRef}', alarmHeading);

if (alarmStart < 0 || normalCollectionStart < 0 || normalCollectionStart <= alarmStart) {
  fail('Could not locate the Focus alarm section boundaries. No files changed.');
}

let alarmSection = app.slice(alarmStart, normalCollectionStart);

if (!alarmSection.includes('focusAlarms.map')) {
  fail('The located alarm section does not contain focusAlarms.map. No files changed.');
}

/* Add an anchor id exactly once. */
alarmSection = alarmSection.replace(
  '<section className="reward-collection panel" style={{marginTop:18}}>',
  '<section id="focus-alarms-panel" className="reward-collection panel" style={{marginTop:18}}>'
);

if (!alarmSection.includes('id="focus-alarms-panel"')) {
  fail('Could not add the Focus alarms anchor. No files changed.');
}

/* Only show the alarm section when its tab is active. */
if (!alarmSection.includes("{filter==='alarm'&&(")) {
  alarmSection = `{filter==='alarm'&&(${alarmSection})}`;
}

app = app.slice(0, alarmStart) + alarmSection + app.slice(normalCollectionStart);

/* Hide regular collection content in alarm mode. */
const statusMarker = '<div className="reward-status-row">';
const statusIndex = app.indexOf(statusMarker, normalCollectionStart);

if (statusIndex < 0) {
  fail('Could not locate the normal Rewards content after the tabs. No files changed.');
}

/* Close of the main collection is the section immediately before the RewardsPage's closing div. */
const rewardsPageClose = '\n    </div>;\n  }';
const pageCloseIndex = app.indexOf(rewardsPageClose, normalCollectionStart);

if (pageCloseIndex < 0) {
  fail('Could not locate the end of RewardsPage. No files changed.');
}

const mainCollectionEnd = app.lastIndexOf('</section>', pageCloseIndex);

if (mainCollectionEnd < statusIndex) {
  fail('Could not locate the end of the main reward collection. No files changed.');
}

const regularContent = app.slice(statusIndex, mainCollectionEnd);

/*
 * Wrap the existing non-alarm collection content. This preserves every
 * current theme/frame/effect card and only suppresses it for alarm mode.
 */
if (!regularContent.startsWith("{filter!=='alarm'&&(")) {
  app = app.slice(0, statusIndex) +
    `{filter!=='alarm'&&(${regularContent})}` +
    app.slice(mainCollectionEnd);
}

/* ============================================================
   6. Native Windows alarm playback via PowerShell SoundPlayer.
============================================================ */
if (!app.includes("import { invoke } from '@tauri-apps/api/core'")) {
  const importAnchor = "import React";
  if (app.includes(importAnchor)) {
    const firstImportLineEnd = app.indexOf('\n', app.indexOf(importAnchor));
    app = app.slice(0, firstImportLineEnd + 1) +
      "import { invoke } from '@tauri-apps/api/core';\n" +
      app.slice(firstImportLineEnd + 1);
  } else {
    fail('Could not locate an import anchor for Tauri invoke. No files changed.');
  }
}

const focusAlarmStateAnchor =
  "const [equippedFocusAlarmId, setEquippedFocusAlarmId] = useState('focus-alarm:default');";

if (!app.includes(focusAlarmStateAnchor)) {
  fail('Could not locate equippedFocusAlarmId state. No files changed.');
}

if (!app.includes('const focusAlarmAudioRef = useRef<HTMLAudioElement | null>(null);')) {
  app = app.replace(
    focusAlarmStateAnchor,
    `${focusAlarmStateAnchor}\n    const focusAlarmAudioRef = useRef<HTMLAudioElement | null>(null);`
  );
}

/* Preload browser audio for foreground preview, but native playback is authoritative at completion. */
if (!app.includes('focusAlarmAudioRef.current = audio;')) {
  const ownerEffectComment = '// Load the account-scoped Focus completion alarm after auth/profile hydration.';
  const ownerStart = app.indexOf(ownerEffectComment);
  const ownerEndToken = '}, [user?.id, offlineProfile?.id]);';

  if (ownerStart < 0) {
    fail('Could not locate account-scoped Focus alarm effect. No files changed.');
  }

  const ownerEnd = app.indexOf(ownerEndToken, ownerStart);
  if (ownerEnd < 0) {
    fail('Could not locate end of account-scoped Focus alarm effect. No files changed.');
  }

  const preload =
`
    useEffect(() => {
      const alarm = focusAlarmById(equippedFocusAlarmId);
      try {
        const audio = new Audio(alarm.previewPath);
        audio.preload = 'auto';
        audio.volume = 0.9;
        focusAlarmAudioRef.current = audio;
        audio.load();
      } catch {
        focusAlarmAudioRef.current = null;
      }
      return () => {
        const audio = focusAlarmAudioRef.current;
        if (audio) {
          try { audio.pause(); } catch {}
        }
        focusAlarmAudioRef.current = null;
      };
    }, [equippedFocusAlarmId]);
`;
  app = app.slice(0, ownerEnd + ownerEndToken.length) +
    preload +
    app.slice(ownerEnd + ownerEndToken.length);
}

/* Replace preview handler so clicking Preview tests native WAV playback too. */
const previewStartToken = 'function previewFocusAlarm(alarm: FocusAlarmDefinition) {';
const previewStart = app.indexOf(previewStartToken);
if (previewStart < 0) {
  fail('Could not locate previewFocusAlarm. No files changed.');
}

/*
 * Find the next top-level function declaration instead of depending on
 * indentation, blank lines, or CRLF formatting. The recovered source has
 * equipFocusAlarm immediately after previewFocusAlarm, but we deliberately
 * only use it as the boundary anchor.
 */
const afterPreview = app.slice(previewStart + previewStartToken.length);
const nextFunctionMatch = afterPreview.match(/\n\s*(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*\(/);

if (!nextFunctionMatch || nextFunctionMatch.index == null) {
  fail('Could not locate the function boundary after previewFocusAlarm. No files changed.');
}

const previewEnd = previewStart + previewStartToken.length + nextFunctionMatch.index + 1;

const previewReplacement =
`async function previewFocusAlarm(alarm: FocusAlarmDefinition) {
      try {
        const sound = await resolveResource(alarm.soundFile).catch(() => '');
        if (sound) {
          await invoke('play_focus_alarm', { path: sound });
          return;
        }
      } catch (error) {
        console.warn('Native Focus alarm preview failed:', error);
      }

      try {
        const audio = focusAlarmAudioRef.current ?? new Audio(alarm.previewPath);
        audio.volume = 0.9;
        audio.currentTime = 0;
        await audio.play();
      } catch {
        setNotice('Preview unavailable. The alarm remains available for Focus completion.');
      }
    }`;

app = app.slice(0, previewStart) + previewReplacement + app.slice(previewEnd);

/* Replace completion handler by function boundaries. */
const notifyStartToken = 'async function notifyFocusCompletion(minutes: number, alarmId: string) {';
const startActivityToken = 'async function startActivity(id:string) {';

const notifyStart = app.indexOf(notifyStartToken);
if (notifyStart < 0) {
  fail('Could not locate notifyFocusCompletion. No files changed.');
}

const startActivity = app.indexOf(startActivityToken, notifyStart + notifyStartToken.length);
if (startActivity < 0) {
  fail('Could not locate startActivity after notifyFocusCompletion. No files changed.');
}

const notifyReplacement =
`async function notifyFocusCompletion(minutes: number, alarmId: string) {
      if (!data?.settings.notificationsEnabled) return;

      const alarm = focusAlarmById(alarmId);
      const sound = await resolveResource(alarm.soundFile).catch(() => '');

      /* Native playback is separate from the notification itself, so the
         alarm still sounds even when Windows toast audio is unreliable. */
      if (sound) {
        try {
          await invoke('play_focus_alarm', { path: sound });
        } catch (error) {
          console.warn('Native Focus alarm playback failed:', error);
        }
      }

      try {
        let granted = await isPermissionGranted();
        if (!granted) {
          const permission = await requestPermission();
          granted = permission === 'granted';
        }
        if (!granted) return;

        sendNotification({
          title: 'Focus session complete',
          body: \`\${minutes} \${minutes === 1 ? 'minute' : 'minutes'} of focused time achieved.\`,
          ...(sound ? { sound } : {}),
        });
      } catch (error) {
        console.warn('Native Focus completion notification failed:', error);
      }
    }

    `;

app = app.slice(0, notifyStart) + notifyReplacement + app.slice(startActivity);

/* ============================================================
   7. Challenge reward persistence.
============================================================ */
const challengeSignatureRegex =
  /function ChallengesPage\(\{data(?:,\s*setData)? ,?streak(?::number)?\}:\{data:TrackerData(?:;setData:\(value:TrackerData\|null\)=>void)?;streak:number\}\)\{/;

const challengeSignatureRegex2 =
  /function ChallengesPage\(\{data(?:,setData)?,streak\}:\{data:TrackerData(?:;setData:\(value:TrackerData\|null\)=>void)?;streak:number\}\)\{/;

let challengeSignatureMatch = app.match(challengeSignatureRegex) || app.match(challengeSignatureRegex2);

if (!challengeSignatureMatch) {
  fail('Could not locate ChallengesPage signature. No files changed.');
}

/* Ensure setData exists in ChallengesPage regardless of the current signature style. */
const oldSignature = challengeSignatureMatch[0];
let newSignature = oldSignature;

if (!oldSignature.includes('setData')) {
  newSignature = 'function ChallengesPage({data,setData,streak}:{data:TrackerData;setData:(value:TrackerData|null)=>void;streak:number}){';
}

app = app.replace(oldSignature, newSignature);

/* Pass the authoritative parent data setter into ChallengesPage. */
const challengeRenderRegex = /<ChallengesPage\s+data=\{data\}\s+(?:setData=\{setData\}\s+)?streak=\{streak\}\s*\/>/;
if (!challengeRenderRegex.test(app)) {
  fail('Could not locate the ChallengesPage render call. No files changed.');
}
app = app.replace(challengeRenderRegex, '<ChallengesPage data={data} setData={setData} streak={streak}/>');

/*
 * Locate the challenge claim handler by its meaning, not its whitespace.
 * The recovered builds have used both compact and spaced TypeScript styles.
 */
const claimPattern = /const\s+claim\s*=\s*\(\s*id\s*:\s*string\s*,\s*reward\s*:\s*number\s*\)\s*=>\s*\{/;
const claimMatch = app.match(claimPattern);
if (!claimMatch || claimMatch.index == null) {
  fail('Could not locate the challenge claim handler in ChallengesPage. No files changed.');
}

const claimStart = claimMatch.index;
const messagePattern = /const\s+\[\s*message\s*,\s*setMessage\s*\]\s*=\s*useState/;
const messageMatch = app.slice(claimStart).match(messagePattern);
if (!messageMatch || messageMatch.index == null) {
  fail('Could not locate the challenge message state after the claim handler. No files changed.');
}

const messageState = claimStart + messageMatch.index;
const currentClaim = app.slice(claimStart, messageState);

if (!/setClaimed|localStorage\.setItem\(\s*['"]liba-bilancia-challenges['"]/.test(currentClaim)) {
  fail('The located claim block is not the Liba Bilancia challenge claim flow. No files changed.');
}

const replacementClaim =
`const claim=async(id:string,reward:number)=>{
    if(claimed[id]) return;

    const nextCoins=Math.max(0,Number(data.settings.coins||0))+Math.max(0,Number(reward||0));
    const nextData={...data,settings:{...data.settings,coins:nextCoins}};

    /*
     * Update the visible/local balance immediately, then persist it through
     * the existing settings pipeline. This prevents the reward from flashing
     * into the Balance Coins UI and disappearing again.
     */
    setData(nextData);

    try{
      const persisted=await saveSettings(nextData.settings);
      setData(persisted);
    }catch(error){
      console.warn('Challenge Balance Coin persistence failed; keeping the local reward:',error);
    }

    const claimedNext={...claimed,[id]:true};
    localStorage.setItem('liba-bilancia-challenges',JSON.stringify(claimedNext));
    setClaimed(claimedNext);
    setNoticeForChallenge(\`Challenge complete — +\${reward} Balance Coins added.\`);
  };
  `;

app = app.slice(0, claimStart) + replacementClaim + app.slice(messageState);

/* ============================================================
   8. Add the Tauri command and register it.
============================================================ */
if (!lib.includes('fn play_focus_alarm(')) {
  const mainToken = 'fn main()';
  const mainIndex = lib.indexOf(mainToken);

  if (mainIndex < 0) {
    fail('Could not locate Tauri main() in lib.rs. No files changed.');
  }

  const command =
`
#[tauri::command]
fn play_focus_alarm(path: String) -> Result<(), String> {
  #[cfg(target_os = "windows")]
  {
    let escaped_path = path.replace("'", "''");
    let script = format!(
      "$player = New-Object System.Media.SoundPlayer; $player.SoundLocation = '{}'; $player.Load(); $player.PlaySync();",
      escaped_path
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
      .map_err(|error| format!("Could not start Windows alarm playback: {}", error))
  }

  #[cfg(not(target_os = "windows"))]
  {
    let _ = path;
    Err("Focus alarm playback is implemented for Windows.".to_string())
  }
}

`;

  lib = lib.slice(0, mainIndex) + command + lib.slice(mainIndex);
}

const handlerStart = lib.indexOf('tauri::generate_handler![');
if (handlerStart < 0) {
  fail('Could not locate tauri::generate_handler![] in lib.rs. No files changed.');
}

const handlerClose = lib.indexOf(']', handlerStart);
if (handlerClose < 0) {
  fail('Could not locate end of generate_handler list. No files changed.');
}

if (!lib.slice(handlerStart, handlerClose).includes('play_focus_alarm')) {
  lib = lib.slice(0, handlerClose) +
    '\n      play_focus_alarm,\n    ' +
    lib.slice(handlerClose);
}

/* ============================================================
   9. Validate before touching either file.
============================================================ */
const requiredAppChecks = [
  ['20+ discovered alarm entries possible', /const FOCUS_ALARMS: FocusAlarmDefinition\[\] = \[[\s\S]+?\];/],
  ['alarm tab label', /\['alarm','Focus alarms'\]/],
  ['alarm tab count', /id==='alarm'\?focusAlarms\.length/],
  ['alarm panel anchor', /id="focus-alarms-panel"/],
  ['alarm filter', /filter==='alarm'/],
  ['native invoke', /invoke\('play_focus_alarm'/],
  ['challenge coin update', /nextCoins=.*data\.settings\.coins/],
  ['challenge persistence', /saveSettings\(nextData\.settings\)/],
];

for (const [name, regex] of requiredAppChecks) {
  if (!regex.test(app)) fail(`App.tsx validation failed for ${name}. No files changed.`);
}

const requiredLibChecks = [
  ['play_focus_alarm command', /fn play_focus_alarm\(path: String\)/],
  ['Windows SoundPlayer', /System\.Media\.SoundPlayer/],
  ['command registration', /play_focus_alarm,/],
];

for (const [name, regex] of requiredLibChecks) {
  if (!regex.test(lib)) fail(`lib.rs validation failed for ${name}. No files changed.`);
}

if (app === appOriginal.replace(/\r\n/g, '\n') && lib === libOriginal.replace(/\r\n/g, '\n')) {
  fail('No changes were produced.');
}

/* ============================================================
   10. Write only after all validations pass.
============================================================ */
backup(appPath, 'App');
backup(libPath, 'lib');

fs.writeFileSync(appPath, app.replace(/\n/g, appNewline), 'utf8');
fs.writeFileSync(libPath, lib.replace(/\n/g, libNewline), 'utf8');

console.log('');
console.log('==================================================');
console.log('LIBA BILANCIA V1.8.0 FINAL ALARM + CHALLENGE FIX');
console.log('==================================================');
console.log(`Focus WAV files available: ${wavNames.length}`);
console.log('Focus alarms: dedicated Rewards tab + dynamic WAV catalog.');
console.log('Focus alarm preview: native Windows WAV playback.');
console.log('Focus completion: native Windows playback + notification.');
console.log('Challenge claim: Balance Coins now increment and persist.');
console.log('Original App.tsx/lib.rs line-ending styles preserved.');
console.log('');
console.log('Next:');
console.log('  npm.cmd run build');
console.log('  npm.cmd run tauri dev');
console.log('');
console.log('Do NOT create/push a release until the local sound + challenge tests pass.');
