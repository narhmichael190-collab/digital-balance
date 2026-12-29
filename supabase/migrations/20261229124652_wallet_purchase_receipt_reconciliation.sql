-- Reconcile purchases already present in the wallet ledger and make ownership
-- readable across devices. A duplicate offline purchase never changes server
-- allowance totals: the attempted local debit is refunded and the client then
-- replaces its allowance snapshot with the server value.

insert into public.wallet_purchase_receipts(
  user_id, device_id, source_type, source_id, purchase_scope, price, transaction_id, created_at
)
select distinct on (l.user_id, l.source_type, l.source_id)
  l.user_id,
  l.device_id,
  l.source_type,
  l.source_id,
  'account',
  (-l.coin_delta)::bigint,
  substring(l.idempotency_key from '^[^:]+:(.*)$')::uuid,
  l.created_at
from public.wallet_ledger l
join public.wallet_devices d
  on d.user_id = l.user_id and d.device_id = l.device_id
where l.source_type = 'reward_purchase'
  and l.coin_delta < 0
  and l.device_id is not null
  and public.wallet_catalog_price(l.source_type, l.source_id) = -l.coin_delta
  and substring(l.idempotency_key from '^[^:]+:(.*)$') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
order by l.user_id, l.source_type, l.source_id, l.created_at, l.id
on conflict do nothing;

insert into public.wallet_purchase_receipts(
  user_id, device_id, source_type, source_id, purchase_scope, price, transaction_id, created_at
)
select
  l.user_id,
  l.device_id,
  l.source_type,
  l.source_id,
  'device',
  (-l.coin_delta)::bigint,
  substring(l.idempotency_key from '^[^:]+:(.*)$')::uuid,
  l.created_at
from public.wallet_ledger l
join public.wallet_devices d
  on d.user_id = l.user_id and d.device_id = l.device_id
where l.source_type = 'journal_cosmetic_purchase'
  and l.coin_delta < 0
  and l.device_id is not null
  and public.wallet_catalog_price(l.source_type, l.source_id) = -l.coin_delta
  and substring(l.idempotency_key from '^[^:]+:(.*)$') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
on conflict do nothing;

create or replace function public.wallet_apply_offline_spend(
  p_device_id uuid,
  p_transaction_id uuid,
  p_amount integer,
  p_source_type text,
  p_source_id text,
  p_metadata jsonb default '{}'::jsonb
)
returns table (
  applied boolean,
  already_owned boolean,
  account_balance bigint,
  wallet_version bigint,
  device_reserved_remaining bigint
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
  v_remaining bigint;
  v_price integer;
  v_scope text;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_device_id is null or p_transaction_id is null
    or p_amount is null or p_amount < 1 or p_amount > 50000
    or p_source_type not in ('reward_purchase', 'journal_cosmetic_purchase')
    or p_source_id is null or char_length(p_source_id) not between 1 and 160
    or coalesce(jsonb_typeof(p_metadata), 'null') <> 'object'
    or pg_column_size(coalesce(p_metadata, '{}'::jsonb)) > 4096 then
    raise exception 'Invalid offline purchase transaction' using errcode = '22023';
  end if;

  v_price := public.wallet_catalog_price(p_source_type, p_source_id);
  if v_price is null or v_price < 1 or v_price <> p_amount then
    raise exception 'The purchase price does not match the current catalogue' using errcode = '22023';
  end if;
  v_scope := case when p_source_type = 'reward_purchase' then 'account' else 'device' end;
  v_key := 'offline:' || p_transaction_id::text;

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
    select w.balance, w.version, coalesce(a.reserved_remaining, 0)
      into v_balance, v_version, v_remaining
    from public.wallet_accounts w
    left join public.wallet_offline_allowances a
      on a.user_id = w.user_id and a.device_id = p_device_id
    where w.user_id = v_user;
    return query select false, false, v_balance, v_version, v_remaining;
    return;
  end if;

  if exists (
    select 1 from public.wallet_purchase_receipts r
    where r.user_id = v_user and r.source_type = p_source_type
      and r.source_id = p_source_id
      and r.purchase_scope = v_scope
      and (v_scope = 'account' or r.device_id = p_device_id)
  ) then
    -- No server allowance was consumed for this attempted transaction.
    -- The client refunds its local outbox debit and replaces its allowance
    -- with this authoritative server snapshot.
    select w.balance, w.version, coalesce(a.reserved_remaining, 0)
      into v_balance, v_version, v_remaining
    from public.wallet_accounts w
    left join public.wallet_offline_allowances a
      on a.user_id = w.user_id and a.device_id = p_device_id
    where w.user_id = v_user;
    return query select false, true, v_balance, v_version, v_remaining;
    return;
  end if;

  update public.wallet_offline_allowances a
  set reserved_remaining = a.reserved_remaining - p_amount,
      spent_total = a.spent_total + p_amount,
      updated_at = now()
  where a.user_id = v_user and a.device_id = p_device_id
    and a.reserved_remaining >= p_amount;
  if not found then
    raise exception 'Offline spending allowance exceeded' using errcode = 'P0001';
  end if;

  update public.wallet_accounts w
  set balance = w.balance - p_amount,
      version = w.version + 1,
      updated_at = now()
  where w.user_id = v_user and w.balance >= p_amount
  returning w.balance, w.version into v_balance, v_version;
  if not found then
    raise exception 'Wallet balance is insufficient' using errcode = 'P0001';
  end if;

  insert into public.wallet_ledger(
    user_id, idempotency_key, transaction_type, coin_delta,
    source_type, source_id, device_id, metadata
  ) values (
    v_user, v_key, 'offline_spend', -p_amount,
    p_source_type, p_source_id, p_device_id, coalesce(p_metadata, '{}'::jsonb)
  );

  insert into public.wallet_purchase_receipts(
    user_id, device_id, source_type, source_id, purchase_scope, price, transaction_id
  ) values (
    v_user, p_device_id, p_source_type, p_source_id, v_scope, p_amount, p_transaction_id
  );

  select a.reserved_remaining into v_remaining
  from public.wallet_offline_allowances a
  where a.user_id = v_user and a.device_id = p_device_id;

  return query select true, false, v_balance, v_version, v_remaining;
end;
$$;

revoke all on function public.wallet_apply_offline_spend(uuid, uuid, integer, text, text, jsonb) from public, anon;
grant execute on function public.wallet_apply_offline_spend(uuid, uuid, integer, text, text, jsonb) to authenticated;

create or replace function public.wallet_get_purchase_inventory(p_device_id uuid)
returns table (
  source_type text,
  source_id text,
  purchase_scope text,
  price bigint,
  purchased_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_device_id is null or not exists (
    select 1 from public.wallet_devices d
    where d.user_id = v_user and d.device_id = p_device_id and d.revoked_at is null
  ) then
    raise exception 'Register this device before reading purchase inventory' using errcode = '42501';
  end if;

  return query
  select r.source_type, r.source_id, r.purchase_scope, r.price, r.created_at
  from public.wallet_purchase_receipts r
  where r.user_id = v_user
    and (r.purchase_scope = 'account' or r.device_id = p_device_id)
  order by r.created_at, r.source_type, r.source_id;
end;
$$;

revoke all on function public.wallet_get_purchase_inventory(uuid) from public, anon;
grant execute on function public.wallet_get_purchase_inventory(uuid) to authenticated;

comment on function public.wallet_get_purchase_inventory(uuid) is
  'Returns account-owned Vault rewards and this device-owned Journal cosmetics for cross-device reconciliation.';
