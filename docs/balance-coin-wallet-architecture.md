# Balance Coin wallet redesign

Status: implementation in progress on a feature branch; Testing project only. No production schema or data has been changed.

## Goals

- Preserve Liba Bilancia's offline-first experience.
- Keep a single account-level, server-authoritative Balance Coin ledger for signed-in users.
- Permit offline earnings and offline purchases without allowing two devices to spend the same account funds.
- Make every credit, debit, refund, and retry idempotent.
- Preserve guest/offline-only wallets.
- Migrate existing balances and owned items without silently overwriting local data.
- Keep all development and validation isolated to the Digital Balance Testing project.

## Core model

### Server wallet

Use an account wallet row as a concurrency/locking point and an append-only transaction ledger.

The wallet row stores the current authoritative balance and a monotonically increasing version. Every mutation happens in a SECURITY DEFINER RPC that:
1. derives the user from auth.uid();
2. validates the operation and its idempotency key;
3. locks the wallet row;
4. validates available funds and any device allowance;
5. appends one immutable ledger transaction;
6. updates the cached balance and version in the same database transaction;
7. returns the resulting balance/version and transaction status.

Clients must not write wallet rows or ledger rows directly. Ledger entries are never edited or deleted by clients. Corrections use compensating transactions.

Suggested ledger fields: transaction UUID, user UUID, transaction type, signed coin delta, source type, source reference/idempotency key, device UUID when applicable, metadata with strict size limits, and server-created timestamp. Enforce a unique constraint on the user + idempotency key (or equivalent stable source identity).

### Offline spending: per-device escrow

A signed-in device may spend offline only from a server-issued offline allowance that was reserved while it was online.

- A device registers with the account and receives a stable device ID.
- While online, the server reserves a bounded amount from the account's unreserved balance for that device.
- Reserved funds are unavailable to other devices and online purchases. This is escrow, not an additional credit.
- Offline purchases create durable local pending debit records with unique transaction IDs. The device's local allowance is reduced atomically with the local purchase/ownership update.
- On reconnect, the device uploads its pending transactions. The server validates the device, allowance, transaction IDs, ordering and cumulative spend, then records accepted debits against the escrow reservation.
- A replay returns the original result and never charges twice.
- The server returns the accepted balance/version and remaining allowance. The client reconciles its local wallet view from this response.
- A device can release unused escrow only after it is online and has synced all pending operations.
- A lost device's outstanding allowance cannot be safely reclaimed merely because a timer expired: that device may still have unsubmitted offline purchases. Device revocation therefore needs an explicit recovery flow and must explain that unsynced offline activity on the revoked device can no longer be accepted.

Offline earnings are stored as pending credits and uploaded with stable source IDs. They do not increase the shared spendable balance or another device's offline allowance until validated and accepted by the server. The local UI may show confirmed balance, pending credits and pending debits separately, with a clear estimated total; it must not represent unconfirmed credits as globally spendable funds.

### Online spending

When online, Vault, Focus alarm and Journal purchases still use the same escrow-backed local outbox path as offline purchases; the app reserves additional allowance first when needed. The server applies each debit idempotently against that allowance. Leaderboard exchange uses the existing points RPC plus a database trigger that debits the wallet in the same transaction. A separate atomic online-spend RPC exists in the schema but is not currently used by the app's purchase buttons. A lost response is retried with the same idempotency key.

### Local-only / guest mode

Accounts that are not signed in retain a local wallet. Account linking must use a deliberate reconciliation flow; never silently merge local and server balances by simply adding two displayed totals.

## Transaction sources to migrate

- Completed Focus session coin earnings.
- Wellbeing completion coin earnings and daily/per-activity limits.
- Daily check-in, daily Focus goal, three-session and weekly activity rewards.
- Challenge reward claims.
- Season finale reward and Season 1 transition gift grants.
- Vault theme/frame/effect purchases.
- Focus alarm purchases.
- Journal cosmetics purchases.
- Balance Coin to leaderboard point exchanges.
- Refunds/compensations and any future admin adjustments.

