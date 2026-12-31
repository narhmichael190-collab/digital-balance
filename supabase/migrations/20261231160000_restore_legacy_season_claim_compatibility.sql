-- Restore the legacy First Light claim RPC for already-released clients.
-- The wallet-aware client uses claim_season_reward_with_wallet(text); older
-- clients still call claim_season_reward(text). This RPC intentionally remains
-- local-wallet compatible, while record_finale_grant() only creates a server
-- grant for wallet-aware claims.
--
-- This migration follows 20261230235000_retire_legacy_season_reward_rpcs.sql
-- and restores only this specific compatibility endpoint.

do $migration$
begin
  if to_regprocedure('public.claim_season_reward(text)') is not null then
    execute 'revoke all on function public.claim_season_reward(text) from public, anon';
    execute 'grant execute on function public.claim_season_reward(text) to authenticated';
  else
    raise notice 'public.claim_season_reward(text) is absent; compatibility grant skipped';
  end if;
end;
$migration$;
