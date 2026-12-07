const fs = require('fs');
const path = require('path');

const root = process.cwd();
const appPath = path.join(root, 'src', 'App.tsx');
const cssPath = path.join(root, 'src', 'app.css');
const supabasePath = path.join(root, 'src', 'lib', 'supabase.ts');
for (const p of [appPath, cssPath, supabasePath]) {
  if (!fs.existsSync(p)) throw new Error(`Could not find ${p}. Run this from the Liba Bilancia project root.`);
}

let app = fs.readFileSync(appPath, 'utf8');
let css = fs.readFileSync(cssPath, 'utf8');
let supabase = fs.readFileSync(supabasePath, 'utf8');
const original = { app, css, supabase };

function count(text, needle) { return text.split(needle).length - 1; }
function ensureOnce(text, needle, replacement, label) {
  const n = count(text, needle);
  if (n !== 1) throw new Error(`Expected exactly 1 ${label}, found ${n}. No files were changed.`);
  return text.replace(needle, replacement);
}

// Locate a JSX element containing a marker, without assuming whether the
// wrapper is a div, section, article, etc. This is the key fix over V12.
function findJsxElementContaining(source, marker, preferredClassPattern) {
  const markerPos = source.indexOf(marker);
  if (markerPos < 0) return null;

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
  const pool = preferred.length ? preferred : containing;
  pool.sort((a, b) => b.start - a.start); // nearest containing element first
  return pool[0];
}

function replaceContaining(source, marker, replacement, label, preferredClassPattern) {
  const el = findJsxElementContaining(source, marker, preferredClassPattern);
  if (!el) throw new Error(`Could not locate the ${label} containing marker ${JSON.stringify(marker)}. No files were changed.`);
  return source.slice(0, el.start) + replacement + source.slice(el.end);
}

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

// 1. Top bar label only; don't rely on exact surrounding DOM.
if (app.includes('className="leaderboard-points-pill"')) {
  if (app.includes('<small>Points</small>')) app = app.replace('<small>Points</small>', '<small>Leaderboard pts</small>');
  else if (!app.includes('Leaderboard pts')) throw new Error('Could not normalize the leaderboard points chip label. No files were changed.');
} else {
  const chip = `<div className="leaderboard-points-pill" title="Your leaderboard points" aria-label={\`Leaderboard points: \${formatPoints(Number(leaderboard.find(row=>row.user_id===user?.id)?.total_points??0))\`}><span className="leaderboard-points-icon" aria-hidden="true">✦</span><span className="leaderboard-points-copy"><strong>{formatPoints(Number(leaderboard.find(row=>row.user_id===user?.id)?.total_points??0))}</strong><small>Leaderboard pts</small></span></div>`;
  const balanceRe = /<button\b[^>]*className="balance-pill"[^>]*>.*?<\/button>/s;
  const m = app.match(balanceRe);
  if (!m) throw new Error('Could not find the Balance Coins header pill to add the leaderboard points chip. No files were changed.');
  app = app.replace(m[0], m[0] + chip);
  console.log('Fixed: added missing leaderboard points chip');
}
console.log('Fixed: top-bar label now says Leaderboard pts');