Leaderboard points remain a separate balance. The coin-to-points exchange must debit the wallet and credit points in one database transaction.

## Existing code risks found during inventory

- The Tauri tracker JSON currently stores the wallet balance in `AppSettings.coins`.
- Focus and Wellbeing earnings increment that local balance in Rust.
- Vault purchases decrement it in Rust.
- The leaderboard exchange currently uses a server points RPC alongside local coin spending/refund logic.
- Activity rewards have a server claim table but currently use a device-bound grant-delivery step to mutate local coins.
- Challenge and Season reward paths need separate inspection: some client-side attempts to update `settings.coins` pass through `save_settings`, which intentionally preserves the existing wallet balance.
- Wellbeing completion IDs and older Focus session records need stable source identities before safe backfill/sync.
- Existing users' local balances are not automatically trustworthy as a migration source without a one-time reconciliation design. Do not overwrite or add them blindly.

## Migration and rollout plan

1. **Inventory and freeze interfaces:** enumerate every coin mutation and reward path, ownership write, offline queue and legacy data format. No behavior changes yet.
2. **Schema and RPC foundation:** add wallet, immutable ledger, device registration, escrow allowances, pending transaction receipts and narrowly scoped authenticated RPCs. Include constraints and SQL tests. Apply only to Digital Balance Testing.
3. **Read-only shadow validation:** initialize test wallets and compare computed ledger totals with test account local balances; do not switch app writes yet.
4. **One source at a time:** migrate activity rewards, Focus/Wellbeing earnings, challenges and season grants to server ledger credits with stable source IDs.
5. **Purchases and exchange:** migrate every debit and ownership mutation to atomic server RPCs; preserve offline purchases through escrow. Exchange debit and points credit must be atomic.
6. **Client reconciliation:** add durable local transaction outbox, pending/confirmed balance presentation, crash-safe local persistence, replay protection and cross-device refresh.
7. **Test matrix:** offline earn/spend, reconnect, duplicate upload, lost response, app crash at each stage, two devices spending concurrently, exhausted allowance, insufficient unreserved balance, revoked/lost device, timezone/day-boundary reward limits, guest wallet, sign-in/linking and old-version compatibility.
8. **Controlled cutover:** only after test evidence and explicit approval, prepare a production migration and staged rollout. No production migration, deployment, release, reward grant or data correction is authorized by this design document.

## Non-negotiable invariants

- A coin is never created by client-supplied amount alone.
- Every accepted source transaction is applied at most once.
- Total device escrow reservations never exceed the account's unreserved funds.
- Offline spend cannot exceed that device's remaining escrow.
- Online spend cannot consume funds reserved for another device.
- The exchange cannot credit leaderboard points unless its coin debit commits in the same transaction.
- Local storage failure must not report a reward or purchase as completed.
- The server's accepted ledger and wallet version are authoritative after sync.
- No production data or schema is touched during this work.

## Implementation progress (2026-12-29)

The following work is on `feature/offline-server-wallet` and has been applied only to the isolated **Digital Balance Testing** project. Nothing in this section authorizes or records a production migration, merge, deployment or release.

### Implemented on the branch

