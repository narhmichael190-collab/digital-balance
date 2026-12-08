-- Live database already has these columns from the v1.8.x backend update.
alter table public.profiles
  add column if not exists show_online_status boolean not null default true,
  add column if not exists last_seen_at timestamptz;

create index if not exists profiles_last_seen_at_idx
  on public.profiles (last_seen_at);
