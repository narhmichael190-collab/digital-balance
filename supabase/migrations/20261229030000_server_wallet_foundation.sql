-- Server-authoritative Balance Coin wallet foundation.
-- This migration is intentionally additive: it does not import local balances,
-- award coins, alter existing reward RPCs, or change client behavior.

create table if not exists public.wallet_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0 and balance <= 2000000000),
  version bigint not null default 0 check (version >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.wallet_devices (
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null,
  device_label text not null default '',
  registered_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, device_id),
  check (char_length(device_label) <= 80)
);

create table if not exists public.wallet_offline_allowances (
  user_id uuid not null,
  device_id uuid not null,
  reserved_remaining bigint not null default 0 check (reserved_remaining >= 0),
  reserved_total bigint not null default 0 check (reserved_total >= 0),
  spent_total bigint not null default 0 check (spent_total >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, device_id),
  foreign key (user_id, device_id)
    references public.wallet_devices(user_id, device_id) on delete cascade,
  check (spent_total <= reserved_total)
);

create table if not exists public.wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null,
  transaction_type text not null check (transaction_type in ('offline_spend','online_spend','credit','refund','exchange')),
  coin_delta bigint not null check (coin_delta <> 0 and coin_delta between -2000000000 and 2000000000),
  source_type text not null,
  source_id text not null,
  device_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key),
  check (char_length(idempotency_key) between 1 and 160),
  check (char_length(source_type) between 1 and 60),
  check (char_length(source_id) between 1 and 160),
  check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 4096)
);

create index if not exists wallet_ledger_user_created_idx
  on public.wallet_ledger(user_id, created_at desc);
create index if not exists wallet_devices_user_active_idx
  on public.wallet_devices(user_id) where revoked_at is null;

alter table public.wallet_accounts enable row level security;
alter table public.wallet_devices enable row level security;
alter table public.wallet_offline_allowances enable row level security;
alter table public.wallet_ledger enable row level security;

revoke all on public.wallet_accounts, public.wallet_devices,
  public.wallet_offline_allowances, public.wallet_ledger
  from anon, authenticated;
revoke all on public.wallet_accounts, public.wallet_devices,
  public.wallet_offline_allowances, public.wallet_ledger
  from public;

create or replace function public.wallet_get_state()
returns table (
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
  v_device uuid;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  insert into public.wallet_accounts(user_id)
  values (v_user)
  on conflict (user_id) do nothing;

  return query
  select w.balance, w.version, 0::bigint
  from public.wallet_accounts w
  where w.user_id = v_user;
end;
$$;

create or replace function public.wallet_register_device(
  p_device_id uuid,
  p_device_label text default ''
)
returns boolean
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
  if p_device_id is null or char_length(coalesce(p_device_label, '')) > 80 then
    raise exception 'Invalid device registration' using errcode = '22023';
  end if;

  insert into public.wallet_accounts(user_id)
  values (v_user)
  on conflict (user_id) do nothing;

  insert into public.wallet_devices(user_id, device_id, device_label)
  values (v_user, p_device_id, coalesce(p_device_label, ''))
  on conflict (user_id, device_id) do update
    set device_label = excluded.device_label,
        last_seen_at = now()
    where public.wallet_devices.revoked_at is null;

  if not exists (
    select 1 from public.wallet_devices d
    where d.user_id = v_user and d.device_id = p_device_id
      and d.revoked_at is null
  ) then
    raise exception 'This wallet device has been revoked' using errcode = '42501';
  end if;
  return true;
end;
$$;

create or replace function public.wallet_reserve_offline_allowance(
  p_device_id uuid,
  p_amount integer
)
returns table (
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
  v_balance bigint;
  v_reserved bigint;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_device_id is null or p_amount is null or p_amount < 1 or p_amount > 50000 then
    raise exception 'Choose a valid offline allowance amount' using errcode = '22023';
  end if;

  perform 1 from public.wallet_accounts w
  where w.user_id = v_user
  for update;
  if not found then
    insert into public.wallet_accounts(user_id) values (v_user)
    on conflict (user_id) do nothing;
    perform 1 from public.wallet_accounts w
    where w.user_id = v_user for update;
  end if;

  if not exists (
    select 1 from public.wallet_devices d
    where d.user_id = v_user and d.device_id = p_device_id
      and d.revoked_at is null
  ) then
    raise exception 'Register this device before reserving coins' using errcode = '42501';
  end if;

  select w.balance into v_balance
  from public.wallet_accounts w where w.user_id = v_user;

  select coalesce(sum(a.reserved_remaining), 0) into v_reserved
  from public.wallet_offline_allowances a where a.user_id = v_user;

  if v_balance - v_reserved < p_amount then
    raise exception 'Not enough unreserved Balance Coins' using errcode = 'P0001';
  end if;

  insert into public.wallet_offline_allowances(
    user_id, device_id, reserved_remaining, reserved_total, spent_total
  ) values (v_user, p_device_id, p_amount, p_amount, 0)
  on conflict (user_id, device_id) do update
    set reserved_remaining = public.wallet_offline_allowances.reserved_remaining + excluded.reserved_remaining,
        reserved_total = public.wallet_offline_allowances.reserved_total + excluded.reserved_total,
        updated_at = now();

  return query
  select w.balance, w.version, a.reserved_remaining
  from public.wallet_accounts w
  join public.wallet_offline_allowances a
    on a.user_id = w.user_id and a.device_id = p_device_id
  where w.user_id = v_user;
end;
$$;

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
    raise exception 'Invalid offline spend transaction' using errcode = '22023';
  end if;

  v_key := 'offline:' || p_transaction_id::text;

  perform 1 from public.wallet_accounts w
  where w.user_id = v_user for update;
  if not found then
    raise exception 'Wallet is not initialized' using errcode = 'P0001';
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
    select w.balance, w.version, a.reserved_remaining
      into v_balance, v_version, v_remaining
    from public.wallet_accounts w
    join public.wallet_offline_allowances a
      on a.user_id = w.user_id and a.device_id = p_device_id
    where w.user_id = v_user;
    return query select false, v_balance, v_version, v_remaining;
    return;
  end if;

  if not exists (
    select 1 from public.wallet_devices d
    where d.user_id = v_user and d.device_id = p_device_id
      and d.revoked_at is null
  ) then
    raise exception 'This wallet device is not active' using errcode = '42501';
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

  select a.reserved_remaining into v_remaining
  from public.wallet_offline_allowances a
  where a.user_id = v_user and a.device_id = p_device_id;

  return query select true, v_balance, v_version, v_remaining;
end;
$$;

revoke all on function public.wallet_get_state() from public, anon;
revoke all on function public.wallet_register_device(uuid, text) from public, anon;
revoke all on function public.wallet_reserve_offline_allowance(uuid, integer) from public, anon;
revoke all on function public.wallet_apply_offline_spend(uuid, uuid, integer, text, text, jsonb) from public, anon;
grant execute on function public.wallet_get_state() to authenticated;
grant execute on function public.wallet_register_device(uuid, text) to authenticated;
grant execute on function public.wallet_reserve_offline_allowance(uuid, integer) to authenticated;
grant execute on function public.wallet_apply_offline_spend(uuid, uuid, integer, text, text, jsonb) to authenticated;

comment on table public.wallet_accounts is 'Server-authoritative Balance Coin account balance and version.';
comment on table public.wallet_ledger is 'Append-only server ledger; all coin movements require an idempotent RPC.';
comment on table public.wallet_offline_allowances is 'Per-device escrow reservations; remaining reserved coins are unavailable to other devices.';