- A server wallet with an append-only coin ledger, per-device escrow allowances, idempotent offline debits, and atomic online debits.
- A one-time opening-balance import. The first registered device imports the existing local total once; the server records its amount, import UUID, timestamp and device. The legacy value is client-reported and cannot be independently verified.
- The local tracker now records which signed-in account owns its wallet, including when the app is offline. A different account on the same Windows installation cannot spend the wallet or earn Focus/Wellbeing/Challenge Balance Coins into it; challenge claims are left unclaimed until the owning account returns. A device blocked because the wallet was imported elsewhere also stops local Balance Coin rewards after that mismatch is detected.
- Startup registers the device, drains already-claimed Activity and Season reward grants to durable local storage, and only then measures/imports the opening balance. A database guard refuses the import while any Activity or Season reward grant remains undelivered, including one leased to another device. Shared advisory locking serializes new Activity/Season reward creation with the import, closing the race where a claim could be created between the pending-grant check and the import commit. This makes pre-import grants part of the opening total and prevents double-crediting a grant that was locally applied just before a crash. The import RPC enforces the earliest registered active device as the importer. Startup deliberately does not replace the local coin total with a different server value. A device other than the importer is blocked from wallet reconciliation for now; cross-device wallet reconciliation is not complete.
- Vault rewards and Focus alarms use the device's reserved offline allowance, with local coin deduction, ownership changes and the pending debit record persisted together. Journal cosmetics use the same allowance and durable debit outbox; cosmetic ownership is replayed and verified locally before the server transaction is acknowledged, so a crash between debit and localStorage update does not lose the purchase. Pending debits sync idempotently after reconnect, and the local allowance is recalculated from the server reservation.
- Focus, Wellbeing and Challenge coin credits are stored in a durable local outbox and sync idempotently. The server checks the Focus reward formula, the fixed Wellbeing activity/duration schedule, or the fixed Challenge reward amount. These completions are still client-reported and not independently verified by the server; conservative rolling 24-hour caps limit exposure.
- Leaderboard exchanges are now durable local transactions. The app records the local debit before sending the exchange; the existing server exchange RPC updates leaderboard/season points and a database trigger debits the imported wallet in the same transaction. The trigger preserves reserved offline funds. A retry with the same exchange ID cannot debit twice. A definitive database rejection restores the local coins; an ambiguous network failure leaves the exchange queued for retry.
- Activity reward coins sync from server-owned, confirmed activity reward grants. Season 01 finale and transition grants now use their server lease/commit/confirm flow; after local delivery is confirmed, the server credits each grant to the wallet ledger exactly once. Grants created before the opening import are excluded because they are already included in the imported local balance.

### Testing completed in Digital Balance Testing

Rollback-only SQL tests passed for:
- Wallet foundation, online spending, escrow preservation, duplicate retries and overspend rejection.
- First-registered-device legacy import, identical retry, rejection of a later device or changed import amount, and pre-import Activity/Season reward inclusion without double credit.
- Delivered activity reward credit sync.
- Offline Focus, Wellbeing and Challenge credit formulas, duplicate retries, invalid amounts and missing metadata.
- Offline purchase debit sync, escrow deduction, duplicate retry and overspend rejection.
- Delivered Season 01 grant reserve/commit/confirm, wallet credit and duplicate retry.
- Leaderboard exchange debit, points award, duplicate retry and rejection when the exchange would consume reserved funds.

The SQL Editor tests simulate an authenticated user claim inside a transaction and roll back their synthetic rows. They are not a full authenticated PostgREST integration test or a Windows desktop end-to-end test.

### Remaining limitations before release

- Cross-device wallet reconciliation is not implemented. The first device can import and use its own escrow; another device must not overwrite its local wallet or assume it owns the imported balance.
- The legacy opening amount and offline Focus/Wellbeing/Challenge completions cannot be independently authenticated. The former is a one-time compatibility import; the latter use server-side formula checks and rolling caps.
- Local Windows validation has now been run on commit `e1aa8fe`: `npm.cmd run build` passed and Rust tests passed 10/10. The current branch head `eecd1e3` adds a rollback-only SQL regression test without changing application code; no GitHub Actions run is recorded for that head. The authenticated Windows purchase tests below cover three purchase types on one device, not every purchase category or cross-device behavior.
- The latest Testing project advisor run reported 14 RLS-enabled tables with no direct policies, 33 authenticated-callable SECURITY DEFINER functions, and leaked-password protection disabled. Performance findings were 2 unindexed foreign keys, 3 RLS auth-initplan warnings and 1 unused index. The wallet tables are deliberately RPC-only (RLS enabled and no direct authenticated/anon table privileges). The new wallet RPCs are authenticated-only, use an empty search_path and validate the caller/device; the reward-import serialization trigger and leaderboard-exchange debit trigger are not directly executable by authenticated or anon. These advisor findings still need deliberate review before production cutover; do not treat the wallet-specific grants as a clean overall security audit.
- The wallet migrations depend on the Activity reward claim/delivery schema and the Season 01 reward-grant schema being present first; production currently lacks at least the Season 01 reward-grant migration in its recorded history. Production remains untouched. Do not apply these migrations to production, merge the branch, deploy or release until migration ordering is reconciled, the local build/tests and authenticated app-level testing pass, the multi-device limitation is resolved or explicitly accepted, and the final security review is complete.

