const fs = require('fs');
const path = require('path');

const root = process.cwd();
const appPath = path.join(root, 'src', 'App.tsx');
if (!fs.existsSync(appPath)) {
  throw new Error(`Could not find ${appPath}. Run this script from the Liba Bilancia project root.`);
}

const source = fs.readFileSync(appPath, 'utf8');
let app = source;

function replaceExactly(text, oldText, newText, label) {
  const count = text.split(oldText).length - 1;
  if (count !== 1) {
    throw new Error(`Expected exactly one '${label}' block, found ${count}. No changes were written.`);
  }
  return text.replace(oldText, newText);
}

// 1) Make the global leaderboard refresh explicit and observable.
if (!app.includes("const [leaderboardLoading, setLeaderboardLoading] = useState(false);")) {
  app = replaceExactly(
    app,
    "  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);\n  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(()=>new Set());",
    "  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);\n  const [leaderboardLoading, setLeaderboardLoading] = useState(false);\n  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(()=>new Set());",
    'leaderboard loading state'
  );
}

const oldRefresh = `  async function refreshLeaderboard() {\n    if (!supabase) return;\n\n    try {\n      const nextLeaderboard = await fetchLeaderboard();\n      setLeaderboard(nextLeaderboard);\n\n      const me = user ? nextLeaderboard.find(row => row.user_id === user.id) : null;\n      if (me) {\n        notifyProfileMilestone(me.user_id, Number(me.total_points ?? 0), setNotice);\n      }\n    } catch (error) {\n      console.error(error);\n      setNotice('Could not load the global leaderboard.');\n    }\n  }`;
const newRefresh = `  async function refreshLeaderboard() {\n    if (!supabase || !user || !isOnline) return;\n\n    setLeaderboardLoading(true);\n    try {\n      const nextLeaderboard = await fetchLeaderboard();\n      setLeaderboard(nextLeaderboard);\n\n      const me = nextLeaderboard.find(row => row.user_id === user.id);\n      if (me) {\n        notifyProfileMilestone(me.user_id, Number(me.total_points ?? 0), setNotice);\n      }\n    } catch (error) {\n      console.error('Leaderboard refresh failed:', error);\n      setNotice('Could not refresh the global leaderboard. Check your connection and try again.');\n    } finally {\n      setLeaderboardLoading(false);\n    }\n  }`;
if (app.includes(oldRefresh)) {
  app = replaceExactly(app, oldRefresh, newRefresh, 'leaderboard refresh handler');
} else if (!app.includes("setLeaderboardLoading(true);") || !app.includes("setLeaderboardLoading(false);")) {
  throw new Error('Could not identify the current leaderboard refresh handler. No changes were written.');
}

const oldLeaderboardSignature = `function Leaderboard({data,userId,onlineUserIds,refresh}:{data:LeaderboardRow[];userId:string;onlineUserIds:Set<string>;refresh:()=>Promise<void>}){`;
const newLeaderboardSignature = `function Leaderboard({data,userId,onlineUserIds,refresh,loading}:{data:LeaderboardRow[];userId:string;onlineUserIds:Set<string>;refresh:()=>Promise<void>;loading:boolean}){`;
if (app.includes(oldLeaderboardSignature)) {
  app = replaceExactly(app, oldLeaderboardSignature, newLeaderboardSignature, 'leaderboard component signature');
}

const oldRefreshButton = `<div className="panel-head"><div><span className="section-label">GLOBAL</span><h3>People building better habits</h3></div><button className="ghost-btn small" onClick={()=>void refresh()}>Refresh</button></div>`;
const newRefreshButton = `<div className="panel-head"><div><span className="section-label">GLOBAL</span><h3>People building better habits</h3></div><button className="ghost-btn small" disabled={loading} onClick={()=>void refresh()}>{loading?'Refreshing…':'Refresh'}</button></div>`;
if (app.includes(oldRefreshButton)) {
  app = replaceExactly(app, oldRefreshButton, newRefreshButton, 'leaderboard refresh button');
}

