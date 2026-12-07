const fs = require('fs');
const path = require('path');

const root = process.cwd();
const cssPath = path.join(root, 'src', 'app.css');

if (!fs.existsSync(cssPath)) {
  throw new Error(`Could not find ${cssPath}`);
}

let css = fs.readFileSync(cssPath, 'utf8');
const original = css;

const literalNewline = '\\n';
const trailingCount = css.endsWith(literalNewline) ? 1 : 0;

if (trailingCount !== 1) {
  throw new Error(`Expected exactly one literal \\\\n sequence at the end of app.css, found ${trailingCount}. No files were changed.`);
}

css = css.slice(0, -literalNewline.length);

if (css.endsWith(literalNewline)) {
  throw new Error('Validation failed: a literal \\\\n sequence still remains at the end. No files were changed.');
}

// Lightweight CSS brace-balance validation. The V13 warning points to the EOF,
// so an unbalanced block would be a separate and actionable failure.
let depth = 0;
let inString = null;
let escaped = false;
for (const ch of css) {
  if (inString) {
    if (escaped) escaped = false;
    else if (ch === '\\') escaped = true;
    else if (ch === inString) inString = null;
    continue;
  }
  if (ch === '"' || ch === "'") {
    inString = ch;
  } else if (ch === '{') {
    depth++;
  } else if (ch === '}') {
    depth--;
    if (depth < 0) throw new Error('Validation failed: CSS contains an unmatched closing brace. No files were changed.');
  }
}
if (depth !== 0) {
  throw new Error(`Validation failed: CSS brace balance is ${depth}. No files were changed.`);
}

const backup = `${cssPath}.bak-v1.7.7-v13-css-warning`;
if (!fs.existsSync(backup)) {
  fs.copyFileSync(cssPath, backup);
}

fs.writeFileSync(cssPath, css, 'utf8');

console.log('==============================================');
console.log('LIBA BILANCIA V1.7.7 V13 CSS WARNING REPAIR');
console.log('==============================================');
console.log('Removed the trailing literal \\\\n sequence from src/app.css');
console.log(`Backup: ${backup}`);
console.log('CSS brace balance: valid');
console.log('');
console.log('==============================================');
console.log('V13 CSS WARNING REPAIR APPLIED');
console.log('==============================================');
console.log('Next: npm.cmd run build');