### Local Windows and end-to-end verification (2026-12-29)

After the wallet branch was pulled locally:

- `npm.cmd run build` passed, including TypeScript checking and Vite bundling (155 modules). Vite reported the existing large-main-chunk advisory; it was non-fatal.
- Rust tests passed: 5 passed, 0 failed.
- A signed-in Windows app completed a Vault purchase of **Nebula Core Common** (`theme:theme-011`, 250 Balance Coins) while offline. The user equipped it before reconnecting.
- After reconnect and a full app restart, the item remained owned/equipped, the local Balance Coin total remained stable, and Leaderboard Points were unchanged.
- The Testing database recorded exactly one `offline_spend` ledger row for `reward_purchase` / `theme:theme-011`, with a -250 coin delta. The opening import was 1,208, leaving the server wallet at 958. The device escrow showed 302 reserved, 250 spent and 52 remaining. No duplicate debit was present.

This is a successful end-to-end test of one Vault purchase on one Windows device. It does not validate every purchase category, all reward credits, cross-device behavior, or production readiness.

### Additional audit findings (2026-12-29)

- **Resolved by the server catalogue/receipt migrations below.** Purchase RPCs now validate amounts against `wallet_catalog_price` and atomically write the debit plus a server-owned receipt. The UI/native catalogue parity check returned zero mismatches across 180 entries. This is implemented and tested in Digital Balance Testing only.
- Journal cosmetics also use the generic offline debit path and keep ownership in per-device localStorage. Their current UI explicitly describes cosmetics as device-local; they are not cross-device inventory.
- **Resolved:** the unused local-only `spend_balance_coins` and `refund_balance_coins` Tauri commands and TypeScript wrappers were removed. Wallet spending is routed through the durable outbox.
- Offline Focus, Wellbeing and Challenge credits are formula-checked and capped server-side, but the underlying offline activity evidence remains client-reported rather than independently verifiable.
- Cross-device wallet reconciliation and server-owned inventory synchronization remain incomplete. The first registered device is currently the only device allowed to import/reconcile this legacy wallet.

### Native purchase catalogue parity cleanup (2026-12-29)

- Expanded the Rust `reward_price` allowlist to match the current UI catalogue for all 12 profile frames, 11 Focus effects, and 21 Focus alarms. Added unit tests for these IDs/prices, theme tier boundaries, and unknown-item rejection.
- Removed the unused local-only `spend_balance_coins` and `refund_balance_coins` Tauri commands and their TypeScript wrappers. The app had no current call sites for these generic mutations; wallet spending should go through the durable wallet outbox.
- The subsequent server catalogue/receipt migrations below make database prices authoritative and create ownership receipts atomically. Testing-project SQL and Windows app tests are recorded below; production cutover is still blocked by the outstanding limitations.


### Server catalogue purchase receipts (2026-12-29)

