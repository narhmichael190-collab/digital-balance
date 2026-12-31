-- Expire abandoned server-verified Focus pauses after 24 hours.
-- Keep session rows for audit; expired sessions never award points.
begin;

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
      last_heartbeat_at = now(),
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
    -- A still-fresh active session should not be resumed twice.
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

  if v_session.last_heartbeat_at is null
     or v_session.last_heartbeat_at < now() - interval '24 hours' then
    update public.verified_focus_sessions
    set status = 'cancelled',
        active_started_at = null
    where id = p_session_id;
    return false;
  end if;

  update public.verified_focus_sessions
  set status = 'active', active_started_at = now(), last_heartbeat_at = now()
  where id = p_session_id;
  return true;
end;
$$;

commit;
