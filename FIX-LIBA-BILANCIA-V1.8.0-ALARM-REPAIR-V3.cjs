const fs = require('fs');
const path = require('path');

const root = process.cwd();
const appPath = path.join(root, 'src', 'App.tsx');
const publicAlarmDir = path.join(root, 'public', 'focus-alarms');
const resourceAlarmDir = path.join(root, 'src-tauri', 'resources', 'focus-alarms');

function fail(message) {
  console.error(`\nERROR: ${message}\n`);
  process.exit(1);
}

function backup(file, tag) {
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const target = `${file}.bak-v1.8.0-alarm-repair-v3-${tag}-${stamp}`;
  fs.copyFileSync(file, target);
  console.log(`Backup: ${target}`);
  return target;
}

if (!fs.existsSync(appPath)) {
  fail(`Could not find ${appPath}. Run this from the Liba Bilancia project root.`);
}

/*
 * Read internally as LF so matching is independent of Windows CRLF formatting.
 * The original line-ending style is restored before writing.
 */
let appRaw = fs.readFileSync(appPath, 'utf8');
const originalRaw = appRaw;
const outputNewline = appRaw.includes('\r\n') ? '\r\n' : '\n';
let app = appRaw.replace(/\r\n/g, '\n');

/* 1. Synchronize alarm WAV files. */
fs.mkdirSync(publicAlarmDir, { recursive: true });
fs.mkdirSync(resourceAlarmDir, { recursive: true });

const names = new Set([
  ...fs.readdirSync(publicAlarmDir).filter(name => /\.wav$/i.test(name)),
  ...fs.readdirSync(resourceAlarmDir).filter(name => /\.wav$/i.test(name)),
]);

if (!names.size) {
  fail('No .wav files were found in public/focus-alarms or src-tauri/resources/focus-alarms.');
}

for (const name of names) {
  const pub = path.join(publicAlarmDir, name);
  const res = path.join(resourceAlarmDir, name);
  if (fs.existsSync(pub) && !fs.existsSync(res)) fs.copyFileSync(pub, res);
  if (fs.existsSync(res) && !fs.existsSync(pub)) fs.copyFileSync(res, pub);
}

const wavNames = [...new Set([
  ...fs.readdirSync(publicAlarmDir).filter(name => /\.wav$/i.test(name)),
  ...fs.readdirSync(resourceAlarmDir).filter(name => /\.wav$/i.test(name)),
])].sort((a, b) => a.localeCompare(b));

