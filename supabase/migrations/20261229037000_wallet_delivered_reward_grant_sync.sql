-- Credit only reward grants that the client has durably applied and
-- confirmed. Grants created before the opening-balance import are already
-- represented by that imported local total and must not be credited again.

create or replace function public.wallet_sync_delivered_reward_grants()
returns table (
  credited_count bigint,
  credited_coins bigint,
  account_balance bigint,
  wallet_version bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_imported_at timestamptz;
  v_count bigint := 0;
  v_coins bigint := 0;
  v_balance bigint;
  v_version bigint;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select w.legacy_imported_at
    into v_imported_at
  from public.wallet_accounts w
  where w.user_id = v_user
  for update;

  if not found or v_imported_at is null then
    raise exception 'Import the existing wallet balance before syncing reward grants'
      using errcode = '55000';
  end if;

  with inserted as (
    insert into public.wallet_ledger(
      user_id, idempotency_key, transaction_type, coin_delta,
      source_type, source_id, device_id, metadata
    )
    select
      g.user_id,
      'season-reward-grant:' || g.id::text,
      'credit',
      g.coins,
      'season_reward_grant',
      g.id::text,
      g.device_id,
      jsonb_build_object(
        'season_id', g.season_id,
        'reward_type', g.reward_type,
        'grant_created_at', g.created_at,
        'delivered_at', g.delivered_at
      )
    from public.balance_reward_grants g
    where g.user_id = v_user
      and g.delivered_at is not null
      and g.committed_at is not null
      and g.created_at > v_imported_at
    on conflict (user_id, idempotency_key) do nothing
    returning coin_delta
  )
  select count(*), coalesce(sum(coin_delta), 0)
    into v_count, v_coins
  from inserted;

  if v_coins > 0 then
    update public.wallet_accounts w
      set balance = w.balance + v_coins,
          version = w.version + 1,
          updated_at = now()
    where w.user_id = v_user
    returning w.balance, w.version into v_balance, v_version;
  else
    select w.balance, w.version into v_balance, v_version
    from public.wallet_accounts w where w.user_id = v_user;
  end if;

  return query select v_count, v_coins, v_balance, v_version;
end;
$$;

revoke all on function public.wallet_sync_delivered_reward_grants() from public, anon;
grant execute on function public.wallet_sync_delivered_reward_grants() to authenticated;

comment on function public.wallet_sync_delivered_reward_grants()
  is 'Idempotently credits season reward grants only after durable client delivery confirmation and only when created after the account opening-balance import.';
