#requires -Version 5.1
$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$appPath = Join-Path $projectRoot 'src\App.tsx'
$cssPath = Join-Path $projectRoot 'src\app.css'

if (-not (Test-Path $appPath)) { throw "Could not find $appPath" }
if (-not (Test-Path $cssPath)) { throw "Could not find $cssPath" }

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$appOriginal = [System.IO.File]::ReadAllText($appPath, [System.Text.Encoding]::UTF8)
$cssOriginal = [System.IO.File]::ReadAllText($cssPath, [System.Text.Encoding]::UTF8)
$app = $appOriginal
$css = $cssOriginal

function Replace-LiteralOnce([string]$Text,[string]$Old,[string]$New,[string]$Label) {
    $idx = $Text.IndexOf($Old, [System.StringComparison]::Ordinal)
    if ($idx -lt 0) { throw "Could not find $Label. No files were changed." }
    return $Text.Substring(0,$idx) + $New + $Text.Substring($idx + $Old.Length)
}

function Replace-RegexOnce([string]$Text,[string]$Pattern,[string]$Replacement,[string]$Label) {
    $matches = [regex]::Matches($Text,$Pattern)
    if ($matches.Count -ne 1) { throw "Expected exactly one $Label match, found $($matches.Count). No files were changed." }
    return [regex]::Replace($Text,$Pattern,$Replacement,1)
}

Write-Host '=============================================='
Write-Host 'LIBA BILANCIA V1.7.7 UX POLISH V11'
Write-Host '=============================================='

# ------------------------------------------------------------
# 1. Make the top-bar points chip explicitly say these are
#    leaderboard points, not generic points.
# ------------------------------------------------------------
$chipLabelPattern = '(?s)(<div\b[^>]*className="leaderboard-points-pill"[^>]*>.*?<span className="leaderboard-points-copy">\s*<strong>.*?</strong>)\s*<small>Points</small>'
if ($app -match $chipLabelPattern) {
    $app = Replace-RegexOnce $app $chipLabelPattern '$1<small>Leaderboard pts</small>' 'leaderboard points chip label'
    Write-Host 'Fixed: top-bar label now says Leaderboard pts'
}
if ($app.Contains('className="leaderboard-points-icon"') -and $app.Contains('>*</span>')) {
    $app = $app.Replace('className="leaderboard-points-icon" aria-hidden="true">*</span>', 'className="leaderboard-points-icon" aria-hidden="true">✦</span>')
    Write-Host 'Fixed: leaderboard points chip icon'
}

