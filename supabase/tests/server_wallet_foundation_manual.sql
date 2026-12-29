-- Manual SQL Editor test for the isolated server wallet foundation.
-- Run only against Digital Balance Testing. All test writes are rolled back.
begin;

select set_config(
  'request.jwt.claim.sub',
  (select id::text from public.profiles order by created_at limit 1),
  true
);

select public.wallet_register_device(
  '11111111-1111-4111-8111-111111111111'::uuid,
  'Wallet test A'
);
select public.wallet_register_device(
  '22222222-2222-4222-8222-222222222222'::uuid,
  'Wallet test B'
);

-- Disposable seed; transaction rollback restores the original wallet state.
update public.wallet_accounts
set balance = 1000, version = version + 1
where user_id = auth.uid();

do $$
declare
  v record;
  v_count integer;
begin
  select * into v from public.wallet_reserve_offline_allowance(
    '11111111-1111-4111-8111-111111111111'::uuid, 300
  );
  if v.device_reserved_remaining <> 300 then
    raise exception 'FAIL: device A allowance';
  end if;

  select * into v from public.wallet_reserve_offline_allowance(
    '22222222-2222-4222-8222-222222222222'::uuid, 500
  );
  if v.device_reserved_remaining <> 500 then
    raise exception 'FAIL: device B allowance';
  end if;

  select * into v from public.wallet_apply_offline_spend(
    '11111111-1111-4111-8111-111111111111'::uuid,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    125, 'vault_purchase', 'test-item-a', '{"test":true}'::jsonb
  );
  if not v.applied or v.account_balance <> 875
     or v.device_reserved_remaining <> 175 then
    raise exception 'FAIL: first offline debit';
  end if;

  select * into v from public.wallet_apply_offline_spend(
    '11111111-1111-4111-8111-111111111111'::uuid,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    125, 'vault_purchase', 'test-item-a', '{"test":true}'::jsonb
  );
  if v.applied or v.account_balance <> 875 then
    raise exception 'FAIL: duplicate retry was not idempotent';
  end if;

  begin
    perform * from public.wallet_apply_offline_spend(
      '11111111-1111-4111-8111-111111111111'::uuid,
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      126, 'vault_purchase', 'test-item-a', '{"test":true}'::jsonb
    );
    raise exception 'ASSERTION: mismatched retry was accepted';
  exception when sqlstate '22023' then
    null;
  end;

  begin
    perform * from public.wallet_apply_offline_spend(
      '11111111-1111-4111-8111-111111111111'::uuid,
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
      176, 'vault_purchase', 'test-item-b', '{}'::jsonb
    );
    raise exception 'ASSERTION: allowance overrun was accepted';
  exception when sqlstate 'P0001' then
    null;
  end;

  select * into v from public.wallet_get_state(
    '11111111-1111-4111-8111-111111111111'::uuid
  );
  if v.device_reserved_remaining <> 175 then
    raise exception 'FAIL: device A wallet state';
  end if;

  select * into v from public.wallet_get_state(
    '22222222-2222-4222-8222-222222222222'::uuid
  );
  if v.device_reserved_remaining <> 500 then
    raise exception 'FAIL: device B wallet state';
  end if;

  select count(*) into v_count
  from public.wallet_ledger
  where user_id = auth.uid()
    and idempotency_key = 'offline:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_count <> 1 then
    raise exception 'FAIL: duplicate ledger entry';
  end if;
end
$$;

select 'PASS: device escrow, debit, idempotency, mismatch rejection, allowance cap, and per-device state'
  as test_result;
rollback;
