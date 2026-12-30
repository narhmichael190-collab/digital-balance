-- Season 01 progress-based transition gift: award both Balance Coins and leaderboard points.
-- Feature branch migration. Apply to Digital Balance Testing only after code review and rollback tests.
begin;

alter table public.balance_reward_grants
  add column if not exists leaderboard_points integer not null default 0
  check (leaderboard_points >= 0);

-- Backfill the LBPTS half for existing transition grants, including grants already
-- delivered as coins. The separate points ledger below makes this backfill idempotent.
update public.balance_reward_grants g
set leaderboard_points = case
  when r.final_points >= 6000 then 150
  when r.final_points >= 4000 then 100
  when r.final_points >= 2500 then 75
  when r.final_points >= 1000 then 50
  when r.final_points >= 100 then 25
  else 0
end
from public.season_results r
where g.user_id = r.user_id
  and g.season_id = r.season_id
  and g.reward_type = 'season_transition_gift'
  and r.season_id = 'season-01-first-light';

create table if not exists public.season_reward_points_ledger (
  id uuid primary key default gen_random_uuid(),
  grant_id uuid not null unique references public.balance_reward_grants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  points integer not null check (points > 0),
  created_at timestamptz not null default now()
);
alter table public.season_reward_points_ledger enable row level security;
revoke all on public.season_reward_points_ledger from public, anon, authenticated;

create or replace function public.reserve_reward_grants_with_points(p_device uuid)
returns table (grant_id uuid, kind text, amount integer, leaderboard_points integer)
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_device is null then raise exception 'Missing device'; end if;

  perform public.finalize_season('season-01-first-light');

  insert into public.balance_reward_grants
    (user_id, season_id, reward_type, coins, leaderboard_points)
  select r.user_id, r.season_id, 'season_transition_gift',
    case when r.final_points >= 6000 then 1500
         when r.final_points >= 4000 then 1000
         when r.final_points >= 2500 then 750
         when r.final_points >= 1000 then 500 else 250 end,
    case when r.final_points >= 6000 then 150
         when r.final_points >= 4000 then 100
         when r.final_points >= 2500 then 75
         when r.final_points >= 1000 then 50 else 25 end
  from public.season_results r
  where r.user_id = v_user
    and r.season_id = 'season-01-first-light'
    and r.final_points >= 100
  on conflict (user_id, season_id, reward_type) do update
    set leaderboard_points = excluded.leaderboard_points;

  return query
  update public.balance_reward_grants g
    set device_id = p_device, lease_until = now() + interval '10 minutes'
  where g.user_id = v_user
    and g.delivered_at is null
    and (g.device_id is null or g.device_id = p_device
      or (g.committed_at is null and g.lease_until < now()))
  returning g.id, g.reward_type, g.coins, g.leaderboard_points;
end;
$$;

create or replace function public.get_season_transition_gift()
returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  v_user uuid := auth.uid();
  v_points integer;
  v_grant public.balance_reward_grants;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  perform public.finalize_season('season-01-first-light');

  select final_points into v_points
  from public.season_results
  where user_id = v_user and season_id = 'season-01-first-light';

  if coalesce(v_points, 0) < 100 then
    return jsonb_build_object('eligible', false, 'coins', 0, 'leaderboard_points', 0, 'delivered', false);
  end if;

  insert into public.balance_reward_grants
    (user_id, season_id, reward_type, coins, leaderboard_points)
  values (
    v_user, 'season-01-first-light', 'season_transition_gift',
    case when v_points >= 6000 then 1500
         when v_points >= 4000 then 1000
         when v_points >= 2500 then 750
         when v_points >= 1000 then 500 else 250 end,
    case when v_points >= 6000 then 150
         when v_points >= 4000 then 100
         when v_points >= 2500 then 75
         when v_points >= 1000 then 50 else 25 end
  )
  on conflict (user_id, season_id, reward_type) do update
    set leaderboard_points = excluded.leaderboard_points;

  select * into v_grant
  from public.balance_reward_grants
  where user_id = v_user and season_id = 'season-01-first-light'
    and reward_type = 'season_transition_gift';

  return jsonb_build_object(
    'eligible', true,
    'coins', v_grant.coins,
    'leaderboard_points', v_grant.leaderboard_points,
    'delivered', v_grant.delivered_at is not null
  );
