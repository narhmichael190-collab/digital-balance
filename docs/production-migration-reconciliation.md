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


## Coordinated rollout plan — live cross-project verification (2026-12-29)

This section records additional read-only checks against both live projects. It does not authorize or perform Production changes.

### Exact live migration-history state

- Production: 13 entries. The latest are `20261225230408 season1_freeze`, `20261225232226 raise_focus_event_points_limit`, and `20261226152325 season1_wrapped_data`.
- Testing: 39 entries. Its applied names/versions include:
  - Season baseline: `20261228010521 season1_freeze_baseline`, `20261228010529 season1_wrapped_data`, `20261228010537 season1_reward_grants`.
  - Verified Focus: `20261228143530 server_verified_focus_sessions`, `20261228143553 disable_unverified_focus_sync_and_recover_sessions`, `20261228143645 recover_stale_focus_before_new_session`, `20261228143715 revoke_all_client_asserted_focus_point_rpcs`.
  - Activity rewards: `20261228211733 activity_reward_claims`, `20261228211927 activity_reward_claim_retry_semantics`, `20261228212118 activity_reward_season_event_time`, `20261228222700 daily_focus_reward_target_snapshot`, `20261228222936 lock_reward_target_on_first_change`, `20261228223057 activity_reward_notification_receipts`, `20261228223139 backfill_existing_reward_notifications`, `20261228223323 notify_recent_delivered_rewards`, `20261229014156 daily_focus_explicit_target_semantics`.
  - Wallet: `20261229101935 server_wallet_foundation` through `20261229124957 wallet_purchase_receipt_reconciliation`, including additional hardening and compatibility steps.
- These are not interchangeable with repository migration filenames. The release checklist must map each repository file to the exact Testing migration(s) that implement the same change, compare the SQL and resulting schema, and then separately map it to Production's already-applied baseline. Matching names alone is insufficient.
- Testing also contains test-project-only profile RLS/access migrations. Do not promote those automatically.

### Live object and RPC comparison

- Production has the Season 1 baseline, Wrapped tables, offline Focus event/cutoff tables, and legacy Season reward RPC. It does not have verified Focus session, activity reward, reward-grant, or wallet tables.
- Testing has verified Focus sessions, activity reward claims/targets, Season reward grants, and wallet accounts/devices/ledger/allowances/receipts.
- Testing's `record_finale_grant` trigger is installed on `season_progress` and fires when `reward_claimed` changes from false to true.
- Production still exposes authenticated execution of `award_focus_points(integer)`, `sync_offline_focus_points(text, integer, timestamptz)`, and `sync_offline_focus_points_v2(text, integer, text, timestamptz)`. The v2 RPC is also executable by `anon`.
- Testing has revoked both legacy offline-sync RPCs from authenticated clients, but **still allows authenticated execution of `award_focus_points(integer)`**. That direct client-asserted award path must be included in the verified-Focus cutover. Do not assume the existing revoke migration covered it.
- Testing's `wallet_get_state()` no-argument overload is not executable by authenticated clients; the device-argument overload is. Preserve this distinction and verify the app only calls the device-scoped overload.

### Season 1 sync-grace policy discrepancy

The live `add_season_points` function accepts an event timestamp at or before `seasons.ends_at` during the 72-hour grace window. However, Testing's `complete_verified_focus_session` passes `verified_focus_sessions.started_at` as that event timestamp, while setting `completed_at = now()` separately.

Consequently, a verified session that starts before the Season 1 deadline but completes after it can still add Season 1 points during the grace window. The migration comment says sessions must be finished by the deadline, so the current behaviour and stated policy do not match.

**Required before finalization:** explicitly decide whether the policy is:
1. session must have completed by the Season 1 end timestamp, with the 72 hours used only to sync a trusted completion recorded before that timestamp; or
2. a session started by the deadline may complete during the 72-hour grace and still count.

The current implementation behaves closer to option 2 for server-verified sessions. Test both sides of the boundary on Testing and amend the server-side rule and user-facing description to match the approved policy. Never accept a client-supplied completion timestamp as proof. Also test what happens to lifetime points when a completion falls outside the seasonal window.

### Season finale reward compatibility gate

The Testing trigger creates a 5,000-coin server grant for every new Season 1 finale claim, including claims made by older app versions through the existing `claim_season_reward` RPC. Older clients may still add the returned 5,000 coins to their local balance without committing/delivering the server grant. When that account later upgrades, importing the old local balance and delivering the pending server grant could duplicate the finale reward.

Therefore:
- Do not apply the grant trigger to Production until an old-client compatibility design is tested.
- Do not assume all installed clients update before the database.
- Prove how a pre-wallet client claim, a new-client claim, a partially delivered grant, and first-device legacy import reconcile without either losing or duplicating coins.
- Do not run `issue_finale_correction` or release committed grants as a workaround; these are privileged recovery operations and require account-level proof.

### Approved rollout sequence (gated; not yet authorized)

**Gate 0 — Freeze the release candidate**
- Pin the exact client commit and migration source files.
- Produce a file-by-file equivalence matrix: repository migration filename/hash; Testing migration version/name; objects/functions/triggers/grants changed; Production equivalent or absent; prerequisites; verification query; rollback/recovery action.
- Explain all history-only differences. Never use `db push`, hand-edit migration history, or replay a baseline just to align timestamps.

**Gate 1 — Resolve policy and compatibility**
- [x] Season 1 grace policy: verified Focus sessions started by the deadline may complete during the 72-hour sync grace.
- Prove old-client Season finale claim compatibility and first-device wallet import cannot duplicate the 5,000-coin grant.
- Include the missing `award_focus_points(integer)` revoke in the verified-Focus cutover.
- Confirm the new client preserves Wellbeing, Challenges, daily rewards, and leaderboard-exchange earning/debit paths.

**Gate 2 — Security preparation**
- Prepare a narrow hardening migration for anonymous/PUBLIC execution on `ensure_profile(text)`, `set_profile_online_status(boolean)`, and trigger-only `handle_new_user()`; preserve the auth/trigger flows that genuinely need them.
- Coordinate revocation of `award_focus_points` and both client-asserted offline Focus RPCs with the verified-Focus client rollout. Do not revoke them ahead of the compatible client.
- Review each remaining SECURITY DEFINER RPC by caller, ownership check, input validation, search_path, grants, and side effects. No blanket revokes.
- Re-run advisors and explicitly document accepted findings. Leaked-password protection and performance findings remain open; they are not silently waived.

