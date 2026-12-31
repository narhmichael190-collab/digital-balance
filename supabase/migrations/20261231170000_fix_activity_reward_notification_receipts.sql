-- Complete the reward-notification receipt schema without regressing the
-- Season Points status added to reserve_activity_reward_notifications(text).
begin;

alter table public.activity_reward_claims
  add column if not exists notification_sent_at timestamptz,
  add column if not exists notification_device_id text,
  add column if not exists notification_lease_until timestamptz;

create or replace function public.reserve_activity_reward_notifications(p_device text)
returns table (
  grant_id uuid,
  action text,
  points integer,
  coins integer,
  season_points_awarded boolean
)
language plpgsql
security definer
set search_path = ''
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

create or replace function public.mark_activity_reward_notification_sent(
  p_grant uuid,
  p_device text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.activity_reward_claims
  set notification_sent_at = coalesce(notification_sent_at, now()),
      notification_lease_until = null
  where id = p_grant
    and user_id = auth.uid()
    and notification_device_id = p_device
    and delivered_at is not null
    and notification_sent_at is null;
  return found;
end;
$function$;

revoke all on function public.reserve_activity_reward_notifications(text) from public, anon;
revoke all on function public.mark_activity_reward_notification_sent(uuid, text) from public, anon;
grant execute on function public.reserve_activity_reward_notifications(text) to authenticated;
grant execute on function public.mark_activity_reward_notification_sent(uuid, text) to authenticated;

commit;
