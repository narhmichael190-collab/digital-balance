const fs = require('fs');
const path = require('path');

const root = process.cwd();
const appPath = path.join(root, 'src', 'App.tsx');
const cssPath = path.join(root, 'src', 'app.css');
const supabasePath = path.join(root, 'src', 'lib', 'supabase.ts');
for (const p of [appPath, cssPath, supabasePath]) {
  if (!fs.existsSync(p)) throw new Error(`Could not find ${p}`);
}
let app = fs.readFileSync(appPath, 'utf8');
let css = fs.readFileSync(cssPath, 'utf8');
let supabase = fs.readFileSync(supabasePath, 'utf8');

function count(text, needle) { return text.split(needle).length - 1; }

function findJsxElementContaining(source, markerPos, preferredClassPattern) {
  const tokenRe = /<\/?(div|section|article|aside|form|label|main|header|footer|button)\b[^>]*>/g;
  const stack = [];
  const elements = [];
  let m;
  while ((m = tokenRe.exec(source))) {
    const token = m[0];
    const name = m[1];
    const isClose = /^<\//.test(token);
    const isSelf = /\/\s*>$/.test(token);
    if (!isClose && !isSelf) {
      stack.push({ name, start: m.index, open: token });
    } else if (isClose) {
      let idx = stack.length - 1;
      while (idx >= 0 && stack[idx].name !== name) idx--;
      if (idx >= 0) {
        const el = stack[idx];
        stack.length = idx;
        elements.push({ ...el, end: tokenRe.lastIndex });
      }
    }
  }
  const containing = elements.filter(e => e.start < markerPos && e.end > markerPos);
  if (!containing.length) return null;
  const preferred = containing.filter(e => preferredClassPattern && preferredClassPattern.test(e.open));
  const pool = preferred.length ? preferred : containing.filter(e => e.name !== 'span');
  pool.sort((a,b) => b.start - a.start);
  return pool[0] || containing[containing.length - 1];
}

// 1. Normalize exchange panels: keep exactly one V3 panel and remove duplicate exchange wrappers.
const exchangeMarker = 'LEADERBOARD EXCHANGE';
let positions = [];
for (let pos = 0; (pos = app.indexOf(exchangeMarker, pos)) >= 0; pos += exchangeMarker.length) positions.push(pos);
if (!positions.length) throw new Error('Exchange marker missing');

