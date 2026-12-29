-- Rollback-only test for atomic leaderboard exchange wallet debits.
-- Run only in Digital Balance Testing. Uses the dedicated test account.
begin;
select set_config('request.jwt.claim.sub','98b714b7-599a-4d7a-a3d6-16382acd8703',true);

insert into public.profiles(id,username,display_name,points)
values(auth.uid(),'wallet-exchange-test','Wallet Exchange Test',0)
on conflict(id) do update set points=0;

insert into public.wallet_accounts(
  user_id,balance,version,legacy_imported_at,legacy_import_device_id,
  legacy_import_amount,legacy_import_id
) values (
  auth.uid(),1000,1,now()-interval '1 minute',
  '66666666-6666-4666-8666-666666666666',1000,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
)
on conflict(user_id) do update
set balance=1000,version=1,legacy_imported_at=excluded.legacy_imported_at,
    legacy_import_device_id=excluded.legacy_import_device_id,
    legacy_import_amount=1000,legacy_import_id=excluded.legacy_import_id;

select public.wallet_register_device(
  '66666666-6666-4666-8666-666666666666'::uuid,'exchange-test'
);
select * from public.wallet_reserve_offline_allowance(
  '66666666-6666-4666-8666-666666666666'::uuid,250
);

do $$
declare
  v_points integer;
  v_balance bigint;
  v_reserved bigint;
begin
  v_points := public.exchange_balance_coins_for_points(
    100,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
  );
  if v_points<>10 then raise exception 'Exchange returned wrong point amount'; end if;

  select balance into v_balance from public.wallet_accounts where user_id=auth.uid();
  select sum(reserved_remaining) into v_reserved from public.wallet_offline_allowances where user_id=auth.uid();
  if v_balance<>900 or v_reserved<>250 then
    raise exception 'Exchange did not debit wallet while preserving escrow';
  end if;

  v_points := public.exchange_balance_coins_for_points(
    100,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
  );
  if v_points<>10 then raise exception 'Idempotent exchange retry changed points'; end if;

  begin
    perform public.exchange_balance_coins_for_points(
      800,'cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid
    );
    raise exception 'Exchange that would consume reserved coins unexpectedly succeeded';
  exception when sqlstate 'P0001' then null;
  end;

  select balance into v_balance from public.wallet_accounts where user_id=auth.uid();
  if v_balance<>900 then raise exception 'Failed exchange changed wallet balance'; end if;
  if (select count(*) from public.wallet_ledger
      where user_id=auth.uid() and idempotency_key='exchange:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')<>1 then
    raise exception 'Expected one exchange ledger row';
  end if;
  if (select count(*) from public.wallet_ledger
      where user_id=auth.uid() and idempotency_key='exchange:cccccccc-cccc-4ccc-8ccc-cccccccccccc')<>0 then
    raise exception 'Rejected exchange unexpectedly wrote a ledger row';
  end if;
  if (select points from public.profiles where id=auth.uid())<>10 then
    raise exception 'Rejected exchange unexpectedly awarded leaderboard points';
  end if;
end $$;

select 'PASS: exchange and wallet debit are atomic, idempotent, and preserve offline escrow' as result;
rollback;
