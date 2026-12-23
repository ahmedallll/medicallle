/**
 * MediFlow DZ — Supabase Synchronization, Realtime, Storage & Migration Client
 *
 * Drop-in counterpart to ClinicSyncClient that connects Electron desktop nodes
 * to Supabase Edge Functions (`clinic-public`, `clinic-api`), Supabase Realtime
 * (Postgres Changes scoped by `clinic_id`), and Supabase Private Storage
 * (`clinic-attachments`) using ONLY the public URL + Publishable Key and the
 * authenticated member's JWT. Never holds any secret/service-role key.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const WebSocketTransport = require('ws');

/**
 * Shared helper that initializes the Supabase client for the Electron Node.js
 * main process (Node 20 in Electron 34) with the explicit `ws` WebSocket transport
 * required by @supabase/realtime-js on Node.js < 22.
 */
function createElectronSupabaseClient(
  supabaseUrl,
  supabasePublishableKey,
  customFetch = null,
  customTransport = null
) {
  const transport = customTransport || WebSocketTransport;
  return createClient(supabaseUrl, supabasePublishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    realtime: {
      transport,
    },
    ...(customFetch ? { global: { fetch: customFetch } } : {}),
  });
}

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
    "Identifiant d'appareil unique (deviceId) requis pour initialiser SupabaseSyncClient."
  );
}
const { normalizeTableKeyForClient, MERGEABLE_ARRAY_KEYS } = (() => {
  // Reuse exact normalization semantics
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
  return {
    MERGEABLE_ARRAY_KEYS: keys,
    normalizeTableKeyForClient: (t) => map[String(t || '').trim().toLowerCase()] || String(t || '').trim(),
  };
})();

const PUBLIC_PATHS = new Set([
  '/health',
  '/license/activate',
  '/license/verify',
  '/clinic/setup',
  '/auth/login',
  '/devices/authorize',
  '/auth/forced-password-change',
  '/users/forced-password-change',
  '/migration/preview',
  '/migration/execute',
]);

function isPublicEndpoint(endpoint) {
  if (PUBLIC_PATHS.has(endpoint)) return true;
  if (endpoint.startsWith('/clinic/info/')) return true;
  return false;
}

class SupabaseSyncClient {
  constructor(options = {}) {
    this.supabaseUrl = String(options.supabaseUrl || '').replace(/\/+$/, '');
    this.supabasePublishableKey = options.supabasePublishableKey || '';
    this.localDatabase = options.localDatabase || require('./database.cjs');
    this.deviceId = resolvePersistentDeviceId(options);
    this.onRemoteChange = typeof options.onRemoteChange === 'function' ? options.onRemoteChange : null;
    this.onRealtimeStatusChange =
      typeof options.onRealtimeStatusChange === 'function' ? options.onRealtimeStatusChange : null;
    this.customFetch = typeof options.fetch === 'function' ? options.fetch : null;
    this.realtimeTransport = options.realtimeTransport || WebSocketTransport;
    this.enableRealtimeWithCustomFetch = Boolean(options.enableRealtimeWithCustomFetch);
    this.realtimeReconnectDelayMs =
      Number(options.realtimeReconnectDelayMs) > 0 ? Number(options.realtimeReconnectDelayMs) : 5000;
    this.currentSession = null;
    this.centralVersion = null;
    this.pendingSetupAuthorizationToken = null;
    this.pendingMigrationAuthorizationToken = null;
    this.pendingMigrationLicenseKey = null;
    this.realtimeChannel = null;
    this.realtimeClinicId = null;
    this.realtimeStatus = 'DISCONNECTED';
    this.realtimeLastError = null;
    this.realtimeRetryTimer = null;
    this.realtimeRetryCount = 0;
    this.lastLocalPushAt = 0;
    this._reconnectPromise = null;

    if (this.supabaseUrl && this.supabasePublishableKey) {
      this._sdk = createElectronSupabaseClient(
        this.supabaseUrl,
        this.supabasePublishableKey,
        this.customFetch,
        this.realtimeTransport
      );
    } else {
      this._sdk = null;
    }
  }

  _fetch(url, init) {
    const fn = this.customFetch || globalThis.fetch;
    if (typeof fn !== 'function') {
      throw new Error('Fetch API indisponible dans cet environnement.');
    }
    return fn(url, init);
  }

