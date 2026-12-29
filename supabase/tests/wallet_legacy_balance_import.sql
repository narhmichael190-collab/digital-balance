-- Manual rollback-only test for the one-time legacy wallet import.
-- Run only in Digital Balance Testing. Uses the dedicated test account.
begin;
select set_config('request.jwt.claim.sub','98b714b7-599a-4d7a-a3d6-16382acd8703',true);

select public.wallet_register_device(
  '11111111-1111-4111-8111-111111111111'::uuid,
  'legacy-import-test'
);
select public.wallet_register_device(
  '22222222-2222-4222-8222-222222222222'::uuid,
  'second-device-test'
);

do $$
declare r record;
begin
  select * into r from public.wallet_import_legacy_balance(
    '11111111-1111-4111-8111-111111111111'::uuid,
    1234,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  );
  if not r.applied or r.account_balance <> 1234 or r.imported_amount <> 1234 then
    raise exception 'Initial legacy import failed';
  end if;

  select * into r from public.wallet_import_legacy_balance(
    '11111111-1111-4111-8111-111111111111'::uuid,
    1234,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  );
  if r.applied or r.account_balance <> 1234 then
    raise exception 'Identical retry was not idempotent';
  end if;

  select * into r from public.wallet_get_legacy_import_status(
    '11111111-1111-4111-8111-111111111111'::uuid
  );
  if not r.imported or r.imported_amount <> 1234
    or r.imported_device_id <> '11111111-1111-4111-8111-111111111111'::uuid
    or r.account_balance <> 1234 then
    raise exception 'Legacy import status did not match the completed import';
  end if;

  begin
    perform * from public.wallet_import_legacy_balance(
      '22222222-2222-4222-8222-222222222222'::uuid,
      1234,
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
    );
    raise exception 'Second-device import unexpectedly succeeded';
  exception when unique_violation then null;
  end;

  begin
    perform * from public.wallet_import_legacy_balance(
      '11111111-1111-4111-8111-111111111111'::uuid,
      1235,
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid
    );
    raise exception 'Changed-amount retry unexpectedly succeeded';
  exception when unique_violation then null;
  end;

  if (select balance from public.wallet_accounts where user_id = auth.uid()) <> 1234
    or (select count(*) from public.wallet_ledger
        where user_id = auth.uid() and transaction_type = 'legacy_import') <> 1 then
    raise exception 'Legacy import accounting mismatch';
  end if;
end $$;

select 'PASS: one-time import, identical retry, second-device rejection, changed-amount rejection' as result;
rollback;
