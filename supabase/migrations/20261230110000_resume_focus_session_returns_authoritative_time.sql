-- Return the server-authoritative remaining time when recovering a verified Focus session.
-- Stale recovery intentionally excludes time after the last heartbeat. The client must
-- reconcile its locally saved countdown to this value or it can finish before the server.
begin;

create or replace function public.resume_verified_focus_session_with_time(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.verified_focus_sessions;
  v_verified_seconds integer;
begin
  if v_user_id is null then raise exception 'Not authenticated'; end if;

  select * into v_session
  from public.verified_focus_sessions
  where id = p_session_id and user_id = v_user_id
  for update;

  if not found then
    return jsonb_build_object('resumed', false, 'remaining_seconds', null);
  end if;

  if v_session.status = 'active' then
    if v_session.last_heartbeat_at is not null
       and v_session.last_heartbeat_at >= now() - interval '3 minutes' then
      v_verified_seconds := v_session.accumulated_seconds +
        greatest(0, floor(extract(epoch from (now() - v_session.active_started_at)))::integer);
      return jsonb_build_object(
        'resumed', true,
        'remaining_seconds', greatest(0, v_session.planned_minutes * 60 - v_verified_seconds)
      );
    end if;

    -- Only credit active time up to the last server heartbeat.
    v_verified_seconds := v_session.accumulated_seconds +
      greatest(0, floor(extract(epoch from (v_session.last_heartbeat_at - v_session.active_started_at)))::integer);

    update public.verified_focus_sessions
    set accumulated_seconds = v_verified_seconds,
        active_started_at = now(),
        last_heartbeat_at = now()
    where id = p_session_id;

    return jsonb_build_object(
      'resumed', true,
      'remaining_seconds', greatest(0, v_session.planned_minutes * 60 - v_verified_seconds)
    );
  end if;

  if v_session.status <> 'paused' then
    return jsonb_build_object('resumed', false, 'remaining_seconds', null);
  end if;

  if v_session.last_heartbeat_at is null
     or v_session.last_heartbeat_at < now() - interval '24 hours' then
    update public.verified_focus_sessions
    set status = 'cancelled',
        active_started_at = null
    where id = p_session_id;
    return jsonb_build_object('resumed', false, 'remaining_seconds', null);
  end if;

  update public.verified_focus_sessions
  set status = 'active',
      active_started_at = now(),
      last_heartbeat_at = now()
  where id = p_session_id;

  return jsonb_build_object(
    'resumed', true,
    'remaining_seconds', greatest(0, v_session.planned_minutes * 60 - v_session.accumulated_seconds)
  );
end;
$$;

revoke execute on function public.resume_verified_focus_session_with_time(uuid) from public, anon;
grant execute on function public.resume_verified_focus_session_with_time(uuid) to authenticated;

commit;
