begin;

create table if not exists public.challenge_point_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  challenge_type text not null,
  period_start date not null,
  points integer not null check (points in (2, 4)),
  event_time timestamptz not null,
  created_at timestamptz not null default now(),
  unique (user_id, challenge_type, period_start),
  check (challenge_type in (
    'two-strong-sessions','three-sessions-today','ninety-minutes-today',
    'sixty-minutes-today','two-hours-today','streak-builder','five-day-streak',
    'five-days-week','three-sessions-week','five-sessions-week',
    'one-eighty-minutes-week','ten-sessions-week'
  ))
);
alter table public.challenge_point_claims enable row level security;
revoke all on public.challenge_point_claims from public, anon, authenticated;

create table if not exists public.wellbeing_point_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_id text not null check (activity_id in (
    'box-breathing','grounding-5','desk-stretch','morning-flow',
    'march-break','balance-break','walk-reset','desk-reset'
  )),
  required_seconds integer not null check (required_seconds between 180 and 600),
  status text not null default 'active' check (status in ('active','paused','completed','cancelled')),
  started_at timestamptz not null default now(),
  active_started_at timestamptz,
  accumulated_seconds integer not null default 0 check (accumulated_seconds >= 0),
  completed_at timestamptz,
  points_awarded integer not null default 0 check (points_awarded in (0,1)),
  created_at timestamptz not null default now()
);
create index if not exists wellbeing_point_sessions_user_completed_idx
  on public.wellbeing_point_sessions(user_id, completed_at)
  where status = 'completed';
create unique index if not exists wellbeing_point_sessions_one_open_per_user
  on public.wellbeing_point_sessions(user_id)
  where status in ('active','paused');
alter table public.wellbeing_point_sessions enable row level security;
revoke all on public.wellbeing_point_sessions from public, anon, authenticated;

