-- Replace the aggregate "received points are locked" rule with a server-owned
-- provenance ledger. Every profile.points credit/debit is mirrored by a trigger;
-- transfer RPCs explicitly reserve, restore, or move point lots atomically.

begin;

lock table public.profiles, public.lbpts_transfers, public.lbpts_received_locked_balances
  in share row exclusive mode;

create table if not exists public.lbpts_point_lots (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  origin_user_id uuid references auth.users(id) on delete set null,
  parent_lot_id uuid references public.lbpts_point_lots(id) on delete set null,
  created_by_transfer_id uuid references public.lbpts_transfers(id) on delete set null,
  initial_amount integer not null check (initial_amount > 0),
  available_amount integer not null check (available_amount >= 0 and available_amount <= initial_amount),
  score_eligible boolean not null,
  origin_kind text not null check (origin_kind in (
    'earned', 'legacy_earned', 'transfer', 'legacy_received', 'legacy_received_unmatched'
  )),
  created_at timestamptz not null default now()
);

create index if not exists lbpts_point_lots_owner_available_idx
  on public.lbpts_point_lots(owner_id, score_eligible desc, created_at, id)
  where available_amount > 0;
create index if not exists lbpts_point_lots_parent_idx
  on public.lbpts_point_lots(parent_lot_id)
  where parent_lot_id is not null;
alter table public.lbpts_point_lots enable row level security;
revoke all on public.lbpts_point_lots from public, anon, authenticated;

create table if not exists public.lbpts_transfer_allocations (
  transfer_id uuid not null references public.lbpts_transfers(id) on delete cascade,
  lot_id uuid not null references public.lbpts_point_lots(id) on delete restrict,
  amount integer not null check (amount > 0),
  score_eligible_at_send boolean not null,
  origin_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (transfer_id, lot_id)
);
create index if not exists lbpts_transfer_allocations_lot_idx
  on public.lbpts_transfer_allocations(lot_id);
alter table public.lbpts_transfer_allocations enable row level security;
revoke all on public.lbpts_transfer_allocations from public, anon, authenticated;

comment on table public.lbpts_point_lots is
  'Private point-origin ledger. Received/forwarded lots are permanently non-Season-Score-eligible.';
comment on table public.lbpts_transfer_allocations is
  'Immutable source-lot reservations for each transfer; retained as provenance history.';
comment on table public.lbpts_received_locked_balances is
  'Legacy aggregate retained for historical audit. New transfer logic uses lbpts_point_lots.';

-- Backfill current balances without changing profile points or historical awards.
-- Legacy accepted transfers were always funded from earned points because the old
-- rule prevented received points from being re-sent. Pending transfers were also
-- already debited, so their amounts are included in the source lot and reserved.
create temporary table _lbpts_legacy_state on commit drop as
select
  p.id as user_id,
  greatest(coalesce(p.points, 0), 0)::integer as balance,
  least(
    greatest(coalesce(l.amount, 0), 0),
    greatest(coalesce(p.points, 0), 0)
  )::integer as received_remaining,
  coalesce((
    select sum(t.amount)::bigint
    from public.lbpts_transfers t
    where t.sender_id = p.id and t.status = 'accepted'
  ), 0)::bigint as accepted_outgoing,
  coalesce((
    select sum(t.amount)::bigint
    from public.lbpts_transfers t
    where t.sender_id = p.id and t.status = 'pending'
  ), 0)::bigint as pending_outgoing
from public.profiles p
left join public.lbpts_received_locked_balances l on l.user_id = p.id;

create temporary table _lbpts_legacy_roots (
  user_id uuid primary key,
  lot_id uuid not null
) on commit drop;

with inserted as (
  insert into public.lbpts_point_lots (
    owner_id, origin_user_id, initial_amount, available_amount,
    score_eligible, origin_kind
  )
  select
    s.user_id,
    s.user_id,
    (s.balance - s.received_remaining + s.accepted_outgoing + s.pending_outgoing)::integer,
    (s.balance - s.received_remaining)::integer,
    true,
    'legacy_earned'
  from pg_temp._lbpts_legacy_state s
  where (s.balance - s.received_remaining + s.accepted_outgoing + s.pending_outgoing) > 0
  returning id, owner_id
)
insert into pg_temp._lbpts_legacy_roots(user_id, lot_id)
select owner_id, id from inserted;

-- Preserve the source relationship for all accepted and still-pending legacy
-- transfers. These transfers were funded by independently earned points.
insert into public.lbpts_transfer_allocations (
  transfer_id, lot_id, amount, score_eligible_at_send, origin_user_id
)
select t.id, r.lot_id, t.amount, true, t.sender_id
from public.lbpts_transfers t
join pg_temp._lbpts_legacy_roots r on r.user_id = t.sender_id
where t.status in ('accepted', 'pending');

