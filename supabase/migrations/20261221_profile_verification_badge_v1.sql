-- Liba Bilancia profile verification
-- Verification is derived from Supabase Auth's email confirmation state.
alter table public.profiles
  add column if not exists is_verified boolean not null default false;

update public.profiles p
set is_verified = exists (
  select 1
  from auth.users u
  where u.id = p.id
    and u.email_confirmed_at is not null
);

create or replace function public.sync_profile_verification()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  update public.profiles
  set is_verified = (new.email_confirmed_at is not null),
      updated_at = now()
  where id = new.id;

  return new;
end;
$$;

drop trigger if exists sync_profile_verification_after_auth_user
  on auth.users;

create trigger sync_profile_verification_after_auth_user
after insert or update of email_confirmed_at
on auth.users
for each row
execute function public.sync_profile_verification();

revoke execute on function public.sync_profile_verification() from public, anon, authenticated;
