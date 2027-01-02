-- Match the existing add_season_points() eligibility window exactly:
-- transfers accepted after ends_at must not accumulate a false Season Score remainder.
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
      and now() <= s.ends_at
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
