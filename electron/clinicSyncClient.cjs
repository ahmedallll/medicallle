/**
 * MediFlow DZ — Clinic Synchronization Client
 * 
 * Manages two-way coordination between an individual computer's local SQLite database
 * and the authoritative centralized clinic backend.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { URL } = require('url');

function resolvePersistentDeviceId(options = {}) {
  const explicit = typeof options.deviceId === 'string' ? options.deviceId.trim() : '';
  if (explicit && explicit !== 'DEV-LOCAL-01') {
    return explicit;
  }

  let userDataDir = null;
  const appCandidate =
    options.appInstance || global.electronApp || process.electronApp || null;
  if (appCandidate && typeof appCandidate.getPath === 'function') {
    try {
      userDataDir = appCandidate.getPath('userData');
    } catch {}
  }
  if (!userDataDir && process.env.USER_DATA_DIR) {
    userDataDir = process.env.USER_DATA_DIR;
  }

  if (userDataDir) {
    try {
      if (!fs.existsSync(userDataDir)) {
        fs.mkdirSync(userDataDir, { recursive: true });
      }
      const licenseFile = path.join(userDataDir, 'license-config.json');
      let config = {};
      if (fs.existsSync(licenseFile)) {
        try {
          config = JSON.parse(fs.readFileSync(licenseFile, 'utf8'));
        } catch {
          config = {};
        }
      }
      const existingId = typeof config.deviceId === 'string' ? config.deviceId.trim() : '';
      if (existingId && existingId !== 'DEV-LOCAL-01') {
        return existingId;
      }
      const generatedId = `TECHDESK-DZ-${crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex')}`;
      config.deviceId = generatedId;
      fs.writeFileSync(licenseFile, JSON.stringify(config, null, 2), 'utf8');
      return generatedId;
    } catch {}
  }

  throw new Error(
    "Identifiant d'appareil unique (deviceId) requis pour initialiser ClinicSyncClient."
  );
}

const MERGEABLE_ARRAY_KEYS = [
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

function normalizeTableKeyForClient(tableName) {
  const clean = String(tableName || '').trim().toLowerCase();
  const map = {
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
  return map[clean] || clean;
}

class ClinicSyncClient {
  constructor(options = {}) {
    this.backendUrl = options.backendUrl || process.env.MEDIFLOW_CENTRAL_BACKEND_URL || null;
    this.inProcessBackend = options.inProcessBackend || null;
    this.localDatabase = options.localDatabase || require('./database.cjs');
    this.currentSession = null;
    this.deviceId = resolvePersistentDeviceId(options);
    this.centralVersion = null;
    this.pendingSetupAuthorizationToken = null;
  }

  getCentralSyncVersion() {
    if (Number.isInteger(this.centralVersion) && this.centralVersion >= 1) {
      return this.centralVersion;
    }

    const db = this.localDatabase?.getDbInstance?.();
    if (!db) return null;

    try {
      const row = db.prepare(`
        SELECT value FROM settings
        WHERE key = 'central_sync_version'
      `).get();

      if (!row) return null;

      const version = Number(row.value);
      if (Number.isInteger(version) && version >= 1) {
        this.centralVersion = version;
        return version;
      }
      return null;
    } catch {
      return null;
    }
  }

  setCentralSyncVersion(version) {
    if (!Number.isInteger(version) || version < 1) {
      return;
    }

    this.centralVersion = version;
    const db = this.localDatabase?.getDbInstance?.();
    if (!db) return;

    try {
      db.prepare(`
        INSERT INTO settings (key, value)
        VALUES ('central_sync_version', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(String(version));
    } catch {
      // Fallback to in-memory this.centralVersion when mock DB does not have settings table
    }
  }

  getLocalBoundClinic() {
    if (!this.localDatabase || typeof this.localDatabase.getDbInstance !== 'function') {
      return null;
    }
    try {
      const db = this.localDatabase.getDbInstance();
      if (!db) return null;
      const row = db.prepare('SELECT id, license_key, clinic_name FROM clinics LIMIT 1').get();
      if (row && (row.id || row.license_key)) {
        return {
          id: row.id ? String(row.id).trim() : null,
          licenseKey: row.license_key ? String(row.license_key).trim().toUpperCase() : null,
          clinicName: row.clinic_name || null,
        };
      }
    } catch {}
    return null;
  }

  validateClinicIdentity(boundClinic, remoteClinic) {
    if (!boundClinic) {
      return { matched: true };
    }

    const localClinicId = typeof boundClinic.id === 'string' ? boundClinic.id.trim() : '';
    const remoteClinicId = typeof remoteClinic?.id === 'string' ? remoteClinic.id.trim() : '';
    const clinicLabel = boundClinic.clinicName || localClinicId || boundClinic.licenseKey || 'clinique locale';

    if (!remoteClinicId) {
      return {
        matched: false,
        isDifferentClinicConflict: true,
        error: `Impossible de vérifier l'identité de la clinique auprès du serveur central pour « ${clinicLabel} » (identifiant de clinique manquant). Par sécurité, la base de données locale existante a été protégée.`,
      };
    }

    if (!localClinicId) {
      return {
        matched: false,
        isDifferentClinicConflict: true,
        error: `Identifiant local de clinique manquant ou invalide pour « ${clinicLabel} ». Par sécurité, la base de données locale existante n'a pas été modifiée.`,
      };
    }

    if (localClinicId !== remoteClinicId) {
      return {
        matched: false,
        isDifferentClinicConflict: true,
        error: `La base de données locale de cet ordinateur est déjà associée à une autre clinique (${clinicLabel}). Pour protéger vos dossiers patients contre tout écrasement ou fusion silencieuse, veuillez utiliser un profil ou répertoire de données isolé (USER_DATA_DIR) pour tester une autre clinique.`,
      };
    }

    return { matched: true };
  }

  persistLocalClinicRecord(clinic, licenseKeyFallback = null) {
    if (!clinic || !this.localDatabase || typeof this.localDatabase.saveClinicRecord !== 'function') {
      return;
    }
    try {
      this.localDatabase.saveClinicRecord({
        id: clinic.id,
        licenseKey: clinic.licenseKey || licenseKeyFallback || '',
        clinicName: clinic.clinicName || clinic.clinic_name || '',
        doctorName: clinic.doctorName || clinic.doctor_name || '',
        specialty: clinic.specialty || '',
        ownerAdminId: clinic.ownerAdminId || 'usr-admin-1',
        createdAt: clinic.createdAt || new Date().toISOString(),
      });
    } catch {}
  }

  mergeRemoteWithLocalSnapshot(remoteData, localSnapshot, tombstones = []) {
    if (!remoteData) return localSnapshot;
    if (!localSnapshot) return remoteData;

    const tombstonesByTable = new Map();
    for (const t of tombstones || []) {
      const rId = t?.recordId || t?.id;
      if (!rId) continue;
      const tableKey = normalizeTableKeyForClient(t.tableName || t.module || '');
      if (!tombstonesByTable.has(tableKey)) {
        tombstonesByTable.set(tableKey, new Set());
      }
      tombstonesByTable.get(tableKey).add(rId);
    }

    const merged = { ...remoteData };
    for (const key of MERGEABLE_ARRAY_KEYS) {
      const remoteArr = Array.isArray(remoteData[key]) ? remoteData[key] : [];
      const localArr = Array.isArray(localSnapshot[key]) ? localSnapshot[key] : [];
      const deletedSet = tombstonesByTable.get(key);
      const map = new Map();

      for (const item of remoteArr) {
        if (item && item.id && !(deletedSet && deletedSet.has(item.id))) {
          map.set(item.id, item);
        }
      }
      for (const item of localArr) {
        if (item && item.id && !(deletedSet && deletedSet.has(item.id))) {
          const existing = map.get(item.id);
          if (!existing) {
            map.set(item.id, item);
          } else {
            const localTime = item.updatedAt || item.createdAt || '';
            const remoteTime = existing.updatedAt || existing.createdAt || '';
            if (localTime && (!remoteTime || localTime > remoteTime)) {
              map.set(item.id, item);
            }
          }
        }
      }
      merged[key] = Array.from(map.values());
    }

    if (localSnapshot.settings || remoteData.settings) {
      merged.settings = {
        ...(remoteData.settings || {}),
        ...(localSnapshot.settings || {}),
      };
    }

    return merged;
  }

  async makeRequest(endpoint, method = 'POST', body = null, token = null) {
    if (this.inProcessBackend) {
      // In-process fast path
      if (endpoint.startsWith('/clinic/info/')) {
        const licenseKey = decodeURIComponent(endpoint.slice('/clinic/info/'.length));
        return { success: true, clinic: this.inProcessBackend.getClinicPublicInfo(licenseKey) };
      }
      switch (endpoint) {
        case '/license/activate':
          return this.inProcessBackend.activateLicense(body);
        case '/license/verify':
          return this.inProcessBackend.verifyLicenseStatus(body);
        case '/clinic/setup':
          return this.inProcessBackend.setupInitialClinic(body);
        case '/devices/authorize':
          return this.inProcessBackend.authorizeDevice(body);
        case '/data':
          return this.inProcessBackend.getClinicData(token);
        case '/data/sync': {
          const incoming = body?.databaseData || body || {};
          return this.inProcessBackend.syncClinicData(
            token,
            {
              ...incoming,
              baseVersion: body?.baseVersion,
            },
            body?.deletedRecords || []
          );
        }
        case '/devices':
          return this.inProcessBackend.getClinicDevices(token);
        case '/devices/revoke':
          return this.inProcessBackend.revokeDevice(token, body?.deviceId);
        case '/users/create':
          return this.inProcessBackend.createUserAccount(token, body?.user, body?.password);
        case '/users/toggle-active':
          return this.inProcessBackend.toggleUserActiveStatus(token, body?.userId, body?.isActive);
        case '/users/delete':
          return this.inProcessBackend.deleteUserAccount(token, body?.userId);
        case '/users/change-password':
          return this.inProcessBackend.changeUserPassword(token, body);
        case '/users/admin-reset-password':
          return this.inProcessBackend.adminResetEmployeePassword(token, body);
        case '/users/forced-password-change':
          return this.inProcessBackend.completeForcedPasswordChange(body);
        case '/validate-session':
          return this.inProcessBackend.validateSession(token || body?.token);
        case '/logout':
          return this.inProcessBackend.logoutSession(token || body?.token);
        case '/records/delete':
          return this.inProcessBackend.deleteRecord(token, body?.tableName, body?.recordId);
        case '/health':
          return { status: 'ok', time: new Date().toISOString() };
        default:
          throw new Error(`Endpoint in-process inconnu: ${endpoint}`);
      }
    }

    if (!this.backendUrl) {
      throw new Error('Aucune URL de backend centralisé configurée.');
    }

    const parsedUrl = new URL(this.backendUrl.replace(/\/$/, '') + endpoint);
    const postData = body ? JSON.stringify(body) : '';
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'ngrok-skip-browser-warning': 'true',
      'X-Device-Id': this.deviceId,
    };
    if (method !== 'GET' && method !== 'HEAD') {
      headers['Content-Length'] = Buffer.byteLength(postData);
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const client = parsedUrl.protocol === 'https:' ? https : http;

    return new Promise((resolve, reject) => {
      const req = client.request(
        parsedUrl,
        {
          method,
          headers,
          timeout: 10000,
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            if (res.statusCode >= 500) {
              return reject(new Error(`Le serveur central a retourné une erreur ${res.statusCode}.`));
            }
            try {
              const parsed = JSON.parse(data);
              resolve(parsed);
            } catch {
              resolve({ success: false, error: data || `Status ${res.statusCode}` });
            }
          });
        }
      );

      req.on('error', (err) => {
        reject(new Error(`Connexion au serveur central de la clinique échouée: ${err.message}`));
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Délai d\'attente dépassé avec le serveur central de la clinique.'));
      });

      if (postData && method !== 'GET' && method !== 'HEAD') {
        req.write(postData);
      }
      req.end();
    });
  }

  async activateLicense(licenseKey, deviceName) {
    const cleanKey = String(licenseKey || '').trim().toUpperCase();
    const res = await this.makeRequest('/license/activate', 'POST', {
      licenseKey: cleanKey,
      deviceId: this.deviceId,
      deviceName,
    });
    if (res && res.setupAuthorizationToken) {
      this.pendingSetupAuthorizationToken = res.setupAuthorizationToken;
    }

    // Protect existing clinic data if local SQLite already belongs to a different registered clinic
    if (res && res.valid && (res.isExistingClinic || res.clinic)) {
      const boundClinic = this.getLocalBoundClinic();
      const identityCheck = this.validateClinicIdentity(boundClinic, res.clinic);
      if (!identityCheck.matched) {
        return {
          success: false,
          valid: false,
          isDifferentClinicConflict: true,
          error: identityCheck.error,
        };
      }
    }

    return res;
  }

  async verifyLicense(licenseKey, lastVerifiedAt = null) {
    const cleanKey = String(licenseKey || '').trim().toUpperCase();
    const res = await this.makeRequest('/license/verify', 'POST', {
      licenseKey: cleanKey,
      deviceId: this.deviceId,
      lastVerifiedAt,
    });
    if (res && res.setupAuthorizationToken) {
      this.pendingSetupAuthorizationToken = res.setupAuthorizationToken;
    }
    return res;
  }

  async getClinicInfo(licenseKey) {
    const cleanKey = String(licenseKey || '').trim().toUpperCase();
    if (!cleanKey) return { success: true, clinic: null };
    return this.makeRequest(`/clinic/info/${encodeURIComponent(cleanKey)}`, 'GET');
  }

  async setupInitialClinic(payload) {
    const res = await this.makeRequest('/clinic/setup', 'POST', {
      ...payload,
      deviceId: payload.deviceId || this.deviceId,
      setupAuthorizationToken:
        payload.setupAuthorizationToken || this.pendingSetupAuthorizationToken || undefined,
    });
    if (res.success && res.databaseData) {
      this.pendingSetupAuthorizationToken = null;
      this.localDatabase.saveDatabase(res.databaseData);
      this.persistLocalClinicRecord(res.clinic, payload.licenseKey || payload?.clinic?.licenseKey);
      this.currentSession = { token: res.sessionToken, user: res.user, clinic: res.clinic };
      if (Number.isInteger(res.version)) {
        this.setCentralSyncVersion(res.version);
      } else {
        this.setCentralSyncVersion(1);
      }
    }
    return res;
  }

  async authorizeDevice(credentials) {
    const incomingKey = String(credentials?.licenseKey || '').trim().toUpperCase();

    // Authenticate against the central backend first; never reject beforehand solely because license keys differ
    const res = await this.makeRequest('/devices/authorize', 'POST', {
      ...credentials,
      deviceId: credentials?.deviceId || this.deviceId,
    });

    if (!res || !res.success) {
      return res;
    }

    if (this.localDatabase && !credentials?.allowClinicReplace) {
      const boundClinic = this.getLocalBoundClinic();
      const identityCheck = this.validateClinicIdentity(boundClinic, res.clinic);
      if (!identityCheck.matched) {
        if (res.token) {
          await this.makeRequest('/logout', 'POST', { token: res.token }, res.token).catch(() => {});
        }
        return {
          success: false,
          isDifferentClinicConflict: true,
          error: identityCheck.error,
        };
      }
    }

    if (res.databaseData) {
      this.localDatabase.saveDatabase(res.databaseData);
    }
    this.persistLocalClinicRecord(res.clinic, incomingKey);
    this.currentSession = { token: res.token, user: res.user, clinic: res.clinic };
    if (Number.isInteger(res.version)) {
      this.setCentralSyncVersion(res.version);
    } else {
      this.setCentralSyncVersion(1);
    }

    return res;
  }

  async validateSession(token) {
    const effectiveToken = token || this.currentSession?.token;
    if (!effectiveToken) return { valid: false };
    return this.makeRequest('/validate-session', 'POST', { token: effectiveToken }, effectiveToken);
  }

  async syncUp(token, deletedRecords = []) {
    const effectiveToken = token || this.currentSession?.token;
    if (!effectiveToken) {
      throw new Error('Session requise pour synchroniser.');
    }

    const localDbRes = this.localDatabase.getDatabase();
    if (!localDbRes.success || !localDbRes.data) {
      throw new Error('Impossible de lire la base de données locale.');
    }

    const baseVersion = this.getCentralSyncVersion();

    const payload = {
      databaseData: localDbRes.data,
      baseVersion: Number.isInteger(baseVersion) ? baseVersion : undefined,
      deletedRecords: Array.isArray(deletedRecords) ? deletedRecords : [],
    };

    const res = await this.makeRequest('/data/sync', 'POST', payload, effectiveToken);

    if (res.success) {
      if (
        Array.isArray(res.deletedRecords) &&
        typeof this.localDatabase.purgeRecordsFromLocalDb === 'function'
      ) {
        this.localDatabase.purgeRecordsFromLocalDb(res.deletedRecords);
      }
      if (res.data) {
        this.localDatabase.saveDatabase(res.data);
      }
      if (Number.isInteger(res.version)) {
        this.setCentralSyncVersion(res.version);
      }
    }

    return res;
  }

  async syncUpReliable(token, deletedRecords = []) {
    const effectiveToken = token || this.currentSession?.token;
    if (!effectiveToken) {
      return { success: false, synced: false, rejected: true, error: 'Session requise pour synchroniser.' };
    }

    const localBeforeRes = this.localDatabase.getDatabase();
    const localSnapshot = localBeforeRes.success ? localBeforeRes.data : null;
    const baseVersion = this.getCentralSyncVersion();

    try {
      let res = await this.syncUp(effectiveToken, deletedRecords);

      // Handle OCC 409 conflict by pulling remote, merging timestamps + tombstones, and retrying once
      if (res && res.conflict) {
        const remoteRes = await this.makeRequest('/data', 'GET', null, effectiveToken);
        if (remoteRes && remoteRes.success && remoteRes.data) {
          const merged = this.mergeRemoteWithLocalSnapshot(
            remoteRes.data,
            localSnapshot,
            remoteRes.deletedRecords || []
          );
          this.localDatabase.saveDatabase(merged);
          if (Array.isArray(remoteRes.deletedRecords) && typeof this.localDatabase.purgeRecordsFromLocalDb === 'function') {
            this.localDatabase.purgeRecordsFromLocalDb(remoteRes.deletedRecords);
          }
          if (Number.isInteger(remoteRes.version)) {
            this.setCentralSyncVersion(remoteRes.version);
          }
          res = await this.syncUp(effectiveToken, deletedRecords);
        }
      }

      if (res && res.success) {
        // Clear any pending sync_up item since full snapshot just synced
        if (typeof this.localDatabase.getPendingSyncQueue === 'function') {
          const queue = this.localDatabase.getPendingSyncQueue();
          for (const item of queue) {
            if (item.action === 'sync_up') {
              this.localDatabase.removePendingSyncItem?.(item.id);
            }
          }
        }
        return { ...res, success: true, synced: true, pendingSync: false };
      }

      // Server explicitly rejected request (revoked device, invalid session, RBAC violation)
      const isRevoked = Boolean(res?.isRevoked);
      const isAuthFailure = isRevoked || /session|expir|révoqu|invalide/i.test(String(res?.error || ''));
      if (!isRevoked && !isAuthFailure) {
        // E.g. RBAC violation: restore authoritative central snapshot to prevent silent local divergence
        try {
          await this.syncDown(effectiveToken);
        } catch {}
      }
      return {
        success: false,
        synced: false,
        rejected: true,
        isRevoked,
        authExpired: isAuthFailure,
        error: res?.error || 'Synchronisation refusée par le serveur central.',
      };
    } catch (err) {
      // Transient network/timeout/5xx error: persist durable pending_sync_queue entry
      if (localSnapshot && typeof this.localDatabase.enqueuePendingSync === 'function') {
        this.localDatabase.enqueuePendingSync({
          action: 'sync_up',
          payload: localSnapshot,
          baseVersion,
          lastError: err.message,
        });
      }
      return {
        success: true,
        synced: false,
        pendingSync: true,
        syncError: err.message,
      };
    }
  }

  async flushPendingSync(token) {
    const effectiveToken = token || this.currentSession?.token;
    if (!effectiveToken || typeof this.localDatabase.getPendingSyncQueue !== 'function') {
      return { success: true, flushedCount: 0, remainingCount: 0 };
    }

    const queue = this.localDatabase.getPendingSyncQueue();
    if (!queue || queue.length === 0) {
      return { success: true, flushedCount: 0, remainingCount: 0 };
    }

    let flushedCount = 0;

    for (const item of queue) {
      try {
        if (item.action === 'delete_record') {
          const res = await this.deleteRecord(effectiveToken, item.tableName, item.recordId);
          if (res && res.success) {
            this.localDatabase.removePendingSyncItem?.(item.id);
            flushedCount++;
          } else {
            // Policy rejection (RBAC/revocation) -> surface or drop non-retryable RBAC failure
            if (res?.isRevoked || /session|révoqu|invalide/i.test(String(res?.error || ''))) {
              return {
                success: false,
                isRevoked: Boolean(res?.isRevoked),
                authExpired: true,
                error: res?.error,
                flushedCount,
                remainingCount: this.localDatabase.getPendingSyncQueue().length,
              };
            }
            this.localDatabase.removePendingSyncItem?.(item.id);
          }
        } else if (item.action === 'sync_up') {
          const remoteRes = await this.makeRequest('/data', 'GET', null, effectiveToken);
          if (!remoteRes || !remoteRes.success || !remoteRes.data) {
            const isRevoked = Boolean(remoteRes?.isRevoked);
            const isAuth = isRevoked || /session|révoqu|invalide/i.test(String(remoteRes?.error || ''));
            return {
              success: false,
              isRevoked,
              authExpired: isAuth,
              error: remoteRes?.error || 'Impossible de récupérer l\'état central pour vider la file d\'attente.',
              flushedCount,
              remainingCount: this.localDatabase.getPendingSyncQueue().length,
            };
          }

          const merged = this.mergeRemoteWithLocalSnapshot(
            remoteRes.data,
            item.payload,
            remoteRes.deletedRecords || []
          );
          if (Array.isArray(remoteRes.deletedRecords) && typeof this.localDatabase.purgeRecordsFromLocalDb === 'function') {
            this.localDatabase.purgeRecordsFromLocalDb(remoteRes.deletedRecords);
          }
          this.localDatabase.saveDatabase(merged);
          if (Number.isInteger(remoteRes.version)) {
            this.setCentralSyncVersion(remoteRes.version);
          }

          const pushRes = await this.makeRequest(
            '/data/sync',
            'POST',
            {
              databaseData: merged,
              baseVersion: remoteRes.version,
              deletedRecords: [],
            },
            effectiveToken
          );

          if (pushRes && pushRes.success) {
            if (pushRes.data) {
              this.localDatabase.saveDatabase(pushRes.data);
            }
            if (Number.isInteger(pushRes.version)) {
              this.setCentralSyncVersion(pushRes.version);
            }
            this.localDatabase.removePendingSyncItem?.(item.id);
            flushedCount++;
          } else {
            return {
              success: false,
              isRevoked: Boolean(pushRes?.isRevoked),
              error: pushRes?.error || 'Échec d\'envoi de la synchronisation en attente.',
              flushedCount,
              remainingCount: this.localDatabase.getPendingSyncQueue().length,
            };
          }
        }
      } catch (err) {
        this.localDatabase.markPendingSyncAttempt?.(item.id, err.message);
        return {
          success: false,
          isNetworkError: true,
          error: err.message,
          flushedCount,
          remainingCount: this.localDatabase.getPendingSyncQueue().length,
        };
      }
    }

    return {
      success: true,
      flushedCount,
      remainingCount: this.localDatabase.getPendingSyncQueue().length,
    };
  }

  async syncDown(token) {
    const effectiveToken = token || this.currentSession?.token;
    if (!effectiveToken) throw new Error('Session requise pour synchroniser.');

    // Flush any queued offline local changes first so syncDown doesn't clobber them
    if (typeof this.localDatabase.getPendingSyncQueue === 'function') {
      const pending = this.localDatabase.getPendingSyncQueue();
      if (pending.length > 0) {
        const flushRes = await this.flushPendingSync(effectiveToken);
        if (!flushRes.success && (flushRes.isRevoked || flushRes.authExpired)) {
          return flushRes;
        }
      }
    }

    const res = await this.makeRequest('/data', 'GET', null, effectiveToken);
    if (res.success) {
      if (
        Array.isArray(res.deletedRecords) &&
        typeof this.localDatabase.purgeRecordsFromLocalDb === 'function'
      ) {
        this.localDatabase.purgeRecordsFromLocalDb(res.deletedRecords);
      }
      if (res.data) {
        this.localDatabase.saveDatabase(res.data);
      }
      if (Number.isInteger(res.version)) {
        this.setCentralSyncVersion(res.version);
      }
    }
    return res;
  }

  async deleteRecord(token, tableName, recordId) {
    const effectiveToken = token || this.currentSession?.token;
    const res = await this.makeRequest('/records/delete', 'POST', { tableName, recordId }, effectiveToken);
    if (res.success) {
      if (typeof this.localDatabase.deleteLocalRecord === 'function') {
        this.localDatabase.deleteLocalRecord(tableName, recordId);
      }
      if (Number.isInteger(res.version)) {
        this.setCentralSyncVersion(res.version);
      }
    }
    return res;
  }

  async createUser(token, user, password) {
    const effectiveToken = token || this.currentSession?.token;
    const res = await this.makeRequest('/users/create', 'POST', { user, password }, effectiveToken);
    if (res.success) {
      await this.syncDown(effectiveToken);
    }
    return res;
  }

  async toggleUserActive(token, userId, isActive) {
    const effectiveToken = token || this.currentSession?.token;
    const res = await this.makeRequest('/users/toggle-active', 'POST', { userId, isActive }, effectiveToken);
    if (res.success) {
      await this.syncDown(effectiveToken);
    }
    return res;
  }

  async deleteUser(token, userId) {
    const effectiveToken = token || this.currentSession?.token;
    const res = await this.makeRequest('/users/delete', 'POST', { userId }, effectiveToken);
    if (res.success) {
      await this.syncDown(effectiveToken);
    }
    return res;
  }

  async changePassword(token, payload) {
    const effectiveToken = token || this.currentSession?.token;
    return this.makeRequest('/users/change-password', 'POST', payload, effectiveToken);
  }

  async adminResetPassword(token, payload) {
    const effectiveToken = token || this.currentSession?.token;
    return this.makeRequest('/users/admin-reset-password', 'POST', payload, effectiveToken);
  }

  async completeForcedPasswordChange(payload) {
    const effectiveToken = payload?.temporaryToken || payload?.token || this.currentSession?.token;
    return this.makeRequest('/users/forced-password-change', 'POST', payload, effectiveToken);
  }

  async logout(token) {
    const effectiveToken = token || this.currentSession?.token;
    const res = await this.makeRequest('/logout', 'POST', { token: effectiveToken }, effectiveToken);
    this.currentSession = null;
    return res;
  }

  async getDevices(token) {
    return this.makeRequest('/devices', 'GET', null, token || this.currentSession?.token);
  }

  async revokeDevice(token, deviceId) {
    return this.makeRequest('/devices/revoke', 'POST', { deviceId }, token || this.currentSession?.token);
  }

  async checkHealth() {
    return this.makeRequest('/health', 'GET');
  }
}

module.exports = {
  ClinicSyncClient,
};
