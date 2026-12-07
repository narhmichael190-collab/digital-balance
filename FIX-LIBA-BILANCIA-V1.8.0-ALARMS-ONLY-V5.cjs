const fs = require('fs');
const path = require('path');

const root = process.cwd();
const appPath = path.join(root, 'src', 'App.tsx');
const libPath = path.join(root, 'src-tauri', 'src', 'lib.rs');

function fail(message) {
  console.error(`\nERROR: ${message}\n`);
  process.exit(1);
}

function backup(file, label) {
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const target = `${file}.bak-v1.8.0-alarms-v7-${label}-${stamp}`;
  fs.copyFileSync(file, target);
  console.log(`Backup: ${target}`);
}

if (!fs.existsSync(appPath)) fail(`Could not find ${appPath}`);
if (!fs.existsSync(libPath)) fail(`Could not find ${libPath}`);

let app = fs.readFileSync(appPath, 'utf8').replace(/\r\n/g, '\n');
let lib = fs.readFileSync(libPath, 'utf8').replace(/\r\n/g, '\n');

const originalApp = app;
const originalLib = lib;

/* ============================================================
   1. Find alarm WAVs
============================================================ */

const publicDir = path.join(root, 'public', 'focus-alarms');
const resourceDir = path.join(root, 'src-tauri', 'resources', 'focus-alarms');

fs.mkdirSync(publicDir, { recursive: true });
fs.mkdirSync(resourceDir, { recursive: true });

const wavSet = new Set();

for (const dir of [publicDir, resourceDir]) {
  if (!fs.existsSync(dir)) continue;

  for (const file of fs.readdirSync(dir)) {
    if (/\.wav$/i.test(file)) wavSet.add(file);
  }
}

const wavNames = [...wavSet].sort((a, b) => a.localeCompare(b));

if (!wavNames.length) {
  fail(
    'No WAV files found in public/focus-alarms or src-tauri/resources/focus-alarms.'
  );
}

console.log(`Found ${wavNames.length} alarm WAV files.`);

for (const name of wavNames) {
  const src = path.join(publicDir, name);
  const dst = path.join(resourceDir, name);

  if (fs.existsSync(src) && !fs.existsSync(dst)) {
    fs.copyFileSync(src, dst);
  }

  if (fs.existsSync(dst) && !fs.existsSync(src)) {
    fs.copyFileSync(dst, src);
  }
}

/* ============================================================
   2. Generate alarm catalog
============================================================ */

