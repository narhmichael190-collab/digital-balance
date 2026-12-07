$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$patcher = Join-Path $projectRoot 'LIBA-BILANCIA-V1.7.7-UX-POLISH-V17.cjs'
if (-not (Test-Path -LiteralPath $patcher)) { throw "Could not find $patcher" }
Write-Host '=============================================='
Write-Host 'LIBA BILANCIA V1.7.7 UX POLISH V17'
Write-Host 'Node-backed polish: exact row expression + startup refresh + exchange cleanup.'
Write-Host '=============================================='
& node $patcher
if ($LASTEXITCODE -ne 0) { throw "V17 patcher failed with exit code $LASTEXITCODE. No V17 write should have occurred unless validation passed." }
