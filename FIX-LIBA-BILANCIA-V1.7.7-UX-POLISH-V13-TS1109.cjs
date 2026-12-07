const fs = require('fs');
const path = require('path');

const root = process.cwd();
const appPath = path.join(root, 'src', 'App.tsx');

if (!fs.existsSync(appPath)) {
  throw new Error(`Could not find ${appPath}`);
}

let app = fs.readFileSync(appPath, 'utf8');
const original = app;

const bad = '{Number(profile.row.total_points??0)>=1000&&}';

const count = app.split(bad).length - 1;
if (count !== 1) {
  throw new Error(`Expected exactly 1 malformed milestone expression, found ${count}. No files were changed.`);
}

app = app.replace(bad, '');

if (app.includes(bad)) {
  throw new Error('Validation failed: malformed milestone expression still exists. No files were changed.');
}

if (app === original) {
  throw new Error('Validation failed: App.tsx was not changed.');
}

const backup = `${appPath}.bak-v1.7.7-v13-ts1109`;
if (!fs.existsSync(backup)) {
  fs.copyFileSync(appPath, backup);
}

fs.writeFileSync(appPath, app, 'utf8');

console.log('==============================================');
console.log('LIBA BILANCIA V1.7.7 V13 TS1109 REPAIR');
console.log('==============================================');
console.log('Removed malformed milestone JSX expression from public profile card');
console.log(`Backup: ${backup}`);
console.log('');
console.log('==============================================');
console.log('V13 TS1109 REPAIR APPLIED');
console.log('==============================================');
console.log('Next: npm.cmd run build');
