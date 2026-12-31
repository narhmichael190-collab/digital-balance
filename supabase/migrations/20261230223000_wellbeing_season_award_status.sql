create or replace function public.complete_wellbeing_point_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid:=auth.uid();
  v_row public.wellbeing_point_sessions;
  v_timezone text;
  v_today date;
  v_count integer;
  v_same_count integer;
  v_elapsed integer;
  v_season_awarded boolean := false;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  select coalesce(p.timezone_name,'UTC') into v_timezone
  from public.profiles p where p.id=v_user for update;
  if not found then raise exception 'Profile is missing'; end if;
  select * into v_row from public.wellbeing_point_sessions
  where id=p_session_id and user_id=v_user for update;
  if not found then raise exception 'Wellbeing session not found'; end if;
  if v_row.status='completed' then
    select exists (
      select 1 from public.seasons s
      where s.starts_at <= v_row.completed_at
        and v_row.completed_at <= s.ends_at
        and now() <= s.ends_at + s.sync_grace
    ) into v_season_awarded;
    return jsonb_build_object(
      'completed',true,'already_completed',true,'points',v_row.points_awarded,
      'season_points_awarded',v_season_awarded
    );
  end if;
  if v_row.status<>'active' then raise exception 'Wellbeing session is not active'; end if;

  v_elapsed:=least(v_row.required_seconds,v_row.accumulated_seconds+
    greatest(0,least(v_row.required_seconds,extract(epoch from (now()-v_row.active_started_at))::integer)));
  if v_elapsed<v_row.required_seconds then
    return jsonb_build_object('completed',false,'already_completed',false,'points',0,'remaining_seconds',v_row.required_seconds-v_elapsed);
  end if;

  v_today:=(now() at time zone v_timezone)::date;
  select count(*)::integer into v_count
  from public.wellbeing_point_sessions s
  where s.user_id=v_user and s.status='completed' and s.completed_at is not null
    and (s.completed_at at time zone v_timezone)::date=v_today;
  select count(*)::integer into v_same_count
  from public.wellbeing_point_sessions s
  where s.user_id=v_user and s.status='completed' and s.completed_at is not null
    and s.activity_id=v_row.activity_id
    and (s.completed_at at time zone v_timezone)::date=v_today;
  if v_count>=3 or v_same_count>=2 then
    update public.wellbeing_point_sessions set status='cancelled',active_started_at=null where id=p_session_id;
    return jsonb_build_object('completed',false,'already_completed',false,'points',0,'reason','daily_cap');
  end if;

  update public.wellbeing_point_sessions
  set status='completed',active_started_at=null,accumulated_seconds=v_elapsed,
      completed_at=now(),points_awarded=1
  where id=p_session_id;
  update public.profiles set points=coalesce(points,0)+1,updated_at=now() where id=v_user;
  perform public.add_season_points(v_user,1,now());
  select exists (
    select 1 from public.seasons s
    where s.starts_at <= now()
      and now() <= s.ends_at
      and now() <= s.ends_at + s.sync_grace
  ) into v_season_awarded;
  return jsonb_build_object(
    'completed',true,'already_completed',false,'points',1,
    'season_points_awarded',v_season_awarded
  );
end;
$function$;

revoke all on function public.complete_wellbeing_point_session(uuid) from public,anon;
grant execute on function public.complete_wellbeing_point_session(uuid) to authenticated;
