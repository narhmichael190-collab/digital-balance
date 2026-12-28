-- Remove every legacy RPC that accepts client-asserted Focus minutes/mode/time.
-- Only the server-timed verified session lifecycle may award leaderboard points.
begin;
revoke all on function public.award_focus_points(integer) from public, anon, authenticated;
revoke all on function public.sync_offline_focus_points(text, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.sync_offline_focus_points_v2(text, integer, text, timestamptz) from public, anon, authenticated;
commit;
