# Production migration source manifest

**Candidate source branch:** `feature/wrapped-polish`  
**Candidate source repository:** `narhmichael190-collab/digital-balance`  
**Snapshot date:** 2026-12-31  
**Production project:** `aetmdiajbxsjbhvgxtva` (read-only inspection)  
**Testing project:** `qogmalgpvvrhmxpyplhb` (read-only inspection)  
**Source SQL files:** 70  
**Production migration-history rows:** 57  
**Testing migration-history rows:** 63

## Important integrity limitation

The SHA column is the Git blob SHA for the exact SQL file currently present on the candidate branch. It pins the candidate source bytes. Supabase migration history exposes version/name entries, not a checksum of the SQL bytes that were executed. Therefore **neither a matching migration name nor version proves that the live database executed this exact blob**. Where source provenance differs or is missing, the live object definition and ACL must be compared; never insert migration-history rows manually to make histories appear aligned.

## Source-by-source manifest

| Candidate SQL file | Git blob SHA | Production history | Testing history | Disposition |
|---|---|---|---|---|
| `20261204000000_secure_leaderboard_exchange.sql` | `cc006faea11f66e772583f71f711ec36bf7b716e` | `20261204000000 secure_leaderboard_exchange` | `20261229105510 secure_leaderboard_exchange` | Production ledger recorded; do not replay without live drift proof |
| `20261205000000_server_backed_user_inbox.sql` | `9ae1b021f09e5f8fac1380a0763bffb013369097` | `20261205000000 server_backed_user_inbox` | — | Production ledger recorded; do not replay without live drift proof; Production ledger present; Testing user_notifications table absent in inspected live catalog. |
| `20261205160513_idempotent_offline_focus_and_season_goal.sql` | `766c36d12046214271889e55af4593adaf7d9cb3` | `20261205160513 idempotent_offline_focus_and_season_goal` | — | Production ledger recorded; do not replay without live drift proof |
| `20261205162524_offline_focus_reset_cutoff.sql` | `eb1107fe6e31d6737781b35c957b9ad58735d328` | `20261205162524 offline_focus_reset_cutoff` | — | Production ledger recorded; do not replay without live drift proof |
| `20261205163438_secure_score_rpc_and_season_goal.sql` | `3cba9f2af6790671c0a9fd7b2916789a1735c4fc` | `20261205163438 secure_score_rpc_and_season_goal` | — | Production ledger recorded; do not replay without live drift proof |
| `20261206152022_atomic_focus_and_exchange_season_points_v1.sql` | `66e506e284cd90aeb45a52541add82d829863097` | `20261206152022 atomic_focus_and_exchange_season_points_v1` | `20261229105513 atomic_focus_and_exchange_season_points_v1` | Production ledger recorded; do not replay without live drift proof |
| `20261219_v182_rewards_and_inbox.sql` | `ccbd545883657c5aab6be6e992d462ffc433ccea` | — | — | Unmatched / no ledger proof; resolve object state and provenance before promotion; Historical bundled migration; requires object-level reconciliation, not automatic replay. |
| `20261221_profile_verification_badge_v1.sql` | `844e9808f777cb275dc64ca1bd3bdc0567c77705` | `20261221025618 profile_verification_badge_v1` | — | Production ledger recorded; do not replay without live drift proof; Production ledger present; Testing profile column exists but sync function absent. |
| `20261226000000_season1_freeze.sql` | `e593ad97d62951f4136002fe1735c131ecdf209f` | `20261225230408 season1_freeze` | `20261228010521 season1_freeze_baseline` | Production ledger recorded; do not replay without live drift proof; Different ledger names; compare final objects/data, do not replay. |
| `20261226000050_raise_focus_event_points_limit.sql` | `defa6eccb301c5a61c971daeee99e96aef276f09` | `20261225232226 raise_focus_event_points_limit` | — | Production ledger recorded; do not replay without live drift proof |
| `20261226000100_season1_wrapped_data.sql` | `3ca752c8d9cb2a163527cf73afd906b2bd762d56` | `20261226152325 season1_wrapped_data` | `20261228010529 season1_wrapped_data` | Production ledger recorded; do not replay without live drift proof; Different Testing version; final definitions already inspected. |
| `20261226000200_season1_reward_grants.sql` | `c0d8a5ab393c0b2274771b34efb2528d2fcf1608` | — | `20261228010537 season1_reward_grants` | Testing only; candidate after dependency and final-definition review; Testing only; existing Production First Light claim requires account-level reconciliation. |
| `20261228000000_server_verified_focus_sessions.sql` | `c89f99de9d0a020abee2f8ce4a480a2f3aed37d5` | — | `20261228143530 server_verified_focus_sessions` | Testing only; candidate after dependency and final-definition review |
| `20261228000050_revoke_unused_legacy_focus_point_rpcs.sql` | `600ab1c1ae3bc1fb40f8572a33aa160ad2557163` | — | `20261228143300 revoke_unused_legacy_focus_point_rpcs` | Testing only; candidate after dependency and final-definition review |
| `20261228000100_disable_unverified_focus_sync_and_recover_sessions.sql` | `cecdf2d088183264718e7e9eb6c8f85d6d565069` | — | `20261228143553 disable_unverified_focus_sync_and_recover_sessions` | Testing only; candidate after dependency and final-definition review |
| `20261228000200_recover_stale_focus_before_new_session.sql` | `f7348b2b53d54c30d38102824d941e75f9236b98` | — | `20261228143645 recover_stale_focus_before_new_session` | Testing only; candidate after dependency and final-definition review |
| `20261228000300_revoke_client_asserted_focus_point_rpcs.sql` | `ebc3b2bd8789e363bd767bf68b2baea6de37a506` | — | `20261228143715 revoke_all_client_asserted_focus_point_rpcs` | Testing only; candidate after dependency and final-definition review; No exact ledger entry; final ACL outcome verified in Testing. |
| `20261228211110_activity_reward_claims.sql` | `2d347a12e0c25b18ebbcca4c63741080b1823602` | — | `20261228211733 activity_reward_claims` | Testing only; candidate after dependency and final-definition review |
| `20261228214000_activity_reward_claim_retry_semantics.sql` | `718da951de283c2d95c13733b02921a99bebce69` | — | `20261228211927 activity_reward_claim_retry_semantics` | Testing only; candidate after dependency and final-definition review |
| `20261228215000_activity_reward_season_event_time.sql` | `2fb62f982ef5c1922b67ec7af547ffcef60496b3` | — | `20261228212118 activity_reward_season_event_time` | Testing only; candidate after dependency and final-definition review |
| `20261228230000_daily_focus_reward_target_snapshot.sql` | `ed8afd3df5578663bb6d22721bebb3d203514363` | — | `20261228222700 daily_focus_reward_target_snapshot` | Testing only; candidate after dependency and final-definition review |
| `20261228233000_lock_reward_target_on_first_change.sql` | `55efe28225fddf3c9f86784352c58fa1d3fe70fa` | — | `20261228222936 lock_reward_target_on_first_change` | Testing only; candidate after dependency and final-definition review |
| `20261228234500_activity_reward_notification_receipts.sql` | `5f76f076c1a1f1877235400fe2dc7c0ba5122370` | — | `20261228223057 activity_reward_notification_receipts` | Testing only; candidate after dependency and final-definition review |
| `20261228235500_backfill_existing_reward_notifications.sql` | `40e28358c3e53d65acb288f281342bcabd09ab2d` | — | `20261228223139 backfill_existing_reward_notifications` | Testing only; candidate after dependency and final-definition review |
| `20261228240000_notify_recent_delivered_rewards.sql` | `07409fd100cd39f110b142cf0861370261022bb3` | — | `20261228223323 notify_recent_delivered_rewards` | Testing only; candidate after dependency and final-definition review |
| `20261229010000_daily_focus_explicit_target_semantics.sql` | `5b3dd06cfdb0e7a665afa84165226193aa65e0f1` | — | `20261229014156 daily_focus_explicit_target_semantics` | Testing only; candidate after dependency and final-definition review |
| `20261229030000_server_wallet_foundation.sql` | `0566a5baca2e3599194d2d27a2dc13cd0464dedd` | — | `20261229101935 server_wallet_foundation` | Testing only; candidate after dependency and final-definition review |
| `20261229031000_wallet_state_device_scope.sql` | `041c4c643d7e4446d192d4581181d4b862f3590f` | — | `20261229101959 wallet_state_device_scope` | Testing only; candidate after dependency and final-definition review |
| `20261229032000_wallet_online_spend.sql` | `12c4d2493970222e720e844494d5ceb341f60d79` | — | `20261229102359 wallet_online_spend` | Testing only; candidate after dependency and final-definition review |
| `20261229033000_wallet_legacy_balance_import.sql` | `1c87c71b1e8baf4be644d9b2923ec5e58917b42a` | — | `20261229103620 wallet_legacy_balance_import` | Testing only; candidate after dependency and final-definition review |
| `20261229034000_wallet_activity_reward_credit_sync.sql` | `dced81591f8e1f05f89ec3a219a4fd0475701139` | — | `20261229103812 wallet_activity_reward_credit_sync` | Testing only; candidate after dependency and final-definition review |
| `20261229035000_wallet_legacy_import_status.sql` | `572d4fd54e9dcd716309e6f7fa428064068a5d37` | — | `20261229104026 wallet_legacy_import_status` | Testing only; candidate after dependency and final-definition review |
| `20261229036000_wallet_offline_credit_sync.sql` | `6c0aa19553e67bf1bc0a1581837f823e2294e4c3` | — | `20261229104657 wallet_offline_credit_sync` | Testing only; candidate after dependency and final-definition review |
| `20261229037000_wallet_delivered_reward_grant_sync.sql` | `2735c1585d7d84f61cbb8141657779e696e2cc62` | — | `20261229105407 wallet_delivered_reward_grant_sync` | Testing only; candidate after dependency and final-definition review |
| `20261229038000_wallet_leaderboard_exchange_debit.sql` | `b31337f32fdfe395daa6aa69cdb4dff1129420f5` | — | `20261229105603 wallet_leaderboard_exchange_debit` | Testing only; candidate after dependency and final-definition review |
| `20261229039000_wallet_first_registered_device_import.sql` | `54cf60e42f58c8d33fa228c099ed8a3c3c3f5126` | — | `20261229110430 wallet_first_registered_device_import` | Testing only; candidate after dependency and final-definition review |
| `20261229040000_wallet_import_waits_for_reward_delivery.sql` | `523506c8f589b01109435a52db696b8c1537d42d` | — | `20261229110910 wallet_import_waits_for_reward_delivery` | Testing only; candidate after dependency and final-definition review |
| `20261229041000_wallet_import_reward_claim_serialization.sql` | `453b0f53b863064808d2257ceefd7c4d1611bbc3` | — | `20261229111401 wallet_import_reward_claim_serialization` | Testing only; candidate after dependency and final-definition review |
| `20261229123540_wallet_purchase_catalog_validation.sql` | `b8213e58c2143cc2d405334f270b9b0b99b500dd` | — | `20261229124047 wallet_purchase_catalog_validation` | Testing only; candidate after dependency and final-definition review |
| `20261229124652_wallet_purchase_receipt_reconciliation.sql` | `b3a20074d3c1d39c1419fcb17e04c65ba1e095d0` | — | `20261229124957 wallet_purchase_receipt_reconciliation` | Testing only; candidate after dependency and final-definition review |
| `20261229200000_expire_stale_paused_focus_sessions.sql` | `bfc1bfd5e197cd2066331e2c5306a417ef436a9a` | — | — | Unmatched / no ledger proof; resolve object state and provenance before promotion; No ledger entry; 24-hour stale-pause behaviour present in live Testing function definitions; provenance unresolved. |
| `20261230100000_resume_fresh_active_focus_session_idempotently.sql` | `0a7a479b5862ee4a227b3f40ed983f72a0e6ce5c` | — | `20261230003957 resume_fresh_active_focus_session_idempotently` | Testing only; candidate after dependency and final-definition review |
| `20261230103243_second_light_activation_and_scoring.sql` | `297f685a05b2d1b07b711f83734f380952e0720c` | — | `20261230103243 second_light_activation_and_scoring` | Testing only; candidate after dependency and final-definition review |
| `20261230103628_revoke_legacy_focus_award_rpc.sql` | `486a2f585ab327aa098345f17ba09f4829fff6d1` | — | `20261230103628 revoke_legacy_focus_award_rpc` | Testing only; candidate after dependency and final-definition review |
| `20261230110000_resume_focus_session_returns_authoritative_time.sql` | `80ffc9a18d2be10e89e765efa774151540850804` | — | `20261230004613 resume_focus_session_returns_authoritative_time` | Testing only; candidate after dependency and final-definition review |
| `20261230120000_finalize_legacy_focus_and_exchange_rpc_revocations.sql` | `aebd1f99181e9b09ea72eba227dee3b80d246f84` | `20261231133735 finalize_legacy_focus_and_exchange_rpc_revocations` | `20261230080032 finalize_legacy_focus_and_exchange_rpc_revocations` | Applied to Production; final revocations and legacy one-argument exchange upgrade guard verified. |
| `20261230130000_legacy_exchange_upgrade_message.sql` | `28dbfdcd059ab0be36b951c602042cea41438bbe` | — | `20261230080104 legacy_exchange_upgrade_message` | Testing only; candidate after dependency and final-definition review |
| `20261230140000_wallet_aware_season_finale_claim.sql` | `e500cc44fe62d1421a53e4b632d05ed47f43c069` | — | `20261230080315 wallet_aware_season_finale_claim` | Testing only; candidate after dependency and final-definition review |
| `20261230150000_restore_legacy_season_claim_for_compatibility.sql` | `088b4190285cc77339781f603fd025872d9370e5` | — | `20261230080355 restore_legacy_season_claim_for_compatibility` | Testing only; candidate after dependency and final-definition review |
| `20261230160000_restore_own_season_progress_read.sql` | `fa2d93e18eccb1e97fa2688867a506eb8693875f` | — | `20261230081350 restore_own_season_progress_read` | Testing only; candidate after dependency and final-definition review |
| `20261230163800_activity_reward_season_award_status.sql` | `a28db31914f1a968e4fda17d4c473d4cffe39488` | — | `20261230163956 activity_reward_season_award_status` | Testing only; candidate after dependency and final-definition review |
| `20261230170000_pin_legacy_reward_search_paths.sql` | `e7c83e1dececfa5877b2dd175add7e797be06fa6` | — | `20261230083044 pin_legacy_reward_search_paths` | Testing only; candidate after dependency and final-definition review |
| `20261230180000_optimize_auth_rls_policy_initplans.sql` | `2d498d539c1ab948563764f0360acb71b81d0de8` | — | `20261230083602 optimize_auth_rls_policy_initplans` | Testing only; candidate after dependency and final-definition review |
| `20261230190000_season_transition_gift_dual_currency.sql` | `7dd737080fa593dfc269869f3a9c572ce17cf86a` | — | `20261230095107 season_transition_gift_dual_currency` | Testing only; candidate after dependency and final-definition review |
| `20261230200000_transition_gift_delivery_status.sql` | `2d0af0bd7eb7501c46d3970be0588547e882060b` | `20261231134415 transition_gift_delivery_status` | `20261230095237 transition_gift_delivery_status` | Applied to Production; gift is reported delivered only after both the wallet ledger and Season Points ledger confirm delivery. |
| `20261230213000_multi_season_wrapped_archive.sql` | `d95af546397a31e068e4525a1607a4cc0a370e0a` | — | `20261230121638 multi_season_wrapped_archive` | Testing only; candidate after dependency and final-definition review |
| `20261230214500_season_scoped_wrapped_summaries.sql` | `4fb1739803c9424ee87cb53d2fd76e6bd3d3e989` | — | `20261230121833 season_scoped_wrapped_summaries` | Testing only; candidate after dependency and final-definition review |
| `20261230220000_challenge_wellbeing_leaderboard_points.sql` | `5549950c31ea5f90d2325259a48bf7ac872dd3be` | — | `20261230145811 challenge_wellbeing_leaderboard_points` | Testing only; candidate after dependency and final-definition review |
| `20261230221500_wellbeing_stale_session_recovery.sql` | `8fcf86e27dae8db62b8ec8f1ada9baf968001607` | — | `20261230145947 wellbeing_stale_session_recovery` | Testing only; candidate after dependency and final-definition review |
| `20261230223000_wellbeing_season_award_status.sql` | `44bc23ad9dcf6939f52cb622f6887faf98e2976b` | — | `20261230161011 wellbeing_season_award_status` | Testing only; candidate after dependency and final-definition review |
| `20261230231000_challenge_season_award_status.sql` | `59cb36f5c7f76dc1ac5c3e0b88e81ab5676e87e5` | — | `20261230162634 challenge_season_award_status` | Testing only; candidate after dependency and final-definition review |
| `20261230235000_retire_legacy_season_reward_rpcs.sql` | `dc13db71ec02b295e360794fcc829a47fe4fd71a` | — | `20261230165404 retire_legacy_season_reward_rpcs` | Testing only; candidate after dependency and final-definition review |
| `20261230235500_persist_activity_reward_season_status.sql` | `2faaad2c6d65ec9968fa754d2d739530c3aa2ff6` | — | `20261230182808 persist_activity_reward_season_status` | Testing only; candidate after dependency and final-definition review |
| `20261231150000_restore_profile_verification_sync.sql` | `7a8462e891a9055e2347d597521e0f130fdf3227` | — | — | New candidate repair for missing Testing Auth trigger; not applied; verify function/trigger after approved Testing apply and recheck Production cutover state. |
| `20261231160000_restore_legacy_season_claim_compatibility.sql` | `7affdb6de7b5aa0515724e0568b51d551260c094` | `20261231134011 first_light_wallet_rewards_cutover` (atomic bundle) | — | Applied atomically with the finale trigger, wallet-aware claim, dual-currency gift, and legacy RPC retirement; restores authenticated-only legacy claim compatibility. |
| `LEADERBOARD-ONLINE-VISIBILITY.sql` | `cd2cdd2d1d06aa15528b81997efc9279f599a560` | `20261207190947 add_leaderboard_online_visibility` | — | Production ledger recorded; do not replay without live drift proof; Production ledger alias; Testing live columns exist, but complete object equivalence unverified. |
| `notification_presence_rpc_v2.sql` | `63d306cd03e8e9df7a562933a930bbbedc26a556` | `20261207194256 notification_presence_rpc_v2` | — | Production ledger recorded; do not replay without live drift proof; Production ledger present; corresponding RPCs absent in Testing live catalog. |

