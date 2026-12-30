begin;

-- Season archive reads are parameterized by season. The original no-argument
-- First Light RPC remains available for older clients during the transition.
create or replace function public.list_season_wrapped_archive()
returns jsonb
language plpgsql security definer set search_path to ''
as $$
declare v_user uuid := auth.uid(); v_out jsonb;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  -- Finalize only seasons whose sync grace has elapsed.
  perform public.finalize_season(s.id)
  from public.seasons s
  where now() > s.ends_at + s.sync_grace;

  select coalesce(jsonb_agg(jsonb_build_object(
    'season_id', s.id,
    'season_name', s.name,
    'goal', s.goal,
    'points', r.final_points,
    'rank', r.final_rank,
    'players', r.ranked_players,
    'seen', r.wrapped_seen_at is not null
  ) order by s.starts_at desc), '[]'::jsonb)
  into v_out
  from public.season_results r
  join public.seasons s on s.id = r.season_id
  where r.user_id = v_user;
  return v_out;
end;
$$;

create or replace function public.get_season_wrapped(p_season_id text)
returns jsonb
language plpgsql security definer set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  s public.seasons;
  r public.season_results;
  v_out jsonb;
  v_imported_at timestamptz;
  v_gift public.balance_reward_grants;
  v_gift_delivered boolean := false;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  select * into s from public.seasons where id = p_season_id;
  if not found then raise exception 'Season not found'; end if;
  perform public.finalize_season(s.id);
  select * into r from public.season_results where user_id = v_user and season_id = s.id;
  if not found then
    return jsonb_build_object('ready', false, 'season_id', s.id, 'season_name', s.name, 'goal', s.goal);
  end if;

  -- Gift details are historical display data only. Reading/replaying never creates
  -- or delivers a grant. The existing First Light grant creator remains separate.
  select * into v_gift from public.balance_reward_grants
  where user_id = v_user and season_id = s.id and reward_type = 'season_transition_gift';
  select legacy_imported_at into v_imported_at from public.wallet_accounts where user_id = v_user;
  if found and v_gift.id is not null then
    v_gift_delivered := v_gift.delivered_at is not null
      and exists (select 1 from public.season_reward_points_ledger l
        where l.grant_id = v_gift.id and l.user_id = v_user)
      and ((v_imported_at is not null and v_gift.created_at <= v_imported_at)
        or exists (select 1 from public.wallet_ledger wl
          where wl.user_id = v_user
            and wl.idempotency_key = 'season-reward-grant:' || v_gift.id::text));
  end if;

  with days as (
    select e.key::date as day,
      sum((e.value->>'casual')::int) casual,
      sum((e.value->>'smart')::int) smart,
      sum((e.value->>'deep')::int) deep,
      sum((e.value->>'sessions')::int) sessions
    from public.season_device_summaries d, jsonb_each(d.days) e
    where d.user_id = v_user and d.season_id = s.id
    group by 1
  ), runs as (
    select count(*) len
    from (select day - (row_number() over (order by day))::int grp
      from days where sessions > 0) x group by grp
  )
  select jsonb_build_object(
    'ready', true,
    'season_id', s.id,
    'season_name', s.name,
    'goal', s.goal,
    'points', r.final_points,
    'rank', r.final_rank,
    'players', r.ranked_players,
    'reward_claimed', (select reward_claimed from public.season_progress
      where user_id = v_user and season_id = s.id),
    'seen', r.wrapped_seen_at is not null,
    'wellbeing_breaks', (select coalesce(sum(wellbeing_breaks),0)
      from public.season_device_summaries where user_id = v_user and season_id = s.id),
    'synced_sessions', (select count(*) from public.offline_focus_point_events
      where user_id = v_user and created_at between s.starts_at and s.ends_at),
    'focus', (select jsonb_build_object(
      'sessions', coalesce(sum(sessions),0),
      'casual', coalesce(sum(casual),0),
      'smart', coalesce(sum(smart),0),
      'deep', coalesce(sum(deep),0),
      'active_days', count(*) filter (where sessions > 0),
      'best_day_minutes', coalesce(max(casual+smart+deep),0),
      'longest_streak', coalesce((select max(len) from runs),0)
    ) from days),
    'transition_gift', jsonb_build_object(
      'eligible', v_gift.id is not null,
      'coins', coalesce(v_gift.coins,0),
      'leaderboard_points', coalesce(v_gift.leaderboard_points,0),
      'delivered', v_gift_delivered
    )
  ) into v_out;
  return v_out;
end;
$$;

create or replace function public.mark_season_wrapped_seen(p_season_id text)
returns void language plpgsql security definer set search_path to ''
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  update public.season_results
    set wrapped_seen_at = coalesce(wrapped_seen_at, now())
  where user_id = auth.uid() and season_id = p_season_id;
end;
$$;

revoke all on function public.list_season_wrapped_archive(),
  public.get_season_wrapped(text), public.mark_season_wrapped_seen(text)
  from public, anon;
grant execute on function public.list_season_wrapped_archive(),
  public.get_season_wrapped(text), public.mark_season_wrapped_seen(text)
  to authenticated;

commit;
