$ErrorActionPreference = 'Stop'

$root = "C:\Users\Angel Narh\Desktop\liba-bilancia-v1.4.3-package"
$appPath = Join-Path $root "src\App.tsx"
$supabasePath = Join-Path $root "src\lib\supabase.ts"

Write-Host "==============================================="
Write-Host "LIBA BILANCIA V1.8.1 ONLINE STATUS FINAL FIX"
Write-Host "==============================================="

if (-not (Test-Path $appPath)) {
    throw "Could not find src\App.tsx"
}

if (-not (Test-Path $supabasePath)) {
    throw "Could not find src\lib\supabase.ts"
}

$app = [System.IO.File]::ReadAllText($appPath)
$supabase = [System.IO.File]::ReadAllText($supabasePath)

$stamp = Get-Date -Format "yyyyMMddHHmmss"

$appBackup = "$appPath.bak-before-online-status-final-$stamp"
$supabaseBackup = "$supabasePath.bak-before-online-status-final-$stamp"

[System.IO.File]::Copy($appPath, $appBackup, $false)
[System.IO.File]::Copy($supabasePath, $supabaseBackup, $false)

Write-Host "Backup: $appBackup"
Write-Host "Backup: $supabaseBackup"

# ============================================================
# 1. Harden updateProfileOnlineStatus()
# ============================================================

$oldOnlineFunction = @'
export async function updateProfileOnlineStatus(enabled: boolean): Promise<boolean> {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  const { data, error } = await supabase.rpc('set_profile_online_status', {
    p_enabled: Boolean(enabled),
  });
  if (error) throw error;
  return Boolean(data);
}
'@

$newOnlineFunction = @'
export async function updateProfileOnlineStatus(enabled: boolean): Promise<boolean> {
  if (!supabase) throw new Error('Supabase is not configured yet.');

  const value = Boolean(enabled);

  // Preferred path: authenticated RPC.
  const rpcResult = await supabase.rpc('set_profile_online_status', {
    p_enabled: value,
  });

  if (!rpcResult.error && rpcResult.data !== null && rpcResult.data !== undefined) {
    return Boolean(rpcResult.data);
  }

  // Fallback path: direct update for older API-schema caches.
  const { data: auth } = await supabase.auth.getUser();

  if (!auth.user) {
    throw rpcResult.error ?? new Error('You are not signed in.');
  }

  const now = new Date().toISOString();

  const direct = await supabase
    .from('profiles')
    .update({
      show_online_status: value,
      last_seen_at: value ? now : null,
      updated_at: now,
    })
    .eq('id', auth.user.id)
    .select('show_online_status')
    .maybeSingle();

  if (direct.error) {
    throw rpcResult.error ?? direct.error;
  }

  return direct.data?.show_online_status !== false;
}
'@

if (-not $supabase.Contains($oldOnlineFunction)) {
    throw "Could not locate updateProfileOnlineStatus(). No files changed."
}

$supabase = $supabase.Replace(
    $oldOnlineFunction,
    $newOnlineFunction
)

# ============================================================
# 2. Add show_online_status to leaderboard row type
# ============================================================

$oldLeaderboardType = @'
type AvatarLeaderboardRow = LeaderboardRow & {
  avatar_url?: string | null;
  created_at?: string | null;
  equipped_frame?: string | null;
};
'@

$newLeaderboardType = @'
type AvatarLeaderboardRow = LeaderboardRow & {
  avatar_url?: string | null;
  created_at?: string | null;
  equipped_frame?: string | null;
  show_online_status?: boolean;
};
'@

if (-not $app.Contains($oldLeaderboardType)) {
    throw "Could not locate AvatarLeaderboardRow type. No files changed."
}

$app = $app.Replace(
    $oldLeaderboardType,
    $newLeaderboardType
)

# ============================================================
# 3. Replace presence tracking effect
# ============================================================

$oldPresenceEffect = @'
  useEffect(()=>{
    if(!isOnline||!user||!supabase){setOnlineUserIds(new Set());return;}
    let active=true;
    const channel=supabase.channel('leaderboard-presence',{config:{presence:{key:user.id}}});
    let subscribed=false;
    const updatePresence=()=>{
      const ids=new Set<string>();
      for(const presences of Object.values(channel.presenceState())){
        for(const presence of presences){
          const id=(presence as {user_id?:unknown}).user_id;
          if(typeof id==='string')ids.add(id);
        }
      }
      if(active)setOnlineUserIds(ids);
    };
    const updateActivity=()=>{
      if(!subscribed)return;
      if(document.visibilityState==='visible'&&document.hasFocus()){
        void channel.track({user_id:user.id,active_at:new Date().toISOString()});
      }else{
        void channel.untrack();
      }
    };
    channel.on('presence',{event:'sync'},updatePresence).subscribe(status=>{
      if(status==='SUBSCRIBED'){subscribed=true;updateActivity();}
    });
    document.addEventListener('visibilitychange',updateActivity);
    window.addEventListener('focus',updateActivity);
    window.addEventListener('blur',updateActivity);
    return()=>{active=false;subscribed=false;document.removeEventListener('visibilitychange',updateActivity);window.removeEventListener('focus',updateActivity);window.removeEventListener('blur',updateActivity);void channel.untrack();void supabase?.removeChannel(channel);};
  },[isOnline,user?.id]);