-- Recreate the currently-held portion of accepted incoming transfers as
-- non-eligible child lots. If an old aggregate lock exceeds the current balance,
-- only the points still present are represented as available.
with incoming as (
  select
    t.id,
    t.sender_id,
    t.recipient_id,
    t.amount,
    t.created_at,
    s.received_remaining,
    r.lot_id as parent_lot_id,
    sum(t.amount::bigint) over (
      partition by t.recipient_id
      order by t.created_at desc, t.id desc
      rows between unbounded preceding and current row
    ) as cumulative_amount
  from public.lbpts_transfers t
  join pg_temp._lbpts_legacy_state s on s.user_id = t.recipient_id
  left join pg_temp._lbpts_legacy_roots r on r.user_id = t.sender_id
  where t.status = 'accepted'
),
remaining as (
  select *,
    greatest(
      0,
      least(amount::bigint, received_remaining::bigint - (cumulative_amount - amount))
    )::integer as currently_available
  from incoming
)
insert into public.lbpts_point_lots (
  owner_id, origin_user_id, parent_lot_id, created_by_transfer_id,
  initial_amount, available_amount, score_eligible, origin_kind, created_at
)
select
  recipient_id, sender_id, parent_lot_id, id,
  amount, currently_available, false, 'legacy_received', created_at
from remaining
where parent_lot_id is not null;

-- If the old aggregate contains received points without a matching surviving
-- transfer record, retain them as non-eligible legacy lots rather than dropping them.
with represented as (
  select owner_id, coalesce(sum(available_amount), 0)::integer as amount
  from public.lbpts_point_lots
  where origin_kind = 'legacy_received'
  group by owner_id
)
insert into public.lbpts_point_lots (
  owner_id, origin_user_id, initial_amount, available_amount,
  score_eligible, origin_kind
)
select
  s.user_id,
  null,
  s.received_remaining - coalesce(r.amount, 0),
  s.received_remaining - coalesce(r.amount, 0),
  false,
  'legacy_received_unmatched'
from pg_temp._lbpts_legacy_state s
left join represented r on r.owner_id = s.user_id
where s.received_remaining > coalesce(r.amount, 0);

-- Abort rather than silently activating an incomplete ledger.
do $$
begin
  if exists (
    select 1
    from public.lbpts_transfers t
    where t.status in ('accepted', 'pending')
      and coalesce((
        select sum(a.amount)::integer
        from public.lbpts_transfer_allocations a
        where a.transfer_id = t.id
      ), 0) <> t.amount
  ) then
    raise exception 'LBPTS provenance backfill could not allocate every accepted or pending transfer';
  end if;

  if exists (
    select 1
    from public.profiles p
    where greatest(coalesce(p.points, 0), 0) <> coalesce((
      select sum(l.available_amount)::integer
      from public.lbpts_point_lots l
      where l.owner_id = p.id
    ), 0)
  ) then
    raise exception 'LBPTS provenance backfill does not reconcile to every profile balance';
  end if;
end;
$$;

-- All other server-side LBPTS awards already credit profiles.points. This
-- trigger captures those credits automatically and mirrors non-transfer debits.
create or replace function public.maintain_lbpts_point_lots_on_profile_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delta integer;
  v_remaining integer;
  v_take integer;
  v_lot record;
begin
  if current_setting('app.lbpts_skip_point_lot_trigger', true) = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_delta := coalesce(new.points, 0);
  else
    v_delta := coalesce(new.points, 0) - coalesce(old.points, 0);
  end if;

  if v_delta > 0 then
    insert into public.lbpts_point_lots (
      owner_id, origin_user_id, initial_amount, available_amount,
      score_eligible, origin_kind
    )
    values (new.id, new.id, v_delta, v_delta, true, 'earned');
  elsif v_delta < 0 then
    v_remaining := -v_delta;

    -- Ordinary point spending consumes received lots first, preserving the
    -- independent-earning provenance of any points that remain.
    for v_lot in
      select l.id, l.available_amount
      from public.lbpts_point_lots l
      where l.owner_id = new.id and l.available_amount > 0
      order by l.score_eligible asc, l.created_at, l.id
      for update
    loop
      exit when v_remaining <= 0;
      v_take := least(v_lot.available_amount, v_remaining);
      update public.lbpts_point_lots
        set available_amount = available_amount - v_take
        where id = v_lot.id;
      v_remaining := v_remaining - v_take;
    end loop;

    if v_remaining > 0 then
      raise exception 'LBPTS provenance ledger is out of sync for account %; balance change rejected', new.id
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.maintain_lbpts_point_lots_on_profile_change() from public, anon, authenticated;
drop trigger if exists maintain_lbpts_point_lots_on_profile_change on public.profiles;
create trigger maintain_lbpts_point_lots_on_profile_change
after insert or update of points on public.profiles
for each row execute function public.maintain_lbpts_point_lots_on_profile_change();

