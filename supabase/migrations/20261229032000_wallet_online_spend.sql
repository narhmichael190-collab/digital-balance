-- Online wallet spending is atomic with the server ledger and cannot consume
-- funds escrowed for offline use on any registered device.
create or replace function public.wallet_spend_online(
  p_device_id uuid,
  p_transaction_id uuid,
  p_amount integer,
  p_source_type text,
  p_source_id text,
  p_metadata jsonb default '{}'::jsonb
)
returns table (
  applied boolean,
  account_balance bigint,
  wallet_version bigint,
  unreserved_balance bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_key text;
  v_existing public.wallet_ledger%rowtype;
  v_balance bigint;
  v_version bigint;
  v_reserved bigint;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_device_id is null or p_transaction_id is null
    or p_amount is null or p_amount < 1 or p_amount > 50000
    or p_source_type is null or char_length(p_source_type) not between 1 and 60
    or p_source_id is null or char_length(p_source_id) not between 1 and 160
    or coalesce(jsonb_typeof(p_metadata), 'null') <> 'object'
    or pg_column_size(coalesce(p_metadata, '{}'::jsonb)) > 4096 then
    raise exception 'Invalid online spend transaction' using errcode = '22023';
  end if;

  v_key := 'online:' || p_transaction_id::text;

  perform 1 from public.wallet_accounts w
  where w.user_id = v_user for update;
  if not found then
    raise exception 'Wallet is not initialized' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.wallet_devices d
    where d.user_id = v_user and d.device_id = p_device_id
      and d.revoked_at is null
  ) then
    raise exception 'This wallet device is not active' using errcode = '42501';
  end if;

  select l.* into v_existing
  from public.wallet_ledger l
  where l.user_id = v_user and l.idempotency_key = v_key;

  if found then
    if v_existing.coin_delta <> -p_amount
      or v_existing.device_id <> p_device_id
      or v_existing.source_type <> p_source_type
      or v_existing.source_id <> p_source_id then
      raise exception 'Transaction ID was already used with different details' using errcode = '22023';
    end if;
    select w.balance, w.version,
      coalesce((select sum(a.reserved_remaining) from public.wallet_offline_allowances a where a.user_id = v_user),0)
    into v_balance, v_version, v_reserved
    from public.wallet_accounts w where w.user_id = v_user;
    return query select false, v_balance, v_version, greatest(v_balance - v_reserved, 0);
    return;
  end if;

  select coalesce(sum(a.reserved_remaining), 0) into v_reserved
  from public.wallet_offline_allowances a
  where a.user_id = v_user;

  update public.wallet_accounts w
  set balance = w.balance - p_amount,
      version = w.version + 1,
      updated_at = now()
  where w.user_id = v_user
    and w.balance - v_reserved >= p_amount
  returning w.balance, w.version into v_balance, v_version;

  if not found then
    raise exception 'Not enough unreserved Balance Coins' using errcode = 'P0001';
  end if;

  insert into public.wallet_ledger(
    user_id, idempotency_key, transaction_type, coin_delta,
    source_type, source_id, device_id, metadata
  ) values (
    v_user, v_key, 'online_spend', -p_amount,
    p_source_type, p_source_id, p_device_id, coalesce(p_metadata, '{}'::jsonb)
  );

  return query select true, v_balance, v_version, greatest(v_balance - v_reserved, 0);
end;
$$;

revoke all on function public.wallet_spend_online(uuid, uuid, integer, text, text, jsonb) from public, anon;
grant execute on function public.wallet_spend_online(uuid, uuid, integer, text, text, jsonb) to authenticated;
comment on function public.wallet_spend_online(uuid, uuid, integer, text, text, jsonb)
  is 'Idempotently spends only unreserved server wallet coins; offline escrow remains unavailable to online purchases.';
