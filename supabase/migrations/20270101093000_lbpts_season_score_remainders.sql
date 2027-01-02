create table if not exists public.lbpts_season_score_remainders (
  user_id uuid not null references auth.users(id) on delete cascade,
  season_id text not null references public.seasons(id) on delete cascade,
  remainder integer not null default 0 check (remainder between 0 and 7),
  updated_at timestamptz not null default now(),
  primary key (user_id, season_id)
);
alter table public.lbpts_season_score_remainders enable row level security;
revoke all on public.lbpts_season_score_remainders from public, anon, authenticated;

create table if not exists public.lbpts_received_locked_balances (
  user_id uuid primary key references auth.users(id) on delete cascade,
  amount integer not null default 0 check (amount >= 0),
  updated_at timestamptz not null default now()
);
alter table public.lbpts_received_locked_balances enable row level security;
revoke all on public.lbpts_received_locked_balances from public, anon, authenticated;

create or replace function public.create_lbpts_transfer(p_recipient uuid, p_amount integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sender uuid := auth.uid();
  v_transfer uuid;
  v_balance integer;
  v_locked integer;
  v_daily_total integer;
  v_recipient_name text;
begin
  if v_sender is null then raise exception 'Not authenticated'; end if;
  if p_recipient is null or p_recipient = v_sender then raise exception 'Choose another user'; end if;
  if p_amount is null or p_amount < 1 or p_amount > 400 then
    raise exception 'Transfer amount must be between 1 and 400 LBPTS';
  end if;

  perform public.expire_lbpts_transfers(v_sender);

  perform 1 from public.profiles where id = v_sender for update;
  select points into v_balance from public.profiles where id = v_sender;
  if not found then raise exception 'Your profile could not be found'; end if;
  insert into public.lbpts_received_locked_balances(user_id, amount)
    values (v_sender, 0) on conflict (user_id) do nothing;
  select amount into v_locked from public.lbpts_received_locked_balances
    where user_id = v_sender for update;
  if v_balance - v_locked < p_amount then
    raise exception 'Received LBPTS cannot be re-sent. You have % transferable LBPTS available.', greatest(0,v_balance-v_locked);
  end if;

  perform 1 from public.profiles where id = p_recipient;
  if not found then raise exception 'Recipient could not be found'; end if;

  select coalesce(sum(t.amount), 0)::integer into v_daily_total
  from public.lbpts_transfers t
  where t.sender_id = v_sender
    and t.created_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
    and t.created_at < (date_trunc('day', now() at time zone 'UTC') + interval '1 day') at time zone 'UTC'
    ;

  if v_daily_total + p_amount > 400 then
    raise exception 'Your daily sending limit is 400 LBPTS. You have % LBPTS available to send today.', greatest(0,400-v_daily_total);
  end if;

  update public.profiles set points = points - p_amount, updated_at = now()
    where id = v_sender;

  insert into public.lbpts_transfers(sender_id, recipient_id, amount)
  values (v_sender, p_recipient, p_amount)
  returning id into v_transfer;

  select coalesce(nullif(trim(p.display_name),''), nullif(trim(p.username),''), 'A Liba Bilancia user')
    into v_recipient_name from public.profiles p where p.id = v_sender;

  insert into public.lbpts_transfer_notifications(user_id, transfer_id, event_type, title, body)
  values (
    p_recipient, v_transfer, 'request_received',
    'LBPTS transfer request',
    v_recipient_name || ' wants to send you ' || p_amount::text || ' LBPTS. Review the request to accept or decline.'
  );
  return v_transfer;
end;
$$;

create or replace function public.respond_lbpts_transfer(p_transfer uuid, p_accept boolean)
returns table(transfer_id uuid, status text, amount integer, season_points_awarded integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_transfer public.lbpts_transfers%rowtype;
  v_recipient_name text;
  v_season_id text;
  v_season_points integer := 0;
  v_previous_remainder integer := 0;
  v_total_for_score integer := 0;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  perform public.expire_lbpts_transfers(v_user);

  select * into v_transfer
  from public.lbpts_transfers t
  where t.id = p_transfer
  for update;
  if not found then raise exception 'Transfer request not found'; end if;
  if v_transfer.recipient_id <> v_user then raise exception 'Only the recipient can respond'; end if;
  if v_transfer.status <> 'pending' then raise exception 'This transfer request is no longer pending'; end if;
  if v_transfer.expires_at <= now() then raise exception 'This transfer request has expired'; end if;

  if p_accept then
    perform 1 from public.profiles where id = v_user for update;
    update public.profiles set points = points + v_transfer.amount, updated_at = now()
      where id = v_user;
    insert into public.lbpts_received_locked_balances(user_id, amount)
      values (v_user, v_transfer.amount)
      on conflict (user_id) do update
        set amount = public.lbpts_received_locked_balances.amount + excluded.amount,
            updated_at = now();

    select s.id into v_season_id
    from public.seasons s
    where s.starts_at <= now()
      and now() <= s.ends_at
      and now() <= s.ends_at + s.sync_grace
    order by s.starts_at desc
    limit 1;

    if v_season_id is not null then
      insert into public.lbpts_season_score_remainders(user_id, season_id, remainder)
        values (v_user, v_season_id, 0) on conflict (user_id, season_id) do nothing;
      select remainder into v_previous_remainder
        from public.lbpts_season_score_remainders
        where user_id = v_user and season_id = v_season_id for update;
      v_total_for_score := v_previous_remainder + v_transfer.amount;
      v_season_points := floor(v_total_for_score::numeric / 8)::integer;
      update public.lbpts_season_score_remainders
        set remainder = mod(v_total_for_score, 8), updated_at = now()
        where user_id = v_user and season_id = v_season_id;
      if v_season_points > 0 then
        perform public.add_season_points(v_user, v_season_points, now());
      end if;
    end if;

    update public.lbpts_transfers
      set status = 'accepted', responded_at = now(), season_points_awarded = v_season_points
      where id = v_transfer.id;
    select coalesce(nullif(trim(p.display_name),''), nullif(trim(p.username),''), 'The recipient')
      into v_recipient_name from public.profiles p where p.id = v_user;
    insert into public.lbpts_transfer_notifications(user_id, transfer_id, event_type, title, body)
    values (
      v_transfer.sender_id, v_transfer.id, 'request_accepted',
      'LBPTS transfer accepted',
      v_recipient_name || ' accepted your ' || v_transfer.amount::text || ' LBPTS transfer.'
    ) on conflict do nothing;
  else
    update public.profiles set points = points + v_transfer.amount, updated_at = now()
      where id = v_transfer.sender_id;
    update public.lbpts_transfers
      set status = 'declined', responded_at = now()
      where id = v_transfer.id;
    insert into public.lbpts_transfer_notifications(user_id, transfer_id, event_type, title, body)
    values (
      v_transfer.sender_id, v_transfer.id, 'request_declined',
      'LBPTS transfer declined',
      'Your ' || v_transfer.amount::text || ' LBPTS transfer was declined. The points have been returned.'
    ) on conflict do nothing;
  end if;

  return query select v_transfer.id,
    case when p_accept then 'accepted' else 'declined' end,
    v_transfer.amount, v_season_points;
end;
$$;