- Added `wallet_catalog_price(source_type, source_id)` as the canonical database price allowlist for the current 100 theme tiers, 12 profile frames, 11 Focus effects, 21 Focus alarms, and 36 Journal cosmetics. Prices were checked against the current Rust/UI catalogues; the Testing comparison query returned zero mismatches across all 180 entries.
- Added `wallet_purchase_receipts`: Vault rewards are account-scoped; Journal cosmetics are device-scoped. Paid offline/online purchase RPCs now compare the submitted amount with the database catalogue and atomically write the debit ledger entry plus ownership receipt.
- Added a historical receipt backfill from existing wallet purchase ledger rows where the registered device and canonical catalogue price match. Testing confirmed the existing Nebula Core Common purchase was backfilled as one account-owned receipt.
- Duplicate offline Vault purchases on another registered device now return `already_owned` without touching server escrow or charging the wallet. The client refunds the matching local pending debit and resets its local allowance to the server-reported value. Journal cosmetic receipts intentionally remain per-device.
- Added `wallet_get_purchase_inventory(device_id)` for account-owned Vault receipts plus the requesting device's Journal receipts. The current first-imported-device restriction still prevents a second device from completing wallet bootstrap, so full multi-device app inventory synchronization is not yet enabled.
- Testing migration `20261229123540_wallet_purchase_catalog_validation.sql` and follow-up `20261229124652_wallet_purchase_receipt_reconciliation.sql` are applied only to Digital Balance Testing. A rollback-only SQL test passed for first purchase, same-transaction retry, cross-device duplicate Vault handling without escrow mutation, device-scoped Journal purchases, wrong-price/unknown-item rejection, and inventory visibility. All test mutations rolled back.
- The follow-up correction was necessary because the first test exposed an incorrect attempt to add a duplicate purchase back into server escrow. The corrected function leaves server escrow unchanged; local refund plus authoritative allowance refresh is the recovery path.
- Current status after the latest follow-up: Windows build passed and Rust tests passed 10/10 on `e1aa8fe`; the branch head `eecd1e3` adds the already-owned SQL regression test, which passed. Three purchase types (Vault theme, Focus alarm, and Focus alarm bought while offline) were completed on one Windows device, synced, and remained owned after restart. The duplicate already-owned path has a rollback-only SQL regression test, but has not yet been exercised through the Windows app on a second device. Cross-device wallet bootstrap/reconciliation remains incomplete. Security-advisor findings have been reviewed at the permission level for wallet tables/RPCs, but the overall project advisor still reports existing warnings. Production remains untouched; this branch is not ready to merge/release.

## Multi-device snapshot reconciliation

- After a device is enrolled, account-scoped Vault rewards, themes, frames, effects, and Focus alarm ownership are refreshed from `wallet_get_purchase_inventory` and merged locally. Journal cosmetics remain device-scoped by design.

The server wallet can be shared by multiple registered devices without allowing each device to import its own local opening balance.

- The first registered device remains the only device allowed to perform the one-time legacy opening-balance import. That value is still marked as client-reported and unverified.
- A secondary device with a pristine local wallet (zero local coins, no pending wallet outbox, no local allowance, no prior reward-credit markers, no Focus/Wellbeing coin records, and only default free rewards) can adopt the server balance and version.
- Each enrolled device keeps its own server-reserved offline allowance. The sum of remaining allowances is reserved against the account balance, so one device cannot reserve coins already reserved by another.
- After pending wallet transactions have been acknowledged, the app replaces its local coin total with the server balance/version. It also refreshes this snapshot when the app regains focus or becomes visible.
- A secondary device with a pre-existing local balance, purchases, activity coin records, or pending transactions is deliberately not auto-merged. The app preserves its local data and blocks wallet use until that legacy state can be reconciled. This avoids silently discarding coins or importing the same legacy balance twice.
- Local snapshot application is atomic and rejects pending outbox entries, wrong account ownership, and balances outside the wallet's supported range.

This is a guarded multi-device path, not proof that every historical second-device state can be migrated automatically. Existing secondary devices with non-pristine local data still require an explicit recovery path.
