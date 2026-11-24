-- Migration 0001: Initial MediFlow DZ Cloudflare D1 licensing schema
-- Never drop or rebuild existing production tables when applying incremental migrations.

CREATE TABLE IF NOT EXISTS licenses (
  license_key TEXT PRIMARY KEY,
  license_type TEXT NOT NULL CHECK (license_type IN ('trial', 'lifetime')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'suspended', 'expired')),
  max_devices INTEGER NOT NULL DEFAULT 1 CHECK (max_devices >= 1),
  duration_hours INTEGER DEFAULT NULL,
  activated_at TEXT DEFAULT NULL,
  expires_at TEXT DEFAULT NULL,
  customer_name TEXT DEFAULT NULL,
  notes TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS license_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  license_key TEXT NOT NULL,
  device_id TEXT NOT NULL,
  activated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_verified_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  FOREIGN KEY (license_key) REFERENCES licenses(license_key) ON DELETE CASCADE,
  UNIQUE (license_key, device_id)
);

CREATE INDEX IF NOT EXISTS idx_license_devices_key_status
  ON license_devices (license_key, status);

CREATE TABLE IF NOT EXISTS license_audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  license_key TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
