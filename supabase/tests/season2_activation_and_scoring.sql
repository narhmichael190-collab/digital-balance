-- Rollback-only regression checks for Second Light configuration and scoring attribution.
-- Run in Digital Balance Testing. This test does not grant rewards or alter user balances.

begin;

do $$
declare
  v_season public.seasons;
  v_add_def text;
  v_focus_def text;
  v_exchange_def text;
  v_verified_def text;
  v_claim_def text;
  v_wrapped_def text;
  v_first_light_id text;
  v_second_light_id text;
begin
  select * into v_season
    from public.seasons
   where id = 'season-02-second-light';

  if not found then
    raise exception 'FAIL: Second Light configuration is missing';
  end if;

  if v_season.name <> 'Second Light'
     or v_season.starts_at <> '2026-12-31 23:59:59+00'::timestamptz
     or v_season.ends_at <> '2027-01-31 23:59:59+00'::timestamptz
     or v_season.sync_grace <> interval '72 hours'
     or v_season.goal <> 7000 then
    raise exception 'FAIL: Second Light configuration does not match the approved schedule';
  end if;

  select id into v_first_light_id
    from public.seasons
   where starts_at <= '2026-12-28 23:59:59+00'::timestamptz
     and ends_at >= '2026-12-28 23:59:59+00'::timestamptz;
  select id into v_second_light_id
    from public.seasons
   where starts_at <= '2026-12-31 23:59:59+00'::timestamptz
     and ends_at >= '2026-12-31 23:59:59+00'::timestamptz;

  if v_first_light_id <> 'season-01-first-light'
     or v_second_light_id <> 'season-02-second-light' then
    raise exception 'FAIL: season event-time boundaries overlap or leave the wrong season selected';
  end if;

  select pg_get_functiondef('public.add_season_points(uuid,integer,timestamp with time zone)'::regprocedure)
    into v_add_def;
  if position('p_event_time > now()' in v_add_def) = 0
     or position('starts_at <= p_event_time' in v_add_def) = 0
     or position('p_event_time <= ends_at' in v_add_def) = 0
     or position('ends_at + sync_grace' in v_add_def) = 0
     or position('season-01-first-light' in v_add_def) > 0 then
    raise exception 'FAIL: season points helper is not event-time-driven or permits future timestamps';
  end if;

  select pg_get_functiondef('public.award_focus_points(integer)'::regprocedure)
    into v_focus_def;
  if position('public.add_season_points' in v_focus_def) = 0
     or position('season-01-first-light' in v_focus_def) > 0 then
    raise exception 'FAIL: legacy Focus point awards still hard-code First Light';
  end if;

  if has_function_privilege('authenticated', 'public.award_focus_points(integer)'::regprocedure, 'EXECUTE')
     or has_function_privilege('anon', 'public.award_focus_points(integer)'::regprocedure, 'EXECUTE') then
    raise exception 'FAIL: legacy client-asserted Focus point RPC must remain revoked';
  end if;

  select pg_get_functiondef('public.exchange_balance_coins_for_points(integer,uuid)'::regprocedure)
    into v_exchange_def;
  if position('public.add_season_points' in v_exchange_def) = 0
     or position('season-01-first-light' in v_exchange_def) > 0
     or position('leaderboard_exchange_receipts' in v_exchange_def) = 0
     or position('points_exchanged' in v_exchange_def) = 0 then
    raise exception 'FAIL: exchange scoring lost dynamic season attribution or idempotency/daily cap';
  end if;

  select pg_get_functiondef('public.complete_verified_focus_session(uuid)'::regprocedure)
    into v_verified_def;
  if position('public.add_season_points(v_user_id, v_points, v_session.started_at)' in v_verified_def) = 0 then
    raise exception 'FAIL: verified Focus must continue attributing points to server-recorded session start time';
  end if;

  select pg_get_functiondef('public.claim_season_reward_with_wallet(text)'::regprocedure)
    into v_claim_def;
  if position('season-01-first-light' in v_claim_def) = 0
     or position('6000' in v_claim_def) = 0
     or position('5000' in v_claim_def) = 0 then
    raise exception 'FAIL: First Light 6,000-point / 5,000-coin milestone was changed';
  end if;

  select pg_get_functiondef('public.get_season_wrapped()'::regprocedure)
    into v_wrapped_def;
  if position('season-01-first-light' in v_wrapped_def) = 0 then
    raise exception 'FAIL: Season Wrapped must remain attached to First Light';
  end if;

  raise notice 'PASS: Second Light has the approved 7,000-point schedule and 72-hour grace';
  raise notice 'PASS: event timestamps select First Light and Second Light at their exact boundaries';
  raise notice 'PASS: future timestamps are rejected and all scoring routes use the event-time helper';
  raise notice 'PASS: First Light milestone and Wrapped remain separate and unchanged';
end;
$$;

select 'PASS: Second Light configuration, event-time scoring, and First Light milestone isolation verified' as result;
rollback;
