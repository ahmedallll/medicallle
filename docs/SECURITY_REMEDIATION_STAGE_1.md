# MediFlow DZ — Stage 1 Supabase Security Remediation Report

## Overview

This document summarizes the critical security repairs completed across the MediFlow DZ Supabase Edge Functions, PostgreSQL atomic RPCs, and Electron synchronization client without altering existing historical migrations (`202611170001`, `202611170002`, `202611170003`) or redesigning the multi-device Supabase architecture.

---

## Remediated Vulnerabilities

### 1. Local-to-Supabase Migration Bypass & Credential Integrity
- **Previous Risk**:
  - `/migration/preview` permitted migration when `workerRes.isUnavailable` was truthy (`workerRes.valid || Boolean(workerRes.isUnavailable)`).
  - `/migration/execute` did not require a prior single-use migration authorization token, trusted client-supplied `body.licenseData`, and allowed bypassing local scrypt password verification when hashes were short/absent.
  - **Discovered Client Bug**: `electron/supabaseSyncClient.cjs` queried non-existent columns (`id`, `display_name`, `role`, `is_active`, `requires_password_change`) on SQLite `user_credentials` inside an empty `catch {}`, silently discarding all legacy password hashes/salts during local-to-cloud migration.
- **Remediation**:
  - `/migration/preview` (`supabase/functions/clinic-public/handler.ts`): Requires `licenseKey` + `deviceId`, verifies directly against the official Worker (`callWorkerVerify`), fails closed (`503` when unavailable, `403` when invalid/revoked/expired), and issues a single-use 15-minute `mig-...` token stored in `clinic_setup_authorizations` only when no clinic exists and `workerRes.valid === true`.
  - `/migration/execute`: Enforces a valid unused, unexpired, license-and-device-bound `migrationAuthorizationToken` (`mig-...`), checks duplicate clinic (`409`), independently re-verifies the license with the Worker before creating any Auth or DB records, derives license metadata exclusively from Worker responses, requires valid local scrypt `legacyPasswordHash` (>= 64 hex chars) + `legacyPasswordSalt` (>= 16 hex chars) verified via `verifyLegacyScryptPassword`, validates `deletedRecords`, and consumes the `mig-...` token atomically inside `migrate_existing_clinic_tx`.
  - `electron/supabaseSyncClient.cjs`, `electron/main.cjs`, `src/types/electron.d.ts`, `src/components/settings/SettingsView.tsx`: Propagates `migrationAuthorizationToken` across preview and execute steps, fixes the SQLite `user_credentials` join/column selection (`must_change_password`), and surfaces server JSON error messages on 5xx responses.

### 2. Device Binding, Member Ownership & Fail-Closed Auth Context
- **Previous Risk**:
  - `resolveAuthenticatedContext` in `supabase/functions/_shared/authContext.ts` skipped device checks if `X-Device-Id` was omitted, allowed unknown devices, ignored `clinic_devices` query errors, did not check device ownership (`member_id`) or session-to-device binding, and updated `last_activity_at` before complete validation.
- **Remediation**:
  - `X-Device-Id` is mandatory (`401` if missing).
  - `clinic_devices` lookup fails closed on DB error (`503`), rejects unknown devices (`403`), enforces `devRow.clinic_id === member.clinic_id` (`403`), rejects `revoked` (`403`, `isRevoked: true`) and non-`active` devices, and enforces `devRow.member_id === member.id` (`403`).
  - JWT `session_id` is bound to `deviceId` in `auth.users.user_metadata.session_devices` on `/clinic/setup`, `/auth/login`, `/auth/forced-password-change`, and `/migration/execute`, and cleaned up on `/logout` and `/devices/revoke`.
  - `last_activity_at` is updated only after all authentication, member, device, and password-state checks pass.

