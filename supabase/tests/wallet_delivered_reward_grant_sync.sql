-- Rollback-only test for server wallet sync of confirmed season reward grants.
-- Run only in Digital Balance Testing. Uses the dedicated test account.
begin;
select set_config('request.jwt.claim.sub','98b714b7-599a-4d7a-a3d6-16382acd8703',true);

insert into public.wallet_accounts(
  user_id,balance,version,legacy_imported_at,legacy_import_device_id,
  legacy_import_amount,legacy_import_id
) values (
  auth.uid(),1000,1,now()-interval '1 minute',
  '55555555-5555-4555-8555-555555555555',1000,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
)
on conflict(user_id) do update
set balance=1000,version=1,legacy_imported_at=excluded.legacy_imported_at,
    legacy_import_device_id=excluded.legacy_import_device_id,
    legacy_import_amount=1000,legacy_import_id=excluded.legacy_import_id;

select public.wallet_register_device(
  '55555555-5555-4555-8555-555555555555'::uuid,'season-grant-sync-test'
);

insert into public.balance_reward_grants(
  id,user_id,season_id,reward_type,coins,created_at,device_id,
  committed_at,delivered_at
) values
(
  '11111111-aaaa-4111-8111-111111111111',auth.uid(),
  'season-01-first-light','season_finale',5000,
  now()-interval '2 minutes','55555555-5555-4555-8555-555555555555',
  now()-interval '2 minutes',now()-interval '2 minutes'
),
(
  '22222222-bbbb-4222-8222-222222222222',auth.uid(),
  'season-01-first-light','season_transition_gift',1500,
  now(),'55555555-5555-4555-8555-555555555555',
  now(),now()
);

do $$
declare r record;
begin
  select * into r from public.wallet_sync_delivered_reward_grants();
  if r.credited_count<>1 or r.credited_coins<>1500 or r.account_balance<>2500 then
    raise exception 'Post-import delivered grant did not credit exactly once';
  end if;

  select * into r from public.wallet_sync_delivered_reward_grants();
  if r.credited_count<>0 or r.credited_coins<>0 or r.account_balance<>2500 then
    raise exception 'Retry credited the same season reward twice';
  end if;

  if exists(
    select 1 from public.wallet_ledger
    where user_id=auth.uid()
      and idempotency_key='season-reward-grant:11111111-aaaa-4111-8111-111111111111'
  ) then
    raise exception 'Pre-import reward grant was credited a second time';
  end if;

  if (select count(*) from public.wallet_ledger
      where user_id=auth.uid()
        and idempotency_key='season-reward-grant:22222222-bbbb-4222-8222-222222222222')<>1 then
    raise exception 'Expected one ledger row for post-import delivered grant';
  end if;
end $$;

select 'PASS: post-import delivered season grant credited once; pre-import grant excluded' as result;
rollback;
