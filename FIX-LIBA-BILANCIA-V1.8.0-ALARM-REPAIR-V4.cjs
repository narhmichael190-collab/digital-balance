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
  const target = `${file}.bak-v1.8.0-alarm-repair-v4-${tag}-${stamp}`;
  fs.copyFileSync(file, target);
  console.log(`Backup: ${target}`);
}

if (!fs.existsSync(appPath)) {
  fail(`Could not find ${appPath}. Run this from the Liba Bilancia project root.`);
}

const originalRaw = fs.readFileSync(appPath, 'utf8');
const newline = originalRaw.includes('\r\n') ? '\r\n' : '\n';
let app = originalRaw.replace(/\r\n/g, '\n');

/* -----------------------------------------------------------
   1. Sync all WAV alarm assets.
----------------------------------------------------------- */
fs.mkdirSync(publicAlarmDir, { recursive: true });
fs.mkdirSync(resourceAlarmDir, { recursive: true });

const initialWavs = new Set([
  ...fs.readdirSync(publicAlarmDir).filter(n => /\.wav$/i.test(n)),
  ...fs.readdirSync(resourceAlarmDir).filter(n => /\.wav$/i.test(n)),
]);

if (!initialWavs.size) {
  fail('No .wav files found in public/focus-alarms or src-tauri/resources/focus-alarms.');
}

for (const name of initialWavs) {
  const sourcePublic = path.join(publicAlarmDir, name);
  const sourceResource = path.join(resourceAlarmDir, name);

  if (fs.existsSync(sourcePublic) && !fs.existsSync(sourceResource)) {
    fs.copyFileSync(sourcePublic, sourceResource);
  } else if (fs.existsSync(sourceResource) && !fs.existsSync(sourcePublic)) {
    fs.copyFileSync(sourceResource, sourcePublic);
  }
}

const wavNames = [...new Set([
  ...fs.readdirSync(publicAlarmDir).filter(n => /\.wav$/i.test(n)),
  ...fs.readdirSync(resourceAlarmDir).filter(n => /\.wav$/i.test(n)),
])].sort((a, b) => a.localeCompare(b));