**Gate 3 — Apply schema in dependency order, only after approval**
1. Season grant table/trigger and delivery RPCs, after the legacy-client compatibility gate passes.
2. Verified Focus session schema/functions and the coordinated legacy Focus RPC revokes.
3. Activity reward claims, target snapshots, retry/notification semantics, and their grants.
4. Wallet foundation, device registration, one-time legacy import, offline allowance/credit/spend, activity/Season grant delivery, leaderboard exchange, purchase validation, and receipt reconciliation.
5. Any remaining compatible hardening/index changes after dependency review.

For every migration: capture pre-state; apply one reviewed unit; verify schema, function definitions, triggers, RLS, grants, and advisor output; run authenticated app smoke tests before continuing. The exact order within each group must follow the dependency matrix, not timestamps copied from Testing.

**Gate 4 — Client rollout and verification**
- Ship only the client build that uses verified Focus and server wallet flows.
- Verify sign-in/bootstrap, Focus start/heartbeat/pause/resume/complete, forced close/restart, stale-session recovery, duplicate completion, offline/reconnect, and the Season boundary.
- Verify wallet opening-balance import on the first registered device, offline spend/credit replay, reward delivery retries, purchase receipts, and a real second-device enrollment.
- Verify separate non-Focus earning paths: Wellbeing, Challenges/daily rewards, and leaderboard exchange.
- Reconcile server ledger, wallet balance/version, reward-grant state, and client display. No manual balance edits to make tests pass.

### Rollback and recovery principles

- Before any Production DDL: take/verify a recoverable database backup or provider restore point; export migration history; capture relevant schema/function/grant/RLS definitions; record wallet/reward table row counts (once created) and key invariants.
- Prefer forward-compatible additive schema changes. If a client rollout fails, pause/roll back the client distribution while leaving additive tables/functions in place; do not drop tables or reverse migrations after live data has been written.
- Never re-enable client-asserted Focus award RPCs as a rollback shortcut. Restore service with a verified server-side fix or a compatible client.
- Treat wallet ledger entries and committed reward grants as financial records: no delete/replay/blanket re-credit. Use idempotent recovery paths and account-level reconciliation only.
- Stop the rollout on any mismatch in balances, duplicate grants, unexpected RPC grants, RLS bypass, migration dependency, or unexplained advisor finding. Do not continue to the next migration.
- Production deployment, migration execution, reward issuance/correction, and release remain separate approval gates.

**Current status:** read-only planning only. No Production schema, data, grants, balances, reward claims, or migration history were changed by this review.


### Migration-equivalence discrepancy: Focus revoke

The repository file `20261228000300_revoke_client_asserted_focus_point_rpcs.sql` explicitly revokes `PUBLIC`, `anon`, and `authenticated` execution on all three client-asserted Focus award RPCs, including `award_focus_points(integer)`.

However, the live Testing ACL for `award_focus_points(integer)` is currently `{postgres,service_role,authenticated}`; authenticated execution is still true. The two offline-sync RPCs have no authenticated grant. Therefore the Testing migration-history entry `20261228143715 revoke_all_client_asserted_focus_point_rpcs` is **not proven equivalent** to the current repository migration, despite the similar name. This is a concrete migration/schema drift item, not merely a missing Production migration.

Before calling Testing a valid cutover rehearsal:
- Compare the exact SQL applied under Testing version `20261228143715` with the repository file.
- Identify whether a later grant/recreate restored authenticated execution, or whether the applied SQL differed.
- Correct the Testing ACL through a reviewed migration, then verify the app no longer calls the legacy RPC and all verified Focus rewards still work.
- Carry the same exact revocation into the Production cutover, but only with the compatible client release.

### Provisional source-to-Testing mapping (name-based; not yet SQL-equivalence certified)

| Repository migration | Closest Testing history entry | Status |
|---|---|---|
| `20261226000000_season1_freeze.sql` | `20261228010521 season1_freeze_baseline` | Live schema equivalent appears present; timestamps differ. |
| `20261226000100_season1_wrapped_data.sql` | `20261228010529 season1_wrapped_data` | Tables/functions present; exact SQL equivalence still to certify. |
| `20261226000200_season1_reward_grants.sql` | `20261228010537 season1_reward_grants` | Trigger/grant objects present in Testing; absent in Production. Old-client compatibility unresolved. |
| `20261228000000_server_verified_focus_sessions.sql` | `20261228143530 server_verified_focus_sessions` | Session table and lifecycle RPCs present; exact SQL equivalence still to certify. |
| `20261228000100_disable_unverified_focus_sync_and_recover_sessions.sql` | `20261228143553 disable_unverified_focus_sync_and_recover_sessions` | Offline v2 revoke present; exact SQL equivalence still to certify. |
| `20261228000300_revoke_client_asserted_focus_point_rpcs.sql` | `20261228143715 revoke_all_client_asserted_focus_point_rpcs` | **Mismatch:** Testing still grants authenticated execution on `award_focus_points(integer)`. |
| `20261228211110_activity_reward_claims.sql` | `20261228211733 activity_reward_claims` | Core table/RPC family present; exact SQL equivalence still to certify. |
| `20261228214000_activity_reward_claim_retry_semantics.sql` | `20261228211927 activity_reward_claim_retry_semantics` | Name-based candidate only; compare SQL and resulting constraints/functions. |
| `20261228215000_activity_reward_season_event_time.sql` | `20261228212118 activity_reward_season_event_time` | Name-based candidate only; compare SQL. |
| `20261228230000_daily_focus_reward_target_snapshot.sql` | `20261228222700 daily_focus_reward_target_snapshot` | Snapshot table present; compare SQL. |
| `20261228234500_activity_reward_notification_receipts.sql` | `20261228223057 activity_reward_notification_receipts` | Notification fields/RPCs present; compare SQL. |
| `20261229010000_daily_focus_explicit_target_semantics.sql` | `20261229014156 daily_focus_explicit_target_semantics` | Explicit target column present; compare SQL. |
| `20261229030000_server_wallet_foundation.sql` | `20261229101935 server_wallet_foundation` | Wallet foundation objects present; compare SQL. |
| `20261229031000_wallet_state_device_scope.sql` | `20261229101959 wallet_state_device_scope` | Device-scoped state RPC present; compare SQL and ACL. |
| `20261229032000_wallet_online_spend.sql` | `20261229102359 wallet_online_spend` | Name-based candidate only; compare SQL and ledger invariants. |
| `20261229033000_wallet_legacy_balance_import.sql` | `20261229103620 wallet_legacy_balance_import` | Import columns/RPC present; compare exact one-device rules. |
| `20261229034000_wallet_activity_reward_credit_sync.sql` | `20261229103812 wallet_activity_reward_credit_sync` | Name-based candidate only; compare SQL. |
| `20261229035000_wallet_legacy_import_status.sql` | `20261229104026 wallet_legacy_import_status` | Status RPC present; compare SQL/ACL. |
| `20261229036000_wallet_offline_credit_sync.sql` | `20261229104657 wallet_offline_credit_sync` plus later hardening entries | Not one-to-one; Testing has additional null-validation/challenge variants. |
| `20261229037000_wallet_delivered_reward_grant_sync.sql` | `20261229105407 wallet_delivered_reward_grant_sync` | Name-based candidate only; compare SQL. |
| `20261229038000_wallet_leaderboard_exchange_debit.sql` | `20261229105603 wallet_leaderboard_exchange_debit` | Name-based candidate only; compare SQL. |
| `20261229039000_wallet_first_registered_device_import.sql` | `20261229110430 wallet_first_registered_device_import` | Name-based candidate only; compare SQL. |
| `20261229040000_wallet_import_waits_for_reward_delivery.sql` | `20261229110910 wallet_import_waits_for_reward_delivery` | Name-based candidate only; compare SQL. |
| `20261229041000_wallet_import_reward_claim_serialization.sql` | `20261229111401 wallet_import_reward_claim_serialization` | Trigger present; compare SQL and lock semantics. |
| `20261229123540_wallet_purchase_catalog_validation.sql` | `20261229124047 wallet_purchase_catalog_validation` | Name-based candidate only; compare SQL. |
| `20261229124652_wallet_purchase_receipt_reconciliation.sql` | `20261229124957 wallet_purchase_receipt_reconciliation` | Name-based candidate only; compare SQL. |