end;
$$;

-- The existing coin idempotency key is retained. A separate unique grant ledger
-- ensures LBPTS are awarded exactly once, even if coins were credited earlier.
create or replace function public.wallet_sync_delivered_reward_grants_v2()
returns table (
  credited_count bigint,
  credited_coins bigint,
  credited_points bigint,
  account_balance bigint,
  wallet_version bigint
)
language plpgsql security definer set search_path to '' as $$
declare
  v_user uuid := auth.uid();
  v_imported_at timestamptz;
  v_count bigint := 0;
  v_coins bigint := 0;
  v_points bigint := 0;
  v_balance bigint;
  v_version bigint;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select w.legacy_imported_at into v_imported_at
  from public.wallet_accounts w
  where w.user_id = v_user
  for update;

  if not found or v_imported_at is null then
    raise exception 'Import the existing wallet balance before syncing reward grants'
      using errcode = '55000';
  end if;

  with inserted as (
    insert into public.wallet_ledger(
      user_id, idempotency_key, transaction_type, coin_delta,
      source_type, source_id, device_id, metadata
    )
    select g.user_id, 'season-reward-grant:' || g.id::text, 'credit', g.coins,
      'season_reward_grant', g.id::text, g.device_id,
      jsonb_build_object('season_id', g.season_id, 'reward_type', g.reward_type,
        'grant_created_at', g.created_at, 'delivered_at', g.delivered_at)
    from public.balance_reward_grants g
    where g.user_id = v_user and g.delivered_at is not null
      and g.committed_at is not null and g.created_at > v_imported_at
    on conflict (user_id, idempotency_key) do nothing
    returning coin_delta
  )
  select count(*), coalesce(sum(coin_delta), 0)
    into v_count, v_coins from inserted;

  if v_coins > 0 then
    update public.wallet_accounts w
      set balance = w.balance + v_coins, version = w.version + 1, updated_at = now()
    where w.user_id = v_user
    returning w.balance, w.version into v_balance, v_version;
  else
    select w.balance, w.version into v_balance, v_version
    from public.wallet_accounts w where w.user_id = v_user;
  end if;

  with inserted_points as (
    insert into public.season_reward_points_ledger(grant_id, user_id, points)
    select g.id, g.user_id, g.leaderboard_points
    from public.balance_reward_grants g
    where g.user_id = v_user and g.delivered_at is not null
      and g.committed_at is not null and g.leaderboard_points > 0
    on conflict (grant_id) do nothing
    returning user_id, points
  ), totals as (
    select user_id, sum(points)::integer as points
    from inserted_points group by user_id
  )
  select coalesce(sum(points), 0) into v_points from totals;

  if v_points > 0 then
    update public.profiles p
      set points = p.points + totals.points, updated_at = now()
    from (
      select user_id, sum(points)::integer as points
      from public.season_reward_points_ledger
      where user_id = v_user
        and created_at >= now() - interval '1 minute'
      group by user_id
    ) totals
    where p.id = totals.user_id;
    if not found then
      raise exception 'Could not apply season reward leaderboard points to the profile';
    end if;
  end if;

  return query select v_count, v_coins, v_points, v_balance, v_version;
end;
$$;

revoke all on function public.reserve_reward_grants_with_points(uuid),
  public.get_season_transition_gift(), public.wallet_sync_delivered_reward_grants_v2()
  from public, anon;
grant execute on function public.reserve_reward_grants_with_points(uuid),
  public.get_season_transition_gift(), public.wallet_sync_delivered_reward_grants_v2()
  to authenticated;

commit;