| `20261231170000_fix_activity_reward_notification_receipts.sql` | `02938d2d8dfd3612e247273df5068e39d121c1fb` | `20261231134149 fix_activity_reward_notification_receipts` | — | Applied to Production; preserves the five-column reward-notification RPC return type while adding missing receipt columns and acknowledgement RPC. |
| `20261231190000_pin_profile_rpc_search_paths.sql` | `741093c8569907d32ddccb7d5876ebe4c99a8a70` | `20261231134246 pin_profile_rpc_search_paths` | `20261231134248 pin_profile_rpc_search_paths` | Applied to Production and Testing; pins `ensure_profile` and `set_profile_online_status` to an empty search path. |

## Production history entries without an exact source filename match

- `20261208061728` — `harden_online_status_rpc`

The online-visibility production entry `20261207190947 add_leaderboard_online_visibility` is treated as an alias for `LEADERBOARD-ONLINE-VISIBILITY.sql`, not as proof of byte identity. The production hardening entry `20261208061728 harden_online_status_rpc` has no standalone source file in this candidate directory and requires its own source/object provenance.

## Testing history entries without an exact source filename match

- `20261228142450` — `enable_rls_offline_focus_sync_cutoffs`
- `20261228142554` — `tighten_test_project_rpc_and_cutoff_access`
- `20261228162256` — `restore_test_profile_rls_policies`
- `20261228163110` — `grant_test_profile_table_access`
- `20261229104848` — `wallet_offline_credit_sync_harden_null_validation`
- `20261229105135` — `wallet_offline_credit_sync_with_challenges`

