-- Spend already-received LBPTS before independently-earned LBPTS when creating
-- a transfer. This keeps a mixed wallet from laundering received points into
-- Season Score by always selecting the earned lot first.
begin;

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
  -- Received lots are consumed first. Independently-earned lots remain eligible
  -- for Season Score only when the transfer actually uses those earned points.
  for v_lot in
    select l.id, l.available_amount, l.score_eligible, l.origin_user_id
    from public.lbpts_point_lots l
    where l.owner_id = v_sender and l.available_amount > 0
    order by l.score_eligible asc, l.created_at, l.id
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

commit;
