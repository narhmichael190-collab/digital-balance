-- Liba Bilancia v1.8.1: resilient notification state + leaderboard presence updates.
-- The live project has already received these functions; keep this migration
-- in source control so fresh environments get the same RPC surface.

create or replace function public.set_profile_online_status(p_enabled boolean)
returns boolean
language sql
security invoker
set search_path = public
as $$
  update public.profiles
  set
    show_online_status = coalesce(p_enabled, true),
    last_seen_at = case when coalesce(p_enabled, true) then now() else last_seen_at end,
    updated_at = now()
  where id = auth.uid()
  returning show_online_status;
$$;

revoke execute on function public.set_profile_online_status(boolean) from public;
grant execute on function public.set_profile_online_status(boolean) to authenticated;

create or replace function public.mark_user_notification_read(p_notification_id uuid)
returns integer
language sql
security invoker
set search_path = public
as $$
  with updated as (
    update public.user_notifications
    set read_at = coalesce(read_at, now())
    where id = p_notification_id
      and user_id = auth.uid()
      and dismissed_at is null
    returning id
  )
  select count(*)::integer from updated;
$$;

revoke execute on function public.mark_user_notification_read(uuid) from public;
grant execute on function public.mark_user_notification_read(uuid) to authenticated;

create or replace function public.mark_all_user_notifications_read()
returns integer
language sql
security invoker
set search_path = public
as $$
  with updated as (
    update public.user_notifications
    set read_at = coalesce(read_at, now())
    where user_id = auth.uid()
      and read_at is null
      and dismissed_at is null
    returning id
  )
  select count(*)::integer from updated;
$$;

revoke execute on function public.mark_all_user_notifications_read() from public;
grant execute on function public.mark_all_user_notifications_read() to authenticated;

create or replace function public.dismiss_user_notification(p_notification_id uuid)
returns integer
language sql
security invoker
set search_path = public
as $$
  with updated as (
    update public.user_notifications
    set dismissed_at = coalesce(dismissed_at, now()),
        read_at = coalesce(read_at, now())
    where id = p_notification_id
      and user_id = auth.uid()
    returning id
  )
  select count(*)::integer from updated;
$$;

revoke execute on function public.dismiss_user_notification(uuid) from public;
grant execute on function public.dismiss_user_notification(uuid) to authenticated;
