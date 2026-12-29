-- One-time migration of an existing local Balance Coin balance.
-- The first registered device may import the legacy balance exactly once.
-- This preserves balances during cutover, but the old local value cannot be
-- independently authenticated; record its provenance explicitly.

alter table public.wallet_accounts
  add column if not exists legacy_imported_at timestamptz,
  add column if not exists legacy_import_device_id uuid,
  add column if not exists legacy_import_amount bigint,
  add column if not exists legacy_import_id uuid;

alter table public.wallet_ledger
  drop constraint if exists wallet_ledger_transaction_type_check;

alter table public.wallet_ledger
  add constraint wallet_ledger_transaction_type_check
  check (transaction_type in (
    'offline_spend','online_spend','credit','refund','exchange','legacy_import'
  ));

create or replace function public.wallet_import_legacy_balance(
  p_device_id uuid,
  p_amount bigint,
  p_import_id uuid
)
returns table (
  applied boolean,
  account_balance bigint,
  wallet_version bigint,
  imported_device_id uuid,
  imported_amount bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_balance bigint;
  v_version bigint;
  v_imported_at timestamptz;
  v_imported_device uuid;
  v_imported_amount bigint;
  v_imported_id uuid;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_device_id is null or p_import_id is null
    or p_amount is null or p_amount < 0 or p_amount > 2000000000 then
    raise exception 'Invalid legacy wallet balance' using errcode = '22023';
  end if;

  perform 1
  from public.wallet_accounts w
  where w.user_id = v_user
  for update;

  if not found then
    insert into public.wallet_accounts(user_id)
    values (v_user)
    on conflict (user_id) do nothing;

    perform 1
    from public.wallet_accounts w
    where w.user_id = v_user
    for update;
  end if;

  if not exists (
    select 1 from public.wallet_devices d
    where d.user_id = v_user
      and d.device_id = p_device_id
      and d.revoked_at is null
  ) then
    raise exception 'Register this device before importing the legacy balance'
      using errcode = '42501';
  end if;

  select w.balance, w.version, w.legacy_imported_at,
         w.legacy_import_device_id, w.legacy_import_amount, w.legacy_import_id
    into v_balance, v_version, v_imported_at,
         v_imported_device, v_imported_amount, v_imported_id
  from public.wallet_accounts w
  where w.user_id = v_user;

  if v_imported_at is not null then
    if v_imported_device = p_device_id
      and v_imported_amount = p_amount
      and v_imported_id = p_import_id then
      return query select false, v_balance, v_version,
        v_imported_device, v_imported_amount;
      return;
    end if;
    raise exception 'A legacy balance has already been imported for this account'
      using errcode = '23505';
  end if;

  if v_balance <> 0 or exists (
    select 1 from public.wallet_ledger l where l.user_id = v_user
  ) then
    raise exception 'Legacy import is closed because this wallet already has activity'
      using errcode = '55000';
  end if;

  update public.wallet_accounts w
  set balance = p_amount,
      version = w.version + case when p_amount > 0 then 1 else 0 end,
      legacy_imported_at = now(),
      legacy_import_device_id = p_device_id,
      legacy_import_amount = p_amount,
      legacy_import_id = p_import_id,
      updated_at = now()
  where w.user_id = v_user
  returning w.balance, w.version
    into v_balance, v_version;

  if p_amount > 0 then
    insert into public.wallet_ledger(
      user_id, idempotency_key, transaction_type, coin_delta,
      source_type, source_id, device_id, metadata
    ) values (
      v_user, 'legacy-import', 'legacy_import', p_amount,
      'legacy_wallet', p_import_id::text, p_device_id,
      jsonb_build_object(
        'provenance', 'first_registered_device_local_balance',
        'verification', 'legacy_value_not_independently_verifiable'
      )
    );
  end if;

  return query select true, v_balance, v_version, p_device_id, p_amount;
end;
$$;

revoke all on function public.wallet_import_legacy_balance(uuid, bigint, uuid)
  from public, anon;
grant execute on function public.wallet_import_legacy_balance(uuid, bigint, uuid)
  to authenticated;

comment on function public.wallet_import_legacy_balance(uuid, bigint, uuid)
  is 'Imports one legacy local Balance Coin total once per account; first registered device only. Legacy amount is client-reported and not independently verifiable.';
