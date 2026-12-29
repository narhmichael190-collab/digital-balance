# Balance Coin wallet redesign

Status: architecture baseline only. This document does not change runtime behavior or any database.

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

When online, purchases and exchanges use server RPCs directly. Each RPC atomically checks the authoritative unreserved balance, appends a ledger entry and updates any related ownership/points records. A lost response is retried with the same idempotency key.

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

- Testing-only SQL foundation exists for server wallet state, device registration, escrow allowances, offline debits and atomic online debits.
- `wallet_spend_online` is applied to Digital Balance Testing and passed a rollback-only test covering escrow protection, successful debit, same-ID retry and overspend rejection.
- The Tauri tracker now has a backward-compatible durable `wallet_outbox` and persisted Wellbeing completion history. Focus and Wellbeing reward completion writes a stable transaction ID and source metadata in the same atomic local file write as the local coin credit.
- Failed local persistence rolls back the in-memory wallet change and reports an error; outbox entries are only removable through an explicit acknowledgement command intended to be called after server acceptance.
- Legacy tracker JSON defaults the new outbox to empty and legacy Focus session IDs to empty strings. Rust unit tests cover legacy deserialization and outbox persistence.
- The client has not yet synced these outbox entries to Supabase. No spending, reward, or ownership UI path has been switched to the server wallet yet. Existing local wallet behavior remains active until the complete sync and reconciliation flow is implemented and tested.

- Typed Supabase client wrappers now expose device registration, wallet state reads, offline allowance reservation, offline spend application and online spend. The wallet shares the existing stable activity-reward device UUID, avoiding a second device identity.
- These wrappers are groundwork only: they are not yet called by purchase/exchange flows, and no existing local coin balance is overwritten or imported.

- A one-time legacy opening-balance RPC is now implemented on the Testing branch. It accepts a client-reported local balance only from the first registered device, only while the server wallet has no ledger activity, and only once per account. The server stores the amount, import UUID, timestamp and device; identical retries are idempotent, while a second device or changed amount is rejected. A zero balance is also marked as imported so a later device cannot claim a nonzero legacy balance.
- Legacy opening balances are explicitly marked as client-reported and not independently verifiable. This is the least disruptive cutover option because old balances have no complete trusted server ledger; it prevents duplicate imports but cannot prove the old local value was untampered. The import RPC has been applied only to Digital Balance Testing and passed a rollback-only SQL test. The client wrapper exists, but app startup does not invoke it yet.

- Added a server RPC to sync activity reward coins into the central wallet only after the existing local delivery has been confirmed. It reads the coin amount from the server-owned activity claim row, credits each claim by its unique claim UUID, and ignores claims created before the legacy opening-balance import timestamp (those are already represented in the imported balance). The app invokes this sync after processing activity reward deliveries; failure leaves the claim eligible for a later idempotent retry.
- The activity reward wallet-credit RPC was applied only to Digital Balance Testing. A rollback-only test passed: a delivered post-import 10-coin claim credited exactly once, a repeated sync made no second credit, and follow-up checks confirmed the synthetic claim and ledger entry were rolled back. This test used SQL Editor claim-context simulation, not a real authenticated PostgREST JWT test.

- App startup now registers the authenticated device, checks server-side import status, and performs the one-time import from the local saved Balance Coin total only when no import exists. It uses a stable per-account import UUID so a network retry cannot create a second import. The app verifies the importing device and reads the server wallet state, but deliberately does not overwrite local coins when balances differ or the import belongs to another device. That mismatch is surfaced rather than silently destroying local value.
- Activity reward delivery waits for wallet bootstrap before processing grants, preventing the first opening-balance import from racing with newly delivered activity rewards. The import-status RPC and test were applied to Digital Balance Testing. The rollback-only test passed and follow-up checks showed zero persisted import marks/ledger rows; the RPC is executable by authenticated only (anon/public denied).
- Multi-device wallet reconciliation and all legacy transaction paths are still incomplete. In particular, existing Focus/Wellbeing local credit outbox items are not yet accepted as server credits, and purchase/spend operations are not yet wired to offline allowances. The app currently keeps local balances untouched when it cannot prove a safe reconciliation.

- New purchases through the Vault (including Focus alarms) and Journal cosmetics now deduct locally only when covered by the device's server-reserved offline allowance. Each debit and ownership change is persisted atomically with a unique transaction ID in the local outbox. The app initially reserves up to 25% of the server wallet balance, capped at 500 coins, and can reserve an additional amount online when a purchase needs it. This leaves most of the wallet unreserved for other online spending while allowing limited offline purchases.
- Pending debit transactions sync through the server's existing escrow-backed, idempotent offline-spend RPC. A transaction is removed from the local outbox only after the server accepts it; retries return the existing ledger result without charging twice. The local allowance is recalculated from the server's remaining reservation minus still-pending local debits.
- Focus and Wellbeing local reward credits now sync through a new server RPC. It checks the Focus points/coin formula or the fixed Wellbeing activity/duration/coin formula, validates the device and wallet import, and uses transaction IDs for idempotency. Because these activities may have been completed offline, the server cannot independently verify the completion itself; it applies rolling 24-hour caps (20,000 Focus coins and 500 Wellbeing coins) to limit abuse. This is a bounded client-reported reward path, not equivalent to server-verified Focus leaderboard sessions.
- Rollback-only Testing SQL passed for offline spending (escrow, idempotency and overspend rejection) and offline Focus/Wellbeing credit sync (formula validation, retry safety and invalid amount rejection). SQL Editor tests simulate the authenticated user claim and are not full PostgREST JWT integration tests.
