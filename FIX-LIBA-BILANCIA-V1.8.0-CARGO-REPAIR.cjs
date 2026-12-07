const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const root = process.cwd();
const tauriDir = path.join(root, 'src-tauri');
const cargoToml = path.join(tauriDir, 'Cargo.toml');
const cargoLock = path.join(tauriDir, 'Cargo.lock');

function fail(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
}

function run(cmd, args) {
  console.log(`Running: ${cmd} ${args.join(' ')}`);
  const result = cp.spawnSync(cmd, args, {
    cwd: tauriDir,
    stdio: 'inherit',
    windowsHide: false
  });

  if (result.error) {
    fail(`Cargo command could not start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    fail(`Cargo update failed (exit ${result.status}).`);
  }
}

console.log('==================================================');
console.log('LIBA BILANCIA V1.8.0 CARGO REPAIR');
console.log('==================================================');

if (!fs.existsSync(cargoToml)) {
  fail(`Could not find ${cargoToml}. Run this from the Liba Bilancia project root.`);
}

if (!fs.existsSync(cargoLock)) {
  console.log('Cargo.lock not found. Cargo will create/update it normally.');
}

console.log(`Cargo working directory: ${tauriDir}`);
run('cargo.exe', ['update', '-p', 'tauri-utils']);

console.log('');
console.log('Cargo repair complete.');
console.log('Next: npm.cmd run tauri build');
