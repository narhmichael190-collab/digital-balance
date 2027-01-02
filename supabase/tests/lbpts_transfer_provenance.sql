-- Rollback-only end-to-end regression test for LBPTS point provenance.
-- Run against the isolated Testing project. Creates temporary auth users and a
-- temporary season; all data and point movements are rolled back at the end.

begin;

do $test$
declare
  v_a uuid := gen_random_uuid();
  v_b uuid := gen_random_uuid();
  v_c uuid := gen_random_uuid();
  v_d uuid := gen_random_uuid();
  v_e uuid := gen_random_uuid();
  v_season text := 'lbpts-provenance-' || replace(gen_random_uuid()::text, '-', '');
  v_first uuid;
  v_mixed uuid;
  v_second_mixed uuid;
  v_forward uuid;
  v_fraction uuid;
  v_second_forward uuid;
  v_cancel uuid;
  v_decline uuid;
  v_expire uuid;
  v_final uuid;
  v_score integer;
  v_cancelled boolean;
  v_status text;
  v_points_a integer;
  v_points_b integer;
  v_points_c integer;
  v_ledger_a integer;
  v_ledger_b integer;
  v_ledger_c integer;
  v_eligible_b integer;
  v_received_b integer;
  v_received_a integer;
  v_received_c integer;
  v_origin uuid;
  v_final_eligible boolean;
  v_remainder integer;
  v_cap_first uuid;
  v_cap_second uuid;
  v_cap_third uuid;
  v_cap_replacement uuid;
  v_cap_fourth_rejected boolean := false;
  v_cap_pending integer;
  v_cap_total integer;
  v_cap_balance integer;
  v_cap_lot_balance integer;
