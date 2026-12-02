$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
$appPath = Join-Path $root 'src\App.tsx'
$cssPath = Join-Path $root 'src\app.css'
$supabasePath = Join-Path $root 'src\lib\supabase.ts'

foreach ($path in @($appPath,$cssPath,$supabasePath)) {
    if (-not (Test-Path -LiteralPath $path)) {
        throw "Required file not found: $path"
    }
}

function Write-Utf8NoBom {
    param([string]$Path,[string]$Content)
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path,$Content,$utf8)
}

function Backup-Once {
    param([string]$Path)
    $backup = "$Path.bak-milestones-profile-v1"
    if (-not (Test-Path -LiteralPath $backup)) {
        Copy-Item -LiteralPath $Path -Destination $backup
        Write-Host "Backup created: $backup"
    }
}

function Replace-One {
    param(
        [string]$Content,
        [string]$Pattern,
        [string]$Replacement,
        [string]$Label
    )

    $regex = [regex]::new($Pattern,[System.Text.RegularExpressions.RegexOptions]::Singleline)
    $count = $regex.Matches($Content).Count
    if ($count -ne 1) {
        throw "Expected exactly 1 match for '$Label', found $count. No files were changed."
    }
    return $regex.Replace($Content,$Replacement,1)
}

$app = Get-Content -LiteralPath $appPath -Raw -Encoding UTF8
$css = Get-Content -LiteralPath $cssPath -Raw -Encoding UTF8
$sup = Get-Content -LiteralPath $supabasePath -Raw -Encoding UTF8

# -----------------------------------------------------------------------------
# Validate all major anchors before writing anything.
# -----------------------------------------------------------------------------
$anchors = @{
    'App.tsx Leaderboard component' = ($app -match 'function Leaderboard\(\{data,userId,refresh\}')
    'App.tsx buyReward helper'      = ($app -match 'async function buyReward\(reward:Reward\)')
    'App.tsx equip helper'          = ($app -match 'async function equip\(reward:Reward\)')
    'App.tsx reward catalog'        = ($app -match 'const EXTRA_REWARDS: Reward\[\]')
    'App.tsx AvatarLeaderboardRow'  = ($app -match 'type AvatarLeaderboardRow = LeaderboardRow &')
    'supabase Profile type'         = ($sup -match 'export type Profile = \{')
    'supabase fetchLeaderboard'     = ($sup -match 'export async function fetchLeaderboard\(\)')
    'supabase getCurrentProfile'    = ($sup -match 'export async function getCurrentProfile\(\)')
}

foreach ($item in $anchors.GetEnumerator()) {
    if (-not $item.Value) {
        throw "Could not find $($item.Key). No files were changed."
    }
}

# -----------------------------------------------------------------------------
# 1. Add milestone definitions + public-frame helpers.
# -----------------------------------------------------------------------------
$milestoneMarker = 'const LEADERBOARD_MILESTONES: LeaderboardMilestone[] = ['

