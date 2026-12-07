const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = process.cwd();
const APP = path.join(ROOT, 'src', 'App.tsx');
const PACKAGE = path.join(ROOT, 'package.json');
const CARGO = path.join(ROOT, 'src-tauri', 'Cargo.toml');
const VERSION = '2.3.1';

function fail(message) { throw new Error(message); }
function read(file) {
  if (!fs.existsSync(file)) fail(`Missing required file: ${file}`);
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}
function write(file, value) { fs.writeFileSync(file, value, 'utf8'); }
function backup(file) {
  if (!fs.existsSync(file)) return;
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const target = `${file}.bak-v1.8.0-focus-alarms-repair-${stamp}`;
  fs.copyFileSync(file, target);
  console.log(`Backup: ${target}`);
}

function repairApp() {
  let app = read(APP);
  const effectPattern = /\n  \/\/ Load the account-scoped Focus completion alarm after auth\/profile hydration\.\n  useEffect\(\(\) => \{[\s\S]*?\n  \}, \[user\?\.id, offlineProfile\?\.id\]\);/;
  const match = app.match(effectPattern);
  if (!match) {
    if (app.includes('Load the account-scoped Focus completion alarm after auth/profile hydration.')) {
      fail('Found the Focus alarm hydration effect, but its exact dependency shape has changed. Refusing to make an unsafe edit.');
    }
    console.log('Focus alarm hydration effect was not found; no App.tsx move needed.');
    return;
  }

  const effectBlock = match[0].replace(/^\n/, '');
  app = app.replace(effectPattern, '');

  const profileState = '  const [offlineProfile, setOfflineProfile] = useState<OfflineProfileSnapshot | null>(() => readOfflineProfile());';
  if (!app.includes(profileState)) fail('Could not find offlineProfile state declaration.');
  app = app.replace(profileState, `${profileState}\n\n${effectBlock}`);

  write(APP, app);
  console.log('Changed src/App.tsx: moved Focus alarm hydration effect below offlineProfile state declaration.');
}

function ensurePackageVersion() {
  const pkg = JSON.parse(read(PACKAGE));
  pkg.dependencies = pkg.dependencies || {};
  if (pkg.dependencies['@tauri-apps/plugin-notification'] !== VERSION) {
    pkg.dependencies['@tauri-apps/plugin-notification'] = VERSION;
    write(PACKAGE, JSON.stringify(pkg, null, 2) + '\n');
    console.log(`Changed package.json: @tauri-apps/plugin-notification ${VERSION}`);
  } else {
    console.log('package.json notification dependency already correct.');
  }
}

function ensureCargoVersion() {
  let cargo = read(CARGO);
  if (!/tauri-plugin-notification\s*=/.test(cargo)) {
    const anchor = 'tauri-plugin-opener = "2"';
    if (!cargo.includes(anchor)) fail('Could not find Cargo plugin dependency anchor.');
    cargo = cargo.replace(anchor, `${anchor}\ntauri-plugin-notification = "=${VERSION}"`);
    write(CARGO, cargo);
    console.log(`Changed Cargo.toml: tauri-plugin-notification = "=${VERSION}"`);
  } else {
    console.log('Cargo.toml notification dependency already present.');
  }
}

function installNpmDependency() {
  const command = `npm.cmd install @tauri-apps/plugin-notification@${VERSION} --save-exact`;
  console.log(`Running via cmd.exe: ${command}`);
  cp.execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', command], {
    cwd: ROOT,
    stdio: 'inherit',
    windowsHide: false,
  });
}

function main() {
  console.log('==============================================');
  console.log('LIBA BILANCIA V1.8.0 FOCUS ALARMS REPAIR');
  console.log('==============================================');
  backup(APP);
  backup(PACKAGE);
  backup(CARGO);

  repairApp();
  ensurePackageVersion();
  ensureCargoVersion();
  console.log('TEST: npm install skipped.');

  console.log('');
  console.log('Repair complete.');
  console.log('Next: npm.cmd run build');
  console.log('Then: npm.cmd run tauri build');
}

main();
