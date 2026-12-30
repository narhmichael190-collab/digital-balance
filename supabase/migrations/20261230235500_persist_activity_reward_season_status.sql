alter table public.activity_reward_claims
  add column if not exists season_points_awarded boolean not null default false;

do $migration$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.claim_activity_reward(text)'::regprocedure)
  into v_definition;

  if v_definition is null then
    raise exception 'claim_activity_reward(text) was not found';
  end if;

  if position('set season_points_awarded = v_season_points_awarded' in v_definition) = 0 then
    v_definition := replace(
      v_definition,
      '  ) into v_season_points_awarded;',
      '  ) into v_season_points_awarded;

  update public.activity_reward_claims
  set season_points_awarded = v_season_points_awarded
  where id = v_claim_id and user_id = v_user;'
    );
  end if;

  if position('set season_points_awarded = v_season_points_awarded' in v_definition) = 0 then
    raise exception 'Could not safely persist Season Points status on activity reward claims';
  end if;

  execute v_definition;
end;
$migration$;

drop function if exists public.reserve_activity_reward_notifications(text);

create function public.reserve_activity_reward_notifications(p_device text)
returns table(
  grant_id uuid,
  action text,
  points integer,
  coins integer,
  season_points_awarded boolean
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_device is null or length(p_device) < 16 or length(p_device) > 80 then
    raise exception 'Invalid reward device';
  end if;

  return query
  update public.activity_reward_claims g
  set notification_device_id = p_device,
      notification_lease_until = now() + interval '10 minutes'
  where g.user_id = v_user
    and g.delivered_at is not null
    and g.notification_sent_at is null
    and (
      g.notification_device_id is null
      or g.notification_device_id = p_device
      or g.notification_lease_until < now()
    )
  returning g.id, g.action, g.points, g.coins, g.season_points_awarded;
end;
$function$;

revoke all on function public.claim_activity_reward(text) from public, anon;
grant execute on function public.claim_activity_reward(text) to authenticated;
revoke all on function public.reserve_activity_reward_notifications(text) from public, anon;
grant execute on function public.reserve_activity_reward_notifications(text) to authenticated;
