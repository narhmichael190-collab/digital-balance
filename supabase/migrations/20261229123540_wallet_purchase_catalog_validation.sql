-- Canonical server catalogue pricing and atomic purchase ownership.
-- Vault/Focus rewards are account-owned; Journal cosmetics are device-owned.
-- The caller-provided amount is checked against this catalogue before any debit.

create table if not exists public.wallet_purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null,
  source_type text not null check (source_type in ('reward_purchase', 'journal_cosmetic_purchase')),
  source_id text not null check (char_length(source_id) between 1 and 160),
  purchase_scope text not null check (purchase_scope in ('account', 'device')),
  price bigint not null check (price > 0 and price <= 50000),
  transaction_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key (user_id, device_id)
    references public.wallet_devices(user_id, device_id) on delete cascade,
  check (
    (source_type = 'reward_purchase' and purchase_scope = 'account')
    or (source_type = 'journal_cosmetic_purchase' and purchase_scope = 'device')
  )
);

create unique index if not exists wallet_purchase_receipts_account_unique
  on public.wallet_purchase_receipts(user_id, source_type, source_id)
  where purchase_scope = 'account';

create unique index if not exists wallet_purchase_receipts_device_unique
  on public.wallet_purchase_receipts(user_id, device_id, source_type, source_id)
  where purchase_scope = 'device';

create unique index if not exists wallet_purchase_receipts_transaction_unique
  on public.wallet_purchase_receipts(user_id, transaction_id);

create index if not exists wallet_purchase_receipts_user_created_idx
  on public.wallet_purchase_receipts(user_id, created_at desc);

alter table public.wallet_purchase_receipts enable row level security;
revoke all on public.wallet_purchase_receipts from public, anon, authenticated;

create or replace function public.wallet_catalog_price(
  p_source_type text,
  p_source_id text
)
returns integer
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_index integer;
  v_raw text;
begin
  if p_source_type = 'reward_purchase' then
    v_raw := substring(p_source_id from '^theme:theme-([0-9]{1,3})$');
    if v_raw is not null then
      v_index := v_raw::integer;
      if v_index between 1 and 8 then return 0; end if;
      if v_index between 9 and 92 then
        return 180 + ((v_index - 9) / 8) * 170 + ((v_index - 9) % 8) * 35;
      end if;
      if v_index between 93 and 100 then
        return 3000 + (v_index - 93) * 260;
      end if;
      return null;
    end if;

    return case p_source_id
      when 'theme:obsidian' then 0
      when 'theme:aurora' then 0
      when 'theme:ember' then 0
      when 'theme:forest' then 0
      when 'theme:ocean' then 0
      when 'theme:violet' then 0
      when 'theme:rose' then 0
      when 'theme:sunset' then 0

      when 'frame:neon' then 300
      when 'frame:gold' then 450
      when 'frame:prism' then 900
      when 'frame:aurora' then 650
      when 'frame:ember' then 800
      when 'frame:cyber' then 1100
      when 'frame:crystal' then 1250
      when 'frame:royal' then 1450
      when 'frame:inferno' then 1350
      when 'frame:celestial' then 1650
      when 'frame:shadow' then 950
      when 'frame:electric' then 1550

      when 'effect:orbit' then 400
      when 'effect:pulse' then 350
      when 'effect:matrix' then 750
      when 'effect:nebula' then 1200
      when 'effect:prism' then 1500
      when 'effect:golden' then 1800
      when 'effect:aurora' then 1050
      when 'effect:starfield' then 1350
      when 'effect:solar' then 1450
      when 'effect:crystal' then 1600
      when 'effect:cosmic' then 1750

      when 'focus-alarm:default' then 0
      when 'focus-alarm:soft-bell' then 100
      when 'focus-alarm:digital-chime' then 150
      when 'focus-alarm:aurora' then 200
      when 'focus-alarm:aurora-rise' then 250
      when 'focus-alarm:calm-steps' then 250
      when 'focus-alarm:deep-chime' then 250
      when 'focus-alarm:double-bell' then 350
      when 'focus-alarm:focus-tone' then 350
      when 'focus-alarm:gentle-pulse' then 350
      when 'focus-alarm:glass-tick' then 500
      when 'focus-alarm:horizon-bell' then 500
      when 'focus-alarm:morning-glow' then 500
      when 'focus-alarm:orbit-chime' then 500
      when 'focus-alarm:quiet-echo' then 700
      when 'focus-alarm:silver-bell' then 700
      when 'focus-alarm:soft-triple' then 700
      when 'focus-alarm:starlight' then 900
      when 'focus-alarm:velvet-bloom' then 900
      when 'focus-alarm:warm-pulse' then 900
      when 'focus-alarm:zen-gong' then 900
      else null
    end;
  elsif p_source_type = 'journal_cosmetic_purchase' then
    return case p_source_id
      when 'cover-classic' then 0
      when 'cover-midnight' then 90
      when 'cover-linen' then 120
      when 'cover-dusk' then 150
      when 'cover-atlas' then 220
      when 'cover-aurora' then 340
      when 'cover-celestial' then 420
      when 'cover-velvet' then 380

      when 'background-clean' then 0
      when 'background-paper' then 80
      when 'background-ruled' then 110
      when 'background-grid' then 140
      when 'background-night' then 180
      when 'background-aurora' then 300
      when 'background-starlight' then 320
      when 'background-rose' then 280
      when 'background-sunset' then 300
      when 'background-ocean' then 320
      when 'background-meadow' then 300
      when 'background-parchment' then 340
      when 'background-lavender' then 340

      when 'font-system' then 0
      when 'font-serif' then 100
      when 'font-rounded' then 140
      when 'font-mono' then 120
      when 'font-writer' then 220
      when 'font-editorial' then 240
      when 'font-notebook' then 260
      when 'font-garamond' then 320
      when 'font-handwritten' then 360
      when 'font-typewriter' then 300
      when 'font-bodoni' then 420
      when 'font-calligraphy' then 440
      when 'font-modernist' then 380
      when 'font-classic' then 360
      when 'font-grotesk' then 380
      else null
    end;
  end if;
  return null;
