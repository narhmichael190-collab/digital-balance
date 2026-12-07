$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Supabase = Join-Path $Root 'src\lib\supabase.ts'

Write-Host '=============================================='
Write-Host 'LIBA BILANCIA V5 SUPABASE EXPORT FIX'
Write-Host '=============================================='

if (-not (Test-Path -LiteralPath $Supabase)) { throw "Could not find $Supabase" }

$text = Get-Content -LiteralPath $Supabase -Raw
$backup = "$Supabase.bak-v5-supabase-export-fix"
Copy-Item -LiteralPath $Supabase -Destination $backup -Force
Write-Host "Backup: $backup"

$changed = $false

if ($text -notmatch 'export\s+async\s+function\s+updateProfileEquippedFrame\s*\(') {
$fn = @'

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
'@
  $text += $fn
  $changed = $true
  Write-Host 'updateProfileEquippedFrame: added.'
} else {
  Write-Host 'updateProfileEquippedFrame: already present.'
}

if ($text -notmatch 'export\s+async\s+function\s+exchangeBalanceCoinsForPoints\s*\(') {
$fn = @'

export async function exchangeBalanceCoinsForPoints(coins: number) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  if (!Number.isFinite(coins) || coins < 10 || coins % 10 !== 0) {
    throw new Error('Exchange Balance Coins in multiples of 10.');
  }
  const { data, error } = await supabase.rpc('exchange_balance_coins_for_points', {
    p_coins: Math.round(coins),
  });
  if (error) throw error;
  return Number(data ?? 0);
}
'@
  $text += $fn
  $changed = $true
  Write-Host 'exchangeBalanceCoinsForPoints: added.'
} else {
  Write-Host 'exchangeBalanceCoinsForPoints: already present.'
}

if ($changed) {
  [System.IO.File]::WriteAllText($Supabase, $text, (New-Object System.Text.UTF8Encoding($false)))
} else {
  Write-Host 'No changes were necessary.'
}

Write-Host ''
Write-Host '=============================================='
Write-Host 'V5 SUPABASE EXPORT FIX APPLIED'
Write-Host '=============================================='
Write-Host 'Next: npm.cmd run build'