This table is a navigation aid, not permission to replay these migrations. The exact equivalence matrix remains incomplete until each SQL file is compared with the actual Testing result and Production's pre-existing schema.


### Root cause found: Testing Focus RPC grant was reintroduced later

The earlier note that the Testing ACL discrepancy might be caused by an incomplete revoke migration is now resolved.

Live Testing migration history and repository SQL show this sequence:

1. Testing `20261228143300 revoke_unused_legacy_focus_point_rpcs` corresponds to repository `20261228000050_revoke_unused_legacy_focus_point_rpcs.sql`. It revokes authenticated execution of `award_focus_points(integer)` and `sync_offline_focus_points(text, integer, timestamptz)`.
2. Testing `20261228143715 revoke_all_client_asserted_focus_point_rpcs` corresponds to repository `20261228000300_revoke_client_asserted_focus_point_rpcs.sql`. It revokes all three legacy RPCs from `PUBLIC`, `anon`, and `authenticated`.
3. Testing later applied `20261229105513 atomic_focus_and_exchange_season_points_v1`. The repository source `20261206152022_atomic_focus_and_exchange_season_points_v1.sql` recreates `award_focus_points(integer)` and explicitly grants it to `authenticated`. The live function body and ACL match that grant: `authenticated_execute = true`.

This explains the current Testing ACL. It is a **migration-order / migration-history drift**: a later atomic exchange migration restored a legacy Focus award RPC after the verified-Focus revoke. The Testing migration history uses a later version for this migration than the repository filename, so its version mapping must be explicit.

Current client source review:
- `src/lib/supabase.ts` calls `complete_verified_focus_session` for verified Focus completion and the current exchange RPC for leaderboard exchange.
- `src/App.tsx` calls `completeVerifiedFocusSession`; no reference to `award_focus_points` was found in either current file.
- The old `award_focus_points` implementation is still present in the historical atomic Focus/exchange migration because it was originally bundled with exchange logic.

**Required correction to rollout plan:**
- Do not simply replay the old atomic Focus/exchange migration in Production as part of the wallet exchange rollout.
- Split or supersede it with a migration that preserves the intended exchange function while ensuring `award_focus_points(integer)` remains revoked from `PUBLIC`, `anon`, and `authenticated`.
- Ensure this final revoke is ordered after every migration that might recreate the old function.
- In Testing, apply the corrected follow-up migration and verify the final ACL, then run verified Focus completion and leaderboard exchange through the current app. Confirm Focus points are awarded exactly once and exchange still works.
- In Production, coordinate the final revoke with the verified-Focus client rollout; never revoke early while an older released client might still depend on the legacy RPC.

This resolves the cause of the Testing permission discrepancy, but does not authorize a Production change. No database state was modified.


### Additional legacy leaderboard-exchange overload found in both projects

A read-only signature/ACL inspection found two authenticated overloads in **both Production and Testing**:

- `exchange_balance_coins_for_points(integer, uuid)`: idempotent when the caller reuses the same exchange UUID. The current app uses this two-argument form and retries with the same ID.
- `exchange_balance_coins_for_points(integer)`: wrapper that calls the two-argument form with a newly generated UUID on every invocation.

The one-argument overload is SECURITY DEFINER and executable by authenticated users in both projects. Because it generates a fresh receipt ID on every call, repeated invocations are not idempotent. The current app source does not use it, but older client compatibility must be checked before wallet rollout. Once the wallet debit trigger is installed, each newly inserted receipt can also debit an imported server wallet; repeated one-argument calls can therefore create repeated wallet debits.

Required before wallet cutover:
- Confirm whether any supported released client still calls the one-argument overload.
- If no longer needed, revoke it as part of the coordinated compatibility cutover; if it must remain for a transition window, replace it with a safely idempotent compatibility contract rather than generating a fresh ID per retry.
- Test the two-argument current-client flow, including same-ID retry, and verify exactly one leaderboard receipt and one wallet ledger debit.
- Test the chosen old-client compatibility behaviour before installing the wallet receipt trigger in Production.

This is an additional wallet rollout blocker. No database state was changed.


### Production anonymous-function hardening: call-path verification

A fresh read-only Production ACL/function inspection confirms the following SECURITY DEFINER functions are directly executable by `anon` (and authenticated):

- `ensure_profile(text)`: function checks `auth.uid()` and raises when absent. No reference was found in the current `src/lib/supabase.ts` or `src/App.tsx` client path during this review. Preserve authenticated access only if a supported released client still needs it; revoke `PUBLIC` and `anon` after compatibility review.
- `set_profile_online_status(boolean)`: current client explicitly calls this RPC from `setProfileOnlineStatus`. Preserve authenticated execution; revoke `PUBLIC` and `anon`.
- `handle_new_user()`: trigger function attached to `auth.users` via trigger `on_auth_user_created`. Keep the trigger intact; revoke direct `PUBLIC`/`anon`/`authenticated` API execution. Validate that new-user signup still creates a profile after the privilege change in Testing first.

The trigger is on `auth.users`, not a `public` table; the trigger lookup must include non-public schemas.

