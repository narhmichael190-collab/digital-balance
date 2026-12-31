-- Restrict profile helper functions to their intended execution paths.
-- ensure_profile is an authenticated-only helper; preserve its signed-in
-- grant where that helper exists.
-- handle_new_user is trigger-only where the legacy Auth trigger exists.
-- Some environments do not contain these legacy helpers, so guard each
-- change instead of failing the entire migration on a missing function.

begin;

do $migration$
begin
  if to_regprocedure('public.ensure_profile(text)') is not null then
    execute 'revoke all on function public.ensure_profile(text) from public, anon';
    execute 'grant execute on function public.ensure_profile(text) to authenticated';
  end if;

  if to_regprocedure('public.handle_new_user()') is not null then
    execute 'revoke all on function public.handle_new_user() from public, anon, authenticated';
  end if;
end;
$migration$;

commit;