begin
  insert into auth.users(
    id,aud,role,email,encrypted_password,raw_app_meta_data,
    raw_user_meta_data,is_sso_user,is_anonymous
  ) values
    (v_a,'authenticated','authenticated','lbpts-a-'||v_a::text||'@example.invalid','',
      '{}'::jsonb,'{}'::jsonb,false,false),
    (v_b,'authenticated','authenticated','lbpts-b-'||v_b::text||'@example.invalid','',
      '{}'::jsonb,'{}'::jsonb,false,false),
    (v_c,'authenticated','authenticated','lbpts-c-'||v_c::text||'@example.invalid','',
      '{}'::jsonb,'{}'::jsonb,false,false);

  insert into public.profiles(id,username,display_name,points,timezone_name)
  values
    (v_a,'lbpts_a_'||replace(v_a::text,'-',''),'Provenance A',8,'UTC'),
    (v_b,'lbpts_b_'||replace(v_b::text,'-',''),'Provenance B',0,'UTC'),
    (v_c,'lbpts_c_'||replace(v_c::text,'-',''),'Provenance C',0,'UTC');

  insert into public.seasons(id,name,starts_at,ends_at,sync_grace,goal)
  values(v_season,'Temporary LBPTS Provenance Test Season',
    now()-interval '1 hour',now()+interval '1 day',interval '72 hours',100);

  -- A's eight earned points transfer to B and award one Season Point.
  perform set_config('request.jwt.claim.sub',v_a::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  v_first := public.create_lbpts_transfer(v_b,8);

  perform set_config('request.jwt.claim.sub',v_b::text,true);
  select season_points_awarded into v_score
  from public.respond_lbpts_transfer(v_first,true);
  if v_score <> 1 then
    raise exception 'FAIL: first eligible 8-LBPTS transfer should award 1 Season Point; got %',v_score;
  end if;

  -- B now has eight received points and five independently-earned points.
  -- Received points must be selected first, even when eligible earned points
  -- are also available in the same wallet.
  update public.profiles set points=points+5,updated_at=now() where id=v_b;
  v_mixed := public.create_lbpts_transfer(v_c,5);
  perform set_config('request.jwt.claim.sub',v_c::text,true);
  select season_points_awarded into v_score
  from public.respond_lbpts_transfer(v_mixed,true);
  if v_score <> 0 then
    raise exception 'FAIL: a transfer funded by received points must award zero Season Points';
  end if;
  if exists (
    select 1 from public.lbpts_transfer_allocations
    where transfer_id=v_mixed and score_eligible_at_send
  ) then
    raise exception 'FAIL: received points were not prioritised over earned points';
  end if;

  -- B has three received points and five earned points remaining. A mixed
  -- eight-point transfer must use all three received plus five earned points.
  -- Only those five eligible points count toward C's fractional remainder.
  perform set_config('request.jwt.claim.sub',v_b::text,true);
  v_second_mixed := public.create_lbpts_transfer(v_c,8);
  perform set_config('request.jwt.claim.sub',v_c::text,true);
  select season_points_awarded into v_score
  from public.respond_lbpts_transfer(v_second_mixed,true);
  if v_score <> 0 then
    raise exception 'FAIL: five eligible points alone must not award a whole Season Point';
  end if;
  if (
    select coalesce(sum(amount),0)::integer
    from public.lbpts_transfer_allocations
    where transfer_id=v_second_mixed and score_eligible_at_send
  ) <> 5 then
    raise exception 'FAIL: mixed transfer must allocate exactly five earned points after three received points';
  end if;

  -- C forwards all thirteen received points. They are now entirely ineligible
  -- and must remain so through another transfer.
  perform set_config('request.jwt.claim.sub',v_c::text,true);
  v_forward := public.create_lbpts_transfer(v_a,13);
  perform set_config('request.jwt.claim.sub',v_a::text,true);
  select season_points_awarded into v_score
  from public.respond_lbpts_transfer(v_forward,true);
  if v_score <> 0 then
    raise exception 'FAIL: forwarded LBPTS must never award Season Score';
  end if;

  -- Three more earned points complete the five-point fractional remainder.
  -- The next eligible transfer awards exactly one point (5 + 3 = 8).
  perform set_config('request.jwt.claim.sub',v_b::text,true);
  update public.profiles set points=points+3,updated_at=now() where id=v_b;
  v_fraction := public.create_lbpts_transfer(v_c,3);
  perform set_config('request.jwt.claim.sub',v_c::text,true);
  select season_points_awarded into v_score
  from public.respond_lbpts_transfer(v_fraction,true);
  if v_score <> 1 then
    raise exception 'FAIL: eligible fractional remainder should award one Season Point; got %',v_score;
  end if;

  -- C forwards the newly received three points back to A. This is a second
  -- forwarding hop and must still award zero Season Score.
  perform set_config('request.jwt.claim.sub',v_c::text,true);
  v_second_forward := public.create_lbpts_transfer(v_a,3);
  perform set_config('request.jwt.claim.sub',v_a::text,true);
  select season_points_awarded into v_score
  from public.respond_lbpts_transfer(v_second_forward,true);
  if v_score <> 0 then
    raise exception 'FAIL: second-hop forwarded LBPTS must award zero Season Score';
  end if;

  -- Cancel restores the sender's exact lot and balance.
  v_cancel := public.create_lbpts_transfer(v_b,4);
  v_cancelled := public.cancel_lbpts_transfer(v_cancel);
  if not v_cancelled then raise exception 'FAIL: sender cancellation did not succeed'; end if;

  -- Decline restores the sender's exact lot and balance.
  v_decline := public.create_lbpts_transfer(v_b,4);
  perform set_config('request.jwt.claim.sub',v_b::text,true);
  select status into v_status
  from public.respond_lbpts_transfer(v_decline,false);
  if v_status <> 'declined' then raise exception 'FAIL: decline status was %',v_status; end if;

  -- Expiry restores the sender's exact lot and balance.
  perform set_config('request.jwt.claim.sub',v_a::text,true);
  v_expire := public.create_lbpts_transfer(v_b,4);
  update public.lbpts_transfers set expires_at=now()-interval '1 minute' where id=v_expire;
  perform public.expire_lbpts_transfers(v_a);
  select status into v_status from public.lbpts_transfers where id=v_expire;
  if v_status <> 'expired' then raise exception 'FAIL: expiry status was %',v_status; end if;

  -- A's remaining points are all received through previous hops. Sending four
  -- more points must remain non-eligible even after the intermediate refunds.
  perform set_config('request.jwt.claim.sub',v_a::text,true);
  v_final := public.create_lbpts_transfer(v_b,4);
  perform set_config('request.jwt.claim.sub',v_b::text,true);
  select season_points_awarded into v_score
  from public.respond_lbpts_transfer(v_final,true);
  if v_score <> 0 then
    raise exception 'FAIL: received points returned through another transfer must remain non-eligible';
  end if;

  select points into v_points_a from public.profiles where id=v_a;
  select points into v_points_b from public.profiles where id=v_b;
  select points into v_points_c from public.profiles where id=v_c;

  select coalesce(sum(available_amount),0)::integer into v_ledger_a
    from public.lbpts_point_lots where owner_id=v_a;
  select coalesce(sum(available_amount),0)::integer into v_ledger_b
    from public.lbpts_point_lots where owner_id=v_b;
  select coalesce(sum(available_amount),0)::integer into v_ledger_c
    from public.lbpts_point_lots where owner_id=v_c;

  if v_points_a <> v_ledger_a or v_points_b <> v_ledger_b or v_points_c <> v_ledger_c then
    raise exception 'FAIL: profile balances do not reconcile to point lots (A %/%, B %/%, C %/%)',
      v_points_a,v_ledger_a,v_points_b,v_ledger_b,v_points_c,v_ledger_c;
  end if;

  select coalesce(sum(available_amount),0)::integer into v_eligible_b
    from public.lbpts_point_lots where owner_id=v_b and score_eligible;
  select coalesce(sum(available_amount),0)::integer into v_received_b
    from public.lbpts_point_lots where owner_id=v_b and not score_eligible;
  select coalesce(sum(available_amount),0)::integer into v_received_a
    from public.lbpts_point_lots where owner_id=v_a and not score_eligible;
  select coalesce(sum(available_amount),0)::integer into v_received_c
    from public.lbpts_point_lots where owner_id=v_c and not score_eligible;

  if v_eligible_b <> 0 or v_received_b <> v_points_b or v_received_a <> v_points_a or v_received_c <> v_points_c then
    raise exception 'FAIL: final eligible/received point provenance is inconsistent';
  end if;

  if not exists (
    select 1 from public.lbpts_point_lots
    where owner_id=v_a and created_by_transfer_id=v_forward
      and origin_user_id=v_a and score_eligible is false
  ) or not exists (
    select 1 from public.lbpts_point_lots
    where owner_id=v_a and created_by_transfer_id=v_forward
      and origin_user_id=v_b and score_eligible is false
  ) then
    raise exception 'FAIL: mixed-source provenance was not preserved through the first forwarding hop';
  end if;

  select origin_user_id,score_eligible into v_origin,v_final_eligible
  from public.lbpts_point_lots
  where owner_id=v_a and created_by_transfer_id=v_second_forward
  limit 1;
  if v_origin <> v_b or v_final_eligible is distinct from false then
    raise exception 'FAIL: second-hop point origin or eligibility was not preserved';
  end if;

  select remainder into v_remainder
  from public.lbpts_season_score_remainders
  where user_id=v_c and season_id=v_season;
  if coalesce(v_remainder,-1) <> 0 then
    raise exception 'FAIL: eligible 5+3 remainder should finish at zero for recipient C, got %',v_remainder;
  end if;

  if not exists (
    select 1 from public.season_progress
    where user_id=v_b and season_id=v_season and season_points=1
  ) or not exists (
    select 1 from public.season_progress
    where user_id=v_c and season_id=v_season and season_points=1
  ) then
    raise exception 'FAIL: B and C should each receive exactly one Season Point from their eligible earned LBPTS';
  end if;

  if exists (
    select 1 from public.season_progress
    where user_id=v_a and season_id=v_season
  ) then
    raise exception 'FAIL: A received Season Score from forwarded LBPTS';
  end if;

  -- Three-pending-request cap: all three requests may target the same user.
  -- The fourth must be rejected without creating a row or reserving points.
  insert into auth.users(
    id,aud,role,email,encrypted_password,raw_app_meta_data,
    raw_user_meta_data,is_sso_user,is_anonymous
  ) values
    (v_d,'authenticated','authenticated','lbpts-cap-d-'||v_d::text||'@example.invalid','',
      '{}'::jsonb,'{}'::jsonb,false,false),
    (v_e,'authenticated','authenticated','lbpts-cap-e-'||v_e::text||'@example.invalid','',
      '{}'::jsonb,'{}'::jsonb,false,false);

  insert into public.profiles(id,username,display_name,points,timezone_name)
  values
    (v_d,'lbpts_cap_d_'||replace(v_d::text,'-',''),'Pending Cap Sender',20,'UTC'),
    (v_e,'lbpts_cap_e_'||replace(v_e::text,'-',''),'Pending Cap Recipient',0,'UTC');

  perform set_config('request.jwt.claim.sub',v_d::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);

  v_cap_first := public.create_lbpts_transfer(v_e,1);
  v_cap_second := public.create_lbpts_transfer(v_e,1);
  v_cap_third := public.create_lbpts_transfer(v_e,1);

  select count(*)::integer into v_cap_pending
  from public.lbpts_transfers
  where sender_id=v_d and status='pending';
  select count(*)::integer into v_cap_total
  from public.lbpts_transfers
  where sender_id=v_d and recipient_id=v_e;

  if v_cap_pending <> 3 or v_cap_total <> 3 then
    raise exception 'FAIL: three pending requests to the same recipient should be allowed (pending %, total %)',
      v_cap_pending,v_cap_total;
  end if;

  begin
    perform public.create_lbpts_transfer(v_e,1);
    v_cap_fourth_rejected := false;
  exception when others then
    if position('up to 3 pending transfer requests' in sqlerrm) = 0 then
      raise;
    end if;
    v_cap_fourth_rejected := true;
  end;

  if not v_cap_fourth_rejected then
    raise exception 'FAIL: fourth pending request was not rejected';
  end if;

  select count(*)::integer into v_cap_total
  from public.lbpts_transfers where sender_id=v_d;
  select points into v_cap_balance from public.profiles where id=v_d;
  select coalesce(sum(available_amount),0)::integer into v_cap_lot_balance
  from public.lbpts_point_lots where owner_id=v_d;

  if v_cap_total <> 3 or v_cap_balance <> 17 or v_cap_lot_balance <> 17 then
    raise exception 'FAIL: rejected fourth request changed records or balances (rows %, profile %, lots %)',
      v_cap_total,v_cap_balance,v_cap_lot_balance;
  end if;

  -- Cancelling a pending request refunds its point and frees one slot.
  perform public.cancel_lbpts_transfer(v_cap_first);
  select points into v_cap_balance from public.profiles where id=v_d;
  if v_cap_balance <> 18 then
    raise exception 'FAIL: cancelling a pending-cap test request did not refund exactly one point';
  end if;

  v_cap_replacement := public.create_lbpts_transfer(v_e,1);

  select count(*)::integer into v_cap_pending
  from public.lbpts_transfers
  where sender_id=v_d and status='pending';
  select count(*)::integer into v_cap_total
  from public.lbpts_transfers
  where sender_id=v_d and recipient_id=v_e;
  select points into v_cap_balance from public.profiles where id=v_d;
  select coalesce(sum(available_amount),0)::integer into v_cap_lot_balance
  from public.lbpts_point_lots where owner_id=v_d;

  if v_cap_pending <> 3 or v_cap_total <> 4
     or v_cap_balance <> 17 or v_cap_lot_balance <> 17 then
    raise exception 'FAIL: cancellation did not free a usable slot or replacement accounting failed (pending %, rows %, profile %, lots %)',
      v_cap_pending,v_cap_total,v_cap_balance,v_cap_lot_balance;
  end if;

  raise notice 'PASS: earned-only Season Score, mixed transfers, fractional remainders, multi-hop forwarding, refunds, expiry, and balance reconciliation, and the three-pending-request cap.';
end;
$test$;

rollback;

select 'PASS: LBPTS point provenance integration checks completed; all test data rolled back.' as test_result;
