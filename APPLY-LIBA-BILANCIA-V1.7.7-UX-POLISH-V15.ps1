$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$patcher = Join-Path $projectRoot 'APPLY-LIBA-BILANCIA-V1.7.7-UX-POLISH-V15.cjs'
if (-not (Test-Path -LiteralPath $patcher)) { throw "Could not find $patcher" }
Write-Host '=============================================='
Write-Host 'LIBA BILANCIA V1.7.7 UX POLISH V15'
Write-Host 'Node-backed polish: robust row badge + startup refresh + exchange cleanup.'
Write-Host '=============================================='
& node $patcher
if ($LASTEXITCODE -ne 0) { throw "V15 patcher failed with exit code $LASTEXITCODE. No V15 write should have occurred unless validation passed." }
