-- Recover interrupted verified Focus sessions without crediting time after the last heartbeat.
-- Also disable the legacy client-asserted v2 points endpoint.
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
    -- A prior app process may have stopped. Preserve only server-heartbeated time.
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

revoke all on function public.resume_verified_focus_session(uuid) from public, anon;
grant execute on function public.resume_verified_focus_session(uuid) to authenticated;

revoke all on function public.sync_offline_focus_points_v2(text, integer, text, timestamptz)
  from public, anon, authenticated;

commit;