create or replace function public.claim_challenge_points(p_challenge_type text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
  v_timezone text;
  v_local_now timestamp without time zone;
  v_today date;
  v_week_start date;
  v_period_start date;
  v_required integer;
  v_points integer;
  v_eligible boolean := false;
  v_event_time timestamptz;
  v_claim_id uuid;
  v_count integer := 0;
  v_total_seconds integer := 0;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_challenge_type is null or p_challenge_type not in (
    'two-strong-sessions','three-sessions-today','ninety-minutes-today',
    'sixty-minutes-today','two-hours-today','streak-builder','five-day-streak',
    'five-days-week','three-sessions-week','five-sessions-week',
    'one-eighty-minutes-week','ten-sessions-week'
  ) then raise exception 'Invalid challenge type'; end if;

  select coalesce(p.timezone_name,'UTC') into v_timezone
  from public.profiles p where p.id = v_user for update;
  if not found then raise exception 'Profile is missing'; end if;

  v_local_now := now() at time zone v_timezone;
  v_today := v_local_now::date;
  v_week_start := pg_catalog.date_trunc('week',v_local_now)::date;
  v_period_start := case
    when p_challenge_type in ('five-days-week','three-sessions-week','five-sessions-week','one-eighty-minutes-week','ten-sessions-week')
      then v_week_start else v_today end;
  v_points := case
    when p_challenge_type in ('streak-builder','five-day-streak') then 2
    when p_challenge_type in ('five-days-week','three-sessions-week','five-sessions-week','one-eighty-minutes-week','ten-sessions-week') then 4
    else 2 end;

  if p_challenge_type in ('two-strong-sessions','three-sessions-today','ninety-minutes-today','sixty-minutes-today','two-hours-today') then
    if p_challenge_type = 'two-strong-sessions' then
      v_required := 2;
      select count(*)::integer into v_count
      from public.verified_focus_sessions s
      where s.user_id=v_user and s.status='completed' and s.completed_at is not null
        and s.accumulated_seconds >= 1800
        and (s.completed_at at time zone v_timezone)::date=v_today;
      if v_count >= v_required then
        select q.completed_at into v_event_time from (
          select s.completed_at,row_number() over(order by s.completed_at,s.id) n
          from public.verified_focus_sessions s
          where s.user_id=v_user and s.status='completed' and s.completed_at is not null
            and s.accumulated_seconds >= 1800
            and (s.completed_at at time zone v_timezone)::date=v_today
        ) q where q.n=v_required;
      end if;
    elsif p_challenge_type = 'three-sessions-today' then
      v_required := 3;
      select count(*)::integer into v_count
      from public.verified_focus_sessions s
      where s.user_id=v_user and s.status='completed' and s.completed_at is not null
        and (s.completed_at at time zone v_timezone)::date=v_today;
      if v_count >= v_required then
        select q.completed_at into v_event_time from (
          select s.completed_at,row_number() over(order by s.completed_at,s.id) n
          from public.verified_focus_sessions s
          where s.user_id=v_user and s.status='completed' and s.completed_at is not null
            and (s.completed_at at time zone v_timezone)::date=v_today
        ) q where q.n=v_required;
      end if;
    else
      v_required := case p_challenge_type when 'sixty-minutes-today' then 3600 when 'ninety-minutes-today' then 5400 else 7200 end;
      select coalesce(sum(s.accumulated_seconds),0)::integer into v_total_seconds
      from public.verified_focus_sessions s
      where s.user_id=v_user and s.status='completed' and s.completed_at is not null
        and (s.completed_at at time zone v_timezone)::date=v_today;
      if v_total_seconds >= v_required then
        select q.completed_at into v_event_time from (
          select s.completed_at,
            sum(s.accumulated_seconds) over(order by s.completed_at,s.id) total_seconds
          from public.verified_focus_sessions s
          where s.user_id=v_user and s.status='completed' and s.completed_at is not null
            and (s.completed_at at time zone v_timezone)::date=v_today
        ) q where q.total_seconds >= v_required order by q.completed_at limit 1;
      end if;
    end if;
    v_eligible := v_event_time is not null;

  elsif p_challenge_type in ('streak-builder','five-day-streak') then
    v_required := case when p_challenge_type='streak-builder' then 3 else 5 end;
    select count(*)::integer into v_count
    from generate_series(v_today-(v_required-1),v_today,interval '1 day') d(day)
    where exists (
      select 1 from public.verified_focus_sessions s
      where s.user_id=v_user and s.status='completed' and s.completed_at is not null
        and (s.completed_at at time zone v_timezone)::date=d.day::date
    );
    if v_count=v_required then
      select min(s.completed_at) into v_event_time
      from public.verified_focus_sessions s
      where s.user_id=v_user and s.status='completed' and s.completed_at is not null
        and (s.completed_at at time zone v_timezone)::date=v_today;
    end if;
    v_eligible := v_event_time is not null;

  else
    if p_challenge_type in ('five-days-week','three-sessions-week') then
      v_required := case when p_challenge_type='five-days-week' then 5 else 3 end;
      select count(*)::integer into v_count from (
        select (s.completed_at at time zone v_timezone)::date local_day
        from public.verified_focus_sessions s
        where s.user_id=v_user and s.status='completed' and s.completed_at is not null
          and (s.completed_at at time zone v_timezone)::date>=v_week_start
          and (s.completed_at at time zone v_timezone)::date<v_week_start+7
        group by 1
      ) days;
      if v_count>=v_required then
        select q.first_completed into v_event_time from (
          select min(s.completed_at) first_completed,
            row_number() over(order by (s.completed_at at time zone v_timezone)::date) day_number
          from public.verified_focus_sessions s
          where s.user_id=v_user and s.status='completed' and s.completed_at is not null
            and (s.completed_at at time zone v_timezone)::date>=v_week_start
            and (s.completed_at at time zone v_timezone)::date<v_week_start+7
          group by (s.completed_at at time zone v_timezone)::date
        ) q where q.day_number=v_required;
      end if;
    elsif p_challenge_type in ('five-sessions-week','ten-sessions-week') then
      v_required := case when p_challenge_type='five-sessions-week' then 5 else 10 end;
      select count(*)::integer into v_count
      from public.verified_focus_sessions s
      where s.user_id=v_user and s.status='completed' and s.completed_at is not null
        and (s.completed_at at time zone v_timezone)::date>=v_week_start
        and (s.completed_at at time zone v_timezone)::date<v_week_start+7;
      if v_count>=v_required then
        select q.completed_at into v_event_time from (
          select s.completed_at,row_number() over(order by s.completed_at,s.id) n
          from public.verified_focus_sessions s
          where s.user_id=v_user and s.status='completed' and s.completed_at is not null
            and (s.completed_at at time zone v_timezone)::date>=v_week_start
            and (s.completed_at at time zone v_timezone)::date<v_week_start+7
        ) q where q.n=v_required;
      end if;
    else
      v_required := 10800;
      select coalesce(sum(s.accumulated_seconds),0)::integer into v_total_seconds
      from public.verified_focus_sessions s
      where s.user_id=v_user and s.status='completed' and s.completed_at is not null
        and (s.completed_at at time zone v_timezone)::date>=v_week_start
        and (s.completed_at at time zone v_timezone)::date<v_week_start+7;
      if v_total_seconds>=v_required then
        select q.completed_at into v_event_time from (
          select s.completed_at,
            sum(s.accumulated_seconds) over(order by s.completed_at,s.id) total_seconds
          from public.verified_focus_sessions s
          where s.user_id=v_user and s.status='completed' and s.completed_at is not null
            and (s.completed_at at time zone v_timezone)::date>=v_week_start
            and (s.completed_at at time zone v_timezone)::date<v_week_start+7
        ) q where q.total_seconds>=v_required order by q.completed_at limit 1;
      end if;
    end if;
    v_eligible := v_event_time is not null;
  end if;

  if not v_eligible then
    return jsonb_build_object('eligible',false,'claimed',false,'already_claimed',false,'points',0);
  end if;

  insert into public.challenge_point_claims(user_id,challenge_type,period_start,points,event_time)
  values(v_user,p_challenge_type,v_period_start,v_points,v_event_time)
  on conflict(user_id,challenge_type,period_start) do nothing
  returning id into v_claim_id;

  if v_claim_id is null then
    return jsonb_build_object('eligible',true,'claimed',false,'already_claimed',true,'points',0);
  end if;

  update public.profiles set points=coalesce(points,0)+v_points,updated_at=now() where id=v_user;
  perform public.add_season_points(v_user,v_points,v_event_time);
  return jsonb_build_object('eligible',true,'claimed',true,'already_claimed',false,'points',v_points,'claim_id',v_claim_id);
end;
$function$;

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

  update public.wellbeing_point_sessions
  set status='cancelled',active_started_at=null
  where user_id=v_user and status in ('active','paused') and started_at < now()-interval '2 hours';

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

create or replace function public.pause_wellbeing_point_session(p_session_id uuid)
returns boolean
language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid:=auth.uid(); v_row public.wellbeing_point_sessions;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  select * into v_row from public.wellbeing_point_sessions
  where id=p_session_id and user_id=v_user for update;
  if not found or v_row.status<>'active' then return false; end if;
  update public.wellbeing_point_sessions
  set status='paused',active_started_at=null,
      accumulated_seconds=least(required_seconds,accumulated_seconds+
        greatest(0,least(required_seconds,extract(epoch from (now()-active_started_at))::integer)))
  where id=p_session_id and user_id=v_user;
  return true;
end;
$function$;

create or replace function public.resume_wellbeing_point_session(p_session_id uuid)
returns boolean
language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid:=auth.uid();
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  update public.wellbeing_point_sessions
  set status='active',active_started_at=now()
  where id=p_session_id and user_id=v_user and status='paused';
  return found;
end;
$function$;

create or replace function public.cancel_wellbeing_point_session(p_session_id uuid)
returns boolean
language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid:=auth.uid();
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  update public.wellbeing_point_sessions
  set status='cancelled',active_started_at=null
  where id=p_session_id and user_id=v_user and status in ('active','paused');
  return found;
end;
$function$;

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
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  select coalesce(p.timezone_name,'UTC') into v_timezone
  from public.profiles p where p.id=v_user for update;
  if not found then raise exception 'Profile is missing'; end if;
  select * into v_row from public.wellbeing_point_sessions
  where id=p_session_id and user_id=v_user for update;
  if not found then raise exception 'Wellbeing session not found'; end if;
  if v_row.status='completed' then
    return jsonb_build_object('completed',true,'already_completed',true,'points',v_row.points_awarded);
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
  return jsonb_build_object('completed',true,'already_completed',false,'points',1);
end;
$function$;

revoke all on function public.claim_challenge_points(text) from public,anon;
grant execute on function public.claim_challenge_points(text) to authenticated;
revoke all on function public.start_wellbeing_point_session(text) from public,anon;
grant execute on function public.start_wellbeing_point_session(text) to authenticated;
revoke all on function public.pause_wellbeing_point_session(uuid) from public,anon;
grant execute on function public.pause_wellbeing_point_session(uuid) to authenticated;
revoke all on function public.resume_wellbeing_point_session(uuid) from public,anon;
grant execute on function public.resume_wellbeing_point_session(uuid) to authenticated;
revoke all on function public.cancel_wellbeing_point_session(uuid) from public,anon;
grant execute on function public.cancel_wellbeing_point_session(uuid) to authenticated;
revoke all on function public.complete_wellbeing_point_session(uuid) from public,anon;
grant execute on function public.complete_wellbeing_point_session(uuid) to authenticated;

commit;