Testing did not return these three functions in its `public` schema, so this hardening is specifically a Production baseline issue. Do not blindly apply a migration that assumes all three functions exist in every project; make the migration explicit and fail-safe, and verify Production function signatures before scheduling it.

The previously identified anonymous-executable `sync_offline_focus_points_v2` is a separate legacy Focus RPC. Its revocation belongs in the verified-Focus cutover, not in an early standalone hardening change that could break currently deployed clients.


### Season 1 grace-window boundary verified against live Testing config

A read-only boundary evaluation on Testing at `2026-12-29 16:09 UTC` confirmed:

- `ends_at = 2026-12-28 23:59:59 UTC`.
- `sync_grace = 72 hours`.
- Grace cutoff is `2026-12-31 23:59:59 UTC`.
- The grace window is currently open.
- The `add_season_points` predicate accepts an event timestamp at/before `ends_at` and rejects a timestamp after `ends_at` once the season has ended.

The important distinction is the timestamp supplied by the caller:
- Legacy offline Focus sync supplies the event's `p_created_at`.
- Verified Focus completion supplies `verified_focus_sessions.started_at`, not `completed_at`.

Therefore a verified Focus session started before the season deadline and completed during the grace window is accepted for Season 1, even though the freeze migration comment says sessions must be finished by the deadline. A session started after the deadline is not accepted for Season 1. The completion RPC separately adds lifetime leaderboard points before calling the Season helper, so a completion outside the Season 1 window still advances lifetime points while not advancing Season 1 points.

The product owner approved Option 2: verified Focus sessions started at or before `ends_at` may complete during the 72-hour sync grace and still earn Season 1 points. Sessions started after `ends_at` do not earn Season 1 points. The current server behaviour matches this policy because `complete_verified_focus_session` passes the server-recorded `started_at` to `add_season_points`. Lifetime points are awarded separately for otherwise-valid completed sessions. The migration comment and Season page explanation have been updated to state this rule. Do not use client-supplied timestamps to prove session start or completion.


### Season 1 grace policy decision — approved by product owner (2026-12-29)

**Decision: Option 2.** A verified Focus session that starts at or before the Season 1 deadline may complete during the 72-hour sync grace period and still earn Season 1 points. Sessions started after the Season 1 deadline do not earn Season 1 points. Lifetime leaderboard points continue to be awarded for otherwise-valid completed sessions regardless of the Season 1 window.

The server already behaves this way because verified Focus completion passes the server-recorded `started_at` timestamp to `add_season_points`; this decision confirms the intended product policy rather than changing database behaviour.

Required follow-up:
- Update the Season 1 freeze migration comment and user-facing explanation so they explicitly say **started by the deadline; may complete during the 72-hour sync grace**.
- Add/retain Testing boundary cases: started just before deadline + completed within grace = Season 1 points; started just after deadline = no Season 1 points; completion after grace cutoff = no Season 1 points. Confirm lifetime points remain correct in each valid completion case.
- Keep server-generated start/completion records authoritative; never accept a client-provided timestamp as proof.
- No Production changes are authorized by this policy decision.


The committed regression script `supabase/tests/season1_grace_policy.sql` was executed against the **Digital Balance Testing** project in a transaction that was rolled back. It completed without SQL errors. It checks the three timestamp cases (pre-deadline start during grace, post-deadline start during grace, and completion after the grace cutoff), confirms the verified completion RPC uses server-recorded `started_at`, confirms the lifetime profile-points update remains separate and occurs before the Season-only award check, and verifies the server grace predicate. This is a policy/function-wiring regression check; it does not simulate a full Focus session lifecycle or alter Testing data.


## Follow-up fix — legacy RPC hardening on Testing (2026-12-30)

Two follow-up migrations were added to `feature/offline-server-wallet` and applied to **Digital Balance Testing only**:

- `20261230120000_finalize_legacy_focus_and_exchange_rpc_revocations.sql`
- `20261230130000_legacy_exchange_upgrade_message.sql`

The first migration runs after the historical atomic exchange migration that re-created `award_focus_points(integer)`. It revokes client execution from:
- `award_focus_points(integer)`
- `sync_offline_focus_points(text, integer, timestamptz)`
- `sync_offline_focus_points_v2(text, integer, text, timestamptz)`

It also replaces the unsafe one-argument `exchange_balance_coins_for_points(integer)` wrapper with a no-write function that raises an explicit app-upgrade error rather than generating a new exchange receipt ID. The second migration grants that harmless wrapper to authenticated users solely so older clients receive the clear error; it does not grant the two-argument exchange overload any new privileges.

### Post-apply Testing ACL verification

Read-only ACL verification after both migrations confirmed:

| RPC | anon EXECUTE | authenticated EXECUTE |
|---|---:|---:|
| `award_focus_points(integer)` | false | false |
| `sync_offline_focus_points(text, integer, timestamptz)` | false | false |
| `sync_offline_focus_points_v2(text, integer, text, timestamptz)` | false | false |
| `exchange_balance_coins_for_points(integer)` | false | true (no-write upgrade error only) |
| `exchange_balance_coins_for_points(integer, uuid)` | false | true |

The current client source calls only the two-argument exchange overload and retries with the same UUID. It does not call the legacy Focus award RPC.

### Remaining gates

- Production remains unchanged. Apply the equivalent final Focus revokes only in a coordinated verified-Focus client cutover.
- Production has one pre-existing Season 1 finale claim and no grant/wallet schema. Do not backfill or issue the 5,000-coin grant automatically: whether the legacy client already delivered those coins must be reconciled before a grant is issued.
- The new Testing migration chain has been applied, but the latest Windows CI run for the final commit was still in progress at the time of this note. CI status must be checked before treating the source branch as verified.
- The old-client one-argument exchange path now fails safely with an upgrade message; older clients must update to exchange again. The current two-argument path remains authorized and unchanged.

No Production schema, data, grants, balances, reward claims, or migration history were changed.


## Season finale old-client compatibility correction — 2026-12-30

The shared claim-RPC issue has been corrected in the feature branch and Testing:

- `claim_season_reward(text)` remains the legacy contract. It marks the reward claimed and returns 5,000 coins for the old client to add to its local wallet. It does **not** set the wallet-grant flag, so the finale trigger does not create a second server grant.
- New clients now call `claim_season_reward_with_wallet(text)`. This wallet-aware RPC performs the same eligibility/one-time claim checks, sets a transaction-local flag, and updates `season_progress`. The finale trigger creates the 5,000-coin server grant only for this new flow.
- The trigger's grant insertion is now conditional on that transaction-local flag. This prevents a legacy client's local 5,000-coin credit from being replayed as a second server grant during later wallet bootstrap.
- Testing now includes both RPC signatures. The current feature-branch client has been changed to use only the wallet-aware RPC.