  getCentralSyncVersion() {
    if (Number.isInteger(this.centralVersion) && this.centralVersion >= 1) {
      return this.centralVersion;
    }

    const db = this.localDatabase?.getDbInstance?.();
    if (!db) return null;

    try {
      const row = db
        .prepare("SELECT value FROM settings WHERE key = 'central_sync_version'")
        .get();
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
    if (!Number.isInteger(version) || version < 1) return;
    this.centralVersion = version;
    const db = this.localDatabase?.getDbInstance?.();
    if (!db) return;
    try {
      db.prepare(`
        INSERT INTO settings (key, value)
        VALUES ('central_sync_version', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(String(version));
    } catch {}
  }

  getLocalBoundClinic() {
    if (!this.localDatabase || typeof this.localDatabase.getDbInstance !== 'function') {
      return null;
    }
    try {
      const db = this.localDatabase.getDbInstance();
      if (!db) return null;
      const row = db.prepare('SELECT license_key, clinic_name FROM clinics LIMIT 1').get();
      if (row && row.license_key) {
        return {
          licenseKey: String(row.license_key).trim().toUpperCase(),
          clinicName: row.clinic_name || null,
        };
      }
    } catch {}
    return null;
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

  async _ensureFreshToken(explicitToken = null) {
    const candidate = explicitToken || this.currentSession?.token;
    if (!candidate) return null;

    if (
      this._sdk &&
      this.currentSession?.refreshToken &&
      this.currentSession?.expiresAt &&
      this.currentSession.token === candidate
    ) {
      const secondsLeft = this.currentSession.expiresAt - Math.floor(Date.now() / 1000);
      if (secondsLeft < 90) {
        try {
          const { data } = await this._sdk.auth.refreshSession({
            refresh_token: this.currentSession.refreshToken,
          });
          if (data?.session) {
            this.currentSession.token = data.session.access_token;
            this.currentSession.refreshToken = data.session.refresh_token;
            this.currentSession.expiresAt = data.session.expires_at;
            return this.currentSession.token;
          }
        } catch {}
      }
    }

    return candidate;
  }

  async makeRequest(endpoint, method = 'POST', body = null, token = null, overrideConfig = null) {
    const baseUrl = (overrideConfig?.supabaseUrl || this.supabaseUrl).replace(/\/+$/, '');
    const pubKey = overrideConfig?.supabasePublishableKey || this.supabasePublishableKey;

    if (!baseUrl || !pubKey) {
      throw new Error('Configuration Supabase (URL + Publishable Key) manquante.');
    }

    const fnName = isPublicEndpoint(endpoint) ? 'clinic-public' : 'clinic-api';
    const fullUrl = `${baseUrl}/functions/v1/${fnName}${endpoint}`;

    const headers = {
      'Content-Type': 'application/json',
      apikey: pubKey,
      'X-Device-Id': this.deviceId,
    };

    const resolvedToken = isPublicEndpoint(endpoint) ? token : await this._ensureFreshToken(token);
    if (resolvedToken) {
      headers.Authorization = `Bearer ${resolvedToken}`;
    } else if (isPublicEndpoint(endpoint)) {
      headers.Authorization = `Bearer ${pubKey}`;
    }

    const res = await this._fetch(fullUrl, {
      method,
      headers,
      ...(method !== 'GET' && method !== 'HEAD' && body !== null
        ? { body: JSON.stringify(body) }
        : {}),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
    });

    const text = await res.text().catch(() => '');
    let parsedJson = null;
    try {
      parsedJson = text ? JSON.parse(text) : null;
    } catch {
      parsedJson = null;
    }

    if (res.status >= 500) {
      const serverMsg = parsedJson?.error || text;
      const serverErr = new Error(`Erreur serveur Supabase (${res.status})${serverMsg ? `: ${serverMsg}` : ''}`);
      serverErr.statusCode = res.status;
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        serverErr.isNetworkError = true;
      }
      throw serverErr;
    }

    if (parsedJson !== null) {
      if (
        res.status >= 400 &&
        typeof parsedJson === 'object' &&
        !Array.isArray(parsedJson) &&
        parsedJson.statusCode === undefined
      ) {
        parsedJson.statusCode = res.status;
      }
      return parsedJson;
    }
    return {
      success: false,
      statusCode: res.status >= 400 ? res.status : undefined,
      error: text || `HTTP ${res.status}`,
    };
  }

  _bindSession({ token, refreshToken, expiresAt, user, clinic }) {
    const prevUser = this.currentSession?.user || null;
    const prevClinic = this.currentSession?.clinic || null;
    const resolvedClinic = clinic || prevClinic;
    const resolvedUser = user
      ? {
          ...user,
          clinicId: resolvedClinic?.id || user?.clinicId || prevUser?.clinicId || null,
        }
      : prevUser;
    this.currentSession = {
      token,
      refreshToken: refreshToken || null,
      expiresAt: expiresAt || null,
      user: resolvedUser,
      clinic: resolvedClinic,
    };

    if (resolvedClinic?.id) {
      this.startRealtimeSync(resolvedClinic.id, token, refreshToken).catch(() => {});
    }
  }

  getSessionAttribution() {
    const clinicId =
      this.currentSession?.clinic?.id ||
      this.currentSession?.user?.clinicId ||
      null;
    const actorMemberId = this.currentSession?.user?.id || null;
    const actorRole = this.currentSession?.user?.role || null;
    return {
      clinicId: clinicId ? String(clinicId) : null,
      actorMemberId: actorMemberId ? String(actorMemberId) : null,
      actorRole: actorRole ? String(actorRole) : null,
    };
  }

  isConnectivityError(err) {
    if (!err) return false;
    if (err.isNetworkError === true) return true;
    const status = Number(err.statusCode || err.status || 0);
    if (status === 502 || status === 503 || status === 504) return true;
    if (status >= 400 && status < 500) return false;
    const name = String(err.name || '');
    const code = String(err.code || err.cause?.code || '');
    const msg = String(err.message || err || '');
    if (name === 'AbortError' || name === 'TimeoutError' || name === 'TypeError') return true;
    if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH/i.test(code)) {
      return true;
    }
    if (/Erreur serveur Supabase \(50[234]\)/i.test(msg)) return true;
    return /fetch failed|network|failed to fetch|timed out|timeout|socket|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN/i.test(msg);
  }

  _syncSessionUserFromDatabase(databaseData) {
    if (!databaseData || !Array.isArray(databaseData.users) || !this.currentSession?.user?.id) {
      return;
    }
    const updatedUser = databaseData.users.find((u) => u && u.id === this.currentSession.user.id);
    if (updatedUser) {
      this.currentSession.user = {
        ...this.currentSession.user,
        role: updatedUser.role || this.currentSession.user.role,
        customPermissions: updatedUser.customPermissions ?? this.currentSession.user.customPermissions ?? null,
        permissions: updatedUser.permissions ?? this.currentSession.user.permissions ?? null,
        isActive: updatedUser.isActive !== undefined ? updatedUser.isActive : this.currentSession.user.isActive,
      };
    }
  }

  _notifyRealtimeStatus(status, err = null) {
    this.realtimeStatus = status;
    const errorMessage = err
      ? String(err?.message || err?.reason || err || 'Unknown Realtime error')
      : null;
    if (errorMessage) {
      this.realtimeLastError = errorMessage;
    }
    if (this.onRealtimeStatusChange) {
      try {
        this.onRealtimeStatusChange({
          status,
          clinicId: this.realtimeClinicId,
          deviceId: this.deviceId,
          error: errorMessage,
          retryCount: this.realtimeRetryCount,
        });
      } catch {}
    }
  }

  _clearRealtimeRetryTimer() {
    if (this.realtimeRetryTimer) {
      clearTimeout(this.realtimeRetryTimer);
      this.realtimeRetryTimer = null;
    }
  }

  _scheduleRealtimeReconnect(clinicId) {
    this._clearRealtimeRetryTimer();
    if (!clinicId || !this.currentSession?.clinic?.id || this.currentSession.clinic.id !== clinicId) {
      return;
    }

    this.realtimeRetryCount += 1;
    const delayMs = Math.min(this.realtimeReconnectDelayMs * Math.min(this.realtimeRetryCount, 6), 30000);

    this.realtimeRetryTimer = setTimeout(() => {
      this.realtimeRetryTimer = null;
      if (!this.currentSession?.clinic?.id || this.currentSession.clinic.id !== clinicId) {
        return;
      }
      this.realtimeChannel = null;
      this.realtimeClinicId = null;
      this.startRealtimeSync(
        clinicId,
        this.currentSession.token,
        this.currentSession.refreshToken
      ).catch(() => {});
    }, delayMs);

    if (this.realtimeRetryTimer && typeof this.realtimeRetryTimer.unref === 'function') {
      this.realtimeRetryTimer.unref();
    }
  }

  async startRealtimeSync(clinicId, accessToken = null, refreshToken = null) {
    if (!this._sdk || !clinicId) return;
    if (this.customFetch && !this.enableRealtimeWithCustomFetch) return;
    if (this.realtimeChannel && this.realtimeClinicId === clinicId && this.realtimeStatus === 'SUBSCRIBED') {
      return;
    }

    await this.stopRealtimeSync({ preserveRetryCount: true });

    try {
      if (accessToken && this._sdk.realtime && typeof this._sdk.realtime.setAuth === 'function') {
        await this._sdk.realtime.setAuth(accessToken);
      }

      this.realtimeClinicId = clinicId;
      this._notifyRealtimeStatus('CONNECTING');

      const channel = this._sdk
        .channel(`clinic-sync:${clinicId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'clinic_data',
            filter: `clinic_id=eq.${clinicId}`,
          },
          (payload) => {
            const incomingVersion = payload?.new?.version;
            const localVer = this.getCentralSyncVersion();
            const recentlyPushed = Date.now() - this.lastLocalPushAt < 1800;
            if (
              recentlyPushed &&
              Number.isInteger(incomingVersion) &&
              Number.isInteger(localVer) &&
              incomingVersion <= localVer
            ) {
              return;
            }
            if (this.onRemoteChange) {
              this.onRemoteChange({ type: 'clinic_data', version: incomingVersion });
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'clinic_devices',
            filter: `clinic_id=eq.${clinicId}`,
          },
          (payload) => {
            if (
              payload?.new?.device_id === this.deviceId &&
              payload?.new?.status === 'revoked'
            ) {
              if (this.onRemoteChange) {
                this.onRemoteChange({ type: 'device_revoked', deviceId: this.deviceId });
              }
            }
          }
        )
        .subscribe((status, err) => {
          if (status === 'SUBSCRIBED') {
            this.realtimeRetryCount = 0;
            this.realtimeLastError = null;
            this._clearRealtimeRetryTimer();
            this._notifyRealtimeStatus('SUBSCRIBED');
            console.info(
              `[SupabaseRealtime] Channel subscribed (clinicId=${clinicId}, deviceId=${this.deviceId})`
            );
          } else if (status === 'CHANNEL_ERROR') {
            const reason = err?.message || err || 'Unknown channel error';
            this._notifyRealtimeStatus('CHANNEL_ERROR', reason);
            console.warn(
              `[SupabaseRealtime] Channel error (clinicId=${clinicId}, deviceId=${this.deviceId}): ${reason}. HTTP sync remains active; scheduling Realtime retry.`
            );
            this._scheduleRealtimeReconnect(clinicId);
          } else if (status === 'TIMED_OUT') {
            const reason = err?.message || err || 'Subscription timed out';
            this._notifyRealtimeStatus('TIMED_OUT', reason);
            console.warn(
              `[SupabaseRealtime] Subscription timed out (clinicId=${clinicId}, deviceId=${this.deviceId}): ${reason}. HTTP sync remains active; scheduling Realtime retry.`
            );
            this._scheduleRealtimeReconnect(clinicId);
          } else if (status === 'CLOSED') {
            this._notifyRealtimeStatus('CLOSED', err || null);
            console.info(
              `[SupabaseRealtime] Channel closed (clinicId=${clinicId}, deviceId=${this.deviceId})`
            );
            if (this.currentSession?.clinic?.id === clinicId && this.realtimeClinicId === clinicId) {
              this._scheduleRealtimeReconnect(clinicId);
            }
          }
        });

      this.realtimeChannel = channel;
    } catch (err) {
      const reason = err?.message || String(err);
      this._notifyRealtimeStatus('CHANNEL_ERROR', reason);
      console.warn(
        `[SupabaseRealtime] Non-fatal Realtime setup error (clinicId=${clinicId}, deviceId=${this.deviceId}): ${reason}. HTTP sync remains active.`
      );
      this._scheduleRealtimeReconnect(clinicId);
    }
  }

  async stopRealtimeSync(options = {}) {
    this._clearRealtimeRetryTimer();
    if (!options?.preserveRetryCount) {
      this.realtimeRetryCount = 0;
    }
    const prevClinicId = this.realtimeClinicId;
    this.realtimeClinicId = null;
    if (this._sdk && this.realtimeChannel) {
      const channelToRemove = this.realtimeChannel;
      this.realtimeChannel = null;
      try {
        await this._sdk.removeChannel(channelToRemove);
      } catch {}
    } else {
      this.realtimeChannel = null;
    }
    if (prevClinicId || this.realtimeStatus !== 'DISCONNECTED') {
      this._notifyRealtimeStatus('DISCONNECTED');
    }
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

    if (res && res.valid && res.isExistingClinic) {
      const boundClinic = this.getLocalBoundClinic();
      if (boundClinic && boundClinic.licenseKey && boundClinic.licenseKey !== cleanKey) {
        return {
          success: false,
          valid: false,
          isDifferentClinicConflict: true,
          error: `La base de données locale de cet ordinateur est déjà associée à une autre clinique (${boundClinic.clinicName || boundClinic.licenseKey}). Pour protéger vos dossiers patients contre tout écrasement, veuillez utiliser un profil isolé.`,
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
      this._bindSession({
        token: res.sessionToken,
        refreshToken: res.refreshToken,
        expiresAt: res.expiresAt,
        user: res.user,
        clinic: res.clinic,
      });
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
    if (this.localDatabase && !credentials?.allowClinicReplace) {
      const boundClinic = this.getLocalBoundClinic();
      if (boundClinic && incomingKey && boundClinic.licenseKey !== incomingKey) {
        return {
          success: false,
          isDifferentClinicConflict: true,
          error: `La base de données locale de cet ordinateur est déjà associée à une autre clinique (${boundClinic.clinicName || boundClinic.licenseKey}). Pour protéger vos dossiers patients contre tout écrasement, veuillez utiliser un profil isolé.`,
        };
      }
    }

    const res = await this.makeRequest('/auth/login', 'POST', {
      ...credentials,
      deviceId: credentials.deviceId || this.deviceId,
    });

    if (res.success && res.databaseData) {
      if (
        Array.isArray(res.deletedRecords) &&
        typeof this.localDatabase.purgeRecordsFromLocalDb === 'function'
      ) {
        this.localDatabase.purgeRecordsFromLocalDb(res.deletedRecords);
      }
      this.localDatabase.saveDatabase(res.databaseData);
      this.persistLocalClinicRecord(res.clinic, incomingKey);
      this._bindSession({
        token: res.token,
        refreshToken: res.refreshToken,
        expiresAt: res.expiresAt,
        user: res.user,
        clinic: res.clinic,
      });
      if (Number.isInteger(res.version)) {
        this.setCentralSyncVersion(res.version);
      } else {
        this.setCentralSyncVersion(1);
      }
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
    this.lastLocalPushAt = Date.now();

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

      if (res && res.conflict) {
        const remoteRes = await this.makeRequest('/data', 'GET', null, effectiveToken);
        if (remoteRes && remoteRes.success && remoteRes.data) {
          const merged = this.mergeRemoteWithLocalSnapshot(
            remoteRes.data,
            localSnapshot,
            remoteRes.deletedRecords || []
          );
          this.localDatabase.saveDatabase(merged);
          if (
            Array.isArray(remoteRes.deletedRecords) &&
            typeof this.localDatabase.purgeRecordsFromLocalDb === 'function'
          ) {
            this.localDatabase.purgeRecordsFromLocalDb(remoteRes.deletedRecords);
          }
          if (Number.isInteger(remoteRes.version)) {
            this.setCentralSyncVersion(remoteRes.version);
          }
          res = await this.syncUp(effectiveToken, deletedRecords);
        }
      }

      if (res && res.success) {
        if (typeof this.localDatabase.getPendingSyncQueue === 'function') {
          const attr = this.getSessionAttribution();
          const queue = this.localDatabase.getPendingSyncQueue({
            clinicId: attr.clinicId,
            actorMemberId: attr.actorMemberId,
          });
          for (const item of queue) {
            if (item.action === 'sync_up') {
              this.localDatabase.removePendingSyncItem?.(item.id);
            }
          }
        }
        this._syncSessionUserFromDatabase(res.data || localSnapshot);
        return { ...res, success: true, synced: true, pendingSync: false };
      }

      const isRevoked = Boolean(res?.isRevoked);
      const isAuthFailure = isRevoked || /session|expir|révoqu|invalide/i.test(String(res?.error || ''));
      if (!isRevoked && !isAuthFailure) {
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
        error: res?.error || 'Synchronisation refusée par le serveur Supabase.',
      };
    } catch (err) {
      if (localSnapshot && typeof this.localDatabase.enqueuePendingSync === 'function') {
        const attr = this.getSessionAttribution();
        this.localDatabase.enqueuePendingSync({
          action: 'sync_up',
          payload: localSnapshot,
          baseVersion,
          lastError: err.message,
          clinicId: attr.clinicId,
          actorMemberId: attr.actorMemberId,
          actorRole: attr.actorRole,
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

  async flushPendingSync(token, options = {}) {
    const effectiveToken = token || this.currentSession?.token;
    if (!effectiveToken || typeof this.localDatabase.getPendingSyncQueue !== 'function') {
      return { success: true, flushedCount: 0, remainingCount: 0, rejectedItems: [] };
    }

    const sessionAttr = this.getSessionAttribution();
    const targetClinicId = options.clinicId !== undefined ? options.clinicId : sessionAttr.clinicId;
    const targetActorId = options.actorMemberId !== undefined ? options.actorMemberId : sessionAttr.actorMemberId;

    if (
      typeof this.localDatabase.hasForeignPendingSync === 'function' &&
      this.localDatabase.hasForeignPendingSync(targetClinicId, targetActorId)
    ) {
      return {
        success: false,
        crossEmployeeBlocked: true,
        error:
          'Des modifications hors ligne appartiennent à un autre employé ou une autre clinique. Reconnectez-vous avec le compte auteur pour synchroniser en toute sécurité.',
        flushedCount: 0,
        remainingCount: this.localDatabase.getPendingSyncQueue().length,
        rejectedItems: [],
      };
    }

    const queue = this.localDatabase.getPendingSyncQueue({
      status: 'pending',
      clinicId: targetClinicId,
      actorMemberId: targetActorId,
    });
    if (!queue || queue.length === 0) {
      return { success: true, flushedCount: 0, remainingCount: 0, rejectedItems: [] };
    }

    let flushedCount = 0;
    const rejectedItems = [];

    for (const item of queue) {
      try {
        if (item.action === 'delete_record') {
          const res = await this.deleteRecord(effectiveToken, item.tableName, item.recordId);
          if (res && res.success) {
            this.localDatabase.removePendingSyncItem?.(item.id);
            flushedCount++;
          } else {
            const isRevoked = Boolean(res?.isRevoked);
            const isAuth = isRevoked || /session|révoqu|invalide|expir/i.test(String(res?.error || ''));
            if (isAuth) {
              return {
                success: false,
                isRevoked,
                authExpired: true,
                error: res?.error,
                flushedCount,
                remainingCount: this.localDatabase.getPendingSyncQueue().length,
                rejectedItems,
              };
            }
            const reason = res?.error || 'Suppression refusée par le serveur Supabase.';
            if (typeof this.localDatabase.markPendingSyncRejected === 'function') {
              this.localDatabase.markPendingSyncRejected(item.id, reason);
            } else {
              this.localDatabase.markPendingSyncAttempt?.(item.id, reason);
            }
            rejectedItems.push({
              id: item.id,
              action: item.action,
              tableName: item.tableName,
              recordId: item.recordId,
              reason,
            });
          }
        } else if (item.action === 'sync_up') {
          const remoteRes = await this.makeRequest('/data', 'GET', null, effectiveToken);
          if (!remoteRes || !remoteRes.success || !remoteRes.data) {
            const isRevoked = Boolean(remoteRes?.isRevoked);
            const isAuth = isRevoked || /session|révoqu|invalide|expir/i.test(String(remoteRes?.error || ''));
            return {
              success: false,
              isRevoked,
              authExpired: isAuth,
              error: remoteRes?.error || "Impossible de récupérer l'état central.",
              flushedCount,
              remainingCount: this.localDatabase.getPendingSyncQueue().length,
              rejectedItems,
            };
          }

          const currentLocalRes = this.localDatabase.getDatabase?.();
          const currentLocal = currentLocalRes?.success ? currentLocalRes.data : null;
          const localCandidate = currentLocal
            ? this.mergeRemoteWithLocalSnapshot(currentLocal, item.payload, [])
            : item.payload;

          let merged = this.mergeRemoteWithLocalSnapshot(
            remoteRes.data,
            localCandidate,
            remoteRes.deletedRecords || []
          );
          if (
            Array.isArray(remoteRes.deletedRecords) &&
            typeof this.localDatabase.purgeRecordsFromLocalDb === 'function'
          ) {
            this.localDatabase.purgeRecordsFromLocalDb(remoteRes.deletedRecords);
          }
          if (Number.isInteger(remoteRes.version)) {
            this.setCentralSyncVersion(remoteRes.version);
          }

          let pushRes = await this.makeRequest(
            '/data/sync',
            'POST',
            {
              databaseData: merged,
              baseVersion: remoteRes.version,
              deletedRecords: [],
            },
            effectiveToken
          );

          if (pushRes && pushRes.conflict) {
            const retryRemote = await this.makeRequest('/data', 'GET', null, effectiveToken);
            if (retryRemote && retryRemote.success && retryRemote.data) {
              merged = this.mergeRemoteWithLocalSnapshot(
                retryRemote.data,
                localCandidate,
                retryRemote.deletedRecords || []
              );
              if (Number.isInteger(retryRemote.version)) {
                this.setCentralSyncVersion(retryRemote.version);
              }
              pushRes = await this.makeRequest(
                '/data/sync',
                'POST',
                {
                  databaseData: merged,
                  baseVersion: retryRemote.version,
                  deletedRecords: [],
                },
                effectiveToken
              );
            }
          }

          if (pushRes && pushRes.success) {
            const authoritative = pushRes.data || merged;
            this.localDatabase.saveDatabase(authoritative);
            this._syncSessionUserFromDatabase(authoritative);
            if (Number.isInteger(pushRes.version)) {
              this.setCentralSyncVersion(pushRes.version);
            }
            this.localDatabase.removePendingSyncItem?.(item.id);
            flushedCount++;
          } else {
            const isRevoked = Boolean(pushRes?.isRevoked);
            const isAuth = isRevoked || /session|révoqu|invalide|expir/i.test(String(pushRes?.error || ''));
            if (isAuth) {
              return {
                success: false,
                isRevoked,
                authExpired: true,
                error: pushRes?.error || "Session expirée lors de l'envoi des modifications.",
                flushedCount,
                remainingCount: this.localDatabase.getPendingSyncQueue().length,
                rejectedItems,
              };
            }
            const reason = pushRes?.error || "Échec d'envoi de la synchronisation en attente.";
            if (typeof this.localDatabase.markPendingSyncRejected === 'function') {
              this.localDatabase.markPendingSyncRejected(item.id, reason);
            } else {
              this.localDatabase.markPendingSyncAttempt?.(item.id, reason);
            }
            rejectedItems.push({
              id: item.id,
              action: item.action,
              tableName: item.tableName,
              recordId: item.recordId,
              reason,
            });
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
          rejectedItems,
        };
      }
    }

    const remaining = this.localDatabase.getPendingSyncQueue().length;
    return {
      success: rejectedItems.length === 0,
      flushedCount,
      remainingCount: remaining,
      rejectedItems,
      partialRejection: rejectedItems.length > 0,
      error: rejectedItems.length > 0 ? rejectedItems[0].reason : undefined,
    };
  }

  async syncDown(token) {
    const effectiveToken = token || this.currentSession?.token;
    if (!effectiveToken) throw new Error('Session requise pour synchroniser.');

    if (typeof this.localDatabase.getPendingSyncQueue === 'function') {
      const pending = this.localDatabase.getPendingSyncQueue();
      if (pending.length > 0) {
        const flushRes = await this.flushPendingSync(effectiveToken);
        if (!flushRes.success && (flushRes.isRevoked || flushRes.authExpired || flushRes.crossEmployeeBlocked)) {
          return flushRes;
        }
      }
    }

    const res = await this.makeRequest('/data', 'GET', null, effectiveToken);
    if (res.success) {
      const remainingPending =
        typeof this.localDatabase.getPendingSyncQueue === 'function'
          ? this.localDatabase.getPendingSyncQueue()
          : [];
      const localBefore = this.localDatabase.getDatabase?.();
      const localSnapshot = localBefore?.success ? localBefore.data : null;

      if (
        Array.isArray(res.deletedRecords) &&
        typeof this.localDatabase.purgeRecordsFromLocalDb === 'function'
      ) {
        this.localDatabase.purgeRecordsFromLocalDb(res.deletedRecords);
      }
      if (res.data) {
        const nextDb =
          remainingPending.length > 0 && localSnapshot
            ? this.mergeRemoteWithLocalSnapshot(res.data, localSnapshot, res.deletedRecords || [])
            : res.data;
        this.localDatabase.saveDatabase(nextDb);
        this._syncSessionUserFromDatabase(nextDb);
      }
      if (Number.isInteger(res.version)) {
        this.setCentralSyncVersion(res.version);
      }
    }
    return res;
  }

  /**
   * Phase 1 Reconnect & Sync Orchestrator (Strict 6-step sequence):
   * 1. Detect connectivity
   * 2. Validate active Supabase session
   * 3. Verify device & clinic license (when verifyLicenseFn provided)
   * 4. Download remote changes safely (never overwriting local pending edits)
   * 5. Merge & flush pending local changes safely (strictly actor-isolated)
   * 6. Return unified status for UI + local sync state
   */
  async reconnectAndSync(token = null, options = {}) {
    if (this._reconnectPromise) {
      return this._reconnectPromise;
    }

    const run = async () => {
      const effectiveToken = token || this.currentSession?.token;
      const attr = this.getSessionAttribution();
      const readQueueSummary = () => {
        if (typeof this.localDatabase.getPendingSyncSummary === 'function') {
          return this.localDatabase.getPendingSyncSummary(attr.clinicId, attr.actorMemberId);
        }
        const pending =
          typeof this.localDatabase.getPendingSyncQueue === 'function'
            ? this.localDatabase.getPendingSyncQueue()
            : [];
        return {
          pendingCount: pending.length,
          rejectedCount: 0,
          hasForeignPending: false,
          pendingItems: pending,
          rejectedItems: [],
        };
      };

      if (!effectiveToken) {
        const summary = readQueueSummary();
        if (options && options.isOfflineSession) {
          try {
            const health = await this.checkHealth();
            if (health && (health.status === 'ok' || health.success)) {
              return {
                success: false,
                online: true,
                authMode: 'offline',
                isOfflineSession: true,
                reauthRequired: true,
                status: 'reauth_required',
                error: 'Reconnexion requise pour synchroniser.',
                ...summary,
              };
            }
          } catch {}
          return {
            success: false,
            online: false,
            authMode: 'offline',
            isOfflineSession: true,
            reauthRequired: false,
            status: 'offline',
            error: 'Mode hors ligne actif.',
            ...summary,
          };
        }
        return {
          success: false,
          online: false,
          reauthRequired: true,
          status: 'reauth_required',
          error: 'Session requise pour synchroniser.',
          ...summary,
        };
      }

      // Step 1: Detect online connectivity
      try {
        const health = await this.checkHealth();
        if (!health || (health.status !== 'ok' && !health.success)) {
          const summary = readQueueSummary();
          return {
            success: false,
            online: false,
            status: 'offline',
            error: health?.error || 'Serveur Supabase inaccessible.',
            ...summary,
          };
        }
      } catch (err) {
        const summary = readQueueSummary();
        return {
          success: false,
          online: false,
          isNetworkError: true,
          status: 'offline',
          error: err?.message || 'Hors ligne',
          ...summary,
        };
      }

      // Step 2: Validate existing Supabase session
      let valRes;
      try {
        valRes = await this.validateSession(effectiveToken);
      } catch (err) {
        const summary = readQueueSummary();
        return {
          success: false,
          online: !this.isConnectivityError(err),
          isNetworkError: this.isConnectivityError(err),
          status: this.isConnectivityError(err) ? 'offline' : 'reauth_required',
          error: err?.message || 'Erreur lors de la validation de session.',
          ...summary,
        };
      }

      if (!valRes || !valRes.valid) {
        const isRevoked = Boolean(valRes?.isRevoked);
        const summary = readQueueSummary();
        return {
          success: false,
          online: true,
          isRevoked,
          authExpired: !isRevoked,
          reauthRequired: true,
          status: isRevoked ? 'revoked' : 'reauth_required',
          error:
            valRes?.error ||
            (isRevoked
              ? 'Ce poste ou cette session a été révoqué.'
              : 'Session expirée. Reconnexion requise.'),
          ...summary,
        };
      }

      if (valRes.session?.user || valRes.user || valRes.clinic) {
        this._bindSession({
          token: effectiveToken,
          refreshToken: this.currentSession?.refreshToken || null,
          expiresAt: this.currentSession?.expiresAt || null,
          user: valRes.user || valRes.session?.user || this.currentSession?.user,
          clinic: valRes.clinic || valRes.session?.clinic || this.currentSession?.clinic,
        });
      }

      // Step 3: Verify device & clinic license
      if (typeof options.verifyLicenseFn === 'function') {
        try {
          const licRes = await options.verifyLicenseFn();
          if (!licRes || !licRes.valid) {
            const summary = readQueueSummary();
            return {
              success: false,
              online: !licRes?.isUnavailable,
              isRevoked: Boolean(licRes?.isRevoked),
              reauthRequired: Boolean(licRes?.isRevoked || licRes?.isOfflineGraceExpired),
              status: licRes?.isUnavailable
                ? 'offline'
                : licRes?.isRevoked
                ? 'revoked'
                : 'reauth_required',
              error: licRes?.error || 'Vérification de licence échouée.',
              ...summary,
            };
          }
        } catch (err) {
          const summary = readQueueSummary();
          return {
            success: false,
            online: !this.isConnectivityError(err),
            status: this.isConnectivityError(err) ? 'offline' : 'reauth_required',
            error: err?.message || 'Erreur de vérification de licence.',
            ...summary,
          };
        }
      }

      // Step 4: Download remote changes safely (never discard unsynced local edits)
      let remoteRes;
      try {
        remoteRes = await this.makeRequest('/data', 'GET', null, effectiveToken);
      } catch (err) {
        const summary = readQueueSummary();
        return {
          success: false,
          online: !this.isConnectivityError(err),
          isNetworkError: this.isConnectivityError(err),
          status: this.isConnectivityError(err) ? 'offline' : 'reauth_required',
          error: err?.message || 'Impossible de télécharger les données distantes.',
          ...summary,
        };
      }

      if (!remoteRes || !remoteRes.success) {
        const isRevoked = Boolean(remoteRes?.isRevoked);
        const isAuth = isRevoked || /session|révoqu|invalide|expir/i.test(String(remoteRes?.error || ''));
        const summary = readQueueSummary();
        return {
          success: false,
          online: true,
          isRevoked,
          authExpired: isAuth,
          reauthRequired: isAuth,
          status: isRevoked ? 'revoked' : isAuth ? 'reauth_required' : 'online',
          error: remoteRes?.error || 'Erreur lors du téléchargement des données.',
          ...summary,
        };
      }

      const preFlushSummary = readQueueSummary();
      const localBeforeRes = this.localDatabase.getDatabase?.();
      const localSnapshot = localBeforeRes?.success ? localBeforeRes.data : null;

      if (
        Array.isArray(remoteRes.deletedRecords) &&
        typeof this.localDatabase.purgeRecordsFromLocalDb === 'function'
      ) {
        this.localDatabase.purgeRecordsFromLocalDb(remoteRes.deletedRecords);
      }

      if (remoteRes.data) {
        const safePulled =
          preFlushSummary.pendingCount > 0 && localSnapshot
            ? this.mergeRemoteWithLocalSnapshot(
                remoteRes.data,
                localSnapshot,
                remoteRes.deletedRecords || []
              )
            : remoteRes.data;
        this.localDatabase.saveDatabase(safePulled);
        this._syncSessionUserFromDatabase(safePulled);
      }
      if (Number.isInteger(remoteRes.version)) {
        this.setCentralSyncVersion(remoteRes.version);
      }

      // Step 5: Merge & flush pending local changes safely (strictly isolated by clinicId + actorMemberId)
      let flushedCount = 0;
      let flushError = null;
      let crossEmployeeBlocked = false;
      if (preFlushSummary.pendingCount > 0) {
        const flushRes = await this.flushPendingSync(effectiveToken, {
          clinicId: attr.clinicId,
          actorMemberId: attr.actorMemberId,
        });
        flushedCount = flushRes.flushedCount || 0;
        if (flushRes.isRevoked || flushRes.authExpired) {
          const summary = readQueueSummary();
          return {
            success: false,
            online: true,
            isRevoked: Boolean(flushRes.isRevoked),
            authExpired: true,
            reauthRequired: true,
            status: flushRes.isRevoked ? 'revoked' : 'reauth_required',
            error: flushRes.error,
            flushedCount,
            ...summary,
          };
        }
        if (flushRes.isNetworkError) {
          const summary = readQueueSummary();
          return {
            success: false,
            online: false,
            isNetworkError: true,
            status: 'offline',
            error: flushRes.error,
            flushedCount,
            ...summary,
          };
        }
        if (flushRes.crossEmployeeBlocked) {
          crossEmployeeBlocked = true;
          flushError = flushRes.error;
        } else if (flushRes.error) {
          flushError = flushRes.error;
        }
      }

      // Step 6: Compute final sync status
      const finalSummary = readQueueSummary();
      const finalVersion = this.getCentralSyncVersion();
      const status = finalSummary.rejectedCount > 0
        ? 'partial_rejection'
        : crossEmployeeBlocked
        ? 'cross_employee_pending'
        : 'online';

      return {
        success: !crossEmployeeBlocked && finalSummary.rejectedCount === 0,
        online: true,
        status,
        flushedCount,
        crossEmployeeBlocked,
        error: flushError || undefined,
        version: finalVersion,
        ...finalSummary,
      };
    };

    this._reconnectPromise = run().finally(() => {
      this._reconnectPromise = null;
    });
    return this._reconnectPromise;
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

  async updateUserAccess(token, payload) {
    const effectiveToken = token || this.currentSession?.token;
    const res = await this.makeRequest(
      '/users/update-access',
      'POST',
      {
        userId: payload?.userId,
        role: payload?.role,
        customPermissions: payload?.customPermissions ?? null,
      },
      effectiveToken
    );
    if (res?.success) {
      await this.syncDown(effectiveToken).catch(() => {});
    }
    return res;
  }

  async toggleUserActive(token, userId, isActive) {
    const effectiveToken = token || this.currentSession?.token;
    const res = await this.makeRequest(
      '/users/toggle-active',
      'POST',
      { userId, isActive },
      effectiveToken
    );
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
    const res = await this.makeRequest(
      '/auth/forced-password-change',
      'POST',
      payload,
      effectiveToken
    );
    if (res.success && res.token) {
      this._bindSession({
        token: res.token,
        refreshToken: res.refreshToken,
        expiresAt: res.expiresAt,
        user: this.currentSession?.user,
        clinic: this.currentSession?.clinic,
      });
    }
    return res;
  }

  async logout(token) {
    const effectiveToken = token || this.currentSession?.token;
    await this.stopRealtimeSync();
    const res = effectiveToken
      ? await this.makeRequest('/logout', 'POST', { token: effectiveToken }, effectiveToken)
      : { success: true };
    this.currentSession = null;
    return res;
  }

  async getDevices(token) {
    return this.makeRequest('/devices', 'GET', null, token || this.currentSession?.token);
  }

  async revokeDevice(token, deviceId) {
    return this.makeRequest('/devices/revoke', 'POST', { deviceId }, token || this.currentSession?.token);
  }

  async getAuditLogs(token) {
    return this.makeRequest('/audit-logs', 'GET', null, token || this.currentSession?.token);
  }

  async checkHealth() {
    return this.makeRequest('/health', 'GET');
  }

  // ==================== PRIVATE STORAGE MEDICAL ATTACHMENTS ====================

  async uploadMedicalAttachment({ token, patientId, attachmentId, fileName, mimeType, dataUrl }) {
    const effectiveToken = token || this.currentSession?.token;
    if (!effectiveToken) {
      return { success: false, error: 'Session requise pour téléverser.' };
    }
    const signRes = await this.makeRequest(
      '/attachments/sign-upload',
      'POST',
      { patientId, attachmentId, fileName, mimeType },
      effectiveToken
    );
    if (!signRes?.success || !signRes.signedUrl || !signRes.storagePath) {
      return { success: false, error: signRes?.error || 'Impossible de préparer le stockage sécurisé.' };
    }

    const base64Part = String(dataUrl || '').replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(base64Part, 'base64');

    const uploadRes = await this._fetch(signRes.signedUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': mimeType || 'application/octet-stream',
        'x-upsert': 'true',
      },
      body: buffer,
    });

    if (!uploadRes.ok) {
      return {
        success: false,
        error: `Échec du téléversement dans Supabase Storage (HTTP ${uploadRes.status}).`,
      };
    }

    return {
      success: true,
      storageBucket: signRes.bucket || 'clinic-attachments',
      storagePath: signRes.storagePath,
    };
  }

  async getMedicalAttachmentUrl({ token, storagePath }) {
    const effectiveToken = token || this.currentSession?.token;
    if (!effectiveToken) {
      return { success: false, error: 'Session requise.' };
    }
    return this.makeRequest(
      '/attachments/sign-download',
      'POST',
      { storagePath },
      effectiveToken
    );
  }

  async deleteMedicalAttachment({ token, storagePath }) {
    const effectiveToken = token || this.currentSession?.token;
    if (!effectiveToken || !storagePath) {
      return { success: true };
    }
    return this.makeRequest(
      '/attachments/delete',
      'POST',
      { storagePath },
      effectiveToken
    );
  }

  // ==================== LOCAL-TO-SUPABASE CLINIC MIGRATION ====================

  _createPreMigrationBackup(appInstance) {
    const dbRes = this.localDatabase.getDatabase();
    if (!dbRes?.success || !dbRes.data) {
      throw new Error('Impossible de lire la base locale avant migration.');
    }

    let backupDir;
    if (appInstance && typeof appInstance.getPath === 'function') {
      backupDir = path.join(appInstance.getPath('userData'), 'pre-supabase-migration-backups');
    } else {
      const os = require('os');
      backupDir = path.join(os.tmpdir(), 'mediflow-pre-supabase-backups');
    }
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const jsonBackupPath = path.join(backupDir, `mediflow-local-backup-${stamp}.json`);
    fs.writeFileSync(jsonBackupPath, JSON.stringify(dbRes.data, null, 2), 'utf8');

    const dbInst = this.localDatabase.getDbInstance?.();
    let sqliteBackupPath = null;
    if (dbInst && typeof dbInst.name === 'string' && fs.existsSync(dbInst.name)) {
      sqliteBackupPath = path.join(backupDir, `mediflow-sqlite-backup-${stamp}.db`);
      fs.copyFileSync(dbInst.name, sqliteBackupPath);
    }

    return { backupDir, jsonBackupPath, sqliteBackupPath, databaseData: dbRes.data };
  }

  async previewLocalClinicMigration({ supabaseUrl, supabasePublishableKey, licenseKey }) {
    const centralConfig = require('./central-config.cjs');
    const normalized = centralConfig.normalizeSupabaseConfig(supabaseUrl, supabasePublishableKey);
    const dbRes = this.localDatabase.getDatabase();
    if (!dbRes?.success || !dbRes.data) {
      return { success: false, error: 'Base locale introuvable.' };
    }
    const db = dbRes.data;
    const bound = this.getLocalBoundClinic();
    const effectiveKey = String(licenseKey || bound?.licenseKey || db.settings?.licenseKey || '')
      .trim()
      .toUpperCase();

    if (!effectiveKey) {
      return { success: false, error: 'Aucune clé de licence trouvée dans cette installation locale.' };
    }

    const remotePreview = await this.makeRequest(
      '/migration/preview',
      'POST',
      { licenseKey: effectiveKey, deviceId: this.deviceId },
      null,
      normalized
    );

    if (remotePreview?.migrationAuthorizationToken) {
      this.pendingMigrationAuthorizationToken = remotePreview.migrationAuthorizationToken;
      this.pendingMigrationLicenseKey = effectiveKey;
    }

    return {
      ...remotePreview,
      licenseKey: effectiveKey,
      localSummary: {
        clinicName: bound?.clinicName || db.settings?.clinicName || 'Cabinet Médical',
        patientsCount: (db.patients || []).length,
        consultationsCount: (db.consultations || []).length,
        prescriptionsCount: (db.prescriptions || []).length,
        appointmentsCount: (db.appointments || []).length,
        attachmentsCount: (db.medicalAttachments || []).length,
        usersCount: (db.users || []).length,
      },
    };
  }

  async migrateLocalClinicToSupabase({
    supabaseUrl,
    supabasePublishableKey,
    appInstance = null,
    licenseKey,
    licenseData = null,
    adminUsername,
    adminPassword,
    deviceName = 'Poste Administrateur Principal',
    migrationAuthorizationToken = null,
  }) {
    const centralConfig = require('./central-config.cjs');
    const normalized = centralConfig.normalizeSupabaseConfig(supabaseUrl, supabasePublishableKey);

    // Step 1: Mandatory safety backup before any mutation
    const backupInfo = this._createPreMigrationBackup(appInstance);
    const localData = backupInfo.databaseData;
    const dbInst = this.localDatabase.getDbInstance?.();

    const bound = this.getLocalBoundClinic();
    const effectiveKey = String(
      licenseKey || bound?.licenseKey || localData.settings?.licenseKey || ''
    )
      .trim()
      .toUpperCase();
    if (!effectiveKey) {
      return { success: false, error: 'Clé de licence requise pour migrer vers Supabase.' };
    }

    // Step 2: Gather local user credentials (salted scrypt hashes only leave via HTTPS for first-login migration)
    let credRows = [];
    let sqlUsersById = new Map();
    if (dbInst) {
      try {
        credRows = dbInst
          .prepare(
            'SELECT user_id, username, password_hash, salt, must_change_password, created_at FROM user_credentials'
          )
          .all();
      } catch {}
      try {
        const uRows = dbInst
          .prepare('SELECT id, username, display_name, role, is_active, created_at FROM users')
          .all();
        for (const uRow of uRows) {
          if (uRow?.id) sqlUsersById.set(String(uRow.id), uRow);
        }
      } catch {}
    }

    const credByUsername = new Map();
    for (const c of credRows) {
      if (c && c.username) credByUsername.set(String(c.username).toLowerCase(), c);
    }

    const members = (localData.users || []).map((u) => {
      const cred = credByUsername.get(String(u.username || '').toLowerCase());
      const sqlU = sqlUsersById.get(String(u.id || ''));
      return {
        id: u.id,
        username: u.username,
        displayName: u.displayName || sqlU?.display_name || u.username,
        role: u.role || sqlU?.role || 'SECRETARY',
        isActive: u.isActive !== false && sqlU?.is_active !== 0,
        requiresPasswordChange: Boolean(cred?.must_change_password === 1 || u.mustChangePassword),
        legacyPasswordHash: cred?.password_hash || null,
        legacyPasswordSalt: cred?.salt || null,
        createdAt: u.createdAt || sqlU?.created_at,
      };
    });

    // Include any credential-only rows missing from users array
    for (const c of credRows) {
      const uname = String(c.username || '').toLowerCase();
      if (!members.some((m) => String(m.username).toLowerCase() === uname)) {
        const sqlU = sqlUsersById.get(String(c.user_id || ''));
        members.push({
          id: c.user_id,
          username: uname,
          displayName: sqlU?.display_name || uname,
          role: sqlU?.role || 'SECRETARY',
          isActive: sqlU?.is_active !== 0,
          requiresPasswordChange: Boolean(c.must_change_password === 1),
          legacyPasswordHash: c.password_hash || null,
          legacyPasswordSalt: c.salt || null,
          createdAt: c.created_at || sqlU?.created_at,
        });
      }
    }

    // Collect local permanent tombstones if any
    let deletedRecords = [];
    if (dbInst) {
      try {
        const archiveRows = dbInst
          .prepare("SELECT module, record_id, deleted_at FROM archive_log WHERE status = 'PERMANENTLY_DELETED'")
          .all();
        deletedRecords = archiveRows.map((r) => ({
          tableName: r.module,
          recordId: r.record_id,
          deletedAt: r.deleted_at,
        }));
      } catch {}
    }

    let resolvedMigrationToken =
      migrationAuthorizationToken ||
      (this.pendingMigrationLicenseKey === effectiveKey ? this.pendingMigrationAuthorizationToken : null);

    if (!resolvedMigrationToken) {
      const previewRes = await this.makeRequest(
        '/migration/preview',
        'POST',
        { licenseKey: effectiveKey, deviceId: this.deviceId },
        null,
        normalized
      );
      if (!previewRes?.success || !previewRes?.canMigrate || !previewRes?.migrationAuthorizationToken) {
        return {
          success: false,
          conflict: Boolean(previewRes?.conflict),
          isUnavailable: Boolean(previewRes?.isUnavailable),
          error: previewRes?.error || 'Migration non autorisée par le serveur.',
          backupPath: backupInfo.sqliteBackupPath || backupInfo.jsonBackupPath,
        };
      }
      resolvedMigrationToken = previewRes.migrationAuthorizationToken;
    }

    // Step 3: Execute atomic cloud migration RPC via Edge Function
    this.pendingMigrationAuthorizationToken = null;
    this.pendingMigrationLicenseKey = null;

    const execRes = await this.makeRequest(
      '/migration/execute',
      'POST',
      {
        licenseKey: effectiveKey,
        deviceId: this.deviceId,
        deviceName,
        adminUsername,
        adminPassword,
        migrationAuthorizationToken: resolvedMigrationToken,
        clinic: {
          clinicName: bound?.clinicName || localData.settings?.clinicName,
          doctorName: localData.settings?.doctorName,
          specialty: localData.settings?.specialty,
        },
        licenseData,
        members,
        databaseData: localData,
        deletedRecords,
      },
      null,
      normalized
    );

    if (!execRes?.success) {
      return {
        ...execRes,
        backupPath: backupInfo.sqliteBackupPath || backupInfo.jsonBackupPath,
      };
    }

    // Step 4: Upload any existing base64 imaging attachments into Supabase Private Storage cleanly
    this.supabaseUrl = normalized.supabaseUrl;
    this.supabasePublishableKey = normalized.supabasePublishableKey;
    if (!this._sdk) {
      this._sdk = createElectronSupabaseClient(
        this.supabaseUrl,
        this.supabasePublishableKey,
        this.customFetch,
        this.realtimeTransport
      );
    }

    this._bindSession({
      token: execRes.token,
      refreshToken: execRes.refreshToken,
      expiresAt: execRes.expiresAt,
      user: { username: adminUsername, role: 'ADMIN' },
      clinic: execRes.clinic,
    });

    let uploadedAttachmentsCount = 0;
    const rawAttachments = Array.isArray(localData.medicalAttachments) ? localData.medicalAttachments : [];
    const migratedAttachments = [];

    for (const att of rawAttachments) {
      if (att && att.dataUrl && String(att.dataUrl).startsWith('data:')) {
        try {
          const upRes = await this.uploadMedicalAttachment({
            token: execRes.token,
            patientId: att.patientId || 'general',
            attachmentId: att.id,
            fileName: att.originalName || att.fileName || 'image.png',
            mimeType: att.fileType || 'image/jpeg',
            dataUrl: att.dataUrl,
          });
          if (upRes.success && upRes.storagePath) {
            const { dataUrl: _removed, ...rest } = att;
            migratedAttachments.push({
              ...rest,
              storageBucket: upRes.storageBucket,
              storagePath: upRes.storagePath,
              updatedAt: new Date().toISOString(),
            });
            uploadedAttachmentsCount++;
            continue;
          }
        } catch {}
      }
      migratedAttachments.push(att);
    }

    if (uploadedAttachmentsCount > 0) {
      const updatedDb = {
        ...(execRes.databaseData || localData),
        medicalAttachments: migratedAttachments,
      };
      this.localDatabase.saveDatabase(updatedDb);
      await this.makeRequest(
        '/data/sync',
        'POST',
        { databaseData: updatedDb, baseVersion: execRes.version || 1, deletedRecords: [] },
        execRes.token,
        normalized
      );
      this.setCentralSyncVersion((execRes.version || 1) + 1);
    } else {
      this.setCentralSyncVersion(execRes.version || 1);
    }

    // Step 5: Persist local clinic record and userData Supabase config so app boots into Remote Mode seamlessly
    this.persistLocalClinicRecord(execRes.clinic, effectiveKey);
    let configPath = null;
    if (appInstance && typeof appInstance.getPath === 'function') {
      const writeRes = centralConfig.writeUserSupabaseConfig(appInstance, normalized);
      configPath = writeRes.configPath;
    }

    return {
      success: true,
      clinicId: execRes.clinicId,
      clinic: execRes.clinic,
      token: execRes.token,
      session: execRes.session,
      backupPath: backupInfo.sqliteBackupPath || backupInfo.jsonBackupPath,
      backupInfo,
      configPath,
      migratedMembersCount: execRes.migratedMembersCount || members.length,
      uploadedAttachmentsCount,
      version: this.getCentralSyncVersion(),
    };
  }
}

module.exports = {
  SupabaseSyncClient,
  createElectronSupabaseClient,
  WebSocketTransport,
};