function slug(name, index) {
  const value = name
    .replace(/\.wav$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return value || `alarm-${index + 1}`;
}

function title(name) {
  return name
    .replace(/\.wav$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
}

function alarmPrice(index, name) {
  const n = name.replace(/\.wav$/i, '').toLowerCase();

  if (n === 'default') return 0;
  if (n === 'soft-bell') return 100;
  if (n === 'digital-chime') return 150;
  if (n === 'aurora') return 200;
  if (index < 5) return 250;
  if (index < 9) return 350;
  if (index < 13) return 500;
  if (index < 17) return 700;
  return 900;
}

const glyphs = ['◌', '⌁', '✦', '◈', '✧', '◍', '◇', '✺', '❖', '◉'];

const alarmEntries = wavNames.map((name, index) => {
  return [
    '  {',
    `    id: ${JSON.stringify(`focus-alarm:${slug(name, index)}`)},`,
    `    name: ${JSON.stringify(title(name))},`,
    `    description: ${JSON.stringify(
      index === 0
        ? "Liba's standard Focus completion alarm."
        : `Focus completion alarm — ${title(name)}.`
    )},`,
    `    price: ${alarmPrice(index, name)},`,
    `    soundFile: ${JSON.stringify(`resources/focus-alarms/${name}`)},`,
    `    previewPath: ${JSON.stringify(`/focus-alarms/${name}`)},`,
    `    glyph: ${JSON.stringify(glyphs[index % glyphs.length])}`,
    '  }'
  ].join('\n');
}).join(',\n');

const alarmDefinitionRegex =
  /type FocusAlarmDefinition\s*=\s*\{[\s\S]*?\};\s*const FOCUS_ALARMS:\s*FocusAlarmDefinition\[\]\s*=\s*\[[\s\S]*?\];\s*const FOCUS_ALARM_STORAGE_KEY[\s\S]*?function focusAlarmById\([\s\S]*?\}\s*/;

if (!alarmDefinitionRegex.test(app)) {
  fail('Could not locate the existing Focus alarm definition block.');
}

const alarmDefinition = `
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
${alarmEntries}
];

const FOCUS_ALARM_STORAGE_KEY = 'liba-bilancia-focus-alarm-v1';

function focusAlarmStorageKey(ownerId: string) {
  return FOCUS_ALARM_STORAGE_KEY + ':' + ownerId;
}

function focusAlarmById(id: string) {
  return FOCUS_ALARMS.find(item => item.id === id) ?? FOCUS_ALARMS[0];
}
`.trim();

app = app.replace(alarmDefinitionRegex, alarmDefinition);

/* ============================================================
   3. Rewards alarm tab
============================================================ */

const filterState =
  /const\s+\[shopFilter,\s*setShopFilter\]\s*=\s*useState<'theme'\s*\|\s*'frame'\s*\|\s*'effect'>\('theme'\);/;

if (filterState.test(app)) {
  app = app.replace(
    filterState,
    "const [shopFilter, setShopFilter] = useState<'theme'|'frame'|'effect'|'alarm'>('theme');"
  );
}

if (!app.includes("useState<'theme'|'frame'|'effect'|'alarm'>('theme')")) {
  fail('Could not establish alarm shop filter state.');
}

const propRegex =
  /filter:\s*'theme'\s*\|\s*'frame'\s*\|\s*'effect';\s*setFilter:\s*\(v:\s*'theme'\s*\|\s*'frame'\s*\|\s*'effect'\)\s*=>\s*void;/;

if (propRegex.test(app)) {
  app = app.replace(
    propRegex,
    "filter:'theme'|'frame'|'effect'|'alarm';setFilter:(v:'theme'|'frame'|'effect'|'alarm')=>void;"
  );
}

if (!app.includes("filter:'theme'|'frame'|'effect'|'alarm'")) {
  fail('Could not establish alarm RewardsPage prop type.');
}

const tabsRegex =
  /const\s+tabs\s*=\s*\[\s*\['theme','Themes'\]\s*,\s*\['frame','Frames'\]\s*,\s*\['effect','Focus effects'\]\s*\]\s*as const;/;

if (tabsRegex.test(app)) {
  app = app.replace(
    tabsRegex,
    "const tabs=[['theme','Themes'],['frame','Frames'],['effect','Focus effects'],['alarm','Focus alarms']] as const;"
  );
}

if (!app.includes("['alarm','Focus alarms']")) {
  fail('Could not add Focus alarms tab.');
}

const filteredRegex =
  /const\s+filtered\s*=\s*catalog\.filter\(r=>r\.kind===filter\s*&&\s*\(!search\.trim\(\)\|\|r\.name\.toLowerCase\(\)\.includes\(search\.toLowerCase\(\)\)\)\);/;

if (filteredRegex.test(app)) {
  app = app.replace(
    filteredRegex,
    "const filtered=filter==='alarm'?[]:catalog.filter(r=>r.kind===filter && (!search.trim()||r.name.toLowerCase().includes(search.toLowerCase())));"
  );
}

if (!app.includes("filter==='alarm'?[]")) {
  fail('Could not update reward filtering for alarms.');
}

const countRegex =
  /<small>\{catalog\.filter\(r=>r\.kind===id\)\.length\}<\/small><\/button>/;

if (countRegex.test(app)) {
  app = app.replace(
    countRegex,
    "<small>{id==='alarm'?focusAlarms.length:catalog.filter(r=>r.kind===id).length}</small></button>"
  );
}

if (!app.includes("id==='alarm'?focusAlarms.length")) {
  fail('Could not update alarm tab count.');
}

/* ============================================================
   4. Show only the alarm section when alarm tab selected
============================================================ */

const mainMarker =
  '<section ref={collectionRef} className="reward-collection panel"';

const mainIndex = app.indexOf(mainMarker);

if (mainIndex < 0) {
  fail('Could not locate main Rewards collection.');
}

const alarmMarker =
  '<section className="reward-collection panel"';

const alarmIndex = app.lastIndexOf(alarmMarker, mainIndex - 1);

if (alarmIndex < 0) {
  fail('Could not locate existing Focus alarm section.');
}

const alarmSectionText = app.slice(alarmIndex, mainIndex);

if (!alarmSectionText.includes('focusAlarms.map')) {
  fail(
    'Located section is not the Focus alarms section. No files changed.'
  );
}

app =
  app.slice(0, alarmIndex) +
  app.slice(alarmIndex).replace(
    alarmMarker,
    `<section className="reward-collection panel" style={filter==='alarm'?undefined:{display:'none'}}`,
    1
  );

const mainIndexAgain = app.indexOf(mainMarker);

if (mainIndexAgain < 0) {
  fail('Could not relocate main Rewards collection.');
}

app =
  app.slice(0, mainIndexAgain) +
  app.slice(mainIndexAgain).replace(
    mainMarker,
    `<section ref={collectionRef} className="reward-collection panel" style={filter==='alarm'?{display:'none'}:undefined}`,
    1
  );

/* ============================================================
   5. Add invoke import
============================================================ */

if (!app.includes("import { invoke } from '@tauri-apps/api/core';")) {
  const firstImportNewline = app.indexOf('\n');

  if (firstImportNewline < 0) {
    fail('Could not find import insertion point.');
  }

  app =
    app.slice(0, firstImportNewline + 1) +
    "import { invoke } from '@tauri-apps/api/core';\n" +
    app.slice(firstImportNewline + 1);
}

/* ============================================================
   6. Alarm audio ref
============================================================ */

const alarmState =
  "const [equippedFocusAlarmId, setEquippedFocusAlarmId] = useState('focus-alarm:default');";

if (!app.includes(alarmState)) {
  fail('Could not locate equippedFocusAlarmId state.');
}

if (!app.includes('const focusAlarmAudioRef')) {
  app = app.replace(
    alarmState,
    `${alarmState}
    const focusAlarmAudioRef = useRef<HTMLAudioElement | null>(null);`
  );
}

/* ============================================================
   7. Native alarm preview
============================================================ */

const previewToken =
  'function previewFocusAlarm(alarm: FocusAlarmDefinition) {';

const previewStart = app.indexOf(previewToken);

if (previewStart < 0) {
  fail('Could not locate previewFocusAlarm.');
}

const afterPreview =
  app.slice(previewStart + previewToken.length);

const nextFunctionAfterPreview =
  afterPreview.match(
    /\n\s*(?:async\s+)?function\s+[A-Za-z_$][A-Za-z0-9_$]*\s*\(/
  );

if (!nextFunctionAfterPreview) {
  fail('Could not locate end of previewFocusAlarm.');
}

const previewEnd =
  previewStart +
  previewToken.length +
  nextFunctionAfterPreview.index +
  1;

const previewReplacement = `
async function previewFocusAlarm(alarm: FocusAlarmDefinition) {
      try {
        const resolved = await resolveResource(alarm.soundFile);

        await invoke('play_focus_alarm', {
          path: resolved
        });

        return;
      } catch (error) {
        console.warn('Native Focus alarm preview failed:', error);
      }

      try {
        const audio =
          focusAlarmAudioRef.current ??
          new Audio(alarm.previewPath);

        audio.volume = 0.9;
        audio.currentTime = 0;
        await audio.play();
      } catch (error) {
        console.warn('Browser Focus alarm preview failed:', error);
      }
    }
`;

app =
  app.slice(0, previewStart) +
  previewReplacement.trim() +
  app.slice(previewEnd);

/* ============================================================
   8. Native completion playback
============================================================ */

const notifyToken =
  'async function notifyFocusCompletion(minutes: number, alarmId: string) {';

const notifyStart = app.indexOf(notifyToken);

if (notifyStart < 0) {
  fail('Could not locate notifyFocusCompletion.');
}

const afterNotify =
  app.slice(notifyStart + notifyToken.length);

const nextFunctionAfterNotify =
  afterNotify.match(
    /\n\s*(?:async\s+)?function\s+[A-Za-z_$][A-Za-z0-9_$]*\s*\(/
  );

if (!nextFunctionAfterNotify) {
  fail('Could not locate end of notifyFocusCompletion.');
}

const notifyEnd =
  notifyStart +
  notifyToken.length +
  nextFunctionAfterNotify.index +
  1;

const notifyReplacement = `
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
`;

app =
  app.slice(0, notifyStart) +
  notifyReplacement.trim() +
  app.slice(notifyEnd);

/* ============================================================
   9. Add native Rust command
============================================================ */

if (!lib.includes('fn play_focus_alarm(path: String)')) {
  const builderIndex = lib.indexOf('tauri::Builder::default()');

  if (builderIndex < 0) {
    fail(
      'Could not locate tauri::Builder::default() in lib.rs.'
    );
  }

  const rustCommand = `
#[tauri::command]
fn play_focus_alarm(path: String) -> Result<(), String> {
  #[cfg(target_os = "windows")]
  {
    let escaped = path.replace("'", "''");

    let script = format!(
      "$player = New-Object System.Media.SoundPlayer; \
       $player.SoundLocation = '{}'; \
       $player.Load(); \
       $player.PlaySync();",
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

`;

  lib =
    lib.slice(0, builderIndex) +
    rustCommand.trimStart() +
    lib.slice(builderIndex);
}

/* ============================================================
   10. Add command to existing generate_handler
============================================================ */

const handlerStart =
  lib.indexOf('tauri::generate_handler![');

if (handlerStart < 0) {
  fail(
    'Could not locate tauri::generate_handler![] in lib.rs.'
  );
}

let bracketDepth = 0;
let handlerEnd = -1;

for (let i = handlerStart; i < lib.length; i++) {
  const ch = lib[i];

  if (ch === '[') bracketDepth++;
  if (ch === ']') {
    bracketDepth--;

    if (bracketDepth === 0) {
      handlerEnd = i;
      break;
    }
  }
}

if (handlerEnd < 0) {
  fail('Could not locate end of generate_handler![]');
}

const handlerBody =
  lib.slice(handlerStart, handlerEnd);

if (!handlerBody.includes('play_focus_alarm')) {
  lib =
    lib.slice(0, handlerEnd) +
    '\n      play_focus_alarm,\n' +
    lib.slice(handlerEnd);
}

/* ============================================================
   11. Validation
============================================================ */

const appChecks = [
  ['alarm catalog', /const FOCUS_ALARMS: FocusAlarmDefinition\[\]/],
  ['alarm tab', /\['alarm','Focus alarms'\]/],
  ['alarm count', /id==='alarm'\?focusAlarms\.length/],
  ['alarm preview invoke', /invoke\('play_focus_alarm'/],
  ['completion playback', /Native Focus completion alarm failed/]
];

for (const [name, regex] of appChecks) {
  if (!regex.test(app)) {
    fail(`App.tsx validation failed: ${name}.`);
  }
}

if (!lib.includes('fn play_focus_alarm(path: String)')) {
  fail('lib.rs validation failed: native alarm command missing.');
}

if (!lib.includes('System.Media.SoundPlayer')) {
  fail('lib.rs validation failed: SoundPlayer missing.');
}

if (!lib.includes('play_focus_alarm,')) {
  fail('lib.rs validation failed: command is not registered.');
}

const claimHandlers =
  app.match(/const\s+claim\s*=\s*async\s*\(/g) || [];

if (claimHandlers.length > 1) {
  fail(
    `Safety check: found ${claimHandlers.length} challenge claim handlers.`
  );
}

/* ============================================================
   12. Write
============================================================ */

if (app === originalApp && lib === originalLib) {
  fail('No changes generated.');
}

backup(appPath, 'App');
backup(libPath, 'lib');

fs.writeFileSync(
  appPath,
  app.replace(/\n/g, '\r\n'),
  'utf8'
);

fs.writeFileSync(
  libPath,
  lib.replace(/\n/g, '\r\n'),
  'utf8'
);

console.log('');
console.log('===============================================');
console.log('LIBA BILANCIA V1.8.0 FOCUS ALARMS V7');
console.log('===============================================');
console.log(`Alarm WAV files: ${wavNames.length}`);
console.log('');
console.log('Applied:');
console.log('  ✓ Focus alarms Rewards tab');
console.log('  ✓ Dynamic alarm catalog');
console.log('  ✓ All discovered WAV files');
console.log('  ✓ Native Windows alarm preview');
console.log('  ✓ Native Windows completion playback');
console.log('  ✓ Existing notification preserved');
console.log('  ✓ Challenge handler untouched');
console.log('');
console.log('Now run:');
console.log('  npm.cmd run build');
console.log('');