# Cloudflare License Worker — Multi-Device Contract Requirements

> **External Service Notice**  
> The Cloudflare Worker deployed at `https://techdesk-license-api.ahmedmeraimi685.workers.dev` is **external to this repository**. The MediFlow DZ codebase calls this Worker from the Supabase Edge Function `clinic-public` (`supabase/functions/_shared/licenseWorker.ts`), and enforces multi-device clinic membership, employee authentication, and device registration inside Supabase.  
> Because the Worker source code is maintained outside this repository, the requirements below must be verified / implemented directly in your Cloudflare Worker project before going live with multi-PC installations.

---

## 1. Endpoints Called by MediFlow DZ

`clinic-public` sends `POST` requests with `Content-Type: application/json`:

- `POST /activate` — `{ "licenseKey": "MFDZ-...", "deviceId": "TECHDESK-DZ-..." }`
- `POST /verify` — `{ "licenseKey": "MFDZ-...", "deviceId": "TECHDESK-DZ-..." }`

---

## 2. Exact Required Multi-Device Behavior

### A. Same License Allowed Across Authorized Clinic Devices (`POST /activate`)
When **ONE commercial license = ONE clinic**, multiple clinic computers (`PC1 Admin`, `PC2 Secretary`, `PC3 Doctor`, etc.) submit the **same `licenseKey`** with **different unique `deviceId` values**.

- **PC1 (First computer)**: `POST /activate` activates the license, binds `PC1.deviceId` to `licenseKey`, and returns `200 OK`.
- **PC2, PC3, ... (Subsequent computers for the same clinic)**: `POST /activate` with the same `licenseKey` and a new `deviceId`:
  - **MUST NOT** reject the request as *"already activated on another computer"* while the license's `maxDevices` / seat limit is not exceeded.
  - **MUST** idempotently record `deviceId` in the Worker's active devices set for that license key (so repeated `/activate` calls from the same `deviceId` do not consume an extra seat).
  - **MUST** return `200 OK` with `{ "valid": true, ... }`.

### B. Device Limit Enforcement
If the license plan defines a maximum number of computers (`maxDevices`), and an **additional unactivated `deviceId`** calls `POST /activate` once `activeDevices >= maxDevices`:

- Return HTTP `403` (or `409`) with:
  ```json
  {
    "valid": false,
    "code": "DEVICE_LIMIT_REACHED",
    "isDeviceLimitReached": true,
    "maxDevices": 5,
    "activeDevices": 5,
    "error": "Nombre maximum d'appareils atteint (5/5) pour cette licence."
  }
  ```

> **How MediFlow DZ consumes this response**: `supabase/functions/_shared/licenseWorker.ts` (`isWorkerDeviceLimitResponse`) detects `isDeviceLimitReached`, `code: "DEVICE_LIMIT_REACHED"`, HTTP `409`, or device-limit messages and surfaces `isDeviceLimitReached: true`, `maxDevices`, and `activeDevices` cleanly to the desktop UI (`StartupSplashScreen.tsx`).

### C. Verification Across Startup, Repeated Activation & Employee Login (`POST /verify`)
- Called by `clinic-public` on:
  1. Initial pre-activation check during `/license/activate` (if the Worker confirms `deviceId` is already activated for `licenseKey`, `clinic-public` reuses that result cleanly without calling `/activate` or consuming another seat).
  2. Repeated `/license/activate` clicks / retries when an unconsumed, unexpired pending device authorization already exists in Supabase (`clinic_pending_device_authorizations`).
  3. Startup / session renewal via `/license/verify` (including restarts on PC2/PC3 prior to employee login).
  4. Employee login via `/auth/login` (for both registered active devices and unregistered devices holding a valid pending authorization — `/auth/login` **never** calls `POST /activate`).
- New unactivated computers (`PC2`, `PC3`) entering an existing license call **`POST /activate` at most once** via `clinic-public/license/activate` only when `POST /verify` confirms the `deviceId` has not yet been activated for that license.
- `POST /verify` checks:
  1. `licenseKey` exists, is not revoked, and is not expired (`expiresAt` UTC ISO / datetime).
  2. `deviceId` belongs to the set of activated devices for `licenseKey` (or returns `403 { "valid": false }` when that `deviceId` has not yet been activated on the Worker).

### D. Required JSON Fields on Success (`200 OK`)
```json
{
  "valid": true,
  "licenseType": "lifetime",
  "status": "active",
  "activatedAt": "2026-11-17T10:00:00.000Z",
  "expiresAt": null,
  "maxDevices": 5,
  "activeDevices": 2
}
```
- `expiresAt` (`null` for lifetime licenses, ISO-8601 UTC or SQLite UTC datetime string for timed/trial licenses).
- `status`: `"active"` (return `valid: false` with HTTP `403` if revoked or suspended).

---

## 3. Why Supabase + Worker Both Matter

| Layer | Responsibility |
|-------|----------------|
| **Cloudflare Worker** | License authenticity, trial/lifetime expiration, license revocation, and commercial `maxDevices` seat cap across computers. |
| **Supabase (`clinic-public` & `clinic-api`)** | 1 Clinic per License, Employee Auth (Admin / Doctor / Secretary), Session-to-Device JWT binding (`session_devices`), `clinic_devices` tracking & Admin device revocation, RBAC, and clinical data sync. |