let candidates = [];
for (const pos of positions) {
  const el = findJsxElementContaining(app, pos, /className=["'][^"']*(exchange-panel|coin-exchange|exchange)[^"']*["']/i);
  if (el && !candidates.some(x => x.start === el.start && x.end === el.end)) candidates.push(el);
}
// Directly dedupe V3 blocks first. The V3 block has no nested <section>, so this is safe.
let v3Blocks = [...app.matchAll(/<section\s+className="coin-exchange-panel-v3 panel">[\s\S]*?<\/section>/g)];
if (v3Blocks.length > 1) {
  for (let i = v3Blocks.length - 1; i >= 1; i--) {
    const m = v3Blocks[i];
    app = app.slice(0, m.index) + app.slice(m.index + m[0].length);
  }
}

// If an older exchange wrapper still exists alongside V3, remove the older wrapper.
positions = [];
for (let pos = 0; (pos = app.indexOf(exchangeMarker, pos)) >= 0; pos += exchangeMarker.length) positions.push(pos);
if (positions.length > 1) {
  const v3Pos = app.indexOf(exchangeMarker);
  const oldPositions = positions.filter(pos => pos !== v3Pos).sort((a,b)=>b-a);
  for (const pos of oldPositions) {
    const el = findJsxElementContaining(app, pos, /className=["'][^"']*(exchange-panel|coin-exchange|exchange)[^"']*["']/i);
    if (el && !/coin-exchange-panel-v3/.test(el.open)) app = app.slice(0, el.start) + app.slice(el.end);
  }
}

if (count(app, exchangeMarker) !== 1 || count(app, 'coin-exchange-panel-v3') !== 1) throw new Error('Exchange normalization failed');

// 2. Startup leaderboard refresh.
const oldViewRefresh = /useEffect\(\(\)\s*=>\s*\{\s*if\s*\(view\s*===\s*['"]Leaderboard['"]\s*&&\s*user\)\s*void\s+refreshLeaderboard\(\);\s*\}\s*,\s*\[view,\s*user\]\s*\);/;
const startupEffect = `useEffect(() => { if (!user || !isOnline) return; void refreshLeaderboard(); }, [user?.id, isOnline]);`;
if (oldViewRefresh.test(app)) app = app.replace(oldViewRefresh, startupEffect);
else if (!app.includes(startupEffect)) {
  const fn = app.match(/async function refreshLeaderboard\(\)\s*\{[\s\S]*?\n\s*\}/);
  if (!fn) throw new Error('refreshLeaderboard not found');
  app = app.slice(0, fn.index + fn[0].length) + '\n  ' + startupEffect + app.slice(fn.index + fn[0].length);
}

// 3. Leaderboard-only identity cleanup.
const leaderStart = app.indexOf('function Leaderboard(');
const leaderEnd = app.indexOf('function AvatarPicker(', leaderStart);
if (leaderStart < 0 || leaderEnd < 0) throw new Error('Leaderboard component not isolated');
let leader = app.slice(leaderStart, leaderEnd);
leader = leader.replace(/<(span|small|strong|b)\b([^>]*)>\s*(FOCUSED|VERIFIED)\s*<\/\1>/gi, '');
leader = leader.replace(/\bFOCUSED\b/g, '');
leader = leader.replace(/\bVERIFIED\b/g, '');
leader = leader.replace(/<(span|small|strong|b)\b([^>]*)>\s*<\/\1>/gi, '');

// Profile badge: replace old profile badge markup or insert beside name.
leader = leader.replace(/<span className="leader-profile-verified"[^>]*>.*?<\/span>/gs, '<span className="leader-verified-badge profile" title="Milestone badge" aria-label="Milestone badge">✓</span>');
if (!leader.includes('leader-verified-badge profile')) {
  const profileName = '<h3 id="leader-profile-title">{profile.row.display_name}</h3>';
  if (leader.includes(profileName)) leader = leader.replace(profileName, profileName + '{Number(profile.row.total_points??0)>=1000&&<span className="leader-verified-badge profile" title="Milestone badge" aria-label="Milestone badge">✓</span>}');
  else throw new Error('Profile name node not found');
}

// Global row badge: use the stable actual row fragment when present; otherwise a generic tag match.
if (!leader.includes('leader-verified-badge row')) {
  const stable = '<div className="leader-copy"><strong>{row.display_name}</strong>';
  if (leader.includes(stable)) {
    leader = leader.replace(stable, stable + '{Number(row.total_points??0)>=1000&&<span className="leader-verified-badge row" title="Milestone badge" aria-label="Milestone badge">✓</span>}');
  } else {
    const generic = /(<[^>]+>\s*\{row\.display_name\}\s*<\/[^>]+>)/;
    if (!generic.test(leader)) throw new Error('Could not find row display-name node');
    leader = leader.replace(generic, '$1{Number(row.total_points??0)>=1000&&<span className="leader-verified-badge row" title="Milestone badge" aria-label="Milestone badge">✓</span>}');
  }
}
app = app.slice(0, leaderStart) + leader + app.slice(leaderEnd);

// 4. CSS design.
const marker = '/* Liba Bilancia v1.7.7 UX polish v16 */';
if (!css.includes(marker)) {
  css += `\n\n${marker}\n` + `.leader-name-line{display:inline-flex!important;align-items:center!important;gap:5px!important;min-width:0!important}.leader-verified-badge{display:inline-grid!important;place-items:center!important;flex:0 0 auto!important;background:linear-gradient(145deg,#050505,#201a08)!important;border:1px solid #d4af37!important;color:#f6d76f!important;clip-path:polygon(50% 0,86% 13%,100% 50%,82% 84%,50% 100%,18% 84%,0 50%,14% 13%)!important;box-shadow:0 0 0 2px var(--panel),0 0 12px rgba(212,175,55,.22),inset 0 1px 0 rgba(255,255,255,.12)!important;font-weight:950!important;line-height:1!important}.leader-verified-badge.row{width:17px!important;height:17px!important;font-size:9px!important;margin-left:1px!important}.leader-verified-badge.profile{width:21px!important;height:21px!important;font-size:11px!important;margin-left:2px!important}.leader-profile-name-row{display:flex!important;align-items:center!important;gap:6px!important}.leader-profile-name-row h3{margin:0!important}.leader-profile-meta{display:block!important;margin-top:7px!important;font-size:9px!important;color:var(--muted)!important;line-height:1.4!important}.leader-profile-signal{display:inline-flex!important;align-items:center!important;gap:8px!important;width:max-content!important;margin:12px 0 14px!important;padding:7px 10px!important;border:1px solid color-mix(in srgb,#22d3ee 38%,var(--line))!important;border-radius:12px!important;background:linear-gradient(90deg,color-mix(in srgb,#22d3ee 9%,var(--panel2)),color-mix(in srgb,#2563eb 7%,var(--panel2)))!important;box-shadow:0 0 0 1px color-mix(in srgb,#22d3ee 6%,transparent),0 0 22px rgba(34,211,238,.10)!important}.leader-profile-signal-dot{width:7px!important;height:7px!important;border-radius:50%!important;background:#22d3ee!important;box-shadow:0 0 0 3px rgba(34,211,238,.10),0 0 12px rgba(34,211,238,.55)!important}.leader-profile-signal strong{font-size:8px!important;letter-spacing:.12em!important;color:#a5f3fc!important}.leader-profile-signal small{display:block!important;margin-top:1px!important;color:var(--muted)!important;font-size:7px!important}.leader-row-v2 .leader-copy{min-width:0!important}.leader-row-v2 .leader-copy{display:grid!important;gap:2px!important}.leader-row-v2 .leader-copy>strong{display:inline-flex!important;align-items:center!important;gap:4px!important;min-width:0!important}.leader-points-chip-refresh{animation:none!important}@media(max-width:820px){.leader-verified-badge.profile{width:19px!important;height:19px!important;font-size:10px!important}}\n`;
}

// 5. Final validations, deliberately checking concrete output rather than brittle wrappers.
if (count(app, exchangeMarker) !== 1 || count(app, 'coin-exchange-panel-v3') !== 1) throw new Error('Exchange panel normalization failed');
if (!app.includes(startupEffect)) throw new Error('Startup leaderboard refresh missing');
if (leader.includes('FOCUSED') || leader.includes('VERIFIED')) throw new Error('Status text remains in Leaderboard');
if (!leader.includes('leader-verified-badge profile')) throw new Error('Profile badge missing');
if (!leader.includes('leader-verified-badge row')) throw new Error('Row badge missing');
if (!css.includes(marker)) throw new Error('V16 CSS missing');

// Make a final syntax sanity check on the changed Leaderboard JSX structure using cheap balance checks.
const jsxOpen = (leader.match(/<(?:div|section|article|aside|form|label|main|header|footer|button)\b[^>]*>/g)||[]).length;
const jsxClose = (leader.match(/<\/(?:div|section|article|aside|form|label|main|header|footer|button)>/g)||[]).length;
if (jsxOpen < jsxClose) throw new Error('Leaderboard JSX tag balance looks invalid');

function backupOnce(p){ const b=`${p}.bak-v1.7.7-ux-polish-v16`; if(!fs.existsSync(b)) fs.copyFileSync(p,b); }
backupOnce(appPath); backupOnce(cssPath); backupOnce(supabasePath);
fs.writeFileSync(appPath, app, 'utf8');
fs.writeFileSync(cssPath, css, 'utf8');

console.log('==============================================');
console.log('V1.7.7 UX POLISH V16 APPLIED');
console.log('==============================================');
console.log('Exchange: exactly one point-first panel');
console.log('Leaderboard startup refresh: enabled');
console.log('FOCUSED / VERIFIED labels: removed from leaderboard');
console.log('Milestone badge: black + gold tick on profile + row');
console.log('LOCKED IN: profile card only');
console.log('Next: npm.cmd run build');
