-- Pin the search path on the remaining authenticated profile SECURITY DEFINER RPCs.
-- Their SQL already schema-qualifies all application objects.
begin;

do $migration$
begin
  if to_regprocedure('public.ensure_profile(text)') is not null then
    execute 'alter function public.ensure_profile(text) set search_path = ''''';
  end if;
  if to_regprocedure('public.set_profile_online_status(boolean)') is not null then
    execute 'alter function public.set_profile_online_status(boolean) set search_path = ''''';
  end if;
end;
$migration$;

commit;