These are not automatically promotable. In particular, Testing-specific profile RLS/access changes must remain environment-specific unless separately designed and approved for Production. Wallet offline-credit hardening and challenge additions require source-level and live-definition reconciliation.

## Current deployment disposition

1. **Already recorded in Production:** the first-generation exchange, inbox, legacy Focus/offline cutoff/scoring, atomic exchange, online presence history, profile verification history, Season 1 freeze/goal, and Season 1 Wrapped baseline. Verify live drift before considering any repair.
2. **Testing-only feature set:** verified Focus, activity reward claims/target snapshots/notifications, server wallet, wallet import/spend/delivery, multi-season Wrapped, Second Light scoring, Wellbeing and Challenge point sessions, and related reward-status handling. These are not Production-ready merely because they are in Testing.
3. **Unresolved provenance:** stale paused Focus expiry source; legacy revoke migration's missing exact ledger name; historical v1.8.2 bundle; production-only online-status hardening source; and the unmatched profile/inbox/notification objects.
4. **Data compatibility blockers:** existing Production First Light milestone claim; existing local coin balances; existing clients that still call legacy RPCs; wallet import/reward-delivery idempotency. These require account/data reconciliation and a coordinated client cutover before wallet-related migrations.
5. **No migration should be replayed solely because it is absent from a migration-history table.** First establish whether its intended final objects already exist and whether replaying it would overwrite a newer definition or recreate unsafe grants.

