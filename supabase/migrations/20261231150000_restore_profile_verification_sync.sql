-- Restore the email-verification synchronizer where an earlier migration
-- left the profile column present but the Auth trigger/function absent.
-- This is safe to reapply and keeps the derived badge in sync on signup and
-- subsequent email-confirmation changes.

begin;

create or replace function public.sync_profile_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.profiles
  set is_verified = (new.email_confirmed_at is not null),
      updated_at = now()
  where id = new.id;

  return new;
end;
$function$;

revoke all on function public.sync_profile_verification()
  from public, anon, authenticated;

drop trigger if exists sync_profile_verification_after_auth_user
  on auth.users;

create trigger sync_profile_verification_after_auth_user
after insert or update of email_confirmed_at
on auth.users
for each row
execute function public.sync_profile_verification();

commit;
