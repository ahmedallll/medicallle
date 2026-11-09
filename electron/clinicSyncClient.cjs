/**
 * MediFlow DZ — Clinic Synchronization Client
 * 
 * Manages two-way coordination between an individual computer's local SQLite database
 * and the authoritative centralized clinic backend.
 */

const http = require('http');
const https = require('https');
const { URL } = require('url');

class ClinicSyncClient {
  constructor(options = {}) {
    this.backendUrl = options.backendUrl || process.env.MEDIFLOW_CENTRAL_BACKEND_URL || null;
    this.inProcessBackend = options.inProcessBackend || null;
    this.localDatabase = options.localDatabase || require('./database.cjs');
    this.currentSession = null;
    this.deviceId = options.deviceId || 'DEV-LOCAL-01';
  }

  async makeRequest(endpoint, method = 'POST', body = null, token = null) {
    if (this.inProcessBackend) {
      // In-process fast path
      switch (endpoint) {
        case '/license/activate':
          return this.inProcessBackend.activateLicense(body);
        case '/clinic/setup':
          return this.inProcessBackend.setupInitialClinic(body);
        case '/devices/authorize':
          return this.inProcessBackend.authorizeDevice(body);
        case '/data':
          return this.inProcessBackend.getClinicData(token);
        case '/data/sync':
          return this.inProcessBackend.syncClinicData(token, body?.databaseData || body, body?.deletedRecords || []);
        case '/devices':
          return this.inProcessBackend.getClinicDevices(token);
        case '/devices/revoke':
          return this.inProcessBackend.revokeDevice(token, body?.deviceId);
        case '/users/create':
          return this.inProcessBackend.createUserAccount(token, body?.user, body?.password);
        case '/users/toggle-active':
          return this.inProcessBackend.toggleUserActiveStatus(token, body?.userId, body?.isActive);
        case '/validate-session':
          return this.inProcessBackend.validateSession(token || body?.token);
        case '/health':
          return { status: 'ok', time: new Date().toISOString() };
        case '/users/delete':
          return this.inProcessBackend.deleteUserAccount(token, body?.userId);
        case '/users/change-password':
          return this.inProcessBackend.changeUserPassword(token, body);
        case '/users/admin-reset-password':
          return this.inProcessBackend.adminResetEmployeePassword(token, body);
        case '/users/forced-password-change':
          return this.inProcessBackend.completeForcedPasswordChange(body);
        case '/logout':
          return this.inProcessBackend.logoutSession(token);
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
      'Content-Length': Buffer.byteLength(postData),
      'X-Device-Id': this.deviceId,
    };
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
          res.on('data', (chunk) => { data += chunk; });
          res.on('end', () => {
            try {
              const parsed = JSON.parse(data);
              resolve(parsed);
            } catch (e) {
              resolve({ success: false, error: data || `Status ${res.statusCode}` });
            }
          });
        }
      );

      req.on('error', (err) => {
        reject(new Error(`Connexion au serveur central échouée: ${err.message}`));
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Délai d\'attente dépassé avec le serveur central.'));
      });

      if (postData) {
        req.write(postData);
      }
      req.end();
    });
  }

  async activateLicense(licenseKey, deviceName) {
    const res = await this.makeRequest('/license/activate', 'POST', {
      licenseKey,
      deviceId: this.deviceId,
      deviceName,
    });
    return res;
  }

  async setupInitialClinic(payload) {
    const res = await this.makeRequest('/clinic/setup', 'POST', {
      ...payload,
      deviceId: payload.deviceId || this.deviceId,
    });
    if (res.success && res.databaseData) {
      // Save authoritative data into this computer's local SQLite database
      this.localDatabase.saveDatabase(res.databaseData);
      this.currentSession = { token: res.sessionToken, user: res.user, clinic: res.clinic };
    }
    return res;
  }

  async authorizeDevice(credentials) {
    const res = await this.makeRequest('/devices/authorize', 'POST', {
      ...credentials,
      deviceId: credentials.deviceId || this.deviceId,
    });
    if (res.success && res.databaseData) {
      // Hydrate local database with shared clinic medical data
      this.localDatabase.saveDatabase(res.databaseData);
      this.currentSession = { token: res.token, user: res.user, clinic: res.clinic };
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
    if (!effectiveToken) throw new Error('Session requise pour synchroniser.');

    const localDbRes = this.localDatabase.getDatabase();
    if (!localDbRes.success || !localDbRes.data) {
      throw new Error('Impossible de lire la base de données locale.');
    }

    const payload = {
      databaseData: localDbRes.data,
      deletedRecords: Array.isArray(deletedRecords) ? deletedRecords : [],
    };

    const res = await this.makeRequest('/data/sync', 'POST', payload, effectiveToken);
    if (res.success) {
      if (Array.isArray(res.deletedRecords) && typeof this.localDatabase.purgeRecordsFromLocalDb === 'function') {
        this.localDatabase.purgeRecordsFromLocalDb(res.deletedRecords);
      }
      if (res.data) {
        this.localDatabase.saveDatabase(res.data);
      }
    }
    return res;
  }

  async syncDown(token) {
    const effectiveToken = token || this.currentSession?.token;
    if (!effectiveToken) throw new Error('Session requise pour synchroniser.');

    const res = await this.makeRequest('/data', 'GET', null, effectiveToken);
    if (res.success) {
      if (Array.isArray(res.deletedRecords) && typeof this.localDatabase.purgeRecordsFromLocalDb === 'function') {
        this.localDatabase.purgeRecordsFromLocalDb(res.deletedRecords);
      }
      if (res.data) {
        this.localDatabase.saveDatabase(res.data);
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
    }
    return res;
  }

  async createUser(token, user, password) {
    const res = await this.makeRequest('/users/create', 'POST', { user, password }, token || this.currentSession?.token);
    if (res.success) {
      // Pull updated data so this computer's local user table reflects the new user
      await this.syncDown(token || this.currentSession?.token);
    }
    return res;
  }

  async toggleUserActive(token, userId, isActive) {
    const res = await this.makeRequest('/users/toggle-active', 'POST', { userId, isActive }, token || this.currentSession?.token);
    if (res.success) {
      await this.syncDown(token || this.currentSession?.token);
    }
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

  async deleteUser(token, userId) {
    const res = await this.makeRequest('/users/delete', 'POST', { userId }, token || this.currentSession?.token);
    if (res.success) {
      await this.syncDown(token || this.currentSession?.token);
    }
    return res;
  }

  async changePassword(token, payload) {
    return this.makeRequest('/users/change-password', 'POST', payload, token || this.currentSession?.token);
  }

  async adminResetPassword(token, payload) {
    return this.makeRequest('/users/admin-reset-password', 'POST', payload, token || this.currentSession?.token);
  }

  async completeForcedPasswordChange(payload) {
    return this.makeRequest('/users/forced-password-change', 'POST', payload, payload.token || this.currentSession?.token);
  }

  async logout(token) {
    return this.makeRequest('/logout', 'POST', { token }, token || this.currentSession?.token);
  }
}

module.exports = {
  ClinicSyncClient,
};
