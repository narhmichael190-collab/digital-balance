const fs = require('fs');
const path = require('path');

const root = process.cwd();
const appPath = path.join(root, 'src', 'App.tsx');
const cssPath = path.join(root, 'src', 'app.css');

for (const p of [appPath, cssPath]) {
  if (!fs.existsSync(p)) throw new Error(`Could not find ${p}. Run this from the Liba Bilancia project root.`);
}

let app = fs.readFileSync(appPath, 'utf8');
let css = fs.readFileSync(cssPath, 'utf8');
const original = { app, css };

function count(text, needle) { return text.split(needle).length - 1; }

function findJsxElementContaining(source, marker, preferredClassPattern, markerPosOverride = null) {
  const markerPos = markerPosOverride == null ? source.indexOf(marker) : markerPosOverride;
  if (markerPos < 0) return null;
  const tokenRe = /<\/?(div|section|article|aside|form|label|main|header|footer|button|span)\b[^>]*>/g;
  const stack = [];
  const elements = [];
  let m;
  while ((m = tokenRe.exec(source))) {
    const token = m[0];
    const name = m[1];
    const isClose = /^<\//.test(token);
    const isSelf = /\/\s*>$/.test(token);
    if (!isClose && !isSelf) {
      stack.push({ name, start: m.index, open: token, depth: stack.length });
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
  const blockContaining = containing.filter(e => e.name !== 'span');
  const pool = preferred.length ? preferred : (blockContaining.length ? blockContaining : containing);
  pool.sort((a, b) => b.start - a.start);
  return pool[0];
}

const exchangeMarker = 'LEADERBOARD EXCHANGE';
const exchangeSection = String.raw`<section className="coin-exchange-panel-v3 panel">
  <div className="coin-exchange-v3-head">
    <div>
      <span className="section-label">LEADERBOARD EXCHANGE</span>
      <h3>Choose your leaderboard points</h3>
      <p>Enter the number of leaderboard points you want. Every 1 point costs 10 Balance Coins.</p>
    </div>
    <div className="coin-exchange-v3-rate"><span>RATE</span><strong>10</strong><small>coins / point</small></div>
  </div>
  <div className="coin-exchange-v3-grid">
    <div className="coin-exchange-v3-input-card">
      <div className="coin-exchange-v3-label">LEADERBOARD POINTS</div>
      <div className="coin-exchange-v3-input-wrap">
        <span className="coin-exchange-v3-mark">✦</span>
        <input type="number" min="1" max="1000" step="1" value={exchangePoints} onChange={e=>setExchangePoints(Math.max(0,Math.min(1000,Math.floor(Number(e.target.value)||0))))} aria-label="Leaderboard points to exchange" />
        <span className="coin-exchange-v3-unit">PTS</span>
      </div>
      <div className="coin-exchange-v3-presets">
        {[10,25,50,100].map(value=><button type="button" key={value} className={exchangePoints===value?'selected':''} onClick={()=>setExchangePoints(value)}>{value}</button>)}
      </div>
      <small className="coin-exchange-v3-hint">Choose the exact amount of leaderboard points you want to receive.</small>
    </div>
    <div className="coin-exchange-v3-summary">
      <div className="coin-exchange-v3-summary-row"><span>YOU RECEIVE</span><strong>+{formatPoints(exchangePoints)}<small> leaderboard pts</small></strong></div>
      <div className="coin-exchange-v3-divider"/>
      <div className="coin-exchange-v3-summary-row"><span>YOU SPEND</span><strong>{formatPoints(exchangeCoinsNeeded)}<small> Balance Coins</small></strong></div>
      <div className="coin-exchange-v3-balance">Your balance: {formatPoints(data.settings.coins)} coins</div>
      {exchangeValidation&&<div className="coin-exchange-v3-error">{exchangeValidation}</div>}
      <button type="button" className="primary-btn coin-exchange-v3-submit" disabled={!exchangeCanSubmit} onClick={()=>void onExchange(exchangeCoinsNeeded)}><span>Exchange</span><b>→</b></button>
    </div>
  </div>
</section>`;

function normalizeExchangePanels(source) {
  const markerPositions = [];
  let pos = 0;
  while ((pos = source.indexOf(exchangeMarker, pos)) >= 0) {
    markerPositions.push(pos);
    pos += exchangeMarker.length;
  }

  const panelCount = count(source, 'coin-exchange-panel-v3');

  if (markerPositions.length === 0) {
    const toolbar = source.match(/<div\s+className=["']reward-toolbar["'][^>]*>/);
    const rewardsRoot = source.match(/return\s+<div\s+className=["']rewards-page[^>]*>/);
    const anchor = toolbar ? toolbar.index : (rewardsRoot ? rewardsRoot.index + rewardsRoot[0].length : -1);
    if (anchor < 0) throw new Error('Could not find a safe Rewards-page insertion point for the exchange panel. No files were changed.');
    return source.slice(0, anchor) + exchangeSection + '\n' + source.slice(anchor);
  }

  // V13 already has the correct V3 panel and only one exchange marker: keep it untouched.
  if (markerPositions.length === 1 && panelCount === 1) return source;

  const candidates = markerPositions
    .map(marker => findJsxElementContaining(source, exchangeMarker, /className=["'][^"']*exchange[^"']*["']/i, marker))
    .filter(Boolean);

  if (!candidates.length) throw new Error('Could not safely identify the leaderboard exchange wrapper. No files were changed.');

  // Prefer the V3 panel as the keeper. Otherwise keep the first exchange wrapper and replace it.
  let keeper = candidates.find(el => /coin-exchange-panel-v3/.test(el.open)) || candidates[0];
  const unique = [];
  for (const el of candidates) {
    if (!unique.some(x => x.start === el.start && x.end === el.end)) unique.push(el);
  }

  let out = source;
  const removals = unique.filter(el => el.start !== keeper.start || el.end !== keeper.end).sort((a, b) => b.start - a.start);
  for (const el of removals) out = out.slice(0, el.start) + out.slice(el.end);

  if (count(out, 'coin-exchange-panel-v3') === 1 && count(out, exchangeMarker) === 1) return out;

  // Re-find the remaining exchange wrapper after earlier removals.
  const remaining = findJsxElementContaining(out, exchangeMarker, /className=["'][^"']*exchange[^"']*["']/i);
  if (!remaining) throw new Error('Could not re-identify the exchange wrapper after duplicate cleanup. No files were changed.');
  return out.slice(0, remaining.start) + exchangeSection + out.slice(remaining.end);
}

// 1. Exactly one exchange panel, with the V3 points-first design.
app = normalizeExchangePanels(app);

// 2. Make leaderboard points hydrate on app start / login / reconnect, not only when opening Leaderboard.
const oldViewRefresh = /useEffect\(\(\)\s*=>\s*\{\s*if\s*\(view\s*===\s*['"]Leaderboard['"]\s*&&\s*user\)\s*void\s+refreshLeaderboard\(\);\s*\}\s*,\s*\[view,\s*user\]\s*\);/;
if (oldViewRefresh.test(app)) {
  app = app.replace(oldViewRefresh, "useEffect(() => { if (!user || !isOnline) return; void refreshLeaderboard(); }, [user?.id, isOnline]);");
} else if (!/useEffect\(\(\)\s*=>\s*\{\s*if\s*\(!user\s*\|\|\s*!isOnline\)\s*return;\s*void\s+refreshLeaderboard\(\);\s*\},\s*\[user\?\.id,\s*isOnline\]\s*\);/.test(app)) {
  const refreshFn = /async function refreshLeaderboard\(\)\s*\{[\s\S]*?\n\s*\}/;
  const match = app.match(refreshFn);
  if (!match) throw new Error('Could not find refreshLeaderboard() to attach the startup refresh effect. No files were changed.');
  const effect = "\n  useEffect(() => { if (!user || !isOnline) return; void refreshLeaderboard(); }, [user?.id, isOnline]);";
  app = app.slice(0, match.index + match[0].length) + effect + app.slice(match.index + match[0].length);
}

// 3. Clean public leaderboard identity: no literal FOCUSED/VERIFIED labels in rows/podium.
const leaderStart = app.indexOf('function Leaderboard(');
const leaderEnd = app.indexOf('function AvatarPicker(', leaderStart);
if (leaderStart < 0 || leaderEnd < 0) throw new Error('Could not isolate the Leaderboard component. No files were changed.');
let leader = app.slice(leaderStart, leaderEnd);

leader = leader.replace(/<(span|small|strong|b)\b([^>]*)>\s*(FOCUSED|VERIFIED)\s*<\/\1>/gi, '');
leader = leader.replace(/\bFOCUSED\b/g, '');
leader = leader.replace(/\bVERIFIED\b/g, '');
leader = leader.replace(/<(span|small|strong|b)\b([^>]*)>\s*<\/\1>/gi, '');

// Profile-card badge: black/gold tick, not text.
leader = leader.replace(/<span className="leader-profile-verified"[^>]*>.*?<\/span>/gs,
  '<span className="leader-verified-badge profile" title="Milestone badge" aria-label="Milestone badge">✓</span>');
if (!leader.includes('leader-verified-badge profile')) {
  const nameRowPattern = /(<div className="leader-profile-name-row"><h3 id="leader-profile-title">\{profile\.row\.display_name\}<\/h3>)/;
  if (nameRowPattern.test(leader)) {
    leader = leader.replace(nameRowPattern, '$1{Number(profile.row.total_points??0)>=1000&&<span className="leader-verified-badge profile" title="Milestone badge" aria-label="Milestone badge">✓</span>}');
  } else {
    throw new Error('Could not find the public profile name row for the milestone badge. No files were changed.');
  }
}

// Global leaderboard row: insert the badge directly after the actual username node.
// Do not depend on a particular wrapper because earlier leaderboard repairs may
// have changed the surrounding JSX while preserving the row display name.
if (!leader.includes('leader-verified-badge row')) {
  const rowNameNeedle = '<strong>{row.display_name}</strong>';
  if (leader.includes(rowNameNeedle)) {
    leader = leader.replace(rowNameNeedle, rowNameNeedle + '{Number(row.total_points??0)>=1000&&<span className="leader-verified-badge row" title="Milestone badge" aria-label="Milestone badge">✓</span>}');
  }
}

app = app.slice(0, leaderStart) + leader + app.slice(leaderEnd);

// 4. CSS: black/gold recognizable tick badge; keep blue LOCKED IN signal profile-only.
const cssMarker = '/* Liba Bilancia v1.7.7 UX polish v15 */';
if (!css.includes(cssMarker)) {
  css += `\n\n${cssMarker}\n` + String.raw`.leader-name-line{display:inline-flex!important;align-items:center!important;gap:5px!important;min-width:0!important}.leader-name-line strong{min-width:0!important;overflow:hidden!important;text-overflow:ellipsis!important;white-space:nowrap!important}.leader-verified-badge{position:relative!important;display:inline-grid!important;place-items:center!important;flex:0 0 auto!important;background:linear-gradient(145deg,#080808,#1b170b)!important;border:1px solid #d4af37!important;color:#f3d36b!important;box-shadow:0 0 0 2px var(--panel),0 0 12px rgba(212,175,55,.22),inset 0 1px 0 rgba(255,255,255,.13)!important;clip-path:polygon(50% 0,86% 13%,100% 50%,82% 84%,50% 100%,18% 84%,0 50%,14% 13%)!important;font-weight:950!important;line-height:1!important}.leader-verified-badge.row{width:17px!important;height:17px!important;font-size:9px!important;margin-left:1px!important}.leader-verified-badge.profile{width:20px!important;height:20px!important;font-size:11px!important;margin-left:1px!important}.leader-profile-name-row{display:flex!important;align-items:center!important;gap:6px!important}.leader-profile-name-row h3{margin:0!important}.leader-profile-signal{display:inline-flex!important}.leader-profile-signal strong{letter-spacing:.1em!important}.leader-profile-signal small{color:var(--muted)!important}.leader-profile-card .leader-verified-badge{transform:translateY(1px)!important}.leader-row-v2 .leader-copy{min-width:0!important}.leader-row-v2 .leader-copy>.leader-name-line{max-width:100%!important}`;
}

// Write the redesigned Leaderboard component back after the row/profile edits.
if (!/leader-verified-badge row/.test(leader)) throw new Error('Final validation failed: global leaderboard milestone badge missing. No files were changed.');
app = app.slice(0, leaderStart) + leader + app.slice(leaderEnd);

// 5. Validation. No writes until every condition passes.
if (count(app, 'LEADERBOARD EXCHANGE') !== 1) throw new Error(`Final validation failed: expected exactly 1 leaderboard exchange marker, found ${count(app, 'LEADERBOARD EXCHANGE')}. No files were changed.`);
if (count(app, 'coin-exchange-panel-v3') !== 1) throw new Error('Final validation failed: exchange panel is not unique. No files were changed.');
if (!/useEffect\(\(\)\s*=>\s*\{\s*if\s*\(!user\s*\|\|\s*!isOnline\)\s*return;\s*void\s+refreshLeaderboard\(\);\s*\},\s*\[user\?\.id,\s*isOnline\]\s*\);/.test(app)) throw new Error('Final validation failed: startup leaderboard refresh missing. No files were changed.');
if (leader.includes('FOCUSED') || leader.includes('VERIFIED')) throw new Error('Final validation failed: FOCUSED/VERIFIED text still exists in Leaderboard. No files were changed.');
if (!leader.includes('leader-verified-badge profile')) throw new Error('Final validation failed: profile milestone badge missing. No files were changed.');
if (!leader.includes('leader-verified-badge row')) throw new Error('Final validation failed: row milestone badge missing. No files were changed.');
if (!css.includes(cssMarker)) throw new Error('Final validation failed: V14 CSS missing. No files were changed.');

function backupOnce(p) { const b = `${p}.bak-v1.7.7-ux-polish-v15`; if (!fs.existsSync(b)) fs.copyFileSync(p, b); }
backupOnce(appPath); backupOnce(cssPath);
fs.writeFileSync(appPath, app, 'utf8');
fs.writeFileSync(cssPath, css, 'utf8');

console.log('==============================================');
console.log('V1.7.7 UX POLISH V15 APPLIED');
console.log('==============================================');
console.log('Exchange panel: exactly one V3 point-first panel');
console.log('Startup leaderboard refresh: enabled');
console.log('Leaderboard row/podium status text: removed');
console.log('Milestone badge: black + gold tick');
console.log('Milestone badge: profile card + global row');
console.log('LOCKED IN focus signal: profile card only');
console.log('Member-since metadata: preserved');
console.log('Next: npm.cmd run build');
