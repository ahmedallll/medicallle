# MediFlow DZ — Multi-Device License System Architecture & Verification Guide

## 1. Intended Workflow (`1 Commercial License = 1 Clinic = 1 Admin + Multiple Employees + Multiple PCs`)

1. **PC1 (Administrator)**
   - Enters commercial license key -> `POST /clinic-public/license/activate`.
   - `clinic-public` calls Cloudflare Worker `POST /activate` with PC1's unique `deviceId`.
   - No clinic exists in Supabase for that key -> returns `{ valid: true, isNewClinic: true, isExistingClinic: false, requiresClinicSetup: true, requiresEmployeeLogin: false, isDeviceRegistered: false, setupAuthorizationToken }`.
   - Admin completes `FirstRunSetupWizard` -> `POST /clinic-public/clinic/setup` creates **1 clinic**, **1 `ADMIN` account**, binds JWT session to PC1's `deviceId`, and registers PC1 in `clinic_devices`.
   - Admin creates `DOCTOR` and `SECRETARY` accounts via **Gestion des utilisateurs** (`POST /clinic-api/users`).

2. **PC2, PC3, ... (Employee Workstations)**
   - Each machine automatically creates & persists its own unique `TECHDESK-DZ-<uuid>` in `%APPDATA%/MediFlow DZ/license-config.json` (static `'DEV-LOCAL-01'` fallback is eliminated).
   - Employee enters the **same commercial license key** -> `POST /clinic-public/license/activate`.
   - Because PC2 is not yet an active device in `clinic_devices`, `clinic-public` calls Worker **`POST /activate`** (not `/verify`), detects the existing clinic in Supabase, and returns:
     ```json
     {
       "valid": true,
       "isExistingClinic": true,
       "isNewClinic": false,
       "requiresClinicSetup": false,
       "requiresEmployeeLogin": true,
       "isDeviceRegistered": false,
       "clinic": { "id": "...", "clinicName": "...", "doctorName": "...", "specialty": "...", "licenseKey": "..." }
     }
     ```
   - `clinic_devices` is **NOT** modified until authentication succeeds.
   - `StartupSplashScreen` displays the employee login screen (`App.tsx` blocks `FirstRunSetupWizard` whenever `isExistingClinicLicense` is true, and cancelling resets the license cleanly).
   - Employee submits credentials -> `POST /clinic-public/auth/login` verifies the license against the Worker, authenticates Supabase Auth (or migrates salted-scrypt legacy password), binds JWT `session_id` to `deviceId` (fail-closed with `signOut` rollback on error), upserts `clinic_devices` (`registered_at` preserved across repeat logins/user switches), loads `clinic_data`, and returns session + initial snapshot.

3. **App Restarts & Employee Switches on Registered PCs**
   - Startup `license:verify` checks `clinic_devices` -> calls Worker `POST /verify` for active registered devices, or allows bounded 24h offline grace only when offline with valid local expiry.
   - Switching from Secretary to Doctor on PC2 updates `member_id` and `last_username` on the existing `clinic_devices` row without duplicating rows.

---

## 2. Production Supabase Configuration & Packaging

- Build-time script `scripts/prepare-supabase-config.cjs` reads `MEDIFLOW_SUPABASE_URL` and `MEDIFLOW_SUPABASE_PUBLISHABLE_KEY`, validates them with `electron/central-config.cjs` (refusing placeholders, insecure URLs, or `sb_secret_` / `service_role` keys), and writes `build-resources/central-backend-config.json` (gitignored).
- `package.json` `build.extraResources` bundles `build-resources/central-backend-config.json` into `resources/central-backend-config.json`.
- `electron/central-config.cjs` **fails closed** when `app.isPackaged === true` if no valid remote config or explicit `intentionalLocalBuild: true` (`npm run electron:dist:local`) is present — preventing silent fallback to local SQLite mode on customer PCs.

---

## 3. Manual Verification Procedure for the Live External Cloudflare Worker

> **Important**: Automated tests in this repository use an in-memory HTTP mock for the Cloudflare Worker (`mockWorkerFetch`) and in-memory Supabase state. They **do not** verify the live external Worker deployment at `https://techdesk-license-api.ahmedmeraimi685.workers.dev`.

