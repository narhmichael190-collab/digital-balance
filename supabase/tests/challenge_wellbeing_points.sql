-- Rollback-only integration test for server-verified Challenge and Wellbeing points.
-- Safe to run against the isolated Testing project; creates a temporary auth user and rolls everything back.

begin;

do $test$
declare
  v_user uuid := gen_random_uuid();
  v_challenge jsonb;
  v_repeat jsonb;
  v_ineligible jsonb;
  v_wellbeing uuid;
  v_open uuid;
  v_replacement uuid;
  v_open_status text;
  v_wellbeing_result jsonb;
  v_wellbeing_repeat jsonb;
  v_points integer;
begin
  insert into auth.users(
    id,aud,role,email,encrypted_password,raw_app_meta_data,
    raw_user_meta_data,is_sso_user,is_anonymous
  ) values (
    v_user,'authenticated','authenticated',
    'lb-test-'||v_user::text||'@example.invalid','',
    '{}'::jsonb,'{}'::jsonb,false,false
  );

  insert into public.profiles(id,username,display_name,points,timezone_name)
  values(v_user,'lbtest_'||replace(v_user::text,'-',''),'Reward Test',0,'UTC');

  insert into public.seasons(id,name,starts_at,ends_at,sync_grace,goal)
  values('test-reward-'||replace(v_user::text,'-',''),'Temporary reward test season',
    now()-interval '1 day',now()+interval '1 day',interval '72 hours',100);

  insert into public.verified_focus_sessions(
    user_id,mode,planned_minutes,status,started_at,
    accumulated_seconds,points_awarded,completed_at
  ) values
    (v_user,'Casual',30,'completed',now()-interval '40 minutes',1800,0,now()-interval '20 minutes'),
    (v_user,'Smart',30,'completed',now()-interval '30 minutes',1800,0,now()-interval '10 minutes'),
    (v_user,'Deep Focus',30,'completed',now()-interval '20 minutes',1800,0,now()-interval '1 minute');

  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);

  v_challenge := public.claim_challenge_points('three-sessions-today');
  if v_challenge->>'claimed' <> 'true' or (v_challenge->>'points')::integer <> 2 then
    raise exception 'Challenge claim test failed: %',v_challenge;
  end if;

  v_repeat := public.claim_challenge_points('three-sessions-today');
  if v_repeat->>'already_claimed' <> 'true' or (v_repeat->>'points')::integer <> 0 then
    raise exception 'Challenge idempotency test failed: %',v_repeat;
  end if;

  v_ineligible := public.claim_challenge_points('two-hours-today');
  if v_ineligible->>'eligible' <> 'false' then
    raise exception 'Challenge eligibility test failed: %',v_ineligible;
  end if;

  insert into public.wellbeing_point_sessions(
    user_id,activity_id,required_seconds,status,started_at,active_started_at
  ) values (
    v_user,'box-breathing',180,'active',now()-interval '4 minutes',now()-interval '4 minutes'
  ) returning id into v_wellbeing;

  v_wellbeing_result := public.complete_wellbeing_point_session(v_wellbeing);
  if v_wellbeing_result->>'completed' <> 'true' or (v_wellbeing_result->>'points')::integer <> 1 then
    raise exception 'Wellbeing completion test failed: %',v_wellbeing_result;
  end if;

  v_wellbeing_repeat := public.complete_wellbeing_point_session(v_wellbeing);
  if v_wellbeing_repeat->>'already_completed' <> 'true' then
    raise exception 'Wellbeing idempotency test failed: %',v_wellbeing_repeat;
  end if;

  v_open := public.start_wellbeing_point_session('desk-reset');
  if public.pause_wellbeing_point_session(v_open) is not true then
    raise exception 'Wellbeing pause test failed';
  end if;
  if public.resume_wellbeing_point_session(v_open) is not true then
    raise exception 'Wellbeing resume test failed';
  end if;
  v_replacement := public.start_wellbeing_point_session('march-break');
  select status into v_open_status from public.wellbeing_point_sessions where id=v_open;
  if v_open_status <> 'cancelled' then
    raise exception 'A previous open wellbeing session was not retired when a replacement started';
  end if;
  if not exists (select 1 from public.wellbeing_point_sessions where id=v_replacement and status='active') then
    raise exception 'Replacement wellbeing session was not created';
  end if;

  select points into v_points from public.profiles where id=v_user;
  if v_points <> 3 then
    raise exception 'Expected exactly 3 total profile points (2 Challenge + 1 Wellbeing), got %',v_points;
  end if;

  if not exists (
    select 1 from public.season_progress
    where user_id=v_user
      and season_id='test-reward-'||replace(v_user::text,'-','')
      and season_points=3
  ) then
    raise exception 'Expected the 2 Challenge + 1 Wellbeing points to be routed into the event-time season';
  end if;

  raise notice 'PASS: Challenge eligibility, duplicate protection, Wellbeing duration and duplicate protection.';
end;
$test$;

rollback;

select 'PASS: Challenge and Wellbeing point reward integration checks completed; transaction rolled back.' as test_result;