const renderNeedle = `{view==='Leaderboard'&&<Leaderboard data={leaderboard} userId={user?.id ?? ''} onlineUserIds={onlineUserIds} refresh={refreshLeaderboard}/>} `;
const renderReplacement = `{view==='Leaderboard'&&<Leaderboard data={leaderboard} userId={user?.id ?? ''} onlineUserIds={onlineUserIds} refresh={refreshLeaderboard} loading={leaderboardLoading}/>} `;
if (app.includes(renderNeedle)) {
  app = app.replace(renderNeedle, renderReplacement);
} else {
  const renderNeedleNoSpace = `{view==='Leaderboard'&&<Leaderboard data={leaderboard} userId={user?.id ?? ''} onlineUserIds={onlineUserIds} refresh={refreshLeaderboard}/>}\n`;
  const renderReplacementNoSpace = `{view==='Leaderboard'&&<Leaderboard data={leaderboard} userId={user?.id ?? ''} onlineUserIds={onlineUserIds} refresh={refreshLeaderboard} loading={leaderboardLoading}/>}\n`;
  if (app.includes(renderNeedleNoSpace)) {
    app = app.replace(renderNeedleNoSpace, renderReplacementNoSpace);
  }
}

// 2) Challenge claims must persist through the Tauri tracker before rotating the challenge.
const oldChallenge = `  const claimed: Record<string, boolean> = {};\n\n  const claim = (id: string, reward: number) => {\n    const match = id.match(/^slot(\\d+):/);\n    if (!match) return;\n\n    const slotIndex = Number(match[1]);\n\n    if (\n      !Number.isInteger(slotIndex) ||\n      slotIndex < 0 ||\n      slotIndex >= challengeRotation.slots.length\n    ) {\n      return;\n    }\n\n    const currentChallenge = challenges[slotIndex];\n\n    if (!currentChallenge || currentChallenge.id !== id) {\n      return;\n    }\n\n    const done = currentChallenge.progress >= currentChallenge.goal;\n\n    if (!done) {\n      return;\n    }\n\n    const currentTypes = challengeRotation.slots.map(\n      slot => slot.type\n    );\n\n    let nextCursor = challengeRotation.cursor + 1;\n    let nextType = challengePool[\n      nextCursor % challengePool.length\n    ].type;\n\n    let attempts = 0;\n\n    while (\n      currentTypes.includes(nextType) &&\n      attempts < challengePool.length\n    ) {\n      nextCursor += 1;\n      nextType = challengePool[\n        nextCursor % challengePool.length\n      ].type;\n      attempts += 1;\n    }\n\n    const nextSlots = challengeRotation.slots.map(\n      (slot, index) =>\n        index === slotIndex\n          ? {\n              type: nextType,\n              version: slot.version + 1\n            }\n          : slot\n    );\n\n    persistChallengeRotation({\n      slots: nextSlots,\n      cursor: nextCursor\n    });\n\n    setData({\n      ...data,\n      settings: {\n        ...data.settings,\n        coins: (data.settings.coins || 0) + reward\n      }\n    });\n    setNoticeForChallenge(\n      \`Challenge complete — +\${reward} Balance Coins. A new challenge is ready.\`\n    );\n  };\n\n  const [message, setMessage] = useState('');`;
const newChallenge = `  const claimed: Record<string, boolean> = {};\n  const [claimingId, setClaimingId] = useState<string | null>(null);\n\n  const claim = async (id: string, reward: number) => {\n    if (claimingId) return;\n\n    const match = id.match(/^slot(\\d+):/);\n    if (!match) return;\n\n    const slotIndex = Number(match[1]);\n\n    if (\n      !Number.isInteger(slotIndex) ||\n      slotIndex < 0 ||\n      slotIndex >= challengeRotation.slots.length\n    ) {\n      return;\n    }\n\n    const currentChallenge = challenges[slotIndex];\n\n    if (!currentChallenge || currentChallenge.id !== id) {\n      return;\n    }\n\n    const done = currentChallenge.progress >= currentChallenge.goal;\n\n    if (!done) {\n      return;\n    }\n\n    setClaimingId(id);\n\n    try {\n      const currentCoins = Math.max(0, Number(data.settings.coins) || 0);\n      const nextData = await saveSettings({\n        ...data.settings,\n        coins: currentCoins + reward\n      });\n\n      const currentTypes = challengeRotation.slots.map(\n        slot => slot.type\n      );\n\n      let nextCursor = challengeRotation.cursor + 1;\n      let nextType = challengePool[\n        nextCursor % challengePool.length\n      ].type;\n\n      let attempts = 0;\n\n      while (\n        currentTypes.includes(nextType) &&\n        attempts < challengePool.length\n      ) {\n        nextCursor += 1;\n        nextType = challengePool[\n          nextCursor % challengePool.length\n        ].type;\n        attempts += 1;\n      }\n\n      const nextSlots = challengeRotation.slots.map(\n        (slot, index) =>\n          index === slotIndex\n            ? {\n                type: nextType,\n                version: slot.version + 1\n              }\n            : slot\n      );\n\n      persistChallengeRotation({\n        slots: nextSlots,\n        cursor: nextCursor\n      });\n\n      setData(nextData);\n      setNoticeForChallenge(\n        \`Challenge complete — +\${reward} Balance Coins. A new challenge is ready.\`\n      );\n    } catch (error) {\n      console.error('Challenge reward claim failed:', error);\n      setNoticeForChallenge(\n        error instanceof Error\n          ? error.message\n          : 'Could not claim this challenge reward. Your challenge is still available.'\n      );\n    } finally {\n      setClaimingId(null);\n    }\n  };\n\n  const [message, setMessage] = useState('');`;
if (app.includes(oldChallenge)) {
  app = replaceExactly(app, oldChallenge, newChallenge, 'challenge claim handler');
}

