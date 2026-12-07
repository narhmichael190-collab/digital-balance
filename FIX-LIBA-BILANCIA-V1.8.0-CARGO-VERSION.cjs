const fs = require('fs');
const path = require('path');

const root = process.cwd();
const cargoPath = path.join(root, 'src-tauri', 'Cargo.toml');
const backupPath = `${cargoPath}.bak-v1.8.0-cargo-version-${Date.now()}`;

if (!fs.existsSync(cargoPath)) {
  console.error(`ERROR: Could not find ${cargoPath}`);
  process.exit(1);
}

const original = fs.readFileSync(cargoPath, 'utf8');
const packageSectionMatch = original.match(/(^|\n)\[package\][\s\S]*?(?=\n\[[^\[]|$)/);
if (!packageSectionMatch) {
  console.error('ERROR: Could not locate [package] section in Cargo.toml. No files changed.');
  process.exit(1);
}

const packageSection = packageSectionMatch[0];
const versionMatch = packageSection.match(/(^|\n)version\s*=\s*"([^"]+)"/);
if (!versionMatch) {
  console.error('ERROR: Could not locate package version in [package] section. No files changed.');
  process.exit(1);
}

const currentVersion = versionMatch[2];
if (currentVersion === '1.8.0') {
  console.log('Cargo.toml package version is already 1.8.0.');
  console.log('No changes required.');
  process.exit(0);
}

fs.copyFileSync(cargoPath, backupPath);
const updatedPackageSection = packageSection.replace(
  /(^|\n)version\s*=\s*"[^"]+"/,
  `$1version = "1.8.0"`
);
const updated = original.replace(packageSection, updatedPackageSection);
fs.writeFileSync(cargoPath, updated, 'utf8');

console.log('==================================================');
console.log('LIBA BILANCIA V1.8.0 CARGO VERSION REPAIR');
console.log('==================================================');
console.log(`Backup: ${backupPath}`);
console.log(`Changed src-tauri/Cargo.toml: version ${currentVersion} -> 1.8.0`);
console.log('Next: commit/push the release changes, then push tag v1.8.0.');
