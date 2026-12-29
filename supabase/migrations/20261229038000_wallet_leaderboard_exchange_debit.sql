-- Keep the existing idempotent exchange RPC, but make every newly-created
-- exchange receipt debit the central wallet in the same Postgres transaction.
-- This also protects older clients that still call the existing RPC directly.

create or replace function public.apply_leaderboard_exchange_wallet_debit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance bigint;
  v_version bigint;
  v_reserved bigint;
  v_imported_at timestamptz;
  v_existing public.wallet_ledger%rowtype;
begin
  select w.balance, w.version, w.legacy_imported_at
    into v_balance, v_version, v_imported_at
  from public.wallet_accounts w
  where w.user_id = new.user_id
  for update;

  -- Accounts that have not moved onto the server wallet yet keep the legacy
  -- exchange behavior. New app startup imports before allowing an exchange.
  if not found or v_imported_at is null then
    return new;
  end if;

  select l.* into v_existing
  from public.wallet_ledger l
  where l.user_id = new.user_id
    and l.idempotency_key = 'exchange:' || new.exchange_id::text;

  if found then
    if v_existing.coin_delta <> -new.coins_spent
      or v_existing.source_type <> 'leaderboard_exchange'
      or v_existing.source_id <> new.exchange_id::text then
      raise exception 'Exchange wallet receipt conflicts with an existing transaction'
        using errcode = '22023';
    end if;
    return new;
  end if;

  select coalesce(sum(a.reserved_remaining), 0)
    into v_reserved
  from public.wallet_offline_allowances a
  where a.user_id = new.user_id;

  if v_balance - v_reserved < new.coins_spent then
    raise exception 'Not enough unreserved Balance Coins for this exchange'
      using errcode = 'P0001';
  end if;

  update public.wallet_accounts w
    set balance = w.balance - new.coins_spent,
        version = w.version + 1,
        updated_at = now()
  where w.user_id = new.user_id
  returning w.balance, w.version into v_balance, v_version;

  insert into public.wallet_ledger(
    user_id, idempotency_key, transaction_type, coin_delta,
    source_type, source_id, device_id, metadata
  ) values (
    new.user_id,
    'exchange:' || new.exchange_id::text,
    'exchange',
    -new.coins_spent,
    'leaderboard_exchange',
    new.exchange_id::text,
    null,
    jsonb_build_object(
      'points_awarded', new.points_awarded,
      'exchange_date_utc', new.exchange_date
    )
  );

  return new;
end;
$$;

drop trigger if exists debit_wallet_for_leaderboard_exchange
  on public.leaderboard_exchange_receipts;

create trigger debit_wallet_for_leaderboard_exchange
after insert on public.leaderboard_exchange_receipts
for each row execute function public.apply_leaderboard_exchange_wallet_debit();

revoke all on function public.apply_leaderboard_exchange_wallet_debit() from public, anon, authenticated;

comment on function public.apply_leaderboard_exchange_wallet_debit()
  is 'Atomically debits imported server wallets for each leaderboard exchange receipt while preserving offline escrow allowances.';
