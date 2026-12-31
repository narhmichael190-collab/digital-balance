-- Return an explicit duplicate marker so the client can stop re-attempting
-- an already-earned daily check-in while still syncing any pending coin grant.
begin;

create or replace function public.claim_activity_reward(p_action text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_target integer;
  v_timezone text;
  v_local_now timestamp without time zone;
  v_today date;
  v_week_start date;
  v_period_start date;
  v_eligible boolean := false;
  v_points integer;
  v_coins integer;
  v_claim_id uuid;
  v_focus_minutes integer;
  v_focus_count integer;
  v_focus_days integer;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_action is null or p_action not in (
    'daily_checkin', 'daily_focus_goal', 'three_focus_sessions', 'weekly_consistency'
  ) then
    raise exception 'Invalid activity reward';
  end if;

  select coalesce(p.daily_focus_target_minutes, 60),
         coalesce(p.timezone_name, 'UTC')
  into v_target, v_timezone
  from public.profiles p
  where p.id = v_user;

  if not found then raise exception 'Profile is missing'; end if;

  v_local_now := now() at time zone v_timezone;
  v_today := v_local_now::date;
  v_week_start := pg_catalog.date_trunc('week', v_local_now)::date;
  v_period_start := case when p_action = 'weekly_consistency'
    then v_week_start else v_today end;

  if p_action = 'daily_checkin' then
    v_eligible := true;
  elsif p_action = 'daily_focus_goal' then
    select coalesce(sum(s.planned_minutes), 0)::integer
    into v_focus_minutes
    from public.verified_focus_sessions s
    where s.user_id = v_user
      and s.status = 'completed'
      and s.completed_at is not null
      and (s.completed_at at time zone v_timezone)::date = v_today;
    v_eligible := v_focus_minutes >= v_target;
  elsif p_action = 'three_focus_sessions' then
    select count(*)::integer
    into v_focus_count
    from public.verified_focus_sessions s
    where s.user_id = v_user
      and s.status = 'completed'
      and s.completed_at is not null
      and (s.completed_at at time zone v_timezone)::date = v_today;
    v_eligible := v_focus_count >= 3;
  else
    select count(distinct (s.completed_at at time zone v_timezone)::date)::integer
    into v_focus_days
    from public.verified_focus_sessions s
    where s.user_id = v_user
      and s.status = 'completed'
      and s.completed_at is not null
      and (s.completed_at at time zone v_timezone)::date >= v_week_start
      and (s.completed_at at time zone v_timezone)::date < v_week_start + 7;
    v_eligible := v_focus_days >= 5;
  end if;

  if not v_eligible then
    return jsonb_build_object('claimed', false, 'already_claimed', false, 'points', 0, 'coins', 0);
  end if;

  case p_action
    when 'daily_checkin' then v_points := 1; v_coins := 10;
    when 'daily_focus_goal' then v_points := 2; v_coins := 15;
    when 'three_focus_sessions' then v_points := 3; v_coins := 20;
    when 'weekly_consistency' then v_points := 8; v_coins := 50;
  end case;

  insert into public.activity_reward_claims
    (user_id, action, period_start, points, coins)
  values
    (v_user, p_action, v_period_start, v_points, v_coins)
  on conflict (user_id, action, period_start) do nothing
  returning id into v_claim_id;

  if v_claim_id is null then
    return jsonb_build_object('claimed', false, 'already_claimed', true, 'points', 0, 'coins', 0);
  end if;

  update public.profiles
  set points = coalesce(points, 0) + v_points,
      updated_at = now()
  where id = v_user;

  if not found then raise exception 'Profile is missing'; end if;

  perform public.add_season_points(v_user, v_points, now());

  return jsonb_build_object(
    'claimed', true,
    'already_claimed', false,
    'points', v_points,
    'coins', v_coins,
    'grant_id', v_claim_id
  );
end;
$$;

revoke all on function public.claim_activity_reward(text) from public, anon;
grant execute on function public.claim_activity_reward(text) to authenticated;

commit;
