const fs = require('fs');
const path = require('path');

const root = process.cwd();
const appPath = path.join(root, 'src', 'App.tsx');

function fail(message) {
  console.error(`\nERROR: ${message}\n`);
  process.exit(1);
}

if (!fs.existsSync(appPath)) {
  fail(`Could not find ${appPath}. Run this from the Liba Bilancia project root.`);
}

const candidates = fs.readdirSync(path.dirname(appPath))
  .filter(name =>
    /^App\.tsx\.bak-v1\.8\.0-alarm-repair-v[234]-App-\d+$/.test(name)
  )
  .map(name => ({
    name,
    path: path.join(path.dirname(appPath), name),
    mtime: fs.statSync(path.join(path.dirname(appPath), name)).mtimeMs,
  }))
  .sort((a, b) => b.mtime - a.mtime);

if (!candidates.length) {
  fail(
    'No clean v1.8.0 alarm-repair backup was found. ' +
    'I will not overwrite App.tsx without a verified backup.'
  );
}

const selected = candidates[0];
const current = fs.readFileSync(appPath, 'utf8');

/*
 * Keep the currently broken file too, so recovery is fully reversible.
 */
const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
const brokenBackup = `${appPath}.bak-before-v1.8.0-app-recovery-${stamp}`;
fs.copyFileSync(appPath, brokenBackup);

const restored = fs.readFileSync(selected.path, 'utf8');

if (!restored.includes("type FocusAlarmDefinition") ||
    !restored.includes("FOCUS_ALARM_STORAGE_KEY") ||
    !restored.includes("notifyFocusCompletion")) {
  fail(
    `The selected backup does not contain the expected Focus-alarm code: ${selected.name}. ` +
    'No files were changed.'
  );
}

if (restored === current) {
  console.log('App.tsx already matches the selected clean backup.');
  process.exit(0);
}

fs.writeFileSync(appPath, restored, 'utf8');

console.log('');
console.log('==============================================');
console.log('LIBA BILANCIA V1.8.0 APP RECOVERY');
console.log('==============================================');
console.log(`Restored: ${selected.name}`);
console.log(`Broken-file backup: ${brokenBackup}`);
console.log('');
console.log('Only src/App.tsx was changed.');
console.log('The selected backup predates the V4 rewrite.');
console.log('');
console.log('Next:');
console.log('  npm.cmd run build');
console.log('');
console.log('Do NOT run V2, V3, V4, or the TS1128 repair again.');
