-- Offline Focus retries must not award points twice when the client loses the
-- response after the database has already committed the first request.
create table if not exists public.offline_focus_point_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id text not null,
  points integer not null check (points between 1 and 120),
  created_at timestamptz not null default now(),
  primary key (user_id, event_id)
);

alter table public.offline_focus_point_events enable row level security;
revoke all on public.offline_focus_point_events from anon, authenticated;

create or replace function public.enforce_first_light_finale_goal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.season_id = 'season-01-first-light'
     and coalesce(new.reward_claimed, false)
     and new.season_points < 6000
     and (tg_op = 'INSERT' or not coalesce(old.reward_claimed, false)) then
    raise exception 'The First Light finale requires 6,000 Season Points.';
  end if;
  return new;
end;
$$;

drop trigger if exists first_light_finale_goal_guard on public.season_progress;
create trigger first_light_finale_goal_guard
before insert or update of reward_claimed, season_points on public.season_progress
for each row execute function public.enforce_first_light_finale_goal();

create or replace function public.sync_offline_focus_points(p_event_id text, p_minutes integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_awarded integer := least(greatest(coalesce(p_minutes, 0), 0), 120);
  v_inserted integer;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_event_id is null or length(p_event_id) < 1 or length(p_event_id) > 100 then
    raise exception 'Invalid offline Focus event';
  end if;
  if v_awarded < 1 then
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

revoke all on function public.sync_offline_focus_points(text, integer) from public, anon;
grant execute on function public.sync_offline_focus_points(text, integer) to authenticated;

-- Existing already-claimed rewards remain historical claims. The trigger only
-- blocks new claims below 6,000 and rolls back any claim RPC transaction.
