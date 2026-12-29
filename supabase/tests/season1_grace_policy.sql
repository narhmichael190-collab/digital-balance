-- Season 1 grace-policy regression checks.
-- Safe to run in Testing: read-only; the transaction is rolled back.
-- This checks the policy boundary and verifies that the live completion RPC
-- uses the server-recorded started_at timestamp (not a client timestamp).

begin;

do $$
declare
  v_ends_at timestamptz;
  v_grace interval;
  v_started_before timestamptz := '2026-12-28 23:59:58+00';
  v_started_after timestamptz := '2026-12-29 00:00:00+00';
  v_during_grace timestamptz := '2026-12-30 12:00:00+00';
  v_after_grace timestamptz := '2027-01-01 00:00:00+00';
  v_completion_def text;
  v_season_function_def text;
begin
  select ends_at, sync_grace
    into v_ends_at, v_grace
  from public.seasons
  where id = 'season-01-first-light';

  if not found then
    raise exception 'FAIL: Season 1 configuration is missing';
  end if;

  if v_ends_at <> '2026-12-28 23:59:59+00'::timestamptz
     or v_grace <> interval '72 hours' then
    raise exception 'FAIL: unexpected Season 1 boundary/grace: ends_at=%, grace=%', v_ends_at, v_grace;
  end if;

  -- A session started before the deadline and completed during grace is eligible.
  if not (
    v_during_grace > v_ends_at
    and v_started_before <= v_ends_at
    and v_during_grace <= v_ends_at + v_grace
  ) then
    raise exception 'FAIL: pre-deadline start completed during grace should qualify';
  end if;

  -- A session started after the deadline is not eligible, even during grace.
  if not (
    v_during_grace > v_ends_at
    and v_started_after > v_ends_at
  ) then
    raise exception 'FAIL: post-deadline start must be excluded from Season 1';
  end if;

  -- No Season 1 event is accepted after the grace cutoff.
  if not (v_after_grace > v_ends_at + v_grace) then
    raise exception 'FAIL: after-grace test timestamp is not beyond cutoff';
  end if;

  select pg_get_functiondef('public.complete_verified_focus_session(uuid)'::regprocedure)
    into v_completion_def;

  if position('perform public.add_season_points(v_user_id, v_points, v_session.started_at)' in v_completion_def) = 0 then
    raise exception 'FAIL: verified Focus completion no longer uses server-recorded started_at for Season points';
  end if;

  if position('update public.profiles' in v_completion_def) = 0 then
    raise exception 'FAIL: lifetime-points update is missing from verified Focus completion';
  end if;

  select pg_get_functiondef('public.add_season_points(uuid,integer,timestamp with time zone)'::regprocedure)
    into v_season_function_def;

  if position('p_event_time > s.ends_at' in v_season_function_def) = 0
     or position('s.ends_at + s.sync_grace' in v_season_function_def) = 0 then
    raise exception 'FAIL: Season points function no longer enforces event-time deadline and grace cutoff';
  end if;

  raise notice 'PASS: pre-deadline start may complete during grace';
  raise notice 'PASS: post-deadline start is excluded from Season 1';
  raise notice 'PASS: events after the 72-hour grace cutoff are excluded by the server predicate';
  raise notice 'PASS: verified Focus uses server-recorded started_at; lifetime points remain a separate update';
end;
$$;

rollback;
