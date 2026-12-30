create or replace function public.start_wellbeing_point_session(p_activity_id text)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
  v_timezone text;
  v_today date;
  v_required integer;
  v_session uuid;
  v_count integer;
  v_same_count integer;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  v_required := case p_activity_id
    when 'box-breathing' then 180
    when 'grounding-5' then 240
    when 'desk-stretch' then 360
    when 'morning-flow' then 480
    when 'march-break' then 300
    when 'balance-break' then 240
    when 'walk-reset' then 600
    when 'desk-reset' then 180
    else null end;
  if v_required is null then raise exception 'Invalid wellbeing activity'; end if;

  select coalesce(p.timezone_name,'UTC') into v_timezone
  from public.profiles p where p.id=v_user for update;
  if not found then raise exception 'Profile is missing'; end if;
  v_today := (now() at time zone v_timezone)::date;

  -- A desktop restart may leave a previous session open. Retire it before
  -- opening a new one so a stale row cannot lock the user's next activity.
  update public.wellbeing_point_sessions
  set status='cancelled',active_started_at=null
  where user_id=v_user and status in ('active','paused');

  select count(*)::integer into v_count
  from public.wellbeing_point_sessions s
  where s.user_id=v_user and s.status='completed' and s.completed_at is not null
    and (s.completed_at at time zone v_timezone)::date=v_today;
  select count(*)::integer into v_same_count
  from public.wellbeing_point_sessions s
  where s.user_id=v_user and s.status='completed' and s.completed_at is not null
    and s.activity_id=p_activity_id
    and (s.completed_at at time zone v_timezone)::date=v_today;
  if v_count>=3 then raise exception 'Daily wellbeing limit reached'; end if;
  if v_same_count>=2 then raise exception 'Activity already completed twice today'; end if;

  insert into public.wellbeing_point_sessions(user_id,activity_id,required_seconds,active_started_at)
  values(v_user,p_activity_id,v_required,now()) returning id into v_session;
  return v_session;
end;
$function$;

revoke all on function public.start_wellbeing_point_session(text) from public,anon;
grant execute on function public.start_wellbeing_point_session(text) to authenticated;