/* -----------------------------------------------------------
   2. Replace FOCUS_ALARMS with every discovered WAV.
----------------------------------------------------------- */
function slug(name, index) {
  const base = name
    .replace(/\.wav$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `alarm-${index + 1}`;
  return base;
}

function prettyName(name) {
  return name
    .replace(/\.wav$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
}

function priceFor(index, filename) {
  const key = filename.replace(/\.wav$/i, '').toLowerCase();
  if (key === 'default') return 0;
  if (key === 'soft-bell') return 100;
  if (key === 'digital-chime') return 150;
  if (key === 'aurora') return 200;
  if (index <= 4) return 250;
  if (index <= 8) return 350;
  if (index <= 12) return 500;
  if (index <= 16) return 700;
  return 900;
}

function iconFor(index) {
  return ['◌', '⌁', '✦', '◈', '✧', '◍', '◇', '✺', '❖', '◉'][index % 10];
}

const ids = new Set();
const alarmEntries = wavNames.map((filename, index) => {
  let id = `focus-alarm:${slug(filename, index)}`;
  if (ids.has(id)) {
    let n = 2;
    while (ids.has(`${id}-${n}`)) n += 1;
    id = `${id}-${n}`;
  }
  ids.add(id);

  const name = prettyName(filename);
  const price = priceFor(index, filename);
  const description = price === 0
    ? "Liba's standard Focus completion alarm."
    : `Original Focus completion sound — ${name}.`;

  return `  { id: ${JSON.stringify(id)}, name: ${JSON.stringify(name)}, description: ${JSON.stringify(description)}, price: ${price}, soundFile: ${JSON.stringify(`resources/focus-alarms/${filename}`)}, previewPath: ${JSON.stringify(`/focus-alarms/${filename}`)}, glyph: ${JSON.stringify(iconFor(index))} }`;
}).join(',\n');

const alarmDefRegex =
  /type FocusAlarmDefinition\s*=\s*\{[\s\S]*?\};\s*const FOCUS_ALARMS:\s*FocusAlarmDefinition\[\]\s*=\s*\[[\s\S]*?\];\s*const FOCUS_ALARM_STORAGE_KEY\s*=\s*['"]liba-bilancia-focus-alarm-v1['"];\s*function focusAlarmStorageKey\([\s\S]*?function focusAlarmById\([\s\S]*?\);/;

if (!alarmDefRegex.test(app)) {
  fail('Could not locate the current Focus alarm catalog. No files were changed.');
}

const alarmDefReplacement =
`type FocusAlarmDefinition = { id: string; name: string; description: string; price: number; soundFile: string; previewPath: string; glyph: string };
const FOCUS_ALARMS: FocusAlarmDefinition[] = [
${alarmEntries}
];
const FOCUS_ALARM_STORAGE_KEY = 'liba-bilancia-focus-alarm-v1';
function focusAlarmStorageKey(ownerId: string) { return FOCUS_ALARM_STORAGE_KEY + ':' + ownerId; }
function focusAlarmById(id: string) { return FOCUS_ALARMS.find(item => item.id === id) ?? FOCUS_ALARMS[0]; }`;

app = app.replace(alarmDefRegex, alarmDefReplacement);

/* -----------------------------------------------------------
   3. Rewards tab: add 'alarm'.
----------------------------------------------------------- */
const shopFilterRegex =
  /const \[shopFilter, setShopFilter\] = useState<'theme'\s*\|\s*'frame'\s*\|\s*'effect'>\('theme'\);/;

if (!shopFilterRegex.test(app)) {
  fail('Could not locate shopFilter state. No files were changed.');
}

app = app.replace(
  shopFilterRegex,
  "const [shopFilter, setShopFilter] = useState<'theme' | 'frame' | 'effect' | 'alarm'>('theme');"
);

const rewardsPropRegex =
  /filter:\s*'theme'\s*\|\s*'frame'\s*\|\s*'effect';\s*setFilter:\s*\(v:\s*'theme'\s*\|\s*'frame'\s*\|\s*'effect'\)\s*=>\s*void;/;

if (!rewardsPropRegex.test(app)) {
  fail('Could not locate RewardsPage filter prop types. No files were changed.');
}

app = app.replace(
  rewardsPropRegex,
  "filter:'theme'|'frame'|'effect'|'alarm';setFilter:(v:'theme'|'frame'|'effect'|'alarm')=>void;"
);

const tabsRegex =
  /const tabs\s*=\s*\[\['theme','Themes'\],\s*\['frame','Frames'\],\s*\['effect','Focus effects'\]\]\s*as const;/;

if (!tabsRegex.test(app)) {
  fail('Could not locate the Rewards tabs array. No files were changed.');
}

app = app.replace(
  tabsRegex,
  "const tabs=[['theme','Themes'],['frame','Frames'],['effect','Focus effects'],['alarm','Focus alarms']] as const;"
);

const filteredRegex =
  /const filtered\s*=\s*catalog\.filter\(r=>r\.kind===filter && \(!search\.trim\(\)\|\|r\.name\.toLowerCase\(\)\.includes\(search\.toLowerCase\(\)\)\)\);/;

if (!filteredRegex.test(app)) {
  fail('Could not locate the Rewards filtered collection expression. No files were changed.');
}

app = app.replace(
  filteredRegex,
  "const filtered=filter==='alarm'?[]:catalog.filter(r=>r.kind===filter && (!search.trim()||r.name.toLowerCase().includes(search.toLowerCase())));"
);

const tabCountRegex =
  /<small>\{catalog\.filter\(r=>r\.kind===id\)\.length\}<\/small><\/button>/;

if (!tabCountRegex.test(app)) {
  fail('Could not locate the Rewards tab count expression. No files were changed.');
}

app = app.replace(
  tabCountRegex,
  "<small>{id==='alarm'?focusAlarms.length:catalog.filter(r=>r.kind===id).length}</small></button>"
);

/* -----------------------------------------------------------
   4. Put the existing alarm collection behind the alarm tab.
----------------------------------------------------------- */
const alarmHeading = '<h3 style={{margin:\'4px 0 2px\'}}>Focus completion alarms</h3>';
const headingIndex = app.indexOf(alarmHeading);

if (headingIndex < 0) {
  fail('Could not locate the current "Focus completion alarms" heading. No files were changed.');
}

const alarmSectionStart = app.lastIndexOf('<section className="reward-collection panel"', headingIndex);

if (alarmSectionStart < 0) {
  fail('Could not locate the opening Focus alarm section. No files were changed.');
}

const collectionStart = app.indexOf('<section ref={collectionRef}', headingIndex);

if (collectionStart < 0) {
  fail('Could not locate the main reward collection after the alarm section. No files were changed.');
}

const alarmSectionText = app.slice(alarmSectionStart, collectionStart);

if (!alarmSectionText.includes('focusAlarms.map')) {
  fail('The located alarm section does not contain the Focus alarm cards. No files were changed.');
}

const wrappedAlarmSection = `{filter==='alarm'&&(${alarmSectionText})}`;
app = app.slice(0, alarmSectionStart) + wrappedAlarmSection + app.slice(collectionStart);

/* -----------------------------------------------------------
   5. Add audio ref + preload effect after alarm state.
----------------------------------------------------------- */
const alarmStateAnchor =
  "const [equippedFocusAlarmId, setEquippedFocusAlarmId] = useState('focus-alarm:default');";

if (!app.includes(alarmStateAnchor)) {
  fail('Could not locate equippedFocusAlarmId state. No files were changed.');
}

if (!app.includes('const focusAlarmAudioRef = useRef<HTMLAudioElement | null>(null);')) {
  app = app.replace(
    alarmStateAnchor,
    `${alarmStateAnchor}\n    const focusAlarmAudioRef = useRef<HTMLAudioElement | null>(null);`
  );
}

/*
 * Find the account-scoped effect by its opening comment and the unique
 * dependency array. This is intentionally independent of indentation.
 */
const effectStart = app.indexOf('// Load the account-scoped Focus completion alarm after auth/profile hydration.');

if (effectStart < 0) {
  fail('Could not locate the account-scoped Focus alarm effect. No files were changed.');
}

const effectEndToken = '}, [user?.id, offlineProfile?.id]);';
const effectEnd = app.indexOf(effectEndToken, effectStart);

if (effectEnd < 0) {
  fail('Could not locate the end of the account-scoped Focus alarm effect. No files were changed.');
}

const accountAlarmEffect = app.slice(effectStart, effectEnd + effectEndToken.length);

if (!accountAlarmEffect.includes('focusAlarmStorageKey(ownerId)')) {
  fail('The account-scoped Focus alarm effect was found, but its storage logic is not recognized. No files were changed.');
}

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

if (!app.includes('focusAlarmAudioRef.current = audio;')) {
  app = app.slice(0, effectEnd + effectEndToken.length) +
    preloadEffect +
    app.slice(effectEnd + effectEndToken.length);
}

/* -----------------------------------------------------------
   6. Replace notifyFocusCompletion using function-name boundaries.
----------------------------------------------------------- */
const notifyStartToken = 'async function notifyFocusCompletion(minutes: number, alarmId: string) {';
const startActivityToken = 'async function startActivity(id:string) {';

const notifyStart = app.indexOf(notifyStartToken);

if (notifyStart < 0) {
  fail('Could not locate notifyFocusCompletion. No files were changed.');
}

const startActivity = app.indexOf(startActivityToken, notifyStart + notifyStartToken.length);

if (startActivity < 0) {
  fail('Found notifyFocusCompletion but could not locate startActivity() after it. No files were changed.');
}

const replacementNotify =
`async function notifyFocusCompletion(minutes: number, alarmId: string) {
      if (!data?.settings.notificationsEnabled) return;

      const alarm = focusAlarmById(alarmId);

      // Direct playback helps when Liba is still open in the foreground.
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

      // Native Windows notification is the background/minimized fallback.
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
          body: \`\${minutes} \${minutes === 1 ? 'minute' : 'minutes'} of focused time achieved.\`,
          ...(sound ? { sound } : {}),
        });
      } catch (error) {
        console.warn('Native Focus completion notification failed:', error);
      }
    }

    `;

app = app.slice(0, notifyStart) +
  replacementNotify +
  app.slice(startActivity);

/* -----------------------------------------------------------
   7. Final validation before writing.
----------------------------------------------------------- */
const checks = [
  ['all alarm WAV entries', /const FOCUS_ALARMS: FocusAlarmDefinition\[\] = \[[\s\S]+?\];/],
  ['alarm tab', /\['alarm','Focus alarms'\]/],
  ['alarm filter count', /id==='alarm'\?focusAlarms\.length/],
  ['alarm section wrapper', /\{filter==='alarm'&&\(<section className="reward-collection panel"/],
  ['audio ref', /const focusAlarmAudioRef = useRef<HTMLAudioElement \| null>\(null\);/],
  ['audio preload', /focusAlarmAudioRef\.current = audio;/],
  ['notify function', /async function notifyFocusCompletion\(minutes: number, alarmId: string\)/],
  ['native sound', /resolveResource\(alarm\.soundFile\)/],
  ['direct playback', /Direct Focus alarm playback was blocked/],
];

for (const [label, pattern] of checks) {
  if (!pattern.test(app)) {
    fail(`Final validation failed for ${label}. No files were changed.`);
  }
}

const output = app.replace(/\n/g, newline);

if (output === originalRaw) {
  fail('The patch produced no changes.');
}

backup(appPath, 'App');
fs.writeFileSync(appPath, output, 'utf8');

console.log('');
console.log('==============================================');
console.log('LIBA BILANCIA V1.8.0 ALARM REPAIR V4');
console.log('==============================================');
console.log(`Alarm WAV files found: ${wavNames.length}`);
console.log('Alarm catalog rebuilt from available WAV files.');
console.log('Focus alarms moved into their own Rewards tab.');
console.log('Selected alarm is preloaded for playback.');
console.log('Direct audio + native Windows notification are enabled.');
console.log('Original App.tsx line endings preserved.');
console.log('');
console.log('Next:');
console.log('  npm.cmd run build');
console.log('  npm.cmd run tauri dev');
console.log('');
