-- Only an actual change to the daily target locks the reward threshold.
-- If the user leaves their target unchanged, the claim RPC snapshots that
-- current preference when the first reward check occurs.
begin;

create or replace function public.sync_activity_reward_settings(
  p_daily_focus_target_minutes integer,
  p_timezone text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_previous_target integer;
  v_local_date date;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_daily_focus_target_minutes is null
     or p_daily_focus_target_minutes < 5
     or p_daily_focus_target_minutes > 600 then
    raise exception 'Daily Focus target must be between 5 and 600 minutes';
  end if;
  if p_timezone is null or length(p_timezone) > 64
     or not exists (
       select 1 from pg_catalog.pg_timezone_names z where z.name = p_timezone
     ) then
    raise exception 'Choose a valid time zone';
  end if;

  -- Serialize concurrent updates so the first changed value wins the snapshot.
  select p.daily_focus_target_minutes
  into v_previous_target
  from public.profiles p
  where p.id = v_user
  for update;

  if not found then raise exception 'Profile is missing'; end if;

  v_local_date := (now() at time zone p_timezone)::date;

  update public.profiles
  set daily_focus_target_minutes = p_daily_focus_target_minutes,
      timezone_name = p_timezone,
      updated_at = now()
  where id = v_user;

  if v_previous_target is distinct from p_daily_focus_target_minutes then
    insert into public.daily_focus_reward_targets
      (user_id, local_date, target_minutes, timezone_name)
    values
      (v_user, v_local_date, p_daily_focus_target_minutes, p_timezone)
    on conflict (user_id, local_date) do nothing;
  end if;
end;
$$;

revoke all on function public.sync_activity_reward_settings(integer, text) from public, anon;
grant execute on function public.sync_activity_reward_settings(integer, text) to authenticated;

commit;
