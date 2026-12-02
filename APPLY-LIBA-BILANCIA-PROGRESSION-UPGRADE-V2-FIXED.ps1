$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$appPath = Join-Path $root "src\App.tsx"
$supabasePath = Join-Path $root "src\lib\supabase.ts"
$cssPath = Join-Path $root "src\app.css"

if (-not (Test-Path $appPath)) { throw "Could not find $appPath" }
if (-not (Test-Path $supabasePath)) { throw "Could not find $supabasePath" }
if (-not (Test-Path $cssPath)) { throw "Could not find $cssPath" }

function Save-Utf8NoBom([string]$Path,[string]$Content) {
  $enc = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($Path,$Content,$enc)
}

function Backup-Once([string]$Path) {
  $backup = "$Path.bak-milestones-profile-v2"
  if (-not (Test-Path $backup)) { Copy-Item -LiteralPath $Path -Destination $backup }
}

function Replace-Exactly([string]$Text,[string]$Old,[string]$New,[string]$Label) {
  $count = ([regex]::Matches($Text,[regex]::Escape($Old))).Count
  if ($count -ne 1) { throw "Expected exactly 1 match for '$Label', found $count. No files were changed." }
  return $Text.Replace($Old,$New)
}

function Replace-RegexOnce([string]$Text,[string]$Pattern,[string]$New,[string]$Label) {
  $regex = New-Object System.Text.RegularExpressions.Regex($Pattern,[System.Text.RegularExpressions.RegexOptions]::Singleline)
  $count = $regex.Matches($Text).Count
  if ($count -ne 1) { throw "Expected exactly 1 match for '$Label', found $count. No files were changed." }
  return $regex.Replace($Text,$New,1)
}

$app = [System.IO.File]::ReadAllText($appPath)
$supabase = [System.IO.File]::ReadAllText($supabasePath)
$css = [System.IO.File]::ReadAllText($cssPath)

$appOriginal = $app
$supabaseOriginal = $supabase
$cssOriginal = $css

# ------------------------------------------------------------
# 1. Derived leaderboard milestone definitions.
# ------------------------------------------------------------
$milestoneMarker = "const PROFILE_MILESTONES:"
if (-not $app.Contains($milestoneMarker)) {
  $old = @'
const categories: Category[] = ['Productive', 'Distracting', 'Communication', 'Media', 'Neutral'];
'@
  $new = @'
type ProfileMilestone = {
  points: number;
  id: string;
  label: string;
  title: string;
  description: string;
  tone: 'silver' | 'cyan' | 'violet' | 'gold' | 'legend';
};

const PROFILE_MILESTONES: ProfileMilestone[] = [
  { points: 1000, id: 'verified', label: 'Verified', title: 'Verified', description: 'Reached 1,000 leaderboard points.', tone: 'silver' },
  { points: 1500, id: 'focused', label: 'Focused', title: 'Focused', description: 'Reached 1,500 leaderboard points.', tone: 'cyan' },
  { points: 2500, id: 'locked-in', label: 'Locked In', title: 'Locked In', description: 'Unlocked the 2.5K profile aura.', tone: 'violet' },
  { points: 5000, id: 'elite', label: 'Elite', title: 'Elite', description: 'Reached 5,000 leaderboard points.', tone: 'gold' },
  { points: 10000, id: 'legend', label: 'Legend', title: 'Legend', description: 'Reached 10,000 leaderboard points.', tone: 'legend' },
];

function getProfileMilestones(points: number): ProfileMilestone[] {
  return PROFILE_MILESTONES.filter(item => points >= item.points);
}

function getCurrentProfileMilestone(points: number): ProfileMilestone | null {
  const unlocked = getProfileMilestones(points);
  return unlocked[unlocked.length - 1] ?? null;
}

function getNextProfileMilestone(points: number): ProfileMilestone | null {
  return PROFILE_MILESTONES.find(item => points < item.points) ?? null;
}

function profileProgressLabel(points: number): string {
  const next = getNextProfileMilestone(points);
  if (!next) return 'All profile milestones unlocked';
  return `${formatPoints(next.points - points)} points to ${next.label}`;
}

const categories: Category[] = ['Productive', 'Distracting', 'Communication', 'Media', 'Neutral'];
'@
  $app = Replace-Exactly $app $old $new "milestone definitions"
}