end;
$$;

revoke all on function public.wallet_catalog_price(text, text) from public, anon, authenticated;

-- The return shape includes already_owned so a second device can safely
-- resolve its locally queued debit without charging the account again.
drop function if exists public.wallet_apply_offline_spend(uuid, uuid, integer, text, text, jsonb);
create function public.wallet_apply_offline_spend(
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
    update public.wallet_offline_allowances a
    set reserved_remaining = a.reserved_remaining + p_amount,
        spent_total = a.spent_total - p_amount,
        updated_at = now()
    where a.user_id = v_user and a.device_id = p_device_id
      and a.spent_total >= p_amount
    returning a.reserved_remaining into v_remaining;
    if not found then
      raise exception 'Could not restore the reserved coins for an already-owned item' using errcode = '55000';
    end if;
    select w.balance, w.version into v_balance, v_version
    from public.wallet_accounts w where w.user_id = v_user;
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

drop function if exists public.wallet_spend_online(uuid, uuid, integer, text, text, jsonb);
create function public.wallet_spend_online(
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
    raise exception 'Invalid online purchase transaction' using errcode = '22023';
  end if;

  v_price := public.wallet_catalog_price(p_source_type, p_source_id);
  if v_price is null or v_price < 1 or v_price <> p_amount then
    raise exception 'The purchase price does not match the current catalogue' using errcode = '22023';
  end if;
  v_scope := case when p_source_type = 'reward_purchase' then 'account' else 'device' end;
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
    select w.balance,
      coalesce((select sum(a.reserved_remaining) from public.wallet_offline_allowances a where a.user_id = v_user),0)
    into v_balance, v_reserved
    from public.wallet_accounts w where w.user_id = v_user;
    select w.version into v_version from public.wallet_accounts w where w.user_id = v_user;
    return query select false, false, v_balance, v_version, greatest(v_balance - v_reserved, 0);
    return;
  end if;

  if exists (
    select 1 from public.wallet_purchase_receipts r
    where r.user_id = v_user and r.source_type = p_source_type
      and r.source_id = p_source_id
      and r.purchase_scope = v_scope
      and (v_scope = 'account' or r.device_id = p_device_id)
  ) then
    select w.balance, w.version,
      coalesce((select sum(a.reserved_remaining) from public.wallet_offline_allowances a where a.user_id = v_user),0)
    into v_balance, v_version, v_reserved
    from public.wallet_accounts w where w.user_id = v_user;
    return query select false, true, v_balance, v_version, greatest(v_balance - v_reserved, 0);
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

  insert into public.wallet_purchase_receipts(
    user_id, device_id, source_type, source_id, purchase_scope, price, transaction_id
  ) values (
    v_user, p_device_id, p_source_type, p_source_id, v_scope, p_amount, p_transaction_id
  );

  return query select true, false, v_balance, v_version, greatest(v_balance - v_reserved, 0);
end;
$$;

revoke all on function public.wallet_spend_online(uuid, uuid, integer, text, text, jsonb) from public, anon;
grant execute on function public.wallet_spend_online(uuid, uuid, integer, text, text, jsonb) to authenticated;

comment on table public.wallet_purchase_receipts is
  'Server-owned purchase ownership receipts. Vault rewards are account-scoped; Journal cosmetics are device-scoped.';
comment on function public.wallet_catalog_price(text, text) is
  'Canonical Balance Coin prices for server-validated Vault and Journal cosmetic purchases.';
