-- Report a transition gift as delivered only after the server wallet and
-- leaderboard ledgers have both accepted it. This avoids showing a premature
-- success state between client confirmation and server wallet sync.
create or replace function public.get_season_transition_gift()
returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  v_user uuid := auth.uid();
  v_points integer;
  v_grant public.balance_reward_grants;
  v_imported_at timestamptz;
  v_delivered boolean := false;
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

  select legacy_imported_at into v_imported_at
  from public.wallet_accounts where user_id = v_user;

  v_delivered := v_grant.delivered_at is not null
    and exists (
      select 1 from public.season_reward_points_ledger l
      where l.grant_id = v_grant.id and l.user_id = v_user
    )
    and (
      (v_imported_at is not null and v_grant.created_at <= v_imported_at)
      or exists (
        select 1 from public.wallet_ledger wl
        where wl.user_id = v_user
          and wl.idempotency_key = 'season-reward-grant:' || v_grant.id::text
      )
    );

  return jsonb_build_object(
    'eligible', true,
    'coins', v_grant.coins,
    'leaderboard_points', v_grant.leaderboard_points,
    'delivered', v_delivered
  );
end;
$$;

revoke all on function public.get_season_transition_gift() from public, anon;
grant execute on function public.get_season_transition_gift() to authenticated;
