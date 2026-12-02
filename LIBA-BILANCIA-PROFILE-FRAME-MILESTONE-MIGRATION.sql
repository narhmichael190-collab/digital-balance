-- Liba Bilancia: public profile frame + milestone support
-- Run once in Supabase SQL Editor.

alter table public.profiles
  add column if not exists equipped_frame text not null default 'frame:classic';

update public.profiles
set equipped_frame = 'frame:classic'
where equipped_frame is null;

create index if not exists profiles_equipped_frame_idx
  on public.profiles (equipped_frame);

comment on column public.profiles.equipped_frame is
  'The profile frame currently displayed on this member''s public Liba Bilancia profile.';
