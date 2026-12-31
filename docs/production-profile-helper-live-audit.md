# Production Profile Helper RPC — Read-only Verification

Audit date: 2026-12-31

## Scope

Read-only inspection of Production project `aetmdiajbxsjbhvgxtva`. No database objects, data, grants, or migration history were changed.

## Live function definitions and permissions

| Function | Security mode | Owner | Current direct EXECUTE |
|---|---|---|---|
| `ensure_profile(text)` | SECURITY DEFINER; `search_path=public` | postgres | anon, authenticated, service_role |
| `handle_new_user()` | SECURITY DEFINER; `search_path=public` | postgres | PUBLIC, anon, authenticated, service_role |
| `set_profile_online_status(boolean)` | SECURITY DEFINER; `search_path=public` | postgres | anon, authenticated, service_role |

Observed body-level controls:

- `ensure_profile(text)` immediately rejects when `auth.uid()` is null. It writes the profile row using `auth.uid()`, not a caller-supplied user ID.
- `set_profile_online_status(boolean)` updates only the profile row where `id = auth.uid()`. Anonymous execution therefore does not target another user's row, but anonymous EXECUTE is unnecessary and should be revoked.
- `handle_new_user()` inserts a profile from the `NEW` auth user row. It is a trigger function, not an application RPC.

## Trigger verification

Production has an enabled, ordinary trigger:

```sql
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION handle_new_user();
```

The trigger is enabled (`tgenabled = 'O'`). A separate enabled auth-user trigger invokes `sync_profile_verification()`.

The direct EXECUTE ACL on a trigger function is distinct from its trigger invocation. Revoking API-role EXECUTE on `handle_new_user()` does not remove the existing trigger. Preserve and verify the trigger after the permission migration.

## Candidate migration assessment

Candidate source: `supabase/migrations/20261231130000_harden_profile_helper_rpc_permissions.sql`

- Revokes PUBLIC and anon execution on `ensure_profile(text)`, then explicitly retains authenticated execution.
- Revokes PUBLIC, anon and authenticated execution on `handle_new_user()`.
- Does not drop or alter the auth trigger.

This matches the observed Production function signatures and intended app access model. The current candidate desktop client contains no direct `ensure_profile` or `handle_new_user` RPC call, but authenticated access to `ensure_profile` is retained for compatibility.

## Remaining caution

Both helper functions are SECURITY DEFINER and owned by postgres. The inspected bodies contain the controls described above, but this audit is not a full review of every object they can reach, their trigger dependencies, or every SECURITY DEFINER function in Production. Keep the change in the coordinated, approved cutover bundle; do not apply it independently.

## Verification query for the approved cutover

After an authorized migration, verify:

1. `ensure_profile(text)`: authenticated EXECUTE remains; anon and PUBLIC EXECUTE are absent.
2. `handle_new_user()`: PUBLIC, anon and authenticated EXECUTE are absent.
3. `on_auth_user_created` remains enabled on `auth.users` and still invokes `handle_new_user()`.
4. A normal new-account signup creates its profile successfully in an app-level test.
5. Anonymous direct calls to either helper are denied.

No Production changes were made during this audit.