const oldClaimButton = `onClick={()=>claim(challenge.id,challenge.reward)}`;
const newClaimButton = `onClick={()=>void claim(challenge.id,challenge.reward)} disabled={claimingId===challenge.id}`;
if (app.includes(oldClaimButton)) {
  app = app.replace(oldClaimButton, newClaimButton);
}
const oldClaimText = `disabled={claimingId===challenge.id}>Claim reward</button>`;
const newClaimText = `disabled={claimingId===challenge.id}>{claimingId===challenge.id?'Saving…':'Claim reward'}</button>`;
if (app.includes(oldClaimText)) {
  app = app.replace(oldClaimText, newClaimText);
}

if (!app.includes("const [leaderboardLoading, setLeaderboardLoading] = useState(false);")) {
  throw new Error('Post-check failed: leaderboard loading state missing.');
}
if (!app.includes("const claim = async (id: string, reward: number) => {")) {
  throw new Error('Post-check failed: persistent challenge claim handler missing.');
}
if (!app.includes("const nextData = await saveSettings({")) {
  throw new Error('Post-check failed: challenge claim does not persist coins.');
}
if (!app.includes("disabled={loading} onClick={()=>void refresh()}>{loading?'Refreshing…':'Refresh'}")) {
  throw new Error('Post-check failed: leaderboard refresh UI missing.');
}

const backup = `${appPath}.bak-v1.7.9-reliability-${Date.now()}`;
fs.copyFileSync(appPath, backup);
fs.writeFileSync(appPath, app, 'utf8');
console.log('Applied Liba Bilancia v1.7.9 reliability fix.');
console.log(`Backup: ${backup}`);
console.log('Changed: Challenge Claim now persists Balance Coins through saveSettings before rotating.');
console.log('Changed: Challenge Claim button is single-flight and reports save failures without consuming the challenge.');
console.log('Changed: Leaderboard Refresh now has loading feedback and guarded online refresh.');
console.log('Next: npm.cmd run build');
