$ErrorActionPreference = "Stop"

$root = $PSScriptRoot
$appPath = Join-Path $root "src\App.tsx"
$supabasePath = Join-Path $root "src\lib\supabase.ts"

if (-not (Test-Path $appPath)) { throw "Could not find $appPath" }
if (-not (Test-Path $supabasePath)) { throw "Could not find $supabasePath" }

function Save-Utf8NoBom([string]$Path,[string]$Content) {
  $enc = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($Path,$Content,$enc)
}

function Backup-Once([string]$Path) {
  $backup = "$Path.bak-v5-build-fix"
  if (-not (Test-Path $backup)) {
    Copy-Item -LiteralPath $Path -Destination $backup
  }
}

function Replace-RegexOnce([string]$Text,[string]$Pattern,[string]$New,[string]$Label) {
  $rx = New-Object System.Text.RegularExpressions.Regex(
    $Pattern,
    [System.Text.RegularExpressions.RegexOptions]::Singleline
  )
  $count = $rx.Matches($Text).Count
  if ($count -ne 1) {
    throw "Expected exactly 1 match for '$Label', found $count. No files were changed."
  }
  return $rx.Replace($Text,$New,1)
}

$app = [System.IO.File]::ReadAllText($appPath)
$supabase = [System.IO.File]::ReadAllText($supabasePath)

# ------------------------------------------------------------
# 1. RewardsPage: expose onExchange in the component props.
# ------------------------------------------------------------
if (-not $app.Contains("onExchange:(coins:number)=>Promise<void>")) {
  $pattern = 'function RewardsPage\(\{data,rewards:catalog,filter,setFilter,search,setSearch,preview,onPreview,onBuy,onEquip,onApplyTheme,onResetPreview\}:\{.*?onResetPreview:\(\)=>void\}\)\{'
  $replacement = @'
function RewardsPage({data,rewards:catalog,filter,setFilter,search,setSearch,preview,onPreview,onBuy,onEquip,onApplyTheme,onResetPreview,onExchange}:{data:TrackerData;rewards:Reward[];filter:'theme'|'frame'|'effect';setFilter:(v:'theme'|'frame'|'effect')=>void;search:string;setSearch:(v:string)=>void;preview:string|null;onPreview:(id:string)=>void;onBuy:(r:Reward)=>Promise<void>;onEquip:(r:Reward)=>Promise<void>;onApplyTheme:(id:string)=>Promise<void>;onResetPreview:()=>void;onExchange:(coins:number)=>Promise<void>}){ 
'@
  $app = Replace-RegexOnce $app $pattern $replacement "RewardsPage props"
}

# ------------------------------------------------------------
# 2. Supabase leaderboard fallback: make equipped_frame optional
#    in the local query-row type so the migration-safe fallback
#    remains valid before/after the SQL migration.
# ------------------------------------------------------------
if (-not $supabase.Contains("type LeaderboardQueryRow =")) {
  $fetchPattern = '(?s)export async function fetchLeaderboard\(\) \{.*?\n\}\n\nexport async function awardFocusPoints'
  $fetchReplacement = @'
export async function fetchLeaderboard() {
  if (!supabase) return [];

  type LeaderboardQueryRow = {
    user_id: string;
    display_name: string;
    total_points: number;
    created_at?: string | null;
    avatar_path?: string | null;
    equipped_frame?: string | null;
  };

  const primary = await supabase
    .from('profiles')
    .select('user_id:id, display_name, total_points:points, created_at, avatar_path, equipped_frame')
    .order('points', { ascending: false })
    .limit(50);

  let data = primary.data as LeaderboardQueryRow[] | null;
  let error = primary.error;

  if (error) {
    const fallback = await supabase
      .from('profiles')
      .select('user_id:id, display_name, total_points:points, created_at, avatar_path')
      .order('points', { ascending: false })
      .limit(50);

    data = fallback.data as LeaderboardQueryRow[] | null;
    error = fallback.error;
  }

  if (error) throw error;

  return await Promise.all((data ?? []).map(async (row) => ({
    ...row,
    avatar_url: await signedAvatarUrl(row.avatar_path),
  })));
}

export async function awardFocusPoints
'@
  $supabase = Replace-RegexOnce $supabase $fetchPattern $fetchReplacement "migration-safe leaderboard fetch"
}

# ------------------------------------------------------------
# Final validation before writing.
# ------------------------------------------------------------
if (-not $app.Contains("onExchange:(coins:number)=>Promise<void>")) {
  throw "RewardsPage onExchange prop was not installed. No files were changed."
}

if (-not $supabase.Contains("type LeaderboardQueryRow =")) {
  throw "Leaderboard query type fix was not installed. No files were changed."
}

Backup-Once $appPath
Backup-Once $supabasePath
Save-Utf8NoBom $appPath $app
Save-Utf8NoBom $supabasePath $supabase

Write-Host ""
Write-Host "=============================================="
Write-Host "LIBA BILANCIA V5 BUILD FIX APPLIED"
Write-Host "=============================================="
Write-Host "RewardsPage exchange prop: fixed"
Write-Host "Leaderboard fallback row type: fixed"
Write-Host "Milestones/notification center: untouched"
Write-Host ""
Write-Host "Next: npm.cmd run build"
Write-Host ""
