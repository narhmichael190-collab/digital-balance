-- Rollback-only test: rewards delivered before opening-balance import must
-- be included in that import and excluded from a second server credit.
begin;
select set_config('request.jwt.claim.sub','98b714b7-599a-4d7a-a3d6-16382acd8703',true);

insert into public.wallet_accounts(user_id,balance,version)
values(auth.uid(),0,0)
on conflict(user_id) do update
set balance=0,version=0,legacy_imported_at=null,
    legacy_import_device_id=null,legacy_import_amount=null,legacy_import_id=null;

select public.wallet_register_device(
  '88888888-8888-4888-8888-888888888888'::uuid,'pre-import-season-grant-test'
);

insert into public.balance_reward_grants(
  id,user_id,season_id,reward_type,coins,created_at
) values (
  '44444444-dddd-4444-8444-444444444444',auth.uid(),
  'season-01-first-light','season_finale',5000,now()-interval '2 minutes'
);

do $$
declare g record; v_ok boolean; r record;
begin
  begin
    perform * from public.wallet_import_legacy_balance(
      '88888888-8888-4888-8888-888888888888'::uuid,
      1000,
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid
    );
    raise exception 'Import unexpectedly passed while a season grant was pending';
  exception when sqlstate '55000' then null;
  end;

  select * into g from public.reserve_reward_grants(
    '88888888-8888-4888-8888-888888888888'::uuid
  ) where grant_id='44444444-dddd-4444-8444-444444444444';
  if g.grant_id is null then raise exception 'Pre-import season grant was not reserved'; end if;

  v_ok := public.commit_reward_delivery(
    '44444444-dddd-4444-8444-444444444444'::uuid,
    '88888888-8888-4888-8888-888888888888'::uuid
  );
  if not v_ok then raise exception 'Pre-import grant could not be committed'; end if;

  v_ok := public.confirm_reward_delivery(
    '44444444-dddd-4444-8444-444444444444'::uuid,
    '88888888-8888-4888-8888-888888888888'::uuid
  );
  if not v_ok then raise exception 'Pre-import grant could not be confirmed'; end if;

  perform * from public.wallet_import_legacy_balance(
    '88888888-8888-4888-8888-888888888888'::uuid,
    6000,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  );

  select * into r from public.wallet_sync_delivered_reward_grants();
  if r.credited_count<>0 or r.credited_coins<>0 or r.account_balance<>6000 then
    raise exception 'Pre-import delivered grant was credited twice';
  end if;

  if exists(
    select 1 from public.wallet_ledger
    where user_id=auth.uid()
      and idempotency_key='season-reward-grant:44444444-dddd-4444-8444-444444444444'
  ) then
    raise exception 'Pre-import grant created a duplicate reward ledger row';
  end if;
end $$;

select 'PASS: pending grant blocks import; delivered pre-import grant is included once' as result;
rollback;
