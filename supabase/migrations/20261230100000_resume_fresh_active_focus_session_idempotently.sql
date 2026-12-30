-- Treat an already-active, recently-heartbeating Focus session as successfully resumed.
-- App restarts can happen before the server's 3-minute heartbeat freshness window expires.
-- Returning false here made the client discard a valid session ID and continue locally
-- without server verification. This branch is idempotent: it does not change timestamps
-- or add elapsed time; it simply confirms that the session is already active.
begin;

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
    -- A fresh active session is already running; confirm it without restarting it.
    if v_session.last_heartbeat_at >= now() - interval '3 minutes' then
      return true;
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