# ------------------------------------------------------------
# 2. Store the public equipped frame on leaderboard rows.
# ------------------------------------------------------------
$old = @'
type AvatarLeaderboardRow = LeaderboardRow & {
  avatar_url?: string | null;
  created_at?: string | null;
};
'@
$new = @'
type AvatarLeaderboardRow = LeaderboardRow & {
  avatar_url?: string | null;
  created_at?: string | null;
  equipped_frame?: string | null;
};
'@
$app = Replace-Exactly $app $old $new "leaderboard row frame field"

# ------------------------------------------------------------
# 3. Make AvatarImage expose the public frame.
# ------------------------------------------------------------
$old = @'
function AvatarImage({url,name,className}:{url?:string|null;name:string;className:string}){
  return <div className={className}>{url?<img src={url} alt=""/>:name.slice(0,1).toUpperCase()}</div>;
}
'@
$new = @'
function AvatarImage({url,name,className,frame}:{url?:string|null;name:string;className:string;frame?:string|null}){
  return <div className={className} data-profile-frame={frame || 'frame:classic'}>{url?<img src={url} alt=""/>:name.slice(0,1).toUpperCase()}</div>;
}
'@
$app = Replace-Exactly $app $old $new "public avatar frame renderer"

# ------------------------------------------------------------
# 4. Pass the public frame into every leaderboard avatar.
# ------------------------------------------------------------
$replacements = @(
  @{
    Old='<AvatarImage url={row.avatar_url} name={row.display_name} className="leader-avatar large"/>'
    New='<AvatarImage url={row.avatar_url} name={row.display_name} className="leader-avatar large" frame={row.equipped_frame}/>'
    Label='podium avatar frame'
  },
  @{
    Old='<AvatarImage url={row.avatar_url} name={row.display_name} className="leader-avatar"/>'
    New='<AvatarImage url={row.avatar_url} name={row.display_name} className="leader-avatar" frame={row.equipped_frame}/>'
    Label='leaderboard row frame'
  },
  @{
    Old='<AvatarImage url={profile.row.avatar_url} name={profile.row.display_name} className="leader-profile-avatar"/>'
    New='<AvatarImage url={profile.row.avatar_url} name={profile.row.display_name} className="leader-profile-avatar" frame={profile.row.equipped_frame}/>'
    Label='public profile frame'
  }
)
foreach ($r in $replacements) { $app = Replace-Exactly $app $r.Old $r.New $r.Label }

# ------------------------------------------------------------
# 5. Sync coin-purchased profile frames to Supabase.
# ------------------------------------------------------------
$old = @'
  async function equip(reward:Reward){ if(!data)return; try{setData(await equipReward(reward.id));setNotice(`${reward.name} equipped.`);}catch(error){setNotice(error instanceof Error?error.message:'Could not equip that reward.');} }
'@
$new = @'
  async function equip(reward:Reward){
    if(!data)return;
    try{
      const next = await equipReward(reward.id);
      setData(next);

      if(reward.kind === 'frame' && user && supabase && navigator.onLine){
        try{
          const { error } = await supabase
            .from('profiles')
            .update({ equipped_frame: reward.id, updated_at: new Date().toISOString() })
            .eq('id', user.id);
          if(error) throw error;
          await refreshLeaderboard();
        }catch(error){
          console.warn('Public profile frame sync failed:', error);
          setNotice(`${reward.name} equipped locally. Public profile sync will retry when online.`);
          return;
        }
      }

      setNotice(`${reward.name} equipped.`);
    }catch(error){setNotice(error instanceof Error?error.message:'Could not equip that reward.');}
  }
