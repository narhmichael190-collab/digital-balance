-- Restrict profile helper functions to their intended execution paths.
-- ensure_profile is an authenticated-only helper; the current desktop client
-- does not call it directly, but preserve its signed-in role grant for
-- compatible clients.
-- handle_new_user is invoked by the auth.users trigger, not by API clients.

begin;

revoke all on function public.ensure_profile(text)
  from public, anon;
grant execute on function public.ensure_profile(text)
  to authenticated;

revoke all on function public.handle_new_user()
  from public, anon, authenticated;

commit;
