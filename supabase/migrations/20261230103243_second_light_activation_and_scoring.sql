-- Second Light activation and event-time-based season scoring.
-- Apply to Digital Balance Testing only. First Light remains frozen and its
-- 6,000-point milestone and Wrapped stay tied to season-01-first-light.

begin;

insert into public.seasons (id, name, starts_at, ends_at, sync_grace, goal)
values (
  'season-02-second-light',
  'Second Light',
  '2026-12-31 23:59:59+00',
  '2027-01-31 23:59:59+00',
  interval '72 hours',
  7000
)
on conflict (id) do update
set name = excluded.name,
    starts_at = excluded.starts_at,
    ends_at = excluded.ends_at,
    sync_grace = excluded.sync_grace,
    goal = excluded.goal;

-- Attribute points to the season in which the qualifying event occurred.
-- A late sync is accepted only until that season's own grace cutoff. Future
-- client timestamps are rejected so an offline event cannot pre-earn a season.
create or replace function public.add_season_points(
  p_user uuid,
  p_points integer,
  p_event_time timestamptz
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_season public.seasons;
begin
  if p_user is null or p_points is null or p_points <= 0 or p_event_time is null then
    return;
  end if;

  if p_event_time > now() then
    return;
  end if;

  select *
    into v_season
    from public.seasons
   where starts_at <= p_event_time
     and p_event_time <= ends_at
     and now() <= ends_at + sync_grace
   order by starts_at desc
   limit 1;

  if not found then
    return;
  end if;

  insert into public.season_progress
    (user_id, season_id, season_points, reward_claimed, updated_at)
  values
    (p_user, v_season.id, p_points, false, now())
  on conflict (user_id, season_id) do update
    set season_points = public.season_progress.season_points + excluded.season_points,
        updated_at = now();
end
$function$;

revoke all on function public.add_season_points(uuid, integer, timestamptz)
  from public, anon, authenticated;

-- Keep lifetime points unchanged, but route Season attribution through the
-- event-time helper instead of hard-coding First Light.
create or replace function public.award_focus_points(p_minutes integer)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_awarded integer;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_minutes is null or p_minutes <= 0 then
    return 0;
  end if;

  v_awarded := least(p_minutes, 120);
  update public.profiles
     set points = coalesce(points, 0) + v_awarded,
         updated_at = now()
   where id = v_user_id;
  if not found then
    raise exception 'Profile not found.';
  end if;

  perform public.add_season_points(v_user_id, v_awarded, now());
  return v_awarded;
end
$function$;

revoke all on function public.award_focus_points(integer) from public, anon;
revoke all on function public.award_focus_points(integer) from public, anon, authenticated;

-- Preserve the exchange receipt and daily cap while routing its season score
-- through the same event-time selector.
create or replace function public.exchange_balance_coins_for_points(
  p_coins integer,
  p_exchange_id uuid
)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_exchange_date date := (now() at time zone 'utc')::date;
  v_points integer;
  v_used integer;
  v_previous_coins integer;
  v_previous_points integer;
begin
  if v_user_id is null then
    raise exception 'You must be signed in.';
  end if;
  if p_exchange_id is null then
    raise exception 'Exchange could not be verified. Please try again.';
  end if;
  if p_coins is null or p_coins < 10 or p_coins > 3000 or mod(p_coins, 10) <> 0 then
    raise exception 'Exchange between 1 and 300 points using multiples of 10 Balance Coins.';
  end if;

  v_points := p_coins / 10;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

  select coins_spent, points_awarded
    into v_previous_coins, v_previous_points
    from public.leaderboard_exchange_receipts
   where user_id = v_user_id and exchange_id = p_exchange_id;
  if found then
    if v_previous_coins <> p_coins then
      raise exception 'This exchange receipt was already used.';
    end if;
    return v_previous_points;
  end if;

  insert into public.leaderboard_exchange_daily_usage
    (user_id, exchange_date, points_exchanged)
  values (v_user_id, v_exchange_date, 0)
  on conflict (user_id, exchange_date) do nothing;

  select points_exchanged
    into v_used
    from public.leaderboard_exchange_daily_usage
   where user_id = v_user_id and exchange_date = v_exchange_date
   for update;

  if v_used + v_points > 300 then
    raise exception 'Daily exchange limit reached. You can exchange up to 300 leaderboard points per UTC day.';
  end if;

  update public.leaderboard_exchange_daily_usage
     set points_exchanged = v_used + v_points
   where user_id = v_user_id and exchange_date = v_exchange_date;

  update public.profiles
     set points = coalesce(points, 0) + v_points,
         updated_at = now()
   where id = v_user_id;
  if not found then
    raise exception 'Profile not found.';
  end if;

  perform public.add_season_points(v_user_id, v_points, now());

  insert into public.leaderboard_exchange_receipts
    (user_id, exchange_id, exchange_date, coins_spent, points_awarded)
  values
    (v_user_id, p_exchange_id, v_exchange_date, p_coins, v_points);

  return v_points;
end
$function$;

revoke all on function public.exchange_balance_coins_for_points(integer, uuid) from public, anon;
grant execute on function public.exchange_balance_coins_for_points(integer, uuid) to authenticated;

commit;
