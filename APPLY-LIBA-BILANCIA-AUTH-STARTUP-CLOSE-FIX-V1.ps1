$ErrorActionPreference = "Stop"

$root = "C:\Users\Angel Narh\Desktop\liba-bilancia-v1.4.3-package"
$appTsx = Join-Path $root "src\App.tsx"
$supabaseTs = Join-Path $root "src\lib\supabase.ts"

if (-not (Test-Path $appTsx)) {
    throw "Could not find: $appTsx"
}

if (-not (Test-Path $supabaseTs)) {
    throw "Could not find: $supabaseTs"
}

function Write-Utf8NoBom {
    param(
        [string]$Path,
        [string]$Content
    )

    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Content, $utf8)
}

function Backup-Once {
    param([string]$Path)

    $backup = "$Path.bak-auth-startup-close"

    if (-not (Test-Path $backup)) {
        Copy-Item -LiteralPath $Path -Destination $backup
        Write-Host "Backup created: $backup"
    }
}

function Replace-RegexOnce {
    param(
        [string]$Content,
        [string]$Pattern,
        [string]$Replacement,
        [string]$Label
    )

    $regex = [regex]::new(
        $Pattern,
        [System.Text.RegularExpressions.RegexOptions]::Singleline
    )

    if (-not $regex.IsMatch($Content)) {
        throw "Could not find the expected section for: $Label"
    }

    return $regex.Replace($Content, $Replacement, 1)
}

Backup-Once $appTsx
Backup-Once $supabaseTs

# ============================================================
# SUPABASE AUTH
# ============================================================

$supabase = Get-Content -LiteralPath $supabaseTs -Raw -Encoding UTF8

# Shared desktop redirect constant.
if (-not $supabase.Contains("const AUTH_REDIRECT_URL = 'digitalbalance://auth/callback';")) {
    $azureMarkerPattern = "export\s+async\s+function\s+signInWithAzure\s*\(\)"

    $match = [regex]::Match(
        $supabase,
        $azureMarkerPattern,
        [System.Text.RegularExpressions.RegexOptions]::Singleline
    )

    if (-not $match.Success) {
        throw "Could not find signInWithAzure() in supabase.ts."
    }

    $insert = "const AUTH_REDIRECT_URL = 'digitalbalance://auth/callback';`r`n`r`n"

    $supabase =
        $supabase.Substring(0, $match.Index) +
        $insert +
        $supabase.Substring($match.Index)
}

# Microsoft / Azure
$azurePattern = @"
export\s+async\s+function\s+signInWithAzure\s*\(\)\s*\{.*?(?=\r?\nexport\s+async\s+function\s+signInWithEmailPassword)
"@

$azureReplacement = @"
export async function signInWithAzure() {
  if (!supabase) throw new Error('Supabase is not configured.');

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'azure',
    options: {
      redirectTo: AUTH_REDIRECT_URL,
      skipBrowserRedirect: true,
      scopes: 'email',
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (error) throw error;
  if (!data.url) {
    throw new Error('Microsoft sign-in did not return an authorization URL.');
  }

  await openUrl(data.url);
}
"@

$supabase = Replace-RegexOnce `
    $supabase `
    $azurePattern `
    $azureReplacement `
    "Microsoft/Azure sign-in"

# Email signup
$signupPattern = @"
export\s+async\s+function\s+signUpWithEmailPassword\s*\(\s*email:\s*string\s*,\s*password:\s*string\s*\)\s*\{.*?(?=\r?\nexport\s+async\s+function\s+resetPasswordForEmail)
"@

$signupReplacement = @"
export async function signUpWithEmailPassword(email: string, password: string) {
  if (!supabase) throw new Error('Supabase is not configured.');

  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: AUTH_REDIRECT_URL,
    },
  });

  if (error) throw error;
  return data;
}
"@

$supabase = Replace-RegexOnce `
    $supabase `
    $signupPattern `
    $signupReplacement `
    "email signup"

# Make other desktop auth callbacks use the shared constant.
$supabase = $supabase.Replace(
    "redirectTo: 'digitalbalance://auth/callback'",
    "redirectTo: AUTH_REDIRECT_URL"
)

Write-Utf8NoBom $supabaseTs $supabase

# ============================================================
# APP.TSX STARTUP / CLOSE
# ============================================================

