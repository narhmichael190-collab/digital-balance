-- Liba Bilancia v1.8.2 production fixes
-- 1) Focus mode weighted leaderboard/season points (Casual 1x, Smart 1.5x, Deep 2x)
-- 2) 5,000 Balance Coin Season 01 finale payout
-- 3) Harden inbox dismissal RPC permissions

create or replace function public.sync_offline_focus_points_v2(
  p_event_id text,
  p_minutes integer,
  p_mode text,
  p_created_at timestamptz
)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_minutes integer := least(greatest(coalesce(p_minutes, 0), 5), 480);
  v_multiplier numeric := case
    when p_mode = 'Deep Focus' then 2.0
    when p_mode = 'Casual' then 1.0
    else 1.5
  end;
  v_awarded integer := round(v_minutes * v_multiplier)::integer;
  v_inserted integer;
  v_reset_at timestamptz;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_event_id is null or length(p_event_id) < 1 or length(p_event_id) > 100 then
    raise exception 'Invalid offline Focus event';
  end if;
  if p_created_at is null then
    raise exception 'Offline Focus event time is missing';
  end if;
  if p_mode not in ('Casual', 'Smart', 'Deep Focus') then
    raise exception 'Invalid Focus mode';
  end if;

  select reset_at into v_reset_at
  from public.offline_focus_sync_cutoffs
  where user_id = v_user_id;
  if v_reset_at is not null and p_created_at <= v_reset_at then
    return 0;
  end if;

  insert into public.offline_focus_point_events (user_id, event_id, points)
  values (v_user_id, p_event_id, v_awarded)
  on conflict (user_id, event_id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return 0;
  end if;

  update public.profiles
  set points = points + v_awarded,
      updated_at = now()
  where id = v_user_id;
  if not found then
    raise exception 'Profile is missing';
  end if;

  insert into public.season_progress (user_id, season_id, season_points, reward_claimed)
  values (v_user_id, 'season-01-first-light', v_awarded, false)
  on conflict (user_id, season_id) do update
    set season_points = public.season_progress.season_points + excluded.season_points;

  return v_awarded;
end;
$function$;

revoke execute on function public.sync_offline_focus_points_v2(text, integer, text, timestamptz) from public;
grant execute on function public.sync_offline_focus_points_v2(text, integer, text, timestamptz) to authenticated;

create or replace function public.claim_season_reward(p_season_id text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_points integer;
  v_claimed boolean;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_season_id <> 'season-01-first-light' then
    raise exception 'Unknown season';
  end if;

  select season_points, reward_claimed
    into v_points, v_claimed
    from public.season_progress
    where user_id = v_user_id and season_id = p_season_id
    for update;

  if not found then
    return jsonb_build_object('claimed', false, 'already_claimed', false, 'coins', 0, 'reason', 'not_ready');
  end if;
  if coalesce(v_claimed, false) then
    return jsonb_build_object('claimed', false, 'already_claimed', true, 'coins', 0, 'reason', 'already_claimed');
  end if;
  if coalesce(v_points, 0) < 6000 then
    return jsonb_build_object('claimed', false, 'already_claimed', false, 'coins', 0, 'reason', 'not_ready');
  end if;

  update public.season_progress
    set reward_claimed = true, updated_at = now()
    where user_id = v_user_id and season_id = p_season_id;

  return jsonb_build_object('claimed', true, 'already_claimed', false, 'coins', 5000, 'reason', 'claimed');
end;
$function$;

-- Only authenticated users should be able to call notification-state RPCs.
revoke execute on function public.dismiss_user_notification(uuid) from public;
grant execute on function public.dismiss_user_notification(uuid) to authenticated;
revoke execute on function public.mark_user_notification_read(uuid) from public;
grant execute on function public.mark_user_notification_read(uuid) to authenticated;
revoke execute on function public.mark_all_user_notifications_read() from public;
grant execute on function public.mark_all_user_notifications_read() to authenticated;
