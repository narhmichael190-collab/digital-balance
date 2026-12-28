-- Weekly activity reward integration test.
-- Run ONLY in the isolated Digital Balance Testing project.
-- Replace the placeholder user UUID with a test account UUID from that project.
-- The outer transaction is always rolled back, so no sessions, points, or claims persist.

begin;

select set_config(
  'request.jwt.claim.sub',
  'REPLACE_WITH_TEST_PROJECT_USER_UUID',
  true
);

do $test$
declare
  v_user uuid := auth.uid();
  v_timezone text;
  v_week_start date;
  v_existing_days integer;
  v_target_day date;
  v_added integer := 0;
  v_result jsonb;
  v_claim_id uuid;
begin
  if v_user is null then
    raise exception 'Set the test project user UUID before running this test';
  end if;

  select coalesce(timezone_name, 'UTC')
    into v_timezone
  from public.profiles
  where id = v_user;

  if not found then
    raise exception 'Test user profile not found in this project';
  end if;

  v_week_start := date_trunc('week', now() at time zone v_timezone)::date;

  if exists (
    select 1
    from public.activity_reward_claims
    where user_id = v_user
      and action = 'weekly_consistency'
      and period_start = v_week_start
  ) then
    raise exception 'This test account already claimed weekly consistency this week; use a fresh test account or run next week';
  end if;

  select count(distinct (completed_at at time zone v_timezone)::date)::integer
    into v_existing_days
  from public.verified_focus_sessions
  where user_id = v_user
    and status = 'completed'
    and completed_at is not null
    and (completed_at at time zone v_timezone)::date >= v_week_start
    and (completed_at at time zone v_timezone)::date < v_week_start + 7;

  if v_existing_days > 4 then
    raise exception 'Test account already has % qualifying days; use a fresh test account', v_existing_days;
  end if;

  -- Add synthetic completed sessions until the account has exactly four
  -- distinct qualifying days in the current Monday-start week.
  for v_target_day in
    select d::date
    from generate_series(v_week_start, v_week_start + 6, interval '1 day') as d
    where not exists (
      select 1
      from public.verified_focus_sessions s
      where s.user_id = v_user
        and s.status = 'completed'
        and s.completed_at is not null
        and (s.completed_at at time zone v_timezone)::date = d::date
    )
    order by d
  loop
    exit when v_existing_days + v_added >= 4;

    insert into public.verified_focus_sessions (
      id, user_id, mode, planned_minutes, status, started_at,
      active_started_at, last_heartbeat_at, accumulated_seconds,
      points_awarded, completed_at, created_at
    ) values (
      gen_random_uuid(), v_user, 'Casual', 5, 'completed',
      (v_target_day + time '11:55') at time zone v_timezone,
      null, null, 300, 0,
      (v_target_day + time '12:00') at time zone v_timezone,
      (v_target_day + time '12:00') at time zone v_timezone
    );

    v_added := v_added + 1;
  end loop;

  if v_existing_days + v_added <> 4 then
    raise exception 'Could not construct exactly four distinct Focus days';
  end if;

  v_result := public.claim_activity_reward('weekly_consistency');
  if coalesce((v_result->>'claimed')::boolean, false) then
    raise exception 'Weekly reward was incorrectly granted at four distinct days: %', v_result;
  end if;

  -- Add one more completed session on the first remaining distinct day.
  select d::date
    into v_target_day
  from generate_series(v_week_start, v_week_start + 6, interval '1 day') as d
  where not exists (
    select 1
    from public.verified_focus_sessions s
    where s.user_id = v_user
      and s.status = 'completed'
      and s.completed_at is not null
      and (s.completed_at at time zone v_timezone)::date = d::date
  )
  order by d
  limit 1;

  if v_target_day is null then
    raise exception 'No fifth distinct day available in the current week';
  end if;

  insert into public.verified_focus_sessions (
    id, user_id, mode, planned_minutes, status, started_at,
    active_started_at, last_heartbeat_at, accumulated_seconds,
    points_awarded, completed_at, created_at
  ) values (
    gen_random_uuid(), v_user, 'Casual', 5, 'completed',
    (v_target_day + time '11:55') at time zone v_timezone,
    null, null, 300, 0,
    (v_target_day + time '12:00') at time zone v_timezone,
    (v_target_day + time '12:00') at time zone v_timezone
  );

  v_result := public.claim_activity_reward('weekly_consistency');
  if coalesce((v_result->>'claimed')::boolean, false) is not true
     or (v_result->>'points')::integer <> 8
     or (v_result->>'coins')::integer <> 50 then
    raise exception 'Expected one weekly award of 8 points and 50 coins, got: %', v_result;
  end if;

  v_claim_id := (v_result->>'grant_id')::uuid;

  v_result := public.claim_activity_reward('weekly_consistency');
  if coalesce((v_result->>'claimed')::boolean, false)
     or coalesce((v_result->>'already_claimed')::boolean, false) is not true then
    raise exception 'Repeated weekly claim was not rejected as already claimed: %', v_result;
  end if;

  if not exists (
    select 1
    from public.activity_reward_claims
    where id = v_claim_id
      and points = 8
      and coins = 50
  ) then
    raise exception 'Expected weekly claim row was not found';
  end if;

  raise notice 'PASS: 4 days denied; 5 days granted 8 points + 50 coins; duplicate claim rejected. Transaction will roll back.';
end;
$test$;

rollback;

-- Emit a visible result row in SQL editors that do not display RAISE NOTICE messages.
select 'PASS: 4 days denied; 5 days granted 8 points + 50 coins; duplicate claim rejected.' as test_result;