## Safe next actions

- Resolve the source of `harden_online_status_rpc` and determine whether its behavior is already embedded in another source file or needs a new reviewed migration.
- Reconcile `20261219_v182_rewards_and_inbox.sql` as a bundle against Production's inbox, notification, reward and profile objects.
- Compare the exact check constraint and indexes on `offline_focus_point_events` against `20261226000050_raise_focus_event_points_limit.sql`.
- Obtain the applied SQL provenance for stale Focus expiry, or replace it with a new clean, reviewed migration whose final definition is explicit.
- Build a fresh disposable database rehearsal from a clean baseline using the frozen candidate migration set. Do not use the populated Testing project as a scratch database.
- Only after all of the above, produce a Production-specific ordered bundle and a separate approval request for the change window.

**Status: NO-GO.** This manifest is an inventory and decision aid, not an execution plan. No Production or Testing database changes were made.


## Additional live-state checks (2026-12-31)

### Focus points constraint is divergent

The source migration `20261226000050_raise_focus_event_points_limit.sql` sets `offline_focus_point_events_points_check` to **1–960**. Live inspection confirms:
- Production constraint: `CHECK (points >= 1 AND points <= 960)`.
- Testing constraint: `CHECK (points >= 1 AND points <= 120)`.

Thus Testing has **not** reached the intended final state for this constraint, despite the corresponding Production migration-history entry. This is direct evidence that migration ledgers cannot be treated as proof of current schema equivalence. The manifest row above should be read as "Production ledger present; Testing diverges".

