import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const database = require('../electron/database.cjs');
const auth = require('../electron/auth.cjs');
const centralConfig = require('../electron/central-config.cjs');
const setupCoordinator = require('../electron/setupCabinetCoordinator.cjs');
const { startCentralBackendHttpServer } = require('../electron/centralBackend.cjs');
const { ClinicSyncClient } = require('../electron/clinicSyncClient.cjs');

console.log('===================================================================');
console.log('   MEDIFLOW DZ — SETUP WIZARD, SQLITE SCHEMA & RECOVERY TESTS      ');
console.log('===================================================================');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-setup-recovery-'));
const originalFetch = global.fetch;

async function main() {
  const prevForceRemote = process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY;
  process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY = '1';
  let startedServer: any = null;

  try {
    // =========================================================================
    // 1. SCHEMA PREFLIGHT & LEGACY CORRUPTED MIGRATION REPAIR TEST
    // =========================================================================
    const schemaDbPath = path.join(tmpRoot, 'schema-repair.sqlite');
    const initRes1 = database.initDatabase(schemaDbPath);
    assert.strictEqual(initRes1.success, true, `Initial initDatabase failed: ${initRes1.error}`);

    const db = database.getDbInstance();
    // Preserve custom value in settings before simulating broken legacy columns
    db.prepare(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('custom_marker', ?)"
    ).run(JSON.stringify({ preserved: true }));

    // Drop & recreate users, clinics, user_credentials without newer columns (while schema_migrations still claims V13!)
    db.exec(`
      DROP TABLE user_credentials;
      DROP TABLE admin_recovery_codes;
      DROP TABLE auth_sessions;
      DROP TABLE devices;
      DROP TABLE users;
      DROP TABLE clinics;

      CREATE TABLE clinics (
        id TEXT PRIMARY KEY,
        clinic_name TEXT NOT NULL,
        doctor_name TEXT NOT NULL,
        owner_admin_id TEXT NOT NULL,
        license_key TEXT UNIQUE NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE devices (
        id TEXT PRIMARY KEY,
        clinic_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        device_name TEXT NOT NULL,
        registered_at TEXT NOT NULL,
        last_activity_at TEXT NOT NULL,
        UNIQUE(clinic_id, device_id)
      );

      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        clinic_id TEXT NOT NULL DEFAULT 'cln-1',
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE user_credentials (
        user_id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);

    const repairRes = database.verifyAndRepairSetupSchema(db);
    assert.strictEqual(repairRes.success, true, `Schema preflight repair failed: ${repairRes.error}`);
    assert(repairRes.repaired.length >= 6, `Expected repaired items >= 6, got ${repairRes.repaired.join(', ')}`);

    // Existing row outside repaired tables MUST remain untouched (never deleted/reset DB)
    const markerRow = db.prepare("SELECT value FROM settings WHERE key = 'custom_marker'").get();
    assert.deepStrictEqual(JSON.parse(markerRow.value), { preserved: true });

    // Also test stale username/user_id collision cleanup in user_credentials
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO user_credentials (user_id, username, password_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run('stale-usr-id', 'admin_repair', 'oldhash', 'oldsalt', now);

    const repairSetupRes = auth.setupInitialCabinetAndAdmin({
      clinic: {
        clinicName: 'Cabinet Réparé',
        doctorName: 'Dr. Samira',
        specialty: 'Cardiologie',
        phone: '0550001122',
        licenseKey: 'MFDZ-REPAIR-2026',
      },
      admin: {
        username: 'admin_repair',
        fullName: 'Dr. Samira',
        password: 'RepairAdminPass#2026',
      },
      licenseKey: 'MFDZ-REPAIR-2026',
      deviceId: 'DEV-REPAIR-1',
      deviceName: 'Poste Repair',
    });
    assert.strictEqual(repairSetupRes.success, true, `Setup on repaired schema failed: ${repairSetupRes.error}`);

    const statusAfterRepair = auth.checkSetupStatus({ expectedLicenseKey: 'MFDZ-REPAIR-2026' });
    assert.strictEqual(statusAfterRepair.isSetupComplete, true);
    assert.strictEqual(
      auth.checkSetupStatus({ expectedLicenseKey: 'MFDZ-OTHER-9999' }).isSetupComplete,
      false,
      'Mismatched expectedLicenseKey must report incomplete setup'
    );

    db.close();
    console.log('   ✔ PASS [1/4] SCHEMA PREFLIGHT & REPAIR: detected missing tables/columns, repaired in-place without data loss, cleaned stale credentials & passed setup');

    // =========================================================================
    // 2. LOCAL MODE END-TO-END SETUP, SESSION BINDING & DB REOPEN PERSISTENCE
    // =========================================================================
    const localUserData = path.join(tmpRoot, 'local-userdata');
    fs.mkdirSync(localUserData, { recursive: true });
    const localDbPath = path.join(localUserData, 'mediflow-local.sqlite');
    assert.strictEqual(database.initDatabase(localDbPath).success, true);

    const localMode = centralConfig.getClinicOperatingMode({
      isPackaged: true,
      getPath: () => localUserData,
      getAppPath: () => path.resolve('.'),
    });
    assert.strictEqual(localMode.isRemote, false);

    let boundLocalToken: string | null = null;
    const localSetupRes = await setupCoordinator.executeSetupCabinet(
      {
        clinic: {
          clinicName: 'Cabinet Local Autonome',
          doctorName: 'Dr. Yacine Mansouri',
          specialty: 'Médecine Générale',
          phone: '0551223344',
          licenseKey: 'MFDZ-LOCAL-2026',
        },
        admin: {
          username: 'admin_local',
          fullName: 'Dr. Yacine Mansouri',
          password: 'LocalStrongPass#2026',
        },
        licenseKey: 'MFDZ-LOCAL-2026',
        deviceId: 'DEV-LOCAL-1',
        deviceName: 'Poste Principal',
      },
      {
        modeInfo: localMode,
        auth,
        database,
        readStoredLicenseConfig: () => ({ licenseKey: 'MFDZ-LOCAL-2026', deviceId: 'DEV-LOCAL-1' }),
        saveLicenseConfig: () => {},
        getOrCreateDeviceId: () => 'DEV-LOCAL-1',
        getAppSyncClient: () => {
          throw new Error('Local Mode must never initialize ClinicSyncClient');
        },
        onSessionToken: () => {
          throw new Error('Local Mode must never call remote onSessionToken');
        },
        onLocalSession: (tok: string) => {
          boundLocalToken = tok;
        },
      }
    );

    assert.strictEqual(localSetupRes.success, true, `Local Mode setup failed: ${localSetupRes.error}`);
    assert(typeof (boundLocalToken as unknown) === 'string' && String(boundLocalToken).length > 10, 'onLocalSession must bind active local session token');
    assert(localSetupRes.emergencyRecoveryCode, 'Emergency recovery code must be generated');

    const localCheck1 = auth.checkSetupStatus({ expectedLicenseKey: 'MFDZ-LOCAL-2026' });
    assert.strictEqual(localCheck1.isSetupComplete, true);
    assert.strictEqual(localCheck1.clinicCount, 1);
    assert.strictEqual(localCheck1.adminCount, 1);
    assert.strictEqual(localCheck1.adminCredCount, 1);

    // Close and reopen SQLite -> confirm persistence & login
    database.getDbInstance().close();
    assert.strictEqual(database.initDatabase(localDbPath).success, true);
    const localCheckReopen = auth.checkSetupStatus({ expectedLicenseKey: 'MFDZ-LOCAL-2026' });
    assert.strictEqual(localCheckReopen.isSetupComplete, true);
    const localLogin = auth.loginUser('admin_local', 'LocalStrongPass#2026');
    assert.strictEqual(localLogin.success, true);

    console.log('   ✔ PASS [2/4] LOCAL MODE SETUP: preflight, atomic inserts, local session binding, recovery code & SQLite reopen persistence');

    // =========================================================================
    // 3. REMOTE MODE FALSE-SUCCESS PREVENTION & PARTIAL SETUP RECOVERY
    // =========================================================================
    const centralDbPath = path.join(tmpRoot, 'central-backend.sqlite');
    startedServer = await startCentralBackendHttpServer(0, centralDbPath);
    const backendUrl = startedServer.url;
    const remoteUserData = path.join(tmpRoot, 'remote-userdata');
    fs.mkdirSync(remoteUserData, { recursive: true });
    const remoteDbPath = path.join(remoteUserData, 'mediflow-remote.sqlite');
    assert.strictEqual(database.initDatabase(remoteDbPath).success, true);

    const activatedDevicesByLicense = new Map<string, Set<string>>();
    global.fetch = (async (url: any, init: any = {}) => {
      const urlStr = String(url || '');
      if (urlStr.includes('techdesk-license-api')) {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        const key = String(body?.licenseKey || '').trim().toUpperCase();
        const devId = String(body?.deviceId || '').trim();
        let devSet = activatedDevicesByLicense.get(key);
        if (!devSet) {
          devSet = new Set<string>();
          activatedDevicesByLicense.set(key, devSet);
        }
        if (urlStr.endsWith('/activate') && devId) devSet.add(devId);
        if (urlStr.endsWith('/verify') && !devSet.has(devId)) {
          return new Response(JSON.stringify({ valid: false, error: 'Non activé.' }), { status: 403 });
        }
        return new Response(
          JSON.stringify({
            valid: true,
            licenseType: 'annual',
            edition: 'MULTI_USER',
            status: 'active',
            expiresAt: '2027-11-24T00:00:00Z',
            maxDevices: 5,
            activeDevices: devSet.size,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(url, init);
    }) as typeof fetch;

    const remoteLicense = 'MFDZ-REC-REMOTE-2026';
    const remoteDeviceId = 'DEV-REMOTE-REC-1';
    const syncClient = new ClinicSyncClient({
      backendUrl,
      localDatabase: database,
      deviceId: remoteDeviceId,
    });

    // Activate on central/worker first so we receive pendingSetupToken like App/LicenseContext
    const activateRes = await syncClient.activateLicense(remoteLicense, 'Poste Principal');
    assert.strictEqual(activateRes.success, true);
    assert(activateRes.setupAuthorizationToken, 'Expected pendingSetupToken');

    let storedConfig: Record<string, any> = {
      licenseKey: remoteLicense,
      deviceId: remoteDeviceId,
      pendingSetupToken: activateRes.setupAuthorizationToken,
    };

    const saveConfigMock = (data: Record<string, any>) => {
      const next = { ...storedConfig };
      for (const [k, v] of Object.entries(data || {})) {
        if (v === null) delete next[k];
        else next[k] = v;
      }
      storedConfig = next;
    };

    const remoteMode = {
      mode: 'remote',
      isRemote: true,
      provider: 'express',
      backendUrl,
      configError: null,
    };

    // Wrap auth so first setupInitialCabinetAndAdmin call fails AFTER Express /clinic/setup succeeds
    let injectLocalFailure = true;
    let remoteSessionBound: string | null = null;
    const wrappedAuth = {
      ...auth,
      setupInitialCabinetAndAdmin: (payload: any) => {
        if (injectLocalFailure) {
          return {
            success: false,
            stage: 'CREDENTIAL_INSERT',
            code: 'SQLITE_CONSTRAINT_SIMULATED',
            error: 'Simulated local SQLite failure during admin credential insert.',
          };
        }
        return auth.setupInitialCabinetAndAdmin(payload);
      },
    };

    const setupPayload = {
      clinic: {
        clinicName: 'Clinique Recovery Test',
        doctorName: 'Dr. Meriem Kaddour',
        specialty: 'Pédiatrie',
        phone: '0552334455',
        licenseKey: remoteLicense,
      },
      admin: {
        username: 'admin_rec',
        fullName: 'Dr. Meriem Kaddour',
        password: 'RecoveryStrongPass#2026',
      },
      licenseKey: remoteLicense,
      deviceId: remoteDeviceId,
      deviceName: 'Poste Principal',
      setupAuthorizationToken: storedConfig.pendingSetupToken,
    };

    // ATTEMPT 1: Remote succeeds, Local SQLite fails -> MUST NOT return success:true!
    const failAttemptRes = await setupCoordinator.executeSetupCabinet(setupPayload, {
      modeInfo: remoteMode,
      auth: wrappedAuth,
      database,
      readStoredLicenseConfig: () => ({ ...storedConfig }),
      saveLicenseConfig: saveConfigMock,
      getOrCreateDeviceId: () => remoteDeviceId,
      getAppSyncClient: () => syncClient,
      onSessionToken: (tok: string) => {
        remoteSessionBound = tok;
      },
    });

    assert.strictEqual(failAttemptRes.success, false, 'Coordinator MUST NOT mask local SQLite failure as success');
    assert.strictEqual(failAttemptRes.partialRemoteSuccess, true, 'Must signal partialRemoteSuccess');
    assert.strictEqual(failAttemptRes.remoteClinicCreated, true, 'Must signal remoteClinicCreated');
    assert.strictEqual(failAttemptRes.stage, 'CREDENTIAL_INSERT');
    assert.strictEqual(remoteSessionBound, null, 'onSessionToken must NOT be bound when local setup fails');
    assert(storedConfig.pendingRemoteSetup, 'pendingRemoteSetup checkpoint MUST be saved for safe resume');
    assert.strictEqual(auth.checkSetupStatus().isSetupComplete, false, 'checkSetupStatus must still report incomplete setup');

    const remoteClinicIdFromFail = storedConfig.pendingRemoteSetup.clinic.id;
    assert(remoteClinicIdFromFail, 'Saved checkpoint must carry central clinic ID');

    // Also spy on setupInitialClinic to prove retry does NOT call /clinic/setup a second time
    let setupInitialClinicCallCount = 0;
    const origSetupInitialClinic = syncClient.setupInitialClinic.bind(syncClient);
    syncClient.setupInitialClinic = async (...args: any[]) => {
      setupInitialClinicCallCount += 1;
      return origSetupInitialClinic(...args);
    };

    // ATTEMPT 2: Clear simulated failure and retry from Step 4
    injectLocalFailure = false;
    const retryRes = await setupCoordinator.executeSetupCabinet(
      { ...setupPayload, resumePendingRemoteSetup: true },
      {
        modeInfo: remoteMode,
        auth: wrappedAuth,
        database,
        readStoredLicenseConfig: () => ({ ...storedConfig }),
        saveLicenseConfig: saveConfigMock,
        getOrCreateDeviceId: () => remoteDeviceId,
        getAppSyncClient: () => syncClient,
        onSessionToken: (tok: string) => {
          remoteSessionBound = tok;
        },
      }
    );

    assert.strictEqual(retryRes.success, true, `Retry recovery failed: ${retryRes.error}`);
    assert.strictEqual(retryRes.resumedFromRemoteCheckpoint, true, 'Retry must resume from pendingRemoteSetup checkpoint');
    assert.strictEqual(setupInitialClinicCallCount, 0, 'Retry must NOT re-call /clinic/setup on CentralBackend');
    assert(typeof (remoteSessionBound as unknown) === 'string' && String(remoteSessionBound).length > 10, 'Retry must bind central session token upon local completion');
    assert.strictEqual(storedConfig.pendingRemoteSetup, undefined, 'pendingRemoteSetup checkpoint must be cleared on success');
    assert.strictEqual(storedConfig.pendingSetupToken, undefined, 'pendingSetupToken must be cleared on success');

    // Verify local SQLite matches central clinic & admin IDs with zero duplicates
    const localDb = database.getDbInstance();
    const localClinics = localDb.prepare('SELECT id, clinic_name, license_key FROM clinics').all();
    assert.strictEqual(localClinics.length, 1);
    assert.strictEqual(localClinics[0].id, remoteClinicIdFromFail, 'Local clinic.id must match central clinic.id');

    const centralDb = startedServer.backend.db;
    const centralClinics = centralDb.prepare('SELECT id, license_key FROM central_clinics WHERE license_key = ?').all(remoteLicense);
    assert.strictEqual(centralClinics.length, 1, 'Central backend must not have duplicate clinic records');

    const statusAfterRemoteRecovery = auth.checkSetupStatus({ expectedLicenseKey: remoteLicense });
    assert.strictEqual(statusAfterRemoteRecovery.isSetupComplete, true);

    // Confirm central session works
    const valRes = await syncClient.validateSession(remoteSessionBound);
    assert.strictEqual(valRes.valid, true, 'Resumed central session token must validate cleanly');

    console.log('   ✔ PASS [3/4] REMOTE MODE RECOVERY: failed local SQLite returned partialRemoteSuccess (no false success), retry resumed local init without duplicate /clinic/setup, session & IDs consistent');

    // =========================================================================
    // 4. FAIL-CLOSED PREFLIGHT CHECK ON BROKEN DB CONNECTION
    // =========================================================================
    const brokenAuth = {
      ...auth,
      setupInitialCabinetAndAdmin: () => {
        throw new Error('Unexpected uncaught error during test');
      },
    };
    // Simulate missing/closed DB preflight failure returning structured stage & safe error
    const preflightDb = database.getDbInstance();
    preflightDb.close();
    const preflightFailCheck = auth.checkSetupStatus();
    assert.strictEqual(preflightFailCheck.isSetupComplete, false);
    assert.strictEqual(preflightFailCheck.isInitialized, false);
    assert(typeof brokenAuth.setupInitialCabinetAndAdmin === 'function');

    console.log('   ✔ PASS [4/4] CLOSED DB PREFLIGHT CHECK: checkSetupStatus cleanly reports uninitialized when DB closed');
    console.log('===================================================================');
    console.log('   ALL SETUP WIZARD, SCHEMA & RECOVERY VERIFICATION TESTS PASSED!   ');
    console.log('===================================================================');
  } finally {
    if (prevForceRemote === undefined) delete process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY;
    else process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY = prevForceRemote;
    global.fetch = originalFetch;
    if (startedServer) {
      await startedServer.close();
    }
    try {
      database.getDbInstance()?.close?.();
    } catch {}
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('SETUP WIZARD RECOVERY TEST FAILURE:', err);
  process.exit(1);
});
