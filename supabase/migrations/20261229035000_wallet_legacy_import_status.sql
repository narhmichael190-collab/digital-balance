create or replace function public.wallet_get_legacy_import_status(p_device_id uuid)
returns table (
  imported boolean,
  imported_at timestamptz,
  imported_device_id uuid,
  imported_amount bigint,
  account_balance bigint,
  wallet_version bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_device_id is null then
    raise exception 'Device ID is required' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.wallet_devices d
    where d.user_id = v_user and d.device_id = p_device_id and d.revoked_at is null
  ) then
    raise exception 'Register this device before reading import status' using errcode = '42501';
  end if;

  return query
  select w.legacy_imported_at is not null,
         w.legacy_imported_at,
         w.legacy_import_device_id,
         w.legacy_import_amount,
         w.balance,
         w.version
  from public.wallet_accounts w
  where w.user_id = v_user;
end;
$$;

revoke all on function public.wallet_get_legacy_import_status(uuid) from public, anon;
grant execute on function public.wallet_get_legacy_import_status(uuid) to authenticated;
comment on function public.wallet_get_legacy_import_status(uuid)
  is 'Returns whether the authenticated account has completed its one-time legacy wallet import and which device performed it.';
