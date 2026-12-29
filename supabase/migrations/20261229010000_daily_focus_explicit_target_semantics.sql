-- Correct daily Focus target semantics:
-- automatic preference sync must not lock the reward target; the first
-- explicit target change wins even if an earlier eligibility check created
-- a provisional snapshot. Profile row locking serializes changes vs claims.
begin;

alter table public.daily_focus_reward_targets
  add column if not exists explicitly_set boolean not null default false;

create or replace function public.sync_activity_reward_settings(
  p_daily_focus_target_minutes integer,
  p_timezone text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_daily_focus_target_minutes is null
     or p_daily_focus_target_minutes < 5
     or p_daily_focus_target_minutes > 600 then
    raise exception 'Daily Focus target must be between 5 and 600 minutes';
  end if;
  if p_timezone is null or length(p_timezone) > 64
     or not exists (
       select 1 from pg_catalog.pg_timezone_names z where z.name = p_timezone
     ) then
    raise exception 'Choose a valid time zone';
  end if;

  update public.profiles
  set daily_focus_target_minutes = p_daily_focus_target_minutes,
      timezone_name = p_timezone,
      updated_at = now()
  where id = v_user;

  if not found then raise exception 'Profile is missing'; end if;
end;
$$;

create or replace function public.set_daily_focus_reward_target(
  p_daily_focus_target_minutes integer,
  p_timezone text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_local_date date;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_daily_focus_target_minutes is null
     or p_daily_focus_target_minutes < 5
     or p_daily_focus_target_minutes > 600 then
    raise exception 'Daily Focus target must be between 5 and 600 minutes';
  end if;
  if p_timezone is null or length(p_timezone) > 64
     or not exists (
       select 1 from pg_catalog.pg_timezone_names z where z.name = p_timezone
     ) then
    raise exception 'Choose a valid time zone';
  end if;

  v_local_date := (now() at time zone p_timezone)::date;

  -- Updating the profile first takes the same row lock used by the claim RPC.
  update public.profiles
  set daily_focus_target_minutes = p_daily_focus_target_minutes,
      timezone_name = p_timezone,
      updated_at = now()
  where id = v_user;
  if not found then raise exception 'Profile is missing'; end if;

  insert into public.daily_focus_reward_targets
    (user_id, local_date, target_minutes, timezone_name, explicitly_set)
  values
    (v_user, v_local_date, p_daily_focus_target_minutes, p_timezone, true)
  on conflict (user_id, local_date) do update
    set target_minutes = excluded.target_minutes,
        timezone_name = excluded.timezone_name,
        explicitly_set = true
    where not public.daily_focus_reward_targets.explicitly_set;
end;
$$;

create or replace function public.claim_activity_reward(p_action text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_target integer;
  v_timezone text;
  v_local_now timestamp without time zone;
  v_today date;
  v_week_start date;
  v_period_start date;
  v_eligible boolean := false;
  v_points integer;
  v_coins integer;
  v_claim_id uuid;
  v_focus_minutes integer;
  v_focus_count integer;
  v_focus_days integer;
  v_event_time timestamptz := now();
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_action is null or p_action not in (
    'daily_checkin', 'daily_focus_goal', 'three_focus_sessions', 'weekly_consistency'
  ) then
    raise exception 'Invalid activity reward';
  end if;

  -- Serialize target changes and the first daily reward evaluation.
  select coalesce(p.daily_focus_target_minutes, 60),
         coalesce(p.timezone_name, 'UTC')
  into v_target, v_timezone
  from public.profiles p
  where p.id = v_user
  for update;

  if not found then raise exception 'Profile is missing'; end if;

  v_local_now := now() at time zone v_timezone;
  v_today := v_local_now::date;

  -- Backfill a snapshot if an older client calls the claim RPC before syncing
  -- its settings. The first snapshot for this local date is immutable.
  if p_action = 'daily_focus_goal' then
    insert into public.daily_focus_reward_targets
      (user_id, local_date, target_minutes, timezone_name, explicitly_set)
    values (v_user, v_today, v_target, v_timezone, false)
    on conflict (user_id, local_date) do nothing;

    select t.target_minutes, t.timezone_name
    into v_target, v_timezone
    from public.daily_focus_reward_targets t
    where t.user_id = v_user and t.local_date = v_today;

    v_local_now := now() at time zone v_timezone;
    v_today := v_local_now::date;
  end if;

  v_week_start := pg_catalog.date_trunc('week', v_local_now)::date;
  v_period_start := case when p_action = 'weekly_consistency'
    then v_week_start else v_today end;

  if p_action = 'daily_checkin' then
    v_eligible := true;
  elsif p_action = 'daily_focus_goal' then
    select coalesce(sum(s.planned_minutes), 0)::integer
    into v_focus_minutes
    from public.verified_focus_sessions s
    where s.user_id = v_user
      and s.status = 'completed'
      and s.completed_at is not null
      and (s.completed_at at time zone v_timezone)::date = v_today;
    v_eligible := v_focus_minutes >= v_target;

    if v_eligible then
      select q.completed_at into v_event_time
      from (
        select s.completed_at,
               sum(s.planned_minutes) over (order by s.completed_at, s.id) as cumulative_minutes
        from public.verified_focus_sessions s
        where s.user_id = v_user
          and s.status = 'completed'
          and s.completed_at is not null
          and (s.completed_at at time zone v_timezone)::date = v_today
      ) q
      where q.cumulative_minutes >= v_target
      order by q.completed_at
      limit 1;
    end if;
  elsif p_action = 'three_focus_sessions' then
    select count(*)::integer
    into v_focus_count
    from public.verified_focus_sessions s
    where s.user_id = v_user
      and s.status = 'completed'
      and s.completed_at is not null
      and (s.completed_at at time zone v_timezone)::date = v_today;
    v_eligible := v_focus_count >= 3;

    if v_eligible then
      select q.completed_at into v_event_time
      from (
        select s.completed_at,
               row_number() over (order by s.completed_at, s.id) as session_number
        from public.verified_focus_sessions s
        where s.user_id = v_user
          and s.status = 'completed'
          and s.completed_at is not null
          and (s.completed_at at time zone v_timezone)::date = v_today
      ) q
      where q.session_number = 3
      order by q.completed_at
      limit 1;
    end if;
  else
    select count(distinct (s.completed_at at time zone v_timezone)::date)::integer
    into v_focus_days
    from public.verified_focus_sessions s
    where s.user_id = v_user
      and s.status = 'completed'
      and s.completed_at is not null
      and (s.completed_at at time zone v_timezone)::date >= v_week_start
      and (s.completed_at at time zone v_timezone)::date < v_week_start + 7;
    v_eligible := v_focus_days >= 5;

    if v_eligible then
      select max(day_first_completed) into v_event_time
      from (
        select min(s.completed_at) as day_first_completed
        from public.verified_focus_sessions s
        where s.user_id = v_user
          and s.status = 'completed'
          and s.completed_at is not null
          and (s.completed_at at time zone v_timezone)::date >= v_week_start
          and (s.completed_at at time zone v_timezone)::date < v_week_start + 7
        group by (s.completed_at at time zone v_timezone)::date
        order by (s.completed_at at time zone v_timezone)::date
        limit 5
      ) completed_days;
    end if;
  end if;

  if not v_eligible then
    return jsonb_build_object('claimed', false, 'already_claimed', false, 'points', 0, 'coins', 0);
  end if;

  case p_action
    when 'daily_checkin' then v_points := 1; v_coins := 10;
    when 'daily_focus_goal' then v_points := 2; v_coins := 15;
    when 'three_focus_sessions' then v_points := 3; v_coins := 20;
    when 'weekly_consistency' then v_points := 8; v_coins := 50;
  end case;

  insert into public.activity_reward_claims
    (user_id, action, period_start, points, coins)
  values
    (v_user, p_action, v_period_start, v_points, v_coins)
  on conflict (user_id, action, period_start) do nothing
  returning id into v_claim_id;

  if v_claim_id is null then
    return jsonb_build_object('claimed', false, 'already_claimed', true, 'points', 0, 'coins', 0);
  end if;

  update public.profiles
  set points = coalesce(points, 0) + v_points,
      updated_at = now()
  where id = v_user;

  if not found then raise exception 'Profile is missing'; end if;

  perform public.add_season_points(v_user, v_points, v_event_time);

  return jsonb_build_object(
    'claimed', true,
    'already_claimed', false,
    'points', v_points,
    'coins', v_coins,
    'grant_id', v_claim_id
  );
end;
$$;


revoke all on function public.sync_activity_reward_settings(integer, text) from public, anon;
revoke all on function public.set_daily_focus_reward_target(integer, text) from public, anon;
revoke all on function public.claim_activity_reward(text) from public, anon;
grant execute on function public.sync_activity_reward_settings(integer, text) to authenticated;
grant execute on function public.set_daily_focus_reward_target(integer, text) to authenticated;
grant execute on function public.claim_activity_reward(text) to authenticated;

commit;
