$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$appPath = Join-Path $projectRoot 'src\App.tsx'
$cssPath = Join-Path $projectRoot 'src\app.css'

if (!(Test-Path -LiteralPath $appPath)) { throw "Could not find src\App.tsx. Run this from the Liba Bilancia project root." }
if (!(Test-Path -LiteralPath $cssPath)) { throw "Could not find src\app.css. Run this from the Liba Bilancia project root." }

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$app = [System.IO.File]::ReadAllText($appPath)
$css = [System.IO.File]::ReadAllText($cssPath)
$appOriginal = $app
$cssOriginal = $css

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

function Insert-AfterRegexOnce([string]$Text,[string]$Pattern,[string]$Insertion,[string]$Label) {
    return Replace-RegexOnce $Text $Pattern ('$&' + $Insertion) $Label
}

function Save-Utf8NoBom([string]$Path,[string]$Content) {
    [System.IO.File]::WriteAllText($Path,$Content,$utf8NoBom)
}

Write-Host '=============================================='
Write-Host 'LIBA BILANCIA V1.7.7 UX POLISH V5'
Write-Host '=============================================='

# ------------------------------------------------------------
# 1. Keep the header points value derived from the current leaderboard state.
#    This avoids another fragile synchronization hook.
# ------------------------------------------------------------
if ($app -notmatch 'const\s+leaderboardPoints\s*=\s*Number\(leaderboard\.find') {
    $leaderboardAnchor = 'const\s+appName=data\.current_app'
    if (([regex]::Matches($app,$leaderboardAnchor)).Count -ne 1) { throw 'Could not find a safe render-state insertion point for leaderboard points. No files were changed.' }
    $app = Replace-RegexOnce $app $leaderboardAnchor "const leaderboardPoints=Number(leaderboard.find(row=>row.user_id===user?.id)?.total_points??0);`r`n  `$&" 'leaderboard points value'
    Write-Host 'Fixed: leaderboard points state'
} else {
    Write-Host 'Leaderboard points state: already present.'
}

# ------------------------------------------------------------
# 2. Add the compact leaderboard-points chip beside Balance Coins.
#    Works with either the current balance-pill or older balance-chip.
# ------------------------------------------------------------
if ($app -notmatch 'leaderboard-points-pill') {
    $pointsChip = @'
<div className="leaderboard-points-pill" title="Your leaderboard points" aria-label={`Leaderboard points: ${formatPoints(leaderboardPoints)}`}><span className="leaderboard-points-icon" aria-hidden="true">✦</span><span className="leaderboard-points-copy"><strong>{formatPoints(leaderboardPoints)}</strong><small>Points</small></span></div>
'@
    $balanceButtonPattern = '(?s)(<button\b[^>]*className="balance-pill"[^>]*>.*?</button>)'
    $balanceChipPattern = '(?s)(<div\b[^>]*className="balance-chip"[^>]*>.*?</div>)'
    $m1 = [regex]::Matches($app,$balanceButtonPattern)
    $m2 = [regex]::Matches($app,$balanceChipPattern)
    if ($m1.Count -eq 1) {
        $app = Replace-RegexOnce $app $balanceButtonPattern ('$1' + $pointsChip) 'top-bar leaderboard points chip'
        Write-Host 'Fixed: top-bar leaderboard points chip'
    } elseif ($m2.Count -eq 1) {
        $app = Replace-RegexOnce $app $balanceChipPattern ('$1' + $pointsChip) 'top-bar leaderboard points chip'
        Write-Host 'Fixed: top-bar leaderboard points chip'
    } else {
        throw "Could not find a Balance Coins header pill/chip to place the leaderboard-points chip beside it. No files were changed."
    }
} else {
    Write-Host 'Top-bar leaderboard points chip: already present.'
}

