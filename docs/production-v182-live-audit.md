# Production v1.8.2 rewards and inbox live audit

**Audit date:** 2026-12-31  
**Candidate branch:** `feature/wrapped-polish`  
**Historical source:** `supabase/migrations/20261219_v182_rewards_and_inbox.sql`  
**Source Git blob:** `ccbd545883657c5aab6be6e992d462ffc433ccea`  
**Production project:** `aetmdiajbxsjbhvgxtva` (read-only inspection)  
**Testing project:** `qogmalgpvvrhmxpyplhb` (read-only inspection)

## Result

The historical v1.8.2 migration has no exact Production or Testing migration-ledger entry. Its relevant live effects are nevertheless present in Production, but the live definitions and ACLs have since diverged from the historical source and from Testing. Do not replay this historical bundle.

### Live object comparison

| Object | Production | Testing | Cutover interpretation |
|---|---|---|---|
| `sync_offline_focus_points_v2(text,integer,text,timestamptz)` | Exists; SECURITY DEFINER; clamps client-supplied minutes to 5–480; accepts client-supplied mode/event time; updates profile points and calls `add_season_points`; EXECUTE granted to `anon` and `authenticated` | Exists; SECURITY DEFINER; same client-asserted input model and 5–480 clamp; uses the current season-points helper; no EXECUTE for `anon`, `authenticated`, or PUBLIC | High-priority Production security drift. The candidate final Focus cutover migration explicitly revokes all client-role execution. Apply only with the compatible client rollout. |
| `claim_season_reward(text)` | Exists; SECURITY DEFINER; Season 1 only; 6,000-point threshold; returns 5,000 coins for local-client credit; EXECUTE granted to `authenticated` | Exists with equivalent 6,000/5,000 contract, but its ACL has no client-role EXECUTE | Production retains the legacy client-wallet claim path. The candidate wallet-aware claim is separate; the later candidate retirement migration revokes this legacy RPC. Coordinate with client rollout and reconcile existing claims first. |
| Notification state RPCs | `dismiss_user_notification(uuid)`, `mark_user_notification_read(uuid)`, and `mark_all_user_notifications_read()` exist; each has direct EXECUTE grants to both `anon` and `authenticated` | These RPCs are absent in the inspected Testing catalog | The historical v1.8.2 migration revoked PUBLIC and granted authenticated, but Production's live ACLs still include direct anon grants. The candidate final cutover migration explicitly revokes `PUBLIC, anon` while preserving authenticated execution. |
| `user_notifications` | Table exists, RLS enabled; authenticated SELECT and UPDATE grants only; policies restrict reads and updates to rows where `auth.uid() = user_id` | Table absent | Production table-level access is appropriately scoped in the inspected catalog. This is an environment gap, not a reason to recreate or replay the inbox migration in Testing. |

## Candidate fixes already present

- `20261230120000_finalize_legacy_focus_and_exchange_rpc_revocations.sql` revokes client execution on all three legacy client-asserted Focus award/sync functions and removes direct anon execution from the three notification-state RPCs and online-status setter while preserving authenticated access.
- `20261230235000_retire_legacy_season_reward_rpcs.sql` revokes client execution on `claim_season_reward(text)` and `reserve_reward_grants(uuid)`. It is sequenced after the wallet-aware reward path and compatibility migrations in the candidate migration set.
- `20261230140000_wallet_aware_season_finale_claim.sql` provides the separate authenticated wallet-aware Season 1 claim path.

These are candidate cutover changes only. No Production SQL, permissions, data, migration history, rewards, or deployments were changed during this audit.

## Remaining release gates

1. Reconcile existing Production Season 1 claims before retiring the legacy claim RPC; do not backfill or manually credit accounts from SQL.
2. Apply the Focus, exchange, notification/presence, and season-claim permission changes only in the coordinated client cutover, after confirming the candidate schema dependencies and supported client versions.
3. Recheck the exact live ACLs and wallet-aware RPC availability after the approved cutover.
4. Preserve the migration-history limitation: a missing ledger row means the exact source bytes cannot be proven to have run, even when the resulting live object is present.

## Evidence boundary

This audit used read-only catalog queries for function definitions, SECURITY mode, function configuration, ACLs, the `user_notifications` table ACL/RLS flag, and its policies. It does not establish every historical migration's exact execution provenance or verify uninspected inbox functions, triggers, indexes, or notification delivery behaviour.
