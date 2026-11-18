# MediFlow DZ — Current Device Reset & Reactivation

## Purpose

MediFlow DZ enforces the multi-device architecture:

`ONE COMMERCIAL LICENSE = ONE CLINIC = ONE ADMINISTRATOR + MULTIPLE EMPLOYEES + MULTIPLE COMPUTERS`

When a workstation changes hands (for example, an administrator finishes configuring a clinic on a computer and wants to hand that exact computer over to a secretary or doctor, or wants to re-test the fresh onboarding flow on a test PC), a normal logout (`Déconnexion`) is not enough because the computer remains bound to the clinic's local SQLite cache, branding cache, and stored license entry.

**Current Device Reset** (`device:reset-current`) makes **only the current computer** behave like a fresh MediFlow DZ installation ready to accept a license key again, without modifying or deleting anything in the clinic's shared Supabase backend.

---

## Normal Logout vs. Current Device Reset

| Aspect | Normal Logout (`Déconnexion`) | Current Device Reset (`Réinitialiser cet appareil`) |
| :--- | :--- | :--- |
| Active session token | Cleared | Cleared & signed out remotely (`POST /logout`) |
| Local SQLite database | Preserved | Flushed to Supabase, deleted, and cleanly reinitialized |
| Local clinic branding / product images | Preserved | Deleted (`branding/`, `product-images/`) |
| Stored license registration | Preserved | Cleared (`licenseCleared: true`, key removed) |
| Persistent `deviceId` (`license-config.json`) | Preserved | **Preserved** (never regenerated or revoked) |
| Shared Supabase clinic / patients / users | Preserved | **Untouched** (pending edits pushed first) |
| Post-action screen | Employee Login screen | Initial License Activation screen |
| Available to | All roles | **`ADMIN` only** |

---

## What Is Removed Locally vs. Preserved

### Removed on the Current Computer
- Active SQLite database file and WAL/SHM/journal sidecar files (reinitialized to a clean schema with the national medicine catalog and empty clinic tables).
- Clinic local image cache folders inside `userData`: `branding/` and `product-images/`.
- Active clinic license registration (`licenseKey`, `licenseType`, `status`, `activatedAt`, `expiresAt`, encrypted license payload) from `license-config.json`.
- Active in-memory / Realtime session state and browser storage clinic keys (`mediflow_dz_database_v1`, `mediflow_dz_session_v1`, `mediflow_cabinet_logo_v1`, etc.).

### Strictly Preserved
- **Shared Supabase Cloud Data**: `clinics`, `clinic_licenses`, `clinic_members`, `clinic_data` (all patients, consultations, prescriptions, appointments, billing), `clinic_devices`, and Supabase Storage attachments are **never** deleted.
- **Persistent `deviceId`**: `license-config.json` retains the machine's original `deviceId` so re-joining the clinic later reuses the same `clinic_devices` slot rather than consuming an extra device seat or failing `/verify`.
- **Commercial License Server**: Cloudflare `/devices/revoke` is **never** called.
- **Local Backups & System Config**: `backups/`, `pre-supabase-migration-backups/`, `central-backend-config.json`, `usb-scanner-identity.json`, `courier-credentials.json`, UI theme preference, and updater settings remain intact.

---

## Security & Data-Safety Guarantees

1. **Trusted Main-Process Enforcement**: All destructive reset logic runs in `electron/deviceReset.cjs` via IPC `device:reset-current` (`electron/main.cjs`), never directly from renderer storage code.
2. **Server-Side Admin Validation**: Before resetting, Electron calls `client.validateSession(token)` against Supabase, requiring `valid === true`, `session.role === 'ADMIN'`, and `session.deviceId === currentDeviceId`. Non-admin users (`DOCTOR`, `SECRETARY`) are blocked in both the UI and main process (`403`).
3. **Explicit Confirmation**: Requires typing `RESET` verbatim in uppercase.
4. **Sync-Before-Wipe Fail-Safe**: Calls `client.flushPendingSync()` and `client.syncUpReliable()` and verifies `pending_sync_queue` is empty (`0` items). If the workstation is offline or synchronization fails, the reset aborts cleanly with zero local data loss.

---

## Re-Activating & Switching Employees After Reset

1. Launch MediFlow DZ (or allow the automatic reload after reset completes) — the **License Activation** screen appears.
2. Enter the clinic's existing commercial license key.
3. MediFlow DZ recognizes the existing clinic (`requiresEmployeeLogin: true`) and routes directly to **Employee Login**.
4. Sign in with any active clinic employee account (e.g., `secretaire`, `drsalim`, or `admin`).
5. The full cloud database downloads into the clean local SQLite database and `clinic_devices` updates `member_id` / `last_username` on the same preserved `deviceId` slot.

---

## Automated Verification

Run the dedicated end-to-end test suite covering Admin/non-Admin RBAC, `RESET` confirmation validation, offline sync-failure protection, local SQLite & cache wipe, `deviceId`/cloud preservation, employee role switch upon re-onboarding, and normal logout regression checks:

```bash
npm run test:device-reset
```
