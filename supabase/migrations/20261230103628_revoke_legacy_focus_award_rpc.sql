-- Preserve the server-verified Focus security boundary after the season scoring update.
begin;
revoke all on function public.award_focus_points(integer)
  from public, anon, authenticated;
commit;
