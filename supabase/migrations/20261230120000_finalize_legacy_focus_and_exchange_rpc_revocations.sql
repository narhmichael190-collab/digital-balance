-- Final compatibility/security boundary for the server-verified Focus + wallet cutover.
-- Keep this migration after every migration that can recreate client-asserted Focus RPCs.
-- The current client uses verified Focus RPCs and the two-argument idempotent exchange RPC.

begin;

revoke all on function public.award_focus_points(integer)
  from public, anon, authenticated;

revoke all on function public.sync_offline_focus_points(text, integer, timestamptz)
  from public, anon, authenticated;

revoke all on function public.sync_offline_focus_points_v2(text, integer, text, timestamptz)
  from public, anon, authenticated;

-- Remove anonymous/API-public access from account-scoped notification and
-- presence RPCs. Authenticated access remains available to the signed-in app.
revoke all on function public.dismiss_user_notification(uuid)
  from public, anon;

revoke all on function public.mark_user_notification_read(uuid)
  from public, anon;

revoke all on function public.mark_all_user_notifications_read()
  from public, anon;

revoke all on function public.set_profile_online_status(boolean)
  from public, anon;

-- The legacy overload generates a new receipt UUID on every call, so retries
-- can create a second exchange and wallet debit. Keep the signature only to
-- return an explicit upgrade message to older clients; it performs no writes.
create or replace function public.exchange_balance_coins_for_points(p_coins integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
begin
  raise exception 'Please update Liba Bilancia to the latest version before exchanging Balance Coins.'
    using errcode = '0A000';
end;
$function$;

revoke all on function public.exchange_balance_coins_for_points(integer)
  from public, anon, authenticated;

commit;