if (-not $app.Contains($milestoneMarker)) {
    $milestoneBlock = @'

type LeaderboardMilestone = {
  id: string;
  points: number;
  label: string;
  title: string;
  unlock: string;
  description: string;
};

const LEADERBOARD_MILESTONES: LeaderboardMilestone[] = [
  {
    id: 'one-k',
    points: 1000,
    label: '1K',
    title: 'Verified',
    unlock: 'Verified profile mark',
    description: 'Your first major leaderboard milestone is now visible on your public profile.',
  },
  {
    id: 'one-five-k',
    points: 1500,
    label: '1.5K',
    title: 'Focused',
    unlock: 'Signature profile title',
    description: 'A signature title appears on your public profile to mark the milestone.',
  },
  {
    id: 'two-five-k',
    points: 2500,
    label: '2.5K',
    title: 'Locked In',
    unlock: 'Public profile aura',
    description: 'Your public profile gains a special aura that marks the 2.5K tier.',
  },
  {
    id: 'five-k',
    points: 5000,
    label: '5K',
    title: 'Elite',
    unlock: 'Elite prestige treatment',
    description: 'The Elite tier adds a stronger prestige treatment to your public profile.',
  },
  {
    id: 'ten-k',
    points: 10000,
    label: '10K',
    title: 'Legend',
    unlock: 'Legendary profile mark',
    description: 'A rare legendary mark for members who reach 10,000 leaderboard points.',
  },
];

function leaderboardMilestoneFor(points: number): LeaderboardMilestone | null {
  let reached: LeaderboardMilestone | null = null;
  for (const milestone of LEADERBOARD_MILESTONES) {
    if (points >= milestone.points) reached = milestone;
    else break;
  }
  return reached;
}

function nextLeaderboardMilestoneFor(points: number): LeaderboardMilestone | null {
  return LEADERBOARD_MILESTONES.find(milestone => points < milestone.points) ?? null;
}

function publicProfileFrameClass(frameId?: string | null): string {
  const clean = (frameId || 'frame:classic').replace(/^frame:/, '').replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
  return `profile-frame-${clean || 'classic'}`;
}

function publicProfileFrameName(frameId?: string | null): string {
  switch (frameId) {
    case 'frame:neon': return 'Neon Frame';
    case 'frame:gold': return 'Gold Frame';
    case 'frame:prism': return 'Prism Frame';
    case 'frame:aurora': return 'Aurora Frame';
    case 'frame:ember': return 'Ember Frame';
    case 'frame:cyber': return 'Cyber Frame';
    default: return 'Classic Frame';
  }
}
'@

    $pattern = '(?m)^const categories: Category\[\] = \['
    $categoryMatch = [regex]::Match($app,$pattern,[System.Text.RegularExpressions.RegexOptions]::Multiline)
    if (-not $categoryMatch.Success) { throw 'Could not locate categories declaration. No files were changed.' }
    $app = Replace-One $app $pattern ($milestoneBlock + "`r`n`r`n" + $categoryMatch.Value) 'milestone definitions insertion'
}

# -----------------------------------------------------------------------------
# 2. Extend public leaderboard row with equipped frame.
# -----------------------------------------------------------------------------
$app = Replace-One $app `
    '(?s)type AvatarLeaderboardRow = LeaderboardRow & \{\s*avatar_url\?: string \| null;\s*created_at\?: string \| null;\s*\};' `
    @'
type AvatarLeaderboardRow = LeaderboardRow & {
  avatar_url?: string | null;
  created_at?: string | null;
  equipped_frame?: string | null;
};
'@ `
    'AvatarLeaderboardRow equipped frame'

# -----------------------------------------------------------------------------
# 3. Expand the Coin shop with more public profile frames.
# -----------------------------------------------------------------------------
if (-not $app.Contains("{ id: 'frame:aurora'")) {
    $oldFrame = "  { id: 'frame:prism', name: 'Prism Frame', description: 'Color-shifting frame with a soft spectrum glow.', price: 900, kind: 'frame', accent: '#c084fc' },"
    $newFrames = @"
  { id: 'frame:prism', name: 'Prism Frame', description: 'Color-shifting frame with a soft spectrum glow.', price: 900, kind: 'frame', accent: '#c084fc' },
  { id: 'frame:aurora', name: 'Aurora Frame', description: 'A soft shifting edge inspired by northern-light colours.', price: 650, kind: 'frame', accent: '#60a5fa' },
  { id: 'frame:ember', name: 'Ember Frame', description: 'A warm ember edge that makes your public identity stand out.', price: 800, kind: 'frame', accent: '#f97316' },
  { id: 'frame:cyber', name: 'Cyber Frame', description: 'A sharp electric profile edge for a more futuristic look.', price: 1100, kind: 'frame', accent: '#22d3ee' },
"@
    $app = Replace-One $app ([regex]::Escape($oldFrame)) ($newFrames.TrimEnd()) 'profile-frame reward expansion'
}

