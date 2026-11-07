# TechDesk DZ — USB-Tethered Android Scanner Protocol Specification (v1.0.0)

This document provides the complete technical specification for developing the native companion Android barcode-scanner application for **TechDesk DZ**.

The companion application communicates **directly with the desktop computer over a local USB-tethered network connection**. It operates completely offline without internet access, without cloud relays, without Bluetooth, and without requiring local HTTPS certificates.

---

## 1. Architecture Overview

```
 ┌─────────────────────────────────────────────────────────┐
 │               Android Phone (Native App)                │
 │  - CameraX Rear Camera Live Preview                     │
 │  - Continuous Multi-Format Barcode Engine               │
 │  - Subnet Auto-Discovery via HTTP Probe                 │
 │  - Encrypted Keystore for Device Credentials            │
 └────────────────────────────┬────────────────────────────┘
                              │
                    USB Cable (USB Tethering)
               Virtual Network Interface (RNDIS)
            Default Subnet: 192.168.42.x / 192.168.44.x
                              │
 ┌────────────────────────────▼────────────────────────────┐
 │               Windows PC (TechDesk DZ)                  │
 │  - Standalone Local Scanner HTTP Service (0.0.0.0:3000) │
 │  - Permanent Installation Identity (TDZ-XXXXXX)         │
 │  - Single-Use 5-Minute Pairing Code Verification        │
 │  - Bounded Scan Deduplication (scanId)                  │
 │  - Direct Ingestion to POS & Product Catalog            │
 └─────────────────────────────────────────────────────────┘
```

---

## 2. Permanent Installation Identity

Each TechDesk DZ installation maintains a persistent, unique identity stored in the user-data directory (`usb-scanner-identity.json`).

| Field | Format | Example | Description |
| :--- | :--- | :--- | :--- |
| `installationId` | UUID v4 | `8f2d6541-7910-482a-9e53-61a7a02c842b` | Internal immutable identifier |
| `installationReference` | `TDZ-[2-9A-Z]{6}` | `TDZ-A7K29M` | Human-readable pairing identifier displayed in Settings |

- The **installation reference** is strictly an identifier used for discovery and pairing target confirmation. It is never used as an authentication credential.
- It survives regular application updates, PC reboots, and database transactions.

---

## 3. Protocol Endpoints Specification

### 3.1. Identify Endpoint

Probe endpoint used by the Android app during local subnet scanning to discover and match the target TechDesk DZ PC.

- **URL:** `GET /api/usb-scanner/identify`
- **Authentication:** None (Public local endpoint)
- **Response Headers:** `Content-Type: application/json`, `Access-Control-Allow-Origin: *`

**Response (`200 OK`):**
```json
{
  "appName": "TechDesk DZ",
  "protocolVersion": "1.0.0",
  "installationReference": "TDZ-A7K29M",
  "ready": true,
  "serverTime": 1740000000000
}
```
*Note: This endpoint exposes no sensitive business records, customer details, or database contents.*

---

### 3.2. Pairing Endpoint

One-time authorization of the native Android companion app.

- **URL:** `POST /api/usb-scanner/pair`
- **Authentication:** None (Validated by one-time 6-digit code)
- **Request Body:**
```json
{
  "installationReference": "TDZ-A7K29M",
  "pairingCode": "849201",
  "deviceName": "Samsung Galaxy S22",
  "deviceModel": "SM-S901B"
}
```

**Success Response (`200 OK`):**
```json
{
  "success": true,
  "deviceId": "dev_a1b2c3d4e5f67890",
  "deviceToken": "tdz_sec_9f8e7d6c5b4a3928170e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c",
  "installationReference": "TDZ-A7K29M",
  "protocolVersion": "1.0.0"
}
```

**Error Responses:**
- `401 Unauthorized` (`INVALID_CODE` or `CODE_EXPIRED`): Pairing code incorrect or older than 5 minutes.
- `404 Not Found` (`INSTALLATION_NOT_FOUND`): The provided reference does not match this PC.
- `429 Too Many Requests` (`RATE_LIMITED`): 5 consecutive failed attempts trigger a 15-minute lockout to prevent brute-force guessing.

---

### 3.3. Heartbeat Endpoint

Periodic keepalive and context check.

- **URL:** `POST /api/usb-scanner/heartbeat`
- **Headers:** `Authorization: Bearer <deviceToken>`
- **Request Body:** `{}`

**Response (`200 OK`):**
```json
{
  "success": true,
  "activeContext": "pos",
  "serverTime": 1740000030000
}
```

**Error Responses:**
- `401 Unauthorized`: Token is invalid, expired, or has been revoked by the merchant in Settings.

---