Before deploying to customer clinics, run the following live checks with a test commercial license key (`MFDZ-TEST-...`):

1. **PC1 `/activate` (Device 1)**:
   ```bash
   curl -s -X POST "https://techdesk-license-api.ahmedmeraimi685.workers.dev/activate" \
     -H "Content-Type: application/json" \
     -d '{"licenseKey":"<YOUR_TEST_KEY>","deviceId":"TEST-PC1-DEVICE-001"}'
   ```
   Expected: HTTP `200`, `"valid": true`.

2. **PC2 `/activate` (Device 2 with the SAME license key)**:
   ```bash
   curl -s -X POST "https://techdesk-license-api.ahmedmeraimi685.workers.dev/activate" \
     -H "Content-Type: application/json" \
     -d '{"licenseKey":"<YOUR_TEST_KEY>","deviceId":"TEST-PC2-DEVICE-002"}'
   ```
   Expected: HTTP `200`, `"valid": true` (must NOT reject Device 2 when below `maxDevices`).

3. **PC2 `/verify` (After PC2 `/activate`)**:
   ```bash
   curl -s -X POST "https://techdesk-license-api.ahmedmeraimi685.workers.dev/verify" \
     -H "Content-Type: application/json" \
     -d '{"licenseKey":"<YOUR_TEST_KEY>","deviceId":"TEST-PC2-DEVICE-002"}'
   ```
   Expected: HTTP `200`, `"valid": true`.

4. **Device Seat Limit Test** (if license has `maxDevices: N`):
   Call `POST /activate` with an `(N+1)`th `deviceId` -> confirm Worker returns HTTP `403`/`409` with `"valid": false` and `DEVICE_LIMIT_REACHED` / clear error message.

---

## 4. Verification Scope Summary

> **Important**: Mocked (`test:supabase`) and Express `CentralBackend` tests (`test:three-computers`, `test:ipc-multidevice`, `test:e2e-multidevice`) **do not** prove that a deployed Supabase project or live Cloudflare Worker works end-to-end. Use `npm run test:supabase-multidevice` with staging credentials to verify a real deployed Supabase backend.

| Script | Scope & Backend Under Test | External / Live Prerequisite |
|--------|-----------------------------|------------------------------|
| `npm run test:supabase` | Supabase Edge Function handlers (`clinic-public`, `clinic-api`), OCC sync, RBAC, fail-closed login rollback, and pending device auth tested with an **in-memory Supabase/Worker mock** | None (offline handler/unit integration) |
| `npm run test:three-computers` | Legacy **Express `CentralBackend`** (`electron/centralBackend.cjs`) + `ClinicSyncClient` 3-PC simulation | None (local Express simulation; not Supabase) |
| `npm run test:ipc-multidevice` | **Electron IPC / local Express `CentralBackend`** + `ClinicSyncClient` multi-device sync, RBAC, and device revocation | None (local Express simulation; not Supabase) |
| `npm run test:e2e-multidevice` | **Express `CentralBackend`** + `ClinicSyncClient` + `electron/database.cjs` end-to-end multi-device lifecycle | None (local Express simulation; not Supabase) |
| `npm run test:supabase-multidevice` | **Real deployed Supabase staging project** (`clinic-public` + `clinic-api` + live Cloudflare Worker) with `SupabaseSyncClient` and 3 isolated SQLite DBs + persistent Device IDs | Requires `MEDIFLOW_STAGING_SUPABASE_URL`, `MEDIFLOW_STAGING_SUPABASE_PUBLISHABLE_KEY`, and disposable `MEDIFLOW_STAGING_LICENSE_KEY` (returns `SKIPPED` if absent) |
| `npm run test:central-config` | Production packaging (`scripts/prepare-supabase-config.cjs`), packaged-first precedence, explicit `userOverride` markers, conflict detection, and safe diagnostics | Supply real `MEDIFLOW_SUPABASE_URL` & `MEDIFLOW_SUPABASE_PUBLISHABLE_KEY` when running `npm run electron:dist` |