# -----------------------------------------------------------------------------
# 4. Sync equipped profile frames to the public profile row.
# -----------------------------------------------------------------------------
if (-not $app.Contains('updateProfileEquippedFrame')) {
    $importAnchor = '  updateProfileDisplayName,\r?\n'
    $app = Replace-One $app $importAnchor "  updateProfileDisplayName,`r`n  updateProfileEquippedFrame,`r`n" 'profile frame Supabase import'
}

$oldEquip = 'async function equip\(reward:Reward\)\{\s*if\(!data\)return;\s*try\{.*?\}catch\(error\)\{.*?\}\s*\}'
$newEquip = @'
async function equip(reward:Reward){
    if(!data)return;
    try{
      const next=await equipReward(reward.id);
      setData(next);

      if(reward.kind==='frame' && user && supabase && isOnline){
        try{
          await updateProfileEquippedFrame(reward.id);
        }catch(syncError){
          console.warn('Could not sync equipped profile frame:',syncError);
          setNotice(`${reward.name} equipped here, but the public profile could not be synced yet.`);
          return;
        }
      }

      setNotice(`${reward.name} equipped.`);
    }catch(error){
      setNotice(error instanceof Error?error.message:'Could not equip that reward.');
    }
  }
'@
$app = Replace-One $app $oldEquip $newEquip 'equip reward helper'

# Sync the currently equipped frame once when the signed-in account is online.
if (-not $app.Contains("'public profile frame bootstrap'")) {
    $syncEffect = @'
  useEffect(()=>{
    if(!user||!data||!supabase||!isOnline)return;
    const frame=data.settings.equippedFrame;
    if(!frame||!frame.startsWith('frame:'))return;
    void updateProfileEquippedFrame(frame).catch(error=>{
      console.warn('Public profile frame bootstrap sync failed:',error);
    });
  },[user?.id,data?.settings.equippedFrame,isOnline]); // public profile frame bootstrap

'@

    $anchor = [regex]::Escape($newEquip.TrimEnd())
    $app = Replace-One $app $anchor ($newEquip.TrimEnd() + "`r`n`r`n" + $syncEffect) 'public profile frame bootstrap effect'
}

# -----------------------------------------------------------------------------
# 5. Replace Leaderboard component with milestone-aware public profiles.
# -----------------------------------------------------------------------------
$leaderboardPattern = 'function Leaderboard\(\{data,userId,refresh\}:\{data:LeaderboardRow\[\];userId:string;refresh:\(\)=>Promise<void>\}\)\{.*?\n\}\r?\n\r?\nfunction AvatarPicker'

