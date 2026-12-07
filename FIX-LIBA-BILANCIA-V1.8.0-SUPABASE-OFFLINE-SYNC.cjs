const fs = require('fs');
const path = require('path');

const root = process.cwd();
const file = path.join(root, 'src', 'lib', 'supabase.ts');
if (!fs.existsSync(file)) {
  throw new Error(`Could not find ${file}`);
}

const utf8 = 'utf8';
let src = fs.readFileSync(file, utf8);
const original = src;

const exportPattern = /export\s+async\s+function\s+syncOfflineFocusPoints\s*\(/;
const plainPattern = /async\s+function\s+syncOfflineFocusPoints\s*\(/;

if (exportPattern.test(src)) {
  console.log('syncOfflineFocusPoints export already exists. No changes needed.');
  process.exit(0);
}

if (plainPattern.test(src)) {
  src = src.replace(plainPattern, 'export async function syncOfflineFocusPoints(');
  console.log('Changed supabase.ts: made existing syncOfflineFocusPoints helper an exported function.');
} else {
  const feedbackAnchor = 'export type FeedbackCategory =';
  const anchor = src.indexOf(feedbackAnchor);
  if (anchor < 0) {
    throw new Error('Could not find a safe insertion point before export type FeedbackCategory. No files were changed.');
  }

  const helper = `export async function syncOfflineFocusPoints(eventId: string, minutes: number, createdAt: string) {\n  if (!supabase) throw new Error('Supabase is not configured yet.');\n  if (!eventId || eventId.length > 100 || !Number.isFinite(minutes) || minutes < 5 || !Number.isFinite(Date.parse(createdAt))) {\n    throw new Error('Could not verify this offline Focus session.');\n  }\n  const { data, error } = await supabase.rpc('sync_offline_focus_points', {\n    p_event_id: eventId,\n    p_minutes: Math.max(5, Math.min(180, Math.round(minutes))),\n    p_created_at: createdAt,\n  });\n  if (error) throw error;\n  return { points: Number(data ?? 0) };\n}\n\n`;

  src = src.slice(0, anchor) + helper + src.slice(anchor);
  console.log('Changed supabase.ts: added the missing syncOfflineFocusPoints export.');
}

if (src === original) {
  console.log('No changes were made.');
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
const backup = `${file}.bak-v1.8.0-offline-sync-${stamp}`;
fs.copyFileSync(file, backup);
fs.writeFileSync(file, src, utf8);

// Lightweight structural validation.
const count = (src.match(/export\s+async\s+function\s+syncOfflineFocusPoints\s*\(/g) || []).length;
if (count !== 1) {
  fs.copyFileSync(backup, file);
  throw new Error(`Validation failed: expected exactly 1 exported syncOfflineFocusPoints function, found ${count}. Original restored.`);
}

console.log('==================================================');
console.log('LIBA BILANCIA V1.8.0 SUPABASE OFFLINE SYNC REPAIR');
console.log('==================================================');
console.log(`Backup: ${backup}`);
console.log('Fixed the CI TS2305 by exporting syncOfflineFocusPoints from src/lib/supabase.ts.');
console.log('Kept the real sync_offline_focus_points RPC path; no fallback to awardFocusPoints was added.');
console.log('Next: npm.cmd run build');
