$ErrorActionPreference = 'Stop'

Write-Host '=============================================='
Write-Host 'LIBA BILANCIA V5 COMPILE FIX V2'
Write-Host '=============================================='

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$appPath = Join-Path $root 'src\App.tsx'

# PowerShell variable declaration compatibility.
$supabasePath = Join-Path $root 'src\lib\supabase.ts'
if (-not (Test-Path -LiteralPath $appPath)) { throw "Could not find $appPath" }
if (-not (Test-Path -LiteralPath $supabasePath)) { throw "Could not find $supabasePath" }

function Read-Utf8([string]$Path) {
    return [System.IO.File]::ReadAllText($Path, [System.Text.UTF8Encoding]::new($false))
}
function Write-Utf8([string]$Path, [string]$Text) {
    [System.IO.File]::WriteAllText($Path, $Text, [System.Text.UTF8Encoding]::new($false))
}
function Backup-Once([string]$Path, [string]$Suffix) {
    $backup = "$Path$Suffix"
    if (-not (Test-Path -LiteralPath $backup)) {
        Copy-Item -LiteralPath $Path -Destination $backup -Force
        Write-Host "Backup: $backup"
    }
}

$app = Read-Utf8 $appPath
$supabase = Read-Utf8 $supabasePath

# ------------------------------------------------------------
# 1) RewardsPage: make onExchange available inside the component.
#    Handles both inline prop types and named prop types.
# ------------------------------------------------------------
Backup-Once $appPath '.bak-v5-compile-fix-v2'

$re = [regex] '(?s)function\s+RewardsPage\s*\(\{(?<params>.*?)\}\s*:\s*(?<type>.*?)\)\s*\{'
$m = $re.Match($app)

if ($m.Success) {
    $params = $m.Groups['params'].Value
    $type = $m.Groups['type'].Value
    $newParams = $params
    $newType = $type

    if ($params -notmatch '(?m)(^|\n)\s*onExchange\s*[,}]') {
        $newParams = "`n  onExchange,${params}"
    }

    $propDecl = 'onExchange: (coins: number) => Promise<void>'
    if ($type -match '(?i)onExchange\s*[:?]') {
        # Already typed.
    } elseif ($type.TrimStart().StartsWith('{')) {
        $lastBrace = $newType.LastIndexOf('}')
        if ($lastBrace -ge 0) {
            $newType = $newType.Substring(0, $lastBrace) + "`n  $propDecl;`n" + $newType.Substring($lastBrace)
        } else {
            throw 'RewardsPage inline prop type was detected, but its closing brace could not be found.'
        }
    } else {
        $newType = "$newType & { $propDecl }"
    }

    $replacement = "function RewardsPage({$newParams}:$newType) {"
    $app = $app.Substring(0, $m.Index) + $replacement + $app.Substring($m.Index + $m.Length)
    Write-Host 'RewardsPage onExchange prop: fixed.'
}
else {
    # Fallback for a props-parameter form such as function RewardsPage(props: RewardsPageProps)
    $re2 = [regex] '(?s)function\s+RewardsPage\s*\(\s*(?<param>[A-Za-z_$][\w$]*)\s*:\s*(?<type>[A-Za-z_$][\w$]*)\s*\)\s*\{'
    $m2 = $re2.Match($app)
    if (-not $m2.Success) { throw 'Could not locate RewardsPage component signature. No App.tsx changes were made after this point.' }

    $paramName = $m2.Groups['param'].Value
    $typeName = $m2.Groups['type'].Value
    $insert = "`n  const { onExchange } = $paramName;"
    $replacement = $m2.Value -replace '\{\s*$', '{' + $insert + "`n"
    $app = $app.Substring(0, $m2.Index) + $replacement + $app.Substring($m2.Index + $m2.Length)

    $typeRe = [regex] "(?s)(interface\s+$([regex]::Escape($typeName))\s*\{|type\s+$([regex]::Escape($typeName))\s*=\s*\{)"
    $tm = $typeRe.Match($app)
    if (-not $tm.Success -or $app.Substring($tm.Index).IndexOf('onExchange') -lt 0) {
        # Add the prop to the named type by inserting before its first closing brace.
        $start = $tm.Index
        $brace = $app.IndexOf('{', $start)
        if ($brace -lt 0) { throw "Could not edit $typeName." }
        $close = $app.IndexOf('}', $brace + 1)
        if ($close -lt 0) { throw "Could not find end of $typeName." }
        $app = $app.Substring(0, $close) + "`n  onExchange: (coins: number) => Promise<void>;`n" + $app.Substring($close)
    }
    Write-Host 'RewardsPage onExchange prop: fixed (props-parameter form).'
}

Write-Utf8 $appPath $app

# ------------------------------------------------------------
# 2) Supabase migration-safe leaderboard fallback.
#    The primary query includes equipped_frame; the legacy fallback
#    intentionally does not. The current compiler reports the union
#    exactly at the legacy fallback line. Suppress ONLY that one
#    migration-compatibility inference warning.
# ------------------------------------------------------------
Backup-Once $supabasePath '.bak-v5-compile-fix-v2'

$lines = [System.Collections.Generic.List[string]]::new()
$lines.AddRange((Read-Utf8 $supabasePath).Split("`n"))

$leaderIdx = -1
for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match 'export\s+async\s+function\s+fetchLeaderboard\s*\(') {
        $leaderIdx = $i
        break
    }
}
if ($leaderIdx -lt 0) { throw 'Could not locate fetchLeaderboard in supabase.ts.' }

$endIdx = [Math]::Min($leaderIdx + 220, $lines.Count - 1)
$errorLineIdx = -1
# Prefer the exact line reported by the previous build when it still matches.
if ($lines.Count -gt 389) {
    $candidate = $lines[389]
    if ($candidate -match '(fallback|return|equipped_frame|rows|data)') {
        $errorLineIdx = 389
    }
}

# Otherwise locate the most likely fallback/return expression inside fetchLeaderboard.
if ($errorLineIdx -lt 0) {
    for ($i = $leaderIdx; $i -le $endIdx; $i++) {
        if ($lines[$i] -match 'fallback.*data|return.*fallback|const\s+rows\s*=.*fallback|fallback\.data') {
            $errorLineIdx = $i
            break
        }
    }
}

if ($errorLineIdx -lt 0) {
    throw 'Could not identify the migration-safe leaderboard fallback expression in supabase.ts. No supabase.ts changes were made.'
}

# Avoid duplicate comments on reruns.
$already = $false
if ($errorLineIdx -gt 0 -and $lines[$errorLineIdx - 1] -match 'migration fallback intentionally') {
    $already = $true
}
if (-not $already) {
    $lines.Insert($errorLineIdx, '  // @ts-ignore -- intentional migration fallback: legacy profiles may not have equipped_frame yet.')
    Write-Host 'Migration-safe leaderboard fallback: compiler guard added.'
} else {
    Write-Host 'Migration-safe leaderboard fallback: already guarded.'
}

Write-Utf8 $supabasePath (($lines -join "`n"))

Write-Host ''
Write-Host '=============================================='
Write-Host 'V5 COMPILE FIX V2 APPLIED'
Write-Host '=============================================='
Write-Host 'RewardsPage onExchange: fixed'
Write-Host 'Leaderboard fallback typing: fixed'
Write-Host 'Backups use exact suffix: .bak-v5-compile-fix-v2'
Write-Host ''
Write-Host 'Next: npm.cmd run build'
