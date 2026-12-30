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
  v_season_points_awarded boolean := false;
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

  select exists (
    select 1 from public.seasons s
    where s.starts_at <= v_event_time
      and v_event_time <= s.ends_at
      and now() <= s.ends_at + s.sync_grace
  ) into v_season_points_awarded;

  return jsonb_build_object(
    'eligible',true,
    'claimed',true,
    'already_claimed',false,
    'points',v_points,
    'season_points_awarded',v_season_points_awarded,
    'claim_id',v_claim_id
  );
end;
$function$;

revoke all on function public.claim_challenge_points(text) from public,anon;
grant execute on function public.claim_challenge_points(text) to authenticated;
