-- DRAFT: not applied to production. Requires the freeze and Wrapped data migrations.
begin;
create table if not exists public.balance_reward_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  season_id text not null references public.seasons(id),
  reward_type text not null check (reward_type in ('season_finale', 'season_transition_gift')),
  coins integer not null check (coins > 0),
  created_at timestamptz not null default now(),
  device_id uuid, lease_until timestamptz, committed_at timestamptz, delivered_at timestamptz,
  released_from uuid, released_at timestamptz, release_reason text,
  unique (user_id, season_id, reward_type),
  -- open -> leased -> committed (never moves) -> delivered
  check (committed_at is null or device_id is not null),
  check (delivered_at is null or committed_at is not null)
);
alter table public.balance_reward_grants enable row level security;
revoke all on public.balance_reward_grants from anon, authenticated;
grant select on public.balance_reward_grants to authenticated;
drop policy if exists "Users read own reward grants" on public.balance_reward_grants;
create policy "Users read own reward grants" on public.balance_reward_grants for select to authenticated using (user_id = auth.uid());

-- Every new finale claim (from any app version) records the 5,000 coins owed.
-- Claims made before this migration do not fire it.
create or replace function public.record_finale_grant()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  insert into public.balance_reward_grants (user_id, season_id, reward_type, coins)
  values (new.user_id, new.season_id, 'season_finale', 5000) on conflict do nothing;
  return new;
end $$;
drop trigger if exists record_finale_grant on public.season_progress;
create trigger record_finale_grant after update of reward_claimed on public.season_progress
for each row when (new.reward_claimed is true and old.reward_claimed is not true) execute function public.record_finale_grant();

-- The share lock waits for point writes already in progress, so the snapshot includes them.
create or replace function public.finalize_season(p_season_id text)
returns void language plpgsql security definer set search_path to '' as $$
declare s public.seasons;
begin
  select * into s from public.seasons where id = p_season_id;
  if not found or now() <= s.ends_at + s.sync_grace then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_season_id, 1));
  if exists (select 1 from public.season_results where season_id = p_season_id) then return; end if;
  lock table public.season_progress in share mode;
  insert into public.season_results (user_id, season_id, final_points, final_rank, ranked_players)
  select user_id, season_id, season_points, rank() over (order by season_points desc), count(*) over ()
  from public.season_progress where season_id = p_season_id and season_points > 0;
end $$;
revoke all on function public.finalize_season(text) from public, anon, authenticated;

-- p_device is the wallet ID stored with that device's coins.
-- Creates the caller's gift from the frozen score, then leases undelivered grants to one device.
-- Another device may take over only an expired lease that was never committed.
create or replace function public.reserve_reward_grants(p_device uuid)
returns table (grant_id uuid, kind text, amount integer)
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_device is null then raise exception 'Missing device'; end if;
  perform public.finalize_season('season-01-first-light');
  insert into public.balance_reward_grants (user_id, season_id, reward_type, coins)
  select r.user_id, r.season_id, 'season_transition_gift',
    case when r.final_points >= 6000 then 1500 when r.final_points >= 4000 then 1000
         when r.final_points >= 2500 then 750 when r.final_points >= 1000 then 500 else 250 end
  from public.season_results r
  where r.user_id = v_user and r.season_id = 'season-01-first-light' and r.final_points >= 100
  on conflict do nothing;
  return query
  update public.balance_reward_grants g set device_id = p_device, lease_until = now() + interval '10 minutes'
  where g.user_id = v_user and g.delivered_at is null
    and (g.device_id is null or g.device_id = p_device or (g.committed_at is null and g.lease_until < now()))
  returning g.id, g.reward_type, g.coins;
end $$;

-- Must succeed before the device adds coins. It locks the same row a takeover would update,
-- so exactly one of them wins.
create or replace function public.commit_reward_delivery(p_grant uuid, p_device uuid)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
  update public.balance_reward_grants set committed_at = coalesce(committed_at, now())
  where id = p_grant and user_id = auth.uid() and device_id = p_device;
  return found;
end $$;

create or replace function public.confirm_reward_delivery(p_grant uuid, p_device uuid)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
  update public.balance_reward_grants set delivered_at = coalesce(delivered_at, now())
  where id = p_grant and user_id = auth.uid() and device_id = p_device and committed_at is not null;
  return found;
end $$;

-- Manual, service-role only, for a committed wallet that is permanently gone. It cannot be proven
-- safe: if that wallet had already released the coins and returns, they exist twice.
create or replace function public.release_reward_grant(p_grant uuid, p_wallet uuid, p_reason text)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Give the reason for this release'; end if;
  update public.balance_reward_grants
  set released_from = device_id, released_at = now(), release_reason = p_reason,
      device_id = null, lease_until = null, committed_at = null
  where id = p_grant and device_id = p_wallet and delivered_at is null;
  return found;
end $$;

-- Manual, service-role only: run for a pre-migration claim once non-delivery is confirmed.
create or replace function public.issue_finale_correction(p_user uuid)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
  insert into public.balance_reward_grants (user_id, season_id, reward_type, coins)
  select user_id, season_id, 'season_finale', 5000 from public.season_progress
  where user_id = p_user and season_id = 'season-01-first-light' and reward_claimed
  on conflict do nothing;
  return found;
end $$;

revoke all on function public.record_finale_grant(), public.issue_finale_correction(uuid), public.release_reward_grant(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.issue_finale_correction(uuid), public.release_reward_grant(uuid, uuid, text) to service_role;
revoke all on function public.reserve_reward_grants(uuid), public.commit_reward_delivery(uuid, uuid), public.confirm_reward_delivery(uuid, uuid) from public, anon;
grant execute on function public.reserve_reward_grants(uuid), public.commit_reward_delivery(uuid, uuid), public.confirm_reward_delivery(uuid, uuid) to authenticated;
commit;
