-- Retire legacy RPCs that bypass the wallet-backed First Light reward flow.
-- The current app uses claim_season_reward_with_wallet and
-- reserve_reward_grants_with_points instead.
revoke all on function public.claim_season_reward(text) from public, anon, authenticated;
revoke all on function public.reserve_reward_grants(uuid) from public, anon, authenticated;
