-- Allow a new session to supersede only an abandoned server-active session.
-- Time after its last heartbeat is never credited.
begin;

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

  update public.verified_focus_sessions
  set accumulated_seconds = accumulated_seconds +
        greatest(0, floor(extract(epoch from (last_heartbeat_at - active_started_at)))::integer),
      active_started_at = null,
      status = 'paused'
  where user_id = v_user_id
    and status = 'active'
    and last_heartbeat_at < now() - interval '3 minutes';

  insert into public.verified_focus_sessions
    (user_id, mode, planned_minutes, status, started_at, active_started_at, last_heartbeat_at)
  values
    (v_user_id, p_mode, p_planned_minutes, 'active', now(), now(), now())
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.start_verified_focus_session(text, integer) from public, anon;
grant execute on function public.start_verified_focus_session(text, integer) to authenticated;

commit;
