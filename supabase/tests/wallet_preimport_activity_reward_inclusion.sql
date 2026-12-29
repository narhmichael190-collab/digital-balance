-- Rollback-only test: a pending activity reward delivered before import
-- must be included in the local opening total, not credited twice afterward.
begin;
select set_config('request.jwt.claim.sub','98b714b7-599a-4d7a-a3d6-16382acd8703',true);

insert into public.wallet_accounts(user_id,balance,version)
values(auth.uid(),0,0)
on conflict(user_id) do update
set balance=0,version=0,legacy_imported_at=null,
    legacy_import_device_id=null,legacy_import_amount=null,legacy_import_id=null;

select public.wallet_register_device(
  'aaaaaaaa-1111-4111-8111-111111111111'::uuid,'pre-import-activity-grant-test'
);

insert into public.activity_reward_claims(
  id,user_id,action,period_start,points,coins,created_at
) values (
  'bbbbbbbb-1111-4111-8111-111111111111',auth.uid(),
  'weekly_consistency',date '2099-01-01',10,10,now()-interval '2 minutes'
);

do $$
declare g record; v_ok boolean; r record;
begin
  begin
    perform * from public.wallet_import_legacy_balance(
      'aaaaaaaa-1111-4111-8111-111111111111'::uuid,
      1000,
      'dddddddd-1111-4111-8111-111111111111'::uuid
    );
    raise exception 'Import unexpectedly passed while an activity reward was pending';
  exception when sqlstate '55000' then null;
  end;

  select * into g from public.reserve_activity_reward_grants(
    'aaaaaaaa-1111-4111-8111-111111111111'
  ) where grant_id='bbbbbbbb-1111-4111-8111-111111111111';
  if g.grant_id is null or g.amount<>10 then
    raise exception 'Pending activity reward was not reserved';
  end if;

  v_ok := public.commit_activity_reward_delivery(
    'bbbbbbbb-1111-4111-8111-111111111111'::uuid,
    'aaaaaaaa-1111-4111-8111-111111111111'
  );
  if not v_ok then raise exception 'Activity reward could not be committed'; end if;

  v_ok := public.confirm_activity_reward_delivery(
    'bbbbbbbb-1111-4111-8111-111111111111'::uuid,
    'aaaaaaaa-1111-4111-8111-111111111111'
  );
  if not v_ok then raise exception 'Activity reward could not be confirmed'; end if;

  perform * from public.wallet_import_legacy_balance(
    'aaaaaaaa-1111-4111-8111-111111111111'::uuid,
    1010,
    'cccccccc-1111-4111-8111-111111111111'::uuid
  );

  select * into r from public.wallet_sync_delivered_activity_rewards();
  if r.credited_count<>0 or r.account_balance<>1010 then
    raise exception 'Pre-import activity reward was credited twice';
  end if;

  if exists(
    select 1 from public.wallet_ledger
    where user_id=auth.uid()
      and idempotency_key='activity-reward:bbbbbbbb-1111-4111-8111-111111111111'
  ) then
    raise exception 'Pre-import activity reward created a duplicate wallet ledger row';
  end if;
end $$;

select 'PASS: pending activity reward blocks import; delivered pre-import reward is included once' as result;
rollback;