'@

$newPresenceEffect = @'
  useEffect(()=>{
    if(!isOnline||!user||!supabase){setOnlineUserIds(new Set());return;}
    let active=true;
    const channel=supabase.channel('leaderboard-presence',{config:{presence:{key:user.id}}});
    let subscribed=false;

    const updatePresence=()=>{
      const ids=new Set<string>();

      for(const presences of Object.values(channel.presenceState())){
        for(const presence of presences){
          const entry = presence as {
            user_id?: unknown;
            show_online_status?: unknown;
          };

          const id = entry.user_id;

          if(
            typeof id==='string' &&
            entry.show_online_status !== false
          ){
            ids.add(id);
          }
        }
      }

      if(active)setOnlineUserIds(ids);
    };

    const updateActivity=()=>{
      if(!subscribed)return;

      if(
        showOnlineStatus &&
        document.visibilityState==='visible' &&
        document.hasFocus()
      ){
        void channel.track({
          user_id:user.id,
          active_at:new Date().toISOString(),
          show_online_status:true,
        });
      }else{
        void channel.untrack();
      }
    };

    channel
      .on('presence',{event:'sync'},updatePresence)
      .subscribe(status=>{
        if(status==='SUBSCRIBED'){
          subscribed=true;
          updateActivity();
        }
      });

    document.addEventListener('visibilitychange',updateActivity);
    window.addEventListener('focus',updateActivity);
    window.addEventListener('blur',updateActivity);

    return()=>{
      active=false;
      subscribed=false;
      document.removeEventListener('visibilitychange',updateActivity);
      window.removeEventListener('focus',updateActivity);
      window.removeEventListener('blur',updateActivity);
      void channel.untrack();
      void supabase?.removeChannel(channel);
    };
  },[isOnline,user?.id,showOnlineStatus]);
'@

if (-not $app.Contains($oldPresenceEffect)) {
    throw "Could not locate the existing leaderboard presence effect. No files changed."
}

$app = $app.Replace(
    $oldPresenceEffect,
    $newPresenceEffect
)

# ============================================================
# 4. Make leaderboard dots respect privacy
# ============================================================

$oldDot =
"onlineUserIds.has(row.user_id)&&<i className=""leaderboard-presence-dot"""

$newDot =
"onlineUserIds.has(row.user_id)&&row.show_online_status !== false&&<i className=""leaderboard-presence-dot"""

$count = ([regex]::Matches(
    $app,
    [regex]::Escape($oldDot)
)).Count

if ($count -lt 2) {
    throw "Could not locate both leaderboard online indicators. Found $count. No files changed."
}

$app = $app.Replace(
    $oldDot,
    $newDot
)

# ============================================================
# 5. Validation
# ============================================================

if (-not $supabase.Contains("supabase.rpc('set_profile_online_status'")) {
    throw "Validation failed: RPC update path missing."
}

if (-not $supabase.Contains("show_online_status: value")) {
    throw "Validation failed: direct fallback update missing."
}

if (-not $app.Contains("show_online_status?: boolean;")) {
    throw "Validation failed: leaderboard privacy field missing."
}

if (-not $app.Contains("showOnlineStatus &&")) {
    throw "Validation failed: OFF state does not stop presence tracking."
}

if (-not $app.Contains("show_online_status:true")) {
    throw "Validation failed: presence payload is missing privacy state."
}

if (-not $app.Contains("},[isOnline,user?.id,showOnlineStatus]);")) {
    throw "Validation failed: presence effect dependency was not updated."
}

if (-not $app.Contains(
    "onlineUserIds.has(row.user_id)&&row.show_online_status !== false"
)) {
    throw "Validation failed: leaderboard privacy filter missing."
}

# ============================================================
# 6. Write
# ============================================================

[System.IO.File]::WriteAllText(
    $supabasePath,
    $supabase,
    [System.Text.UTF8Encoding]::new($false)
)

[System.IO.File]::WriteAllText(
    $appPath,
    $app,
    [System.Text.UTF8Encoding]::new($false)
)

Write-Host ''
Write-Host 'SUCCESS.'
Write-Host ''
Write-Host 'Fixed:'
Write-Host '  - Online status RPC has direct-update fallback'
Write-Host '  - OFF status stops presence tracking'
Write-Host '  - Presence advertises privacy state'
Write-Host '  - Other users hidden status is respected'
Write-Host '  - Leaderboard online dots respect privacy'
Write-Host ''
Write-Host 'Now run:'
Write-Host '  npm.cmd run build'
Write-Host ''