'@
$app = Replace-Exactly $app $old $new "frame purchase public sync"

# ------------------------------------------------------------
# 6. Replace the public profile modal with milestone-aware UI.
# ------------------------------------------------------------
$old = @'
        <div className="leader-profile-top">
          <AvatarImage url={profile.row.avatar_url} name={profile.row.display_name} className="leader-profile-avatar" frame={profile.row.equipped_frame}/>
          <div><span className="section-label">PUBLIC PROFILE</span><h3 id="leader-profile-title">{profile.row.display_name}</h3><small>Member since {memberSince}</small></div>
        </div>
        <div className="leader-profile-stats">
          <div><span>GLOBAL RANK</span><strong>#{profile.rank}</strong></div>
          <div><span>PROGRESS POINTS</span><strong>{formatPoints(profile.row.total_points)}</strong></div>
        </div>
        <p className="leader-profile-note">Public leaderboard information only. Private account details and journal entries stay private.</p>
'@
$new = @'
        {(() => {
          const points = Number(profile.row.total_points || 0);
          const currentMilestone = getCurrentProfileMilestone(points);
          const nextMilestone = getNextProfileMilestone(points);
          const unlockedMilestones = getProfileMilestones(points);
          return <>
            <div className="leader-profile-top">
              <div className={`leader-profile-avatar-wrap milestone-${currentMilestone?.id || 'none'} ${profile.row.equipped_frame && profile.row.equipped_frame !== 'frame:classic' ? 'has-profile-frame' : ''}`}>
                <AvatarImage url={profile.row.avatar_url} name={profile.row.display_name} className="leader-profile-avatar" frame={profile.row.equipped_frame}/>
                {currentMilestone && <span className={`leader-profile-milestone-dot ${currentMilestone.tone}`} title={currentMilestone.description} aria-label={currentMilestone.label}>{currentMilestone.tone === 'legend' ? '✦' : currentMilestone.tone === 'gold' ? '★' : '✧'}</span>}
              </div>
              <div>
                <span className="section-label">PUBLIC PROFILE</span>
                <h3 id="leader-profile-title">{profile.row.display_name}</h3>
                <small>Member since {memberSince}</small>
                {currentMilestone && <div className={`leader-profile-title-badge ${currentMilestone.tone}`}><strong>{currentMilestone.label}</strong><span>{currentMilestone.title}</span></div>}
              </div>
            </div>

            <div className="leader-profile-stats">
              <div><span>GLOBAL RANK</span><strong>#{profile.rank}</strong></div>
              <div><span>LEADERBOARD POINTS</span><strong>{formatPoints(points)}</strong></div>
            </div>

            <div className="leader-profile-progression">
              <div className="leader-profile-progression-head">
                <span>PROFILE PROGRESSION</span>
                <strong>{nextMilestone ? `${formatPoints(nextMilestone.points)} next` : 'Complete'}</strong>
              </div>
              <div className="leader-profile-progress-track"><span style={{width:`${nextMilestone ? Math.min(100, Math.max(0, ((points - (PROFILE_MILESTONES[PROFILE_MILESTONES.findIndex(item => item === nextMilestone) - 1]?.points || 0)) / Math.max(1, nextMilestone.points - (PROFILE_MILESTONES[PROFILE_MILESTONES.findIndex(item => item === nextMilestone) - 1]?.points || 0))) * 100)) : 100}%`}}/></div>
              <small>{profileProgressLabel(points)}</small>
            </div>

            <div className="leader-profile-unlocks">
              <div className="leader-profile-unlocks-head"><span>UNLOCKED PRESTIGE</span><small>{unlockedMilestones.length}/{PROFILE_MILESTONES.length}</small></div>
              <div className="leader-profile-unlock-list">
                {PROFILE_MILESTONES.map(item => {
                  const unlocked = points >= item.points;
                  return <span key={item.id} className={`leader-profile-unlock ${unlocked ? `unlocked ${item.tone}` : 'locked'}`}><b>{unlocked ? '✓' : '•'}</b>{item.label}<small>{formatPoints(item.points)}</small></span>;
                })}
              </div>
            </div>

            <p className="leader-profile-note">Prestige milestones come from leaderboard progress and cannot be purchased. Profile frames come from the Balance Coin shop.</p>
          </>;
        })()}
