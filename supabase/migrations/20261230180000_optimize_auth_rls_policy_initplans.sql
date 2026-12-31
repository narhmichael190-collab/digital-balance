-- Avoid re-evaluating auth.uid() for every row in these RLS policies.
-- This is a query-planning optimization; the user-ownership rules are unchanged.

drop policy if exists "Users read own reward grants" on public.balance_reward_grants;
create policy "Users read own reward grants"
  on public.balance_reward_grants
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Test users can create own profile" on public.profiles;
create policy "Test users can create own profile"
  on public.profiles
  for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "Test users can update own profile" on public.profiles;
create policy "Test users can update own profile"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "Users can read own season progress" on public.season_progress;
create policy "Users can read own season progress"
  on public.season_progress
  for select
  to authenticated
  using ((select auth.uid()) = user_id);
