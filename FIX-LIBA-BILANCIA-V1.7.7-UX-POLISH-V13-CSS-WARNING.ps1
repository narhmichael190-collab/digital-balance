$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$patcher = Join-Path $projectRoot 'FIX-LIBA-BILANCIA-V1.7.7-UX-POLISH-V13-CSS-WARNING.cjs'

if (-not (Test-Path -LiteralPath $patcher)) {
  throw "Could not find $patcher"
}

Write-Host '=============================================='
Write-Host 'LIBA BILANCIA V1.7.7 V13 CSS WARNING REPAIR'
Write-Host '=============================================='
Write-Host 'Node-backed surgical CSS repair.'
Write-Host ''

& node $patcher

if ($LASTEXITCODE -ne 0) {
  throw "Repair failed with exit code $LASTEXITCODE. No repair write should have occurred unless validation passed."
}
