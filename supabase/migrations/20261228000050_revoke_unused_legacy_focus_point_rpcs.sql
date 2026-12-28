-- Disable legacy point RPCs that accept client-supplied minutes or timestamps.
-- The newer v2 endpoint is revoked in the following migration as well.
begin;
revoke all on function public.award_focus_points(integer) from public, anon, authenticated;
revoke all on function public.sync_offline_focus_points(text, integer, timestamptz) from public, anon, authenticated;
commit;
