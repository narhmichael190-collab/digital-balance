-- Applied to production on 2026-12-26 (recorded as 20261226152325). Requires the freeze migration.
begin;
-- Each device sends daily totals only: no app names, journal text or activity detail.
-- unique (season_id, device_id): one PC's history can only be counted for one account.
create table if not exists public.season_device_summaries (
  user_id uuid not null references auth.users(id) on delete cascade,
  season_id text not null references public.seasons(id),
  device_id uuid not null,
  days jsonb not null,
  wellbeing_breaks integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, season_id, device_id),
  unique (season_id, device_id)
);
create table if not exists public.season_results (
  user_id uuid not null references auth.users(id) on delete cascade,
  season_id text not null references public.seasons(id),
  final_points integer not null, final_rank integer not null, ranked_players integer not null,
  frozen_at timestamptz not null default now(), wrapped_seen_at timestamptz,
  primary key (user_id, season_id)
);
alter table public.season_device_summaries enable row level security;
alter table public.season_results enable row level security;
revoke all on public.season_device_summaries, public.season_results from anon, authenticated;

-- Runs once, on the first request after the sync window closes.
create or replace function public.finalize_season(p_season_id text)
returns void language plpgsql security definer set search_path to '' as $$
declare s public.seasons;
begin
  select * into s from public.seasons where id = p_season_id;
  if not found or now() <= s.ends_at + s.sync_grace then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_season_id, 1));
  if exists (select 1 from public.season_results where season_id = p_season_id) then return; end if;
  insert into public.season_results (user_id, season_id, final_points, final_rank, ranked_players)
  select user_id, season_id, season_points, rank() over (order by season_points desc), count(*) over ()
  from public.season_progress where season_id = p_season_id and season_points > 0;
end $$;
revoke all on function public.finalize_season(text) from public, anon, authenticated;

create or replace function public.submit_season_summary(p_device_id uuid, p_days jsonb, p_wellbeing integer)
returns boolean language plpgsql security definer set search_path to '' as $$
declare v_user uuid := auth.uid(); s public.seasons; d record;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_device_id is null or jsonb_typeof(p_days) is distinct from 'object' then raise exception 'Invalid summary'; end if;
  select * into s from public.seasons where id = 'season-01-first-light';
  for d in select key, value from jsonb_each(p_days) loop
    if d.key !~ '^\d{4}-\d{2}-\d{2}$'
      or d.key::date not between (s.starts_at at time zone 'utc')::date and (s.ends_at at time zone 'utc')::date
      or not coalesce((d.value->>'casual')::int between 0 and 1440 and (d.value->>'smart')::int between 0 and 1440
        and (d.value->>'deep')::int between 0 and 1440 and (d.value->>'sessions')::int between 0 and 288, false)
    then raise exception 'Invalid summary day'; end if;
  end loop;
  insert into public.season_device_summaries (user_id, season_id, device_id, days, wellbeing_breaks)
  values (v_user, s.id, p_device_id, p_days, least(greatest(coalesce(p_wellbeing, 0), 0), 1000))
  on conflict (user_id, season_id, device_id) do update
    set days = excluded.days, wellbeing_breaks = excluded.wellbeing_breaks, updated_at = now();
  return true;
exception when unique_violation then return false;
end $$;

create or replace function public.get_season_wrapped()
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_user uuid := auth.uid(); s public.seasons; out jsonb;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  select * into s from public.seasons where id = 'season-01-first-light';
  perform public.finalize_season(s.id);
  with days as (
    select e.key::date as day, sum((e.value->>'casual')::int) casual, sum((e.value->>'smart')::int) smart,
      sum((e.value->>'deep')::int) deep, sum((e.value->>'sessions')::int) sessions
    from public.season_device_summaries d, jsonb_each(d.days) e
    where d.user_id = v_user and d.season_id = s.id group by 1
  ), runs as (
    select count(*) len from (select day - (row_number() over (order by day))::int grp from days where sessions > 0) x group by grp
  )
  select jsonb_build_object(
    'ready', now() > s.ends_at + s.sync_grace, 'goal', s.goal,
    'points', r.final_points, 'rank', r.final_rank, 'players', r.ranked_players,
    'reward_claimed', (select reward_claimed from public.season_progress where user_id = v_user and season_id = s.id),
    'seen', r.wrapped_seen_at is not null,
    'devices', (select count(*) from public.season_device_summaries where user_id = v_user and season_id = s.id),
    'focus', (select jsonb_build_object('sessions', coalesce(sum(sessions),0), 'casual', coalesce(sum(casual),0),
        'smart', coalesce(sum(smart),0), 'deep', coalesce(sum(deep),0),
        'active_days', count(*) filter (where sessions > 0), 'best_day_minutes', coalesce(max(casual+smart+deep),0),
        'longest_streak', coalesce((select max(len) from runs),0)) from days),
    'wellbeing_breaks', (select coalesce(sum(wellbeing_breaks),0) from public.season_device_summaries where user_id = v_user and season_id = s.id),
    'synced_sessions', (select count(*) from public.offline_focus_point_events where user_id = v_user and created_at between s.starts_at and s.ends_at)
  ) into out
  from (select 1) one left join public.season_results r on r.user_id = v_user and r.season_id = s.id;
  return out;
end $$;

create or replace function public.mark_season_wrapped_seen()
returns void language sql security definer set search_path to '' as $$
  update public.season_results set wrapped_seen_at = coalesce(wrapped_seen_at, now())
  where user_id = auth.uid() and season_id = 'season-01-first-light';
$$;
revoke all on function public.submit_season_summary(uuid, jsonb, integer), public.get_season_wrapped(), public.mark_season_wrapped_seen() from public, anon;
grant execute on function public.submit_season_summary(uuid, jsonb, integer), public.get_season_wrapped(), public.mark_season_wrapped_seen() to authenticated;
commit;
