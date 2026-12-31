# Production Online-Status RPC — Source/Live Drift Audit

Audit date: 2026-12-31

## Scope

Read-only comparison of Production's live `set_profile_online_status(boolean)` function against the current repository source on `feature/wrapped-polish`. No Production changes were made.

## Source file and intended definition

Repository source: `supabase/migrations/notification_presence_rpc_v2.sql`  
Blob: `63d306cd03e8e9df7a562933a930bbbedc26a556`

The source defines `set_profile_online_status(boolean)` as:

- `SECURITY INVOKER`
- `SET search_path = public`
- Updates `profiles` only where `id = auth.uid()`
- When enabling status, sets `last_seen_at = now()`; when disabling, preserves the prior `last_seen_at`
- Revokes PUBLIC EXECUTE and grants authenticated EXECUTE

## Production live definition

Read-only catalog inspection returned:

- `SECURITY DEFINER`, owner `postgres`
- `SET search_path TO 'public'`
- Updates `profiles` only where `id = auth.uid()`
- Sets `last_seen_at = now()` when enabling and `NULL` when disabling
- Current EXECUTE ACL includes `anon`, `authenticated`, and `service_role` (plus owner); PUBLIC is not listed in the explicit ACL.

The live Production definition therefore differs from repository source in at least two material ways: SECURITY DEFINER versus SECURITY INVOKER, and clearing last_seen_at versus preserving it on disable.

## Relevant RLS state

Production `profiles` policies observed:

- Authenticated leaderboard read policy: `USING (true)`
- Authenticated own-profile insert: `WITH CHECK (auth.uid() = id)`
- Authenticated own-profile update: `USING (auth.uid() = id)` and `WITH CHECK (auth.uid() = id)`

The live function's `auth.uid()` predicate limits its update target to the caller's own profile. However, its SECURITY DEFINER status bypasses ordinary table RLS checks and should not be treated as equivalent to the SECURITY INVOKER source.

## Historical migration provenance

Production migration history contains `20261208061728 harden_online_status_rpc`, but the current repository branch has no source file with that filename, and GitHub path history lookup did not find a committed file at that path. The current repository's `notification_presence_rpc_v2.sql` is not byte- or behavior-equivalent to the live Production definition.

The exact SQL applied under the historical Production migration version is therefore **unresolved**. Do not infer its content from the migration name, and do not insert a replacement history row or replay the current source file over Production.

## Cutover implications

- Keep the coordinated candidate migration's explicit revoke of `anon` on `set_profile_online_status(boolean)`; preserve authenticated EXECUTE for the current app.
- Do not change SECURITY DEFINER to SECURITY INVOKER or alter last-seen semantics in the same permissions-only migration without a separately reviewed behavior decision.
- Before any Production rollout, decide whether disabling online status should clear `last_seen_at` or preserve it, and test the intended behavior in Testing.
- Resolve whether the live SECURITY DEFINER form is intentional. If retained, keep the pinned search path and self-only `auth.uid()` predicate, and review all referenced objects and grants. If changed to SECURITY INVOKER, verify authenticated UPDATE privileges and RLS behavior end-to-end.
- Keep the migration-history entry classified as **history present; source SQL unavailable; live definition drift confirmed** until the original SQL is recovered or a documented replacement final-state migration is approved.

## Verification after any future approved change

Re-query `pg_get_functiondef`, `prosecdef`, `proconfig`, and ACLs; verify the desired last-seen behavior; test enabling/disabling from two separate authenticated accounts to confirm each can affect only its own row; verify anonymous EXECUTE is denied while authenticated app calls still work.

No Production schema, function, permission, data, or migration-history changes were made.
