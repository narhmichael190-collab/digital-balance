# Balance Coin transaction inventory

Reviewed against `feature/offline-server-wallet` at the time of this inventory. **Historical baseline:** the mutation-path table and initial audit bullets below describe the pre-wallet implementation. Later sections record the changes that supersede those findings; use the latest status section rather than treating the baseline descriptions as current behavior.

## Current mutation paths

| Source / operation | Current code path | Current behavior | Required wallet treatment |
|---|---|---|---|
| Focus completion | `src-tauri/src/lib.rs::complete_focus_session` | Calculates points/coins from minutes, mode and recent streak; appends a local FocusSession and increments `settings.coins`. | Create a stable local session UUID and pending credit in the same durable write. On reconnect submit the source record once. Server must validate permitted mode/minutes/reward formula and apply a bounded credit. |
| Wellbeing completion | `src-tauri/src/lib.rs::complete_wellbeing_activity` | Checks 3 rewarded activities/day and max 2 per activity/day, creates a local record, increments local coins. | Stable completion UUID, durable pending credit, and server-side duplicate/limit enforcement. Preserve the activity allowlist and duration/coin formula. |
| Daily check-in / daily Focus goal / three Focus sessions / weekly consistency | `claim_activity_reward` and `activity_reward_claims` RPCs plus client delivery queue | Server calculates eligibility and stores points/coins, then a device-bound grant flow adds coins to local JSON. | Credit the account ledger in the same transaction as the successful claim. Remove the local coin grant step only after new ledger path is proven. Keep notifications separate from money movement. |
| Challenge claim | `ChallengesPage.claim` in `src/App.tsx` | Computes progress from local Focus history; calls `saveSettings({...settings, coins: current + reward})`; Rust `save_settings` deliberately preserves the existing coin balance, so the attempted increment is discarded. Challenge rotation is persisted locally. | Server-issued claim receipt with stable challenge instance ID; persist pending claim offline. Server must verify the underlying eligible activity or apply an explicitly documented bounded offline-trust policy. Rotate challenge only after durable claim receipt exists. |
| Season 1 finale | `claimSeasonFinale` in `src/App.tsx`, `claim_season_reward` RPC | RPC claims the season reward, then client attempts to add coins through `saveSettings`; Rust preserves the existing balance. | Atomically create a wallet credit in the season claim RPC. The same claim ID must be the ledger idempotency key. |
| Season 1 transition gift | `balance_reward_grants` and reserve/commit/confirm grant RPCs | Device-leased grant delivery is separate from the local wallet. | Migrate to a direct ledger credit after frozen-point eligibility is confirmed. Keep notification receipt independent. |
| Vault themes / frames / effects | `src-tauri/src/lib.rs::purchase_reward` | Validates local price, deducts local coins and adds local owned reward. | One server RPC locks wallet, checks price/catalog, deducts and records ownership atomically. Offline purchase uses escrow and local pending ownership state. |
| Focus alarms | `buyFocusAlarm` -> `purchaseReward` | Uses the same local purchase function and ownedRewards list. | Same purchase RPC; ensure alarm IDs and prices are in the server catalog. |
| Journal cosmetics | Journal `unlockJournalCosmetic` | Calls local `spendBalanceCoins`, then persists ownership in localStorage. | Server debit and ownership receipt must be one operation; local journal cosmetics sync only after receipt. |
| Leaderboard exchange | `exchangeCoinsForLeaderboardPoints` in `src/App.tsx` | Deducts coins locally, then separately calls `exchange_balance_coins_for_points`; on failure it locally refunds. | Single RPC must debit wallet and award leaderboard points atomically, with one exchange UUID. Remove client-side debit/refund split. |
| Refund | `src-tauri/src/lib.rs::refund_balance_coins` | Unconditional local increment. | No general client-callable refund. Use compensating ledger transaction tied to the original debit and protected by unique idempotency key. |
| Activity reward grant delivery | `apply_activity_reward_grant` in Rust and grant reservation/commit/confirm RPCs | Adds local coins once per grant UUID; committed grants remain device-bound. | Retire only after all activity rewards credit the server wallet directly and old pending grants are reconciled. |
| Settings save | `save_settings` in Rust | Explicitly preserves existing local coins and ownedRewards; callers cannot use it to mint or replace wallet value. | Keep wallet and ownership fields out of generic settings mutation. |

## Current local wallet data

- `AppSettings.coins: u32` is stored in `digital-balance.json`.
- `TrackerData.applied_activity_reward_grants` stores local receipt UUIDs for activity reward grants.
- Focus session records currently contain minutes, points, coins, completed_at and mode, but no stable unique session ID.
- Wellbeing records contain activity ID, completed_at, duration_secs and coins, but no stable unique completion ID.
- Vault ownership is in `AppSettings.ownedRewards`; purchased themes are also mirrored in `purchasedThemes`.
- Journal cosmetic ownership is stored separately in localStorage, not in the Tauri wallet file.
- Focus alarm selection is stored separately in localStorage.

## Offline trust boundary

Offline work cannot be independently observed by Supabase while the device is disconnected. A client-generated transaction UUID prevents accidental replay but does not prove that the activity occurred. In particular, offline Focus/Wellbeing/challenge credits must not be described as cryptographically verified.

For the first wallet implementation:
- validate source type, stable source ID, maximum duration, allowed mode/activity, deterministic reward formula, daily caps and per-device rate limits on the server;
- reject malformed, duplicate, future-dated and over-limit source records;
- keep online verified Focus rewards on the existing server-verified session path where possible;
- distinguish server-verified credits from bounded offline-synced credits in ledger metadata;
- never let a client submit an arbitrary coin amount or choose its own reward rate.