### Production still exposes legacy RPCs to anon

The live Production `pg_proc.proacl` shows explicit `anon` and `authenticated` EXECUTE grants on:
- `sync_offline_focus_points_v2(text, integer, text, timestamptz)`
- `dismiss_user_notification(uuid)`
- `mark_user_notification_read(uuid)`
- `mark_all_user_notifications_read()`
- `set_profile_online_status(boolean)`

The legacy offline Focus function body is the same inspected body as Testing, but Testing revokes all client-role execution while Production still grants it. The function accepts client-supplied minutes, mode and event time, so authenticated callers can still invoke a client-asserted Focus scoring path. Anonymous execution is also explicitly granted, although the function's authentication check should reject a null user. Treat this as a **high-priority Production security cutover**: the current app uses server-verified Focus lifecycle RPCs, but do not revoke the legacy path until the production client rollout/cutover is confirmed. The existing candidate migration `20261230120000_finalize_legacy_focus_and_exchange_rpc_revocations.sql` contains the Focus revocations and disables the unsafe one-argument exchange wrapper; review and schedule it as a coordinated cutover, not an isolated ad-hoc change.

For the notification/presence RPCs, current Production grants explicitly include `anon`, despite the historical source migrations revoking `PUBLIC` and granting `authenticated`. A future hardening migration should revoke `anon` explicitly and preserve `authenticated` access. Do not assume `REVOKE ... FROM PUBLIC` also removes an explicit `anon` grant.

