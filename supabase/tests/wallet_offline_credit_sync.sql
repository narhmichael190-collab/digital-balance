-- Rollback-only tests for client-reported offline Focus/Wellbeing credits.
-- Run only in Digital Balance Testing. Uses the dedicated test account.
begin;
select set_config('request.jwt.claim.sub','98b714b7-599a-4d7a-a3d6-16382acd8703',true);

insert into public.wallet_accounts(
  user_id,balance,version,legacy_imported_at,legacy_import_device_id,
  legacy_import_amount,legacy_import_id
) values (
  auth.uid(),1000,1,now()-interval '1 minute',
  '44444444-4444-4444-8444-444444444444',1000,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
)
on conflict(user_id) do update
set balance=1000,version=1,legacy_imported_at=excluded.legacy_imported_at,
    legacy_import_device_id=excluded.legacy_import_device_id,
    legacy_import_amount=1000,legacy_import_id=excluded.legacy_import_id;

select public.wallet_register_device(
  '44444444-4444-4444-8444-444444444444'::uuid,'offline-credit-test'
);

do $$
declare r record;
begin
  select * into r from public.wallet_apply_offline_credit(
    '44444444-4444-4444-8444-444444444444'::uuid,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
    86,'focus_session','focus-session-1',
    jsonb_build_object('minutes',25,'points',38,'recent_streak',2,'mode','Smart')
  );
  if not r.applied or r.account_balance<>1086 then
    raise exception 'Focus offline credit failed';
  end if;

  select * into r from public.wallet_apply_offline_credit(
    '44444444-4444-4444-8444-444444444444'::uuid,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
    86,'focus_session','focus-session-1',
    jsonb_build_object('minutes',25,'points',38,'recent_streak',2,'mode','Smart')
  );
  if r.applied or r.account_balance<>1086 then
    raise exception 'Focus retry duplicated credit';
  end if;

  select * into r from public.wallet_apply_offline_credit(
    '44444444-4444-4444-8444-444444444444'::uuid,
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid,
    20,'wellbeing_completion','walk-reset:wellbeing-1',
    jsonb_build_object('activity_id','walk-reset','duration_secs',600)
  );
  if not r.applied or r.account_balance<>1106 then
    raise exception 'Wellbeing offline credit failed';
  end if;

  select * into r from public.wallet_apply_offline_credit(
    '44444444-4444-4444-8444-444444444444'::uuid,
    'ffffffff-ffff-4fff-8fff-ffffffffffff'::uuid,
    80,'challenge_reward','slot0:two-strong-sessions:0',
    jsonb_build_object(
      'challenge_type','two-strong-sessions',
      'challenge_id','slot0:two-strong-sessions:0'
    )
  );
  if not r.applied or r.account_balance<>1186 then
    raise exception 'Challenge offline credit failed';
  end if;

  begin
    perform * from public.wallet_apply_offline_credit(
      '44444444-4444-4444-8444-444444444444'::uuid,
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid,
      999,'focus_session','bad-session',
      jsonb_build_object('minutes',25,'points',38,'recent_streak',2,'mode','Smart')
    );
    raise exception 'Invalid Focus credit amount unexpectedly succeeded';
  exception when sqlstate '22023' then null;
  end;

  begin
    perform * from public.wallet_apply_offline_credit(
      '44444444-4444-4444-8444-444444444444'::uuid,
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'::uuid,
      1,'focus_session','missing-metadata','{}'::jsonb
    );
    raise exception 'Missing reward metadata unexpectedly succeeded';
  exception when sqlstate '22023' then null;
  end;

  if (select count(*) from public.wallet_ledger
      where user_id=auth.uid() and idempotency_key like 'offline-credit:%')<>3 then
    raise exception 'Expected exactly two offline credit ledger rows';
  end if;
end $$;

select 'PASS: Focus/Wellbeing/Challenge formulas validated, credits idempotent, invalid amount rejected' as result;
rollback;