-- Internal helper used only after the caller has locked the pending transfer
-- and the sender profile. It restores the exact source lots reserved at send time.
create or replace function public.restore_lbpts_transfer_lots(p_transfer uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expected integer;
  v_allocated integer;
begin
  select t.amount into v_expected
  from public.lbpts_transfers t
  where t.id = p_transfer;

  if not found then
    raise exception 'Transfer request not found';
  end if;

  select coalesce(sum(a.amount), 0)::integer into v_allocated
  from public.lbpts_transfer_allocations a
  where a.transfer_id = p_transfer;

  if v_allocated <> v_expected then
    raise exception 'Transfer provenance reservation is incomplete; refund was stopped';
  end if;

  update public.lbpts_point_lots l
  set available_amount = l.available_amount + a.amount
  from (
    select lot_id, sum(amount)::integer as amount
    from public.lbpts_transfer_allocations
    where transfer_id = p_transfer
    group by lot_id
  ) a
  where l.id = a.lot_id;
end;
$$;
revoke all on function public.restore_lbpts_transfer_lots(uuid) from public, anon, authenticated;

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
    order by t.expires_at, t.id
    for update
  loop
    perform 1 from public.profiles where id = v_row.sender_id for update;
    perform public.restore_lbpts_transfer_lots(v_row.id);

    perform set_config('app.lbpts_skip_point_lot_trigger', 'on', true);
    update public.profiles
      set points = points + v_row.amount, updated_at = now()
      where id = v_row.sender_id;
    perform set_config('app.lbpts_skip_point_lot_trigger', 'off', true);

    update public.lbpts_transfers
      set status = 'expired', responded_at = now()
      where id = v_row.id and status = 'pending';

    if found then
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
  v_available integer;
  v_daily_total integer;
  v_recipient_name text;
  v_remaining integer;
  v_take integer;
  v_lot record;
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
  if v_balance < p_amount then
    raise exception 'You do not have enough LBPTS for this transfer';
  end if;

  select coalesce(sum(l.available_amount), 0)::integer into v_available
  from public.lbpts_point_lots l
  where l.owner_id = v_sender;
  if v_available <> v_balance then
    raise exception 'Your LBPTS provenance ledger is being reconciled. Please try again shortly.';
  end if;

  perform 1 from public.profiles where id = p_recipient;
  if not found then raise exception 'Recipient could not be found'; end if;

  select coalesce(sum(t.amount), 0)::integer into v_daily_total
  from public.lbpts_transfers t
  where t.sender_id = v_sender
    and t.created_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
    and t.created_at < (date_trunc('day', now() at time zone 'UTC') + interval '1 day') at time zone 'UTC'
    and t.status in ('pending', 'accepted');

  if v_daily_total + p_amount > 400 then
    raise exception 'Your daily sending limit is 400 LBPTS. You have % LBPTS available to send today.', greatest(0, 400 - v_daily_total);
  end if;

  insert into public.lbpts_transfers(sender_id, recipient_id, amount)
  values (v_sender, p_recipient, p_amount)
  returning id into v_transfer;

  v_remaining := p_amount;
  -- Prefer independently earned lots first. Any received lots included in a
  -- mixed transfer remain non-eligible and cannot score again when forwarded.
  for v_lot in
    select l.id, l.available_amount, l.score_eligible, l.origin_user_id
    from public.lbpts_point_lots l
    where l.owner_id = v_sender and l.available_amount > 0
    order by l.score_eligible desc, l.created_at, l.id
    for update
  loop
    exit when v_remaining <= 0;
    v_take := least(v_lot.available_amount, v_remaining);

    update public.lbpts_point_lots
      set available_amount = available_amount - v_take
      where id = v_lot.id;

    insert into public.lbpts_transfer_allocations (
      transfer_id, lot_id, amount, score_eligible_at_send, origin_user_id
    )
    values (v_transfer, v_lot.id, v_take, v_lot.score_eligible, v_lot.origin_user_id);

    v_remaining := v_remaining - v_take;
  end loop;

  if v_remaining <> 0 then
    raise exception 'Not enough available point lots to reserve this transfer';
  end if;

  perform set_config('app.lbpts_skip_point_lot_trigger', 'on', true);
  update public.profiles set points = points - p_amount, updated_at = now()
    where id = v_sender;
  perform set_config('app.lbpts_skip_point_lot_trigger', 'off', true);

  select coalesce(nullif(trim(p.display_name), ''), nullif(trim(p.username), ''), 'A Liba Bilancia user')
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
  v_eligible_amount integer := 0;
  v_allocated_amount integer := 0;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_accept is null then raise exception 'Choose whether to accept or decline'; end if;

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

    select
      coalesce(sum(a.amount), 0)::integer,
      coalesce(sum(a.amount) filter (where a.score_eligible_at_send), 0)::integer
    into v_allocated_amount, v_eligible_amount
    from public.lbpts_transfer_allocations a
    where a.transfer_id = v_transfer.id;

    if v_allocated_amount <> v_transfer.amount then
      raise exception 'Transfer provenance reservation is incomplete; acceptance was stopped';
    end if;

    -- The first recipient receives the points, but the child lots are permanently
    -- non-eligible. Further forwards inherit this same non-eligible status.
    insert into public.lbpts_point_lots (
      owner_id, origin_user_id, parent_lot_id, created_by_transfer_id,
      initial_amount, available_amount, score_eligible, origin_kind
    )
    select
      v_user, a.origin_user_id, a.lot_id, v_transfer.id,
      a.amount, a.amount, false, 'transfer'
    from public.lbpts_transfer_allocations a
    where a.transfer_id = v_transfer.id;

    perform set_config('app.lbpts_skip_point_lot_trigger', 'on', true);
    update public.profiles set points = points + v_transfer.amount, updated_at = now()
      where id = v_user;
    perform set_config('app.lbpts_skip_point_lot_trigger', 'off', true);

    -- Only the independently-earned portion of the accepted transfer contributes
    -- to the 1/8 Season Score calculation. Received/forwarded portions never do.
    select s.id into v_season_id
    from public.seasons s
    where s.starts_at <= now()
      and now() <= s.ends_at
    order by s.starts_at desc
    limit 1;

    if v_season_id is not null and v_eligible_amount > 0 then
      insert into public.lbpts_season_score_remainders(user_id, season_id, remainder)
        values (v_user, v_season_id, 0)
        on conflict (user_id, season_id) do nothing;

      select remainder into v_previous_remainder
      from public.lbpts_season_score_remainders
      where user_id = v_user and season_id = v_season_id
      for update;

      v_season_points := floor((v_previous_remainder + v_eligible_amount)::numeric / 8)::integer;

      update public.lbpts_season_score_remainders
        set remainder = mod(v_previous_remainder + v_eligible_amount, 8),
            updated_at = now()
        where user_id = v_user and season_id = v_season_id;

      if v_season_points > 0 then
        perform public.add_season_points(v_user, v_season_points, now());
      end if;
    end if;

    update public.lbpts_transfers
      set status = 'accepted', responded_at = now(), season_points_awarded = v_season_points
      where id = v_transfer.id;

    select coalesce(nullif(trim(p.display_name), ''), nullif(trim(p.username), ''), 'The recipient')
      into v_recipient_name from public.profiles p where p.id = v_user;

    insert into public.lbpts_transfer_notifications(user_id, transfer_id, event_type, title, body)
    values (
      v_transfer.sender_id, v_transfer.id, 'request_accepted',
      'LBPTS transfer accepted',
      v_recipient_name || ' accepted your ' || v_transfer.amount::text || ' LBPTS transfer.'
    ) on conflict do nothing;
  else
    perform 1 from public.profiles where id = v_transfer.sender_id for update;
    perform public.restore_lbpts_transfer_lots(v_transfer.id);

    perform set_config('app.lbpts_skip_point_lot_trigger', 'on', true);
    update public.profiles set points = points + v_transfer.amount, updated_at = now()
      where id = v_transfer.sender_id;
    perform set_config('app.lbpts_skip_point_lot_trigger', 'off', true);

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

  select * into v_transfer
  from public.lbpts_transfers
  where id = p_transfer
  for update;
  if not found then return false; end if;
  if v_transfer.sender_id <> v_user then raise exception 'Only the sender can cancel this request'; end if;
  if v_transfer.status <> 'pending' then raise exception 'This request can no longer be cancelled'; end if;

  perform 1 from public.profiles where id = v_user for update;
  perform public.restore_lbpts_transfer_lots(v_transfer.id);

  perform set_config('app.lbpts_skip_point_lot_trigger', 'on', true);
  update public.profiles set points = points + v_transfer.amount, updated_at = now()
    where id = v_user;
  perform set_config('app.lbpts_skip_point_lot_trigger', 'off', true);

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

-- Reassert the narrow RPC grants. The helper and trigger remain inaccessible to clients.
revoke all on function public.expire_lbpts_transfers(uuid) from public, anon, authenticated;
revoke all on function public.create_lbpts_transfer(uuid, integer) from public, anon;
revoke all on function public.respond_lbpts_transfer(uuid, boolean) from public, anon;
revoke all on function public.cancel_lbpts_transfer(uuid) from public, anon;
grant execute on function public.create_lbpts_transfer(uuid, integer) to authenticated;
grant execute on function public.respond_lbpts_transfer(uuid, boolean) to authenticated;
grant execute on function public.cancel_lbpts_transfer(uuid) to authenticated;

commit;