### 3.4. Barcode Scan Submission Endpoint

Transmits decoded barcode data directly to the desktop application.

- **URL:** `POST /api/usb-scanner/submit`
- **Headers:** `Authorization: Bearer <deviceToken>`
- **Request Body:**
```json
{
  "scanId": "scan_8471928374928172",
  "barcode": "6130001234567",
  "format": "EAN_13",
  "timestamp": 1740000045120
}
```

**Success Response (`200 OK`):**
```json
{
  "success": true,
  "accepted": true,
  "duplicate": false,
  "scanId": "scan_8471928374928172"
}
```

**Duplicate Event Handling:**
If the Android companion app retries a network request with the same `scanId` within a 60-second window, the server recognizes the duplicate:
```json
{
  "success": true,
  "accepted": true,
  "duplicate": true,
  "scanId": "scan_8471928374928172"
}
```
*The barcode will not be added twice to the shopping cart.*

---

### 3.5. Disconnect / Revoke Endpoint

- **URL:** `POST /api/usb-scanner/disconnect`
- **Headers:** `Authorization: Bearer <deviceToken>`
- **Response (`200 OK`):**
```json
{
  "success": true
}
```

---

### 3.6. Status & Diagnostics Endpoint (Desktop & Local Inspector)

- **URL:** `GET /api/usb-scanner/status`
- **Response (`200 OK`):**
```json
{
  "success": true,
  "status": "usb_connected",
  "hasUsbTether": true,
  "selectedIp": "192.168.42.129",
  "serverPort": 3000,
  "installationReference": "TDZ-A7K29M",
  "isPaired": true,
  "activeDevice": {
    "deviceId": "dev_a1b2c3d4e5f67890",
    "deviceName": "Samsung Galaxy S22",
    "deviceModel": "SM-S901B",
    "pairedAt": 1740000000000,
    "lastActive": 1740000045120
  },
  "activePairingCode": null,
  "activeContext": "pos",
  "recentScansCount": 1
}
```

---

## 4. Android Local Subnet Discovery Algorithm

When USB tethering is enabled, Android assigns the PC an IP on the tethered network interface (typically `rndis0` or `usb0`).

The Android app discovers the desktop using the following algorithm:

1. **Obtain Network Gateway:**
   - Query Android's `ConnectivityManager` / `LinkProperties`.
   - On Android USB tethering, the phone is commonly the DHCP server/gateway (`192.168.42.129` is assigned to Windows, while the phone is `192.168.42.1`).
2. **Targeted Subnet Probe:**
   - Scan IP candidates on the tethered `/24` subnet: `192.168.42.2` through `192.168.42.254` (prioritizing `.129`, `.2`, `.100`, etc.).
   - Send `GET http://<candidate-ip>:3000/api/usb-scanner/identify` with a connection timeout of 300ms.
3. **Match Verification:**
   - Inspect the returned JSON payload.
   - If `appName == "TechDesk DZ"` and `installationReference == targetReference`, host discovery is complete.
4. **Fallback Mechanism:**
   - If Android OS security permissions restrict subnet probing, the app allows the user to scan the **Pairing QR Code** displayed in TechDesk DZ Settings, which directly contains `{ ref, ip, port, code }`.

---

## 5. Security & Credential Storage

1. **Android Keystore:**
   - The returned `deviceToken` must be stored securely using `EncryptedSharedPreferences` backed by the **Android Keystore System** (`MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC)`).
2. **Zero Cloud Requirement:**
   - The token is exchanged strictly between the phone and PC over the local USB wire.
3. **Revocation:**
   - The merchant can click **"Révoquer l'appareil"** in TechDesk DZ Settings at any time to immediately invalidate the token.

---

## 6. Native Android Companion App Implementation Guidelines

- **UI Framework:** Jetpack Compose (Modern Material 3).
- **Camera Engine:** CameraX (`androidx.camera:camera-camera2:1.3.0`) with tap-to-focus and torch toggle.
- **Barcode Decoding:** Google ML Kit Barcode Scanning (`com.google.android.gms:play-services-mlkit-barcode-scanning`) or ZXing Android Embedded.
- **Supported Formats:**
  - `EAN_13` (Standard retail products)
  - `EAN_8` (Compact retail products)
  - `UPC_A` & `UPC_E`
  - `CODE_128` (Internal inventory SKU references)
  - `QR_CODE` (Quick pairing setup)
- **Haptic & Audio Feedback:** Short vibration (`Vibrator.vibrate(VibrationEffect.createOneShot(80, ...))`) and confirmation beep on successful scan.
- **Manual Entry:** Dedicated numeric/alphanumeric keypad for manual code entry if a physical label is damaged.
