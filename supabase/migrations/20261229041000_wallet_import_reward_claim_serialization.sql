-- Serialize new Activity/Season reward creation with the one-time wallet
-- import. If the claim wins the advisory lock first, import sees the pending
-- grant and waits for delivery. If import wins, the claim is created afterward
-- and is credited by the normal post-import reward sync.

create or replace function public.wallet_serialize_reward_claim_with_import()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 20261229));
  return new;
end;
$$;

revoke all on function public.wallet_serialize_reward_claim_with_import()
  from public, anon, authenticated;

drop trigger if exists serialize_activity_reward_claim_with_wallet_import
  on public.activity_reward_claims;
create trigger serialize_activity_reward_claim_with_wallet_import
before insert on public.activity_reward_claims
for each row execute function public.wallet_serialize_reward_claim_with_import();

drop trigger if exists serialize_season_reward_grant_with_wallet_import
  on public.balance_reward_grants;
create trigger serialize_season_reward_grant_with_wallet_import
before insert on public.balance_reward_grants
for each row execute function public.wallet_serialize_reward_claim_with_import();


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
  v_first_device uuid;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_device_id is null or p_import_id is null
    or p_amount is null or p_amount < 0 or p_amount > 2000000000 then
    raise exception 'Invalid legacy wallet balance' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 20261229));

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

  select d.device_id into v_first_device
  from public.wallet_devices d
  where d.user_id = v_user and d.revoked_at is null
  order by d.registered_at asc, d.device_id asc
  limit 1;

  if v_first_device is distinct from p_device_id then
    raise exception 'Only the first registered active device can import the legacy balance'
      using errcode = '42501';
  end if;

  if exists (
    select 1 from public.activity_reward_claims c
    where c.user_id = v_user and c.delivered_at is null
  ) or exists (
    select 1 from public.balance_reward_grants g
    where g.user_id = v_user and g.delivered_at is null
  ) then
    raise exception 'Complete pending reward deliveries before importing the opening wallet balance'
      using errcode = '55000';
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
