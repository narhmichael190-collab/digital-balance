$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$appPath = Join-Path $projectRoot 'src\App.tsx'
$cssPath = Join-Path $projectRoot 'src\app.css'
$supabasePath = Join-Path $projectRoot 'src\lib\supabase.ts'

foreach ($path in @($appPath,$cssPath,$supabasePath)) {
    if (!(Test-Path -LiteralPath $path)) { throw "Could not find $path. Run this from the Liba Bilancia project root." }
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$app = [System.IO.File]::ReadAllText($appPath)
$css = [System.IO.File]::ReadAllText($cssPath)
$supabase = [System.IO.File]::ReadAllText($supabasePath)

function Backup-Once([string]$Path,[string]$Suffix) {
    $backup = "$Path.$Suffix"
    if (!(Test-Path -LiteralPath $backup)) {
        Copy-Item -LiteralPath $Path -Destination $backup -Force
        Write-Host "Backup: $backup"
    }
}

function Replace-RegexOnce([string]$Text,[string]$Pattern,[string]$Replacement,[string]$Label) {
    $regex = New-Object System.Text.RegularExpressions.Regex($Pattern,[System.Text.RegularExpressions.RegexOptions]::Singleline)
    $matches = $regex.Matches($Text)
    if ($matches.Count -ne 1) { throw "Expected exactly 1 $Label, found $($matches.Count). No files were changed." }
    return $regex.Replace($Text,$Replacement,1)
}

function Replace-LiteralOnce([string]$Text,[string]$Old,[string]$New,[string]$Label) {
    $count = ([regex]::Matches($Text,[regex]::Escape($Old))).Count
    if ($count -ne 1) { throw "Expected exactly 1 $Label, found $count. No files were changed." }
    return $Text.Replace($Old,$New)
}

function Save-Utf8NoBom([string]$Path,[string]$Content) {
    [System.IO.File]::WriteAllText($Path,$Content,$utf8NoBom)
}

Write-Host '=============================================='
Write-Host 'LIBA BILANCIA V1.7.7 UX POLISH V10'
Write-Host '=============================================='

# ------------------------------------------------------------
# 1. Top-bar leaderboard points chip.
# ------------------------------------------------------------
$pointsChip = @'
<div className="leaderboard-points-pill" title="Your leaderboard points" aria-label={`Leaderboard points: ${formatPoints(Number(leaderboard.find(row=>row.user_id===user?.id)?.total_points??0))}`}><span className="leaderboard-points-icon" aria-hidden="true">*</span><span className="leaderboard-points-copy"><strong>{formatPoints(Number(leaderboard.find(row=>row.user_id===user?.id)?.total_points??0))}</strong><small>Points</small></span></div>
'@

if ($app -match 'leaderboard-points-pill') {
    $app = $app -replace 'formatPoints\(leaderboardPoints\)', 'formatPoints(Number(leaderboard.find(row=>row.user_id===user?.id)?.total_points??0))'
    Write-Host 'Top-bar leaderboard points chip: already present / normalized.'
} else {
    $balanceButtonPattern = '(?s)(<button\b[^>]*className="balance-pill"[^>]*>.*?</button>)'
    $balanceChipPattern = '(?s)(<div\b[^>]*className="balance-chip"[^>]*>.*?</div>)'
    $m1 = [regex]::Matches($app,$balanceButtonPattern)
    $m2 = [regex]::Matches($app,$balanceChipPattern)
    if ($m1.Count -eq 1) {
        $app = Replace-RegexOnce $app $balanceButtonPattern ('$1' + $pointsChip) 'top-bar leaderboard points chip'
    } elseif ($m2.Count -eq 1) {
        $app = Replace-RegexOnce $app $balanceChipPattern ('$1' + $pointsChip) 'top-bar leaderboard points chip'
    } else {
        throw 'Could not find a Balance Coins header pill/chip to place the leaderboard-points chip beside it. No files were changed.'
    }
    Write-Host 'Fixed: top-bar leaderboard points chip'
}

# ------------------------------------------------------------
# 2. Point-first exchange panel.
# ------------------------------------------------------------
$exchangeSectionPattern = '(?s)\s*<section\b[^>]*>(?:(?!</section>|<section\b).)*?LEADERBOARD EXCHANGE(?:(?!</section>|<section\b).)*?</section>'
$exchangeMatches = [regex]::Matches($app,$exchangeSectionPattern)
$exchangeSection = @'
    <section className="coin-exchange-panel panel">
      <div className="coin-exchange-copy">
        <span className="section-label">LEADERBOARD EXCHANGE</span>
        <h3>Turn Balance Coins into rank</h3>
        <p>Exchange your Balance Coins at a fixed rate of 10 coins for 1 leaderboard point.</p>
      </div>
      <div className="coin-exchange-form">
        <label className="coin-exchange-field">
          <span>Leaderboard points</span>
          <div className="coin-exchange-input-wrap"><input type="number" min="1" max="1000" step="1" value={exchangePoints} onChange={e=>setExchangePoints(Math.max(0,Math.floor(Number(e.target.value)||0)))} aria-label="Leaderboard points to exchange"/><span>PTS</span></div>
          {exchangeValidation ? <small className="coin-exchange-validation error">{exchangeValidation}</small> : <small className="coin-exchange-validation">Costs {formatPoints(exchangeCoinsNeeded)} Balance Coins</small>}
        </label>
        <div className="coin-exchange-actions">
          <button type="button" className="primary-btn coin-exchange-submit" disabled={!exchangeCanSubmit} onClick={()=>void onExchange(exchangeCoinsNeeded)}>Exchange points</button>
          <span className="coin-exchange-balance">Balance: {formatPoints(data.settings.coins)} coins</span>
        </div>
      </div>
    </section>
'@

if ($exchangeMatches.Count -gt 1) { throw "Found $($exchangeMatches.Count) leaderboard exchange sections. No files were changed." }
if ($exchangeMatches.Count -eq 1) {
    $app = Replace-RegexOnce $app $exchangeSectionPattern $exchangeSection 'existing leaderboard exchange section'
    Write-Host 'Fixed: normalized existing leaderboard exchange panel'
} elseif ($app -match 'LEADERBOARD EXCHANGE') {
    # The exchange UI already exists, but its wrapper is nested differently from
    # the original patch shape. Keep that valid existing UI and continue with
    # the safer state/import/helper fixes below.
    Write-Host 'Found existing leaderboard exchange UI; keeping its current wrapper.'
} else {
    $toolbarPattern = '(?m)^\s*<div className="reward-toolbar">'
    if (([regex]::Matches($app,$toolbarPattern)).Count -ne 1) { throw 'Could not find the Rewards toolbar insertion point. No files were changed.' }
    $app = Replace-RegexOnce $app $toolbarPattern ($exchangeSection + [Environment]::NewLine + '    <div className="reward-toolbar">') 'leaderboard exchange insertion point'
}
Write-Host 'Fixed: leaderboard exchange panel'

# ------------------------------------------------------------
# 3. RewardsPage exchange state.
#    Use a single-quoted PowerShell array to avoid the V7 backtick/template
#    literal parser bug.
# ------------------------------------------------------------
if ($app -notmatch 'const\s*\[exchangePoints,\s*setExchangePoints\]\s*=') {
    $ownedAnchor = '(?m)^(\s*)const owned=new Set\(data\.settings\.ownedRewards\);'
    $ownedMatches = [regex]::Matches($app,$ownedAnchor)
    if ($ownedMatches.Count -ne 1) { throw "Could not find the RewardsPage owned-rewards anchor. Found $($ownedMatches.Count). No files were changed." }
    $indent = $ownedMatches[0].Groups[1].Value

    $stateLines = @(
        ($indent + 'const [exchangePoints,setExchangePoints]=useState(10);'),
        ($indent + 'const exchangeCoinsNeeded=Math.max(0,Math.min(10000,Math.floor(Number(exchangePoints)||0)*10));'),
        ($indent + 'const exchangeValidation=exchangePoints<1?''Enter at least 1 leaderboard point.'':exchangePoints>1000?''The maximum exchange is 1,000 leaderboard points at once.'':exchangeCoinsNeeded>data.settings.coins?`Insufficient Balance Coins - you have ${formatPoints(data.settings.coins)}, but need ${formatPoints(exchangeCoinsNeeded)}.`:'''';'),
        ($indent + 'const exchangeCanSubmit=!exchangeValidation&&exchangeCoinsNeeded>=10&&exchangeCoinsNeeded<=data.settings.coins;')
    )
    $stateBlock = ($stateLines -join [Environment]::NewLine) + [Environment]::NewLine
    $app = Replace-RegexOnce $app $ownedAnchor ($stateBlock + '$1const owned=new Set(data.settings.ownedRewards);') 'RewardsPage exchange point input state'
    Write-Host 'Fixed: RewardsPage exchange input state'
}

# ------------------------------------------------------------
# 3b. Restore the actual coin-exchange handler when the earlier
#     coin-economy patch was only partially applied.
# ------------------------------------------------------------
if ($app -notmatch 'async function exchangeCoinsForLeaderboardPoints') {
    $handlerAnchor = '  function previewWindowKey(now = new Date())'
    $handler = @'
  async function exchangeCoinsForLeaderboardPoints(coins:number){
    if(!data)return;
    if(!user || !supabase || !isOnline){
      setNotice('Connect to the internet to exchange Balance Coins for leaderboard points.');
      return;
    }
    const amount=Math.floor(Number(coins));
    if(!Number.isFinite(amount)||amount<10||amount%10!==0){
      setNotice('Choose a Balance Coin amount in multiples of 10.');
      return;
    }
    if(amount>10000){
      setNotice('The maximum single exchange is 10,000 Balance Coins.');
      return;
    }
    if(amount>data.settings.coins){
      setNotice(`You need ${(amount-data.settings.coins).toLocaleString()} more Balance Coins.`);
      return;
    }
    try{
      const points=await exchangeBalanceCoinsForPoints(amount);
      const next=await saveSettings({...data.settings,coins:data.settings.coins-amount});
      setData(next);
      setNotice(`Exchange complete — ${amount.toLocaleString()} Balance Coins became ${points.toLocaleString()} leaderboard points.`);
      void refreshLeaderboard();
      void refreshSeasonProgress();
    }catch(error){
      console.error('Balance Coin exchange failed:',error);
      setNotice(error instanceof Error?error.message:'Could not exchange Balance Coins right now.');
    }
  }

'@
    $handlerMatches = ([regex]::Matches($app,[regex]::Escape($handlerAnchor))).Count
    if($handlerMatches -ne 1){ throw "Could not find the safe exchange-handler insertion point. Found $handlerMatches. No files were changed." }
    $app = Replace-LiteralOnce $app $handlerAnchor ($handler+$handlerAnchor) 'coin exchange handler insertion point'
    Write-Host 'Fixed: restored leaderboard exchange handler'
}

# Ensure RewardsPage accepts the callback and the main render passes it through.
if ($app -notmatch 'onExchange:\(coins:number\)=>Promise<void>') {
    $propAnchor='onResetPreview:()=>void})'
    if (([regex]::Matches($app,[regex]::Escape($propAnchor))).Count -ne 1) {
        throw 'Could not find the RewardsPage prop signature. No files were changed.'
    }
    $app=Replace-LiteralOnce $app $propAnchor 'onResetPreview:()=>void;onExchange:(coins:number)=>Promise<void>})' 'RewardsPage exchange callback prop'
    Write-Host 'Fixed: wired RewardsPage exchange callback prop'
}

if ($app -notmatch 'onExchange=\{exchangeCoinsForLeaderboardPoints\}') {
    $renderAnchor='onResetPreview=\{endThemePreview\}/>'
    if (([regex]::Matches($app,$renderAnchor)).Count -ne 1) {
        throw 'Could not find the RewardsPage render call. No files were changed.'
    }
    $app=Replace-RegexOnce $app $renderAnchor 'onResetPreview={endThemePreview} onExchange={exchangeCoinsForLeaderboardPoints}/>' 'RewardsPage exchange callback render wiring'
    Write-Host 'Fixed: wired main RewardsPage exchange callback'
}

# ------------------------------------------------------------
# 4. Compact verified badge. V7 referenced an out-of-scope `points` variable;
#    use the public profile's actual points directly.
# ------------------------------------------------------------
if ($app -notmatch 'leader-profile-verified') {
    $verifiedInsertPattern = '(<h3\s+id="leader-profile-title">\{profile\.row\.display_name\}</h3>)'
    if (([regex]::Matches($app,$verifiedInsertPattern)).Count -ne 1) { throw 'Could not find the public profile name heading for the Verified badge. No files were changed.' }
    $verified = '$1{Number(profile.row.total_points??0)>=1000&&<span className="leader-profile-verified" title="Verified at 1,000 leaderboard points" aria-label="Verified">V</span>}'
    $app = Replace-RegexOnce $app $verifiedInsertPattern $verified 'small verified profile badge'
    Write-Host 'Fixed: compact Verified badge'
}

# ------------------------------------------------------------
# 5. Remove the oversized prestige grid if it is still present.
# ------------------------------------------------------------
if ($app -match 'UNLOCKED PRESTIGE') {
    $profilePrestigePattern = '(?s)\s*<div className="leader-profile-unlocks">.*?UNLOCKED PRESTIGE.*?</div>\s*</div>'
    $prestigeMatches = [regex]::Matches($app,$profilePrestigePattern)
    if ($prestigeMatches.Count -ne 1) { throw "Could not safely isolate the unlocked-prestige grid (found $($prestigeMatches.Count)). No files were changed." }
    $app = Replace-RegexOnce $app $profilePrestigePattern '' 'public profile prestige grid removal'
    Write-Host 'Fixed: removed oversized unlocked-prestige grid'
}

# ------------------------------------------------------------
# 6. Ensure the public frame TypeScript shape is present.
# ------------------------------------------------------------
if ($app -notmatch 'equipped_frame\?: string \| null;') {
    $avatarTypePattern = '(?s)(type AvatarLeaderboardRow = LeaderboardRow & \{.*?created_at\?: string \| null;)(\s*\};)'
    if (([regex]::Matches($app,$avatarTypePattern)).Count -eq 1) {
        $frameReplacement = '$1' + [Environment]::NewLine + '  equipped_frame?: string | null;' + '$2'
        $app = Replace-RegexOnce $app $avatarTypePattern $frameReplacement 'leaderboard equipped frame field'
    }
}

# ------------------------------------------------------------
# 7. Supabase helpers that V7 expected but the current supabase.ts does not export.
#    These match the existing coin-economy migration's RPC/column contract.
# ------------------------------------------------------------
if ($supabase -notmatch 'export async function updateProfileEquippedFrame') {
    $helperAnchor = 'export async function updateProfileDisplayName(displayName: string) {'
    $helper = @'
export async function updateProfileEquippedFrame(frameId: string) {
  if (!supabase) return;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('You are not signed in.');
  const valid = /^frame:[a-z0-9-]+$/.test(frameId) ? frameId : 'frame:classic';
  const { error } = await supabase
    .from('profiles')
    .update({ equipped_frame: valid, updated_at: new Date().toISOString() })
    .eq('id', auth.user.id);
  if (error) throw error;
}

export async function exchangeBalanceCoinsForPoints(coins: number) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  if (!Number.isFinite(coins) || coins < 10 || coins % 10 !== 0) {
    throw new Error('Exchange Balance Coins in multiples of 10.');
  }
  const { data, error } = await supabase.rpc('exchange_balance_coins_for_points', { p_coins: Math.round(coins) });
  if (error) throw error;
  return Number(data ?? 0);
}

'@
    $supabase = Replace-LiteralOnce $supabase $helperAnchor ($helper + $helperAnchor) 'Supabase public frame and exchange helpers'
    Write-Host 'Fixed: added missing Supabase helpers'
}

# ------------------------------------------------------------
# 8. Ensure the leaderboard query carries equipped_frame for the public UI.
# ------------------------------------------------------------
$oldSelect = ".select('user_id:id, display_name, total_points:points, created_at, avatar_path')"
$newSelect = ".select('user_id:id, display_name, total_points:points, created_at, avatar_path, equipped_frame')"
if ($supabase.Contains($oldSelect) -and -not $supabase.Contains($newSelect)) {
    $supabase = Replace-LiteralOnce $supabase $oldSelect $newSelect 'leaderboard equipped frame select'
    Write-Host 'Fixed: leaderboard query now includes equipped_frame'
}

# ------------------------------------------------------------
# 9. App import safety: add the two helpers if V7/coin-economy imports are absent.
# ------------------------------------------------------------
if ($app -notmatch '(?m)^\s*exchangeBalanceCoinsForPoints,') {
    $app = Replace-LiteralOnce $app '  claimCurrentSeasonReward,' '  claimCurrentSeasonReward,' + [Environment]::NewLine + '  exchangeBalanceCoinsForPoints,' 'exchangeBalanceCoinsForPoints import'
}
if ($app -notmatch '(?m)^\s*updateProfileEquippedFrame,') {
    $app = Replace-LiteralOnce $app '  exchangeBalanceCoinsForPoints,' '  exchangeBalanceCoinsForPoints,' + [Environment]::NewLine + '  updateProfileEquippedFrame,' 'updateProfileEquippedFrame import'
}

# ------------------------------------------------------------
# 10. CSS. Pure ASCII in the patch itself to prevent new mojibake.
# ------------------------------------------------------------
$cssMarker = '/* Liba Bilancia v1.7.7 UX polish v8 */'
if ($css -notmatch [regex]::Escape($cssMarker)) {
    $css += @'

/* Liba Bilancia v1.7.7 UX polish v8 */
.coin-exchange-panel{
  display:grid!important;
  grid-template-columns:minmax(0,1fr) minmax(330px,470px)!important;
  gap:18px!important;
  align-items:center!important;
  padding:18px!important;
  margin-bottom:14px!important;
  background:var(--ui-surface-soft,var(--panel))!important;
  border:1px solid var(--ui-border-soft,var(--line))!important;
  box-shadow:none!important;
}
.coin-exchange-copy h3{margin:5px 0 5px!important;font-size:17px!important}.coin-exchange-copy p{margin:0!important;color:var(--muted)!important;font-size:11px!important;line-height:1.5!important}
.coin-exchange-form{display:grid!important;gap:9px!important}.coin-exchange-field{display:grid!important;gap:6px!important}.coin-exchange-field>span{font-size:9px!important;font-weight:800!important;letter-spacing:.08em!important;text-transform:uppercase!important;color:var(--muted)!important}
.coin-exchange-input-wrap{display:flex!important;align-items:center!important;gap:8px!important;padding:4px 7px 4px 11px!important;border:1px solid var(--ui-border-soft,var(--line))!important;border-radius:12px!important;background:var(--ui-surface-quiet,var(--panel2))!important;transition:border-color .18s ease,box-shadow .18s ease!important}
.coin-exchange-input-wrap:focus-within{border-color:color-mix(in srgb,var(--accent) 34%,var(--line))!important;box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 8%,transparent)!important}
.coin-exchange-input-wrap input{width:100%!important;min-width:0!important;border:0!important;outline:0!important;background:transparent!important;color:var(--text)!important;font-size:15px!important;font-weight:850!important;padding:8px 0!important;box-shadow:none!important}
.coin-exchange-input-wrap span{font-size:9px!important;font-weight:850!important;color:var(--muted)!important;letter-spacing:.08em!important}.coin-exchange-validation{min-height:14px!important;font-size:9px!important;color:var(--muted)!important;line-height:1.35!important}.coin-exchange-validation.error{color:var(--accent2,#fb7185)!important}
.coin-exchange-actions{display:flex!important;align-items:center!important;gap:10px!important;justify-content:space-between!important}.coin-exchange-submit{min-width:145px!important}.coin-exchange-submit:disabled{opacity:.45!important;cursor:not-allowed!important}.coin-exchange-balance{font-size:9px!important;color:var(--muted)!important;white-space:nowrap!important}
.leaderboard-points-pill{display:inline-flex!important;align-items:center!important;gap:7px!important;min-width:84px!important;padding:5px 9px!important;border:1px solid var(--line)!important;border-radius:11px!important;background:var(--panel)!important;color:var(--text)!important;box-shadow:none!important}
.leaderboard-points-icon{width:21px!important;height:21px!important;display:grid!important;place-items:center!important;border-radius:7px!important;background:color-mix(in srgb,var(--accent2,var(--accent)) 8%,var(--panel2))!important;color:var(--accent2,var(--accent))!important;font-size:11px!important}.leaderboard-points-copy{display:grid!important;gap:1px!important}.leaderboard-points-copy strong{font-size:11px!important;line-height:1.05!important}.leaderboard-points-copy small{font-size:8px!important;line-height:1.05!important;color:var(--muted)!important;font-weight:750!important}
.leader-profile-verified{display:inline-grid!important;place-items:center!important;width:15px!important;height:15px!important;margin-left:6px!important;vertical-align:2px!important;border-radius:50%!important;background:var(--accent)!important;color:#071018!important;font-size:8px!important;font-weight:950!important;box-shadow:0 0 0 2px var(--panel),0 0 10px color-mix(in srgb,var(--accent) 30%,transparent)!important}
@media (max-width:820px){.coin-exchange-panel{grid-template-columns:1fr!important}.coin-exchange-actions{align-items:flex-start;flex-direction:column}.coin-exchange-submit{width:100%!important}.leaderboard-points-pill{min-width:0!important}}
'@
}

# ------------------------------------------------------------
# 11. Final validation. Nothing is written until this all passes.
# ------------------------------------------------------------
$requiredApp = @(
    @('points chip','leaderboard-points-pill'),
    @('exchange state','exchangePoints,setExchangePoints'),
    @('exchange validation','exchangeValidation'),
    @('exchange conversion','exchangeCoinsNeeded'),
    @('verified badge','leader-profile-verified'),
    @('exchange handler','exchangeCoinsForLeaderboardPoints'),
    @('exchange callback','onExchange={exchangeCoinsForLeaderboardPoints}')
)
foreach ($item in $requiredApp) {
    if ($app -notmatch [regex]::Escape($item[1])) { throw "Final validation failed: $($item[0]) missing. No files were changed." }
}
if ($supabase -notmatch 'export async function exchangeBalanceCoinsForPoints') { throw 'Final validation failed: exchangeBalanceCoinsForPoints export missing. No files were changed.' }
if ($supabase -notmatch 'export async function updateProfileEquippedFrame') { throw 'Final validation failed: updateProfileEquippedFrame export missing. No files were changed.' }
if ($css -notmatch [regex]::Escape($cssMarker)) { throw 'Final validation failed: UX polish CSS missing. No files were changed.' }

# ------------------------------------------------------------
# 12. Transactional write.
# ------------------------------------------------------------
Backup-Once $appPath 'bak-v1.7.7-ux-polish-v8'
Backup-Once $cssPath 'bak-v1.7.7-ux-polish-v8'
Backup-Once $supabasePath 'bak-v1.7.7-ux-polish-v8'

Save-Utf8NoBom $appPath $app
Save-Utf8NoBom $cssPath $css
Save-Utf8NoBom $supabasePath $supabase

Write-Host ''
Write-Host '==============================================' -ForegroundColor Green
Write-Host 'V1.7.7 UX POLISH V10 APPLIED' -ForegroundColor Green
Write-Host '==============================================' -ForegroundColor Green
Write-Host 'Leaderboard points header chip: ready'
Write-Host 'Leaderboard-point exchange UI: ready'
Write-Host 'Supabase exchange helper export: restored'
Write-Host 'Supabase equipped-frame helper export: restored'
Write-Host 'Compact Verified badge: ready'
Write-Host 'Mojibake-safe CSS patch: ready'
Write-Host ''
Write-Host 'Next: npm.cmd run build' -ForegroundColor Yellow
Write-Host 'If runtime exchange/frame sync is not already installed in Supabase, run the existing V5 SQL migration before testing those actions.' -ForegroundColor Yellow
