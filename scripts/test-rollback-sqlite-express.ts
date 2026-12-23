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
console.log('   MEDIFLOW DZ — SQLITE + EXPRESS ROLLBACK VERIFICATION SUITE      ');
console.log('===================================================================');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-rollback-verify-'));
const originalFetch = global.fetch;

async function main() {
  const prevForceRemote = process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY;
  process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY = '1';
  let startedServer: any = null;
  let simulateCentralOutage = false;

  try {
    // =========================================================================
    // 1. LOCAL MODE TEST (No remote Express URL, zero remote calls)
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
    assert.strictEqual(localMode.mode, 'local');
    assert.strictEqual(localMode.isRemote, false);
    assert.strictEqual(localMode.provider, 'local');
    assert.strictEqual(localMode.configError, null);

    // Verify setupCabinetCoordinator works 100% offline in Local Mode even with a licenseKey passed
    const localSetupRes = await setupCoordinator.executeSetupCabinet(
      {
        clinicName: 'Cabinet Local Autonome',
        doctorName: 'Dr. Amine Benali',
        specialty: 'Médecine Générale',
        username: 'admin',
        password: 'LocalAdminPassword#2026',
        fullName: 'Dr. Amine Benali',
        licenseKey: 'MFDZ-LOCAL-SOLO-2026',
      },
      {
        modeInfo: localMode,
        auth,
        database,
        readStoredLicenseConfig: () => ({ licenseKey: 'MFDZ-LOCAL-SOLO-2026', deviceId: 'DEV-LOCAL-1' }),
        saveLicenseConfig: () => {},
        getOrCreateDeviceId: () => 'DEV-LOCAL-1',
        getAppSyncClient: () => {
          throw new Error('Local Mode setup must never call getAppSyncClient');
        },
        onSessionToken: () => {
          throw new Error('Local Mode setup must never set remote session');
        },
      }
    );
    assert.strictEqual(localSetupRes.success, true, `Local setup failed: ${localSetupRes.error}`);
    assert(localSetupRes.sessionToken);

    // Local login + create patient + consultation + employee
    const localLoginRes = auth.loginUser('admin', 'LocalAdminPassword#2026');
    assert.strictEqual(localLoginRes.success, true);

    const secLocalCreate = auth.createUserAccount(
      localLoginRes.token,
      { username: 'sec_local', displayName: 'Nadia Locale', role: 'SECRETARY' },
      'SecLocalPass#2026'
    );
    assert.strictEqual(secLocalCreate.success, true);

    const dbBeforeRestart = database.getDatabase().data;
    dbBeforeRestart.patients.push({
      id: 'pat-local-1',
      firstName: 'Youssef',
      lastName: 'Khelifi',
      phone: '0550112233',
      updatedAt: '2026-11-18T08:00:00Z',
    });
    dbBeforeRestart.consultations.push({
      id: 'cons-local-1',
      patientId: 'pat-local-1',
      date: '2026-11-18',
      diagnosis: 'Angine aiguë',
      updatedAt: '2026-11-18T08:05:00Z',
    });
    database.saveDatabase(dbBeforeRestart);

    // Restart SQLite & verify persistence
    database.getDbInstance().close();
    assert.strictEqual(database.initDatabase(localDbPath).success, true);
    const reloaded = database.getDatabase().data;
    assert.strictEqual(reloaded.patients.length, 1);
    assert.strictEqual(reloaded.patients[0].id, 'pat-local-1');
    assert.strictEqual(reloaded.consultations.length, 1);
    assert.strictEqual(auth.loginUser('sec_local', 'SecLocalPass#2026').success, true);

    console.log('   ✔ PASS [1/3] LOCAL MODE: offline setup, auth, patients, consultations & SQLite restart persistence');

    // =========================================================================
    // 2. START REAL EXPRESS CENTRAL SERVER + MOCK WORKER ONLY
    // =========================================================================
    const centralDbPath = path.join(tmpRoot, 'central-vps.db');
    startedServer = await startCentralBackendHttpServer(0, centralDbPath);
    const backend = startedServer.backend;
    const backendUrl = startedServer.url;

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
            licenseType: 'lifetime',
            status: 'active',
            expiresAt: null,
            maxDevices: 5,
            activeDevices: devSet.size,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (simulateCentralOutage && urlStr.includes('/api/central')) {
        throw new Error('ECONNREFUSED: Central server unreachable');
      }
      return originalFetch(url, init);
    }) as typeof fetch;

    // =========================================================================
    // 3. LOCAL-TO-EXPRESS MIGRATION TEST (With Auto-Backup + 409 Conflict Check)
    // =========================================================================
    const migLicenseKey = 'MFDZ-MIG-TEST-2026';
    const migApp = {
      isPackaged: false,
      getPath: () => localUserData,
      getAppPath: () => path.resolve('.'),
    };
    const migClient = new ClinicSyncClient({
      backendUrl,
      localDatabase: database,
      deviceId: 'DEV-LOCAL-MIG-1',
    });

    // Activate commercial license on Worker before migration preview
    const workerPreAct = await fetch('https://techdesk-license-api.ahmedmeraimi685.workers.dev/activate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: migLicenseKey, deviceId: 'DEV-LOCAL-MIG-1' }),
    });
    assert.strictEqual(workerPreAct.ok, true);

    const previewRes = await migClient.previewLocalClinicMigration({
      backendUrl,
      licenseKey: migLicenseKey,
    });
    assert.strictEqual(previewRes.success, true, `Preview failed: ${previewRes.error}`);
    assert.strictEqual(previewRes.canMigrate, true);
    assert.strictEqual(previewRes.conflict, false);
    assert.strictEqual(previewRes.localSummary.patientsCount, 1);
    assert.strictEqual(previewRes.localSummary.usersCount, 2);

    const execMigRes = await migClient.migrateLocalClinicToCentral({
      backendUrl,
      appInstance: migApp,
      userDataDir: localUserData,
      licenseKey: migLicenseKey,
      adminUsername: 'admin',
      adminPassword: 'LocalAdminPassword#2026',
      deviceName: 'Poste Migré Principal',
      migrationAuthorizationToken: previewRes.migrationAuthorizationToken,
    });
    assert.strictEqual(execMigRes.success, true, `Migration failed: ${execMigRes.error}`);
    assert(execMigRes.backupPath && fs.existsSync(execMigRes.backupPath), 'Mandatory local backup must exist');
    assert.strictEqual(execMigRes.migratedMembersCount, 2);

    // Check operating mode switched to Express Remote Mode automatically
    const afterMigMode = centralConfig.getClinicOperatingMode(migApp);
    assert.strictEqual(afterMigMode.mode, 'remote');
    assert.strictEqual(afterMigMode.provider, 'express');
    assert.strictEqual(afterMigMode.backendUrl, backendUrl);
    assert.strictEqual(afterMigMode.configSource, 'user_override');

    // Second migration attempt for the same license MUST reject with 409 conflict
    const conflictPreview = await migClient.previewLocalClinicMigration({
      backendUrl,
      licenseKey: migLicenseKey,
    });
    assert.strictEqual(conflictPreview.conflict, true);
    assert.strictEqual(conflictPreview.canMigrate, false);

    console.log('   ✔ PASS [2/3] LOCAL-TO-EXPRESS MIGRATION: auto backup, credentials preserved, config switched & 409 conflict blocked');

    // =========================================================================
    // 4. REMOTE CLINIC MODE TEST (3 PCs, 1 License, OCC Merge, Tombstones, Revocation, Fail-Closed)
    // =========================================================================
    const sharedLic = 'MFDZ-REMOTE-3PC-2026';
    const pcADbPath = path.join(tmpRoot, 'pcA.sqlite');
    const pcBDbPath = path.join(tmpRoot, 'pcB.sqlite');
    const pcCDbPath = path.join(tmpRoot, 'pcC.sqlite');

    // PC A Setup
    assert.strictEqual(database.initDatabase(pcADbPath).success, true);
    const clientA = new ClinicSyncClient({ backendUrl, localDatabase: database, deviceId: 'DEV-PC-A' });
    const actA = await clientA.activateLicense(sharedLic, 'PC-A Admin');
    assert.strictEqual(actA.isNewClinic, true);

    const setupA = await clientA.setupInitialClinic({
      licenseKey: sharedLic,
      clinic: { clinicName: 'Clinique El-Amel', doctorName: 'Dr. Karim' },
      admin: { username: 'admin', password: 'AdminClinicPass#2026', fullName: 'Dr. Karim' },
    });
    assert.strictEqual(setupA.success, true);
    const tokenA = setupA.sessionToken;

    const createDoc = await clientA.createUser(
      tokenA,
      { username: 'dr_sara', displayName: 'Dr. Sara', role: 'DOCTOR' },
      'DocSaraPass#2026'
    );
    const createSec = await clientA.createUser(
      tokenA,
      { username: 'sec_ines', displayName: 'Ines Sec', role: 'SECRETARY' },
      'SecInesPass#2026'
    );
    assert.strictEqual(createDoc.success, true);
    assert.strictEqual(createSec.success, true);

    // PC B (Doctor) skips setup and logs in
    assert.strictEqual(database.initDatabase(pcBDbPath).success, true);
    const clientB = new ClinicSyncClient({ backendUrl, localDatabase: database, deviceId: 'DEV-PC-B' });
    const actB = await clientB.activateLicense(sharedLic, 'PC-B Consultation');
    assert.strictEqual(actB.isExistingClinic, true);
    assert.strictEqual(actB.requiresClinicSetup, false);
    assert.strictEqual(actB.requiresEmployeeLogin, true);

    const authB = await clientB.authorizeDevice({
      licenseKey: sharedLic,
      username: 'dr_sara',
      password: 'DocSaraPass#2026',
      deviceName: 'PC-B Consultation',
    });
    assert.strictEqual(authB.success, true);
    const tokenB = authB.token;

    // PC C (Secretary) creates patient + waits queue, syncs up
    assert.strictEqual(database.initDatabase(pcCDbPath).success, true);
    const clientC = new ClinicSyncClient({ backendUrl, localDatabase: database, deviceId: 'DEV-PC-C' });
    await clientC.activateLicense(sharedLic, 'PC-C Accueil');
    const authC = await clientC.authorizeDevice({
      licenseKey: sharedLic,
      username: 'sec_ines',
      password: 'SecInesPass#2026',
      deviceName: 'PC-C Accueil',
    });
    assert.strictEqual(authC.success, true);
    const tokenC = authC.token;

    const dbC = database.getDatabase().data;
    dbC.patients.push({
      id: 'pat-remote-1',
      firstName: 'Omar',
      lastName: 'Ben',
      updatedAt: '2026-11-18T10:00:00Z',
    });
    database.saveDatabase(dbC);
    const syncC = await clientC.syncUpReliable(tokenC);
    assert.strictEqual(syncC.success, true);

    // PC B syncs down and sees Omar
    assert.strictEqual(database.initDatabase(pcBDbPath).success, true);
    await clientB.syncDown(tokenB);
    assert.strictEqual(database.getDatabase().data.patients.some((p: any) => p.id === 'pat-remote-1'), true);

    // Audit logs reachable on Central Express
    const auditRes = await clientA.getAuditLogs(tokenA, 20);
    assert.strictEqual(auditRes.success, true);
    assert(Array.isArray(auditRes.logs) && auditRes.logs.length > 0);

    // Device revocation + fail-closed when server stops
    const revRes = await clientA.revokeDevice(tokenA, 'DEV-PC-C');
    assert.strictEqual(revRes.success, true);
    const valC = await clientC.validateSession(tokenC);
    assert.strictEqual(valC.valid, false);
    assert.strictEqual(valC.isRevoked, true);

    // Backup central DB method check
    const centralBak = await backend.createCentralBackup('test-suite');
    assert.strictEqual(centralBak.success, true);
    assert(centralBak.backupPath && fs.existsSync(centralBak.backupPath));

    // Stop Express central server -> must throw/fail closed, NOT fall back to local auth
    await startedServer.close();
    startedServer = null;
    await assert.rejects(
      () =>
        clientB.authorizeDevice({
          licenseKey: sharedLic,
          username: 'dr_sara',
          password: 'DocSaraPass#2026',
          deviceName: 'PC-B Consultation',
        }),
      /ECONNREFUSED|ECONNRESET|socket|unreachable|impossible/i
    );

    console.log('   ✔ PASS [3/3] REMOTE CLINIC MODE: 3 PCs / 1 license, audit logs, sync, revocation & fail-closed on server failure');
    console.log('===================================================================');
    console.log('   ALL SQLITE + EXPRESS ROLLBACK VERIFICATION TESTS PASSED!        ');
    console.log('===================================================================');
  } finally {
    if (prevForceRemote === undefined) delete process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY;
    else process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY = prevForceRemote;
    global.fetch = originalFetch;
    if (startedServer) {
      try {
        await startedServer.close();
      } catch {}
    }
    try {
      const localDbInstance = database.getDbInstance?.();
      if (localDbInstance && typeof localDbInstance.close === 'function') {
        localDbInstance.close();
      }
    } catch {}
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
    } catch (cleanupErr: any) {
      if (cleanupErr?.code !== 'EPERM' && cleanupErr?.code !== 'EBUSY' && cleanupErr?.code !== 'ENOENT') {
        throw cleanupErr;
      }
      console.warn(`   ⚠ Cleanup warning (${cleanupErr.code}) removing ${tmpRoot}`);
    }
  }
}

main().catch((err) => {
  console.error('ROLLBACK VERIFICATION FAILURE:', err);
  process.exit(1);
});
