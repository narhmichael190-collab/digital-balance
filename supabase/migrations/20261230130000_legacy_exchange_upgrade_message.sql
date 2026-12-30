-- Keep legacy one-argument exchange calls harmless but return a clear upgrade message.
-- The wrapper always raises before writing; it never generates a fresh exchange receipt.
grant execute on function public.exchange_balance_coins_for_points(integer)
  to authenticated;