'@
$app = Replace-Exactly $app $old $new "milestone public profile card"

# ------------------------------------------------------------
# 7. Supabase leaderboard fetch includes public equipped frame.
# ------------------------------------------------------------
$old = ".select('user_id:id, display_name, total_points:points, created_at, avatar_path')"
$new = ".select('user_id:id, display_name, total_points:points, created_at, avatar_path, equipped_frame')"
$supabase = Replace-Exactly $supabase $old $new "leaderboard frame column fetch"

# ------------------------------------------------------------
# 8. Append CSS for milestone visuals and public frame variants.
# ------------------------------------------------------------
$cssMarker = '/* Liba Bilancia milestone profile progression v1 */'
if (-not $css.Contains($cssMarker)) {
  $css += @'

/* Liba Bilancia milestone profile progression v1 */
.leader-profile-avatar-wrap{position:relative;width:76px;height:76px;flex:0 0 76px;display:grid;place-items:center}
.leader-profile-avatar-wrap .leader-profile-avatar{position:relative;z-index:1;width:66px!important;height:66px!important}
.leader-profile-avatar-wrap.milestone-locked-in::before,
.leader-profile-avatar-wrap.milestone-elite::before,
.leader-profile-avatar-wrap.milestone-legend::before{content:"";position:absolute;inset:0;border-radius:22px;opacity:.95;pointer-events:none}
.leader-profile-avatar-wrap.milestone-locked-in::before{box-shadow:0 0 0 2px rgba(139,92,246,.55),0 0 28px rgba(139,92,246,.28)}
.leader-profile-avatar-wrap.milestone-elite::before{box-shadow:0 0 0 2px rgba(250,204,21,.62),0 0 34px rgba(250,204,21,.34)}
.leader-profile-avatar-wrap.milestone-legend::before{box-shadow:0 0 0 2px rgba(34,211,238,.7),0 0 18px rgba(139,92,246,.45),0 0 40px rgba(34,211,238,.24)}
.leader-profile-avatar-wrap[data-profile-frame]{}
.leader-profile-avatar[data-profile-frame="frame:neon"]{box-shadow:0 0 0 2px #22d3ee,0 0 22px rgba(34,211,238,.45)!important}
.leader-profile-avatar[data-profile-frame="frame:gold"]{box-shadow:0 0 0 2px #facc15,0 0 22px rgba(250,204,21,.4)!important}
.leader-profile-avatar[data-profile-frame="frame:prism"]{box-shadow:0 0 0 2px #c084fc,0 0 24px rgba(192,132,252,.42)!important}
.leader-profile-avatar[data-profile-frame="frame:classic"]{box-shadow:none!important}
.leader-profile-milestone-dot{position:absolute;right:-1px;bottom:-1px;z-index:3;width:23px;height:23px;border-radius:9px;display:grid;place-items:center;border:2px solid var(--panel);font-size:11px;font-weight:900;background:var(--panel2)}
.leader-profile-milestone-dot.silver{color:#d7e1ea}.leader-profile-milestone-dot.cyan{color:#22d3ee}.leader-profile-milestone-dot.violet{color:#c084fc}.leader-profile-milestone-dot.gold{color:#facc15}.leader-profile-milestone-dot.legend{color:#22d3ee}
.leader-profile-title-badge{display:inline-flex;align-items:center;gap:7px;margin-top:8px;padding:5px 9px;border-radius:9px;border:1px solid var(--line);background:var(--panel2);font-size:9px;text-transform:uppercase;letter-spacing:.12em}
.leader-profile-title-badge strong{font-size:9px}.leader-profile-title-badge span{color:var(--muted)}
.leader-profile-title-badge.silver strong{color:#d7e1ea}.leader-profile-title-badge.cyan strong{color:#22d3ee}.leader-profile-title-badge.violet strong{color:#c084fc}.leader-profile-title-badge.gold strong{color:#facc15}.leader-profile-title-badge.legend strong{color:#22d3ee}
.leader-profile-progression{margin-top:16px;padding:13px 12px;border:1px solid var(--line);border-radius:13px;background:var(--panel2)}
.leader-profile-progression-head,.leader-profile-unlocks-head{display:flex;align-items:center;justify-content:space-between;gap:10px}
.leader-profile-progression-head span,.leader-profile-unlocks-head span{font-size:9px;letter-spacing:.12em;color:var(--muted);font-weight:800}.leader-profile-progression-head strong{font-size:10px;color:var(--text)}
.leader-profile-progress-track{height:5px;border-radius:999px;background:rgba(127,145,170,.16);overflow:hidden;margin:10px 0 7px}.leader-profile-progress-track span{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--accent),var(--accent2));box-shadow:0 0 12px color-mix(in srgb,var(--accent) 40%,transparent)}
.leader-profile-progression>small{font-size:9px;color:var(--muted)}
.leader-profile-unlocks{margin-top:12px}.leader-profile-unlocks-head small{font-size:9px;color:var(--muted)}
.leader-profile-unlock-list{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;margin-top:8px}
.leader-profile-unlock{min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:8px 4px;border:1px solid var(--line);border-radius:10px;text-align:center;background:rgba(127,145,170,.05)}
.leader-profile-unlock b{font-size:10px}.leader-profile-unlock small{font-size:8px;color:var(--muted)}.leader-profile-unlock{font-size:8px;letter-spacing:.06em;text-transform:uppercase;font-weight:800}.leader-profile-unlock.locked{opacity:.34}.leader-profile-unlock.silver b{color:#d7e1ea}.leader-profile-unlock.cyan b{color:#22d3ee}.leader-profile-unlock.violet b{color:#c084fc}.leader-profile-unlock.gold b{color:#facc15}.leader-profile-unlock.legend b{color:#22d3ee}
@media (max-width:700px){.leader-profile-unlock-list{grid-template-columns:repeat(3,minmax(0,1fr))}}
'@
}

# ------------------------------------------------------------
# 9. Validate only after ALL transformations have succeeded.
# ------------------------------------------------------------
if (-not $app.Contains('PROFILE_MILESTONES')) { throw 'Milestone definitions were not added. No files were changed.' }
if (-not $app.Contains('equipped_frame?: string | null;')) { throw 'Leaderboard frame field was not added. No files were changed.' }
if (-not $app.Contains('data-profile-frame={frame ||')) { throw 'Public frame renderer was not added. No files were changed.' }
if (-not $app.Contains('UNLOCKED PRESTIGE')) { throw 'Public milestone profile UI was not added. No files were changed.' }
if (-not $supabase.Contains('equipped_frame')) { throw 'Supabase leaderboard frame field was not added. No files were changed.' }

# ------------------------------------------------------------
# 10. Create backups, then write all three files together.
# ------------------------------------------------------------
Backup-Once $appPath
Backup-Once $supabasePath
Backup-Once $cssPath

Save-Utf8NoBom $appPath $app
Save-Utf8NoBom $supabasePath $supabase
Save-Utf8NoBom $cssPath $css

Write-Host ''
Write-Host '=============================================='
Write-Host 'LIBA BILANCIA PROGRESSION PATCH APPLIED'
Write-Host '=============================================='
Write-Host 'Leaderboard milestones: 1K / 1.5K / 2.5K / 5K / 10K'
Write-Host 'Public profile prestige card: added'
Write-Host 'Public profile frame sync: added'
Write-Host 'Leaderboard frame data: added'
Write-Host 'CSS progression visuals: added'
Write-Host ''
Write-Host 'Next: run the SQL migration, then npm.cmd run build.'
Write-Host ''