### Production inbox and verification objects

Live Production has `public.user_notifications`, `profiles.is_verified`, `profiles.show_online_status`, and `profiles.last_seen_at`, as well as the associated inspected RPCs. Testing lacks `user_notifications` and the notification/presence RPCs, and has `profiles.is_verified` but no `sync_profile_verification()` function. This is confirmed environment drift, not missing Production functionality.

### Season claim ACL is intentionally different

Production `claim_season_reward(text)` remains authenticated-executable and retains the legacy 5,000-coin response. Testing revokes that legacy RPC and the current app source calls `claim_season_reward_with_wallet(text)`. This is a client-version compatibility boundary: only retire the Production legacy claim after the compatible wallet-aware client is deployed and existing claim state is reconciled.


### Profile-verification trigger drift and candidate repair (2026-12-31)

- Production has `sync_profile_verification_after_auth_user` on `auth.users`.
- Testing has neither that trigger nor `public.sync_profile_verification()`, even though `profiles.is_verified` exists.
- Candidate repair: `20261231150000_restore_profile_verification_sync.sql` (new source migration). It recreates the function using an empty `search_path`, revokes direct API-role execution, and restores the Auth trigger. This repairs the incomplete Testing state and hardens the Production function definition when included in the coordinated cutover.
- This migration is **not applied** to either database. Verify the trigger/function after an approved Testing apply; do not infer successful application from the source file or migration ledger.


