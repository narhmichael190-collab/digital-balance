$ErrorActionPreference = 'Stop'

$root = "C:\Users\Angel Narh\Desktop\liba-bilancia-v1.4.3-package"
$file = Join-Path $root "src-tauri\src\lib.rs"

Write-Host "==============================================="
Write-Host "LIBA BILANCIA V1.8.0 MOVE ALARM RUST FUNCTION"
Write-Host "==============================================="

if (-not (Test-Path $file)) {
    throw "Could not find src-tauri\src\lib.rs"
}

$raw = [System.IO.File]::ReadAllText($file)

$stamp = Get-Date -Format "yyyyMMddHHmmss"
$backup = "$file.bak-before-move-alarm-rust-$stamp"
[System.IO.File]::Copy($file, $backup, $false)

Write-Host "Backup: $backup"

$nl = if ($raw.Contains("`r`n")) { "`r`n" } else { "`n" }

$text = $raw.Replace("`r`n", "`n")

# ------------------------------------------------
# Locate the alarm function inserted by V7.
# ------------------------------------------------

$marker = "#[tauri::command]`nfn play_focus_alarm(path: String)"

$start = $text.IndexOf($marker)

if ($start -lt 0) {
    throw "Could not locate play_focus_alarm function. No files changed."
}

# Find the opening brace of the function.
$openBrace = $text.IndexOf("{", $start)

if ($openBrace -lt 0) {
    throw "Could not locate opening brace of play_focus_alarm. No files changed."
}

# Count braces so nested cfg blocks are handled safely.
$depth = 0
$endBrace = -1

for ($i = $openBrace; $i -lt $text.Length; $i++) {
    $ch = $text[$i]

    if ($ch -eq "{") {
        $depth++
    }
    elseif ($ch -eq "}") {
        $depth--

        if ($depth -eq 0) {
            $endBrace = $i
            break
        }
    }
}

if ($endBrace -lt 0) {
    throw "Could not find end of play_focus_alarm function. No files changed."
}

# Include the newline after the function.
$removeEnd = $endBrace + 1

while ($removeEnd -lt $text.Length -and
       ($text[$removeEnd] -eq "`n" -or $text[$removeEnd] -eq "`r")) {
    $removeEnd++
}

$alarmFunction = $text.Substring(
    $start,
    $removeEnd - $start
).Trim()

# Remove the misplaced function.
$textWithoutAlarm =
    $text.Substring(0, $start) +
    $text.Substring($removeEnd)

# ------------------------------------------------
# Find the actual top-level run() function.
# ------------------------------------------------

$runMatch = [regex]::Match(
    $textWithoutAlarm,
    '(?m)^(?:pub\s+)?fn\s+run\s*\('
)

if (-not $runMatch.Success) {
    throw "Could not locate the top-level fn run(). No files changed."
}

$runStart = $runMatch.Index

# Insert immediately before run(), which puts the command
# at module scope instead of inside the builder expression.
$newText =
    $textWithoutAlarm.Substring(0, $runStart) +
    $alarmFunction +
    "`n`n" +
    $textWithoutAlarm.Substring($runStart)

# ------------------------------------------------
# Validation
# ------------------------------------------------

$functionCount =
    ([regex]::Matches(
        $newText,
        '(?m)^#\[tauri::command\]\s*fn\s+play_focus_alarm\s*\('
    )).Count

if ($functionCount -ne 1) {
    throw "Validation failed: expected exactly one play_focus_alarm function, found $functionCount."
}

if (-not $newText.Contains("play_focus_alarm,")) {
    throw "Validation failed: play_focus_alarm is not registered in generate_handler."
}

if (-not $newText.Contains("pub fn run(") -and
    -not $newText.Contains("fn run(")) {
    throw "Validation failed: run() could not be confirmed."
}

# Make sure the function occurs before run().
$finalFunctionIndex =
    $newText.IndexOf("#[tauri::command]`nfn play_focus_alarm")

$finalRunIndex =
    $newText.IndexOf("fn run(")

if ($finalFunctionIndex -lt 0 -or $finalRunIndex -lt 0 -or
    $finalFunctionIndex -gt $finalRunIndex) {
    throw "Validation failed: play_focus_alarm is not above run()."
}

[System.IO.File]::WriteAllText(
    $file,
    $newText.Replace("`n", $nl),
    [System.Text.UTF8Encoding]::new($false)
)

Write-Host ""
Write-Host "SUCCESS."
Write-Host "play_focus_alarm moved to module scope."
Write-Host "Backup: $backup"
Write-Host ""
Write-Host "Now run:"
Write-Host "  npm.cmd run build"
Write-Host ""
Write-Host "Then:"
Write-Host "  npm.cmd run tauri dev"