# ------------------------------------------------------------
# 3. Replace any old leaderboard-exchange section with a clean point-first
#    interface. If none exists, insert it before the reward toolbar.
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
} elseif ($app -match 'LEADERBOARD EXCHANGE') {
    throw 'Leaderboard exchange text exists, but its section wrapper could not be identified. No files were changed.'
} else {
    $toolbarPattern = '(?m)^\s*<div className="reward-toolbar">'
    if (([regex]::Matches($app,$toolbarPattern)).Count -ne 1) { throw 'Could not find the Rewards toolbar insertion point. No files were changed.' }
    $app = Replace-RegexOnce $app $toolbarPattern ($exchangeSection + [Environment]::NewLine + '    <div className="reward-toolbar">') 'leaderboard exchange insertion point'
}
Write-Host 'Fixed: aesthetic leaderboard exchange panel'

# ------------------------------------------------------------
# 4. Add exchange point state + derived validation immediately before the
#    existing owned-rewards declaration inside RewardsPage.
# ------------------------------------------------------------
if ($app -notmatch 'const\s*\[exchangePoints,\s*setExchangePoints\]\s*=') {
    $ownedAnchor = '  const owned=new Set\(data\.settings\.ownedRewards\);'
    if (([regex]::Matches($app,$ownedAnchor)).Count -ne 1) { throw "Could not find the RewardsPage owned-rewards anchor. No files were changed." }
    $stateBlock = @'
  const [exchangePoints,setExchangePoints]=useState(10);
  const exchangeCoinsNeeded=Math.max(0,Math.min(10000,Math.floor(Number(exchangePoints)||0)*10));
  const exchangeValidation=exchangePoints<1?'Enter at least 1 leaderboard point.':exchangePoints>1000?'The maximum exchange is 1,000 leaderboard points at once.':exchangeCoinsNeeded>data.settings.coins?`Insufficient Balance Coins — you have ${formatPoints(data.settings.coins)}, but need ${formatPoints(exchangeCoinsNeeded)}.`:'';
  const exchangeCanSubmit=!exchangeValidation&&exchangeCoinsNeeded>=10&&exchangeCoinsNeeded<=data.settings.coins;
'@
    $app = Replace-RegexOnce $app $ownedAnchor $stateBlock + "`r`n  const owned=new Set(data.settings.ownedRewards);" 'RewardsPage exchange point input state'
    Write-Host 'Fixed: RewardsPage exchange point input state'
} else {
    Write-Host 'RewardsPage exchange point input state: already present.'
}

# ------------------------------------------------------------
# 5. Make sure the exchange section uses the point-based variables.
# ------------------------------------------------------------
if ($app -notmatch 'exchangeCoinsNeeded') { throw 'Exchange point state was not wired into the exchange UI. No files were changed.' }
if ($app -notmatch 'exchangeValidation') { throw 'Exchange validation was not wired into the exchange UI. No files were changed.' }
if ($app -notmatch 'onExchange\(exchangeCoinsNeeded\)') { throw 'Exchange button does not use the calculated coin amount. No files were changed.' }

# ------------------------------------------------------------
# 6. Compact Verified badge in the public profile header.
# ------------------------------------------------------------
if ($app -notmatch 'leader-profile-verified') {
    $verifiedInsertPattern = '(<h3\s+id="leader-profile-title">\{profile\.row\.display_name\}</h3>)'
    if (([regex]::Matches($app,$verifiedInsertPattern)).Count -ne 1) { throw 'Could not find the public profile name heading for the Verified badge. No files were changed.' }
    $verified = @'
$1{points>=1000&&<span className="leader-profile-verified" title="Verified at 1,000 leaderboard points" aria-label="Verified">✓</span>}
'@
    $app = Replace-RegexOnce $app $verifiedInsertPattern $verified 'small verified profile badge'
    Write-Host 'Fixed: small verified profile badge'
} else {
    Write-Host 'Small verified profile badge: already present.'
}