Repository migration files added:
- `20261230140000_wallet_aware_season_finale_claim.sql`
- `20261230150000_restore_legacy_season_claim_for_compatibility.sql`

These were applied to Testing only. The pre-existing Production finale claim remains a separate account-level reconciliation case; no grant or correction was issued there. Before Production cutover, validate the old-client/new-client claim paths and first-device import against a production-equivalent clone or controlled synthetic account, with transaction rollback and no real account credits.

The latest branch CI run must be checked after the final source commit; do not treat earlier in-progress/cancelled runs as passing.


## Current release audit refresh — 2026-12-31

This section supersedes the earlier statements that the final-branch CI was still running. It records a fresh read-only migration-history snapshot and the final CI result. It does not authorize or perform any Production change.

### Current source and CI state

- Audited branch: `feature/wrapped-polish`
- Audited commit: `1fad33919b77e58259e87dba1cc85db499c3528c`
- Wallet Branch Verification: run `52870893219` — **completed / success**.
- Verify Liba Bilancia: run `52870893173` — **completed / success**.
- Both workflows ran against the audited commit. The successful workflow conclusions include their configured frontend build and Rust test jobs.
- This is CI verification, not a new local Windows runtime test. Previously passed Focus and Wrapped runtime tests were not repeated.

### Fresh live migration-history snapshot

The Supabase migration-history API was queried again on 2026-12-31:

**Production — 13 entries**

```text
20261204000000 secure_leaderboard_exchange
20261205000000 server_backed_user_inbox
20261205160513 idempotent_offline_focus_and_season_goal
20261205162524 offline_focus_reset_cutoff
20261205163438 secure_score_rpc_and_season_goal
20261206152022 atomic_focus_and_exchange_season_points_v1
20261207190947 add_leaderboard_online_visibility
20261207194256 notification_presence_rpc_v2
20261208061728 harden_online_status_rpc
20261221025618 profile_verification_badge_v1
20261225230408 season1_freeze
20261225232226 raise_focus_event_points_limit
20261226152325 season1_wrapped_data
```

**Testing — 57 entries**

Testing contains the previously recorded Season 1 baseline, verified Focus, activity-reward, wallet, and compatibility chains, plus the later Focus resume, Second Light, dual-currency transition gift, multi-season Wrapped archive, season-scoped summaries, Challenge/Wellbeing scoring and award-status, legacy reward retirement, and persisted activity-award-status entries. Its applied versions differ from repository filenames in multiple cases. The two Testing-only profile RLS/access entries are not candidates for automatic Production promotion.

The history API proves which version/name pairs are recorded; it does not prove SQL equivalence. Do not insert migration-history rows or infer equivalence from a similar name.

### Current Production schema gap

The previous read-only object audit found these nine required tables absent from Production:

- `verified_focus_sessions`
- `activity_reward_claims`
- `daily_focus_reward_targets`
- `balance_reward_grants`
- `wallet_accounts`
- `wallet_devices`
- `wallet_ledger`
- `wallet_offline_allowances`
- `wallet_purchase_receipts`

These objects are present in Testing. The 13-entry Production migration history also does not include the verified Focus, activity-reward, or server-wallet migration chains. Production therefore remains incompatible with the current server-verified Focus / server-wallet client until the missing schema and RPC dependencies are safely reconciled and deployed.

### Equivalence matrix — current confidence labels

The provisional table above remains the source-to-Testing navigation map. For release planning, interpret its statuses as follows:

| Area | Production state | Testing state | Release classification |
|---|---|---|---|
| Original leaderboard, inbox, offline Focus cutoff, presence, profile badge | Existing baseline migration history | Existing baseline plus later changes | Baseline exists; verify definitions/grants before replay or modification |
| Season 1 freeze and Wrapped baseline | Existing under Production-specific versions | Present under Testing-specific versions | Existing baseline; do not replay by filename |
| Season 1 server reward grants | Required grant schema absent | Present; wallet-aware and legacy claim compatibility follow-ups recorded | Missing in Production; old-client and existing-claim reconciliation gate remains |
| Server-verified Focus sessions and recovery | Required session table/RPC family absent | Present, with later resume and legacy RPC revocation follow-ups | Missing in Production; coordinated client/server cutover required |
| Activity reward claims and daily target snapshots | Required tables/RPC family absent | Present, with retry, notification, target semantics and award-status follow-ups | Missing in Production; dependency and ACL review required |
| Server wallet and purchase receipts | All nine listed wallet/activity/Focus tables absent in Production | Wallet foundation, device scope, import, spend, credit, exchange, and purchase chain present | Missing in Production; do not replay until old-client compatibility and ledger invariants are proven |
| Second Light, dual-currency transition gift, multi-season Wrapped, Challenge/Wellbeing season scoring | Not established by Production's recorded migration history | Present in Testing history | Testing-only/current feature functionality; Production deployment plan still required |
| Anonymous-function hardening and legacy RPC retirement | Production-specific ACL issues remain from prior audit | Follow-up hardening/revocation entries applied in Testing | Prepare narrowly scoped Production changes; coordinate legacy client compatibility |

**Important limitation:** this is an exact live history snapshot and a verified object-presence gap assessment, but it is not yet a byte-for-byte or function-definition equivalence certification for every migration. The repository does not contain the SQL text originally applied under every Testing/Production migration-history version. A safe final matrix must compare each current repository migration with the resulting live object definitions, constraints, triggers, RLS policies and grants, and record where an applied historical version is a composite of multiple repository files. Where the original applied SQL cannot be recovered, classify the mapping as *resulting-schema equivalent*, *partially equivalent*, or *unverified*—never claim exact source equivalence.

### Release decision

**Production release remains blocked.** CI is green, but Production still lacks the server-verified Focus, activity-reward, reward-grant and wallet schema. The remaining gates include migration dependency reconciliation, production-specific ACL hardening, old-client compatibility, account-level handling of the pre-existing Season 1 finale claim, and a controlled wallet/Focus cutover plan.

No Production schema, data, grants, balances, reward claims, migration history, season dates, or rewards were changed during this refresh.


## Object-by-object live comparison — 2026-12-31

This section supersedes the earlier nine-table count in this document. It is based on fresh read-only catalog queries against Production and Testing, compared with the current migration source files on `feature/wrapped-polish`. No DDL or data changes were made.

### 1. Tables and columns

The live catalog query found **6 relevant tables in Production** and **18 in Testing**. The 12 relevant tables present in Testing but absent in Production are:

| Object | Owning migration family | Production | Testing | Result |
|---|---|---:|---:|---|
| `verified_focus_sessions` | Server-verified Focus | Absent | Present | Missing prerequisite for current Focus lifecycle RPCs |
| `activity_reward_claims` | Activity reward claims | Absent | Present | Missing; current reward claim RPC cannot operate |
| `daily_focus_reward_targets` | Daily target snapshot | Absent | Present | Missing; current daily-target semantics unavailable |
| `balance_reward_grants` | Season reward grants | Absent | Present | Missing; server reward delivery unavailable |
| `wallet_accounts` | Wallet foundation | Absent | Present | Missing |
| `wallet_devices` | Wallet foundation | Absent | Present | Missing |
| `wallet_offline_allowances` | Wallet foundation | Absent | Present | Missing |
| `wallet_ledger` | Wallet foundation | Absent | Present | Missing; no server-authoritative coin ledger |
| `wallet_purchase_receipts` | Purchase validation/reconciliation | Absent | Present | Missing |
| `challenge_point_claims` | Challenge/Wellbeing scoring | Absent | Present | Missing |
| `season_reward_points_ledger` | Dual-currency season gifts | Absent | Present | Missing |
| `wellbeing_point_sessions` | Server-verified Wellbeing | Absent | Present | Missing |

The common Season 1 baseline tables `seasons`, `season_progress`, `season_results`, and `season_device_summaries` have matching observed column names, types, nullability and defaults in the inspected catalog output. This is column-level equivalence only; it does not certify constraints, indexes, triggers, function bodies or every policy.

A further shared-table difference was found:
- Testing `profiles` has `daily_focus_target_minutes integer NOT NULL DEFAULT 60`.
- Production `profiles` does **not** have that column.
- The current activity-reward settings/target migrations depend on this field. Production must receive a reviewed, data-safe schema change before those RPCs can be deployed.

### 2. Function signatures and client permissions

The inspected function catalog shows the following current-client functions in Testing but not Production:

- Verified Focus lifecycle: `start_verified_focus_session`, `heartbeat_verified_focus_session`, `pause_verified_focus_session`, `resume_verified_focus_session`, `resume_verified_focus_session_with_time`, `complete_verified_focus_session`, `cancel_verified_focus_session`.
- Wellbeing lifecycle: `start_wellbeing_point_session`, `pause_wellbeing_point_session`, `resume_wellbeing_point_session`, `complete_wellbeing_point_session`, `cancel_wellbeing_point_session`.
- Reward claims/delivery: `claim_activity_reward`, `claim_challenge_points`, activity reward reservation/commit/confirmation/notification RPCs, and wallet-aware season finale claim.
- Wallet: device registration, wallet state, legacy import, online spend, offline spend/credit, allowance reservation, purchase inventory, and delivered reward synchronization.
- Multi-season Wrapped: `list_season_wrapped_archive()`, `get_season_wrapped(text)`, and `mark_season_wrapped_seen(text)`.
- Season summary: Testing has both the legacy `submit_season_summary(uuid,jsonb,integer)` and the season-scoped `submit_season_summary(text,uuid,jsonb,integer)`; Production has only the legacy signature.
- Wrapped retrieval: Testing has both `get_season_wrapped()` and `get_season_wrapped(text)`; Production has only the no-argument form.
- Wrapped seen marker: Testing has both `mark_season_wrapped_seen()` and `mark_season_wrapped_seen(text)`; Production has only the no-argument form.

The four shared Season baseline tables do not make Production compatible with the current Wrapped client: the archive and season-scoped RPC overloads are missing.

### 3. Legacy Focus RPC ACL mismatch — confirmed directly

The live function ACLs and definitions were compared in both projects:

| RPC | Production | Testing |
|---|---|---|
| `award_focus_points(integer)` | `authenticated` can execute | Client roles revoked |
| `sync_offline_focus_points(text,integer,timestamptz)` | `authenticated` can execute | Client roles revoked |
| `sync_offline_focus_points_v2(text,integer,text,timestamptz)` | `anon` and `authenticated` can execute | Client roles revoked |

The inspected `award_focus_points` and offline-v2 function bodies are materially the same in both projects; the critical difference is the Testing revocation state. Production still permits client-asserted point awards and anonymous execution of the v2 offline sync RPC. This is a high-priority security/cutover blocker.

The current repository includes multiple revoke migrations because later historical migrations recreated or re-granted legacy Focus functions. Production remediation must apply the **final** revoke after any migration that can recreate those functions, and only in a coordinated compatible-client cutover. Do not apply an early revoke in isolation.

### 4. Legacy exchange compatibility mismatch — confirmed

The one-argument overload `exchange_balance_coins_for_points(integer)` differs:

- Production implementation creates a fresh UUID and delegates to the two-argument exchange RPC. Repeated calls are not idempotent.
- Testing implementation raises the explicit app-upgrade error and performs no exchange.
- Testing grants authenticated execution only so old clients receive the safe upgrade error.
- Production still has the unsafe implementation and must not receive the wallet debit trigger until compatibility has been resolved.

The current two-argument overload `exchange_balance_coins_for_points(integer,uuid)` exists and is executable by authenticated users in both projects. The current app uses this ID-bearing overload. Keep the one-argument wrapper replacement and the wallet debit trigger in the same reviewed compatibility plan; do not install the trigger against Production's current wrapper.

### 5. Season finale claim compatibility

Both projects expose the legacy `claim_season_reward(text)` contract, which marks the First Light milestone claimed and returns 5,000 coins for the legacy client to add locally. Testing additionally exposes `claim_season_reward_with_wallet(text)`, which is absent from Production and uses the server grant path.

Testing has the `record_finale_grant` trigger on `season_progress`; Production has only the existing `first_light_finale_goal_guard` trigger. Testing also has wallet-import serialization triggers on activity reward claims and season reward grants. Production has none of those because the grant/reward/wallet tables are absent.

Production already has a pre-existing First Light claim for an account. It must be reconciled at account level before any server grant migration is applied. Never backfill a grant automatically or manually credit the wallet to compensate.

### 6. Season and policy observations

- The inspected columns for `seasons`, `season_progress`, `season_results`, and `season_device_summaries` match between the projects.
- Both projects have authenticated SELECT access to seasons and own season progress. The policy names and expression formatting differ, but the observed predicates are semantically equivalent for those two read paths.
- Production has `first_light_finale_goal_guard` on season progress; Testing has that goal guard plus the finale-grant trigger.
- Testing has RLS policies for own reward-grant reads; Production has no grant table or corresponding policy.
- This inspection did not certify every index, check constraint, foreign key, RLS policy, trigger function body, or every function definition. Those remain per-migration verification items.