# ------------------------------------------------------------
# 2. Replace the entire existing exchange section, regardless
#    of its previous internal wrapper. The input is now explicitly
#    POINTS-FIRST: user enters the leaderboard points they want.
# ------------------------------------------------------------
$exchangeSection = @'
    <section className="coin-exchange-panel panel coin-exchange-panel-v2">
      <div className="coin-exchange-copy">
        <div className="coin-exchange-kicker"><span className="coin-exchange-kicker-icon" aria-hidden="true">◈</span><span>LEADERBOARD EXCHANGE</span></div>
        <h3>Convert coins into leaderboard progress.</h3>
        <p>Choose the exact number of leaderboard points you want. Liba Bilancia charges 10 Balance Coins for every 1 point.</p>
        <div className="coin-exchange-rate">
          <span>EXCHANGE RATE</span>
          <strong>10 <small>coins</small> → 1 <small>point</small></strong>
        </div>
      </div>
      <div className="coin-exchange-form coin-exchange-form-v2">
        <div className="coin-exchange-receive-head">
          <div>
            <span className="section-label">YOU RECEIVE</span>
            <strong>Leaderboard points</strong>
          </div>
          <span className="coin-exchange-balance-badge">Balance {formatPoints(data.settings.coins)}</span>
        </div>
        <label className="coin-exchange-field coin-exchange-field-v2">
          <div className="coin-exchange-input-wrap coin-exchange-input-wrap-v2">
            <span className="coin-exchange-input-icon" aria-hidden="true">✦</span>
            <input type="number" min="1" max="1000" step="1" inputMode="numeric" value={exchangePoints} onChange={e=>setExchangePoints(Math.max(0,Math.min(1000,Math.floor(Number(e.target.value)||0))))} aria-label="Leaderboard points to receive"/>
            <span className="coin-exchange-input-unit">PTS</span>
          </div>
          {exchangeValidation ? <small className="coin-exchange-validation error">{exchangeValidation}</small> : <small className="coin-exchange-validation">This will spend {formatPoints(exchangeCoinsNeeded)} Balance Coins.</small>}
        </label>
        <div className="coin-exchange-quick">
          <span>QUICK SET</span>
          <button type="button" className={exchangePoints===1?'active':''} onClick={()=>setExchangePoints(1)}>1</button>
          <button type="button" className={exchangePoints===5?'active':''} onClick={()=>setExchangePoints(5)}>5</button>
          <button type="button" className={exchangePoints===10?'active':''} onClick={()=>setExchangePoints(10)}>10</button>
          <button type="button" className={exchangePoints===20?'active':''} onClick={()=>setExchangePoints(20)}>20</button>
        </div>
        <div className="coin-exchange-actions coin-exchange-actions-v2">
          <div className="coin-exchange-summary"><span>YOU GET</span><strong>+{formatPoints(exchangePoints)} pts</strong></div>
          <button type="button" className="primary-btn coin-exchange-submit coin-exchange-submit-v2" disabled={!exchangeCanSubmit} onClick={()=>void onExchange(exchangeCoinsNeeded)}>Exchange for {formatPoints(exchangePoints)} pts</button>
        </div>
      </div>
    </section>
'@

$exchangePanelPattern = '(?s)<section\b[^>]*className="coin-exchange-panel[^"]*"[^>]*>.*?</section>'
if ([regex]::Matches($app,$exchangePanelPattern).Count -eq 1) {
    $app = Replace-RegexOnce $app $exchangePanelPattern $exchangeSection 'existing coin exchange panel'
    Write-Host 'Fixed: replaced old exchange panel with point-first UI'
} elseif ($app -match 'LEADERBOARD EXCHANGE') {
    $exchangeMarkerPattern = '(?s)<section\b(?:(?!<section\b).)*?LEADERBOARD EXCHANGE(?:(?!</section>).)*?</section>'
    if ([regex]::Matches($app,$exchangeMarkerPattern).Count -ne 1) {
        throw 'Found LEADERBOARD EXCHANGE, but could not safely isolate its section. No files were changed.'
    }
    $app = Replace-RegexOnce $app $exchangeMarkerPattern $exchangeSection 'leaderboard exchange section'
    Write-Host 'Fixed: replaced legacy exchange section'
} else {
    throw 'Could not find the leaderboard exchange panel. No files were changed.'
}

# ------------------------------------------------------------
# 3. Make the successful exchange notice point-first and await
#    the leaderboard refresh so the top-bar chip catches up immediately.
# ------------------------------------------------------------
$oldNotice = "setNotice(`Exchange complete — `${amount.toLocaleString()} Balance Coins became `${points.toLocaleString()} leaderboard points.`);"
if ($app.Contains($oldNotice)) {
    $newNotice = "setNotice(`Exchange complete — +`${points.toLocaleString()} leaderboard points using `${amount.toLocaleString()} Balance Coins.`);"
    $app = $app.Replace($oldNotice,$newNotice)
    Write-Host 'Fixed: exchange success notice wording'
}
$oldRefresh = '      void refreshLeaderboard();'
if ($app.Contains($oldRefresh) -and $app.Contains('async function exchangeCoinsForLeaderboardPoints')) {
    $handlerStart = $app.IndexOf('async function exchangeCoinsForLeaderboardPoints')
    $handlerEnd = $app.IndexOf('function previewWindowKey', $handlerStart)
    if ($handlerStart -ge 0 -and $handlerEnd -gt $handlerStart) {
        $handlerText = $app.Substring($handlerStart,$handlerEnd-$handlerStart)
        if ($handlerText.Contains($oldRefresh) -and -not $handlerText.Contains('await refreshLeaderboard();')) {
            $handlerText = $handlerText.Replace($oldRefresh,'      await refreshLeaderboard();')
            $app = $app.Substring(0,$handlerStart) + $handlerText + $app.Substring($handlerEnd)
            Write-Host 'Fixed: leaderboard refresh is awaited after exchange'
        }
    }
}

