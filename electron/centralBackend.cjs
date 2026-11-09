/**
 * MediFlow DZ — Centralized Clinic Backend Server & Synchronization Engine
 * 
 * Provides centralized tenant/clinic management, salted password authentication,
 * multi-device authorization, device revocation, role-based access control,
 * and authoritative medical data synchronization across multiple clinics and computers.
 */

const express = require('express');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');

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

async function verifyLicenseWithRemoteWorker(licenseKey, deviceId) {
  // Only allow test bypass in automated unit/integration test suites
  const isTestEnvironment = process.env.NODE_ENV === 'test' || process.env.VITEST || process.env.MEDIFLOW_IS_TEST_ENV === '1';
  if (isTestEnvironment && (String(licenseKey || '').startsWith('MEDI-') || String(licenseKey || '').startsWith('TEST-'))) {
    return { valid: true, licenseType: 'lifetime', status: 'active' };
  }

  const WORKER_LICENSE_API = process.env.MEDIFLOW_WORKER_API || process.env.WORKER_LICENSE_API || 'https://techdesk-license-api.ahmedmeraimi685.workers.dev';
  try {
    const res = await fetch(`${WORKER_LICENSE_API}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey, deviceId }),
      signal: AbortSignal.timeout(6000),
    });
    const json = await res.json().catch(() => null);
    if (!json || typeof json.valid !== 'boolean') {
      // Fail closed when license service response is invalid
      return { valid: false, error: 'Service de licence inaccessible ou réponse invalide. Veuillez vérifier votre connexion Internet.' };
    }
    return json;
  } catch (err) {
    // Fail closed when remote licensing service cannot be reached
    return {
      valid: false,
      isUnavailable: true,
      error: 'Le serveur de validation des licences est temporairement inaccessible. Une connexion active est requise pour l\'activation initiale.',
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

class CentralBackend {
  constructor(dbPath = ':memory:') {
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
        used_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_setup_auth_lic ON central_setup_authorizations(license_key);
    `);

    try {
      this.db.prepare('ALTER TABLE central_users ADD COLUMN requires_password_change INTEGER NOT NULL DEFAULT 0').run();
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

  async activateLicense({ licenseKey, deviceId, deviceName }) {
    const cleanKey = String(licenseKey || '').trim().toUpperCase();
    if (!cleanKey) {
      return { success: false, error: 'Clé de licence manquante.' };
    }

    const clinic = this.getClinicByLicenseKey(cleanKey);
    if (!clinic) {
      // First activation: verify license with remote worker
      const remoteRes = await verifyLicenseWithRemoteWorker(cleanKey, deviceId);
      if (!remoteRes || remoteRes.valid !== true) {
        return {
          success: false,
          valid: false,
          error: remoteRes?.error || 'Licence invalide, non reconnue ou service de licence inaccessible.',
        };
      }

      const licenseType = remoteRes?.licenseType || 'lifetime';
      const status = remoteRes?.status || 'active';
      const expiresAt = remoteRes?.expiresAt || null;

      // Issue server-issued activation authorization token valid for 30 minutes
      const setupAuthToken = `sat-${Date.now()}-${crypto.randomBytes(16).toString('hex')}`;
      const expiresAtDate = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      this.db.prepare(`
        INSERT INTO central_setup_authorizations (token, license_key, device_id, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(setupAuthToken, cleanKey, deviceId || 'DEV-ADMIN-1', new Date().toISOString(), expiresAtDate);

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
          deviceId: deviceId || 'DEV-ADMIN-1',
          lastVerifiedAt: Date.now(),
        },
      };
    }

    // Existing clinic: MUST check authoritative remote license worker
    const remoteRes = await verifyLicenseWithRemoteWorker(cleanKey, deviceId);
    if (remoteRes && remoteRes.valid === false) {
      return {
        success: false,
        valid: false,
        error: remoteRes.error || 'Licence révoquée ou invalide auprès du service de licence.',
      };
    }

    if (deviceId && this.isDeviceRevoked(clinic.id, deviceId)) {
      return {
        success: false,
        valid: false,
        isRevoked: true,
        error: 'Cet appareil a été révoqué par l\'administrateur de la clinique.',
      };
    }

    let parsedSettings = {};
    try { parsedSettings = JSON.parse(clinic.settings_json); } catch {}

    return {
      success: true,
      valid: true,
      isExistingClinic: true,
      isNewClinic: false,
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
        licenseType: remoteRes?.licenseType || 'lifetime',
        status: remoteRes?.status || 'active',
        activatedAt: clinic.created_at,
        expiresAt: remoteRes?.expiresAt || null,
        deviceId: deviceId || '',
        lastVerifiedAt: Date.now(),
      },
    };
  }

  setupInitialClinic({ clinic, admin, licenseKey, deviceId, deviceName, setupAuthorizationToken, existingData, databaseData, initialDatabase: candidateInitialDb }) {
    const cleanKey = String(licenseKey || clinic?.licenseKey || '').trim().toUpperCase();
    if (!cleanKey) {
      return { success: false, error: 'Clé de licence requise pour enregistrer la clinique.' };
    }

    // Protect /clinic/setup with server-issued activation authorization
    const authRow = this.db.prepare(
      'SELECT * FROM central_setup_authorizations WHERE token = ? AND license_key = ?'
    ).get(setupAuthorizationToken, cleanKey);

    if (!authRow) {
      return {
        success: false,
        error: 'Autorisation d\'enregistrement manquante ou invalide. Une vérification préalable de la licence est requise.',
      };
    }

    if (authRow.used_at) {
      return {
        success: false,
        error: 'Cette autorisation d\'enregistrement a déjà été utilisée.',
      };
    }

    if (new Date(authRow.expires_at).getTime() < Date.now()) {
      return {
        success: false,
        error: 'L\'autorisation d\'enregistrement a expiré. Veuillez relancer la vérification de la licence.',
      };
    }

    const existing = this.getClinicByLicenseKey(cleanKey);
    if (existing) {
      return {
        success: false,
        error: 'Cette licence est déjà associée à une clinique enregistrée. Utilisez la connexion du personnel.',
      };
    }

    if (!clinic?.clinicName?.trim() || !clinic?.doctorName?.trim()) {
      return { success: false, error: 'Informations de la clinique incomplètes.' };
    }
    if (!admin?.username?.trim() || !admin?.password || admin.password.length < 10) {
      return { success: false, error: 'Le mot de passe administrateur doit comporter au moins 10 caractères.' };
    }

    const now = new Date().toISOString();
    const clinicId = `cln-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const adminId = `usr-admin-${Date.now()}`;
    const cleanUsername = admin.username.trim().toLowerCase();
    const cleanDevId = String(deviceId || 'DEV-COMPUTER-A-01').trim();
    const cleanDevName = String(deviceName || 'Poste Administrateur Principal').trim();

    const salt = generateSalt();
    const passHash = hashPassword(admin.password, salt);

    const initialSettings = {
      clinicName: clinic.clinicName.trim(),
      doctorName: clinic.doctorName.trim(),
      specialty: clinic.specialty?.trim() || 'Médecine Générale',
      orderNumber: clinic.orderNumber?.trim() || '',
      phone: clinic.phone?.trim() || '',
      email: clinic.email?.trim() || '',
      address: clinic.address?.trim() || '',
      wilaya: clinic.wilaya?.trim() || '16 - Alger',
      licenseKey: cleanKey,
    };

    const incoming = existingData || databaseData || candidateInitialDb || {};
    const initialDatabase = {
      settings: { ...initialSettings, ...(incoming.settings || {}) },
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
      users: [
        {
          id: adminId,
          username: cleanUsername,
          displayName: admin.fullName?.trim() || admin.username.trim(),
          role: 'ADMIN',
          isActive: true,
          createdAt: now,
        },
      ],
      patientMedicalHistories: Array.isArray(incoming.patientMedicalHistories) ? incoming.patientMedicalHistories : [],
      patientVitalEntries: Array.isArray(incoming.patientVitalEntries) ? incoming.patientVitalEntries : [],
      clinicalTemplates: Array.isArray(incoming.clinicalTemplates) ? incoming.clinicalTemplates : [],
      medicalAttachments: Array.isArray(incoming.medicalAttachments) ? incoming.medicalAttachments : [],
      labCatalogues: Array.isArray(incoming.labCatalogues) ? incoming.labCatalogues : [],
      labPanels: Array.isArray(incoming.labPanels) ? incoming.labPanels : [],
    };

    const sessionToken = `sess_cen_${crypto.randomBytes(32).toString('hex')}`;
    const recoveryCode = `REC-${crypto.randomBytes(4).toString('hex').toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const tx = this.db.transaction(() => {
      // Consume setup authorization
      this.db.prepare('UPDATE central_setup_authorizations SET used_at = ? WHERE token = ?').run(now, setupAuthorizationToken);

      // 1. Clinic
      this.db.prepare(`
        INSERT INTO central_clinics (id, license_key, clinic_name, doctor_name, specialty, owner_admin_id, created_at, updated_at, settings_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(clinicId, cleanKey, initialSettings.clinicName, initialSettings.doctorName, initialSettings.specialty, adminId, now, now, JSON.stringify(initialSettings));

      // 2. Admin User
      this.db.prepare(`
        INSERT INTO central_users (id, clinic_id, username, display_name, role, password_hash, salt, is_active, created_at, updated_at, data_json)
        VALUES (?, ?, ?, ?, 'ADMIN', ?, ?, 1, ?, ?, ?)
      `).run(adminId, clinicId, cleanUsername, admin.fullName?.trim() || cleanUsername, passHash, salt, now, now, JSON.stringify(initialDatabase.users[0]));

      // 3. Register Device A
      this.db.prepare(`
        INSERT INTO central_devices (id, clinic_id, device_id, user_id, device_name, registered_at, last_activity_at, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)
      `).run(`dev-${Date.now()}`, clinicId, cleanDevId, adminId, cleanDevName, now, now, now);

      // 4. Session
      this.db.prepare(`
        INSERT INTO central_sessions (token, clinic_id, user_id, username, role, display_name, device_id, created_at, last_activity_at)
        VALUES (?, ?, ?, ?, 'ADMIN', ?, ?, ?, ?)
      `).run(sessionToken, clinicId, adminId, cleanUsername, admin.fullName?.trim() || cleanUsername, cleanDevId, now, now);

      // 5. Shared Clinic Data
      this.db.prepare(`
        INSERT INTO central_clinic_data (clinic_id, database_json, version, updated_at, updated_by)
        VALUES (?, ?, 1, ?, ?)
      `).run(clinicId, JSON.stringify(initialDatabase), now, adminId);
    });

    tx();
    this.logAudit(clinicId, 'CLINIC_INITIALIZED', adminId, cleanDevId, `Clinique "${initialSettings.clinicName}" créée`);

    return {
      success: true,
      clinic: {
        id: clinicId,
        clinicName: initialSettings.clinicName,
        doctorName: initialSettings.doctorName,
        licenseKey: cleanKey,
      },
      sessionToken,
      user: initialDatabase.users[0],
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

    const passHash = hashPassword(password, userRow.salt);
    if (!safeCompareHashes(passHash, userRow.password_hash)) {
      return { success: false, error: 'Identifiant ou mot de passe incorrect.' };
    }

    const now = new Date().toISOString();
    const sessionToken = `sess_cen_${crypto.randomBytes(32).toString('hex')}`;

    const tx = this.db.transaction(() => {
      // Register or update device
      this.db.prepare(`
        INSERT INTO central_devices (id, clinic_id, device_id, user_id, device_name, registered_at, last_activity_at, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)
        ON CONFLICT(clinic_id, device_id) DO UPDATE SET
          user_id = excluded.user_id,
          device_name = excluded.device_name,
          last_activity_at = excluded.last_activity_at,
          status = 'active'
      `).run(`dev-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, clinic.id, cleanDevId, userRow.id, cleanDevName, now, now, now);

      // Session
      this.db.prepare(`
        INSERT INTO central_sessions (token, clinic_id, user_id, username, role, display_name, device_id, created_at, last_activity_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(sessionToken, clinic.id, userRow.id, userRow.username, userRow.role, userRow.display_name, cleanDevId, now, now);
    });

    tx();
    this.logAudit(clinic.id, 'DEVICE_AUTHORIZED', userRow.id, cleanDevId, `Poste "${cleanDevName}" raccordé par ${userRow.username} (${userRow.role})`);

    const dataRow = this.db.prepare('SELECT database_json FROM central_clinic_data WHERE clinic_id = ?').get(clinic.id);
    let databaseData = null;
    try {
      if (dataRow?.database_json) databaseData = JSON.parse(dataRow.database_json);
    } catch {}

    let userAccount = {
      id: userRow.id,
      username: userRow.username,
      displayName: userRow.display_name,
      role: userRow.role,
      isActive: true,
      createdAt: userRow.created_at,
    };
    try {
      if (userRow.data_json) userAccount = { ...userAccount, ...JSON.parse(userRow.data_json) };
    } catch {}

    return {
      success: true,
      token: sessionToken,
      session: {
        token: sessionToken,
        userId: userRow.id,
        username: userRow.username,
        displayName: userRow.display_name,
        role: userRow.role,
        isLocked: false,
        lastActivityAt: now,
      },
      user: userAccount,
      clinic: {
        id: clinic.id,
        clinicName: clinic.clinic_name,
        doctorName: clinic.doctor_name,
        specialty: clinic.specialty,
        licenseKey: cleanKey,
      },
      databaseData,
    };
  }

  validateSession(token) {
    if (!token) return { valid: false };
    const row = this.db.prepare('SELECT * FROM central_sessions WHERE token = ?').get(token);
    if (!row) return { valid: false };

    // Check device revocation
    if (this.isDeviceRevoked(row.clinic_id, row.device_id)) {
      return { valid: false, isRevoked: true, error: 'Cet appareil a été révoqué.' };
    }

    // Check user active status
    const userRow = this.db.prepare('SELECT is_active FROM central_users WHERE id = ?').get(row.user_id);
    if (userRow && userRow.is_active === 0) {
      return { valid: false, error: 'Compte utilisateur désactivé.' };
    }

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

  deleteRecord(token, tableName, recordId) {
    const val = this.validateSession(token);
    if (!val.valid) return { success: false, valid: false, isRevoked: Boolean(val.isRevoked), error: val.error || 'Session invalide ou expirée.' };

    const clinicId = val.session.clinicId;
    const cleanTable = String(tableName || '').trim().toLowerCase();
    const cleanId = String(recordId || '').trim();
    if (!cleanTable || !cleanId) {
      return { success: false, error: 'Table et identifiant d\'enregistrement requis.' };
    }

    // Role-based permissions
    if (val.session.role === 'SECRETARY') {
      if (cleanTable === 'consultations' || cleanTable === 'prescriptions' || cleanTable === 'clinical_templates' || cleanTable === 'clinicaltemplates') {
        return { success: false, error: 'Accès refusé : Le rôle Secrétaire ne peut pas supprimer de dossiers médicaux.' };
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
    `).run(tombstoneId, clinicId, cleanTable, cleanId, now, val.session.userId);

    // Remove from central clinic database JSON
    const row = this.db.prepare('SELECT database_json, version FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
    let newVersion = 1;
    if (row?.database_json) {
      try {
        const currentDb = JSON.parse(row.database_json);
        const tableMap = {
          patients: 'patients',
          consultations: 'consultations',
          prescriptions: 'prescriptions',
          medications: 'medications',
          appointments: 'appointments',
          waiting_queue: 'waitingQueue',
          waitingqueue: 'waitingQueue',
          medical_documents: 'medicalDocuments',
          medicaldocuments: 'medicalDocuments',
          medical_acts: 'medicalActs',
          medicalacts: 'medicalActs',
          billing_records: 'billingRecords',
          billingrecords: 'billingRecords',
          billing: 'billingRecords',
          internal_messages: 'internalMessages',
          internalmessages: 'internalMessages',
          users: 'users',
        };
        const prop = tableMap[cleanTable] || cleanTable;
        if (Array.isArray(currentDb[prop])) {
          currentDb[prop] = currentDb[prop].filter(item => item && item.id !== cleanId);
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

    this.logAudit(clinicId, 'RECORD_DELETED', val.session.userId, val.session.deviceId, `Enregistrement ${cleanTable} (${cleanId}) supprimé`);
    return {
      success: true,
      version: newVersion,
      deletedRecord: { tableName: cleanTable, recordId: cleanId },
    };
  }

  getClinicData(token) {
    const val = this.validateSession(token);
    if (!val.valid) return { success: false, valid: false, isRevoked: Boolean(val.isRevoked), error: val.error || 'Session invalide ou expirée.' };

    const clinicId = val.session.clinicId;
    const row = this.db.prepare('SELECT database_json, version, updated_at FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
    if (!row) return { success: false, error: 'Données de clinique introuvables.' };

    let databaseData = null;
    try {
      databaseData = JSON.parse(row.database_json);
    } catch {
      return { success: false, error: 'Erreur d\'analyse JSON des données cliniques.' };
    }

    // Retrieve all tombstoned records for this clinic
    const tombstones = this.db.prepare('SELECT table_name, record_id, deleted_at FROM central_deleted_records WHERE clinic_id = ?').all(clinicId);
    const deletedRecords = tombstones.map(t => ({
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
    if (!val.valid) return { success: false, valid: false, isRevoked: Boolean(val.isRevoked), error: val.error || 'Session invalide ou expirée.' };

    if (!candidateDatabase || typeof candidateDatabase !== 'object') {
      return { success: false, error: 'Format de base de données clinique invalide.' };
    }

    const clinicId = val.session.clinicId;
    const role = val.session.role;
    const now = new Date().toISOString();

    const row = this.db.prepare('SELECT database_json, version FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
    let currentDb = null;
    try {
      if (row?.database_json) currentDb = JSON.parse(row.database_json);
    } catch {}

    // ROLE-BASED ACCESS CONTROL (RBAC) ENFORCEMENT
    if (role === 'SECRETARY' && currentDb) {
      // Secretary cannot modify or add consultations
      const curCons = new Map((currentDb.consultations || []).map(c => [c.id, JSON.stringify(c)]));
      for (const cons of (candidateDatabase.consultations || [])) {
        if (!curCons.has(cons.id) || curCons.get(cons.id) !== JSON.stringify(cons)) {
          return {
            success: false,
            error: 'Accès refusé : Le rôle Secrétaire n\'a pas l\'autorisation de modifier ou créer des consultations médicales.',
          };
        }
      }
      // Secretary cannot modify or add prescriptions
      const curRx = new Map((currentDb.prescriptions || []).map(r => [r.id, JSON.stringify(r)]));
      for (const rx of (candidateDatabase.prescriptions || [])) {
        if (!curRx.has(rx.id) || curRx.get(rx.id) !== JSON.stringify(rx)) {
          return {
            success: false,
            error: 'Accès refusé : Le rôle Secrétaire n\'a pas l\'autorisation de prescrire des ordonnances médicales.',
          };
        }
      }
    }

    if (role !== 'ADMIN' && currentDb) {
      // Non-admins cannot alter users or settings
      if (candidateDatabase.users && JSON.stringify(candidateDatabase.users) !== JSON.stringify(currentDb.users)) {
        return {
          success: false,
          error: 'Accès refusé : Seul l\'administrateur peut modifier les comptes utilisateurs.',
        };
      }
    }

    // Process incoming deleted records / tombstones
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
          const rId = del.recordId || del.id;
          const tName = del.tableName || del.module || 'records';
          insStmt.run(`tomb-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`, clinicId, tName, rId, now, val.session.userId);
        }
      }
    }

    // Fetch all tombstoned records for this clinic
    const tombstones = this.db.prepare('SELECT table_name, record_id, deleted_at FROM central_deleted_records WHERE clinic_id = ?').all(clinicId);
    const tombstoneIdSet = new Set();
    for (const t of tombstones) {
      tombstoneIdSet.add(`${t.table_name}:${t.record_id}`);
    }

    // Merge candidate database records into central store
    const merged = currentDb ? this.mergeDatabases(currentDb, candidateDatabase, tombstoneIdSet) : candidateDatabase;
    const newVersion = (row?.version || 0) + 1;

    this.db.prepare(`
      INSERT INTO central_clinic_data (clinic_id, database_json, version, updated_at, updated_by)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(clinic_id) DO UPDATE SET
        database_json = excluded.database_json,
        version = excluded.version,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by
    `).run(clinicId, JSON.stringify(merged), newVersion, now, val.session.userId);

    this.logAudit(clinicId, 'DATA_SYNC', val.session.userId, val.session.deviceId, `Données cliniques synchronisées (v${newVersion})`);

    const deletedRecords = tombstones.map(t => ({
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

  mergeDatabases(base, update, tombstoneIdSet = new Set()) {
    const merged = { ...base };

    const mergeArrays = (key) => {
      const baseArr = Array.isArray(base[key]) ? base[key] : [];
      const updateArr = Array.isArray(update[key]) ? update[key] : [];
      const map = new Map();
      for (const item of baseArr) {
        if (item && item.id) {
          if (!tombstoneIdSet.has(item.id) && !tombstoneIdSet.has(`${key}:${item.id}`)) {
            map.set(item.id, item);
          }
        }
      }
      for (const item of updateArr) {
        if (item && item.id) {
          if (!tombstoneIdSet.has(item.id) && !tombstoneIdSet.has(`${key}:${item.id}`)) {
            const existing = map.get(item.id);
            if (!existing) {
              map.set(item.id, item);
            } else {
              // Keep most recently updated item if updatedAt available (optimistic concurrency & conflict resolution)
              const itemTime = item.updatedAt || item.createdAt || '';
              const existingTime = existing.updatedAt || existing.createdAt || '';
              if (itemTime >= existingTime) {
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
    if (!password || password.length < 10) return { success: false, error: 'Le mot de passe doit comporter au moins 10 caractères.' };

    const existing = this.db.prepare('SELECT id FROM central_users WHERE clinic_id = ? AND username = ?').get(clinicId, cleanUsername);
    if (existing) {
      return { success: false, error: 'Ce nom d\'utilisateur existe déjà dans cette clinique.' };
    }

    const salt = generateSalt();
    const passHash = hashPassword(password, salt);
    const userId = `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();

    const userObj = {
      id: userId,
      username: cleanUsername,
      displayName: cleanDisplayName,
      role,
      isActive: true,
      createdAt: now,
    };

    this.db.prepare(`
      INSERT INTO central_users (id, clinic_id, username, display_name, role, password_hash, salt, is_active, created_at, updated_at, data_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(userId, clinicId, cleanUsername, cleanDisplayName, role, passHash, salt, now, now, JSON.stringify(userObj));

    // Update central clinic data users list as well
    const row = this.db.prepare('SELECT database_json FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
    if (row?.database_json) {
      try {
        const db = JSON.parse(row.database_json);
        if (!db.users) db.users = [];
        db.users.push(userObj);
        this.db.prepare('UPDATE central_clinic_data SET database_json = ? WHERE clinic_id = ?').run(JSON.stringify(db), clinicId);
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

    if (!isActive && target.role === 'ADMIN') {
      const activeAdmins = this.db.prepare("SELECT COUNT(*) as count FROM central_users WHERE clinic_id = ? AND role = 'ADMIN' AND is_active = 1").get(clinicId);
      if (activeAdmins.count <= 1) {
        return { success: false, error: 'Impossible de désactiver le dernier administrateur actif de la clinique.' };
      }
    }

    const flag = isActive ? 1 : 0;
    const nowIso = new Date().toISOString();
    this.db.prepare('UPDATE central_users SET is_active = ?, updated_at = ? WHERE id = ?').run(flag, nowIso, userId);

    // If deactivated, kill all sessions of that user
    if (!isActive) {
      this.db.prepare('DELETE FROM central_sessions WHERE user_id = ?').run(userId);
    }

    // Update clinic data users list
    const row = this.db.prepare('SELECT database_json, version FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
    if (row?.database_json) {
      try {
        const dbData = JSON.parse(row.database_json);
        if (Array.isArray(dbData.users)) {
          dbData.users = dbData.users.map(u => u && u.id === userId ? { ...u, isActive: Boolean(isActive) } : u);
          const newVer = (row.version || 0) + 1;
          this.db.prepare('UPDATE central_clinic_data SET database_json = ?, version = ?, updated_at = ?, updated_by = ? WHERE clinic_id = ?')
            .run(JSON.stringify(dbData), newVer, nowIso, val.session.userId, clinicId);
        }
      } catch {}
    }

    this.logAudit(clinicId, isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED', val.session.userId, val.session.deviceId, `Statut de @${target.username} modifié: ${isActive ? 'Actif' : 'Désactivé'}`);
    return { success: true };
  }

  deleteUserAccount(adminToken, targetUserId) {
    const val = this.validateSession(adminToken);
    if (!val.valid || val.session.role !== 'ADMIN') {
      return { success: false, error: 'Accès non autorisé. Seul l\'administrateur peut supprimer des utilisateurs.' };
    }

    const clinicId = val.session.clinicId;
    const cleanUserId = String(targetUserId || '').trim();
    if (!cleanUserId) return { success: false, error: 'Identifiant d\'utilisateur manquant.' };

    const target = this.db.prepare('SELECT * FROM central_users WHERE clinic_id = ? AND id = ?').get(clinicId, cleanUserId);
    if (!target) return { success: false, error: 'Utilisateur introuvable.' };

    if (target.role === 'ADMIN') {
      const activeAdmins = this.db.prepare("SELECT COUNT(*) as count FROM central_users WHERE clinic_id = ? AND role = 'ADMIN' AND is_active = 1").get(clinicId);
      if (activeAdmins.count <= 1) {
        return { success: false, error: 'Impossible de supprimer le dernier administrateur actif de la clinique.' };
      }
    }

    const now = new Date().toISOString();
    const tombstoneId = `tomb-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    const tx = this.db.transaction(() => {
      // 1. Delete user from central_users
      this.db.prepare('DELETE FROM central_users WHERE clinic_id = ? AND id = ?').run(clinicId, cleanUserId);

      // 2. Terminate all active sessions for this user across all devices
      this.db.prepare('DELETE FROM central_sessions WHERE user_id = ?').run(cleanUserId);

      // 3. Record deletion tombstone
      this.db.prepare(`
        INSERT INTO central_deleted_records (id, clinic_id, table_name, record_id, deleted_at, deleted_by)
        VALUES (?, ?, 'users', ?, ?, ?)
        ON CONFLICT(clinic_id, table_name, record_id) DO UPDATE SET
          deleted_at = excluded.deleted_at,
          deleted_by = excluded.deleted_by
      `).run(tombstoneId, clinicId, cleanUserId, now, val.session.userId);

      // 4. Update central clinic data JSON
      const row = this.db.prepare('SELECT database_json, version FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
      if (row?.database_json) {
        try {
          const dbData = JSON.parse(row.database_json);
          if (Array.isArray(dbData.users)) {
            dbData.users = dbData.users.filter(u => u && u.id !== cleanUserId);
            const newVersion = (row.version || 0) + 1;
            this.db.prepare('UPDATE central_clinic_data SET database_json = ?, version = ?, updated_at = ?, updated_by = ? WHERE clinic_id = ?')
              .run(JSON.stringify(dbData), newVersion, now, val.session.userId, clinicId);
          }
        } catch {}
      }
    });

    tx();
    this.logAudit(clinicId, 'USER_DELETED', val.session.userId, val.session.deviceId, `Utilisateur @${target.username} supprimé`);
    return { success: true };
  }

  changeUserPassword(sessionToken, payload = {}) {
    const val = this.validateSession(sessionToken);
    if (!val.valid) {
      return { success: false, error: val.error || 'Session invalide ou expirée.' };
    }

    const currentPassword = payload.currentPassword || payload.oldPassword;
    const { newPassword } = payload;
    if (!currentPassword || !newPassword) {
      return { success: false, error: 'Mot de passe actuel et nouveau mot de passe requis.' };
    }

    const minLength = val.session.role === 'ADMIN' ? 10 : 6;
    if (newPassword.length < minLength) {
      return { success: false, error: `Le nouveau mot de passe doit comporter au moins ${minLength} caractères.` };
    }

    const user = this.db.prepare('SELECT * FROM central_users WHERE id = ?').get(val.session.userId);
    if (!user) {
      return { success: false, error: 'Utilisateur introuvable.' };
    }

    if (!verifyPassword(currentPassword, user.password_hash, user.salt)) {
      return { success: false, error: 'Mot de passe actuel incorrect.' };
    }

    const newSalt = generateSalt();
    const newHash = hashPassword(newPassword, newSalt);
    const now = new Date().toISOString();

    this.db.prepare('UPDATE central_users SET password_hash = ?, salt = ?, requires_password_change = 0, updated_at = ? WHERE id = ?')
      .run(newHash, newSalt, now, user.id);

    // Invalidate all other sessions for this user on other devices
    this.db.prepare('DELETE FROM central_sessions WHERE user_id = ? AND token != ?').run(user.id, sessionToken);

    this.logAudit(user.clinic_id, 'PASSWORD_CHANGED', user.id, val.session.deviceId, `Mot de passe de @${user.username} modifié`);
    return { success: true };
  }

  adminResetEmployeePassword(adminToken, payload = {}) {
    const val = this.validateSession(adminToken);
    if (!val.valid || val.session.role !== 'ADMIN') {
      return { success: false, error: 'Accès non autorisé. Seul l\'administrateur peut réinitialiser les mots de passe.' };
    }

    const { employeeUserId, newPassword, adminPassword } = payload;
    if (!employeeUserId) {
      return { success: false, error: 'Identifiant d\'employé requis.' };
    }

    if (adminPassword) {
      const adminUser = this.db.prepare('SELECT * FROM central_users WHERE id = ?').get(val.session.userId);
      if (!adminUser || !verifyPassword(adminPassword, adminUser.password_hash, adminUser.salt)) {
        return { success: false, error: 'Mot de passe administrateur incorrect.' };
      }
    }

    const clinicId = val.session.clinicId;
    const employee = this.db.prepare('SELECT * FROM central_users WHERE clinic_id = ? AND id = ?').get(clinicId, employeeUserId);
    if (!employee) {
      return { success: false, error: 'Employé introuvable dans cette clinique.' };
    }

    const tempPassword = newPassword && newPassword.length >= 6
      ? newPassword
      : `Temp${crypto.randomBytes(4).toString('hex')}!`;

    const newSalt = generateSalt();
    const newHash = hashPassword(tempPassword, newSalt);
    const now = new Date().toISOString();

    this.db.prepare('UPDATE central_users SET password_hash = ?, salt = ?, requires_password_change = 1, updated_at = ? WHERE id = ?')
      .run(newHash, newSalt, now, employee.id);

    // Invalidate employee's active sessions immediately across all devices
    this.db.prepare('DELETE FROM central_sessions WHERE user_id = ?').run(employee.id);

    this.logAudit(clinicId, 'EMPLOYEE_PASSWORD_RESET', val.session.userId, val.session.deviceId, `Mot de passe de l'employé @${employee.username} réinitialisé`);
    return { success: true, temporaryPassword: tempPassword };
  }

  completeForcedPasswordChange(payload = {}) {
    const { token, currentPassword, newPassword } = payload;
    const val = this.validateSession(token);
    if (!val.valid) {
      return { success: false, error: val.error || 'Session invalide ou expirée.' };
    }

    if (!currentPassword || !newPassword) {
      return { success: false, error: 'Mot de passe actuel et nouveau mot de passe requis.' };
    }

    const minLength = val.session.role === 'ADMIN' ? 10 : 6;
    if (newPassword.length < minLength) {
      return { success: false, error: `Le mot de passe doit comporter au moins ${minLength} caractères.` };
    }

    const user = this.db.prepare('SELECT * FROM central_users WHERE id = ?').get(val.session.userId);
    if (!user) {
      return { success: false, error: 'Utilisateur introuvable.' };
    }

    if (!verifyPassword(currentPassword, user.password_hash, user.salt)) {
      return { success: false, error: 'Mot de passe actuel incorrect.' };
    }

    const newSalt = generateSalt();
    const newHash = hashPassword(newPassword, newSalt);
    const now = new Date().toISOString();

    this.db.prepare('UPDATE central_users SET password_hash = ?, salt = ?, requires_password_change = 0, updated_at = ? WHERE id = ?')
      .run(newHash, newSalt, now, user.id);

    this.logAudit(user.clinic_id, 'FORCED_PASSWORD_COMPLETED', user.id, val.session.deviceId, `Changement de mot de passe obligatoire effectué pour @${user.username}`);
    return { success: true };
  }

  logoutSession(sessionToken) {
    if (!sessionToken) return { success: true };
    this.db.prepare('DELETE FROM central_sessions WHERE token = ?').run(sessionToken);
    return { success: true };
  }

  getClinicDevices(adminToken) {
    const val = this.validateSession(adminToken);
    if (!val.valid || val.session.role !== 'ADMIN') {
      return { success: false, error: 'Accès non autorisé.' };
    }

    const rows = this.db.prepare(`
      SELECT d.*, u.username as last_username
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
      deviceName: r.device_name,
      registeredAt: r.registered_at,
      lastActivityAt: r.last_activity_at,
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

  createExpressRouter() {
    const router = express.Router();
    router.use(express.json());

    // Intercept revoked devices immediately
    router.use((req, res, next) => {
      const devId = req.headers['x-device-id'];
      if (devId && req.path !== '/devices/authorize' && req.path !== '/license/activate') {
        const row = this.db.prepare("SELECT status FROM central_devices WHERE device_id = ? AND status = 'revoked' LIMIT 1").get(devId);
        if (row) {
          return res.status(403).json({ success: false, valid: false, isRevoked: true, error: 'Cet appareil a été révoqué par l\'administrateur de la clinique.' });
        }
      }
      next();
    });

    // Public license check / activation
    router.post('/license/activate', async (req, res) => {
      const result = await this.activateLicense(req.body);
      res.json(result);
    });

    // Initial clinic setup (First activation)
    router.post('/clinic/setup', (req, res) => {
      const result = this.setupInitialClinic(req.body);
      res.json(result);
    });

    // Employee login and device authorization (Second activation)
    router.post('/devices/authorize', (req, res) => {
      const result = this.authorizeDevice(req.body);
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
      const dbData = req.body?.databaseData || req.body;
      const deletedRecords = req.body?.deletedRecords || [];
      const result = this.syncClinicData(token, dbData, deletedRecords);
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

    // Health check endpoint
    router.get('/health', (_req, res) => {
      res.json({ status: 'ok', time: new Date().toISOString() });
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
      const token = (req.body?.token || authHeader.replace(/^Bearer\s+/i, '')).trim();
      const result = this.changeUserPassword(token, req.body);
      res.status(result.success ? 200 : 400).json(result);
    });

    // Admin reset employee password
    router.post('/users/admin-reset-password', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const result = this.adminResetEmployeePassword(token, req.body);
      res.status(result.success ? 200 : 400).json(result);
    });

    // Forced password change completion
    router.post('/users/forced-password-change', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = (req.body?.token || authHeader.replace(/^Bearer\s+/i, '')).trim();
      const result = this.completeForcedPasswordChange({ ...req.body, token });
      res.status(result.success ? 200 : 400).json(result);
    });

    // Validate session
    router.all('/validate-session', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = (req.body?.token || authHeader.replace(/^Bearer\s+/i, '')).trim();
      const result = this.validateSession(token);
      res.status(result.valid ? 200 : 401).json(result);
    });

    // Delete record (Tombstoning)
    router.post('/records/delete', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const { tableName, recordId } = req.body || {};
      const result = this.deleteRecord(token, tableName, recordId);
      res.status(result.success ? 200 : 400).json(result);
    });

    // Logout session
    router.post('/logout', (req, res) => {
      const authHeader = req.headers['authorization'] || '';
      const token = (req.body?.token || authHeader.replace(/^Bearer\s+/i, '')).trim();
      const result = this.logoutSession(token);
      res.json(result);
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
  app.use(express.json());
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
        close: () => new Promise((res) => server.close(res)),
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
};