### 7. Revised release matrix

| Capability | Production live state | Testing live state | Confidence |
|---|---|---|---|
| Season 1 core tables | Present; inspected columns match | Present | Column-level equivalent; deeper constraint/index review remains |
| Season 1 freeze / Wrapped baseline RPCs | Legacy/no-arg signatures only | Legacy plus season-scoped archive signatures | Not client-equivalent |
| Server Focus lifecycle | Required session table and RPCs absent | Present | Missing in Production |
| Legacy Focus award hardening | Client-executable award/sync RPCs remain; v2 includes anon | All three legacy client paths revoked | Confirmed ACL mismatch |
| Activity reward claims | Table, target table and claim/delivery RPCs absent | Present | Missing in Production |
| Season reward grants | Grant table and wallet-aware claim absent | Present | Missing in Production; existing claim reconciliation required |
| Server wallet | Wallet tables and RPC family absent | Present | Missing in Production |
| Leaderboard exchange | Two-arg current overload plus unsafe one-arg wrapper | Two-arg current overload plus no-write upgrade wrapper | Confirmed compatibility mismatch |
| Challenge/Wellbeing points | Claim/session tables and lifecycle RPCs absent | Present | Missing in Production |
| Multi-season Wrapped | Archive and season-scoped overloads absent | Present | Missing in Production |

### 8. Revised safe deployment dependency order

This is a planning order, not permission to execute it:

1. **Preflight and baseline:** backup/restore point, export migration history, compare all existing Season 1 and profile objects, confirm no unexpected Production dependencies.
2. **Season grant compatibility:** reconcile the existing 5,000-coin First Light claim and old/new claim contracts before adding grant-trigger behaviour.
3. **Verified Focus cutover:** create server session schema and lifecycle RPCs; migrate the client; then revoke all legacy Focus point-award/offline-sync RPCs in the same coordinated release window.
4. **Activity rewards and target snapshots:** add the missing profile target column safely, then claim/retry/notification tables and RPCs; verify the 404-sensitive reward claim endpoint and all non-Focus earning paths.
5. **Wallet foundation and delivery:** wallet account/device/ledger/allowance schema; one-device legacy import; reward delivery serialization and sync; verify idempotency before enabling spend.
6. **Exchange and purchase receipts:** replace the unsafe one-argument exchange wrapper with the no-write upgrade response, preserve the two-argument current flow, then install wallet debit and purchase receipt validation/reconciliation.
7. **Season and Wrapped extensions:** dual-currency gift ledger/status, multi-season archive and scoped summary RPCs, Second Light scoring, Challenge/Wellbeing season awards and recovery. Keep actual season activation/date changes behind their separate product approval.

For each step, verify exact table columns, constraints, indexes, triggers, RLS policies, function bodies, SECURITY DEFINER search paths, and EXECUTE ACLs before proceeding. Use synthetic accounts and rollback-safe tests; do not use real account credits to prove a path.

### Conclusion

The object comparison now establishes the main Production incompatibilities: **12 missing tables, one missing profile target column, missing current Focus/Wellbeing/reward/wallet/season-archive RPC families, client-executable legacy Focus RPCs, and an unsafe one-argument exchange wrapper**. The Season 1 baseline columns are present, but that is not enough to support the current client.

Production remains unchanged and release remains blocked. This section is a read-only reconciliation record, not an execution authorization.


## Production cutover runbook — draft, approval required

**Status: planning only. Do not execute this section without a separately approved production change window.** The sequence below is deliberately staged so that the legacy-client compatibility decisions are made before any wallet debit or legacy Focus revocation is enabled.

### A. Pre-change evidence package

Before the first Production DDL:

1. Freeze the candidate application commit and record its exact SHA; do not deploy a moving branch.
2. Export the complete Production migration history and take a provider-supported recoverable backup/PITR checkpoint. Confirm the restore procedure and responsible operator.
3. Save pre-change snapshots of:
   - all affected table definitions, constraints, indexes, triggers and trigger-function definitions;
   - RLS enabled/forced flags and every policy expression;
   - every affected RPC signature, full definition, owner, SECURITY DEFINER/search_path and EXECUTE ACL;
   - row counts and aggregate balances for affected wallet/reward/season tables (where those tables already exist);
   - existing Season 1 claim state and any legacy local-balance compatibility evidence.
4. Compare the live snapshot with the exact SQL files and the target Testing project. Record every difference and the approved resolution. Do not repair migration history by inserting version rows.
5. Confirm the application rollout strategy can prevent incompatible old clients from using newly revoked or repurposed RPCs. If that cannot be guaranteed, stop.

**Go/no-go:** no change window unless a restorable backup is confirmed, the exact migration bundle is frozen, and the legacy-client strategy is approved.

### B. Migration bundle and dependency order

The following is the source-level dependency order. It is not a command list to blindly replay: several migrations are historical revisions of the same RPC and some production-specific objects already exist. The operator must calculate the *net final state* and omit superseded intermediate definitions only after reviewing their effects.

