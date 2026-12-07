$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$patcher = Join-Path $projectRoot 'APPLY-LIBA-BILANCIA-V1.7.7-UX-POLISH-V16.cjs'
if (-not (Test-Path -LiteralPath $patcher)) { throw "Could not find $patcher" }
Write-Host '=============================================='
Write-Host 'LIBA BILANCIA V1.7.7 UX POLISH V16'
Write-Host 'Node-backed polish: duplicate-safe exchange cleanup, startup refresh, badge redesign.'
Write-Host '=============================================='
& node $patcher
if ($LASTEXITCODE -ne 0) { throw "V16 patcher failed with exit code $LASTEXITCODE. No V16 write should have occurred unless validation passed." }
