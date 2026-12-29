# Production Migration Reconciliation — 2026-12-29

## Scope and safety

This is a read-only audit and rollout plan. No production schema, data, grants, balances, rewards, or migration history were changed.

Production project: `aetmdiajbxsjbhvgxtva`  
Testing project: `qogmalgpvvrhmxpyplhb`  
Feature branch: `feature/offline-server-wallet`

## Verified production state

The production migration history currently contains 13 entries, ending with:

- `20261225230408 season1_freeze`
- `20261225232226 raise_focus_event_points_limit`
- `20261226152325 season1_wrapped_data`

The freeze and Wrapped features are present under production's existing migration versions. Do not re-apply their repository files just because their filenames use different timestamps.

The following required tables are absent from production:

- `verified_focus_sessions`
- `activity_reward_claims`
- `daily_focus_reward_targets`
- `balance_reward_grants`
- `wallet_accounts`
- `wallet_devices`
- `wallet_ledger`
- `wallet_offline_allowances`
- `wallet_purchase_receipts`

The corresponding activity-reward and wallet RPC families are also absent. Production currently has the older `claim_season_reward` flow, not the server grant-reservation/commit/confirm flow.

Testing contains the verified-focus, activity-reward, Season 1 grant, and wallet schema/function families. Its migration-history versions and some names differ from the repository migration filenames. Therefore Testing's history must not be copied or blindly replayed into production.

## Migration rollout order to prepare

This is a dependency order for a future approved release, not an instruction to apply now.

1. **Season 1 reward grants**
   - Review `20261226000200_season1_reward_grants.sql` against the production Season 1 freeze and Wrapped schema.
   - It creates `balance_reward_grants`, the claim trigger, and reserve/commit/confirm delivery RPCs.
   - Existing pre-migration claims do not fire the new trigger. Do not issue corrections unless account-level non-delivery has been independently confirmed.
   - Keep service-role-only correction/release operations unavailable to clients.

2. **Verified Focus sessions**
   - Review and stage `20261228000000_server_verified_focus_sessions.sql`.
   - Confirm its dependencies against the live production profile, points, season, and offline cutoff schema.
   - The old client-asserted Focus RPC must be retired only in the same release that ships the verified-session client.

3. **Activity reward claims and target snapshots**
   - Apply the reviewed activity reward chain in dependency order:
     - `20261228211110_activity_reward_claims.sql`
     - `20261228214000_activity_reward_claim_retry_semantics.sql`
     - `20261228215000_activity_reward_season_event_time.sql`
     - `20261228230000_daily_focus_reward_target_snapshot.sql`
     - `20261228234500_activity_reward_notification_receipts.sql`
     - `20261229010000_daily_focus_explicit_target_semantics.sql`
   - Recheck each migration's exact prerequisites and resulting grants/RLS before proceeding.

4. **Server wallet**
   - Apply the wallet foundation and dependent functions only after the reward-grant and activity-reward dependencies are present:
     - `20261229030000_server_wallet_foundation.sql`
     - `20261229031000_wallet_state_device_scope.sql`
     - `20261229032000_wallet_online_spend.sql`
     - `20261229033000_wallet_legacy_balance_import.sql`
     - `20261229034000_wallet_activity_reward_credit_sync.sql`
     - `20261229035000_wallet_legacy_import_status.sql`
     - `20261229036000_wallet_offline_credit_sync.sql`
     - `20261229037000_wallet_delivered_reward_grant_sync.sql`
     - `20261229038000_wallet_leaderboard_exchange_debit.sql`
     - `20261229039000_wallet_first_registered_device_import.sql`
     - `20261229040000_wallet_import_waits_for_reward_delivery.sql`
     - `20261229041000_wallet_import_reward_claim_serialization.sql`
     - `20261229123540_wallet_purchase_catalog_validation.sql`
     - `20261229124652_wallet_purchase_receipt_reconciliation.sql`
   - The first registered device remains the only device permitted to import the old local opening balance. The value is client-reported and must remain labelled unverified.
   - Validate all wallet grants, idempotency, purchase receipt scope, offline allowance totals, and cross-device snapshot rules on Testing before any production apply.

5. **Production migration history**
   - Reconcile each repository migration with actual production schema equivalence first.
   - Do not use `supabase db push` or manually insert migration-history rows to make histories look aligned.
   - Use a reviewed, ordered migration application plan with pre/post verification queries and a rollback/recovery plan.

## Security and performance advisor snapshot

### Production

Latest advisor results observed 2026-12-29:

- Security: 6 RLS-enabled tables with no policies (INFO).
- Security: 4 SECURITY DEFINER functions executable by `anon`:
  - `ensure_profile(text)`
  - `handle_new_user()`
  - `set_profile_online_status(boolean)`
  - `sync_offline_focus_points_v2(...)`
- Security: 12 SECURITY DEFINER functions executable by `authenticated` (WARN). These need function-by-function authorization review; authenticated RPC access is intentional for some endpoints, but the advisor warning is not itself proof of a vulnerability.
- Auth leaked-password protection is disabled (WARN).
- Performance: 1 unindexed foreign key, 7 RLS auth-initplan findings, and 2 unused indexes.
- Health advisor returned no findings.

The existing verified-Focus migration chain (`20261228000100_disable_unverified_focus_sync_and_recover_sessions.sql` and `20261228000300_revoke_client_asserted_focus_point_rpcs.sql`) revokes the legacy `sync_offline_focus_points_v2` endpoint from client roles. Apply that only alongside the verified Focus client so the current production app is not broken prematurely.

