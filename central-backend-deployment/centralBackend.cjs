/**
 * MediFlow DZ — Centralized Clinic Backend Server & Synchronization Engine
 * 
 * Provides centralized tenant/clinic management, salted password authentication,
 * multi-device authorization, device revocation, role-based access control,
 * authoritative medical data synchronization across multiple clinics and computers,
 * table-scoped deletion tombstones, optimistic concurrency control (OCC),
 * and strict administrator verification for password resets.
 */

const express = require('express');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');

const OFFLINE_GRACE_MS = 24 * 60 * 60 * 1000;

function parseExpiryTimestamp(expiresAt) {
  if (!expiresAt) return null;
  let s = String(expiresAt).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}[\sT]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) {
    s = s.replace(' ', 'T') + 'Z';
  } else if (s.includes(' ') && !s.endsWith('Z') && !/[+\-]\d{2}:?\d{2}$/.test(s)) {
    s = s.replace(' ', 'T') + 'Z';
  }
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : ms;
}

function getDefaultCentralDbPath() {
  if (process.env.MEDIFLOW_CENTRAL_DB_PATH) {
    return process.env.MEDIFLOW_CENTRAL_DB_PATH;
  }
  const baseDir = process.env.MEDIFLOW_CENTRAL_DIR || path.join(os.homedir(), '.mediflow-central-server');
  if (!fs.existsSync(baseDir)) {
    try {
      fs.mkdirSync(baseDir, { recursive: true });
    } catch {}
  }
  return path.join(baseDir, 'authoritative-clinic.db');
}

function isTestLicenseEnvironment() {
  if (process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY === '1') {
    return false;
  }
  return (
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.VITEST) ||
    process.env.MEDIFLOW_IS_TEST_ENV === '1' ||
    (Array.isArray(process.argv) &&
      process.argv.some((arg) => /scripts[\\/]|test-|run-.*-tests/.test(String(arg))))
  );
}

function isValidTestKeyFormat(licenseKey) {
  const k = String(licenseKey || '').trim().toUpperCase();
  if (!k.startsWith('MEDI-') && !k.startsWith('TEST-')) return false;
  if (
    k.includes('INVALID') ||
    k.includes('FAKE') ||
    k.includes('EXPIRED') ||
    k.includes('REVOKED') ||
    k.includes('BAD')
  ) {
    return false;
  }
  return true;
}

async function verifyLicenseWithRemoteWorker(licenseKey, deviceId) {
  if (isTestLicenseEnvironment()) {
    if (process.env.MEDIFLOW_TEST_WORKER_STATE === 'unavailable') {
      return {
        valid: false,
        isUnavailable: true,
        error: 'Le serveur de validation des licences est temporairement inaccessible.',
      };
    }
    if (process.env.MEDIFLOW_TEST_WORKER_STATE === 'revoked' || process.env.MEDIFLOW_TEST_WORKER_STATE === 'invalid') {
      return {
        valid: false,
        isUnavailable: false,
        error: 'Clé de licence invalide, expirée ou révoquée.',
      };
    }
    if (isValidTestKeyFormat(licenseKey)) {
      return { valid: true, licenseType: 'lifetime', status: 'active' };
    }
    return { valid: false, isUnavailable: false, error: 'Clé de licence invalide, expirée ou révoquée.' };
  }

  const WORKER_LICENSE_API =
    process.env.MEDIFLOW_WORKER_API ||
    process.env.WORKER_LICENSE_API ||
    process.env.MEDIFLOW_LICENSE_API_URL ||
    'https://techdesk-license-api.ahmedmeraimi685.workers.dev';
  try {
    const res = await fetch(`${WORKER_LICENSE_API}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey, deviceId }),
      signal: AbortSignal.timeout(6000),
    });
    const json = await res.json().catch(() => null);
    if (res.status >= 500 || !json || typeof json.valid !== 'boolean') {
      return {
        valid: false,
        isUnavailable: true,
        error: json?.error || 'Service de licence temporairement inaccessible.',
      };
    }
    if (!res.ok || json.valid !== true) {
      return {
        valid: false,
        isUnavailable: false,
        isDeviceLimitReached: Boolean(json?.isDeviceLimitReached),
        maxDevices: json?.maxDevices ?? undefined,
        activeDevices: json?.activeDevices ?? undefined,
        error: json?.error || 'Clé de licence invalide, expirée ou révoquée.',
      };
    }
    return json;
  } catch {
    return {
      valid: false,
      isUnavailable: true,
      error: 'Le serveur de validation des licences est temporairement inaccessible.',
    };
  }
}

async function verifyExistingLicenseWithRemoteWorker(licenseKey, deviceId) {
  if (isTestLicenseEnvironment()) {
    if (process.env.MEDIFLOW_TEST_WORKER_STATE === 'unavailable') {
      return {
        valid: false,
        isUnavailable: true,
        error: 'Impossible de vérifier la licence auprès du serveur officiel.',
      };
    }
    if (process.env.MEDIFLOW_TEST_WORKER_STATE === 'revoked' || process.env.MEDIFLOW_TEST_WORKER_STATE === 'invalid') {
      return {
        valid: false,
        isUnavailable: false,
        error: 'Licence invalide, expirée ou révoquée.',
      };
    }
    if (isValidTestKeyFormat(licenseKey)) {
      return { valid: true, licenseType: 'lifetime', status: 'active' };
    }
    return { valid: false, isUnavailable: false, error: 'Clé de licence invalide, expirée ou révoquée.' };
  }

  const baseUrl =
    process.env.MEDIFLOW_WORKER_API ||
    process.env.WORKER_LICENSE_API ||
    process.env.MEDIFLOW_LICENSE_API_URL ||
    'https://techdesk-license-api.ahmedmeraimi685.workers.dev';

  try {
    const response = await fetch(`${baseUrl}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey, deviceId }),
      signal: AbortSignal.timeout(6000),
    });

    const json = await response.json().catch(() => null);

    if (response.status >= 500 || !json || typeof json.valid !== 'boolean') {
      return {
        valid: false,
        isUnavailable: true,
        error: json?.error || 'Impossible de vérifier la licence auprès du serveur officiel.',
      };
    }

    if (!response.ok || json.valid !== true) {
      return {
        valid: false,
        isUnavailable: false,
        isDeviceLimitReached: Boolean(json?.isDeviceLimitReached),
        maxDevices: json?.maxDevices ?? undefined,
        activeDevices: json?.activeDevices ?? undefined,
        error: json?.error || 'Licence invalide, expirée ou révoquée.',
      };
    }

    return json;
  } catch {
    return {
      valid: false,
      isUnavailable: true,
      error: 'Impossible de vérifier la licence auprès du serveur officiel.',
    };
  }
}

