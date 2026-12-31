-- Manual rollback-only test for server-side activity reward credit sync.
-- Run only in Digital Balance Testing. Uses the dedicated test account.
begin;
select set_config('request.jwt.claim.sub','98b714b7-599a-4d7a-a3d6-16382acd8703',true);

insert into public.wallet_accounts(user_id,balance,version,legacy_imported_at)
values (auth.uid(),500,1,now()-interval '1 minute')
on conflict (user_id) do update
set balance=500,version=1,legacy_imported_at=now()-interval '1 minute',
    legacy_import_device_id='11111111-1111-4111-8111-111111111111',
    legacy_import_amount=500,
    legacy_import_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

insert into public.activity_reward_claims(
  user_id,action,period_start,points,coins,created_at,device_id,committed_at,delivered_at
) values (
  auth.uid(),'daily_checkin',date '2099-01-01',1,10,now(),
  '11111111-1111-4111-8111-111111111111',now(),now()
);

do $$
declare r record;
begin
  select * into r from public.wallet_sync_delivered_activity_rewards();
  if r.credited_count <> 1 or r.account_balance <> 510 then
    raise exception 'First activity reward credit sync failed';
  end if;

  select * into r from public.wallet_sync_delivered_activity_rewards();
  if r.credited_count <> 0 or r.account_balance <> 510 then
    raise exception 'Activity reward credit retry was not idempotent';
  end if;

  if (select count(*) from public.wallet_ledger
      where user_id=auth.uid() and idempotency_key like 'activity-reward:%') <> 1 then
    raise exception 'Expected exactly one activity reward ledger entry';
  end if;
end $$;

select 'PASS: confirmed post-import activity reward credited once; retry did not duplicate' as result;
rollback;
