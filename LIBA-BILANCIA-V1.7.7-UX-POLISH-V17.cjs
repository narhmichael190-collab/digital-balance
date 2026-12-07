const fs = require('fs');
const path = require('path');

const root = process.cwd();
const appPath = path.join(root, 'src', 'App.tsx');
const cssPath = path.join(root, 'src', 'app.css');
if (!fs.existsSync(appPath) || !fs.existsSync(cssPath)) throw new Error('Could not find src/App.tsx or src/app.css');

let app = fs.readFileSync(appPath, 'utf8');
let css = fs.readFileSync(cssPath, 'utf8');

function count(text, needle) { return text.split(needle).length - 1; }

function removeLegacyExchange(source) {
  const classTokens = ['coin-exchange-panel', 'coin-exchange-panel-v2'];
  for (const classToken of classTokens) {
    while (true) {
      const openingRe = /<(section|div|article)\b[^>]*className="([^"]*)"[^>]*>/g;
      let match = null;
      while ((match = openingRe.exec(source))) {
        const classes = match[2].split(/\s+/).filter(Boolean);
        if (classes.includes(classToken)) break;
        match = null;
      }
      if (!match) break;

      const tag = match[1];
      const start = match.index;
      const openEnd = openingRe.lastIndex;
      const tokenRe = new RegExp('<\\/?' + tag + '\\b[^>]*>', 'g');
      tokenRe.lastIndex = openEnd;
      let depth = 1;
      let token;
      while ((token = tokenRe.exec(source))) {
        if (token[0].startsWith('</')) depth--;
        else if (!token[0].endsWith('/>')) depth++;
        if (depth === 0) {
          const end = token.index + token[0].length;
          source = source.slice(0, start) + '\n' + source.slice(end);
          break;
        }
      }
      if (depth !== 0) break;
    }
  }
  return source;
}

// 1. Rewards: delete legacy exchange panel(s), keep exactly one V3 panel.
const rewardStart = app.indexOf('function RewardsPage(');
const rewardEnd = app.indexOf('function ChallengesPage(', rewardStart);
if (rewardStart < 0 || rewardEnd < 0) throw new Error('Could not isolate RewardsPage');
let rewards = app.slice(rewardStart, rewardEnd);
rewards = removeLegacyExchange(rewards);
if (count(rewards, 'coin-exchange-panel-v3') !== 1) throw new Error(`Expected exactly one point-first exchange panel, found ${count(rewards, 'coin-exchange-panel-v3')}`);
app = app.slice(0, rewardStart) + rewards + app.slice(rewardEnd);

// 2. Refresh leaderboard when the app starts/reconnects, not only when opening Leaderboard.
const oldRefresh = "useEffect(() => { if (view === 'Leaderboard' && user) void refreshLeaderboard(); }, [view, user]);";
const startupRefresh = "useEffect(() => { if (!user || !isOnline) return; void refreshLeaderboard(); }, [user?.id, isOnline]);";
const viewRefresh = "useEffect(() => { if (view === 'Leaderboard' && user) void refreshLeaderboard(); }, [view, user?.id]);";
if (app.includes(oldRefresh)) {
  app = app.replace(oldRefresh, `${startupRefresh}\n  ${viewRefresh}`);
} else if (!app.includes(startupRefresh)) {
  throw new Error('Could not find the existing leaderboard refresh effect');
}

// 3. Leaderboard/profile redesign.
const leaderStart = app.indexOf('function Leaderboard(');
const leaderEnd = app.indexOf('function AvatarPicker(', leaderStart);
if (leaderStart < 0 || leaderEnd < 0) throw new Error('Could not isolate Leaderboard component');
let leader = app.slice(leaderStart, leaderEnd);

// Remove the old status words from leaderboard rows/podium. The profile signal uses different wording.
leader = leader.split('FOCUSED').join('').split('VERIFIED').join('');

// Replace old profile badge markup if present.
const oldProfileBadgeRe = new RegExp('<span className="leader-profile-verified"[^>]*>.*?</span>', 'gs');
leader = leader.replace(oldProfileBadgeRe, '<span className="leader-verified-badge profile" title="Liba Bilancia milestone" aria-label="Milestone badge">✓</span>');

const profileHeading = '<h3 id="leader-profile-title">{profile.row.display_name}</h3>';
const profileRow = '<div className="leader-profile-name-row"><h3 id="leader-profile-title">{profile.row.display_name}</h3>{Number(profile.row.total_points??0)>=1000&&<span className="leader-verified-badge profile" title="Liba Bilancia milestone" aria-label="Milestone badge">✓</span>}</div>';
if (!leader.includes('leader-verified-badge profile') && leader.includes(profileHeading)) {
  leader = leader.replace(profileHeading, profileRow);
} else if (!leader.includes('leader-profile-name-row') && leader.includes(profileHeading)) {
  leader = leader.replace(profileHeading, profileRow);
}