// 2. Replace whatever wrapper the current exchange panel actually uses.
const exchangeMarker = 'LEADERBOARD EXCHANGE';
if (app.includes(exchangeMarker)) {
  app = replaceContaining(app, exchangeMarker, exchangeSection, 'leaderboard exchange panel', /className=["'][^"']*(exchange|reward)[^"']*["']/i);
  console.log('Fixed: replaced existing leaderboard exchange panel using generic JSX wrapper detection');
} else {
  const toolbar = app.match(/<div\s+className=["']reward-toolbar["'][^>]*>/);
  const rewardsRoot = app.match(/return\s+<div\s+className=["']rewards-page[^>]*>/);
  const anchor = toolbar ? toolbar.index : (rewardsRoot ? rewardsRoot.index + rewardsRoot[0].length : -1);
  if (anchor < 0) throw new Error('Could not find a safe Rewards-page insertion point for the exchange panel. No files were changed.');
  app = app.slice(0, anchor) + exchangeSection + '\n' + app.slice(anchor);
  console.log('Fixed: inserted new leaderboard exchange panel');
}

// 3. Ensure exchange state exists in RewardsPage.
if (!/const\s*\[exchangePoints\s*,\s*setExchangePoints\]\s*=/.test(app)) {
  const owned = app.match(/^(\s*)const owned=new Set\(data\.settings\.ownedRewards\);/m);
  if (!owned) throw new Error('Could not find RewardsPage state anchor for exchange points. No files were changed.');
  const indent = owned[1];
  const stateBlock = [
    `${indent}const [exchangePoints,setExchangePoints]=useState(10);`,
    `${indent}const exchangeCoinsNeeded=Math.max(0,Math.min(10000,Math.floor(Number(exchangePoints)||0)*10));`,
    `${indent}const exchangeValidation=exchangePoints<1?'Enter at least 1 leaderboard point.':exchangePoints>1000?'The maximum exchange is 1,000 leaderboard points at once.':exchangeCoinsNeeded>data.settings.coins?\`Insufficient Balance Coins - you have \${formatPoints(data.settings.coins)}, but need \${formatPoints(exchangeCoinsNeeded)}.\`:'';`,
    `${indent}const exchangeCanSubmit=!exchangeValidation&&exchangeCoinsNeeded>=10&&exchangeCoinsNeeded<=data.settings.coins;`,
  ].join('\n') + '\n';
  app = app.replace(owned[0], stateBlock + owned[0]);
  console.log('Fixed: RewardsPage exchange state');
}

// 4. Ensure the prop/callback wiring is present.
if (!/onExchange:\(coins:number\)=>Promise<void>/.test(app) && !/onExchange\s*:\s*\(coins:\s*number\)\s*=>\s*Promise<void>/.test(app)) {
  const sig = app.match(/function\s+RewardsPage\(\{([^}]*)\}:\{([^}]*)\}\)\{/s);
  if (!sig) throw new Error('Could not find RewardsPage signature. No files were changed.');
  const props = sig[2];
  const nextProps = props + ';onExchange:(coins:number)=>Promise<void>';
  app = app.slice(0, sig.index) + sig[0].replace(props, nextProps) + app.slice(sig.index + sig[0].length);
  console.log('Fixed: RewardsPage onExchange prop');
}
if (!app.includes('onExchange={exchangeCoinsForLeaderboardPoints}')) {
  const render = /<RewardsPage\b[^>]*onResetPreview=\{endThemePreview\}[^>]*\/>/;
  const m = app.match(render);
  if (!m) throw new Error('Could not find the RewardsPage render wiring. No files were changed.');
  const next = m[0].replace('/>', ' onExchange={exchangeCoinsForLeaderboardPoints}/>');
  app = app.replace(m[0], next);
  console.log('Fixed: RewardsPage exchange callback wiring');
}

// 5. Ensure the real exchange handler exists.
if (!/async function exchangeCoinsForLeaderboardPoints\s*\(/.test(app)) {
  const anchor = /function\s+previewWindowKey\(/;
  const m = app.match(anchor);
  if (!m) throw new Error('Could not find a safe App.tsx handler insertion point. No files were changed.');
  const handler = `async function exchangeCoinsForLeaderboardPoints(coins:number){\n    if(!data)return;\n    if(!user||!supabase||!isOnline){\n      setNotice('Connect to the internet to exchange Balance Coins for leaderboard points.');\n      return;\n    }\n    const amount=Math.floor(Number(coins));\n    if(!Number.isFinite(amount)||amount<10||amount%10!==0){\n      setNotice('Choose a leaderboard point amount in whole points.');\n      return;\n    }\n    if(amount>10000){\n      setNotice('The maximum single exchange is 1,000 leaderboard points.');\n      return;\n    }\n    if(amount>data.settings.coins){\n      setNotice(\`You need \${(amount-data.settings.coins).toLocaleString()} more Balance Coins.\`);\n      return;\n    }\n    try{\n      const points=await exchangeBalanceCoinsForPoints(amount);\n      const next=await saveSettings({...data.settings,coins:data.settings.coins-amount});\n      setData(next);\n      setNotice(\`Exchange complete — +\${points.toLocaleString()} leaderboard points using \${amount.toLocaleString()} Balance Coins.\`);\n      await refreshLeaderboard();\n      void refreshSeasonProgress();\n    }catch(error){\n      console.error('Balance Coin exchange failed:',error);\n      setNotice(error instanceof Error?error.message:'Could not exchange Balance Coins right now.');\n    }\n  }\n\n`;
  app = app.replace(anchor, handler + 'function previewWindowKey(');
  console.log('Fixed: exchange handler');
}

// 6. Profile identity redesign. Make the badge sit beside the name and separate metadata.
const cardEl = findJsxElementContaining(app, 'className="leader-profile-card', /leader-profile-card/);
if (cardEl) {
  let card = app.slice(cardEl.start, cardEl.end);
  card = card.replace(/<span className="leader-profile-verified"[^>]*>.*?<\/span>/gs, '');
  card = card.replace(/<small>Member since \{memberSince\}<\/small>/g, '<span className="leader-profile-meta">Member since {memberSince}</span>');
  card = card.replace(/\bFOCUSED\b/g, 'LOCKED IN');
  card = card.replace(/\bFocused\b/g, 'Locked in');
  if (!card.includes('leader-profile-name-row')) {
    const nameRe = /<h3 id="leader-profile-title">\{profile\.row\.display_name\}<\/h3>/;
    if (nameRe.test(card)) {
      const nameReplacement = '<div className="leader-profile-name-row"><h3 id="leader-profile-title">{profile.row.display_name}</h3>{Number(profile.row.total_points??0)>=1000&&<span className="leader-profile-verified" title="Liba Bilancia milestone" aria-label="Milestone badge">✦</span>}</div>';
      card = card.replace(nameRe, nameReplacement);
    }
  }
  if (!card.includes('leader-profile-meta') && card.includes('Member since')) {
    card = card.replace(/Member since \{memberSince\}/g, '<span className="leader-profile-meta">Member since {memberSince}</span>');
  }
  if (!card.includes('leader-profile-signal')) {
    const notePos = card.indexOf('<p className="leader-profile-note"');
    const signal = '<div className="leader-profile-signal"><span className="leader-profile-signal-dot"/><span><strong>LOCKED IN</strong><small>Focus signal</small></span></div>';
    if (notePos >= 0) card = card.slice(0, notePos) + signal + card.slice(notePos);
    else card = card.replace('</section>', signal + '</section>');
  }
  app = app.slice(0, cardEl.start) + card + app.slice(cardEl.end);
}

// 7. Required Supabase exports.
if (!/export async function updateProfileEquippedFrame/.test(supabase) || !/export async function exchangeBalanceCoinsForPoints/.test(supabase)) {
  const anchor = 'export async function updateProfileDisplayName(displayName: string) {';
  if (!supabase.includes(anchor)) throw new Error('Could not find a safe Supabase helper insertion point. No files were changed.');
  if (!/export async function updateProfileEquippedFrame/.test(supabase)) {
    supabase = supabase.replace(anchor, `export async function updateProfileEquippedFrame(frameId: string) {\n  if (!supabase) return;\n  const { data: auth } = await supabase.auth.getUser();\n  if (!auth.user) throw new Error('You are not signed in.');\n  const valid = /^frame:[a-z0-9-]+$/.test(frameId) ? frameId : 'frame:classic';\n  const { error } = await supabase.from('profiles').update({ equipped_frame: valid, updated_at: new Date().toISOString() }).eq('id', auth.user.id);\n  if (error) throw error;\n}\n\n` + anchor);
  }
  if (!/export async function exchangeBalanceCoinsForPoints/.test(supabase)) {
    const insertAfter = /export async function updateProfileEquippedFrame[\s\S]*?\n}\n\n/;
    supabase = supabase.replace(insertAfter, m => m + `export async function exchangeBalanceCoinsForPoints(coins: number) {\n  if (!supabase) throw new Error('Supabase is not configured yet.');\n  if (!Number.isFinite(coins) || coins < 10 || coins % 10 !== 0) throw new Error('Exchange Balance Coins in multiples of 10.');\n  const { data, error } = await supabase.rpc('exchange_balance_coins_for_points', { p_coins: Math.round(coins) });\n  if (error) throw error;\n  return Number(data ?? 0);\n}\n\n`);
  }
}

// 8. CSS. ASCII-safe. Strong visual redesign.
const cssMarker = '/* Liba Bilancia v1.7.7 UX polish v13 */';
if (!css.includes(cssMarker)) {
  css += `\n\n${cssMarker}\n` + String.raw`.coin-exchange-panel-v3{display:grid!important;gap:16px!important;padding:18px!important;margin:14px 0 16px!important;border:1px solid color-mix(in srgb,var(--accent) 18%,var(--line))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--panel) 96%,var(--accent) 4%),var(--panel2))!important;box-shadow:0 18px 45px color-mix(in srgb,var(--accent) 7%,transparent),inset 0 1px 0 color-mix(in srgb,#fff 5%,transparent)!important;border-radius:18px!important}.coin-exchange-v3-head{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:16px!important}.coin-exchange-v3-head h3{margin:4px 0 4px!important;font-size:18px!important;letter-spacing:-.02em!important}.coin-exchange-v3-head p{margin:0!important;max-width:620px!important;color:var(--muted)!important;font-size:11px!important;line-height:1.5!important}.coin-exchange-v3-rate{display:grid!important;justify-items:end!important;min-width:92px!important;padding:10px 12px!important;border:1px solid var(--line)!important;border-radius:14px!important;background:color-mix(in srgb,var(--panel2) 82%,var(--accent) 18%)!important}.coin-exchange-v3-rate span{font-size:7px!important;letter-spacing:.14em!important;font-weight:900!important;color:var(--muted)!important}.coin-exchange-v3-rate strong{font-size:19px!important;line-height:1!important}.coin-exchange-v3-rate small{font-size:7px!important;color:var(--muted)!important}.coin-exchange-v3-grid{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(290px,390px)!important;gap:12px!important}.coin-exchange-v3-input-card,.coin-exchange-v3-summary{padding:14px!important;border:1px solid var(--line)!important;border-radius:15px!important;background:color-mix(in srgb,var(--panel2) 92%,transparent)!important}.coin-exchange-v3-label{font-size:8px!important;letter-spacing:.13em!important;font-weight:900!important;color:var(--muted)!important;margin-bottom:8px!important}.coin-exchange-v3-input-wrap{display:flex!important;align-items:center!important;gap:9px!important;padding:8px 10px!important;border:1px solid color-mix(in srgb,var(--accent) 26%,var(--line))!important;border-radius:14px!important;background:var(--panel)!important;box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 5%,transparent)!important}.coin-exchange-v3-mark{display:grid!important;place-items:center!important;width:28px!important;height:28px!important;border-radius:9px!important;background:color-mix(in srgb,var(--accent) 13%,var(--panel2))!important;color:var(--accent)!important;font-size:13px!important}.coin-exchange-v3-input-wrap input{width:100%!important;min-width:0!important;border:0!important;outline:0!important;background:transparent!important;color:var(--text)!important;font-size:24px!important;font-weight:900!important;padding:3px 0!important;box-shadow:none!important}.coin-exchange-v3-unit{font-size:9px!important;font-weight:950!important;letter-spacing:.1em!important;color:var(--accent)!important}.coin-exchange-v3-presets{display:flex!important;gap:7px!important;margin-top:9px!important}.coin-exchange-v3-presets button{min-width:46px!important;padding:7px 9px!important;border:1px solid var(--line)!important;border-radius:10px!important;background:var(--panel)!important;color:var(--muted)!important;font-size:9px!important;font-weight:850!important}.coin-exchange-v3-presets button.selected{border-color:color-mix(in srgb,var(--accent) 45%,var(--line))!important;background:color-mix(in srgb,var(--accent) 11%,var(--panel))!important;color:var(--text)!important;box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 6%,transparent)!important}.coin-exchange-v3-hint{display:block!important;margin-top:9px!important;color:var(--muted)!important;font-size:9px!important}.coin-exchange-v3-summary{display:grid!important;gap:10px!important}.coin-exchange-v3-summary-row{display:flex!important;align-items:end!important;justify-content:space-between!important;gap:12px!important}.coin-exchange-v3-summary-row span{font-size:8px!important;letter-spacing:.12em!important;font-weight:900!important;color:var(--muted)!important}.coin-exchange-v3-summary-row strong{font-size:15px!important}.coin-exchange-v3-summary-row small{font-size:8px!important;color:var(--muted)!important;font-weight:750!important}.coin-exchange-v3-divider{height:1px!important;background:var(--line)!important}.coin-exchange-v3-balance{font-size:9px!important;color:var(--muted)!important}.coin-exchange-v3-error{padding:8px 9px!important;border:1px solid color-mix(in srgb,#fb7185 32%,var(--line))!important;background:color-mix(in srgb,#fb7185 7%,var(--panel))!important;color:#fb7185!important;border-radius:10px!important;font-size:9px!important}.coin-exchange-v3-submit{display:flex!important;align-items:center!important;justify-content:space-between!important;width:100%!important;margin-top:2px!important}.coin-exchange-v3-submit b{font-size:14px!important}.leaderboard-points-copy small{font-size:8px!important}.leader-profile-identity{display:grid!important;gap:5px!important}.leader-profile-name-row{display:flex!important;align-items:center!important;gap:6px!important}.leader-profile-name-row h3{margin:0!important}.leader-profile-meta{font-size:9px!important;color:var(--muted)!important;line-height:1.35!important}.leader-profile-verified{position:relative!important;display:grid!important;place-items:center!important;width:18px!important;height:18px!important;flex:0 0 18px!important;margin:0!important;border-radius:6px 6px 6px 2px!important;background:linear-gradient(135deg,var(--accent),var(--accent2))!important;color:#071018!important;font-size:9px!important;font-weight:1000!important;box-shadow:0 0 0 2px var(--panel),0 0 14px color-mix(in srgb,var(--accent) 35%,transparent)!important}.leader-profile-signal{display:inline-flex!important;align-items:center!important;gap:8px!important;width:max-content!important;margin:10px 0 12px!important;padding:6px 9px!important;border:1px solid color-mix(in srgb,var(--accent) 18%,var(--line))!important;border-radius:10px!important;background:color-mix(in srgb,var(--accent) 6%,var(--panel2))!important}.leader-profile-signal-dot{width:7px!important;height:7px!important;border-radius:50%!important;background:var(--accent)!important;box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 10%,transparent),0 0 12px color-mix(in srgb,var(--accent) 55%,transparent)!important}.leader-profile-signal span:last-child{display:grid!important;gap:1px!important}.leader-profile-signal strong{font-size:8px!important;letter-spacing:.1em!important}.leader-profile-signal small{font-size:7px!important;color:var(--muted)!important}@media(max-width:820px){.coin-exchange-v3-grid{grid-template-columns:1fr!important}.coin-exchange-v3-head{align-items:flex-start!important}.coin-exchange-v3-rate{min-width:84px!important}}\n`;
}

// Final validation before any writes.
const required = [
  ['leaderboard label', 'Leaderboard pts'],
  ['exchange points state', 'exchangePoints'],
  ['exchange conversion', 'exchangeCoinsNeeded'],
  ['exchange callback', 'onExchange={exchangeCoinsForLeaderboardPoints}'],
  ['exchange handler', 'exchangeCoinsForLeaderboardPoints'],
  ['exchange panel', 'coin-exchange-panel-v3'],
  ['profile badge', 'leader-profile-verified'],
  ['profile metadata', 'leader-profile-meta'],
  ['profile signal', 'leader-profile-signal'],
];
for (const [name, needle] of required) {
  if (!app.includes(needle)) throw new Error(`Final validation failed: ${name} missing. No files were changed.`);
}
if (!supabase.includes('export async function exchangeBalanceCoinsForPoints')) throw new Error('Final validation failed: exchangeBalanceCoinsForPoints export missing. No files were changed.');
if (!supabase.includes('export async function updateProfileEquippedFrame')) throw new Error('Final validation failed: updateProfileEquippedFrame export missing. No files were changed.');
if (!css.includes(cssMarker)) throw new Error('Final validation failed: V13 CSS missing. No files were changed.');

// Transactional backups + writes.
function backupOnce(p) { const b = `${p}.bak-v1.7.7-ux-polish-v13`; if (!fs.existsSync(b)) fs.copyFileSync(p, b); }
backupOnce(appPath); backupOnce(cssPath); backupOnce(supabasePath);
fs.writeFileSync(appPath, app, 'utf8');
fs.writeFileSync(cssPath, css, 'utf8');
fs.writeFileSync(supabasePath, supabase, 'utf8');

console.log('');
console.log('==============================================');
console.log('V1.7.7 UX POLISH V13 APPLIED');
console.log('==============================================');
console.log('Leaderboard label: Leaderboard pts');
console.log('Point-first exchange panel: ready');
console.log('Exchange presets + receive/spend summary: ready');
console.log('Snap-style milestone badge beside profile name: ready');
console.log('LOCKED IN focus signal: ready');
console.log('Member-since metadata spacing: ready');
console.log('Supabase exchange/frame exports: ready');
console.log('');
console.log('Next: npm.cmd run build');