# ------------------------------------------------------------
# 4. Replace the public-profile identity header with a deliberate
#    progression-style design:
#    - badge sits beside the display name
#    - member-since line is separated from the avatar
#    - "FOCUSED" becomes a visual focus-signal rail
# ------------------------------------------------------------
$profileTopPattern = '(?s)<div className="leader-profile-top">.*?(?=<div className="leader-profile-stats">)'
$profileTopMatches = [regex]::Matches($app,$profileTopPattern)
if ($profileTopMatches.Count -eq 1) {
    $profileTop = @'
<div className="leader-profile-top leader-profile-top-v2">
          <div className="leader-profile-avatar-shell" data-profile-frame={profile.row.equipped_frame||'frame:classic'}>
            <AvatarImage url={profile.avatar_url} name={profile.display_name} className="leader-profile-avatar"/>
          </div>
          <div className="leader-profile-identity">
            <span className="section-label">PUBLIC PROFILE</span>
            <div className="leader-profile-name-line">
              <h3 id="leader-profile-title">{profile.display_name}</h3>
              {Number(profile.row.total_points??0)>=1000&&<span className="leader-profile-verified" title="Leaderboard milestone badge" aria-label="Leaderboard milestone badge"><span aria-hidden="true">✦</span></span>}
            </div>
            <div className="leader-profile-member"><span aria-hidden="true">◷</span><span>Member since {profile.row.created_at?new Date(profile.row.created_at).toLocaleDateString(undefined,{month:'long',year:'numeric'}):'recently'}</span></div>
            <div className="leader-profile-signal">
              <span className="leader-profile-signal-icon" aria-hidden="true">◉</span>
              <span className="leader-profile-signal-copy"><small>FOCUS SIGNAL</small><strong>Locked in</strong></span>
              <span className="leader-profile-signal-pulse" aria-hidden="true"></span>
            </div>
          </div>
        </div>

'@
    $app = Replace-RegexOnce $app $profileTopPattern $profileTop 'public profile identity header'
    Write-Host 'Fixed: public profile identity header'
} else {
    throw "Expected exactly one public profile identity header, found $($profileTopMatches.Count). No files were changed."
}

# ------------------------------------------------------------
# 5. Append the visual system. Existing older rules are overridden
#    below so V11 is safe to apply on top of V8/V9/V10.
# ------------------------------------------------------------
$cssMarker = '/* Liba Bilancia v1.7.7 UX polish v11 */'
if (-not $css.Contains($cssMarker)) {
    $css += @'

/* Liba Bilancia v1.7.7 UX polish v11 */
.leaderboard-points-pill{min-width:96px!important;padding:6px 10px!important;border-radius:13px!important;background:linear-gradient(145deg,var(--panel2),var(--panel))!important;border-color:color-mix(in srgb,var(--accent) 18%,var(--line))!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.03),0 6px 22px rgba(0,0,0,.14)!important}
.leaderboard-points-icon{width:22px!important;height:22px!important;border-radius:8px!important;background:color-mix(in srgb,var(--accent) 16%,var(--panel))!important;color:var(--accent)!important;font-size:11px!important;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 24%,transparent)!important}
.leaderboard-points-copy small{font-size:7px!important;letter-spacing:.07em!important;text-transform:uppercase!important;color:var(--muted)!important}

