$ErrorActionPreference = 'Stop'

$root = "C:\Users\Angel Narh\Desktop\liba-bilancia-v1.4.3-package"
$file = Join-Path $root "src-tauri\src\lib.rs"

Write-Host "==============================================="
Write-Host "LIBA BILANCIA V1.8.0 REPAIR ALARM HANDLER"
Write-Host "==============================================="

if (-not (Test-Path $file)) {
    throw "Could not find src-tauri\src\lib.rs"
}

$raw = [System.IO.File]::ReadAllText($file)

$stamp = Get-Date -Format "yyyyMMddHHmmss"
$backup = "$file.bak-before-repair-alarm-handler-$stamp"
[System.IO.File]::Copy($file, $backup, $false)

Write-Host "Backup: $backup"

$nl = if ($raw.Contains("`r`n")) { "`r`n" } else { "`n" }
$text = $raw.Replace("`r`n", "`n")

# ------------------------------------------------
# Make sure the command function still exists.
# ------------------------------------------------

if (-not $text.Contains("fn play_focus_alarm(path: String)")) {
    throw "play_focus_alarm function is missing. No files changed."
}

# ------------------------------------------------
# Locate generate_handler![]
# ------------------------------------------------

$handlerStart = $text.IndexOf("tauri::generate_handler![")

if ($handlerStart -lt 0) {
    throw "Could not locate tauri::generate_handler![]"
}

# Find matching closing bracket.
$depth = 0
$handlerEnd = -1

for ($i = $handlerStart; $i -lt $text.Length; $i++) {
    $ch = $text[$i]

    if ($ch -eq '[') {
        $depth++
    }
    elseif ($ch -eq ']') {
        $depth--

        if ($depth -eq 0) {
            $handlerEnd = $i
            break
        }
    }
}

if ($handlerEnd -lt 0) {
    throw "Could not locate the closing ] of generate_handler![]"
}

$handlerFull = $text.Substring(
    $handlerStart,
    $handlerEnd - $handlerStart + 1
)

Write-Host ""
Write-Host "Located generate_handler![]"

# ------------------------------------------------
# Remove every existing play_focus_alarm registration
# from the entire handler block.
# ------------------------------------------------

$handlerBody = $handlerFull

$handlerBody = [regex]::Replace(
    $handlerBody,
    '(?m)^\s*play_focus_alarm\s*,?\s*$',
    ''
)

# Also remove accidental inline occurrences.
$handlerBody = $handlerBody.Replace(
    "play_focus_alarm,",
    ""
)

# ------------------------------------------------
# Re-find the final ] inside cleaned handler.
# ------------------------------------------------

$cleanEnd = $handlerBody.LastIndexOf(']')

if ($cleanEnd -lt 0) {
    throw "Could not determine the end of the cleaned handler."
}

$beforeClose = $handlerBody.Substring(0, $cleanEnd)
$close = $handlerBody.Substring($cleanEnd)

# Clean trailing whitespace.
$beforeClose = $beforeClose.TrimEnd()

# ------------------------------------------------
# Make sure the previous command has a comma.
# ------------------------------------------------

if ($beforeClose.Length -gt 0) {
    $lastNonWhitespace = $beforeClose.TrimEnd()

    if (-not $lastNonWhitespace.EndsWith(',')) {
        $beforeClose = $lastNonWhitespace + ','
    }
}

# ------------------------------------------------
# Add alarm command inside the macro.
# ------------------------------------------------

$newHandler =
    $beforeClose +
    "`n      play_focus_alarm," +
    "`n" +
    $close

# ------------------------------------------------
# Replace ONLY the handler block.
# ------------------------------------------------

$text =
    $text.Substring(0, $handlerStart) +
    $newHandler +
    $text.Substring($handlerEnd + 1)

# ------------------------------------------------
# Validation
# ------------------------------------------------

$occurrences =
    ([regex]::Matches(
        $text,
        'play_focus_alarm'
    )).Count

if ($occurrences -lt 2) {
    throw "Validation failed: function + registration were not both found."
}

$handlerStart2 = $text.IndexOf("tauri::generate_handler![")
if ($handlerStart2 -lt 0) {
    $handlerStart2 = $text.IndexOf("tauri::generate_handler![")
}

# Ensure exactly one registration line exists.
$registrationCount =
    ([regex]::Matches(
        $text,
        '(?m)^\s*play_focus_alarm,\s*$'
    )).Count

if ($registrationCount -ne 1) {
    throw "Validation failed: expected exactly one play_focus_alarm registration, found $registrationCount."
}

# Ensure the registration occurs inside the handler block.
$handlerStartFinal =
    $text.IndexOf("tauri::generate_handler![")

if ($handlerStartFinal -lt 0) {
    throw "Validation failed: generate_handler![] disappeared."
}

$handlerEndFinal = $text.IndexOf(
    "]",
    $handlerStartFinal
)

if ($handlerEndFinal -lt 0) {
    throw "Validation failed: handler closing bracket missing."
}

$registrationIndex =
    $text.IndexOf(
        "play_focus_alarm,",
        $handlerStartFinal
    )

if (
    $registrationIndex -lt $handlerStartFinal -or
    $registrationIndex -gt $handlerEndFinal
) {
    throw "Validation failed: alarm registration is outside generate_handler![]"
}

# ------------------------------------------------
# Write
# ------------------------------------------------

[System.IO.File]::WriteAllText(
    $file,
    $text.Replace("`n", $nl),
    [System.Text.UTF8Encoding]::new($false)
)

Write-Host ""
Write-Host "SUCCESS."
Write-Host "The play_focus_alarm command is now registered inside generate_handler![]."
Write-Host "Backup: $backup"
Write-Host ""
Write-Host "Next:"
Write-Host "  npm.cmd run build"
Write-Host ""