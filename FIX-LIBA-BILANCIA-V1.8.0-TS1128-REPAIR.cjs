const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const root = process.cwd();
const appPath = path.join(root, 'src', 'App.tsx');

function fail(message) {
  console.error(`\nERROR: ${message}\n`);
  process.exit(1);
}

if (!fs.existsSync(appPath)) {
  fail(`Could not find ${appPath}. Run this from the Liba Bilancia project root.`);
}

const original = fs.readFileSync(appPath, 'utf8');
const newline = original.includes('\r\n') ? '\r\n' : '\n';
let source = original.replace(/\r\n/g, '\n');

function syntaxDiagnostics(text) {
  const file = ts.createSourceFile(
    appPath,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );

  return ts.getPreEmitDiagnostics(
    { getSourceFile: () => file }
  );
}

/*
 * TypeScript's normal program API is unnecessary here. createSourceFile
 * exposes parse diagnostics through parseDiagnostics directly.
 */
function parseDiagnostics(text) {
  const file = ts.createSourceFile(
    appPath,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  return file.parseDiagnostics || [];
}

const diagnostics = parseDiagnostics(source);
const first = diagnostics.find(d => d.code === 1128);

if (!first) {
  console.log('No TS1128 syntax error was found in App.tsx.');
  console.log('No files were changed.');
  process.exit(0);
}

const start = first.start ?? 0;
const tokenText = source.slice(start, start + Math.max(1, first.length ?? 1));

if (!tokenText.startsWith('}')) {
  const line = source.slice(0, start).split('\n').length;
  fail(`TS1128 was found on line ${line}, but the reported token was not a closing brace. No files were changed.`);
}

const lineStart = source.lastIndexOf('\n', start - 1) + 1;
const lineEnd = source.indexOf('\n', start);
const actualLineEnd = lineEnd < 0 ? source.length : lineEnd;
const lineText = source.slice(lineStart, actualLineEnd);
const lineNumber = source.slice(0, start).split('\n').length;

console.log(`Found TS1128 at App.tsx:${lineNumber}.`);
console.log(`Reported line: ${lineText.trim()}`);

const before = source.slice(Math.max(0, lineStart - 120), Math.min(source.length, actualLineEnd + 120));
console.log(`Context:\n${before}`);

const candidate = source.slice(0, start) + source.slice(start + 1);
const afterDiagnostics = parseDiagnostics(candidate);
const remaining1128 = afterDiagnostics.find(d => d.code === 1128);

if (remaining1128) {
  fail('Removing the reported brace did not clear TS1128. No files were changed.');
}

/*
 * Only write when the exact parser-reported unexpected brace disappears.
 * Preserve CRLF if the original file used CRLF.
 */
const output = candidate.replace(/\n/g, newline);

const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
const backup = `${appPath}.bak-v1.8.0-ts1128-${stamp}`;
fs.copyFileSync(appPath, backup);
console.log(`Backup: ${backup}`);

fs.writeFileSync(appPath, output, 'utf8');

console.log('');
console.log('==============================================');
console.log('LIBA BILANCIA V1.8.0 TS1128 REPAIR');
console.log('==============================================');
console.log(`Removed exactly one parser-reported unexpected "}" at line ${lineNumber}.`);
console.log('The file was re-parsed successfully with no remaining TS1128.');
console.log('');
console.log('Next: npm.cmd run build');
