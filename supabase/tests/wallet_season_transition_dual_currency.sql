-- Rollback-only test for the progress-based dual-currency Season 01 gift.
-- Run only in Digital Balance Testing after the dual-currency migration.
begin;
select set_config('request.jwt.claim.sub','98b714b7-599a-4d7a-a3d6-16382acd8703',true);

insert into public.wallet_accounts(
  user_id,balance,version,legacy_imported_at,legacy_import_device_id,
  legacy_import_amount,legacy_import_id
) values (
  auth.uid(),1000,1,now()-interval '1 minute',
  '77777777-7777-4777-8777-777777777777',1000,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
)
on conflict(user_id) do update
set balance=1000,version=1,legacy_imported_at=excluded.legacy_imported_at,
    legacy_import_device_id=excluded.legacy_import_device_id,
    legacy_import_amount=1000,legacy_import_id=excluded.legacy_import_id;

update public.profiles set points=1000 where id=auth.uid();

insert into public.season_results(user_id,season_id,final_points,final_rank,ranked_players)
values(auth.uid(),'season-01-first-light',3450,4,22)
on conflict(user_id,season_id) do update
set final_points=excluded.final_points,final_rank=excluded.final_rank,
    ranked_players=excluded.ranked_players;

do $test$
declare
  sample record;
  grant_row record;
begin
  for sample in
    select * from (values
      (100,250,25), (999,250,25),
      (1000,500,50), (2499,500,50),
      (2500,750,75), (3999,750,75),
      (4000,1000,100), (5999,1000,100),
      (6000,1500,150), (9000,1500,150)
    ) as t(final_points, coins, points)
  loop
    update public.season_results
      set final_points=sample.final_points
    where user_id=auth.uid() and season_id='season-01-first-light';

    select * into grant_row
    from public.reserve_reward_grants_with_points(
      '77777777-7777-4777-8777-777777777777'::uuid
    )
    where kind='season_transition_gift';

    if grant_row.grant_id is null
       or grant_row.amount<>sample.coins
       or grant_row.leaderboard_points<>sample.points then
      raise exception 'Wrong gift for % Season Points: expected % coins + % LBPTS, got %',
        sample.final_points, sample.coins, sample.points, row_to_json(grant_row);
    end if;

    delete from public.balance_reward_grants where id=grant_row.grant_id;
  end loop;

  update public.season_results set final_points=99
  where user_id=auth.uid() and season_id='season-01-first-light';

  if exists (
    select 1 from public.reserve_reward_grants_with_points(
      '77777777-7777-4777-8777-777777777777'::uuid
    ) where kind='season_transition_gift'
  ) then
    raise exception 'A user below 100 Season Points must not receive a transition gift';
  end if;

  update public.season_results set final_points=3450
  where user_id=auth.uid() and season_id='season-01-first-light';
end $test$;

do $test$
declare
  g record;
  r record;
  v_ok boolean;
  v_points integer;
begin
  select * into g
  from public.reserve_reward_grants_with_points(
    '77777777-7777-4777-8777-777777777777'::uuid
  )
  where kind='season_transition_gift';

  if g.grant_id is null or g.amount<>750 or g.leaderboard_points<>75 then
    raise exception 'Expected 750 coins + 75 LBPTS for 3,450 Season Points; got %', row_to_json(g);
  end if;

  v_ok := public.commit_reward_delivery(
    g.grant_id,'77777777-7777-4777-8777-777777777777'::uuid
  );
  if not v_ok then raise exception 'Gift grant could not be committed'; end if;

  v_ok := public.confirm_reward_delivery(
    g.grant_id,'77777777-7777-4777-8777-777777777777'::uuid
  );
  if not v_ok then raise exception 'Gift grant could not be confirmed'; end if;

  if (public.get_season_transition_gift()->>'delivered')::boolean then
    raise exception 'Wrapped must not show the gift as delivered before server sync';
  end if;

  select * into r from public.wallet_sync_delivered_reward_grants_v2();
  if r.credited_count<>1 or r.credited_coins<>750 or r.credited_points<>75
     or r.account_balance<>1750 then
    raise exception 'First dual-currency sync was incorrect: %', row_to_json(r);
  end if;

  select points into v_points from public.profiles where id=auth.uid();
  if v_points<>1075 then
    raise exception 'Expected profile leaderboard points 1075, got %', v_points;
  end if;

  if not (public.get_season_transition_gift()->>'delivered')::boolean then
    raise exception 'Wrapped should show the gift as delivered after both ledgers sync';
  end if;

  select * into r from public.wallet_sync_delivered_reward_grants_v2();
  if r.credited_count<>0 or r.credited_coins<>0 or r.credited_points<>0
     or r.account_balance<>1750 then
    raise exception 'Repeated dual-currency sync was not idempotent: %', row_to_json(r);
  end if;

  select points into v_points from public.profiles where id=auth.uid();
  if v_points<>1075 then
    raise exception 'Repeated sync duplicated LBPTS; profile total is %', v_points;
  end if;

  if exists (
    select 1 from public.reserve_reward_grants_with_points(
      '77777777-7777-4777-8777-777777777777'::uuid
    ) where kind='season_transition_gift'
  ) then
    raise exception 'Delivered transition gift was reserved again';
  end if;
end $test$;

select 'PASS: Season 01 transition gift awards coins + LBPTS exactly once' as result;
rollback;
