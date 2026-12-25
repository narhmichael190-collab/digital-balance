-- Applied to production on 2026-12-25. Sessions worth more than 120 points were being rejected.
alter table public.offline_focus_point_events
  drop constraint if exists offline_focus_point_events_points_check,
  add constraint offline_focus_point_events_points_check check (points between 1 and 960);