| Stage | Source migrations / object family | Prerequisites and checks | Gate |
|---|---|---|---|
| 0. Baseline reconciliation | Production-specific Season 1 freeze and Wrapped baseline; compare `20261225230408` / `20261226152325` history with current `season1_freeze` and `season1_wrapped_data` source | Existing tables, columns, indexes, constraints, goal guard, summary functions, RLS and grants; do not replay an equivalent migration just because the version differs | Stop on any unexplained drift |
| 1. Reward grant foundation | `20261226000200_season1_reward_grants.sql` | Requires existing Season 1 freeze and Wrapped objects; review its draft status, all grant lifecycle RPCs, service-role correction path, RLS and idempotency constraints | Do not proceed until the existing 5,000-coin claim is reconciled account-by-account |
| 2. Verified Focus schema | `20261228000000_server_verified_focus_sessions.sql` | Create and validate session table, indexes, constraints, RLS and server-timed start/heartbeat/pause/resume/complete/cancel RPCs | Keep legacy Focus RPCs available only during an explicitly managed compatibility window |
| 3. Verified Focus final definitions | `20261228000100_disable_unverified_focus_sync_and_recover_sessions.sql`, `20261228000200_recover_stale_focus_before_new_session.sql`, later resume-time migrations | Apply the final session-resume/start definitions, including authoritative remaining-time return; validate paused, stale and restart recovery semantics in Testing | No client cutover until the final RPC signatures match the candidate app |
| 4. Activity reward schema and RPCs | `20261228211110_activity_reward_claims.sql`, `20261228214000_activity_reward_claim_retry_semantics.sql`, `20261228215000_activity_reward_season_event_time.sql` | Add `profiles.daily_focus_target_minutes` and `timezone_name` with safe defaults; create claims and notification dependencies; preserve existing profile rows; validate retry idempotency and event-time season attribution | Confirm the production 404 RPC is resolved and existing daily/weekly claims are not duplicated |
| 5. Daily target snapshot | `20261228230000_daily_focus_reward_target_snapshot.sql`, `20261228233000_lock_reward_target_on_first_change.sql`, plus later target semantics migration | Create snapshot table and final target-lock semantics; check time zones, date boundaries, existing preferences and RLS | No retroactive target reset or unexpected eligibility changes |
| 6. Wallet foundation | `20261229030000_server_wallet_foundation.sql`, `20261229031000_wallet_state_device_scope.sql`, `20261229032000_wallet_online_spend.sql` | Create account/device/ledger/allowance tables and RPCs; confirm non-negative balance, append-only ledger, per-device escrow and idempotency; inspect every SECURITY DEFINER ACL | Do not enable coin spending or wallet-backed reward delivery yet |
| 7. Legacy balance import and reward sync | `20261229033000_wallet_legacy_balance_import.sql`, `20261229034000_wallet_activity_reward_credit_sync.sql`, subsequent import serialization/status migrations | One registered device imports the local balance once; reconcile amount/provenance and serialize import against outstanding reward delivery; exclude pre-import claims from a second credit | No mass import or automatic balance correction; verify with synthetic accounts first |
| 8. Wallet reward delivery | Reward-grant reserve/commit/confirm and activity-reward delivery retry/notification migrations; wallet delivery-status migrations | Confirm reserve → commit → local durable delivery → confirm flow, lease expiry, retries and duplicate protection; validate all failure windows | Stop if any retry can duplicate a coin credit or strand an unspendable grant |
| 9. Exchange compatibility and debit | `20261229038000_wallet_leaderboard_exchange_debit.sql`, `20261230130000_legacy_exchange_upgrade_message.sql` | Replace one-argument legacy wrapper with no-write upgrade response; retain the idempotent two-argument RPC; only then install debit trigger; verify receipt-to-ledger uniqueness and offline escrow preservation | Never install wallet debit while the old one-argument wrapper can create a new exchange receipt |
| 10. Season finale wallet compatibility | `20261230140000_wallet_aware_season_finale_claim.sql`, `20261230150000_restore_legacy_season_claim_for_compatibility.sql`, plus grant-delivery status migrations | Preserve old local-credit contract for already-released clients while new wallet-aware RPC creates exactly one grant; reconcile existing claimed accounts before enabling trigger | No duplicate 5,000-coin award and no silent loss of an already-earned claim |
| 11. Final Focus security cutover | `20261228000050_revoke_unused_legacy_focus_point_rpcs.sql`, `20261228000300_revoke_client_asserted_focus_point_rpcs.sql`, `20261230103628_revoke_legacy_focus_award_rpc.sql`, `20261230235000_retire_legacy_season_reward_rpcs.sql` as applicable | Review all later migrations that recreate/re-grant the same signatures; apply the final revoke only after current client rollout and server RPC health are confirmed | Verify `anon`, `authenticated`, and `public` cannot execute client-asserted Focus award/sync paths |
| 12. Season 2, Wrapped, Challenge and Wellbeing extensions | Second Light activation/scoring, `20261230213000_multi_season_wrapped_archive.sql`, `20261230214500_season_scoped_wrapped_summaries.sql`, Challenge/Wellbeing point-session and award-status migrations | Require all wallet, grant, verified Focus, and activity-reward dependencies first; validate archive overloads, season-scoped summary submission, event-time attribution, Wellbeing recovery and challenge claim idempotency | Keep real season dates/activation separate; never activate a season early as part of schema deployment |

### C. Mandatory verification after each stage

Run read-only checks immediately after each migration group, using the approved expected schema snapshot:

- Migration history: exact applied versions; no guessed or manually inserted history entries.
- Tables: columns, types, defaults, nullability, PK/FK/check/unique constraints and indexes.
- Security: RLS state, policies, grants, function owner, SECURITY DEFINER and fixed search_path.
- RPCs: exact signatures and return shapes expected by the frozen app commit; no stale overload that can bypass the new path.
- Triggers: exactly one intended trigger per event; no duplicate wallet debit, grant, or award trigger.
- Data: before/after counts and aggregates; no unexpected changes to profile points, season progress, existing reward claims, local-wallet import markers or ledger balances.
- Runtime: synthetic Testing account tests first, then a narrowly scoped Production smoke test only after explicit approval. Do not use a real user's balance or claim as test data.

### D. Rollback and recovery rules

Database rollback is **not** assumed safe. Wallet ledgers, imported balances, reward grants and season claims are durable financial-like records; deleting or reversing them casually can create double-credit or loss.

- Before data-bearing wallet/reward stages: use the verified provider restore/PITR procedure if a migration corrupts schema or data. A restore affects all writes after the restore point and requires explicit incident approval.
- After wallet import, reward delivery, exchange debit or season grant writes: prefer a reviewed forward-fix migration. Do not drop ledger rows, reset balances, delete claims, or re-run imports to "roll back".
- If a client cutover fails: pause further rollout and disable only the affected new entry point with an approved forward fix. Do not restore unsafe legacy Focus award permissions merely to make an old client appear to work.
- If an idempotency/ledger invariant is violated: stop all wallet spends and reward delivery, preserve evidence, reconcile the ledger and account state, then issue a reviewed compensating ledger entry through the authorized service path. Never edit balances directly.
- Keep a per-stage record of the exact migration SHA, applied time, operator, verification output and incident/rollback decision.

### E. Release acceptance criteria

Production can be considered for release only when all are true:

1. Every required table, column, index, constraint, trigger and RPC is present at the reviewed final definition.
2. No legacy client-executable Focus point-award/offline-sync path remains.
3. The one-argument exchange wrapper cannot create an un-debited exchange receipt.
4. Wallet import and reward delivery are idempotent across retries, restarts and multiple devices.
5. Existing Season 1 finale claims are reconciled with no duplicate or missing award.
6. Current client RPC signatures and return payloads match Production exactly.
7. RLS and function ACLs match the approved security matrix.
8. All relevant Testing integration tests pass on the exact frozen migration bundle.
9. A backup/restore rehearsal and an operator-reviewed forward-recovery plan are complete.
10. The user explicitly approves the Production change window and release.

**Current decision: NO-GO.** This runbook is a dependency and recovery plan only. No Production migration, RPC grant/revoke, wallet import, reward issue, season activation, deployment or release was performed.
