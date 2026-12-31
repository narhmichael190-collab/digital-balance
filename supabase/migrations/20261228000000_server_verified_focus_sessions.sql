-- Server-verified Focus sessions.
-- The server owns the mode, planned duration, and timing used for leaderboard points.
begin;

create table if not exists public.verified_focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('Casual', 'Smart', 'Deep Focus')),
  planned_minutes integer not null check (planned_minutes between 5 and 480),
  status text not null default 'active'
    check (status in ('active', 'paused', 'completed', 'cancelled')),
  started_at timestamptz not null default now(),
  active_started_at timestamptz,
  last_heartbeat_at timestamptz,
  accumulated_seconds integer not null default 0 check (accumulated_seconds >= 0),
  points_awarded integer not null default 0 check (points_awarded >= 0),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists verified_focus_sessions_user_created_idx
  on public.verified_focus_sessions (user_id, created_at desc);

create unique index if not exists verified_focus_sessions_one_active_per_user
  on public.verified_focus_sessions (user_id)
  where status = 'active';

alter table public.verified_focus_sessions enable row level security;
revoke all on public.verified_focus_sessions from public, anon, authenticated;

create or replace function public.start_verified_focus_session(
  p_mode text,
  p_planned_minutes integer
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_id uuid;
begin
  if v_user_id is null then raise exception 'Not authenticated'; end if;
  if p_mode not in ('Casual', 'Smart', 'Deep Focus') then raise exception 'Invalid Focus mode'; end if;
  if p_planned_minutes is null or p_planned_minutes < 5 or p_planned_minutes > 480 then
    raise exception 'Focus duration must be between 5 and 480 minutes';
  end if;

  insert into public.verified_focus_sessions
    (user_id, mode, planned_minutes, status, started_at, active_started_at, last_heartbeat_at)
  values
    (v_user_id, p_mode, p_planned_minutes, 'active', now(), now(), now())
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.heartbeat_verified_focus_session(p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.verified_focus_sessions;
begin
  if v_user_id is null then raise exception 'Not authenticated'; end if;
  select * into v_session
  from public.verified_focus_sessions
  where id = p_session_id and user_id = v_user_id
  for update;

  if not found or v_session.status <> 'active' then return false; end if;

  if v_session.last_heartbeat_at < now() - interval '3 minutes' then
    update public.verified_focus_sessions
    set accumulated_seconds = accumulated_seconds +
          greatest(0, floor(extract(epoch from (last_heartbeat_at - active_started_at)))::integer),
        active_started_at = null,
        status = 'paused'
    where id = p_session_id;
    return false;
  end if;

  update public.verified_focus_sessions
  set last_heartbeat_at = now()
  where id = p_session_id;
  return true;
end;
$$;

create or replace function public.pause_verified_focus_session(p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.verified_focus_sessions;
  v_stop_at timestamptz;
begin
  if v_user_id is null then raise exception 'Not authenticated'; end if;
  select * into v_session
  from public.verified_focus_sessions
  where id = p_session_id and user_id = v_user_id
  for update;

  if not found then return false; end if;
  if v_session.status = 'paused' then return true; end if;
  if v_session.status <> 'active' then return false; end if;

  v_stop_at := case
    when v_session.last_heartbeat_at < now() - interval '3 minutes' then v_session.last_heartbeat_at
    else now()
  end;

  update public.verified_focus_sessions
  set accumulated_seconds = accumulated_seconds +
        greatest(0, floor(extract(epoch from (v_stop_at - active_started_at)))::integer),
      active_started_at = null,
      status = 'paused'
  where id = p_session_id;
  return true;
end;
$$;

create or replace function public.resume_verified_focus_session(p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.verified_focus_sessions;
begin
  if v_user_id is null then raise exception 'Not authenticated'; end if;
  select * into v_session
  from public.verified_focus_sessions
  where id = p_session_id and user_id = v_user_id
  for update;

  if not found then return false; end if;
  if v_session.status = 'active' then
    if v_session.last_heartbeat_at >= now() - interval '3 minutes' then
      return false;
    end if;

    -- Recover only time up to the last server heartbeat; discard the unverified gap.
    update public.verified_focus_sessions
    set accumulated_seconds = accumulated_seconds +
          greatest(0, floor(extract(epoch from (last_heartbeat_at - active_started_at)))::integer),
        active_started_at = now(),
        last_heartbeat_at = now()
    where id = p_session_id;
    return true;
  end if;

  if v_session.status <> 'paused' then return false; end if;

  update public.verified_focus_sessions
  set status = 'active', active_started_at = now(), last_heartbeat_at = now()
  where id = p_session_id;
  return true;
end;
$$;

create or replace function public.complete_verified_focus_session(p_session_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.verified_focus_sessions;
  v_total_seconds integer;
  v_points integer;
begin
  if v_user_id is null then raise exception 'Not authenticated'; end if;
  select * into v_session
  from public.verified_focus_sessions
  where id = p_session_id and user_id = v_user_id
  for update;

  if not found then return 0; end if;
  if v_session.status = 'completed' then return v_session.points_awarded; end if;
  if v_session.status <> 'active' then return 0; end if;

  if v_session.last_heartbeat_at < now() - interval '3 minutes' then
    update public.verified_focus_sessions
    set accumulated_seconds = accumulated_seconds +
          greatest(0, floor(extract(epoch from (last_heartbeat_at - active_started_at)))::integer),
        active_started_at = null,
        status = 'paused'
    where id = p_session_id;
    return 0;
  end if;

  v_total_seconds := v_session.accumulated_seconds +
    greatest(0, floor(extract(epoch from (now() - v_session.active_started_at)))::integer);

  if v_total_seconds < v_session.planned_minutes * 60 then
    update public.verified_focus_sessions
    set status = 'cancelled', active_started_at = null
    where id = p_session_id;
    return 0;
  end if;

  v_points := round(v_session.planned_minutes *
    case v_session.mode
      when 'Deep Focus' then 2.0
      when 'Casual' then 1.0
      else 1.5
    end)::integer;

  update public.profiles
  set points = coalesce(points, 0) + v_points, updated_at = now()
  where id = v_user_id;
  if not found then raise exception 'Profile is missing'; end if;

  perform public.add_season_points(v_user_id, v_points, v_session.started_at);

  update public.verified_focus_sessions
  set status = 'completed',
      active_started_at = null,
      accumulated_seconds = v_total_seconds,
      points_awarded = v_points,
      completed_at = now()
  where id = p_session_id;

  return v_points;
end;
$$;

create or replace function public.cancel_verified_focus_session(p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Not authenticated'; end if;
  update public.verified_focus_sessions
  set status = 'cancelled', active_started_at = null
  where id = p_session_id
    and user_id = v_user_id
    and status in ('active', 'paused');
  return found;
end;
$$;

revoke all on function public.start_verified_focus_session(text, integer) from public, anon;
revoke all on function public.heartbeat_verified_focus_session(uuid) from public, anon;
revoke all on function public.pause_verified_focus_session(uuid) from public, anon;
revoke all on function public.resume_verified_focus_session(uuid) from public, anon;
revoke all on function public.complete_verified_focus_session(uuid) from public, anon;
revoke all on function public.cancel_verified_focus_session(uuid) from public, anon;

grant execute on function public.start_verified_focus_session(text, integer) to authenticated;
grant execute on function public.heartbeat_verified_focus_session(uuid) to authenticated;
grant execute on function public.pause_verified_focus_session(uuid) to authenticated;
grant execute on function public.resume_verified_focus_session(uuid) to authenticated;
grant execute on function public.complete_verified_focus_session(uuid) to authenticated;
grant execute on function public.cancel_verified_focus_session(uuid) to authenticated;

commit;