# ------------------------------------------------------------
# 7. Visually retire the old oversized prestige grid and compact the
#    current milestone badge without changing milestone logic.
# ------------------------------------------------------------
$unlockBlockPattern = '(?s)\s*<div className="leader-profile-unlocks">.*?</div>\s*</div>'
# Only remove when the marker is unambiguously inside a profile modal.
$unlockMatches = [regex]::Matches($app,$unlockBlockPattern)
if ($app -match 'UNLOCKED PRESTIGE') {
    $profilePrestigePattern = '(?s)\s*<div className="leader-profile-unlocks">.*?UNLOCKED PRESTIGE.*?</div>\s*</div>'
    $prestigeMatches = [regex]::Matches($app,$profilePrestigePattern)
    if ($prestigeMatches.Count -eq 1) {
        $app = Replace-RegexOnce $app $profilePrestigePattern '' 'public profile prestige grid removal'
        Write-Host 'Fixed: removed oversized unlocked-prestige grid'
    } else {
        throw "Could not safely isolate the unlocked-prestige grid (found $($prestigeMatches.Count)). No files were changed."
    }
} else {
    Write-Host 'Unlocked-prestige grid: already removed.'
}

# ------------------------------------------------------------
# 8. CSS polish. Append once, preserving all existing theme styles.
# ------------------------------------------------------------
$cssMarker = '/* Liba Bilancia v1.7.7 UX polish v5 */'
if ($css -notmatch [regex]::Escape($cssMarker)) {
    $css += @'

/* Liba Bilancia v1.7.7 UX polish v5 */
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
.leader-profile-verified{display:inline-grid!important;place-items:center!important;width:15px!important;height:15px!important;margin-left:6px!important;vertical-align:2px!important;border-radius:50%!important;background:var(--accent)!important;color:#071018!important;font-size:9px!important;font-weight:950!important;box-shadow:0 0 0 2px var(--panel),0 0 10px color-mix(in srgb,var(--accent) 30%,transparent)!important}
.leader-profile-title-badge{display:inline-flex!important;align-items:center!important;gap:5px!important;margin-top:4px!important;padding:3px 7px!important;border-radius:999px!important;font-size:8px!important;letter-spacing:.08em!important}.leader-profile-title-badge strong{font-size:8px!important}.leader-profile-title-badge span{font-size:8px!important}
.leader-profile-progression{margin-top:12px!important;padding:11px!important}.leader-profile-progression-head span,.leader-profile-unlocks-head span{font-size:8px!important}.leader-profile-progress-track{height:4px!important;margin:8px 0 6px!important}
@media (max-width:820px){.coin-exchange-panel{grid-template-columns:1fr!important}.coin-exchange-actions{align-items:flex-start;flex-direction:column}.coin-exchange-submit{width:100%!important}.leaderboard-points-pill{min-width:0!important}}
'@
}

# ------------------------------------------------------------
# 9. Final validation before writing anything.
# ------------------------------------------------------------
$required = @(
    @('leaderboard points state','leaderboardPoints'),
    @('points chip','leaderboard-points-pill'),
    @('exchange state','exchangePoints,setExchangePoints'),
    @('exchange validation','exchangeValidation'),
    @('exchange conversion','exchangeCoinsNeeded'),
    @('verified badge','leader-profile-verified'),
    @('exchange panel','coin-exchange-panel'),
    @('exchange handler','onExchange(exchangeCoinsNeeded)')
)
foreach ($item in $required) {
    if ($app -notmatch [regex]::Escape($item[1])) { throw "Final validation failed: $($item[0]) missing. No files were changed." }
}
if ($css -notmatch [regex]::Escape($cssMarker)) { throw 'Final validation failed: UX polish CSS missing. No files were changed.' }

# ------------------------------------------------------------
# 10. Transactional write: backups first, then write both files.
# ------------------------------------------------------------
Backup-Once $appPath 'bak-v1.7.7-ux-polish-v5'
Backup-Once $cssPath 'bak-v1.7.7-ux-polish-v5'
Save-Utf8NoBom $appPath $app
Save-Utf8NoBom $cssPath $css

Write-Host ''
Write-Host '=============================================='
Write-Host 'V1.7.7 UX POLISH V5 APPLIED'
Write-Host '=============================================='
Write-Host 'Leaderboard points header chip: ready'
Write-Host 'Exchange now accepts leaderboard points: ready'
Write-Host 'Insufficient Balance Coins validation: ready'
Write-Host 'Visible Balance Coin effect: wired through existing onExchange callback'
Write-Host 'Compact Verified badge: ready'
Write-Host 'Prestige grid removed: ready'
Write-Host ''
Write-Host 'Next: npm.cmd run build'
Write-Host ''