.coin-exchange-panel-v2{grid-template-columns:minmax(0,1fr) minmax(360px,500px)!important;gap:22px!important;min-height:228px!important;padding:22px!important;background:linear-gradient(135deg,color-mix(in srgb,var(--panel2) 86%,var(--accent) 6%),var(--panel))!important;border:1px solid color-mix(in srgb,var(--accent) 17%,var(--line))!important;box-shadow:0 16px 50px rgba(0,0,0,.18)!important;overflow:hidden!important;position:relative!important}
.coin-exchange-panel-v2:before{content:"";position:absolute!important;inset:0!important;pointer-events:none!important;background:radial-gradient(circle at 15% 20%,color-mix(in srgb,var(--accent) 8%,transparent),transparent 42%),radial-gradient(circle at 92% 82%,color-mix(in srgb,var(--accent2,var(--accent)) 7%,transparent),transparent 38%)!important}
.coin-exchange-copy,.coin-exchange-form-v2{position:relative!important;z-index:1!important}
.coin-exchange-copy{display:flex!important;justify-content:center!important;flex-direction:column!important;min-width:0!important;padding:4px 4px 4px 2px!important}
.coin-exchange-kicker{display:inline-flex!important;align-items:center!important;gap:8px!important;width:max-content!important;font-size:8px!important;font-weight:900!important;letter-spacing:.12em!important;color:var(--accent)!important}
.coin-exchange-kicker-icon{display:grid!important;place-items:center!important;width:20px!important;height:20px!important;border-radius:7px!important;background:color-mix(in srgb,var(--accent) 13%,var(--panel))!important;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 22%,transparent)!important}
.coin-exchange-copy h3{margin:9px 0 7px!important;font-size:22px!important;letter-spacing:-.025em!important}
.coin-exchange-copy p{max-width:540px!important;margin:0!important;color:var(--muted)!important;line-height:1.6!important;font-size:11px!important}
.coin-exchange-rate{display:flex!important;align-items:flex-end!important;gap:10px!important;margin-top:18px!important}
.coin-exchange-rate span{font-size:7px!important;font-weight:900!important;letter-spacing:.12em!important;color:var(--muted)!important}
.coin-exchange-rate strong{display:flex!important;align-items:baseline!important;gap:4px!important;padding:7px 10px!important;border-radius:9px!important;background:color-mix(in srgb,var(--panel2) 82%,var(--accent) 4%)!important;border:1px solid var(--line)!important;font-size:13px!important}
.coin-exchange-rate small{font-size:8px!important;color:var(--muted)!important;font-weight:800!important}
.coin-exchange-form-v2{padding:15px!important;border-radius:16px!important;background:color-mix(in srgb,var(--panel) 82%,var(--panel2) 18%)!important;border:1px solid var(--line)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.025),0 10px 35px rgba(0,0,0,.14)!important}
.coin-exchange-receive-head{display:flex!important;justify-content:space-between!important;align-items:center!important;gap:10px!important;margin-bottom:10px!important}
.coin-exchange-receive-head>div{display:grid!important;gap:2px!important}
.coin-exchange-receive-head strong{font-size:13px!important}
.coin-exchange-balance-badge{padding:5px 8px!important;border-radius:999px!important;background:var(--panel2)!important;border:1px solid var(--line)!important;color:var(--muted)!important;font-size:8px!important;font-weight:850!important;white-space:nowrap!important}
.coin-exchange-field-v2{gap:7px!important}
.coin-exchange-input-wrap-v2{min-height:60px!important;padding:6px 9px 6px 13px!important;border-radius:14px!important;background:linear-gradient(145deg,var(--panel2),var(--panel))!important;border-color:color-mix(in srgb,var(--accent) 22%,var(--line))!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.025)!important}
.coin-exchange-input-wrap-v2:focus-within{border-color:var(--accent)!important;box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 10%,transparent),0 0 28px color-mix(in srgb,var(--accent) 8%,transparent)!important}
.coin-exchange-input-icon{display:grid!important;place-items:center!important;width:28px!important;height:28px!important;flex:0 0 28px!important;border-radius:9px!important;background:color-mix(in srgb,var(--accent) 13%,var(--panel))!important;color:var(--accent)!important;font-size:12px!important}
.coin-exchange-input-wrap-v2 input{font-size:22px!important;font-weight:950!important;letter-spacing:-.02em!important}
.coin-exchange-input-unit{padding:5px 7px!important;border-radius:7px!important;background:color-mix(in srgb,var(--accent) 10%,var(--panel2))!important;color:var(--accent)!important;font-size:8px!important;font-weight:950!important;letter-spacing:.1em!important}
.coin-exchange-quick{display:flex!important;align-items:center!important;gap:6px!important;margin-top:8px!important}
.coin-exchange-quick>span{margin-right:2px!important;font-size:7px!important;font-weight:900!important;letter-spacing:.1em!important;color:var(--muted)!important}
.coin-exchange-quick button{min-width:35px!important;height:25px!important;padding:0 8px!important;border:1px solid var(--line)!important;border-radius:8px!important;background:var(--panel2)!important;color:var(--muted)!important;font-size:8px!important;font-weight:900!important}
.coin-exchange-quick button:hover,.coin-exchange-quick button.active{border-color:color-mix(in srgb,var(--accent) 42%,var(--line))!important;background:color-mix(in srgb,var(--accent) 12%,var(--panel2))!important;color:var(--text)!important}
.coin-exchange-actions-v2{margin-top:12px!important;align-items:center!important}
.coin-exchange-summary{display:grid!important;gap:2px!important}
.coin-exchange-summary span{font-size:7px!important;font-weight:900!important;letter-spacing:.1em!important;color:var(--muted)!important}
.coin-exchange-summary strong{font-size:12px!important;color:var(--text)!important}
.coin-exchange-submit-v2{min-width:185px!important;min-height:40px!important;border-radius:11px!important;font-size:10px!important;font-weight:950!important}
.coin-exchange-submit-v2:disabled{filter:saturate(.7)!important}

