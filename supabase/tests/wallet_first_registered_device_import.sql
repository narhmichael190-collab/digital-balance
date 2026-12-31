-- Rollback-only test that only the earliest registered active device
-- can perform the one-time legacy wallet import.
begin;
select set_config('request.jwt.claim.sub','98b714b7-599a-4d7a-a3d6-16382acd8703',true);

insert into public.wallet_accounts(user_id,balance,version)
values(auth.uid(),0,0)
on conflict(user_id) do update
set balance=0,version=0,legacy_imported_at=null,
    legacy_import_device_id=null,legacy_import_amount=null,legacy_import_id=null;

select public.wallet_register_device(
  '99999999-9999-4999-8999-999999999991'::uuid,'first-wallet-device'
);
select pg_sleep(0.02);
select public.wallet_register_device(
  '99999999-9999-4999-8999-999999999992'::uuid,'second-wallet-device'
);

do $$
declare r record;
begin
  begin
    perform * from public.wallet_import_legacy_balance(
      '99999999-9999-4999-8999-999999999992'::uuid,
      500,
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
    );
    raise exception 'Second registered device unexpectedly imported the wallet';
  exception when sqlstate '42501' then null;
  end;

  select * into r from public.wallet_import_legacy_balance(
    '99999999-9999-4999-8999-999999999991'::uuid,
    500,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
  );
  if not r.applied or r.account_balance<>500
    or r.imported_device_id<>'99999999-9999-4999-8999-999999999991'::uuid then
    raise exception 'First registered device import failed';
  end if;
end $$;

select 'PASS: first registered device imports; later device is rejected' as result;
rollback;
