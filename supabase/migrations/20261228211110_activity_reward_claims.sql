-- Server-authoritative daily and weekly activity rewards.
-- Coins are delivered through a device-leased, idempotent local-wallet protocol.
begin;

alter table public.profiles
  add column if not exists daily_focus_target_minutes integer not null default 60
    check (daily_focus_target_minutes between 5 and 600),
  add column if not exists timezone_name text not null default 'UTC';

create table if not exists public.activity_reward_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in (
    'daily_checkin', 'daily_focus_goal', 'three_focus_sessions', 'weekly_consistency'
  )),
  period_start date not null,
  points integer not null check (points > 0),
  coins integer not null check (coins > 0),
  created_at timestamptz not null default now(),
  device_id text,
  lease_until timestamptz,
  committed_at timestamptz,
  delivered_at timestamptz,
  unique (user_id, action, period_start),
  check (committed_at is null or device_id is not null),
  check (delivered_at is null or committed_at is not null)
);

create index if not exists activity_reward_claims_pending_idx
  on public.activity_reward_claims (user_id, created_at desc)
  where delivered_at is null;

alter table public.activity_reward_claims enable row level security;
revoke all on public.activity_reward_claims from public, anon, authenticated;

-- The user's chosen target and local timezone are preferences, not reward inputs
-- supplied to the claim RPC. The server stores and validates them separately.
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

-- Eligibility is calculated exclusively from completed, server-timed Focus
-- sessions. A unique user/action/period row makes each award one-time.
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
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_action not in (
    'daily_checkin', 'daily_focus_goal', 'three_focus_sessions', 'weekly_consistency'
  ) then
    raise exception 'Invalid activity reward';
  end if;

  select coalesce(p.daily_focus_target_minutes, 60),
         coalesce(p.timezone_name, 'UTC')
  into v_target, v_timezone
  from public.profiles p
  where p.id = v_user;

  if not found then raise exception 'Profile is missing'; end if;

  v_local_now := now() at time zone v_timezone;
  v_today := v_local_now::date;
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
  elsif p_action = 'three_focus_sessions' then
    select count(*)::integer
    into v_focus_count
    from public.verified_focus_sessions s
    where s.user_id = v_user
      and s.status = 'completed'
      and s.completed_at is not null
      and (s.completed_at at time zone v_timezone)::date = v_today;
    v_eligible := v_focus_count >= 3;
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
  end if;

  if not v_eligible then
    return jsonb_build_object('claimed', false, 'points', 0, 'coins', 0);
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
    return jsonb_build_object('claimed', false, 'points', 0, 'coins', 0);
  end if;

  update public.profiles
  set points = coalesce(points, 0) + v_points,
      updated_at = now()
  where id = v_user;

  if not found then raise exception 'Profile is missing'; end if;

  perform public.add_season_points(v_user, v_points, now());

  return jsonb_build_object(
    'claimed', true,
    'points', v_points,
    'coins', v_coins,
    'grant_id', v_claim_id
  );
end;
$$;

-- A grant is leased to one local wallet. An uncommitted expired lease may be
-- taken over; a committed grant stays with its original wallet until confirmed.
create or replace function public.reserve_activity_reward_grants(p_device text)
returns table (grant_id uuid, action text, amount integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_device is null or length(p_device) < 16 or length(p_device) > 80 then
    raise exception 'Invalid reward device';
  end if;

  return query
  update public.activity_reward_claims g
  set device_id = p_device,
      lease_until = now() + interval '10 minutes'
  where g.user_id = v_user
    and g.delivered_at is null
    and (
      g.device_id is null
      or g.device_id = p_device
      or (g.committed_at is null and g.lease_until < now())
    )
  returning g.id, g.action, g.coins;
end;
$$;

create or replace function public.commit_activity_reward_delivery(
  p_grant uuid,
  p_device text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.activity_reward_claims
  set committed_at = coalesce(committed_at, now())
  where id = p_grant
    and user_id = auth.uid()
    and device_id = p_device
    and delivered_at is null;
  return found;
end;
$$;

create or replace function public.confirm_activity_reward_delivery(
  p_grant uuid,
  p_device text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.activity_reward_claims
  set delivered_at = coalesce(delivered_at, now())
  where id = p_grant
    and user_id = auth.uid()
    and device_id = p_device
    and committed_at is not null;
  return found;
end;
$$;

revoke all on function public.sync_activity_reward_settings(integer, text) from public, anon;
revoke all on function public.claim_activity_reward(text) from public, anon;
revoke all on function public.reserve_activity_reward_grants(text) from public, anon;
revoke all on function public.commit_activity_reward_delivery(uuid, text) from public, anon;
revoke all on function public.confirm_activity_reward_delivery(uuid, text) from public, anon;

grant execute on function public.sync_activity_reward_settings(integer, text) to authenticated;
grant execute on function public.claim_activity_reward(text) to authenticated;
grant execute on function public.reserve_activity_reward_grants(text) to authenticated;
grant execute on function public.commit_activity_reward_delivery(uuid, text) to authenticated;
grant execute on function public.confirm_activity_reward_delivery(uuid, text) to authenticated;

commit;
