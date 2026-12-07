-- Keep pending Focus events from before an administrator's score repair from
-- restoring points that were intentionally reset.
create table if not exists public.offline_focus_sync_cutoffs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reset_at timestamptz not null
);
alter table public.offline_focus_sync_cutoffs enable row level security;
revoke all on public.offline_focus_sync_cutoffs from anon, authenticated;

drop function if exists public.sync_offline_focus_points(text, integer);

create or replace function public.sync_offline_focus_points(
  p_event_id text,
  p_minutes integer,
  p_created_at timestamptz
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_awarded integer := least(greatest(coalesce(p_minutes, 0), 0), 120);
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
  if v_awarded < 1 then
    return 0;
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
$$;

revoke all on function public.sync_offline_focus_points(text, integer, timestamptz) from public, anon;
grant execute on function public.sync_offline_focus_points(text, integer, timestamptz) to authenticated;