// Robust row badge: target the expression itself, not its surrounding HTML tag.
if (!leader.includes('leader-verified-badge row')) {
  const copyIndex = leader.indexOf('leader-copy');
  const expr = '{row.display_name}';
  const exprIndex = copyIndex >= 0 ? leader.indexOf(expr, copyIndex) : -1;
  if (exprIndex < 0) throw new Error('Could not locate row.display_name expression inside Leaderboard component');
  const badge = '{Number(row.total_points??0)>=1000&&<span className="leader-verified-badge row" title="Liba Bilancia milestone" aria-label="Milestone badge">✓</span>}';
  leader = leader.slice(0, exprIndex + expr.length) + badge + leader.slice(exprIndex + expr.length);
}

app = app.slice(0, leaderStart) + leader + app.slice(leaderEnd);

// 4. CSS: gold/black tick badge + profile-only blue signal. ASCII-only patch body.
const cssMarker = '/* Liba Bilancia v1.7.7 UX polish v17 */';
if (!css.includes(cssMarker)) {
  css += `\n\n${cssMarker}\n` +
`.leader-verified-badge{display:inline-grid!important;place-items:center!important;flex:0 0 auto!important;background:linear-gradient(145deg,#050505,#241d08)!important;border:1px solid #d4af37!important;color:#f7df78!important;clip-path:polygon(50% 0,86% 13%,100% 50%,82% 84%,50% 100%,18% 84%,0 50%,14% 13%)!important;box-shadow:0 0 0 2px var(--panel),0 0 12px rgba(212,175,55,.24),inset 0 1px 0 rgba(255,255,255,.12)!important;font-weight:950!important;line-height:1!important}.leader-verified-badge.row{width:16px!important;height:16px!important;font-size:9px!important;margin-left:4px!important;vertical-align:middle!important}.leader-verified-badge.profile{width:21px!important;height:21px!important;font-size:11px!important;margin-left:2px!important;vertical-align:middle!important}.leader-profile-name-row{display:flex!important;align-items:center!important;gap:7px!important}.leader-profile-name-row h3{margin:0!important}.leader-profile-meta{display:block!important;margin-top:8px!important}.leader-profile-signal{display:inline-flex!important;align-items:center!important;gap:8px!important;width:max-content!important}.leader-row-v2 .leader-copy>strong{display:inline-flex!important;align-items:center!important;gap:4px!important}.leaderboard-points-pill{min-width:104px!important}.leader-points-chip-refresh{animation:none!important}\n`;
}

// 5. Final validation before any write.
const finalRewardsStart = app.indexOf('function RewardsPage(');
const finalRewardsEnd = app.indexOf('function ChallengesPage(', finalRewardsStart);
const finalRewards = app.slice(finalRewardsStart, finalRewardsEnd);
const finalLeaderStart = app.indexOf('function Leaderboard(');
const finalLeaderEnd = app.indexOf('function AvatarPicker(', finalLeaderStart);
const finalLeader = app.slice(finalLeaderStart, finalLeaderEnd);

if (count(finalRewards, 'coin-exchange-panel-v3') !== 1) throw new Error('Final validation failed: point-first exchange panel count is not 1');
if (finalRewards.includes('coin-exchange-panel"') || finalRewards.includes('coin-exchange-panel panel')) throw new Error('Final validation failed: legacy exchange panel remains');
if (!app.includes(startupRefresh)) throw new Error('Final validation failed: startup leaderboard refresh missing');
if (!finalLeader.includes('leader-verified-badge row')) throw new Error('Final validation failed: row milestone badge missing');
if (!finalLeader.includes('leader-verified-badge profile')) throw new Error('Final validation failed: profile milestone badge missing');
if (finalLeader.includes('FOCUSED') || finalLeader.includes('VERIFIED')) throw new Error('Final validation failed: FOCUSED/VERIFIED text remains in Leaderboard');
if (css.endsWith('\\n')) throw new Error('Final validation failed: app.css ends with a literal \\n');

const appBackup = `${appPath}.bak-v1.7.7-ux-polish-v17`;
const cssBackup = `${cssPath}.bak-v1.7.7-ux-polish-v17`;
if (!fs.existsSync(appBackup)) fs.copyFileSync(appPath, appBackup);
if (!fs.existsSync(cssBackup)) fs.copyFileSync(cssPath, cssBackup);
fs.writeFileSync(appPath, app, 'utf8');
fs.writeFileSync(cssPath, css, 'utf8');

console.log('==============================================');
console.log('LIBA BILANCIA V1.7.7 UX POLISH V17 APPLIED');
console.log('==============================================');
console.log('Legacy exchange cleanup: ready');
console.log('Startup leaderboard refresh: ready');
console.log('Gold/black tick badge on profile: ready');
console.log('Gold/black tick badge on leaderboard row: ready');
console.log('FOCUSED / VERIFIED row text removed: ready');
console.log('Profile-only blue focus signal preserved: ready');
console.log(`Backup: ${appBackup}`);
console.log(`Backup: ${cssBackup}`);
console.log('');
console.log('Next: npm.cmd run build');
