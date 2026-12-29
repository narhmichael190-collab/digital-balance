-- Credit post-cutover activity rewards into the server wallet only after
-- their existing device-bound local delivery has been durably confirmed.
-- Claims that predate the opening-balance import are already represented by
-- the imported legacy total and are intentionally excluded.

create or replace function public.wallet_sync_delivered_activity_rewards()
returns table (credited_count integer, account_balance bigint, wallet_version bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_imported_at timestamptz;
  v_count integer := 0;
  v_balance bigint;
  v_version bigint;
  v_claim record;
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
    raise exception 'Import the existing wallet balance before syncing activity rewards'
      using errcode = '55000';
  end if;

  for v_claim in
    select c.id, c.coins, c.action
    from public.activity_reward_claims c
    where c.user_id = v_user
      and c.delivered_at is not null
      and c.created_at > v_imported_at
      and not exists (
        select 1 from public.wallet_ledger l
        where l.user_id = v_user
          and l.idempotency_key = 'activity-reward:' || c.id::text
      )
    order by c.created_at, c.id
  loop
    update public.wallet_accounts w
    set balance = w.balance + v_claim.coins,
        version = w.version + 1,
        updated_at = now()
    where w.user_id = v_user;

    insert into public.wallet_ledger(
      user_id, idempotency_key, transaction_type, coin_delta,
      source_type, source_id, metadata
    ) values (
      v_user,
      'activity-reward:' || v_claim.id::text,
      'credit',
      v_claim.coins,
      'activity_reward',
      v_claim.id::text,
      jsonb_build_object('action', v_claim.action, 'delivery_confirmed', true)
    );

    v_count := v_count + 1;
  end loop;

  select w.balance, w.version into v_balance, v_version
  from public.wallet_accounts w where w.user_id = v_user;

  return query select v_count, v_balance, v_version;
end;
$$;

revoke all on function public.wallet_sync_delivered_activity_rewards() from public, anon;
grant execute on function public.wallet_sync_delivered_activity_rewards() to authenticated;

comment on function public.wallet_sync_delivered_activity_rewards()
  is 'Credits only server-recorded activity reward claims whose local delivery was confirmed and which were created after the one-time legacy wallet import.';
