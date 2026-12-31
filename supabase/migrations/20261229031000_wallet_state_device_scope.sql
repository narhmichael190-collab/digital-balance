create or replace function public.wallet_get_state(p_device_id uuid)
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
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_device_id is null then
    raise exception 'Device ID is required' using errcode = '22023';
  end if;

  insert into public.wallet_accounts(user_id)
  values (v_user)
  on conflict (user_id) do nothing;

  if not exists (
    select 1 from public.wallet_devices d
    where d.user_id = v_user and d.device_id = p_device_id
      and d.revoked_at is null
  ) then
    raise exception 'Register this device before reading its wallet state' using errcode = '42501';
  end if;

  return query
  select w.balance, w.version, coalesce(a.reserved_remaining, 0)
  from public.wallet_accounts w
  left join public.wallet_offline_allowances a
    on a.user_id = w.user_id and a.device_id = p_device_id
  where w.user_id = v_user;
end;
$$;

revoke all on function public.wallet_get_state(uuid) from public, anon;
grant execute on function public.wallet_get_state(uuid) to authenticated;
revoke all on function public.wallet_get_state() from public, anon, authenticated;