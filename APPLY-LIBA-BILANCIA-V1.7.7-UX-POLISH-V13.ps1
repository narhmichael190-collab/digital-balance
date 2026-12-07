$ErrorActionPreference = 'Stop'
Write-Host '=============================================='
Write-Host 'LIBA BILANCIA V1.7.7 UX POLISH V13'
Write-Host 'Node-backed patcher: generic JSX wrapper detection.'
Write-Host '=============================================='
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Push-Location $projectRoot
try {
  $script = Join-Path $projectRoot 'APPLY-LIBA-BILANCIA-V1.7.7-UX-POLISH-V13.cjs'
  if (-not (Test-Path -LiteralPath $script)) { throw 'Could not find the V13 Node patcher.' }
  node $script
  if ($LASTEXITCODE -ne 0) { throw "V13 patcher failed with exit code $LASTEXITCODE. No V13 write should have occurred unless validation passed." }
} finally { Pop-Location }
