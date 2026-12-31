begin;

create or replace function public.submit_season_summary(
  p_season_id text,
  p_device_id uuid,
  p_days jsonb,
  p_wellbeing integer
)
returns boolean
language plpgsql security definer set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  s public.seasons;
  d record;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_device_id is null or p_season_id is null
    or jsonb_typeof(p_days) is distinct from 'object' then
    raise exception 'Invalid summary';
  end if;
  select * into s from public.seasons where id = p_season_id;
  if not found then raise exception 'Season not found'; end if;
  if now() > s.ends_at + s.sync_grace then
    raise exception 'Season summary window has closed';
  end if;

  for d in select key, value from jsonb_each(p_days) loop
    if d.key !~ '^\d{4}-\d{2}-\d{2}$'
      or d.key::date not between (s.starts_at at time zone 'utc')::date and (s.ends_at at time zone 'utc')::date
      or not coalesce(
        (d.value->>'casual')::int between 0 and 1440
        and (d.value->>'smart')::int between 0 and 1440
        and (d.value->>'deep')::int between 0 and 1440
        and (d.value->>'sessions')::int between 0 and 288,
        false
      )
    then raise exception 'Invalid summary day'; end if;
  end loop;

  insert into public.season_device_summaries
    (user_id, season_id, device_id, days, wellbeing_breaks)
  values (
    v_user, s.id, p_device_id, p_days,
    least(greatest(coalesce(p_wellbeing, 0), 0), 1000)
  )
  on conflict (user_id, season_id, device_id) do update
    set days = excluded.days,
        wellbeing_breaks = excluded.wellbeing_breaks,
        updated_at = now();
  return true;
exception when unique_violation then
  return false;
end;
$$;

revoke all on function public.submit_season_summary(text, uuid, jsonb, integer)
  from public, anon;
grant execute on function public.submit_season_summary(text, uuid, jsonb, integer)
  to authenticated;

commit;