$newLeaderboard = @'
function Leaderboard({data,userId,refresh}:{data:LeaderboardRow[];userId:string;refresh:()=>Promise<void>}){
  const rows=data as AvatarLeaderboardRow[];
  const meIndex=rows.findIndex(row=>row.user_id===userId);
  const me=meIndex>=0?rows[meIndex]:undefined;
  const topThree=rows.slice(0,3);
  const visibleRows=rows.slice(0,25);
  if(me&&meIndex>=25)visibleRows.push(me);

  const [profile,setProfile]=useState<{row:AvatarLeaderboardRow;rank:number}|null>(null);

  const openProfile=(row:AvatarLeaderboardRow)=>{
    setProfile({row,rank:rows.findIndex(item=>item.user_id===row.user_id)+1});
  };

  useEffect(()=>{
    if(!profile)return;
    const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')setProfile(null);};
    window.addEventListener('keydown',onKey);
    return()=>window.removeEventListener('keydown',onKey);
  },[profile]);

  const memberSince=profile?.row.created_at
    ? new Date(profile.row.created_at).toLocaleDateString(undefined,{month:'long',year:'numeric'})
    : 'Member';
  const myMilestone=me?leaderboardMilestoneFor(me.total_points):null;
  const myNextMilestone=me?nextLeaderboardMilestoneFor(me.total_points):LEADERBOARD_MILESTONES[0];
  const profileMilestone=profile?leaderboardMilestoneFor(profile.row.total_points):null;
  const profileNextMilestone=profile?nextLeaderboardMilestoneFor(profile.row.total_points):null;
  const profileProgressStart=profileMilestone?.points ?? 0;
  const profileProgressEnd=profileNextMilestone?.points ?? profileProgressStart;
  const profileProgress=profileNextMilestone
    ? Math.min(100,Math.max(0,((profile!.row.total_points-profileProgressStart)/(profileProgressEnd-profileProgressStart))*100))
    : 100;

  const unlockedMilestones=profile
    ? LEADERBOARD_MILESTONES.filter(item=>profile.row.total_points>=item.points)
    : [];

  return <div className="leaderboard-v2">
    <section className="leaderboard-hero panel" data-onboarding-target="leaderboard">
      <div>
        <span className="section-label">LEADERBOARD</span>
        <h2>Progress is better with people around you.</h2>
        <p>Leaderboard Points unlock permanent public prestige. Balance Coins stay separate, so no one can buy their rank.</p>
      </div>
      <div className="leaderboard-me leaderboard-me-progress">
        <span>Your rank</span>
        <strong>{me?'#'+(meIndex+1):'—'}</strong>
        <small>{me?formatPoints(me.total_points)+' points':'No rank yet'}</small>
        {myMilestone&&<em className={`leader-milestone-chip milestone-${myMilestone.id}`}>{myMilestone.label} · {myMilestone.title}</em>}
        {!myMilestone&&myNextMilestone&&<em className="leader-milestone-chip muted">Next: {myNextMilestone.label}</em>}
      </div>
    </section>

    {me&&<section className="leader-milestone-track panel">
      <div className="leader-milestone-track-copy">
        <div>
          <span className="section-label">MILESTONE TRACK</span>
          <h3>{myMilestone?myMilestone.title:'Your first public milestone is ahead.'}</h3>
          <p>{myMilestone?myMilestone.description:`Reach ${formatPoints(LEADERBOARD_MILESTONES[0].points)} leaderboard points to unlock your first public prestige mark.`}</p>
        </div>
        <strong>{myNextMilestone?`${formatPoints(Math.max(0,myNextMilestone.points-me.total_points))} points to ${myNextMilestone.label}`:'All milestone tiers unlocked'}</strong>
      </div>
      <div className="leader-milestone-progress" aria-label="Leaderboard milestone progress">
        <span style={{width:`${myNextMilestone?Math.min(100,Math.max(0,(Math.max(0,me.total_points-(myMilestone?.points??0))/((myNextMilestone.points-(myMilestone?.points??0))))*100)):100}%`}}/>
      </div>
    </section>}

    <section className="leaderboard-podium panel">
      <div className="podium-grid">
        {topThree.map((row,index)=>{
          const milestone=leaderboardMilestoneFor(row.total_points);
          return <button type="button" className={'podium-card place-'+(index+1)} key={row.user_id} onClick={()=>openProfile(row)} aria-label={'View '+row.display_name+' public profile'}>
            <span className={'podium-medal medal-'+(index+1)} aria-label={(index===0?'Gold':index===1?'Silver':'Bronze')+' medal'}>{index===0?'🥇':index===1?'🥈':'🥉'}</span>
            <span className="podium-place">#{index+1}</span>
            <span className={`leader-avatar large ${milestone?`milestone-avatar milestone-${milestone.id}`:''}`}><AvatarImage url={row.avatar_url} name={row.display_name} className="leader-avatar-image"/></span>
            <strong>{row.display_name}</strong>
            {milestone&&<em className={`leader-milestone-chip milestone-${milestone.id}`}>{milestone.label} · {milestone.title}</em>}
            <small>{formatPoints(row.total_points)} pts</small>
          </button>;
        })}
      </div>
    </section>

    <section className="panel leader-main-v2">
      <div className="panel-head">
        <div><span className="section-label">GLOBAL</span><h3>People building better habits</h3></div>
        <button className="ghost-btn small" onClick={()=>void refresh()}>Refresh</button>
      </div>
      {rows.length
        ? visibleRows.map(row=>{
            const milestone=leaderboardMilestoneFor(row.total_points);
            return <button type="button" className={'leader-row-v2 '+(row.user_id===userId?'me':'')} key={row.user_id} onClick={()=>openProfile(row)} aria-label={'View '+row.display_name+' public profile'}>
              <span className="rank-badge">{String(rows.findIndex(item=>item.user_id===row.user_id)+1).padStart(2,'0')}</span>
              <AvatarImage url={row.avatar_url} name={row.display_name} className={`leader-avatar ${milestone?`milestone-avatar milestone-${milestone.id}`:''}`}/>
              <div className="leader-copy"><strong>{row.display_name}</strong><small>{row.user_id===userId?'You':'Liba Bilancia member'}</small></div>
              <div className="leader-row-score"><b>{formatPoints(row.total_points)}</b>{milestone&&<em className={`leader-milestone-chip compact milestone-${milestone.id}`}>{milestone.label}</em>}</div>
            </button>;
          })
        : <div className="empty">No leaderboard rows yet.</div>}
    </section>

    {profile&&<div className="leader-profile-backdrop" role="presentation" onClick={()=>setProfile(null)}>
      <section className={`leader-profile-card panel ${profileMilestone?`profile-tier-${profileMilestone.id}`:''}`} role="dialog" aria-modal="true" aria-labelledby="leader-profile-title" onClick={event=>event.stopPropagation()}>
        <button type="button" className="close-dialog-dismiss leader-profile-close" onClick={()=>setProfile(null)} aria-label="Close profile">×</button>
        <div className="leader-profile-top">
          <div className={`leader-profile-avatar ${profileMilestone?`milestone-avatar milestone-${profileMilestone.id}`:''} ${publicProfileFrameClass(profile.row.equipped_frame)}`}>
            <AvatarImage url={profile.row.avatar_url} name={profile.row.display_name} className="leader-profile-avatar-image"/>
          </div>
          <div>
            <span className="section-label">PUBLIC PROFILE</span>
            <h3 id="leader-profile-title">{profile.row.display_name}</h3>
            <strong className="leader-profile-title">{profileMilestone?.title??'Rising'}</strong>
            <small>Member since {memberSince}</small>
          </div>
        </div>

        {profileMilestone&&<div className={`leader-profile-tier-badge milestone-${profileMilestone.id}`}>
          <span>{profileMilestone.label}</span>
          <div><strong>{profileMilestone.title}</strong><small>{profileMilestone.unlock}</small></div>
        </div>}

        <div className="leader-profile-stats">
          <div><span>GLOBAL RANK</span><strong>#{profile.rank}</strong></div>
          <div><span>PROGRESS POINTS</span><strong>{formatPoints(profile.row.total_points)}</strong></div>
        </div>

        <section className="leader-profile-unlocks">
          <div className="panel-head"><div><span className="section-label">UNLOCKED PRESTIGE</span><h4>What this member has earned</h4></div></div>
          <div className="leader-unlock-grid">
            {unlockedMilestones.map(item=><article key={item.id} className={`leader-unlock-item milestone-${item.id}`}><span>{item.label}</span><div><strong>{item.title}</strong><small>{item.unlock}</small></div></article>)}
            {!unlockedMilestones.length&&<div className="leader-unlock-empty">The first milestone unlocks at 1,000 leaderboard points.</div>}
          </div>
        </section>

        <section className="leader-profile-frame-card">
          <span className="section-label">PUBLIC PROFILE STYLE</span>
          <div><strong>{publicProfileFrameName(profile.row.equipped_frame)}</strong><small>Purchased with Balance Coins and visible to other members.</small></div>
        </section>

        {profileNextMilestone&&<section className="leader-profile-next">
          <div><span className="section-label">NEXT MILESTONE</span><strong>{profileNextMilestone.label} · {profileNextMilestone.title}</strong><small>{profileNextMilestone.points-profile.row.total_points>0?`${formatPoints(Math.max(0,profileNextMilestone.points-profile.row.total_points))} points remaining`:'Unlocked'}</small></div>
          <div className="leader-profile-next-bar"><span style={{width:`${profileProgress}%`}}/></div>
        </section>}

        <p className="leader-profile-note">Public leaderboard information only. Private account details and journal entries stay private.</p>
      </section>
    </div>}
  </div>;
}

