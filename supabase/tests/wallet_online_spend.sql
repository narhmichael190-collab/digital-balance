-- Manual SQL Editor test for wallet_spend_online.
-- Run only in Digital Balance Testing. All mutations are rolled back.
begin;

select set_config('request.jwt.claim.sub','98b714b7-599a-4d7a-a3d6-16382acd8703',true);

insert into public.wallet_accounts(user_id,balance,version)
values ('98b714b7-599a-4d7a-a3d6-16382acd8703',100,0)
on conflict(user_id) do update set balance=100,version=0;

insert into public.wallet_devices(user_id,device_id,device_label)
values ('98b714b7-599a-4d7a-a3d6-16382acd8703','11111111-1111-4111-8111-111111111111','wallet-test-device')
on conflict(user_id,device_id) do update set revoked_at=null;

select * from public.wallet_reserve_offline_allowance(
  '11111111-1111-4111-8111-111111111111',30
);

select * from public.wallet_spend_online(
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  20,'test_purchase','test-item','{"test":true}'::jsonb
);

do $$
declare
  v_result record;
begin
  select * into v_result from public.wallet_spend_online(
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222',
    20,'test_purchase','test-item','{"test":true}'::jsonb
  );

  if v_result.applied then
    raise exception 'Retry incorrectly applied the debit twice';
  end if;
  if v_result.account_balance <> 80 or v_result.unreserved_balance <> 50 then
    raise exception 'Unexpected retry state: balance %, unreserved %',
      v_result.account_balance, v_result.unreserved_balance;
  end if;

  begin
    perform * from public.wallet_spend_online(
      '11111111-1111-4111-8111-111111111111',
      '33333333-3333-4333-8333-333333333333',
      51,'test_purchase','too-large','{}'::jsonb
    );
    raise exception 'Overspend unexpectedly succeeded';
  exception when others then
    if sqlerrm = 'Overspend unexpectedly succeeded' then
      raise;
    end if;
  end;
end $$;

select 'PASS: escrow preserved, online spend atomic, retry idempotent, overspend rejected'
  as test_result;

rollback;
