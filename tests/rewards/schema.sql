-- Stand-in for the parts of Supabase these tests need. Never run against a real project.
create role anon; create role authenticated; create role service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
create schema auth; grant usage on schema auth to anon, authenticated;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true),'')::uuid $$;
create table profiles(id uuid primary key, points int not null default 0, updated_at timestamptz);
create table season_progress(user_id uuid, season_id text, season_points int default 0, reward_claimed bool default false, updated_at timestamptz default now(), primary key(user_id,season_id));
create table offline_focus_point_events(user_id uuid, event_id text, points int, created_at timestamptz default now(), primary key(user_id,event_id));
create table offline_focus_sync_cutoffs(user_id uuid primary key, reset_at timestamptz);
create function uid(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid $$;
create function dev(n int) returns uuid language sql as $$ select ('dddddddd-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid $$;
insert into auth.users select uid(n) from generate_series(1,20) n;
insert into profiles(id,points) select id, 777 from auth.users;