.leader-profile-top-v2{align-items:flex-start!important;gap:16px!important;padding-right:40px!important}
.leader-profile-avatar-shell{position:relative!important;width:74px!important;height:74px!important;flex:0 0 74px!important;display:grid!important;place-items:center!important;border-radius:21px!important;background:linear-gradient(145deg,color-mix(in srgb,var(--accent) 30%,var(--panel2)),var(--panel2))!important;box-shadow:0 0 0 1px color-mix(in srgb,var(--accent) 20%,var(--line)),0 12px 30px rgba(0,0,0,.2)!important}
.leader-profile-avatar-shell:before{content:""!important;position:absolute!important;inset:-3px!important;border-radius:24px!important;border:1px solid color-mix(in srgb,var(--accent) 24%,transparent)!important;opacity:.9!important}
.leader-profile-avatar{width:66px!important;height:66px!important;border-radius:17px!important;position:relative!important;z-index:1!important}
.leader-profile-identity{min-width:0!important;display:grid!important;gap:0!important}
.leader-profile-name-line{display:flex!important;align-items:center!important;gap:7px!important;min-width:0!important;margin-top:3px!important}
.leader-profile-name-line h3{margin:0!important;font-size:20px!important;line-height:1.05!important;letter-spacing:-.025em!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important}
.leader-profile-verified{width:18px!important;height:18px!important;min-width:18px!important;display:grid!important;place-items:center!important;margin:0!important;border-radius:6px!important;background:linear-gradient(145deg,var(--accent),var(--accent2,var(--accent)))!important;color:var(--panel)!important;box-shadow:0 0 0 2px var(--panel),0 0 14px color-mix(in srgb,var(--accent) 28%,transparent)!important;font-size:9px!important;font-weight:950!important;transform:translateY(1px) rotate(-8deg)!important}
.leader-profile-verified span{transform:rotate(8deg)!important;display:block!important}
.leader-profile-member{display:flex!important;align-items:center!important;gap:6px!important;margin-top:8px!important;color:var(--muted)!important;font-size:9px!important;line-height:1.2!important}
.leader-profile-member span:first-child{color:var(--accent)!important;font-size:10px!important}
.leader-profile-signal{display:flex!important;align-items:center!important;gap:8px!important;margin-top:11px!important;width:max-content!important;max-width:100%!important;padding:6px 8px!important;border-radius:10px!important;background:color-mix(in srgb,var(--accent) 7%,var(--panel2))!important;border:1px solid color-mix(in srgb,var(--accent) 16%,var(--line))!important}
.leader-profile-signal-icon{display:grid!important;place-items:center!important;width:18px!important;height:18px!important;border-radius:6px!important;background:color-mix(in srgb,var(--accent) 16%,var(--panel))!important;color:var(--accent)!important;font-size:9px!important}
.leader-profile-signal-copy{display:grid!important;gap:1px!important}
.leader-profile-signal-copy small{font-size:6px!important;letter-spacing:.12em!important;font-weight:900!important;color:var(--muted)!important}
.leader-profile-signal-copy strong{font-size:9px!important;letter-spacing:.03em!important}
.leader-profile-signal-pulse{width:6px!important;height:6px!important;margin-left:2px!important;border-radius:50%!important;background:var(--accent)!important;box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 10%,transparent),0 0 12px color-mix(in srgb,var(--accent) 32%,transparent)!important;animation:leader-profile-signal-pulse 1.9s ease-in-out infinite!important}
@keyframes leader-profile-signal-pulse{0%,100%{opacity:.55;transform:scale(.86)}50%{opacity:1;transform:scale(1.05)}}