/* 2. Replace the alarm catalog with every discovered WAV. */
function alarmIdFromFile(name, index) {
  const base = name
    .replace(/\.wav$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `alarm-${index + 1}`;
  return `focus-alarm:${base}`;
}

function alarmName(name) {
  return name
    .replace(/\.wav$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, ch => ch.toUpperCase());
}

function alarmPrice(index, filename) {
  const stem = filename.replace(/\.wav$/i, '').toLowerCase();
  if (stem === 'default') return 0;
  if (stem === 'soft-bell') return 100;
  if (stem === 'digital-chime') return 150;
  if (stem === 'aurora') return 200;
  if (index <= 4) return 250;
  if (index <= 8) return 350;
  if (index <= 12) return 500;
  if (index <= 16) return 700;
  return 900;
}

function glyph(index) {
  return ['◌', '⌁', '✦', '◈', '✧', '◍', '◇', '✺', '❖', '◉'][index % 10];
}

const usedIds = new Set();
const entries = wavNames.map((filename, index) => {
  let id = alarmIdFromFile(filename, index);
  if (usedIds.has(id)) {
    let n = 2;
    while (usedIds.has(`${id}-${n}`)) n += 1;
    id = `${id}-${n}`;
  }
  usedIds.add(id);

  const name = alarmName(filename);
  const price = alarmPrice(index, filename);
  const description = price === 0
    ? "Liba's standard Focus completion alarm."
    : `Original Focus completion sound — ${name}.`;

  return `  { id: ${JSON.stringify(id)}, name: ${JSON.stringify(name)}, description: ${JSON.stringify(description)}, price: ${price}, soundFile: ${JSON.stringify(`resources/focus-alarms/${filename}`)}, previewPath: ${JSON.stringify(`/focus-alarms/${filename}`)}, glyph: ${JSON.stringify(glyph(index))} }`;
}).join(',\n');

const alarmDefinitionPattern =
  /type FocusAlarmDefinition\s*=\s*\{[\s\S]*?\};\s*const FOCUS_ALARMS:\s*FocusAlarmDefinition\[\]\s*=\s*\[[\s\S]*?\];\s*const FOCUS_ALARM_STORAGE_KEY\s*=\s*['"]liba-bilancia-focus-alarm-v1['"];\s*function focusAlarmStorageKey\([\s\S]*?function focusAlarmById\([\s\S]*?\);/;

if (!alarmDefinitionPattern.test(app)) {
  fail('Could not locate the current FOCUS_ALARMS definition block. No files were changed.');
}

const newAlarmDefinition =
`type FocusAlarmDefinition = { id: string; name: string; description: string; price: number; soundFile: string; previewPath: string; glyph: string };
const FOCUS_ALARMS: FocusAlarmDefinition[] = [
${entries}
];
const FOCUS_ALARM_STORAGE_KEY = 'liba-bilancia-focus-alarm-v1';
function focusAlarmStorageKey(ownerId: string) { return FOCUS_ALARM_STORAGE_KEY + ':' + ownerId; }
function focusAlarmById(id: string) { return FOCUS_ALARMS.find(item => item.id === id) ?? FOCUS_ALARMS[0]; }`;

app = app.replace(alarmDefinitionPattern, newAlarmDefinition);

/* 3. Make Focus alarms a real Rewards tab. */
const statePattern =
  /const \[shopFilter, setShopFilter\] = useState<'theme'\s*\|\s*'frame'\s*\|\s*'effect'>\('theme'\);/;

if (!statePattern.test(app)) fail('Could not locate shopFilter state. No files were changed.');

app = app.replace(
  statePattern,
  "const [shopFilter, setShopFilter] = useState<'theme' | 'frame' | 'effect' | 'alarm'>('theme');"
);

const propsPattern =
  /filter:\s*'theme'\s*\|\s*'frame'\s*\|\s*'effect';\s*setFilter:\s*\(v:\s*'theme'\s*\|\s*'frame'\s*\|\s*'effect'\)\s*=>\s*void;/;

if (!propsPattern.test(app)) fail('Could not locate the RewardsPage filter prop type. No files were changed.');

app = app.replace(
  propsPattern,
  "filter:'theme'|'frame'|'effect'|'alarm';setFilter:(v:'theme'|'frame'|'effect'|'alarm')=>void;"
);

const tabsPattern =
  /const tabs=\[\['theme','Themes'\],\['frame','Frames'\],\['effect','Focus effects'\]\]\s*as const;/;

if (!tabsPattern.test(app)) fail('Could not locate the RewardsPage tabs array. No files were changed.');

app = app.replace(
  tabsPattern,
  "const tabs=[['theme','Themes'],['frame','Frames'],['effect','Focus effects'],['alarm','Focus alarms']] as const;"
);

const filteredPattern =
  /const filtered=catalog\.filter\(r=>r\.kind===filter && \(!search\.trim\(\)\|\|r\.name\.toLowerCase\(\)\.includes\(search\.toLowerCase\(\)\)\)\);/;

if (!filteredPattern.test(app)) fail('Could not locate the RewardsPage filtered collection expression. No files were changed.');

app = app.replace(
  filteredPattern,
  "const filtered=filter==='alarm'?[]:catalog.filter(r=>r.kind===filter && (!search.trim()||r.name.toLowerCase().includes(search.toLowerCase())));"
);

const tabCountPattern =
  /<small>\{catalog\.filter\(r=>r\.kind===id\)\.length\}<\/small><\/button>/;

if (!tabCountPattern.test(app)) fail('Could not locate the reward-tab item count expression. No files were changed.');

app = app.replace(
  tabCountPattern,
  "<small>{id==='alarm'?focusAlarms.length:catalog.filter(r=>r.kind===id).length}</small></button>"
);

/* 4. Move the existing alarm collection behind the alarm tab. */
const alarmStartMatch = app.match(
  /<section className="reward-collection panel"[^>]*>[\s\S]*?<h3[^>]*>\s*Focus completion alarms\s*<\/h3>/
);

if (!alarmStartMatch || alarmStartMatch.index == null) {
  fail('Could not locate the Focus completion alarm section by heading. No files were changed.');
}

const alarmStart = alarmStartMatch.index;
const alarmEnd = app.indexOf('<section ref={collectionRef}', alarmStart);

if (alarmEnd < 0) {
  fail('Could not locate the main Rewards collection after the Focus alarm section. No files were changed.');
}

const alarmSection = app.slice(alarmStart, alarmEnd);

if (!alarmSection.includes('focusAlarms.map')) {
  fail('Located the Focus alarm heading, but the alarm card list was not found. No files were changed.');
}

if (!/^\{filter==='alarm'&&\(/.test(app.slice(Math.max(0, alarmStart - 30), alarmStart))) {
  app =
    app.slice(0, alarmStart) +
    `{filter==='alarm'&&(${alarmSection})}` +
    app.slice(alarmEnd);
}

/* 5. Add a preloaded direct-audio path for Focus completion. */
const alarmStateAnchor =
  "const [equippedFocusAlarmId, setEquippedFocusAlarmId] = useState('focus-alarm:default');";

if (!app.includes(alarmStateAnchor)) {
  fail('Could not find equippedFocusAlarmId state. No files were changed.');
}

if (!app.includes('const focusAlarmAudioRef = useRef<HTMLAudioElement | null>(null);')) {
  app = app.replace(
    alarmStateAnchor,
    `${alarmStateAnchor}\n    const focusAlarmAudioRef = useRef<HTMLAudioElement | null>(null);`
  );
}

/*
 * Locate the account-scoped effect semantically rather than matching a
 * particular newline/blank-line layout.
 */
const ownerEffectRegex =
  /(\s*\/\/ Load the account-scoped Focus completion alarm after auth\/profile hydration\.\s*useEffect\(\(\) => \{[\s\S]*?\n\s*\}, \[user\?\.id, offlineProfile\?\.id\]\);)/;

const ownerEffectMatch = app.match(ownerEffectRegex);

if (!ownerEffectMatch) {
  fail('Could not locate the account-scoped Focus alarm useEffect block. No files were changed.');
}

const ownerEffectBlock = ownerEffectMatch[1];

if (!ownerEffectBlock.includes('focusAlarmStorageKey(ownerId)')) {
  fail('Found the account-scoped Focus effect, but its storage-key logic was not recognized. No files were changed.');
}

if (!app.includes('focusAlarmAudioRef.current = audio;')) {
  const preloadEffect =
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
          try { audio.removeAttribute('src'); } catch {}
        }
        focusAlarmAudioRef.current = null;
      };
    }, [equippedFocusAlarmId]);

`;
  app = app.replace(ownerEffectBlock, ownerEffectBlock + preloadEffect);
}

/* 6. Replace completion notification with direct playback + Windows notification. */
const notifyPattern =
  /  async function notifyFocusCompletion\(minutes: number, alarmId: string\) \{[\s\S]*?\n    async function startActivity\(id:string\)/;

if (!notifyPattern.test(app)) {
  fail('Could not locate notifyFocusCompletion. No files were changed.');
}

app = app.replace(
  notifyPattern,
  `  async function notifyFocusCompletion(minutes: number, alarmId: string) {
      if (!data?.settings.notificationsEnabled) return;

      const alarm = focusAlarmById(alarmId);

      try {
        const audio = focusAlarmAudioRef.current ?? new Audio(alarm.previewPath);
        audio.volume = 0.9;
        audio.currentTime = 0;
        void audio.play().catch(error => {
          console.warn('Direct Focus alarm playback was blocked:', error);
        });
      } catch (error) {
        console.warn('Direct Focus alarm playback failed:', error);
      }

      try {
        let granted = await isPermissionGranted();
        if (!granted) {
          const permission = await requestPermission();
          granted = permission === 'granted';
        }
        if (!granted) return;

        const sound = await resolveResource(alarm.soundFile).catch(() => '');
        sendNotification({
          title: 'Focus session complete',
          body: String(minutes) + ' ' + (minutes === 1 ? 'minute' : 'minutes') + ' of focused time achieved.',
          ...(sound ? { sound } : {}),
        });
      } catch (error) {
        console.warn('Native Focus completion notification failed:', error);
      }
    }

    async function startActivity(id:string)`
);

/* 7. Validate the finished source before writing anything. */
const validations = [
  ['alarm definitions', /const FOCUS_ALARMS: FocusAlarmDefinition\[\] = \[[\s\S]*?\];/],
  ['alarm tab', /'alarm','Focus alarms'/],
  ['alarm section wrapper', /\{filter==='alarm'&&\(<section className="reward-collection panel"/],
  ['alarm count', /id==='alarm'\?focusAlarms\.length/],
  ['audio ref', /const focusAlarmAudioRef = useRef<HTMLAudioElement \| null>\(null\);/],
  ['preload effect', /focusAlarmAudioRef\.current = audio;/],
  ['direct playback', /Direct Focus alarm playback/],
  ['native playback', /resolveResource\(alarm\.soundFile\)/],
];

for (const [label, pattern] of validations) {
  if (!pattern.test(app)) {
    fail(`Validation failed for ${label}. Original App.tsx was not changed.`);
  }
}

if (app === originalRaw.replace(/\r\n/g, '\n')) {
  fail('No changes were produced.');
}

const outputApp = app.replace(/\n/g, outputNewline);

backup(appPath, 'App');
fs.writeFileSync(appPath, outputApp, 'utf8');

console.log('');
console.log('==============================================');
console.log('LIBA BILANCIA V1.8.0 ALARM REPAIR V3');
console.log('==============================================');
console.log(`Alarm WAV files found: ${wavNames.length}`);
console.log('Alarm assets synchronized.');
console.log('Focus alarms are now a real Rewards tab.');
console.log('All discovered WAV alarms are included.');
console.log('Selected alarms are preloaded for direct playback.');
console.log('Windows native notification sound remains enabled.');
console.log('Original App.tsx line-ending style preserved.');
console.log('');
console.log('The live Supabase exchange RPC is already Season-aware.');
console.log('');
console.log('Next:');
console.log('  npm.cmd run build');
console.log('  npm.cmd run tauri dev');