The other three anonymous EXECUTE grants need a separate hardening migration:
- Revoke `anon`/PUBLIC execution on `ensure_profile(text)`, then grant it to `authenticated` only.
- Revoke `anon`/PUBLIC execution on `set_profile_online_status(boolean)`, then grant it to `authenticated` only.
- Revoke direct API-role execution on trigger-only `handle_new_user()`; the trigger can continue invoking its trigger function.

The function bodies for `ensure_profile` and `set_profile_online_status` check `auth.uid()`, but they should still not be exposed to anonymous callers.

### Testing

Latest advisor results observed 2026-12-29:

- Security: 15 RLS-enabled tables with no policies (INFO), 34 authenticated-callable SECURITY DEFINER functions (WARN), and leaked-password protection disabled (WARN).
- Performance: 2 unindexed foreign keys, 3 RLS auth-initplan findings, and 1 unused index.
- Health advisor returned no findings.

The no-policy tables are intended to be inaccessible through direct client table grants in this architecture, but each must remain checked for RLS enabled and no unintended direct privileges. Wallet-specific grant checks passed earlier; that does not clear the entire project advisor.

## Release gate

Production rollout remains blocked until:

- The full migration dependency chain is reconciled against the live schema.
- Verified Focus and activity reward flows pass authenticated app-level tests.
- The Season 1 grant flow is validated without issuing duplicate or speculative corrections.
- Wallet import, offline spending, restart recovery, and multi-device enrollment pass on Testing.
- Security advisor warnings are reviewed and intentionally remediated or documented.
- Production preflight, backup, and rollback/recovery plans are approved.

No production migration or data operation has been run as part of this audit.


## Read-only audit addendum — 2026-12-29 (later review)

This addendum supersedes earlier approximate Testing migration counts in this document.

### Live migration-history comparison

- Production has **13** migration-history entries.
- Testing has **39** migration-history entries.
- The Testing migration versions differ from repository filenames. Examples:
  - Testing `20261228010521 season1_freeze_baseline` and Production `20261225230408 season1_freeze`.
  - Testing `20261228010529 season1_wrapped_data` and Production `20261226152325 season1_wrapped_data`.
  - Testing `20261228010537 season1_reward_grants` has no Production counterpart.
  - Testing verified Focus, activity reward, and wallet entries use distinct migration versions from the current repository filenames.
- The live Production `seasons`, `season_progress`, `season_results`, `profiles`, and `leaderboard_exchange_receipts` columns needed by the initial migration chain are present. Production Season 1 is `season-01-first-light`, goal 6,000, ending 2026-12-28 23:59:59 UTC with 72 hours of sync grace.
- The nine checked wallet/activity/verified-Focus tables remain absent in Production and present in Testing.

**Required:** produce an explicit equivalence matrix from each repository migration to the live Production schema and Testing-applied version. Do not insert migration-history rows or replay baseline migrations solely to align timestamps.

### Live Production security verification

The current Production advisor reports four anonymous-executable SECURITY DEFINER functions:

- `ensure_profile(text)`
- `handle_new_user()`
- `set_profile_online_status(boolean)`
- `sync_offline_focus_points_v2(text, integer, text, timestamptz)`

The first three should have anonymous/PUBLIC execution revoked; retain authenticated execution only where required. `handle_new_user()` is trigger-only and should not be directly callable by API roles; preserve its trigger operation.

Production also still allows authenticated execution of client-asserted Focus point functions:

- `award_focus_points(integer)`
- `sync_offline_focus_points(text, integer, timestamptz)`
- `sync_offline_focus_points_v2(text, integer, text, timestamptz)`

Revoke these in the same coordinated rollout that ships the verified Focus client and server-session schema. Do not revoke them ahead of the client rollout if that would break the currently deployed app.

The remaining authenticated SECURITY DEFINER warnings include expected application RPCs. Review their authorization and ownership checks individually; do not blanket-revoke authenticated access.

Production currently has 7 RLS auth-initplan performance findings, plus leaked-password protection disabled. Testing has no critical advisor findings; its authenticated SECURITY DEFINER warnings are expected to include its application RPCs and still require function-level review.

### Additional rollout compatibility gate — legacy Season 1 clients

The new client on `feature/offline-server-wallet` bootstraps the server wallet before claiming the Season 1 finale and then synchronizes the server reward grant. However, older deployed clients may still call the existing `claim_season_reward` RPC without the new wallet bootstrap/grant-delivery flow.

Before applying the Season 1 grant trigger in Production, test and explicitly plan for the old-client window: an older client could claim while the new trigger creates an undelivered server grant. Do not assume every user updates immediately. Ensure the cutover cannot duplicate the 5,000-coin finale reward when that account later upgrades and imports its local opening balance.

Pre-migration claims do not fire the new trigger; the manual correction function must remain service-role-only and must not be used without independently confirming non-delivery.

### Current release blockers confirmed

- Production migration equivalence/dependency matrix is not complete.
- Production still exposes the three legacy Focus point-award RPCs to authenticated users; one is also anonymous-executable.
- The three other anonymous-executable functions need hardening.
- Legacy-client compatibility for Season 1 reward grant delivery must be proven.
- Real second-device enrollment is not verified; wallet multi-device behavior is currently code/unit-tested and primary-device tested, not end-to-end verified on a second device.
- Leaked-password protection and performance advisor findings remain open for review.
- No Production changes were made during this review.
