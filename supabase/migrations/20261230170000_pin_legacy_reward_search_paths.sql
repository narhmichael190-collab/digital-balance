-- Pin SECURITY DEFINER legacy/reward functions to an empty search_path.
-- All referenced relations and auth helpers in these functions are schema-qualified.
-- This prevents object shadowing if the public schema configuration changes later.

alter function public.exchange_balance_coins_for_points(integer, uuid)
  set search_path = '';

alter function public.award_focus_points(integer)
  set search_path = '';