## Additional candidate migration record — 2026-12-31


| `20261231130000_harden_profile_helper_rpc_permissions.sql` | `12425e2b1ceadb23dbdb5bc86552c87221eee487` | `20261231133737 harden_profile_helper_rpc_permissions` | — | Applied to Production; retains authenticated `ensure_profile` and removes direct API execution from trigger-only `handle_new_user`. |


## Production application mapping — 2026-12-31

The Production migration ledger now contains 57 entries (Testing: 63). The 44 entries added during the approved cutover are recorded in chronological order under these names:

- `20261231133735`–`20261231133739`: legacy Focus/exchange RPC revocations, profile-helper ACL hardening, and profile-verification trigger repair.
- `20261231133823`–`20261231133834`: wallet foundation, device-scoped state, online spend, legacy import, import status, offline credit, first-device import.
- `20261231133854`–`20261231133937`: verified Focus, activity reward claims/retry/event-time handling, daily target snapshot/locking/explicit-target semantics.
- `20261231133939`–`20261231133953`: wallet activity-credit sync, purchase catalogue/receipt reconciliation, Challenge/Wellbeing points and status.
- `20261231134011`: atomic First Light wallet-reward cutover composed from the five source migrations listed in the reconciliation record.
- `20261231134015`–`20261231134019`: exchange debit and wallet import/reward-delivery serialization.
- `20261231134028`–`20261231134045`: Focus recovery, own-season progress read, activity Season Points status, legacy search-path hardening, RLS policy optimization, multi-season Wrapped and persistent reward status.
- `20261231134117`–`20261231134119`: stale Focus recovery and 24-hour pause expiry.
- `20261231134149`–`20261231134204`: reward notification receipt compatibility repair and notification delivery-state handling.
- `20261231134246`: profile RPC search-path hardening.
- `20261231134415`: transition-gift delivery status now checks both the wallet ledger and Season Points ledger.

The exact ledger rows are in the live Supabase migration history. These deployment timestamps are not the original repository migration filenames. Do not replay the component migrations individually into Production; use the recorded final-state mapping and the source files as audit provenance. The Second Light activation migration remains unapplied.
