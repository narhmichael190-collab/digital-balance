-- Restore authenticated read access to each user's own Season 1 progress.
-- Writes remain restricted to trusted server-side RPCs.

grant select on table public.season_progress to authenticated;

drop policy if exists "Users can read own season progress" on public.season_progress;
create policy "Users can read own season progress"
  on public.season_progress
  for select
  to authenticated
  using (auth.uid() = user_id);
