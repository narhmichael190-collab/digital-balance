-- Rollback-only end-to-end SQL test for Season 01 reward grant delivery
-- and server wallet crediting. Run only in Digital Balance Testing.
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

select public.wallet_register_device(
  '77777777-7777-4777-8777-777777777777'::uuid,'season-grant-delivery-test'
);

insert into public.balance_reward_grants(
  id,user_id,season_id,reward_type,coins
) values (
  '33333333-cccc-4333-8333-333333333333',auth.uid(),
  'season-01-first-light','season_finale',5000
);

do $$
declare
  g record;
  v_ok boolean;
  r record;
begin
  select * into g from public.reserve_reward_grants(
    '77777777-7777-4777-8777-777777777777'::uuid
  ) where grant_id='33333333-cccc-4333-8333-333333333333';
  if g.grant_id is null or g.kind<>'season_finale' or g.amount<>5000 then
    raise exception 'Season finale grant was not reserved correctly';
  end if;

  v_ok := public.commit_reward_delivery(
    '33333333-cccc-4333-8333-333333333333'::uuid,
    '77777777-7777-4777-8777-777777777777'::uuid
  );
  if not v_ok then raise exception 'Season grant could not be committed'; end if;

  v_ok := public.confirm_reward_delivery(
    '33333333-cccc-4333-8333-333333333333'::uuid,
    '77777777-7777-4777-8777-777777777777'::uuid
  );
  if not v_ok then raise exception 'Season grant could not be confirmed'; end if;

  select * into r from public.wallet_sync_delivered_reward_grants();
  if r.credited_count<>1 or r.credited_coins<>5000 or r.account_balance<>6000 then
    raise exception 'Confirmed season grant did not credit the server wallet';
  end if;

  select * into r from public.wallet_sync_delivered_reward_grants();
  if r.credited_count<>0 or r.credited_coins<>0 or r.account_balance<>6000 then
    raise exception 'Season grant wallet retry credited twice';
  end if;

  if exists (
    select 1 from public.reserve_reward_grants(
      '77777777-7777-4777-8777-777777777777'::uuid
    ) where grant_id='33333333-cccc-4333-8333-333333333333'
  ) then
    raise exception 'Delivered season grant was reserved again';
  end if;
end $$;

select 'PASS: season grant reserve/commit/confirm and wallet credit are idempotent' as result;
rollback;
