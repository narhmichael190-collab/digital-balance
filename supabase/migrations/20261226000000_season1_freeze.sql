-- Applied to production on 2026-12-25. Closes Season 1 at 2026-12-28 23:59:59 UTC.
-- Verified Focus sessions started by the deadline may complete during the 72-hour sync grace. Lifetime points are unaffected.
begin;
create table if not exists public.seasons (
  id text primary key, name text not null,
  starts_at timestamptz not null, ends_at timestamptz not null,
  sync_grace interval not null, goal integer not null check (goal > 0)
);
alter table public.seasons enable row level security;
revoke all on public.seasons from anon, authenticated;
grant select on public.seasons to authenticated;
drop policy if exists "Signed-in users read seasons" on public.seasons;
create policy "Signed-in users read seasons" on public.seasons for select to authenticated using (true);
insert into public.seasons values ('season-01-first-light','First Light',
  '2026-11-28 00:00:00+00','2026-12-28 23:59:59+00','72 hours',6000)
on conflict (id) do nothing;

create or replace function public.add_season_points(p_user uuid, p_points integer, p_event_time timestamptz)
returns void language plpgsql security definer set search_path to '' as $$
declare s public.seasons;
begin
  select * into s from public.seasons where id = 'season-01-first-light';
  if not found then raise exception 'Season configuration missing'; end if;
  if now() > s.ends_at and (p_event_time > s.ends_at or now() > s.ends_at + s.sync_grace) then
    return;
  end if;
  insert into public.season_progress (user_id, season_id, season_points, reward_claimed, updated_at)
  values (p_user, s.id, p_points, false, now())
  on conflict (user_id, season_id) do update
    set season_points = public.season_progress.season_points + excluded.season_points, updated_at = now();
end $$;
revoke all on function public.add_season_points(uuid, integer, timestamptz) from public, anon, authenticated;

create or replace function public.award_focus_points(p_minutes integer)
returns integer language plpgsql security definer set search_path to '' as $$
declare
  v_user_id uuid := auth.uid();
  v_awarded integer;
begin
  if v_user_id is null then raise exception 'Not authenticated'; end if;
  if p_minutes is null or p_minutes <= 0 then return 0; end if;
  v_awarded := least(p_minutes, 120);
  update public.profiles set points = coalesce(points, 0) + v_awarded, updated_at = now() where id = v_user_id;
  if not found then raise exception 'Profile not found.'; end if;
  perform public.add_season_points(v_user_id, v_awarded, now());
  return v_awarded;
end $$;

create or replace function public.sync_offline_focus_points(p_event_id text, p_minutes integer, p_created_at timestamptz)
returns integer language plpgsql security definer set search_path to '' as $$
declare
  v_user_id uuid := auth.uid();
  v_awarded integer := least(greatest(coalesce(p_minutes, 0), 0), 120);
  v_inserted integer;
  v_reset_at timestamptz;
begin
  if v_user_id is null then raise exception 'Not authenticated'; end if;
  if p_event_id is null or length(p_event_id) < 1 or length(p_event_id) > 100 then
    raise exception 'Invalid offline Focus event';
  end if;
  if p_created_at is null then raise exception 'Offline Focus event time is missing'; end if;
  if v_awarded < 1 then return 0; end if;
  select reset_at into v_reset_at from public.offline_focus_sync_cutoffs where user_id = v_user_id;
  if v_reset_at is not null and p_created_at <= v_reset_at then return 0; end if;
  insert into public.offline_focus_point_events (user_id, event_id, points)
  values (v_user_id, p_event_id, v_awarded) on conflict (user_id, event_id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then return 0; end if;
  update public.profiles set points = points + v_awarded, updated_at = now() where id = v_user_id;
  if not found then raise exception 'Profile is missing'; end if;
  perform public.add_season_points(v_user_id, v_awarded, p_created_at);
  return v_awarded;
end $$;

create or replace function public.sync_offline_focus_points_v2(p_event_id text, p_minutes integer, p_mode text, p_created_at timestamptz)
returns integer language plpgsql security definer set search_path to '' as $$
declare
  v_user_id uuid := auth.uid();
  v_awarded integer := round(least(greatest(coalesce(p_minutes, 0), 5), 480) *
    case when p_mode = 'Deep Focus' then 2.0 when p_mode = 'Casual' then 1.0 else 1.5 end)::integer;
  v_inserted integer;
  v_reset_at timestamptz;
begin
  if v_user_id is null then raise exception 'Not authenticated'; end if;
  if p_event_id is null or length(p_event_id) < 1 or length(p_event_id) > 100 then
    raise exception 'Invalid offline Focus event';
  end if;
  if p_created_at is null then raise exception 'Offline Focus event time is missing'; end if;
  if p_mode not in ('Casual', 'Smart', 'Deep Focus') then raise exception 'Invalid Focus mode'; end if;
  select reset_at into v_reset_at from public.offline_focus_sync_cutoffs where user_id = v_user_id;
  if v_reset_at is not null and p_created_at <= v_reset_at then return 0; end if;
  insert into public.offline_focus_point_events (user_id, event_id, points)
  values (v_user_id, p_event_id, v_awarded) on conflict (user_id, event_id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then return 0; end if;
  update public.profiles set points = points + v_awarded, updated_at = now() where id = v_user_id;
  if not found then raise exception 'Profile is missing'; end if;
  perform public.add_season_points(v_user_id, v_awarded, p_created_at);
  return v_awarded;
end $$;
commit;
