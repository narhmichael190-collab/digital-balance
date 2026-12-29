-- Bounded, idempotent server reconciliation for locally earned Focus and
-- Wellbeing credits. These are client-reported offline completions, so the
-- server validates reward formulas and applies conservative rolling caps.

create or replace function public.wallet_apply_offline_credit(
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
  v_reserved bigint;
  v_expected bigint;
  v_minutes integer;
  v_points integer;
  v_recent integer;
  v_duration integer;
  v_activity text;
  v_mode text;
  v_challenge_type text;
  v_recent_total bigint;
  v_daily_cap bigint;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_device_id is null or p_transaction_id is null
    or p_amount is null or p_amount < 1 or p_amount > 5000
    or p_source_id is null or char_length(p_source_id) not between 1 and 160
    or coalesce(jsonb_typeof(p_metadata), 'null') <> 'object'
    or pg_column_size(coalesce(p_metadata, '{}'::jsonb)) > 4096 then
    raise exception 'Invalid offline wallet credit' using errcode = '22023';
  end if;

  if p_source_type is null or char_length(p_source_type) not between 1 and 60
    or p_source_type not in ('focus_session','wellbeing_completion','challenge_reward') then
    raise exception 'Unsupported offline credit source' using errcode = '22023';
  end if;

  if p_source_type = 'focus_session' then
    v_minutes := (p_metadata->>'minutes')::integer;
    v_points := (p_metadata->>'points')::integer;
    v_recent := (p_metadata->>'recent_streak')::integer;
    v_mode := p_metadata->>'mode';
    if v_minutes is null or v_points is null or v_recent is null or v_mode is null
      or v_minutes not between 5 and 480 or v_recent not between 0 and 7
      or v_mode not in ('Casual','Smart','Deep Focus') then
      raise exception 'Invalid Focus reward details' using errcode = '22023';
    end if;
    v_expected := case v_mode
      when 'Deep Focus' then v_minutes * 2
      when 'Casual' then v_minutes
      else (v_minutes * 3 + 1) / 2
    end;
    if v_points <> v_expected then
      raise exception 'Focus points do not match the session details' using errcode = '22023';
    end if;
    v_expected := v_points * 2 + v_recent * 5;
    v_daily_cap := 20000;
  elsif p_source_type = 'wellbeing_completion' then
    v_activity := p_metadata->>'activity_id';
    v_duration := (p_metadata->>'duration_secs')::integer;
    v_expected := case v_activity
      when 'box-breathing' then 6
      when 'grounding-5' then 8
      when 'desk-stretch' then 12
      when 'morning-flow' then 16
      when 'march-break' then 10
      when 'balance-break' then 8
      when 'walk-reset' then 20
      when 'desk-reset' then 6
      else null
    end;
    if v_activity is null or v_duration is null or v_expected is null
      or v_duration <> (case v_activity
      when 'box-breathing' then 180
      when 'grounding-5' then 240
      when 'desk-stretch' then 360
      when 'morning-flow' then 480
      when 'march-break' then 300
      when 'balance-break' then 240
      when 'walk-reset' then 600
      when 'desk-reset' then 180
      else -1
    end) then
      raise exception 'Invalid Wellbeing activity details' using errcode = '22023';
    end if;
    v_daily_cap := 500;
  elsif p_source_type = 'challenge_reward' then
    v_challenge_type := p_metadata->>'challenge_type';
    v_expected := case v_challenge_type
      when 'two-strong-sessions' then 80
      when 'three-sessions-today' then 90
      when 'ninety-minutes-today' then 110
      when 'sixty-minutes-today' then 75
      when 'streak-builder' then 120
      when 'five-day-streak' then 180
      when 'five-days-week' then 200
      when 'three-sessions-week' then 100
      when 'five-sessions-week' then 130
      when 'one-eighty-minutes-week' then 160
      when 'ten-sessions-week' then 220
      when 'two-hours-today' then 150
      else null
    end;
    if v_challenge_type is null or v_expected is null
      or p_metadata->>'challenge_id' is distinct from p_source_id then
      raise exception 'Invalid challenge reward details' using errcode = '22023';
    end if;
    v_daily_cap := 600;
  end if;

  if p_amount <> v_expected then
    raise exception 'Credit amount does not match the reward formula' using errcode = '22023';
  end if;

  perform 1 from public.wallet_accounts w
  where w.user_id = v_user for update;
  if not found then
    raise exception 'Wallet is not initialized' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.wallet_devices d
    where d.user_id = v_user and d.device_id = p_device_id and d.revoked_at is null
  ) then
    raise exception 'This wallet device is not active' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.wallet_accounts w
    where w.user_id = v_user and w.legacy_imported_at is not null
  ) then
    raise exception 'Import the existing wallet balance before syncing credits' using errcode = '55000';
  end if;

  v_key := 'offline-credit:' || p_transaction_id::text;
  select l.* into v_existing from public.wallet_ledger l
  where l.user_id = v_user and l.idempotency_key = v_key;
  if found then
    if v_existing.coin_delta <> p_amount or v_existing.device_id <> p_device_id
      or v_existing.source_type <> p_source_type or v_existing.source_id <> p_source_id then
      raise exception 'Transaction ID was already used with different credit details' using errcode = '22023';
    end if;
    select w.balance, w.version, coalesce(a.reserved_remaining,0)
      into v_balance, v_version, v_reserved
    from public.wallet_accounts w
    left join public.wallet_offline_allowances a
      on a.user_id=w.user_id and a.device_id=p_device_id
    where w.user_id=v_user;
    return query select false,v_balance,v_version,v_reserved;
    return;
  end if;

  select coalesce(sum(l.coin_delta),0) into v_recent_total
  from public.wallet_ledger l
  where l.user_id=v_user and l.source_type=p_source_type
    and l.coin_delta > 0 and l.created_at > now()-interval '24 hours';
  if v_recent_total + p_amount > v_daily_cap then
    raise exception 'Offline reward credit limit reached for the last 24 hours' using errcode = 'P0001';
  end if;

  update public.wallet_accounts w
  set balance=w.balance+p_amount, version=w.version+1, updated_at=now()
  where w.user_id=v_user
  returning w.balance,w.version into v_balance,v_version;

  insert into public.wallet_ledger(
    user_id,idempotency_key,transaction_type,coin_delta,
    source_type,source_id,device_id,metadata
  ) values (
    v_user,v_key,'credit',p_amount,p_source_type,p_source_id,p_device_id,p_metadata
  );

  select coalesce(a.reserved_remaining,0) into v_reserved
  from public.wallet_offline_allowances a
  where a.user_id=v_user and a.device_id=p_device_id;
  v_reserved := coalesce(v_reserved,0);

  return query select true,v_balance,v_version,v_reserved;
end;
$$;

revoke all on function public.wallet_apply_offline_credit(uuid,uuid,integer,text,text,jsonb)
  from public, anon;
grant execute on function public.wallet_apply_offline_credit(uuid,uuid,integer,text,text,jsonb)
  to authenticated;

comment on function public.wallet_apply_offline_credit(uuid,uuid,integer,text,text,jsonb)
  is 'Applies idempotent client-reported offline Focus/Wellbeing credits after validating reward formulas and conservative rolling 24-hour caps; not independently verified activity.';