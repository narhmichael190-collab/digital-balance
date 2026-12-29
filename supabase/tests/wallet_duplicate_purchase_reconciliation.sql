-- Rollback-only regression test for duplicate offline catalogue purchases.
-- Run only in the Digital Balance Testing SQL Editor.
-- Uses the dedicated test account and its existing Nebula Core receipt.
-- No wallet, allowance, ledger, or receipt changes should survive this transaction.

begin;
select set_config(
  'request.jwt.claim.sub',
  '98b714b7-599a-4d7a-a3d6-16382acd8703',
  true
);

do $$
declare
  v_user uuid := auth.uid();
  v_device uuid := '0ca341a3-fd39-44d5-b6e0-a34540648d8c';
  v_transaction uuid := 'd4a7b9c2-2e15-4f81-9c63-7a6b5d4e3f21';
  v_before_balance bigint;
  v_before_version bigint;
  v_before_allowance bigint;
  v_after_balance bigint;
  v_after_version bigint;
  v_after_allowance bigint;
  v_receipts_before integer;
  v_receipts_after integer;
  v_result record;
begin
  if v_user is null then
    raise exception 'Test JWT did not resolve to an authenticated user';
  end if;

  if not exists (
    select 1 from public.wallet_purchase_receipts r
    where r.user_id = v_user
      and r.source_type = 'reward_purchase'
      and r.source_id = 'theme:theme-011'
      and r.purchase_scope = 'account'
  ) then
    raise exception 'Precondition failed: test account must already own theme:theme-011';
  end if;

  select w.balance, w.version, a.reserved_remaining
    into v_before_balance, v_before_version, v_before_allowance
  from public.wallet_accounts w
  join public.wallet_devices d
    on d.user_id = w.user_id and d.device_id = v_device
  left join public.wallet_offline_allowances a
    on a.user_id = w.user_id and a.device_id = d.device_id
  where w.user_id = v_user and d.revoked_at is null;

  if not found then
    raise exception 'Precondition failed: test wallet/device is not initialized';
  end if;

  select count(*) into v_receipts_before
  from public.wallet_purchase_receipts
  where user_id = v_user and source_type = 'reward_purchase'
    and source_id = 'theme:theme-011' and purchase_scope = 'account';

  select * into v_result
  from public.wallet_apply_offline_spend(
    v_device,
    v_transaction,
    250,
    'reward_purchase',
    'theme:theme-011',
    jsonb_build_object('source', 'duplicate_purchase_regression_test')
  );

  if v_result.applied or not v_result.already_owned then
    raise exception 'Expected already_owned=true and applied=false; got applied %, already_owned %',
      v_result.applied, v_result.already_owned;
  end if;

  select w.balance, w.version, a.reserved_remaining
    into v_after_balance, v_after_version, v_after_allowance
  from public.wallet_accounts w
  left join public.wallet_offline_allowances a
    on a.user_id = w.user_id and a.device_id = v_device
  where w.user_id = v_user;

  select count(*) into v_receipts_after
  from public.wallet_purchase_receipts
  where user_id = v_user and source_type = 'reward_purchase'
    and source_id = 'theme:theme-011' and purchase_scope = 'account';

  if v_after_balance <> v_before_balance
     or v_after_version <> v_before_version
     or v_after_allowance is distinct from v_before_allowance then
    raise exception 'Duplicate purchase changed wallet state: balance % -> %, version % -> %, allowance % -> %',
      v_before_balance, v_after_balance, v_before_version, v_after_version,
      v_before_allowance, v_after_allowance;
  end if;

  if v_receipts_after <> v_receipts_before then
    raise exception 'Duplicate purchase unexpectedly created another receipt';
  end if;

  if exists (
    select 1 from public.wallet_ledger
    where user_id = v_user
      and idempotency_key = 'offline:' || v_transaction::text
  ) then
    raise exception 'Duplicate purchase unexpectedly created a wallet ledger entry';
  end if;
end
$$;

select 'PASS: already-owned purchase is reported without debit, allowance consumption, ledger entry, or duplicate receipt'
  as result;
rollback;