This provides strong accounting and replay protection, but a compromised client could still fabricate plausible offline activity. Eliminating that risk entirely would require trusted hardware attestation or requiring the activity to be online-verified, which would undermine offline operation.

## Cutover blockers

- The local wallet's existing balance needs an explicit, user-visible migration/reconciliation path. A local JSON number alone is not sufficient proof of a server balance.
- Existing Focus and Wellbeing history needs stable IDs before it can safely backfill credits.
- Existing Challenge and Season claims must be audited so the new ledger does not duplicate or lose any previously delivered value.
- The current Testing project is not a full replay of production migration history; schema work must be based on repository migrations and verified against Testing incrementally.
- Old app versions can still write local wallet values. A rollout must define minimum supported version / legacy behavior before production cutover.

## Follow-up audit findings — 2026-12-29

- **Superseded by the server-validated catalogue section below:** paid Vault/Focus-alarm and Journal cosmetic purchases now validate against the database catalogue and atomically create debit ledger entries plus purchase receipts. This is deployed only to Digital Balance Testing.
- Journal cosmetics are deliberately device-local today: the debit is queued through the wallet outbox, while ownership/equipped style is stored in per-user localStorage on that device. Do not describe these as cross-device inventory.
- **Resolved:** the unused local-only `spend_balance_coins` and `refund_balance_coins` Tauri commands and wrappers were removed.
- The first-device-only legacy import restriction still blocks safe multi-device wallet reconciliation. There is no server-owned inventory sync to make a second device's Vault ownership match the first device.
- Offline Focus, Wellbeing and Challenge credits are formula-checked by the server but still rely on client-reported activity evidence; preserve the documented trust limitation.
- A Windows end-to-end Vault purchase test passed for Nebula Core Common (`theme:theme-011`, 250 coins): one offline debit was recorded, the server balance moved from 1,208 to 958, and the item remained owned/equipped after reconnect and app restart. This single test does not replace testing other purchase/reward sources.

### Native catalogue and local mutation cleanup (2026-12-29)

- Native Rust purchase validation now recognises every current UI-listed profile frame, Focus effect, and Focus alarm at the displayed price. Added Rust unit tests for all 44 paid/free non-theme catalogue entries and theme price boundaries.
- Removed unused generic local spend/refund Tauri commands and wrappers. The current React app had no call sites for them.
- **Superseded by the server-validated catalogue section below:** the subsequent migrations now validate catalogue prices and create ownership receipts atomically in Digital Balance Testing.


## Server-validated catalogue purchases (2026-12-29)

- Paid Vault purchases and Journal cosmetic purchases now use a database-owned catalogue price allowlist through `wallet_catalog_price`; RPCs reject unknown IDs and mismatched client prices.
- Successful purchases atomically create a wallet debit ledger entry and a `wallet_purchase_receipts` ownership row. Vault rewards are account-wide; Journal cosmetics are device-scoped, matching the current UI/localStorage ownership model.
- Existing matching purchase ledger rows were backfilled into receipts where the device is still registered and the ledger amount matches the canonical price.
- Duplicate account-owned Vault purchases are acknowledged with `already_owned=true` and do not debit the server wallet or consume escrow. The client removes/refunds the corresponding local pending debit and reconciles its allowance from the server response.
- `wallet_get_purchase_inventory(device_id)` exposes the account-owned Vault receipts and that device's Journal cosmetics. The app does not yet merge this inventory on another device because first-device-only legacy wallet bootstrap remains a separate blocker.
- Testing-only SQL verification passed with all changes rolled back: canonical prices matched all 100 themes, 44 frame/effect/alarm entries and 36 Journal cosmetics; first purchase and idempotent retry; cross-device duplicate Vault no-double-charge; device-scoped Journal purchases; rejection of wrong prices and unknown IDs; and inventory visibility. The previous live Nebula Core Common purchase was correctly discovered by the receipt backfill.
- These migrations are applied only to Digital Balance Testing, never production. Local Windows validation passed on commit `e1aa8fe` (`npm.cmd run build`; Rust 10/10). Three purchases (Vault theme, Focus alarm, and an alarm purchased while offline) synced successfully and remained owned after app restart. The already-owned duplicate path passed its rollback-only SQL regression test, but has not yet been exercised through the Windows app on a second device. No CI run is recorded for the current branch head. Cross-device wallet bootstrap/reconciliation, full activity-credit trust, production migration-history reconciliation, and final security review remain outstanding.

## Multi-device reconciliation status
- Account-scoped `reward_purchase` receipts are fetched after wallet snapshot reconciliation and merged into local reward ownership (Vault items and Focus alarms). Journal cosmetic receipts remain device-scoped and are not copied to other devices.

- A clean secondary device can now adopt the existing server wallet balance/version without attempting a second legacy import.
- Enrolled devices refresh from the server only after their pending wallet outbox is empty; pending debits, credits, and exchanges are replayed first.
- Device-specific offline allowances remain separate and are reserved centrally.
- A secondary device with existing local coins, purchases, reward records, or pending wallet transactions is not merged automatically. Its local data remains untouched and wallet use stays blocked pending recovery.
- The original legacy import amount remains client-reported and unverified.

Do not describe this as unrestricted multi-device migration: older secondary-device wallets with non-pristine local state are still a known recovery limitation.
