-- Liba Bilancia progression + public frames + Balance Coin exchange
-- Run once in Supabase SQL Editor.

alter table public.profiles
  add column if not exists equipped_frame text not null default 'frame:classic';

create or replace function public.exchange_balance_coins_for_points(p_coins integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_points integer;
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.';
  end if;
  if p_coins is null or p_coins < 10 then
    raise exception 'Exchange at least 10 Balance Coins.';
  end if;
  if mod(p_coins, 10) <> 0 then
    raise exception 'Coin exchanges must be in multiples of 10.';
  end if;
  if p_coins > 10000 then
    raise exception 'The maximum single exchange is 10,000 Balance Coins.';
  end if;

  v_points := p_coins / 10;

  update public.profiles
  set points = coalesce(points, 0) + v_points,
      updated_at = now()
  where id = auth.uid();

  if not found then
    raise exception 'Profile not found.';
  end if;

  return v_points;
end;
$$;

grant execute on function public.exchange_balance_coins_for_points(integer) to authenticated;
