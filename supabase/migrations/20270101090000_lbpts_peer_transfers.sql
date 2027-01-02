-- User-to-user LBPTS transfers. Points are debited when a request is created,
-- held while pending, credited only after recipient acceptance, and refunded
-- atomically on decline, cancellation, or expiry.

-- Track received LBPTS separately so the same points cannot be passed
-- around repeatedly to farm the 1/8 Season Score bonus.
create table if not exists public.lbpts_received_locked_balances (
  user_id uuid primary key references auth.users(id) on delete cascade,
  amount integer not null default 0 check (amount >= 0),
  updated_at timestamptz not null default now()
);
alter table public.lbpts_received_locked_balances enable row level security;
revoke all on public.lbpts_received_locked_balances from public, anon, authenticated;

create table if not exists public.lbpts_transfers (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  amount integer not null check (amount between 1 and 400),
  status text not null default 'pending'
    check (status in ('pending','accepted','declined','cancelled','expired')),
  season_points_awarded integer not null default 0 check (season_points_awarded >= 0),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  expires_at timestamptz not null default (now() + interval '7 days'),
  constraint lbpts_transfers_distinct_users check (sender_id <> recipient_id)
);

create index if not exists lbpts_transfers_sender_created_idx
  on public.lbpts_transfers(sender_id, created_at desc);
create index if not exists lbpts_transfers_recipient_created_idx
  on public.lbpts_transfers(recipient_id, created_at desc);
create index if not exists lbpts_transfers_pending_expiry_idx
  on public.lbpts_transfers(expires_at) where status = 'pending';

alter table public.lbpts_transfers enable row level security;
drop policy if exists "Users can view their own LBPTS transfers" on public.lbpts_transfers;
create policy "Users can view their own LBPTS transfers"
  on public.lbpts_transfers for select to authenticated
  using (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()));

-- Transfer notifications are persisted in-app and can later feed the unified
-- notification centre without coupling point movement to a device notification.
create table if not exists public.lbpts_transfer_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  transfer_id uuid not null references public.lbpts_transfers(id) on delete cascade,
  event_type text not null check (event_type in ('request_received','request_accepted','request_declined','request_cancelled','request_expired')),
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique(user_id, transfer_id, event_type)
);
create index if not exists lbpts_transfer_notifications_user_created_idx
  on public.lbpts_transfer_notifications(user_id, created_at desc);
alter table public.lbpts_transfer_notifications enable row level security;
drop policy if exists "Users can read their own LBPTS transfer notifications" on public.lbpts_transfer_notifications;
create policy "Users can read their own LBPTS transfer notifications"
  on public.lbpts_transfer_notifications for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "Users can mark their own LBPTS transfer notifications read" on public.lbpts_transfer_notifications;
create policy "Users can mark their own LBPTS transfer notifications read"
  on public.lbpts_transfer_notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create or replace function public.expire_lbpts_transfers(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
begin
  for v_row in
    select t.id, t.sender_id, t.amount, t.recipient_id
    from public.lbpts_transfers t
    where t.status = 'pending'
      and t.expires_at <= now()
      and (t.sender_id = p_user or t.recipient_id = p_user)
    for update
  loop
    update public.lbpts_transfers
      set status = 'expired', responded_at = now()
      where id = v_row.id and status = 'pending';

    if found then
      update public.profiles
        set points = points + v_row.amount, updated_at = now()
        where id = v_row.sender_id;

      insert into public.lbpts_transfer_notifications(user_id, transfer_id, event_type, title, body)
      values (
        v_row.sender_id, v_row.id, 'request_expired',
        'LBPTS request expired',
        'Your ' || v_row.amount::text || ' LBPTS transfer request expired. The points have been returned.'
      ) on conflict do nothing;
    end if;
  end loop;
end;
$$;

create or replace function public.search_lbpts_recipients(p_query text)
returns table(user_id uuid, username text, display_name text, avatar_path text, is_verified boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_query is null or length(trim(p_query)) < 2 then
    raise exception 'Enter at least 2 characters to search';
  end if;
  return query
    select p.id, p.username, p.display_name, p.avatar_path, p.is_verified
    from public.profiles p
    where p.id <> v_user
      and (
        coalesce(p.username, '') ilike '%' || trim(p_query) || '%'
        or coalesce(p.display_name, '') ilike '%' || trim(p_query) || '%'
      )
    order by
      case when lower(coalesce(p.username,'')) = lower(trim(p_query)) then 0 else 1 end,
      coalesce(p.display_name, p.username, '')
    limit 20;
end;
$$;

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
      v_season_points := floor(v_transfer.amount::numeric / 8)::integer;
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

create or replace function public.cancel_lbpts_transfer(p_transfer uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_transfer public.lbpts_transfers%rowtype;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  select * into v_transfer from public.lbpts_transfers where id = p_transfer for update;
  if not found then return false; end if;
  if v_transfer.sender_id <> v_user then raise exception 'Only the sender can cancel this request'; end if;
  if v_transfer.status <> 'pending' then raise exception 'This request can no longer be cancelled'; end if;

  update public.profiles set points = points + v_transfer.amount, updated_at = now()
    where id = v_user;
  update public.lbpts_transfers set status = 'cancelled', responded_at = now()
    where id = v_transfer.id;
  insert into public.lbpts_transfer_notifications(user_id, transfer_id, event_type, title, body)
  values (
    v_transfer.recipient_id, v_transfer.id, 'request_cancelled',
    'LBPTS request cancelled',
    'The sender cancelled their ' || v_transfer.amount::text || ' LBPTS transfer request.'
  ) on conflict do nothing;
  return true;
end;
$$;

create or replace function public.get_lbpts_transfer_notifications()
returns table(id uuid, transfer_id uuid, event_type text, title text, body text, created_at timestamptz, read_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  perform public.expire_lbpts_transfers(v_user);
  return query
    select n.id,n.transfer_id,n.event_type,n.title,n.body,n.created_at,n.read_at
    from public.lbpts_transfer_notifications n
    where n.user_id = v_user
    order by n.created_at desc
    limit 100;
end;
$$;

revoke all on public.lbpts_transfers from anon, authenticated;
grant select on public.lbpts_transfers to authenticated;
revoke all on public.lbpts_transfer_notifications from anon, authenticated;
grant select on public.lbpts_transfer_notifications to authenticated;
grant update(read_at) on public.lbpts_transfer_notifications to authenticated;

revoke all on function public.expire_lbpts_transfers(uuid) from public, anon, authenticated;
revoke all on function public.search_lbpts_recipients(text) from public, anon;
revoke all on function public.create_lbpts_transfer(uuid, integer) from public, anon;
revoke all on function public.respond_lbpts_transfer(uuid, boolean) from public, anon;
revoke all on function public.cancel_lbpts_transfer(uuid) from public, anon;
revoke all on function public.get_lbpts_transfer_notifications() from public, anon;
grant execute on function public.search_lbpts_recipients(text) to authenticated;
grant execute on function public.create_lbpts_transfer(uuid, integer) to authenticated;
grant execute on function public.respond_lbpts_transfer(uuid, boolean) to authenticated;
grant execute on function public.cancel_lbpts_transfer(uuid) to authenticated;
grant execute on function public.get_lbpts_transfer_notifications() to authenticated;
