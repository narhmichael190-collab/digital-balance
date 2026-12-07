$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$patcher = Join-Path $projectRoot 'APPLY-LIBA-BILANCIA-V1.7.7-UX-POLISH-V14.cjs'
if (-not (Test-Path -LiteralPath $patcher)) { throw "Could not find $patcher" }
Write-Host '=============================================='
Write-Host 'LIBA BILANCIA V1.7.7 UX POLISH V14'
Write-Host 'Node-backed polish: exchange cleanup, startup refresh, badge redesign.'
Write-Host '=============================================='
& node $patcher
if ($LASTEXITCODE -ne 0) { throw "V14 patcher failed with exit code $LASTEXITCODE. No V14 write should have occurred unless validation passed." }
