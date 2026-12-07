const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const root = process.cwd();
const pkgPath = path.join(root, 'package.json');
const tauriConfigPath = path.join(root, 'src-tauri', 'tauri.conf.json');
const cargoLockPath = path.join(root, 'src-tauri', 'Cargo.lock');

function fail(msg) { console.error(`ERROR: ${msg}`); process.exit(1); }
function backup(file) {
  if (!fs.existsSync(file)) return null;
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g,'').slice(0,14);
  const bak = `${file}.bak-v1.8.0-release-repair-${stamp}`;
  fs.copyFileSync(file, bak);
  console.log(`Backup: ${bak}`);
  return bak;
}
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { fail(`Could not parse ${file}: ${e.message}`); }
}
function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}
function detectTauriCrateVersion() {
  if (!fs.existsSync(cargoLockPath)) return null;
  const txt = fs.readFileSync(cargoLockPath, 'utf8');
  const blocks = txt.split(/\n\[\[package\]\]\n/);
  for (const block of blocks) {
    if (/^name = "tauri"$/m.test(block)) {
      const m = block.match(/^version = "([^"]+)"$/m);
      if (m) return m[1];
    }
  }
  return null;
}
function run(cmd, args, label) {
  console.log(`Running: ${cmd} ${args.join(' ')}`);
  const r = cp.spawnSync(cmd, args, { stdio: 'inherit', windowsHide: false });
  if (r.error || r.status !== 0) {
    fail(`${label} failed${r.error ? `: ${r.error.message}` : ` (exit ${r.status})`}`);
  }
}

console.log('==============================================');
console.log('LIBA BILANCIA V1.8.0 RELEASE SETUP REPAIR');
console.log('==============================================');

if (!fs.existsSync(pkgPath)) fail('package.json not found. Run this from the project root.');
if (!fs.existsSync(tauriConfigPath)) fail('src-tauri/tauri.conf.json not found.');

const targetCliVersion = detectTauriCrateVersion() || '2.12.5';
const pkg = readJson(pkgPath);
const tauri = readJson(tauriConfigPath);

backup(pkgPath);
backup(tauriConfigPath);
if (fs.existsSync(cargoLockPath)) backup(cargoLockPath);

if (pkg.version !== '1.8.0') {
  pkg.version = '1.8.0';
  console.log('Changed package.json: version -> 1.8.0');
}
if (!pkg.devDependencies) pkg.devDependencies = {};
if (pkg.devDependencies['@tauri-apps/cli'] && pkg.devDependencies['@tauri-apps/cli'] !== targetCliVersion) {
  pkg.devDependencies['@tauri-apps/cli'] = targetCliVersion;
  console.log(`Changed package.json: @tauri-apps/cli -> ${targetCliVersion} to match tauri crate`);
}
if (tauri.version !== '1.8.0') {
  tauri.version = '1.8.0';
  console.log('Changed src-tauri/tauri.conf.json: version -> 1.8.0');
}
writeJson(pkgPath, pkg);
writeJson(tauriConfigPath, tauri);

run('cmd.exe', ['/d','/s','/c','npm.cmd','install','--save-exact',`@tauri-apps/cli@${targetCliVersion}`], 'npm dependency alignment');
run('cargo.exe', ['update','-p','tauri-utils'], 'tauri-utils update');

console.log('');
console.log('Release configuration repair complete.');
console.log(`Tauri crate detected: ${targetCliVersion}`);
console.log(`Tauri CLI aligned to: ${targetCliVersion}`);
console.log('App version aligned to: 1.8.0');
console.log('');
console.log('SIGNING CHECK (does not print or expose the key):');
console.log(`TAURI_SIGNING_PRIVATE_KEY present: ${Boolean(process.env.TAURI_SIGNING_PRIVATE_KEY)}`);
console.log(`TAURI_SIGNING_PRIVATE_KEY_PASSWORD present: ${Boolean(process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD)}`);
console.log('');
console.log('Before the normal release build, load the EXISTING private signing key in this PowerShell session.');
console.log('Do NOT generate a new key, because the public key already in tauri.conf.json must keep matching the existing release key.');
console.log('Then run:');
console.log('  npm.cmd run tauri build');
