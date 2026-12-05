-- Prevent client-side profile edits from changing leaderboard points, and make
-- Balance Coin exchanges atomic, idempotent, and limited to 300 points per UTC day.

revoke insert, update on table public.profiles from anon, authenticated;
grant insert (id, username, display_name) on table public.profiles to authenticated;
grant update (username, display_name, avatar_path, equipped_frame, updated_at)
  on table public.profiles to authenticated;

create table if not exists public.leaderboard_exchange_daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  exchange_date date not null,
  points_exchanged integer not null default 0 check (points_exchanged between 0 and 300),
  primary key (user_id, exchange_date)
);

create table if not exists public.leaderboard_exchange_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  exchange_id uuid not null,
  exchange_date date not null,
  coins_spent integer not null check (coins_spent between 10 and 3000 and coins_spent % 10 = 0),
  points_awarded integer not null check (points_awarded between 1 and 300),
  created_at timestamptz not null default now(),
  primary key (user_id, exchange_id)
);

alter table public.leaderboard_exchange_daily_usage enable row level security;
alter table public.leaderboard_exchange_receipts enable row level security;
revoke all on table public.leaderboard_exchange_daily_usage from anon, authenticated;
revoke all on table public.leaderboard_exchange_receipts from anon, authenticated;

create or replace function public.exchange_balance_coins_for_points(
  p_coins integer,
  p_exchange_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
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

  -- Serialize exchanges for this account so simultaneous requests cannot pass
  -- the daily limit together. The same ID safely returns the prior result.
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

  insert into public.leaderboard_exchange_daily_usage (user_id, exchange_date, points_exchanged)
    values (v_user_id, v_exchange_date, 0)
    on conflict (user_id, exchange_date) do nothing;

  select points_exchanged into v_used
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

  insert into public.leaderboard_exchange_receipts (
    user_id, exchange_id, exchange_date, coins_spent, points_awarded
  ) values (v_user_id, p_exchange_id, v_exchange_date, p_coins, v_points);

  return v_points;
end;
$$;

revoke all on function public.exchange_balance_coins_for_points(integer, uuid) from public, anon;
grant execute on function public.exchange_balance_coins_for_points(integer, uuid) to authenticated;

-- Keep a capped compatibility entry point for older app builds. New builds use
-- the receipt-aware overload above; old builds remain limited to 300/day.
create or replace function public.exchange_balance_coins_for_points(p_coins integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.exchange_balance_coins_for_points(p_coins, gen_random_uuid());
end;
$$;

revoke all on function public.exchange_balance_coins_for_points(integer) from public, anon;
grant execute on function public.exchange_balance_coins_for_points(integer) to authenticated;