@media(max-width:820px){
  .coin-exchange-panel-v2{grid-template-columns:1fr!important}
}
@media(max-width:560px){
  .leader-profile-top-v2{gap:12px!important;padding-right:30px!important}
  .leader-profile-avatar-shell{width:64px!important;height:64px!important;flex-basis:64px!important}
  .leader-profile-avatar{width:57px!important;height:57px!important}
  .leader-profile-name-line h3{font-size:17px!important}
  .coin-exchange-actions-v2{align-items:stretch!important;flex-direction:column!important}
  .coin-exchange-submit-v2{width:100%!important}
}
'@
    Write-Host 'Fixed: major exchange/profile visual refresh'
}

# ------------------------------------------------------------
# 6. Final validation.
# ------------------------------------------------------------
$required = @(
    'coin-exchange-panel-v2',
    'coin-exchange-input-wrap-v2',
    'Exchange for {formatPoints(exchangePoints)} pts',
    'leader-profile-top-v2',
    'leader-profile-verified',
    'leader-profile-member',
    'leader-profile-signal',
    'Leaderboard pts'
)
foreach ($marker in $required) {
    if (-not $app.Contains($marker)) { throw "Final validation failed: $marker missing. No files were changed." }
}
if (-not $css.Contains($cssMarker)) { throw 'Final validation failed: V11 CSS missing. No files were changed.' }
if (-not $app.Contains('async function exchangeCoinsForLeaderboardPoints')) { throw 'Final validation failed: exchange handler missing. No files were changed.' }
if (-not $app.Contains('exchangeBalanceCoinsForPoints')) { throw 'Final validation failed: exchange helper reference missing. No files were changed.' }

# ------------------------------------------------------------
# 7. Backup + write.
# ------------------------------------------------------------
$appBackup = Join-Path $projectRoot 'src\App.tsx.bak-v1.7.7-ux-polish-v11'
$cssBackup = Join-Path $projectRoot 'src\app.css.bak-v1.7.7-ux-polish-v11'

[System.IO.File]::WriteAllText($appBackup,$appOriginal,$utf8NoBom)
[System.IO.File]::WriteAllText($cssBackup,$cssOriginal,$utf8NoBom)

[System.IO.File]::WriteAllText($appPath,$app,$utf8NoBom)
[System.IO.File]::WriteAllText($cssPath,$css,$utf8NoBom)

Write-Host ''
Write-Host '=============================================='
Write-Host 'V1.7.7 UX POLISH V11 APPLIED'
Write-Host '=============================================='
Write-Host 'Top-bar leaderboard label: upgraded'
Write-Host 'Point-first exchange panel: rebuilt'
Write-Host 'Exchange success refresh: awaited'
Write-Host 'Public profile badge: redesigned'
Write-Host 'Member-since spacing: fixed'
Write-Host 'Focus signal status: redesigned'
Write-Host 'Exchange/profile CSS: upgraded'
Write-Host ''
Write-Host "Backup: $appBackup"
Write-Host "Backup: $cssBackup"
Write-Host ''
Write-Host 'Next: npm.cmd run build'