function AvatarPicker
'@

$app = Replace-One $app $leaderboardPattern $newLeaderboard 'milestone-aware Leaderboard component'

# -----------------------------------------------------------------------------
# 6. Supabase: store and publish equipped frame.
# -----------------------------------------------------------------------------
if (-not $sup.Contains('equipped_frame?: string | null;')) {
    $sup = Replace-One $sup `
        '(?s)(export type Profile = \{.*?avatar_url\?: string \| null;)' `
        '$1`r`n  equipped_frame?: string | null;' `
        'Profile equipped_frame field'
}

$sup = $sup.Replace(
    "select('id, username, display_name, points, streak, created_at, updated_at, avatar_path')",
    "select('id, username, display_name, points, streak, created_at, updated_at, avatar_path, equipped_frame')"
)

$sup = $sup.Replace(
    "select('user_id:id, display_name, total_points:points, created_at, avatar_path')",
    "select('user_id:id, display_name, total_points:points, created_at, avatar_path, equipped_frame')"
)

if (-not $sup.Contains('export async function updateProfileEquippedFrame')) {
    $frameHelper = @'

export async function updateProfileEquippedFrame(frameId: string) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const clean = frameId.trim();
  if (!/^frame:[a-z0-9_-]+$/i.test(clean)) throw new Error('Invalid profile frame.');

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('You are not signed in.');

  const { error } = await supabase
    .from('profiles')
    .update({ equipped_frame: clean, updated_at: new Date().toISOString() })
    .eq('id', auth.user.id);

  if (error) throw error;
}
'@

    $fetchAnchor = 'export async function fetchLeaderboard\(\)\{'
    $sup = Replace-One $sup $fetchAnchor ($frameHelper.TrimEnd() + "`r`n`r`nexport async function fetchLeaderboard(){") 'equipped frame helper'
}

# -----------------------------------------------------------------------------
# 7. Public-profile / milestone CSS.
# -----------------------------------------------------------------------------
$cssMarker = '/* Liba Bilancia — leaderboard milestones + public frames v1 */'
if (-not $css.Contains($cssMarker)) {
    $css += @'

/* Liba Bilancia — leaderboard milestones + public frames v1 */

.leaderboard-me-progress{min-width:180px}
.leader-milestone-chip{
  display:inline-flex!important;
  align-items:center!important;
  justify-content:center!important;
  width:max-content!important;
  max-width:100%!important;
  margin-top:6px!important;
  padding:4px 7px!important;
  border:1px solid color-mix(in srgb,var(--accent) 34%,var(--line))!important;
  border-radius:999px!important;
  background:color-mix(in srgb,var(--accent) 9%,var(--panel2))!important;
  color:var(--text)!important;
  font-size:8px!important;
  font-weight:900!important;
  letter-spacing:.08em!important;
  text-transform:uppercase!important;
}
.leader-milestone-chip.compact{margin-top:0!important;padding:3px 6px!important;font-size:7px!important}
.leader-milestone-chip.muted{opacity:.72!important}

.leader-milestone-track{
  display:flex!important;
  flex-direction:column!important;
  gap:12px!important;
  padding:17px!important;
}
.leader-milestone-track-copy{display:flex!important;align-items:flex-end!important;justify-content:space-between!important;gap:18px!important}
.leader-milestone-track-copy h3{margin:5px 0 4px!important;color:var(--text)!important;font-size:16px!important}
.leader-milestone-track-copy p{margin:0!important;color:var(--muted)!important;max-width:700px!important;line-height:1.5!important}
.leader-milestone-track-copy>strong{font-size:11px!important;color:var(--accent)!important;white-space:nowrap!important}
.leader-milestone-progress,.leader-profile-next-bar{
  width:100%!important;
  height:8px!important;
  overflow:hidden!important;
  border:1px solid var(--line)!important;
  border-radius:999px!important;
  background:var(--panel2)!important;
}
.leader-milestone-progress span,.leader-profile-next-bar span{display:block!important;height:100%!important;border-radius:inherit!important;background:linear-gradient(90deg,var(--accent),var(--accent2))!important;box-shadow:0 0 20px color-mix(in srgb,var(--accent) 45%,transparent)!important}

.leader-row-score{display:flex!important;align-items:center!important;justify-content:flex-end!important;gap:7px!important}
.leader-profile-title{display:block!important;margin:4px 0 2px!important;color:var(--accent)!important;font-size:11px!important;letter-spacing:.05em!important}
.leader-profile-tier-badge{
  display:flex!important;
  align-items:center!important;
  gap:12px!important;
  margin-top:18px!important;
  padding:12px!important;
  border:1px solid color-mix(in srgb,var(--accent) 28%,var(--line))!important;
  border-radius:13px!important;
  background:linear-gradient(135deg,color-mix(in srgb,var(--accent) 12%,var(--panel2)),var(--panel2))!important;
}
.leader-profile-tier-badge>span{width:46px!important;height:46px!important;display:grid!important;place-items:center!important;border-radius:12px!important;background:var(--accent)!important;color:#071019!important;font-size:10px!important;font-weight:950!important;letter-spacing:.04em!important}
.leader-profile-tier-badge strong,.leader-profile-tier-badge small{display:block!important}.leader-profile-tier-badge strong{font-size:12px!important}.leader-profile-tier-badge small{margin-top:2px!important;color:var(--muted)!important;font-size:9px!important}

.leader-profile-unlocks{margin-top:18px!important}
.leader-profile-unlocks h4{margin:5px 0 0!important;font-size:13px!important;color:var(--text)!important}
.leader-unlock-grid{display:grid!important;grid-template-columns:1fr 1fr!important;gap:8px!important;margin-top:10px!important}
.leader-unlock-item{display:flex!important;align-items:center!important;gap:9px!important;padding:10px!important;border:1px solid var(--line)!important;border-radius:11px!important;background:var(--panel2)!important}
.leader-unlock-item>span{display:grid!important;place-items:center!important;width:32px!important;height:32px!important;flex:0 0 32px!important;border-radius:9px!important;background:var(--accent)!important;color:#071019!important;font-size:8px!important;font-weight:950!important}
.leader-unlock-item strong,.leader-unlock-item small{display:block!important}.leader-unlock-item strong{font-size:10px!important}.leader-unlock-item small{margin-top:2px!important;color:var(--muted)!important;font-size:8px!important;line-height:1.35!important}
.leader-unlock-empty{grid-column:1/-1!important;padding:11px!important;border:1px dashed var(--line)!important;border-radius:10px!important;color:var(--muted)!important;font-size:9px!important;text-align:center!important}

.leader-profile-frame-card{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:12px!important;margin-top:18px!important;padding:12px!important;border:1px solid var(--line)!important;border-radius:12px!important;background:var(--panel2)!important}
.leader-profile-frame-card strong,.leader-profile-frame-card small{display:block!important}.leader-profile-frame-card strong{margin-top:4px!important;font-size:11px!important}.leader-profile-frame-card small{margin-top:2px!important;color:var(--muted)!important;font-size:8px!important}

.leader-profile-next{margin-top:18px!important;padding:12px!important;border:1px solid var(--line)!important;border-radius:12px!important;background:var(--panel2)!important}
.leader-profile-next strong,.leader-profile-next small{display:block!important}.leader-profile-next strong{margin-top:4px!important;font-size:11px!important}.leader-profile-next small{margin-top:2px!important;color:var(--muted)!important;font-size:8px!important}.leader-profile-next-bar{margin-top:9px!important}

/* Milestone aura tiers. */
.milestone-avatar{position:relative!important}
.milestone-avatar::after{content:'';position:absolute;inset:-3px;border-radius:inherit;pointer-events:none!important}
.milestone-one-k::after{box-shadow:0 0 0 1px color-mix(in srgb,var(--accent) 46%,transparent)}
.milestone-one-five-k::after{box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 56%,transparent),0 0 16px color-mix(in srgb,var(--accent) 22%,transparent)}
.milestone-two-five-k::after{box-shadow:0 0 0 2px var(--accent),0 0 28px color-mix(in srgb,var(--accent) 52%,transparent)}
.milestone-five-k::after{box-shadow:0 0 0 3px var(--accent),0 0 36px color-mix(in srgb,var(--accent) 66%,transparent)}
.milestone-ten-k::after{box-shadow:0 0 0 3px var(--accent),0 0 42px color-mix(in srgb,var(--accent) 82%,transparent)}

/* Coin-bought public profile frames. */
.leader-profile-avatar.profile-frame-classic{box-shadow:0 0 0 2px var(--line)!important}
.leader-profile-avatar.profile-frame-neon{box-shadow:0 0 0 3px #22d3ee,0 0 26px rgba(34,211,238,.52)!important}
.leader-profile-avatar.profile-frame-gold{box-shadow:0 0 0 3px #facc15,0 0 26px rgba(250,204,21,.46)!important}
.leader-profile-avatar.profile-frame-prism{box-shadow:0 0 0 3px #c084fc,0 0 28px rgba(192,132,252,.48)!important}
.leader-profile-avatar.profile-frame-aurora{box-shadow:0 0 0 3px #60a5fa,0 0 28px rgba(96,165,250,.48)!important}
.leader-profile-avatar.profile-frame-ember{box-shadow:0 0 0 3px #f97316,0 0 28px rgba(249,115,22,.46)!important}
.leader-profile-avatar.profile-frame-cyber{box-shadow:0 0 0 3px #22d3ee,0 0 32px rgba(34,211,238,.46),inset 0 0 0 1px rgba(255,255,255,.18)!important}

.leader-profile-avatar-image{width:100%!important;height:100%!important;display:block!important;overflow:hidden!important;object-fit:cover!important;border-radius:inherit!important}
.leader-avatar-image{width:100%!important;height:100%!important;display:block!important;object-fit:cover!important;border-radius:inherit!important}

@media (max-width:720px){
  .leader-milestone-track-copy{align-items:flex-start!important;flex-direction:column!important}
  .leader-milestone-track-copy>strong{white-space:normal!important}
  .leader-unlock-grid{grid-template-columns:1fr!important}
}
'@
}

# -----------------------------------------------------------------------------
# 8. Back up only after all transformations validate, then write atomically.
# -----------------------------------------------------------------------------
Backup-Once $appPath
Backup-Once $cssPath
Backup-Once $supabasePath

Write-Utf8NoBom $appPath $app
Write-Utf8NoBom $cssPath $css
Write-Utf8NoBom $supabasePath $sup

Write-Host ''
Write-Host '========================================================='
Write-Host 'Liba Bilancia milestone + public profile upgrade applied.'
Write-Host '========================================================='
Write-Host ''
Write-Host 'Added:'
Write-Host '  - 1K Verified milestone'
Write-Host '  - 1.5K Focused title milestone'
Write-Host '  - 2.5K Locked In profile aura'
Write-Host '  - 5K Elite prestige milestone'
Write-Host '  - 10K Legend milestone'
Write-Host '  - Public milestone progress on leaderboard'
Write-Host '  - Public profile milestone unlock history'
Write-Host '  - Public Balance Coin profile-frame syncing'
Write-Host '  - Aurora / Ember / Cyber profile frames in the Coin shop'
Write-Host ''
Write-Host 'IMPORTANT: Run the supplied Supabase SQL migration before testing public frame sync.'
Write-Host ''