### 3. Strict Secret / Public Key Separation & Rotation Dictionary Support
- **Previous Risk**:
  - `supabase/functions/_shared/supabaseAdmin.ts` fell back from `SUPABASE_ANON_KEY` to `SUPABASE_SERVICE_ROLE_KEY` in `createPublicAuthClient()`, risking elevated key usage in public password sign-in flows.
  - Newer Supabase key environment variables (`SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and JSON dictionary vars `SUPABASE_PUBLISHABLE_KEYS`, `SUPABASE_SECRET_KEYS`) were not supported.
- **Remediation**:
  - Extracted `supabase/functions/_shared/supabaseEnv.ts`:
    - `getSupabaseAdminEnv()` resolves `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY` / `SUPABASE_SECRET_KEYS`.
    - `getSupabasePublicEnv()` resolves `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_ANON_KEY` / `SUPABASE_PUBLISHABLE_KEYS`, strictly **never** falls back to secret keys, and rejects any `sb_secret_*` or `role: "service_role"` JWT passed as a public key.
  - Updated `supabase/functions/_shared/supabaseAdmin.ts` to delegate exclusively to `supabaseEnv.ts`.

### 4. Table Allowlists, Sync & Deletion RBAC, and Owner/Last-Admin Protections
- **Previous Risk**:
  - `/records/delete` accepted arbitrary `tableName` strings and lacked strict role/user deletion enforcement.
  - `/data/sync` did not validate `deletedRecords` table allowlists or role permissions prior to RPC execution, and needed hardened non-admin filtering for `clinicalTemplates` and `users`.
- **Remediation**:
  - `supabase/functions/_shared/sanitize.ts`: Added `ALLOWED_SYNC_TABLES`, `isAllowedSyncTable()`, `canRoleDeleteTable()`, `validateDeletedRecordsForRole()`, `validateStorageAttachmentPath()`, and `generateInternalAuthEmail()`. Strengthened `validateSyncRbac()` so `SECRETARY` cannot alter `consultations`, `prescriptions`, or `clinicalTemplates`, and non-`ADMIN` accounts cannot tamper with or add `users` records while avoiding false conflicts on unchanged fields.
  - `supabase/functions/clinic-api/handler.ts`:
    - `/records/delete` validates `isAllowedSyncTable` (`400` on unknown tables), enforces `canRoleDeleteTable` (`403` for non-`ADMIN` deleting `users` or `SECRETARY` deleting clinical tables), enforces clinic owner & last active admin protection, and removes member/Auth entries when an admin deletes an employee.
    - `/data/sync` validates all `deletedRecords` tombstones via `validateDeletedRecordsForRole` and `checkUserDeletionAllowed` prior to calling `sync_clinic_data_atomic`.

### 5. Private Attachment Path Canonicalization & Deletion Authorization
- **Previous Risk**:
  - `/attachments/delete` and `/attachments/sign-download` relied only on a prefix check without strict path structure validation, and any role (including `DOCTOR`/`SECRETARY`) could delete attachments.
- **Remediation**:
  - `validateStorageAttachmentPath()` enforces exact canonical 4-segment paths (`<clinicId>/<patientId>/<attachmentId>/<fileName>`) with no traversal segments (`..`), URL encoding tricks, or backslashes.
  - `/attachments/delete` (`clinic-api/handler.ts`) restricts deletion strictly to `ctx.role === 'ADMIN'` (`403` otherwise), validates canonical path (`403`), and confirms the `storagePath` exists in `clinic_data.database_data.medicalAttachments` (`404` otherwise) before removing from Storage and writing an audit log entry.

### 6. Additive PostgreSQL Hardening Migration
- Created `supabase/migrations/202611170004_security_hardening.sql` (migrations `001`–`003` left untouched):
  - Pins `SET search_path = public` on `normalize_sync_table_name` and adds `is_allowed_sync_table`.
  - Hardens `sync_clinic_data_atomic` and `delete_clinic_record_atomic` with authoritative DB lookup of active `clinic_members.role`, active member-bound `clinic_devices` verification, table allowlists, RBAC, and owner/last-admin guards.
  - Drops the unhardened 17-argument `migrate_existing_clinic_tx` overload and replaces it with the 18-argument version requiring an unused, unexpired, license-and-device-bound `mig-...` token in `clinic_setup_authorizations` and allowlisted `p_deleted_records`.
  - Revokes `EXECUTE` on all privileged functions from `PUBLIC`, `anon`, and `authenticated`, granting execution strictly to `service_role`.

---

## Affected Files

- `supabase/functions/_shared/supabaseEnv.ts` *(new)*
- `supabase/functions/_shared/supabaseAdmin.ts`
- `supabase/functions/_shared/authContext.ts`
- `supabase/functions/_shared/sanitize.ts`
- `supabase/functions/_shared/licenseWorker.ts`
- `supabase/functions/_shared/rateLimit.ts`
- `supabase/functions/clinic-public/handler.ts` *(new)* & `supabase/functions/clinic-public/index.ts`
- `supabase/functions/clinic-api/handler.ts` *(new)* & `supabase/functions/clinic-api/index.ts`
- `supabase/migrations/202611170004_security_hardening.sql` *(new)*
- `electron/supabaseSyncClient.cjs`
- `electron/main.cjs`
- `src/types/electron.d.ts`
- `src/components/settings/SettingsView.tsx`
- `scripts/test-supabase-integration.ts`

---

## Verification Scope & Deployment Notes

- **Verified Locally**:
  - `npm run test:supabase` executes the real `createClinicPublicHandler`, `createClinicApiHandler`, `supabaseEnv`, `SupabaseSyncClient`, and SQLite migration integration against an in-memory Supabase/PostgREST/Auth/Storage test harness covering all 19 Stage 1 security scenarios.
- **Not Executed in Build Sandbox (Manual Deployment Required)**:
  - The Deno CLI and remote Supabase CLI deployment were not executed against the live Supabase project in this sandbox.
  - Before going live, apply the additive database migration and redeploy the Edge Functions:
    ```bash
    supabase db push
    supabase functions deploy clinic-public clinic-api
    ```
