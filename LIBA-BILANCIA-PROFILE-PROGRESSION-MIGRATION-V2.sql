-- Liba Bilancia — public profile progression storage
-- Safe to run more than once.

alter table public.profiles
  add column if not exists equipped_frame text not null default 'frame:classic';

create index if not exists profiles_equipped_frame_idx
  on public.profiles (equipped_frame);

update public.profiles
set equipped_frame = 'frame:classic'
where equipped_frame is null or equipped_frame = '';
