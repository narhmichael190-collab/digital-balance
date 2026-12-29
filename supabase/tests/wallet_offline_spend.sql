-- Rollback-only test for offline wallet spending.
-- Run only in Digital Balance Testing. Uses the dedicated test account.
begin;
select set_config('request.jwt.claim.sub','98b714b7-599a-4d7a-a3d6-16382acd8703',true);

insert into public.wallet_accounts(
  user_id,balance,version,legacy_imported_at,legacy_import_device_id,
  legacy_import_amount,legacy_import_id
) values (
  auth.uid(),1000,1,now()-interval '1 minute',
  '33333333-3333-4333-8333-333333333333',1000,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
)
on conflict (user_id) do update
set balance=1000,version=1,legacy_imported_at=excluded.legacy_imported_at,
    legacy_import_device_id=excluded.legacy_import_device_id,
    legacy_import_amount=1000,legacy_import_id=excluded.legacy_import_id;

select public.wallet_register_device(
  '33333333-3333-4333-8333-333333333333'::uuid,'offline-spend-test'
);
select * from public.wallet_reserve_offline_allowance(
  '33333333-3333-4333-8333-333333333333'::uuid,250
);

do $$
declare r record;
begin
  select * into r from public.wallet_apply_offline_spend(
    '33333333-3333-4333-8333-333333333333'::uuid,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
    90,'reward_purchase','theme:theme-12',
    jsonb_build_object('reward_id','theme:theme-12')
  );
  if not r.applied or r.account_balance <> 910 or r.device_reserved_remaining <> 160 then
    raise exception 'First offline spend did not update wallet and allowance';
  end if;

  select * into r from public.wallet_apply_offline_spend(
    '33333333-3333-4333-8333-333333333333'::uuid,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
    90,'reward_purchase','theme:theme-12',
    jsonb_build_object('reward_id','theme:theme-12')
  );
  if r.applied or r.account_balance <> 910 or r.device_reserved_remaining <> 160 then
    raise exception 'Offline spend retry was not idempotent';
  end if;

  begin
    perform * from public.wallet_apply_offline_spend(
      '33333333-3333-4333-8333-333333333333'::uuid,
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid,
      161,'reward_purchase','theme:theme-13','{}'::jsonb
    );
    raise exception 'Overspend beyond reserved allowance unexpectedly succeeded';
  exception when sqlstate 'P0001' then null;
  end;

  if (select count(*) from public.wallet_ledger
      where user_id=auth.uid() and idempotency_key='offline:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') <> 1 then
    raise exception 'Expected exactly one offline spend ledger row';
  end if;
end $$;

select 'PASS: offline spend deducted once, allowance escrow preserved, overspend rejected' as result;
rollback;