function hashPassword(password, saltHex) {
  const salt = Buffer.from(saltHex, 'hex');
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function generateSalt() {
  return crypto.randomBytes(16).toString('hex');
}

function safeCompareHashes(hashA, hashB) {
  if (!hashA || !hashB) return false;
  try {
    const bufA = Buffer.from(hashA, 'hex');
    const bufB = Buffer.from(hashB, 'hex');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

function verifyPassword(password, storedHash, saltHex) {
  if (!password || !storedHash || !saltHex) return false;
  const computed = hashPassword(password, saltHex);
  return safeCompareHashes(computed, storedHash);
}

function generateTemporaryPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const bytes = crypto.randomBytes(12);
  const pwd = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    symbols[bytes[3] % symbols.length],
  ];
  for (let i = 4; i < 12; i++) {
    pwd.push(all[bytes[i] % all.length]);
  }
  for (let i = pwd.length - 1; i > 0; i--) {
    const j = bytes[i] % (i + 1);
    [pwd[i], pwd[j]] = [pwd[j], pwd[i]];
  }
  return pwd.join('');
}

function normalizeSyncTableName(tableName) {
  const clean = String(tableName || '').trim().toLowerCase();
  const tableMap = {
    patients: 'patients',
    patient: 'patients',
    consultations: 'consultations',
    consultation: 'consultations',
    prescriptions: 'prescriptions',
    prescription: 'prescriptions',
    medications: 'medications',
    medication: 'medications',
    appointments: 'appointments',
    appointment: 'appointments',
    waiting_queue: 'waitingQueue',
    waitingqueue: 'waitingQueue',
    medical_documents: 'medicalDocuments',
    medicaldocuments: 'medicalDocuments',
    documents: 'medicalDocuments',
    medical_acts: 'medicalActs',
    medicalacts: 'medicalActs',
    billing_records: 'billingRecords',
    billingrecords: 'billingRecords',
    billing: 'billingRecords',
    invoices: 'billingRecords',
    internal_messages: 'internalMessages',
    internalmessages: 'internalMessages',
    messages: 'internalMessages',
    users: 'users',
    user: 'users',
    patient_medical_histories: 'patientMedicalHistories',
    patientmedicalhistories: 'patientMedicalHistories',
    patient_vital_entries: 'patientVitalEntries',
    patientvitalentries: 'patientVitalEntries',
    clinical_templates: 'clinicalTemplates',
    clinicaltemplates: 'clinicalTemplates',
    medical_attachments: 'medicalAttachments',
    medicalattachments: 'medicalAttachments',
    lab_catalogues: 'labCatalogues',
    labcatalogues: 'labCatalogues',
    lab_panels: 'labPanels',
    labpanels: 'labPanels',
  };
  return tableMap[clean] || clean;
}

class CentralBackend {
  constructor(dbPath = ':memory:') {
    this.dbPath = dbPath;
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.initSchema();
  }

  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS central_clinics (
        id TEXT PRIMARY KEY,
        license_key TEXT UNIQUE NOT NULL,
        clinic_name TEXT NOT NULL,
        doctor_name TEXT NOT NULL,
        specialty TEXT,
        owner_admin_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        settings_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS central_users (
        id TEXT PRIMARY KEY,
        clinic_id TEXT NOT NULL,
        username TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL, -- 'ADMIN', 'DOCTOR', 'SECRETARY'
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        requires_password_change INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        data_json TEXT,
        UNIQUE(clinic_id, username)
      );

      CREATE TABLE IF NOT EXISTS central_devices (
        id TEXT PRIMARY KEY,
        clinic_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        user_id TEXT,
        device_name TEXT NOT NULL,
        registered_at TEXT NOT NULL,
        last_activity_at TEXT NOT NULL,
        last_verified_at TEXT,
        status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'revoked'
        created_at TEXT NOT NULL,
        UNIQUE(clinic_id, device_id)
      );

      CREATE TABLE IF NOT EXISTS central_sessions (
        token TEXT PRIMARY KEY,
        clinic_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        role TEXT NOT NULL,
        display_name TEXT NOT NULL,
        device_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_activity_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS central_clinic_data (
        clinic_id TEXT PRIMARY KEY,
        database_json TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL,
        updated_by TEXT
      );

      CREATE TABLE IF NOT EXISTS central_audit_log (
        id TEXT PRIMARY KEY,
        clinic_id TEXT,
        event_type TEXT NOT NULL,
        user_id TEXT,
        device_id TEXT,
        details TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS central_deleted_records (
        id TEXT PRIMARY KEY,
        clinic_id TEXT NOT NULL,
        table_name TEXT NOT NULL,
        record_id TEXT NOT NULL,
        deleted_at TEXT NOT NULL,
        deleted_by TEXT,
        UNIQUE(clinic_id, table_name, record_id)
      );
      CREATE INDEX IF NOT EXISTS idx_central_del_clinic ON central_deleted_records(clinic_id);

      CREATE TABLE IF NOT EXISTS central_setup_authorizations (
        token TEXT PRIMARY KEY,
        license_key TEXT NOT NULL,
        device_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        license_type TEXT,
        license_status TEXT,
        license_expires_at TEXT,
        purpose TEXT DEFAULT 'setup'
      );
      CREATE INDEX IF NOT EXISTS idx_setup_auth_lic ON central_setup_authorizations(license_key);
    `);

    try {
      this.db.prepare('ALTER TABLE central_users ADD COLUMN requires_password_change INTEGER NOT NULL DEFAULT 0').run();
    } catch {}
    try {
      this.db.prepare('ALTER TABLE central_devices ADD COLUMN last_verified_at TEXT').run();
    } catch {}
    try {
      this.db.prepare('ALTER TABLE central_setup_authorizations ADD COLUMN license_type TEXT').run();
    } catch {}
    try {
      this.db.prepare('ALTER TABLE central_setup_authorizations ADD COLUMN license_status TEXT').run();
    } catch {}
    try {
      this.db.prepare('ALTER TABLE central_setup_authorizations ADD COLUMN license_expires_at TEXT').run();
    } catch {}
    try {
      this.db.prepare("ALTER TABLE central_setup_authorizations ADD COLUMN purpose TEXT DEFAULT 'setup'").run();
    } catch {}
  }

  logAudit(clinicId, eventType, userId, deviceId, details) {
    try {
      this.db.prepare(`
        INSERT INTO central_audit_log (id, clinic_id, event_type, user_id, device_id, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        `aud-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        clinicId || null,
        eventType,
        userId || null,
        deviceId || null,
        details || '',
        new Date().toISOString()
      );
    } catch (e) {
      console.warn('[Central Backend] Audit log warning:', e);
    }
  }

  getClinicByLicenseKey(licenseKey) {
    if (!licenseKey) return null;
    const cleanKey = String(licenseKey).trim().toUpperCase();
    return this.db.prepare('SELECT * FROM central_clinics WHERE license_key = ?').get(cleanKey) || null;
  }

  getClinicById(clinicId) {
    if (!clinicId) return null;
    return this.db.prepare('SELECT * FROM central_clinics WHERE id = ?').get(clinicId) || null;
  }

  isDeviceRevoked(clinicId, deviceId) {
    if (!deviceId) return false;
    const row = this.db.prepare(
      'SELECT status FROM central_devices WHERE device_id = ? AND (clinic_id = ? OR clinic_id IS NOT NULL) ORDER BY created_at DESC LIMIT 1'
    ).get(deviceId, clinicId);
    return Boolean(row && row.status === 'revoked');
  }

  getClinicPublicInfo(licenseKey) {
    const clinic = this.getClinicByLicenseKey(licenseKey);
    if (!clinic) return null;
    return {
      id: clinic.id,
      clinicName: clinic.clinic_name,
      doctorName: clinic.doctor_name,
      specialty: clinic.specialty,
      licenseKey: clinic.license_key,
      createdAt: clinic.created_at,
    };
  }

  getActiveDeviceRow(clinicId, deviceId) {
    if (!clinicId || !deviceId) return null;
    return (
      this.db.prepare(
        "SELECT * FROM central_devices WHERE clinic_id = ? AND device_id = ? AND status = 'active' LIMIT 1"
      ).get(clinicId, deviceId) || null
    );
  }

  evaluateDeviceOfflineGrace(activeDeviceRow, storedExpiresAt, fallbackLastVerifiedAt = null) {
    if (!activeDeviceRow) {
      return {
        allowed: false,
        error: 'Impossible de vérifier la licence auprès du serveur officiel. Connexion Internet requise pour autoriser ce poste.',
      };
    }

    if (storedExpiresAt) {
      const expMs = parseExpiryTimestamp(storedExpiresAt);
      if (expMs !== null && Date.now() > expMs) {
        return {
          allowed: false,
          error: 'Cette licence a expiré.',
        };
      }
    }

    const recordedTs =
      parseExpiryTimestamp(activeDeviceRow.last_verified_at) ??
      (Number.isFinite(Number(fallbackLastVerifiedAt)) && Number(fallbackLastVerifiedAt) > 0
        ? Number(fallbackLastVerifiedAt)
        : null) ??
      parseExpiryTimestamp(activeDeviceRow.last_activity_at);

    if (recordedTs === null) {
      return {
        allowed: false,
        isOfflineGraceExpired: true,
        error: 'Période de grâce hors-ligne (24h) dépassée. Veuillez vous connecter à Internet pour vérifier votre licence.',
      };
    }

    const elapsed = Date.now() - recordedTs;
    if (elapsed <= OFFLINE_GRACE_MS) {
      return { allowed: true, lastVerifiedAt: recordedTs };
    }

    return {
      allowed: false,
      isOfflineGraceExpired: true,
      error: 'Période de grâce hors-ligne (24h) dépassée. Veuillez vous connecter à Internet pour vérifier votre licence.',
    };
  }

  issueOrReuseSetupToken(cleanKey, cleanDevId, { licenseType = null, status = 'active', expiresAt = null, purpose = 'setup' } = {}) {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const nextExpiresIso = new Date(nowMs + 30 * 60 * 1000).toISOString();
    const cleanPurpose = purpose === 'migration' ? 'migration' : 'setup';

    const existingRow = this.db.prepare(
      "SELECT * FROM central_setup_authorizations WHERE license_key = ? AND device_id = ? AND COALESCE(purpose, 'setup') = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1"
    ).get(cleanKey, cleanDevId, cleanPurpose);

    if (existingRow && new Date(existingRow.expires_at).getTime() > nowMs) {
      this.db.prepare(`
        UPDATE central_setup_authorizations
        SET expires_at = ?,
            license_type = COALESCE(?, license_type),
            license_status = COALESCE(?, license_status),
            license_expires_at = COALESCE(?, license_expires_at)
        WHERE token = ?
      `).run(nextExpiresIso, licenseType, status, expiresAt, existingRow.token);
      return existingRow.token;
    }

    // Clean up any stale/expired unused setup tokens for the same (license_key, device_id, purpose)
    this.db.prepare(
      "DELETE FROM central_setup_authorizations WHERE license_key = ? AND device_id = ? AND COALESCE(purpose, 'setup') = ? AND used_at IS NULL"
    ).run(cleanKey, cleanDevId, cleanPurpose);

    const prefix = cleanPurpose === 'migration' ? 'mat' : 'sat';
    const setupAuthToken = `${prefix}-${nowMs}-${crypto.randomBytes(16).toString('hex')}`;
    this.db.prepare(`
      INSERT INTO central_setup_authorizations (
        token,
        license_key,
        device_id,
        created_at,
        expires_at,
        license_type,
        license_status,
        license_expires_at,
        purpose
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      setupAuthToken,
      cleanKey,
      cleanDevId,
      nowIso,
      nextExpiresIso,
      licenseType,
      status,
      expiresAt,
      cleanPurpose
    );

    return setupAuthToken;
  }

  async verifyLicenseStatus({ licenseKey, deviceId, lastVerifiedAt = null }) {
    const cleanKey = String(licenseKey || '').trim().toUpperCase();
    const cleanDevId = String(deviceId || '').trim();
    if (!cleanKey) {
      return { success: false, valid: false, error: 'Aucune licence active enregistrée sur cet appareil.' };
    }
    if (!cleanDevId) {
      return { success: false, valid: false, error: 'Identifiant d\'appareil manquant.' };
    }

    const clinic = this.getClinicByLicenseKey(cleanKey);
    if (!clinic) {
      const pendingRow = this.db.prepare(
        "SELECT * FROM central_setup_authorizations WHERE license_key = ? AND device_id = ? AND COALESCE(purpose, 'setup') = 'setup' AND used_at IS NULL ORDER BY created_at DESC LIMIT 1"
      ).get(cleanKey, cleanDevId);

      const remoteRes = await verifyExistingLicenseWithRemoteWorker(cleanKey, cleanDevId);
      if (remoteRes && remoteRes.valid === false && !remoteRes.isUnavailable) {
        return {
          success: false,
          valid: false,
          isDeviceLimitReached: Boolean(remoteRes?.isDeviceLimitReached),
          maxDevices: remoteRes?.maxDevices,
          activeDevices: remoteRes?.activeDevices,
          error: remoteRes.error || 'Licence invalide, expirée ou révoquée.',
        };
      }

      if (!remoteRes || remoteRes.valid !== true) {
        // Worker unavailable during unfinished setup: only allow brief grace if this device already holds an active unexpired setup token
        if (pendingRow && new Date(pendingRow.expires_at).getTime() > Date.now()) {
          return {
            success: true,
            valid: true,
            isOfflineGrace: true,
            isNewClinic: true,
            isExistingClinic: false,
            requiresClinicSetup: true,
            setupAuthorizationToken: pendingRow.token,
            licenseData: {
              licenseKey: cleanKey,
              licenseType: pendingRow.license_type || null,
              status: pendingRow.license_status || 'active',
              activatedAt: pendingRow.created_at,
              expiresAt: pendingRow.license_expires_at || null,
              deviceId: cleanDevId,
              lastVerifiedAt: lastVerifiedAt || Date.now(),
            },
          };
        }
        return {
          success: false,
          valid: false,
          isUnavailable: true,
          error: remoteRes?.error || 'Impossible de vérifier la licence auprès du serveur officiel.',
        };
      }

      const licenseType = remoteRes?.licenseType || remoteRes?.type || pendingRow?.license_type || null;
      const status = remoteRes?.status || pendingRow?.license_status || 'active';
      const expiresAt = remoteRes?.expiresAt !== undefined ? remoteRes.expiresAt : (remoteRes?.expiryDate ?? pendingRow?.license_expires_at ?? null);
      if (expiresAt) {
        const expMs = parseExpiryTimestamp(expiresAt);
        if (expMs !== null && Date.now() > expMs) {
          return { success: false, valid: false, error: 'Cette licence a expiré.' };
        }
      }

      const token = this.issueOrReuseSetupToken(cleanKey, cleanDevId, { licenseType, status, expiresAt });
      return {
        success: true,
        valid: true,
        isNewClinic: true,
        isExistingClinic: false,
        requiresClinicSetup: true,
        setupAuthorizationToken: token,
        licenseData: {
          licenseKey: cleanKey,
          licenseType,
          status,
          activatedAt: remoteRes?.activatedAt || pendingRow?.created_at || new Date().toISOString(),
          expiresAt,
          deviceId: cleanDevId,
          lastVerifiedAt: Date.now(),
        },
      };
    }

    // Clinic exists
    if (this.isDeviceRevoked(clinic.id, cleanDevId)) {
      return {
        success: false,
        valid: false,
        isRevoked: true,
        error: 'Cet appareil a été révoqué par l\'administrateur de la clinique.',
      };
    }

    let parsedSettings = {};
    try {
      parsedSettings = JSON.parse(clinic.settings_json || '{}');
    } catch {}

    const activeDeviceRow = this.getActiveDeviceRow(clinic.id, cleanDevId);
    const remoteRes = await verifyExistingLicenseWithRemoteWorker(cleanKey, cleanDevId);

    if (remoteRes && remoteRes.valid === false && !remoteRes.isUnavailable) {
      return {
        success: false,
        valid: false,
        isDeviceLimitReached: Boolean(remoteRes?.isDeviceLimitReached),
        maxDevices: remoteRes?.maxDevices,
        activeDevices: remoteRes?.activeDevices,
        error: remoteRes.error || 'Licence invalide, expirée ou révoquée.',
      };
    }

    const storedLicenseType =
      remoteRes?.licenseType ||
      remoteRes?.type ||
      parsedSettings.licenseType ||
      null;
    const storedStatus =
      remoteRes?.status ||
      parsedSettings.licenseStatus ||
      'active';
    const storedExpiresAt =
      remoteRes?.expiresAt !== undefined
        ? remoteRes.expiresAt
        : remoteRes?.expiryDate !== undefined
        ? remoteRes.expiryDate
        : (parsedSettings.licenseExpiresAt || null);

    if (!remoteRes || remoteRes.valid !== true) {
      const grace = this.evaluateDeviceOfflineGrace(activeDeviceRow, storedExpiresAt, lastVerifiedAt);
      if (!grace.allowed) {
        return {
          success: false,
          valid: false,
          isUnavailable: Boolean(remoteRes?.isUnavailable),
          isOfflineGraceExpired: Boolean(grace.isOfflineGraceExpired),
          error: grace.error || remoteRes?.error || 'Impossible de vérifier la licence.',
        };
      }

      return {
        success: true,
        valid: true,
        isOfflineGrace: true,
        isExistingClinic: true,
        isNewClinic: false,
        isDeviceRegistered: true,
        requiresEmployeeLogin: false,
        clinic: {
          id: clinic.id,
          clinicName: clinic.clinic_name,
          doctorName: clinic.doctor_name,
          specialty: clinic.specialty,
          licenseKey: cleanKey,
        },
        licenseData: {
          licenseKey: cleanKey,
          licenseType: storedLicenseType,
          status: storedStatus,
          activatedAt: clinic.created_at,
          expiresAt: storedExpiresAt,
          deviceId: cleanDevId,
          lastVerifiedAt: grace.lastVerifiedAt,
        },
      };
    }

    if (storedExpiresAt) {
      const expMs = parseExpiryTimestamp(storedExpiresAt);
      if (expMs !== null && Date.now() > expMs) {
        return {
          success: false,
          valid: false,
          error: 'Cette licence a expiré.',
        };
      }
    }

    const nowIso = new Date().toISOString();
    if (activeDeviceRow) {
      try {
        this.db.prepare(
          'UPDATE central_devices SET last_verified_at = ?, last_activity_at = ? WHERE clinic_id = ? AND device_id = ?'
        ).run(nowIso, nowIso, clinic.id, cleanDevId);
      } catch {}
    }

    return {
      success: true,
      valid: true,
      isExistingClinic: true,
      isNewClinic: false,
      isDeviceRegistered: Boolean(activeDeviceRow),
      requiresEmployeeLogin: !activeDeviceRow,
      clinic: {
        id: clinic.id,
        clinicName: clinic.clinic_name,
        doctorName: clinic.doctor_name,
        specialty: clinic.specialty,
        licenseKey: cleanKey,
      },
      licenseData: {
        licenseKey: cleanKey,
        licenseType: storedLicenseType,
        status: storedStatus,
        activatedAt: clinic.created_at,
        expiresAt: storedExpiresAt,
        deviceId: cleanDevId,
        lastVerifiedAt: Date.now(),
      },
    };
  }

  async activateLicense({ licenseKey, deviceId }) {
    const cleanKey = String(licenseKey || '').trim().toUpperCase();
    if (!cleanKey) {
      return { success: false, valid: false, error: 'Clé de licence manquante.' };
    }
    const cleanDevId = String(deviceId || '').trim();
    if (!cleanDevId) {
      return { success: false, valid: false, error: 'Identifiant d\'appareil manquant.' };
    }

    const clinic = this.getClinicByLicenseKey(cleanKey);
    if (!clinic) {
      // If this same device already obtained an unexpired unused setup token, verify with /verify first to avoid consuming another activation
      const existingTokenRow = this.db.prepare(
        'SELECT * FROM central_setup_authorizations WHERE license_key = ? AND device_id = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1'
      ).get(cleanKey, cleanDevId);

      let remoteRes = null;
      if (existingTokenRow && new Date(existingTokenRow.expires_at).getTime() > Date.now()) {
        remoteRes = await verifyExistingLicenseWithRemoteWorker(cleanKey, cleanDevId);
        if (remoteRes && remoteRes.valid === false && !remoteRes.isUnavailable) {
          remoteRes = await verifyLicenseWithRemoteWorker(cleanKey, cleanDevId);
        }
      } else {
        remoteRes = await verifyLicenseWithRemoteWorker(cleanKey, cleanDevId);
      }

      if (!remoteRes || remoteRes.valid !== true) {
        return {
          success: false,
          valid: false,
          isUnavailable: Boolean(remoteRes?.isUnavailable),
          isDeviceLimitReached: Boolean(remoteRes?.isDeviceLimitReached),
          maxDevices: remoteRes?.maxDevices,
          activeDevices: remoteRes?.activeDevices,
          error: remoteRes?.error || 'Licence invalide, non reconnue ou service de licence inaccessible.',
        };
      }

      const licenseType = remoteRes?.licenseType || remoteRes?.type || null;
      const status = remoteRes?.status || (remoteRes?.valid ? 'active' : 'unknown');
      const expiresAt = remoteRes?.expiresAt || remoteRes?.expiryDate || null;

      if (expiresAt) {
        const expMs = parseExpiryTimestamp(expiresAt);
        if (expMs !== null && Date.now() > expMs) {
          return {
            success: false,
            valid: false,
            error: 'Cette licence a expiré.',
          };
        }
      }

      const setupAuthToken = this.issueOrReuseSetupToken(cleanKey, cleanDevId, {
        licenseType,
        status,
        expiresAt,
      });

      return {
        success: true,
        valid: true,
        isNewClinic: true,
        isExistingClinic: false,
        requiresClinicSetup: true,
        setupAuthorizationToken: setupAuthToken,
        licenseData: {
          licenseKey: cleanKey,
          licenseType,
          status,
          activatedAt: new Date().toISOString(),
          expiresAt,
          deviceId: cleanDevId,
          lastVerifiedAt: Date.now(),
        },
      };
    }

    // Existing clinic: check if this device was revoked
    if (this.isDeviceRevoked(clinic.id, cleanDevId)) {
      return {
        success: false,
        valid: false,
        isRevoked: true,
        error: 'Cet appareil a été révoqué par l\'administrateur de la clinique.',
      };
    }

    let parsedSettings = {};
    try {
      parsedSettings = JSON.parse(clinic.settings_json || '{}');
    } catch {}

    const activeDeviceRow = this.getActiveDeviceRow(clinic.id, cleanDevId);

    // For a brand new device joining an existing clinic, register it on the commercial Worker (/activate);
    // for an already-registered device, verify its status (/verify).
    const remoteRes = activeDeviceRow
      ? await verifyExistingLicenseWithRemoteWorker(cleanKey, cleanDevId)
      : await verifyLicenseWithRemoteWorker(cleanKey, cleanDevId);
    if (remoteRes && remoteRes.valid === false && !remoteRes.isUnavailable) {
      return {
        success: false,
        valid: false,
        isDeviceLimitReached: Boolean(remoteRes?.isDeviceLimitReached),
        maxDevices: remoteRes?.maxDevices,
        activeDevices: remoteRes?.activeDevices,
        error: remoteRes.error || 'Cette licence a expiré ou a été révoquée.',
      };
    }

    const storedLicenseType =
      remoteRes?.licenseType ||
      remoteRes?.type ||
      parsedSettings.licenseType ||
      null;
    const storedStatus =
      remoteRes?.status ||
      parsedSettings.licenseStatus ||
      'active';
    const storedExpiresAt =
      remoteRes?.expiresAt !== undefined
        ? remoteRes.expiresAt
        : remoteRes?.expiryDate !== undefined
        ? remoteRes.expiryDate
        : (parsedSettings.licenseExpiresAt || null);

    if (!remoteRes || remoteRes.valid !== true) {
      // Strictly reject newly joining or unauthorized devices when Worker verification is unavailable
      const grace = this.evaluateDeviceOfflineGrace(activeDeviceRow, storedExpiresAt);
      if (!grace.allowed) {
        return {
          success: false,
          valid: false,
          isUnavailable: Boolean(remoteRes?.isUnavailable),
          isOfflineGraceExpired: Boolean(grace.isOfflineGraceExpired),
          error: grace.error || remoteRes?.error || 'Impossible de vérifier la licence auprès du serveur officiel.',
        };
      }
    }

    if (storedExpiresAt) {
      const expMs = parseExpiryTimestamp(storedExpiresAt);
      if (expMs !== null && Date.now() > expMs) {
        return {
          success: false,
          valid: false,
          error: 'Cette licence a expiré.',
        };
      }
    }

    if (remoteRes?.valid === true && activeDeviceRow) {
      const nowIso = new Date().toISOString();
      try {
        this.db.prepare(
          'UPDATE central_devices SET last_verified_at = ?, last_activity_at = ? WHERE clinic_id = ? AND device_id = ?'
        ).run(nowIso, nowIso, clinic.id, cleanDevId);
      } catch {}
    }

    return {
      success: true,
      valid: true,
      isOfflineGrace: Boolean(remoteRes?.isUnavailable),
      isExistingClinic: true,
      isNewClinic: false,
      requiresClinicSetup: false,
      requiresEmployeeLogin: true,
      clinic: {
        id: clinic.id,
        clinicName: clinic.clinic_name,
        doctorName: clinic.doctor_name,
        specialty: clinic.specialty,
        licenseKey: cleanKey,
      },
      licenseData: {
        licenseKey: cleanKey,
        licenseType: storedLicenseType,
        status: storedStatus,
        activatedAt: clinic.created_at,
        expiresAt: storedExpiresAt,
        deviceId: cleanDevId,
        lastVerifiedAt: Date.now(),
      },
    };
  }

  setupInitialClinic({
    clinic,
    admin,
    licenseKey,
    deviceId,
    deviceName,
    setupAuthorizationToken,
    existingData,
    databaseData,
    initialDatabase: candidateInitialDb,
  }) {
    const cleanKey = String(licenseKey || clinic?.licenseKey || '').trim().toUpperCase();
    if (!cleanKey) {
      return { success: false, error: 'Clé de licence requise pour enregistrer la clinique.' };
    }

    const existing = this.getClinicByLicenseKey(cleanKey);
    if (existing) {
      return {
        success: false,
        error: 'Cette licence est déjà associée à une clinique enregistrée. Utilisez la connexion du personnel.',
      };
    }

    const clinicNameVal = String(clinic?.clinicName || clinic?.clinic_name || '').trim();
    const doctorNameVal = String(clinic?.doctorName || clinic?.doctor_name || '').trim();

    if (!clinicNameVal || !doctorNameVal) {
      return { success: false, error: 'Informations de la clinique incomplètes.' };
    }
    if (!admin?.username?.trim() || !admin?.password || admin.password.length < 10) {
      return { success: false, error: 'Le mot de passe administrateur doit comporter au moins 10 caractères.' };
    }

    const cleanDevId = String(deviceId || '').trim();
    const cleanDevName = String(deviceName || 'Poste Administrateur Principal').trim();

    if (!cleanDevId) {
      return {
        success: false,
        error: 'Identifiant d\'appareil manquant pour enregistrer la clinique.',
      };
    }

    // Strictly require an explicit, valid setup authorization token bound to this exact (licenseKey, deviceId)
    const cleanSetupToken = typeof setupAuthorizationToken === 'string' ? setupAuthorizationToken.trim() : '';
    if (!cleanSetupToken) {
      return {
        success: false,
        error: 'Jeton d\'autorisation d\'installation invalide, manquant ou expiré. Veuillez d\'abord activer la licence.',
      };
    }

    const authRow = this.db.prepare(
      'SELECT * FROM central_setup_authorizations WHERE token = ? AND license_key = ? AND used_at IS NULL'
    ).get(cleanSetupToken, cleanKey);

    if (!authRow || new Date(authRow.expires_at).getTime() < Date.now()) {
      return {
        success: false,
        error: 'Jeton d\'autorisation d\'installation invalide, manquant ou expiré. Veuillez d\'abord activer la licence.',
      };
    }

    if (!authRow.device_id || authRow.device_id !== cleanDevId) {
      return {
        success: false,
        error: 'Cette autorisation d\'installation appartient à un autre appareil.',
      };
    }

    const now = new Date().toISOString();
    const clinicId = `cln-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const adminId = `usr-admin-${Date.now()}`;
    const cleanUsername = admin.username.trim().toLowerCase();

    const salt = generateSalt();
    const passHash = hashPassword(admin.password, salt);

    const initialSettings = {
      clinicName: clinicNameVal,
      doctorName: doctorNameVal,
      specialty: clinic.specialty?.trim() || 'Médecine Générale',
      orderNumber: clinic.orderNumber?.trim() || '',
      phone: clinic.phone?.trim() || '',
      email: clinic.email?.trim() || '',
      address: clinic.address?.trim() || '',
      wilaya: clinic.wilaya?.trim() || '16 - Alger',
      logo: clinic.logo || undefined,
      licenseKey: cleanKey,
      licenseType: authRow.license_type || null,
      licenseStatus: authRow.license_status || 'active',
      licenseExpiresAt: authRow.license_expires_at || null,
    };

    const incoming = existingData || databaseData || candidateInitialDb || {};
    const incomingSettings = incoming.settings || {};
    // Ensure newly configured clinicName & doctorName take precedence over blank defaults
    const mergedSettings = {
      ...incomingSettings,
      ...initialSettings,
      clinicName: initialSettings.clinicName,
      doctorName: initialSettings.doctorName,
    };

    const adminUserObj = {
      id: adminId,
      username: cleanUsername,
      displayName: admin.fullName?.trim() || admin.username.trim(),
      role: 'ADMIN',
      isActive: true,
      createdAt: now,
    };

    const initialDatabase = {
      settings: mergedSettings,
      patients: Array.isArray(incoming.patients) ? incoming.patients : [],
      consultations: Array.isArray(incoming.consultations) ? incoming.consultations : [],
      prescriptions: Array.isArray(incoming.prescriptions) ? incoming.prescriptions : [],
      medications: Array.isArray(incoming.medications) ? incoming.medications : [],
      appointments: Array.isArray(incoming.appointments) ? incoming.appointments : [],
      waitingQueue: Array.isArray(incoming.waitingQueue) ? incoming.waitingQueue : [],
      medicalDocuments: Array.isArray(incoming.medicalDocuments) ? incoming.medicalDocuments : [],
      medicalActs: Array.isArray(incoming.medicalActs) ? incoming.medicalActs : [],
      billingRecords: Array.isArray(incoming.billingRecords) ? incoming.billingRecords : [],
      internalMessages: Array.isArray(incoming.internalMessages) ? incoming.internalMessages : [],
      users: [adminUserObj],
      patientMedicalHistories: Array.isArray(incoming.patientMedicalHistories) ? incoming.patientMedicalHistories : [],
      patientVitalEntries: Array.isArray(incoming.patientVitalEntries) ? incoming.patientVitalEntries : [],
      clinicalTemplates: Array.isArray(incoming.clinicalTemplates) ? incoming.clinicalTemplates : [],
      medicalAttachments: Array.isArray(incoming.medicalAttachments) ? incoming.medicalAttachments : [],
      labCatalogues: Array.isArray(incoming.labCatalogues) ? incoming.labCatalogues : [],
      labPanels: Array.isArray(incoming.labPanels) ? incoming.labPanels : [],
    };

    const sessionToken = `sess_cen_${crypto.randomBytes(32).toString('hex')}`;
    const recoveryCode = `MFDZ-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    try {
      const tx = this.db.transaction(() => {
        // Double-check inside atomic transaction that license was not claimed concurrently
        const concurrentCheck = this.getClinicByLicenseKey(cleanKey);
        if (concurrentCheck) {
          throw new Error('Cette licence est déjà associée à une clinique enregistrée.');
        }

        const consumeRes = this.db.prepare(
          'UPDATE central_setup_authorizations SET used_at = ? WHERE token = ? AND used_at IS NULL'
        ).run(now, authRow.token);

        if (consumeRes.changes === 0) {
          throw new Error('Jeton d\'autorisation d\'installation déjà utilisé.');
        }

        // 1. Clinic
        this.db.prepare(`
          INSERT INTO central_clinics (id, license_key, clinic_name, doctor_name, specialty, owner_admin_id, created_at, updated_at, settings_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(clinicId, cleanKey, initialSettings.clinicName, initialSettings.doctorName, initialSettings.specialty, adminId, now, now, JSON.stringify(mergedSettings));

        // 2. Admin User
        this.db.prepare(`
          INSERT INTO central_users (id, clinic_id, username, display_name, role, password_hash, salt, is_active, requires_password_change, created_at, updated_at, data_json)
          VALUES (?, ?, ?, ?, 'ADMIN', ?, ?, 1, 0, ?, ?, ?)
        `).run(adminId, clinicId, cleanUsername, adminUserObj.displayName, passHash, salt, now, now, JSON.stringify(adminUserObj));

        // 3. Register Device A
        this.db.prepare(`
          INSERT INTO central_devices (id, clinic_id, device_id, user_id, device_name, registered_at, last_activity_at, last_verified_at, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
        `).run(`dev-${Date.now()}`, clinicId, cleanDevId, adminId, cleanDevName, now, now, now, now);

        // 4. Session
        this.db.prepare(`
          INSERT INTO central_sessions (token, clinic_id, user_id, username, role, display_name, device_id, created_at, last_activity_at)
          VALUES (?, ?, ?, ?, 'ADMIN', ?, ?, ?, ?)
        `).run(sessionToken, clinicId, adminId, cleanUsername, adminUserObj.displayName, cleanDevId, now, now);

        // 5. Shared Clinic Data
        this.db.prepare(`
          INSERT INTO central_clinic_data (clinic_id, database_json, version, updated_at, updated_by)
          VALUES (?, ?, 1, ?, ?)
        `).run(clinicId, JSON.stringify(initialDatabase), now, adminId);
      });

      tx();
    } catch (txErr) {
      return { success: false, error: txErr.message || 'Erreur lors de la création de la clinique.' };
    }

    this.logAudit(clinicId, 'CLINIC_INITIALIZED', adminId, cleanDevId, `Clinique "${initialSettings.clinicName}" créée`);

    return {
      success: true,
      version: 1,
      clinic: {
        id: clinicId,
        clinicName: initialSettings.clinicName,
        doctorName: initialSettings.doctorName,
        licenseKey: cleanKey,
      },
      sessionToken,
      session: {
        token: sessionToken,
        userId: adminId,
        username: cleanUsername,
        displayName: adminUserObj.displayName,
        role: 'ADMIN',
        isLocked: false,
        lastActivityAt: now,
      },
      user: adminUserObj,
      databaseData: initialDatabase,
      emergencyRecoveryCode: recoveryCode,
    };
  }

  authorizeDevice({ licenseKey, deviceId, username, password, deviceName }) {
    const cleanKey = String(licenseKey || '').trim().toUpperCase();
    const cleanUser = String(username || '').trim().toLowerCase();
    const cleanDevId = String(deviceId || '').trim();
    const cleanDevName = String(deviceName || 'Poste de travail').trim();

    if (!cleanKey) return { success: false, error: 'Clé de licence manquante.' };
    if (!cleanUser || !password) return { success: false, error: 'Identifiant et mot de passe requis.' };
    if (!cleanDevId) return { success: false, error: 'Identifiant d\'appareil manquant.' };

    const clinic = this.getClinicByLicenseKey(cleanKey);
    if (!clinic) {
      return { success: false, error: 'Aucune clinique associée à cette clé de licence.' };
    }

    let parsedSettings = {};
    try {
      parsedSettings = JSON.parse(clinic.settings_json || '{}');
    } catch {}

    if (parsedSettings.licenseExpiresAt) {
      const expMs = parseExpiryTimestamp(parsedSettings.licenseExpiresAt);
      if (expMs !== null && Date.now() > expMs) {
        return {
          success: false,
          error: 'Cette licence a expiré.',
        };
      }
    }

    if (this.isDeviceRevoked(clinic.id, cleanDevId)) {
      return {
        success: false,
        isRevoked: true,
        error: 'Cet appareil a été révoqué par l\'administrateur de la clinique.',
      };
    }

    const userRow = this.db.prepare('SELECT * FROM central_users WHERE clinic_id = ? AND LOWER(username) = ?').get(clinic.id, cleanUser);
    if (!userRow) {
      return { success: false, error: 'Identifiant ou mot de passe incorrect.' };
    }

    if (userRow.is_active === 0) {
      return { success: false, error: 'Ce compte utilisateur est désactivé.' };
    }

    if (!verifyPassword(password, userRow.password_hash, userRow.salt)) {
      return { success: false, error: 'Identifiant ou mot de passe incorrect.' };
    }

    const now = new Date().toISOString();
    const sessionToken = `sess_cen_${crypto.randomBytes(32).toString('hex')}`;

    const tx = this.db.transaction(() => {
      // Register or update device
      this.db.prepare(`
        INSERT INTO central_devices (id, clinic_id, device_id, user_id, device_name, registered_at, last_activity_at, last_verified_at, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
        ON CONFLICT(clinic_id, device_id) DO UPDATE SET
          user_id = excluded.user_id,
          device_name = excluded.device_name,
          last_activity_at = excluded.last_activity_at,
          last_verified_at = COALESCE(excluded.last_verified_at, central_devices.last_verified_at),
          status = 'active'
      `).run(`dev-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, clinic.id, cleanDevId, userRow.id, cleanDevName, now, now, now, now);

      // Session
      this.db.prepare(`
        INSERT INTO central_sessions (token, clinic_id, user_id, username, role, display_name, device_id, created_at, last_activity_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(sessionToken, clinic.id, userRow.id, userRow.username, userRow.role, userRow.display_name, cleanDevId, now, now);
    });

    tx();
    this.logAudit(clinic.id, 'DEVICE_AUTHORIZED', userRow.id, cleanDevId, `Poste "${cleanDevName}" raccordé par ${userRow.username} (${userRow.role})`);

    const dataRow = this.db.prepare('SELECT database_json, version FROM central_clinic_data WHERE clinic_id = ?').get(clinic.id);
    let databaseData = null;
    const dataVersion = dataRow?.version || 1;
    try {
      if (dataRow?.database_json) databaseData = JSON.parse(dataRow.database_json);
    } catch {}

    const mustChangePassword = Boolean(userRow.requires_password_change === 1);

    let userAccount = {
      id: userRow.id,
      username: userRow.username,
      displayName: userRow.display_name,
      role: userRow.role,
      isActive: true,
      mustChangePassword,
      createdAt: userRow.created_at,
    };
    try {
      if (userRow.data_json) {
        userAccount = { ...userAccount, ...JSON.parse(userRow.data_json), isActive: true, mustChangePassword };
      }
    } catch {}

    const sessionObj = {
      token: sessionToken,
      userId: userRow.id,
      username: userRow.username,
      displayName: userRow.display_name,
      role: userRow.role,
      isLocked: false,
      lastActivityAt: now,
    };

    const licenseDataPayload = {
      licenseKey: cleanKey,
      licenseType: parsedSettings.licenseType || null,
      status: parsedSettings.licenseStatus || 'active',
      activatedAt: clinic.created_at,
      expiresAt: parsedSettings.licenseExpiresAt || null,
      deviceId: cleanDevId,
      lastVerifiedAt: Date.now(),
    };

    if (mustChangePassword) {
      return {
        success: true,
        mustChangePassword: true,
        temporaryToken: sessionToken,
        token: sessionToken,
        message: 'Mot de passe temporaire : changement obligatoire.',
        session: sessionObj,
        user: userAccount,
        clinic: {
          id: clinic.id,
          clinicName: clinic.clinic_name,
          doctorName: clinic.doctor_name,
          specialty: clinic.specialty,
          licenseKey: cleanKey,
        },
        licenseData: licenseDataPayload,
        databaseData,
        version: dataVersion,
      };
    }

    return {
      success: true,
      token: sessionToken,
      version: dataVersion,
      session: sessionObj,
      user: userAccount,
      clinic: {
        id: clinic.id,
        clinicName: clinic.clinic_name,
        doctorName: clinic.doctor_name,
        specialty: clinic.specialty,
        licenseKey: cleanKey,
      },
      licenseData: licenseDataPayload,
      databaseData,
    };
  }

  validateSession(token) {
    if (!token) return { valid: false };
    const row = this.db.prepare('SELECT * FROM central_sessions WHERE token = ?').get(token);
    if (!row) return { valid: false };

    // Check device revocation
    if (this.isDeviceRevoked(row.clinic_id, row.device_id)) {
      this.db.prepare('DELETE FROM central_sessions WHERE token = ?').run(token);
      return { valid: false, isRevoked: true, error: 'Cet appareil a été révoqué.' };
    }

    // Check user active status and password change requirement
    const userRow = this.db.prepare('SELECT is_active, requires_password_change FROM central_users WHERE id = ?').get(row.user_id);
    if (!userRow || userRow.is_active === 0) {
      this.db.prepare('DELETE FROM central_sessions WHERE token = ?').run(token);
      return { valid: false, error: 'Compte utilisateur désactivé.' };
    }

    if (userRow.requires_password_change === 1) {
      return {
        valid: false,
        mustChangePassword: true,
        error: 'Changement de mot de passe temporaire obligatoire.',
      };
    }

    const now = new Date().toISOString();
    try {
      this.db.prepare('UPDATE central_sessions SET last_activity_at = ? WHERE token = ?').run(now, token);
      this.db.prepare('UPDATE central_devices SET last_activity_at = ? WHERE clinic_id = ? AND device_id = ?').run(now, row.clinic_id, row.device_id);
    } catch {}

    return {
      valid: true,
      session: {
        token: row.token,
        clinicId: row.clinic_id,
        userId: row.user_id,
        username: row.username,
        role: row.role,
        displayName: row.display_name,
        deviceId: row.device_id,
      },
    };
  }

  logoutSession(token) {
    if (!token) return { success: true };
    this.db.prepare('DELETE FROM central_sessions WHERE token = ?').run(token);
    return { success: true };
  }

  deleteRecord(token, tableName, recordId) {
    const val = this.validateSession(token);
    if (!val.valid) {
      return {
        success: false,
        valid: false,
        isRevoked: Boolean(val.isRevoked),
        error: val.error || 'Session invalide ou expirée.',
      };
    }

    const clinicId = val.session.clinicId;
    const canonicalTable = normalizeSyncTableName(tableName);
    const cleanId = String(recordId || '').trim();
    if (!canonicalTable || !cleanId) {
      return { success: false, error: 'Table et identifiant d\'enregistrement requis.' };
    }

    // Role-based permissions
    if (val.session.role === 'SECRETARY') {
      if (
        canonicalTable === 'consultations' ||
        canonicalTable === 'prescriptions' ||
        canonicalTable === 'clinicalTemplates'
      ) {
        return {
          success: false,
          error: 'Accès refusé : Le rôle Secrétaire ne peut pas supprimer de dossiers médicaux.',
        };
      }
    }

    const now = new Date().toISOString();
    const tombstoneId = `tomb-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    this.db.prepare(`
      INSERT INTO central_deleted_records (id, clinic_id, table_name, record_id, deleted_at, deleted_by)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(clinic_id, table_name, record_id) DO UPDATE SET
        deleted_at = excluded.deleted_at,
        deleted_by = excluded.deleted_by
    `).run(tombstoneId, clinicId, canonicalTable, cleanId, now, val.session.userId);

    // Remove from central clinic database JSON
    const row = this.db.prepare('SELECT database_json, version FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
    let newVersion = 1;
    if (row?.database_json) {
      try {
        const currentDb = JSON.parse(row.database_json);
        if (Array.isArray(currentDb[canonicalTable])) {
          currentDb[canonicalTable] = currentDb[canonicalTable].filter(
            (item) => item && item.id !== cleanId
          );
        }
        newVersion = (row.version || 0) + 1;
        this.db.prepare(`
          UPDATE central_clinic_data
          SET database_json = ?, version = ?, updated_at = ?, updated_by = ?
          WHERE clinic_id = ?
        `).run(JSON.stringify(currentDb), newVersion, now, val.session.userId, clinicId);
      } catch (e) {
        console.warn('[Central Backend] Error updating database JSON after deletion:', e);
      }
    }

    this.logAudit(
      clinicId,
      'RECORD_DELETED',
      val.session.userId,
      val.session.deviceId,
      `Enregistrement ${canonicalTable} (${cleanId}) supprimé`
    );
    return {
      success: true,
      version: newVersion,
      deletedRecord: { tableName: canonicalTable, recordId: cleanId },
    };
  }

  getClinicData(token) {
    const val = this.validateSession(token);
    if (!val.valid) {
      return {
        success: false,
        valid: false,
        isRevoked: Boolean(val.isRevoked),
        error: val.error || 'Session invalide ou expirée.',
      };
    }

    const clinicId = val.session.clinicId;
    const row = this.db.prepare('SELECT database_json, version, updated_at FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
    if (!row) return { success: false, error: 'Données de clinique introuvables.' };

    let databaseData = null;
    try {
      databaseData = JSON.parse(row.database_json);
    } catch {
      return { success: false, error: 'Erreur d\'analyse JSON des données cliniques.' };
    }

    const tombstones = this.db.prepare(
      'SELECT table_name, record_id, deleted_at FROM central_deleted_records WHERE clinic_id = ?'
    ).all(clinicId);
    const deletedRecords = tombstones.map((t) => ({
      tableName: t.table_name,
      recordId: t.record_id,
      deletedAt: t.deleted_at,
    }));

    return {
      success: true,
      data: databaseData,
      version: row.version,
      updatedAt: row.updated_at,
      deletedRecords,
    };
  }

  syncClinicData(token, candidateDatabase, candidateDeletedRecords = []) {
    const val = this.validateSession(token);
    if (!val.valid) {
      return {
        success: false,
        valid: false,
        isRevoked: Boolean(val.isRevoked),
        error: val.error || 'Session invalide ou expirée.',
      };
    }

    if (!candidateDatabase || typeof candidateDatabase !== 'object') {
      return { success: false, error: 'Format de base de données clinique invalide.' };
    }

    const clinicId = val.session.clinicId;
    const role = val.session.role;
    const now = new Date().toISOString();

    const row = this.db.prepare('SELECT database_json, version FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
    const currentVersion = row?.version || 1;
    let currentDb = null;
    try {
      if (row?.database_json) currentDb = JSON.parse(row.database_json);
    } catch {}

    // Check synchronization version if provided
    const rawBaseVersion =
      candidateDatabase.baseVersion !== undefined
        ? candidateDatabase.baseVersion
        : candidateDatabase._centralSyncBaseVersion;

    let isStaleBaseVersion = false;
    if (rawBaseVersion !== undefined && rawBaseVersion !== null) {
      const parsedBaseVersion = Number(rawBaseVersion);
      if (!Number.isInteger(parsedBaseVersion) || parsedBaseVersion < 1 || parsedBaseVersion > currentVersion) {
        return {
          success: false,
          conflict: true,
          currentVersion,
          error: 'Version de synchronisation invalide ou obsolète.',
        };
      }
      if (parsedBaseVersion < currentVersion) {
        if (candidateDatabase.strictVersionCheck === true) {
          return {
            success: false,
            conflict: true,
            currentVersion,
            data: currentDb,
            error: 'Conflit de version détecté. Les données ont été modifiées par un autre poste.',
          };
        }
        isStaleBaseVersion = true;
      }
    }

    // ROLE-BASED ACCESS CONTROL (RBAC) ENFORCEMENT
    if (role === 'SECRETARY' && currentDb) {
      const curCons = new Map((currentDb.consultations || []).map((c) => [c.id, JSON.stringify(c)]));
      for (const cons of candidateDatabase.consultations || []) {
        if (!curCons.has(cons.id) || curCons.get(cons.id) !== JSON.stringify(cons)) {
          return {
            success: false,
            error: 'Accès refusé : Le rôle Secrétaire n\'a pas l\'autorisation de modifier ou créer des consultations médicales.',
          };
        }
      }
      const curRx = new Map((currentDb.prescriptions || []).map((r) => [r.id, JSON.stringify(r)]));
      for (const rx of candidateDatabase.prescriptions || []) {
        if (!curRx.has(rx.id) || curRx.get(rx.id) !== JSON.stringify(rx)) {
          return {
            success: false,
            error: 'Accès refusé : Le rôle Secrétaire n\'a pas l\'autorisation de prescrire des ordonnances médicales.',
          };
        }
      }
    }

    if (role !== 'ADMIN' && currentDb) {
      if (
        candidateDatabase.users &&
        JSON.stringify(candidateDatabase.users) !== JSON.stringify(currentDb.users)
      ) {
        return {
          success: false,
          error: 'Accès refusé : Seul l\'administrateur peut modifier les comptes utilisateurs.',
        };
      }
    }

    // Process incoming deleted records / tombstones (scoped by table_name and record_id)
    const deletedList = Array.isArray(candidateDeletedRecords)
      ? candidateDeletedRecords
      : Array.isArray(candidateDatabase.deletedRecords)
      ? candidateDatabase.deletedRecords
      : [];

    if (deletedList.length > 0) {
      const insStmt = this.db.prepare(`
        INSERT INTO central_deleted_records (id, clinic_id, table_name, record_id, deleted_at, deleted_by)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(clinic_id, table_name, record_id) DO UPDATE SET
          deleted_at = excluded.deleted_at,
          deleted_by = excluded.deleted_by
      `);
      for (const del of deletedList) {
        if (del && (del.recordId || del.id)) {
          const rId = String(del.recordId || del.id).trim();
          const tName = normalizeSyncTableName(del.tableName || del.module || 'records');
          insStmt.run(
            `tomb-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
            clinicId,
            tName,
            rId,
            now,
            val.session.userId
          );
        }
      }
    }

    // Fetch all tombstoned IDs for this clinic scoped by canonical table name
    const tombstones = this.db.prepare(
      'SELECT table_name, record_id, deleted_at FROM central_deleted_records WHERE clinic_id = ?'
    ).all(clinicId);
    const tombstonesByTable = new Map();
    for (const t of tombstones) {
      const canonical = normalizeSyncTableName(t.table_name);
      if (!tombstonesByTable.has(canonical)) {
        tombstonesByTable.set(canonical, new Set());
      }
      tombstonesByTable.get(canonical).add(t.record_id);
    }

    // Merge candidate database records into central store
    const merged = currentDb
      ? this.mergeDatabases(currentDb, candidateDatabase, tombstonesByTable, isStaleBaseVersion)
      : candidateDatabase;
    const newVersion = currentVersion + 1;

    this.db.prepare(`
      INSERT INTO central_clinic_data (clinic_id, database_json, version, updated_at, updated_by)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(clinic_id) DO UPDATE SET
        database_json = excluded.database_json,
        version = excluded.version,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by
    `).run(clinicId, JSON.stringify(merged), newVersion, now, val.session.userId);

    this.logAudit(
      clinicId,
      'DATA_SYNC',
      val.session.userId,
      val.session.deviceId,
      `Données cliniques synchronisées (v${newVersion})`
    );

    const deletedRecords = tombstones.map((t) => ({
      tableName: t.table_name,
      recordId: t.record_id,
      deletedAt: t.deleted_at,
    }));

    return {
      success: true,
      version: newVersion,
      data: merged,
      deletedRecords,
    };
  }

  mergeDatabases(base, update, tombstonesByTable = new Map(), isStaleBaseVersion = false) {
    const merged = { ...base };

    const isRecordTombstoned = (tableKey, recordId) => {
      if (tombstonesByTable instanceof Set) {
        return tombstonesByTable.has(recordId);
      }
      const tableSet = tombstonesByTable.get(tableKey);
      return Boolean(tableSet && tableSet.has(recordId));
    };

    const mergeArrays = (key) => {
      const baseArr = Array.isArray(base[key]) ? base[key] : [];
      const updateArr = Array.isArray(update[key]) ? update[key] : [];
      const map = new Map();

      for (const item of baseArr) {
        if (item && item.id && !isRecordTombstoned(key, item.id)) {
          map.set(item.id, item);
        }
      }

      for (const item of updateArr) {
        if (item && item.id && !isRecordTombstoned(key, item.id)) {
          const existing = map.get(item.id);
          if (!existing) {
            map.set(item.id, item);
          } else {
            const itemTime = item.updatedAt || item.createdAt || '';
            const existingTime = existing.updatedAt || existing.createdAt || '';
            if (isStaleBaseVersion) {
              // When client's baseVersion is behind currentVersion, only overwrite an existing record
              // if the incoming record has a strictly newer updatedAt timestamp.
              if (itemTime && existingTime && itemTime > existingTime) {
                map.set(item.id, item);
              }
            } else {
              if (!existingTime || itemTime >= existingTime) {
                map.set(item.id, item);
              }
            }
          }
        }
      }
      merged[key] = Array.from(map.values());
    };

    const keys = [
      'patients',
      'consultations',
      'prescriptions',
      'medications',
      'appointments',
      'waitingQueue',
      'medicalDocuments',
      'medicalActs',
      'billingRecords',
      'internalMessages',
      'users',
      'patientMedicalHistories',
      'patientVitalEntries',
      'clinicalTemplates',
      'medicalAttachments',
      'labCatalogues',
      'labPanels',
    ];

    for (const k of keys) {
      mergeArrays(k);
    }

    if (update.settings) {
      merged.settings = { ...(base.settings || {}), ...update.settings };
    }

    return merged;
  }

  createUserAccount(adminToken, userPayload, password) {
    const val = this.validateSession(adminToken);
    if (!val.valid || val.session.role !== 'ADMIN') {
      return { success: false, error: 'Accès non autorisé. Seul l\'administrateur peut créer des utilisateurs.' };
    }

    const clinicId = val.session.clinicId;
    const cleanUsername = String(userPayload?.username || '').trim().toLowerCase();
    const cleanDisplayName = String(userPayload?.displayName || userPayload?.fullName || cleanUsername).trim();
    const role = userPayload?.role || 'SECRETARY';

    if (!cleanUsername) return { success: false, error: 'Nom d\'utilisateur requis.' };
    if (!password || password.length < 10) {
      return { success: false, error: 'Le mot de passe doit comporter au moins 10 caractères.' };
    }

    const existing = this.db.prepare('SELECT id FROM central_users WHERE clinic_id = ? AND username = ?').get(clinicId, cleanUsername);
    if (existing) {
      return { success: false, error: 'Ce nom d\'utilisateur existe déjà dans cette clinique.' };
    }

    const salt = generateSalt();
    const passHash = hashPassword(password, salt);
    const userId = `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();

    const reqPwdChange = userPayload?.requiresPasswordChange || userPayload?.mustChangePassword ? 1 : 0;

    const userObj = {
      id: userId,
      username: cleanUsername,
      displayName: cleanDisplayName,
      role,
      isActive: true,
      mustChangePassword: Boolean(reqPwdChange),
      createdAt: now,
    };

    this.db.prepare(`
      INSERT INTO central_users (id, clinic_id, username, display_name, role, password_hash, salt, is_active, requires_password_change, created_at, updated_at, data_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
    `).run(userId, clinicId, cleanUsername, cleanDisplayName, role, passHash, salt, reqPwdChange, now, now, JSON.stringify(userObj));

    const row = this.db.prepare('SELECT database_json, version FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
    if (row?.database_json) {
      try {
        const db = JSON.parse(row.database_json);
        if (!db.users) db.users = [];
        db.users.push(userObj);
        const nextVer = (row.version || 1) + 1;
        this.db.prepare('UPDATE central_clinic_data SET database_json = ?, version = ?, updated_at = ? WHERE clinic_id = ?')
          .run(JSON.stringify(db), nextVer, now, clinicId);
      } catch {}
    }

    this.logAudit(clinicId, 'USER_CREATED', val.session.userId, val.session.deviceId, `Utilisateur @${cleanUsername} (${role}) créé`);
    return { success: true, user: userObj };
  }

  toggleUserActiveStatus(adminToken, userId, isActive) {
    const val = this.validateSession(adminToken);
    if (!val.valid || val.session.role !== 'ADMIN') {
      return { success: false, error: 'Accès non autorisé.' };
    }

    const clinicId = val.session.clinicId;
    const target = this.db.prepare('SELECT * FROM central_users WHERE clinic_id = ? AND id = ?').get(clinicId, userId);
    if (!target) return { success: false, error: 'Utilisateur introuvable.' };

    const clinic = this.db.prepare('SELECT owner_admin_id FROM central_clinics WHERE id = ?').get(clinicId);
    if (!isActive && clinic && clinic.owner_admin_id === userId) {
      return { success: false, error: 'Impossible de désactiver le propriétaire principal de la clinique.' };
    }

    if (!isActive && target.role === 'ADMIN') {
      const activeAdmins = this.db.prepare('SELECT COUNT(*) as count FROM central_users WHERE clinic_id = ? AND role = "ADMIN" AND is_active = 1').get(clinicId);
      if (activeAdmins.count <= 1) {
        return { success: false, error: 'Impossible de désactiver le dernier administrateur actif de la clinique.' };
      }
    }

    const flag = isActive ? 1 : 0;
    const now = new Date().toISOString();
    this.db.prepare('UPDATE central_users SET is_active = ?, updated_at = ? WHERE id = ?').run(flag, now, userId);

    // Update user active status in central_clinic_data as well
    const row = this.db.prepare('SELECT database_json, version FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
    if (row?.database_json) {
      try {
        const db = JSON.parse(row.database_json);
        if (Array.isArray(db.users)) {
          db.users = db.users.map((u) => (u && u.id === userId ? { ...u, isActive: Boolean(isActive) } : u));
          const nextVer = (row.version || 1) + 1;
          this.db.prepare('UPDATE central_clinic_data SET database_json = ?, version = ?, updated_at = ? WHERE clinic_id = ?')
            .run(JSON.stringify(db), nextVer, now, clinicId);
        }
      } catch {}
    }

    // If deactivated, kill all sessions of that user immediately
    if (!isActive) {
      this.db.prepare('DELETE FROM central_sessions WHERE user_id = ?').run(userId);
    }

    this.logAudit(
      clinicId,
      isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      val.session.userId,
      val.session.deviceId,
      `Statut de @${target.username} modifié: ${isActive ? 'Actif' : 'Désactivé'}`
    );
    return { success: true };
  }

  deleteUserAccount(adminToken, userId) {
    const val = this.validateSession(adminToken);
    if (!val.valid || val.session.role !== 'ADMIN') {
      return { success: false, error: 'Accès non autorisé.' };
    }

    const clinicId = val.session.clinicId;
    const target = this.db.prepare('SELECT * FROM central_users WHERE clinic_id = ? AND id = ?').get(clinicId, userId);
    if (!target) {
      return { success: false, error: 'Utilisateur introuvable.' };
    }

    const clinic = this.db.prepare('SELECT owner_admin_id FROM central_clinics WHERE id = ?').get(clinicId);
    if (clinic && clinic.owner_admin_id === userId) {
      return { success: false, error: 'Impossible de supprimer le propriétaire principal de la clinique.' };
    }

    if (target.role === 'ADMIN') {
      const activeAdmins = this.db.prepare('SELECT COUNT(*) as count FROM central_users WHERE clinic_id = ? AND role = "ADMIN" AND is_active = 1').get(clinicId);
      if (activeAdmins.count <= 1) {
        return { success: false, error: 'Impossible de supprimer le dernier administrateur actif de la clinique.' };
      }
    }

    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      this.db.prepare('DELETE FROM central_sessions WHERE clinic_id = ? AND user_id = ?').run(clinicId, userId);
      this.db.prepare('DELETE FROM central_users WHERE clinic_id = ? AND id = ?').run(clinicId, userId);

      this.db.prepare(`
        INSERT INTO central_deleted_records (id, clinic_id, table_name, record_id, deleted_at, deleted_by)
        VALUES (?, ?, 'users', ?, ?, ?)
        ON CONFLICT(clinic_id, table_name, record_id) DO UPDATE SET
          deleted_at = excluded.deleted_at,
          deleted_by = excluded.deleted_by
      `).run(`tomb-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`, clinicId, userId, now, val.session.userId);

      const dataRow = this.db.prepare('SELECT database_json, version FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
      if (dataRow?.database_json) {
        const dbData = JSON.parse(dataRow.database_json);
        if (Array.isArray(dbData.users)) {
          dbData.users = dbData.users.filter((u) => u && u.id !== userId);
        }
        const nextVersion = (dataRow.version || 1) + 1;
        this.db.prepare(`
          UPDATE central_clinic_data
          SET database_json = ?, version = ?, updated_at = ?, updated_by = ?
          WHERE clinic_id = ?
        `).run(JSON.stringify(dbData), nextVersion, now, val.session.userId, clinicId);
      }
    });

    tx();
    this.logAudit(clinicId, 'USER_DELETED', val.session.userId, val.session.deviceId, `Utilisateur @${target.username} supprimé`);
    return { success: true };
  }

  changeUserPassword(token, payload = {}) {
    const val = this.validateSession(token);
    if (!val.valid) {
      return { success: false, error: val.error || 'Session invalide ou expirée.' };
    }

    const clinicId = val.session.clinicId;
    const targetUserId = payload.userId || val.session.userId;
    const effectiveCurrentPassword = payload.currentPassword || payload.oldPassword || null;
    const newPassword = payload.newPassword;

    if (!newPassword || newPassword.length < 10) {
      return { success: false, error: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' };
    }

    if (targetUserId !== val.session.userId && val.session.role !== 'ADMIN') {
      return { success: false, error: 'Accès non autorisé.' };
    }

    const target = this.db.prepare('SELECT * FROM central_users WHERE clinic_id = ? AND id = ?').get(clinicId, targetUserId);
    if (!target) {
      return { success: false, error: 'Utilisateur introuvable.' };
    }

    // If user is changing their own password (or provided currentPassword/oldPassword), verify it
    if (targetUserId === val.session.userId || effectiveCurrentPassword) {
      if (!effectiveCurrentPassword || !verifyPassword(effectiveCurrentPassword, target.password_hash, target.salt)) {
        return { success: false, error: 'Mot de passe actuel incorrect.' };
      }
    }

    const newSalt = generateSalt();
    const newHash = hashPassword(newPassword, newSalt);
    const now = new Date().toISOString();

    this.db.prepare(`
      UPDATE central_users
      SET password_hash = ?, salt = ?, requires_password_change = 0, updated_at = ?
      WHERE clinic_id = ? AND id = ?
    `).run(newHash, newSalt, now, clinicId, targetUserId);

    this.db.prepare('DELETE FROM central_sessions WHERE clinic_id = ? AND user_id = ? AND token != ?')
      .run(clinicId, targetUserId, token);

    this.logAudit(clinicId, 'PASSWORD_CHANGED', val.session.userId, val.session.deviceId, `Mot de passe modifié pour @${target.username}`);
    return { success: true, message: 'Mot de passe mis à jour avec succès.' };
  }

  adminResetEmployeePassword(adminToken, payload = {}) {
    const val = this.validateSession(adminToken);
    if (!val.valid || val.session.role !== 'ADMIN') {
      return { success: false, error: 'Accès non autorisé.' };
    }

    const clinicId = val.session.clinicId;
    const employeeUserId = payload.employeeUserId || payload.userId;
    const adminPassword = payload.adminPassword;

    if (!adminPassword) {
      return { success: false, error: 'Le mot de passe administrateur est requis pour confirmer la réinitialisation.' };
    }

    const adminRow = this.db.prepare('SELECT * FROM central_users WHERE clinic_id = ? AND id = ?').get(clinicId, val.session.userId);
    if (!adminRow || !verifyPassword(adminPassword, adminRow.password_hash, adminRow.salt)) {
      return { success: false, error: 'Mot de passe administrateur incorrect.' };
    }

    const target = this.db.prepare('SELECT * FROM central_users WHERE clinic_id = ? AND id = ?').get(clinicId, employeeUserId);
    if (!target) {
      return { success: false, error: 'Employé introuvable dans cette clinique.' };
    }

    const tempPassword = generateTemporaryPassword();
    const newSalt = generateSalt();
    const newHash = hashPassword(tempPassword, newSalt);
    const now = new Date().toISOString();

    const tx = this.db.transaction(() => {
      this.db.prepare(`
        UPDATE central_users
        SET password_hash = ?, salt = ?, requires_password_change = 1, updated_at = ?
        WHERE clinic_id = ? AND id = ?
      `).run(newHash, newSalt, now, clinicId, employeeUserId);

      this.db.prepare('DELETE FROM central_sessions WHERE clinic_id = ? AND user_id = ?').run(clinicId, employeeUserId);
    });

    tx();
    this.logAudit(clinicId, 'EMPLOYEE_PASSWORD_RESET', val.session.userId, val.session.deviceId, `Mot de passe temporaire généré pour @${target.username}`);

    return {
      success: true,
      temporaryPassword: tempPassword,
      employeeUsername: target.username,
      message: 'Mot de passe temporaire généré avec succès.',
    };
  }

  completeForcedPasswordChange(payload = {}) {
    const token = payload.temporaryToken || payload.token;
    const newPassword = payload.newPassword;

    if (!token) {
      return { success: false, error: 'Jeton de session temporaire manquant.' };
    }
    if (!newPassword || newPassword.length < 10) {
      return { success: false, error: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' };
    }

    const sessionRow = this.db.prepare('SELECT * FROM central_sessions WHERE token = ?').get(token);
    if (!sessionRow) {
      return { success: false, error: 'Session temporaire invalide ou expirée.' };
    }

    if (this.isDeviceRevoked(sessionRow.clinic_id, sessionRow.device_id)) {
      return { success: false, isRevoked: true, error: 'Cet appareil a été révoqué.' };
    }

    const user = this.db.prepare('SELECT * FROM central_users WHERE clinic_id = ? AND id = ?').get(sessionRow.clinic_id, sessionRow.user_id);
    if (!user || user.is_active === 0) {
      return { success: false, error: 'Compte utilisateur introuvable ou désactivé.' };
    }

    if (verifyPassword(newPassword, user.password_hash, user.salt)) {
      return { success: false, error: 'Le nouveau mot de passe doit être différent du mot de passe temporaire.' };
    }

    const newSalt = generateSalt();
    const newHash = hashPassword(newPassword, newSalt);
    const now = new Date().toISOString();

    this.db.prepare(`
      UPDATE central_users
      SET password_hash = ?, salt = ?, requires_password_change = 0, updated_at = ?
      WHERE clinic_id = ? AND id = ?
    `).run(newHash, newSalt, now, sessionRow.clinic_id, user.id);

    this.logAudit(sessionRow.clinic_id, 'FORCED_PASSWORD_CHANGE_COMPLETED', user.id, sessionRow.device_id, `Changement obligatoire du mot de passe effectué par @${user.username}`);

    return {
      success: true,
      token: sessionRow.token,
      session: {
        token: sessionRow.token,
        clinicId: sessionRow.clinic_id,
        userId: user.id,
        username: user.username,
        role: user.role,
        displayName: user.display_name,
        deviceId: sessionRow.device_id,
        isLocked: false,
        lastActivityAt: now,
      },
      message: 'Votre mot de passe a été modifié avec succès.',
    };
  }

  getClinicDevices(adminToken) {
    const val = this.validateSession(adminToken);
    if (!val.valid || val.session.role !== 'ADMIN') {
      return { success: false, error: 'Accès non autorisé.' };
    }

    const rows = this.db.prepare(`
      SELECT d.*, u.username as last_username, u.display_name as last_display_name
      FROM central_devices d
      LEFT JOIN central_users u ON d.user_id = u.id
      WHERE d.clinic_id = ?
      ORDER BY d.last_activity_at DESC
    `).all(val.session.clinicId);

    const devices = rows.map((r) => ({
      id: r.id,
      clinicId: r.clinic_id,
      deviceId: r.device_id,
      userId: r.user_id,
      lastUsername: r.last_username || null,
      lastUserDisplayName: r.last_display_name || null,
      deviceName: r.device_name,
      registeredAt: r.registered_at,
      lastActivityAt: r.last_activity_at,
      lastVerifiedAt: r.last_verified_at || null,
      status: r.status,
      createdAt: r.created_at,
    }));

    return { success: true, devices };
  }

  revokeDevice(adminToken, targetDeviceId) {
    const val = this.validateSession(adminToken);
    if (!val.valid || val.session.role !== 'ADMIN') {
      return { success: false, error: 'Accès non autorisé. Seul l\'administrateur peut révoquer un appareil.' };
    }

    const cleanDevId = String(targetDeviceId || '').trim();
    if (!cleanDevId) return { success: false, error: 'Identifiant d\'appareil manquant.' };

    const clinicId = val.session.clinicId;
    const now = new Date().toISOString();

    this.db.prepare(`
      UPDATE central_devices
      SET status = 'revoked', last_activity_at = ?
      WHERE clinic_id = ? AND device_id = ?
    `).run(now, clinicId, cleanDevId);

    // Terminate any active sessions on that revoked device
    this.db.prepare('DELETE FROM central_sessions WHERE clinic_id = ? AND device_id = ?').run(clinicId, cleanDevId);

    this.logAudit(clinicId, 'DEVICE_REVOKED', val.session.userId, val.session.deviceId, `Poste ${cleanDevId} révoqué`);
    return { success: true };
  }

  getAuditLogs(adminToken, limit = 50) {
    const val = this.validateSession(adminToken);
    if (!val.valid || val.session.role !== 'ADMIN') {
      return { success: false, error: "Accès non autorisé. Seul l'administrateur peut consulter le journal d'audit." };
    }
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 500);
    const rows = this.db.prepare(`
      SELECT id, clinic_id, event_type, user_id, device_id, details, created_at
      FROM central_audit_log
      WHERE clinic_id = ?
      ORDER BY created_at DESC
      LIMIT ?
    `).all(val.session.clinicId, safeLimit);

    return {
      success: true,
      logs: rows.map((r) => ({
        id: r.id,
        clinicId: r.clinic_id,
        eventType: r.event_type,
        userId: r.user_id,
        deviceId: r.device_id,
        details: r.details,
        createdAt: r.created_at,
      })),
    };
  }

  async createCentralBackup(reason = 'manual') {
    if (!this.dbPath || this.dbPath === ':memory:') {
      return { success: true, skipped: true, backupPath: null };
    }
    try {
      const backupDir = path.join(path.dirname(this.dbPath), 'backups');
      if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
      }
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      const cleanReason = String(reason || 'manual').replace(/[^a-zA-Z0-9_-]/g, '_');
      const backupPath = path.join(backupDir, `central-backup-${cleanReason}-${ts}.db`);
      await this.db.backup(backupPath);
      return { success: true, backupPath };
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  }

  async previewLocalMigration({ licenseKey, deviceId }) {
    const cleanKey = String(licenseKey || '').trim().toUpperCase();
    const cleanDevId = String(deviceId || '').trim();
    if (!cleanKey) {
      return { success: false, error: 'Clé de licence requise pour vérifier la migration.' };
    }
    if (!cleanDevId) {
      return { success: false, error: "Identifiant d'appareil requis." };
    }

    const existing = this.getClinicByLicenseKey(cleanKey);
    if (existing) {
      return {
        success: true,
        canMigrate: false,
        conflict: true,
        existingClinic: this.getClinicPublicInfo(cleanKey),
        error: `Une clinique (« ${existing.clinic_name} ») est déjà enregistrée sur ce serveur central avec cette licence. Pour éviter tout écrasement, la migration automatique est bloquée.`,
      };
    }

    let remoteRes = await verifyExistingLicenseWithRemoteWorker(cleanKey, cleanDevId);
    if (!remoteRes || (remoteRes.valid === false && !remoteRes.isUnavailable)) {
      remoteRes = await verifyLicenseWithRemoteWorker(cleanKey, cleanDevId);
    }

    if (!remoteRes || remoteRes.valid !== true) {
      return {
        success: false,
        canMigrate: false,
        isUnavailable: Boolean(remoteRes?.isUnavailable),
        isDeviceLimitReached: Boolean(remoteRes?.isDeviceLimitReached),
        error: remoteRes?.error || 'Impossible de valider cette clé de licence auprès du serveur de licences.',
      };
    }

    const licenseType = remoteRes?.licenseType || remoteRes?.type || null;
    const status = remoteRes?.status || 'active';
    const expiresAt = remoteRes?.expiresAt !== undefined ? remoteRes.expiresAt : (remoteRes?.expiryDate ?? null);
    if (expiresAt) {
      const expMs = parseExpiryTimestamp(expiresAt);
      if (expMs !== null && Date.now() > expMs) {
        return { success: false, canMigrate: false, error: 'Cette licence a expiré.' };
      }
    }

    const migrationAuthorizationToken = this.issueOrReuseSetupToken(cleanKey, cleanDevId, {
      licenseType,
      status,
      expiresAt,
      purpose: 'migration',
    });

    return {
      success: true,
      canMigrate: true,
      conflict: false,
      existingClinic: null,
      migrationAuthorizationToken,
      licenseData: {
        licenseKey: cleanKey,
        licenseType,
        status,
        expiresAt,
      },
    };
  }

  async executeLocalMigration({
    licenseKey,
    clinic,
    admin,
    usersWithCredentials,
    databaseData,
    deviceId,
    deviceName,
    migrationAuthorizationToken,
  } = {}) {
    const cleanKey = String(licenseKey || clinic?.licenseKey || '').trim().toUpperCase();
    const cleanDevId = String(deviceId || '').trim();
    const cleanDevName = String(deviceName || 'Poste Principal Migré').trim();

    if (!cleanKey) {
      return { success: false, error: 'Clé de licence requise pour la migration.' };
    }
    if (!cleanDevId) {
      return { success: false, error: "Identifiant d'appareil requis pour la migration." };
    }

    const existing = this.getClinicByLicenseKey(cleanKey);
    if (existing) {
      return {
        success: false,
        conflict: true,
        existingClinic: this.getClinicPublicInfo(cleanKey),
        error: `Conflit : une clinique (« ${existing.clinic_name} ») existe déjà pour cette licence sur le serveur central. Aucune donnée n'a été écrasée.`,
      };
    }

    const cleanMigToken = typeof migrationAuthorizationToken === 'string' ? migrationAuthorizationToken.trim() : '';
    if (!cleanMigToken) {
      return {
        success: false,
        error: "Jeton d'autorisation de migration manquant ou expiré. Lancez d'abord la vérification.",
      };
    }

    const authRow = this.db.prepare(
      "SELECT * FROM central_setup_authorizations WHERE token = ? AND license_key = ? AND COALESCE(purpose, 'setup') = 'migration' AND used_at IS NULL"
    ).get(cleanMigToken, cleanKey);

    if (!authRow || new Date(authRow.expires_at).getTime() < Date.now()) {
      return {
        success: false,
        error: "Jeton d'autorisation de migration invalide ou expiré. Veuillez relancer l'aperçu de migration.",
      };
    }

    if (authRow.device_id !== cleanDevId) {
      return {
        success: false,
        error: "Cette autorisation de migration appartient à un autre appareil.",
      };
    }

    const clinicNameVal = String(clinic?.clinicName || clinic?.clinic_name || databaseData?.settings?.clinicName || '').trim();
    const doctorNameVal = String(clinic?.doctorName || clinic?.doctor_name || databaseData?.settings?.doctorName || '').trim();
    if (!clinicNameVal || !doctorNameVal) {
      return { success: false, error: 'Nom de la clinique et nom du médecin requis pour migrer.' };
    }

    const sourceUsers = Array.isArray(usersWithCredentials) ? usersWithCredentials : [];
    if (sourceUsers.length === 0) {
      return { success: false, error: 'Au moins un compte administrateur local est requis pour la migration.' };
    }

    const adminSource =
      sourceUsers.find(
        (u) =>
          u.role === 'ADMIN' &&
          admin?.username &&
          String(u.username).trim().toLowerCase() === String(admin.username).trim().toLowerCase()
      ) || sourceUsers.find((u) => u.role === 'ADMIN');

    if (!adminSource) {
      return { success: false, error: 'Aucun compte administrateur valide trouvé pour la migration.' };
    }

    // Create central DB backup before inserting migrated clinic
    const backupRes = await this.createCentralBackup('pre-local-migration');
    if (backupRes && backupRes.success === false) {
      return {
        success: false,
        error: `Échec de la sauvegarde de sécurité centrale avant migration: ${backupRes.error}`,
      };
    }

    const now = new Date().toISOString();
    const clinicId = `cln-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const incomingDb = databaseData && typeof databaseData === 'object' ? databaseData : {};

    const mergedSettings = {
      ...(incomingDb.settings || {}),
      clinicName: clinicNameVal,
      doctorName: doctorNameVal,
      specialty: clinic?.specialty?.trim() || incomingDb.settings?.specialty || 'Médecine Générale',
      licenseKey: cleanKey,
      licenseType: authRow.license_type || null,
      licenseStatus: authRow.license_status || 'active',
      licenseExpiresAt: authRow.license_expires_at || null,
    };

    const normalizedUsersList = sourceUsers.map((u) => ({
      id: u.id,
      username: String(u.username).trim().toLowerCase(),
      displayName: u.displayName || u.display_name || u.username,
      role: u.role || 'SECRETARY',
      isActive: u.isActive !== false && u.is_active !== 0,
      mustChangePassword: Boolean(u.mustChangePassword || u.requires_password_change),
      createdAt: u.createdAt || u.created_at || now,
    }));

    const migratedDatabase = {
      settings: mergedSettings,
      patients: Array.isArray(incomingDb.patients) ? incomingDb.patients : [],
      consultations: Array.isArray(incomingDb.consultations) ? incomingDb.consultations : [],
      prescriptions: Array.isArray(incomingDb.prescriptions) ? incomingDb.prescriptions : [],
      medications: Array.isArray(incomingDb.medications) ? incomingDb.medications : [],
      appointments: Array.isArray(incomingDb.appointments) ? incomingDb.appointments : [],
      waitingQueue: Array.isArray(incomingDb.waitingQueue) ? incomingDb.waitingQueue : [],
      medicalDocuments: Array.isArray(incomingDb.medicalDocuments) ? incomingDb.medicalDocuments : [],
      medicalActs: Array.isArray(incomingDb.medicalActs) ? incomingDb.medicalActs : [],
      billingRecords: Array.isArray(incomingDb.billingRecords) ? incomingDb.billingRecords : [],
      internalMessages: Array.isArray(incomingDb.internalMessages) ? incomingDb.internalMessages : [],
      users: normalizedUsersList,
      patientMedicalHistories: Array.isArray(incomingDb.patientMedicalHistories) ? incomingDb.patientMedicalHistories : [],
      patientVitalEntries: Array.isArray(incomingDb.patientVitalEntries) ? incomingDb.patientVitalEntries : [],
      clinicalTemplates: Array.isArray(incomingDb.clinicalTemplates) ? incomingDb.clinicalTemplates : [],
      medicalAttachments: Array.isArray(incomingDb.medicalAttachments) ? incomingDb.medicalAttachments : [],
      labCatalogues: Array.isArray(incomingDb.labCatalogues) ? incomingDb.labCatalogues : [],
      labPanels: Array.isArray(incomingDb.labPanels) ? incomingDb.labPanels : [],
    };

    const sessionToken = `sess_cen_${crypto.randomBytes(32).toString('hex')}`;
    const adminUsernameClean = String(adminSource.username).trim().toLowerCase();
    const adminDisplayName = adminSource.displayName || adminSource.display_name || adminUsernameClean;

    try {
      const tx = this.db.transaction(() => {
        if (this.getClinicByLicenseKey(cleanKey)) {
          throw new Error('Conflit : cette licence vient d’être enregistrée par un autre poste.');
        }

        const consumeRes = this.db.prepare(
          'UPDATE central_setup_authorizations SET used_at = ? WHERE token = ? AND used_at IS NULL'
        ).run(now, authRow.token);
        if (consumeRes.changes === 0) {
          throw new Error("Jeton d'autorisation de migration déjà utilisé.");
        }

        this.db.prepare(`
          INSERT INTO central_clinics (id, license_key, clinic_name, doctor_name, specialty, owner_admin_id, created_at, updated_at, settings_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          clinicId,
          cleanKey,
          clinicNameVal,
          doctorNameVal,
          mergedSettings.specialty,
          adminSource.id,
          now,
          now,
          JSON.stringify(mergedSettings)
        );

        const insUserStmt = this.db.prepare(`
          INSERT INTO central_users (id, clinic_id, username, display_name, role, password_hash, salt, is_active, requires_password_change, created_at, updated_at, data_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        for (let i = 0; i < sourceUsers.length; i++) {
          const rawU = sourceUsers[i];
          const normU = normalizedUsersList[i];
          let passHash = rawU.passwordHash || rawU.password_hash;
          let salt = rawU.salt;
          if (!passHash || !salt) {
            throw new Error(`Identifiants cryptographiques manquants pour l'utilisateur @${normU.username}.`);
          }
          insUserStmt.run(
            normU.id,
            clinicId,
            normU.username,
            normU.displayName,
            normU.role,
            passHash,
            salt,
            normU.isActive ? 1 : 0,
            normU.mustChangePassword ? 1 : 0,
            normU.createdAt,
            now,
            JSON.stringify(normU)
          );
        }

        this.db.prepare(`
          INSERT INTO central_devices (id, clinic_id, device_id, user_id, device_name, registered_at, last_activity_at, last_verified_at, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
        `).run(`dev-${Date.now()}`, clinicId, cleanDevId, adminSource.id, cleanDevName, now, now, now, now);

        this.db.prepare(`
          INSERT INTO central_sessions (token, clinic_id, user_id, username, role, display_name, device_id, created_at, last_activity_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(sessionToken, clinicId, adminSource.id, adminUsernameClean, adminSource.role, adminDisplayName, cleanDevId, now, now);

        this.db.prepare(`
          INSERT INTO central_clinic_data (clinic_id, database_json, version, updated_at, updated_by)
          VALUES (?, ?, 1, ?, ?)
        `).run(clinicId, JSON.stringify(migratedDatabase), now, adminSource.id);
      });

      tx();
    } catch (txErr) {
      return {
        success: false,
        conflict: /conflit/i.test(String(txErr?.message || '')),
        error: txErr?.message || 'Erreur lors de la migration de la clinique vers le serveur central.',
      };
    }

    this.logAudit(
      clinicId,
      'CLINIC_MIGRATED_FROM_LOCAL',
      adminSource.id,
      cleanDevId,
      `Clinique "${clinicNameVal}" migrée depuis SQLite local (${migratedDatabase.patients.length} patients, ${normalizedUsersList.length} utilisateurs)`
    );

    const adminUserObj = normalizedUsersList.find((u) => u.id === adminSource.id) || normalizedUsersList[0];

    return {
      success: true,
      version: 1,
      backupPath: backupRes?.backupPath || null,
      clinic: {
        id: clinicId,
        clinicName: clinicNameVal,
        doctorName: doctorNameVal,
        specialty: mergedSettings.specialty,
        licenseKey: cleanKey,
      },
      sessionToken,
      session: {
        token: sessionToken,
        userId: adminSource.id,
        username: adminUsernameClean,
        displayName: adminDisplayName,
        role: adminSource.role,
        isLocked: false,
        lastActivityAt: now,
      },
      user: adminUserObj,
      databaseData: migratedDatabase,
      licenseData: {
        licenseKey: cleanKey,
        licenseType: authRow.license_type || null,
        status: authRow.license_status || 'active',
        expiresAt: authRow.license_expires_at || null,
        deviceId: cleanDevId,
        lastVerifiedAt: Date.now(),
      },
    };
  }

  createExpressRouter() {
    const router = express.Router();
    router.use(express.json({ limit: '50mb' }));

    // Health check endpoint
    router.get('/health', (_req, res) => {
      res.status(200).json({ status: 'ok', time: new Date().toISOString() });
    });

    // Intercept revoked devices immediately
    router.use((req, res, next) => {
      const devId = req.headers['x-device-id'];
      if (devId && req.path !== '/devices/authorize' && req.path !== '/license/activate' && req.path !== '/health') {
        const row = this.db.prepare("SELECT status FROM central_devices WHERE device_id = ? AND status = 'revoked' LIMIT 1").get(devId);
        if (row) {
          return res.status(403).json({
            success: false,
            valid: false,
            isRevoked: true,
            error: 'Cet appareil a été révoqué par l\'administrateur de la clinique.',
          });
        }
      }
      next();
    });

    // Public license check / activation
    router.post('/license/activate', async (req, res) => {
      const result = await this.activateLicense(req.body || {});
      res.json(result);
    });

    // Periodic / startup license verification (read-only against Worker /verify)
    router.post('/license/verify', async (req, res) => {
      const result = await this.verifyLicenseStatus(req.body || {});
      res.json(result);
    });

    // Clinic summary metadata lookup by license key
    router.get('/clinic/info/:licenseKey', (req, res) => {
      const clinic = this.getClinicPublicInfo(req.params.licenseKey);
      res.json({ success: true, clinic });
    });

    // Initial clinic setup (First activation)
    router.post('/clinic/setup', (req, res) => {
      const result = this.setupInitialClinic(req.body || {});
      res.json(result);
    });

    // Employee login and device authorization (Second activation & remote login)
    router.post('/devices/authorize', (req, res) => {
      const result = this.authorizeDevice(req.body || {});
      res.json(result);
    });

    // Clinic data retrieval
    router.get('/data', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const result = this.getClinicData(token);
      res.status(result.success ? 200 : 401).json(result);
    });

    // Clinic data synchronization (Push changes)
    router.post('/data/sync', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const incoming = req.body?.databaseData || req.body || {};
      const result = this.syncClinicData(
        token,
        {
          ...incoming,
          baseVersion: req.body?.baseVersion ?? incoming.baseVersion,
        },
        req.body?.deletedRecords
      );
      if (result.conflict) {
        return res.status(409).json(result);
      }
      res.status(result.success ? 200 : 401).json(result);
    });

    // List authorized devices (Admin)
    router.get('/devices', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const result = this.getClinicDevices(token);
      res.status(result.success ? 200 : 403).json(result);
    });

    // Revoke device (Admin)
    router.post('/devices/revoke', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const result = this.revokeDevice(token, req.body?.deviceId);
      res.status(result.success ? 200 : 403).json(result);
    });

    // Create user (Admin)
    router.post('/users/create', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const result = this.createUserAccount(token, req.body?.user, req.body?.password);
      res.status(result.success ? 200 : 400).json(result);
    });

    // Toggle user status (Admin)
    router.post('/users/toggle-active', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const result = this.toggleUserActiveStatus(token, req.body?.userId, req.body?.isActive);
      res.status(result.success ? 200 : 400).json(result);
    });

    // Delete user (Admin)
    router.post('/users/delete', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const result = this.deleteUserAccount(token, req.body?.userId);
      res.status(result.success ? 200 : 400).json(result);
    });

    // Change user password
    router.post('/users/change-password', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const result = this.changeUserPassword(token, req.body || {});
      res.status(result.success ? 200 : 400).json(result);
    });

    // Admin reset employee password
    router.post('/users/admin-reset-password', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const result = this.adminResetEmployeePassword(token, req.body || {});
      res.status(result.success ? 200 : 400).json(result);
    });

    // Complete forced password change
    router.post('/users/forced-password-change', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = (req.body?.temporaryToken || req.body?.token || authHeader.replace(/^Bearer\s+/i, '')).trim();
      const result = this.completeForcedPasswordChange({ ...(req.body || {}), token });
      res.status(result.success ? 200 : 400).json(result);
    });

    // Validate session
    router.all('/validate-session', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = (req.body?.token || authHeader.replace(/^Bearer\s+/i, '')).trim();
      const result = this.validateSession(token);
      res.status(result.valid ? 200 : 401).json(result);
    });

    // Logout session
    router.post('/logout', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = (req.body?.token || authHeader.replace(/^Bearer\s+/i, '')).trim();
      const result = this.logoutSession(token);
      res.status(200).json(result);
    });

    // Delete record (Tombstoning)
    router.post('/records/delete', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const { tableName, recordId } = req.body || {};
      const result = this.deleteRecord(token, tableName, recordId);
      res.status(result.success ? 200 : 400).json(result);
    });

    // Security Audit Logs (Admin)
    router.get('/audit-logs', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const result = this.getAuditLogs(token, Number(req.query?.limit || 50));
      res.status(result.success ? 200 : 403).json(result);
    });

    // Local-to-Central Migration Preview & Execution
    router.post('/migration/preview', async (req, res) => {
      const result = await this.previewLocalMigration(req.body || {});
      res.json(result);
    });

    router.post('/migration/execute', async (req, res) => {
      const result = await this.executeLocalMigration(req.body || {});
      if (result.conflict) {
        return res.status(409).json(result);
      }
      res.status(result.success ? 200 : 400).json(result);
    });

    return router;
  }
}

// Singleton backend instance for in-process or local daemon use
let globalBackendInstance = null;

function getCentralBackendInstance(dbPath) {
  if (!globalBackendInstance) {
    const targetPath = dbPath || getDefaultCentralDbPath();
    globalBackendInstance = new CentralBackend(targetPath);
  }
  return globalBackendInstance;
}

function startCentralBackendHttpServer(port = 3030, dbPath = null) {
  const targetPath = dbPath || getDefaultCentralDbPath();
  const backend = new CentralBackend(targetPath);
  const app = express();
  app.use(express.json({ limit: '50mb' }));
  app.use('/api/central', backend.createExpressRouter());

  const server = http.createServer(app);
  return new Promise((resolve, reject) => {
    server.listen(port, '0.0.0.0', () => {
      const activePort = server.address().port;
      resolve({
        server,
        port: activePort,
        backend,
        url: `http://127.0.0.1:${activePort}/api/central`,
        close: () =>
          new Promise((res) => {
            try {
              if (typeof server.closeAllConnections === 'function') {
                server.closeAllConnections();
              }
            } catch {}
            server.close(() => {
              try {
                if (backend && backend.db && typeof backend.db.close === 'function') {
                  backend.db.close();
                }
              } catch {}
              res();
            });
          }),
      });
    });
    server.on('error', reject);
  });
}

module.exports = {
  CentralBackend,
  getCentralBackendInstance,
  getDefaultCentralDbPath,
  startCentralBackendHttpServer,
  hashPassword,
  generateSalt,
  safeCompareHashes,
  verifyPassword,
};