$app = Get-Content -LiteralPath $appTsx -Raw -Encoding UTF8

# Find the closePrompt state regardless of spacing.
$closePromptPattern = "const\s+\[\s*closePrompt\s*,\s*setClosePrompt\s*\]\s*=\s*useState\(false\);"

if (-not [regex]::IsMatch($app, $closePromptPattern)) {
    throw "Could not find the closePrompt state in App.tsx."
}

# Add appReadyRef if it isn't already present.
if (-not [regex]::IsMatch($app, "const\s+appReadyRef\s*=\s*useRef\(false\);")) {

    $match = [regex]::Match(
        $app,
        $closePromptPattern,
        [System.Text.RegularExpressions.RegexOptions]::Singleline
    )

    if (-not $match.Success) {
        throw "Could not locate closePrompt state."
    }

    $replacement =
        $match.Value +
        "`r`n  const appReadyRef=useRef(false);"

    $app =
        $app.Substring(0, $match.Index) +
        $replacement +
        $app.Substring($match.Index + $match.Length)
}

# Replace the current close-request effect.
$closePattern = @"
useEffect\s*\(\s*\(\)\s*=>\s*\{\s*const\s+win\s*=\s*getCurrentWindow\(\)\s*;\s*let\s+off\s*:\s*\(\)\s*=>\s*void\)?\s*\|\s*undefined\s*;\s*void\s+win\.onCloseRequested\s*\(\s*\(event\)\s*=>\s*\{.*?\}\s*\)\.then\s*\(\s*\(cleanup\)\s*=>\s*\{\s*off\s*=\s*cleanup\s*;\s*\}\s*\)\s*;\s*return\s*\(\)\s*=>\s*\{\s*off\?\.\(\)\s*;\s*\}\s*;\s*\}\s*,\s*\[\s*\]\s*\)\s*;
"@

# The old code can vary slightly, so use a narrower fallback if needed.
$closeMatch = [regex]::Match(
    $app,
    $closePattern,
    [System.Text.RegularExpressions.RegexOptions]::Singleline
)

if (-not $closeMatch.Success) {

    $closePatternFallback = @"
useEffect\s*\(\s*\(\)\s*=>\s*\{\s*const\s+win\s*=\s*getCurrentWindow\(\).*?setClosePrompt\(true\)\s*;\s*\}\s*\)\.then\(.*?\)\s*;\s*return\s*\(\)\s*=>\s*\{\s*off\?\.\(\)\s*;\s*\}\s*;\s*\}\s*,\s*\[\s*\]\s*\)\s*;
"@

    $closeMatch = [regex]::Match(
        $app,
        $closePatternFallback,
        [System.Text.RegularExpressions.RegexOptions]::Singleline
    )
}

if (-not $closeMatch.Success) {
    throw "Could not find the current window close handler in App.tsx."
}

$newCloseEffect = @"
const appIsReady =
    authReady &&
    profileReady &&
    !!data &&
    (!!session || !!offlineProfile);

  useEffect(() => {
    appReadyRef.current = appIsReady;
  }, [appIsReady]);

  useEffect(() => {
    const win = getCurrentWindow();
    let off: (() => void) | undefined;

    void win.onCloseRequested((event) => {
      if (allowCloseRef.current) return;

      // During startup, do not intercept the Windows close request.
      if (!appReadyRef.current) return;

      // After startup, respect the user's tray preference.
      if (dataRef.current?.settings.closeToTray === true) {
        event.preventDefault();
        setClosePrompt(true);
      }
    }).then((cleanup) => {
      off = cleanup;
    });

    return () => {
      off?.();
    };
  }, []);
"@

$app =
    $app.Substring(0, $closeMatch.Index) +
    $newCloseEffect +
    $app.Substring($closeMatch.Index + $closeMatch.Length)

Write-Utf8NoBom $appTsx $app

Write-Host ""
Write-Host "==============================================="
Write-Host "AUTH + STARTUP/CLOSE PATCH APPLIED SUCCESSFULLY"
Write-Host "==============================================="
Write-Host ""
Write-Host "Microsoft/Azure auth: patched"
Write-Host "Email signup redirect: patched"
Write-Host "Startup close handling: patched"
Write-Host "Offline startup behavior: preserved"
Write-Host ""