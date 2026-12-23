/**
 * MediFlow DZ — End-to-End One-License Multi-Device Clinic Synchronization Test
 *
 * Tests the complete lifecycle over a real HTTP CentralBackend + 3 real isolated
 * electron/database.cjs SQLite instances + 3 ClinicSyncClient instances:
 *  1. Worker API rules (/activate, /verify), offline grace vs strict denials
 *  2. Setup authorization token binding & interrupted setup resume on Computer A
 *  3. Computer B & Computer C joining the same clinic using the same license
 *  4. Restart before login on Computer B stays on employee login (never reopens setup)
 *  5. Forced password change flow on Computer C (Secretary)
 *  6. OCC 409 automatic merge/retry on concurrent writes across Computers A & B
 *  7. RBAC permanent delete enforcement & tombstone non-resurrection
 *  8. Durable SQLite pending_sync_queue offline queueing & reconnect flush
 *  9. Immediate device revocation (A revokes C) & cross-clinic conflict protection
 * 10. Sync parity check between centralBackend.cjs & central-backend-deployment/
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const {
  CentralBackend,
  startCentralBackendHttpServer,
} = require('../electron/centralBackend.cjs');
const { ClinicSyncClient } = require('../electron/clinicSyncClient.cjs');
const { getClinicOperatingMode } = require('../electron/central-config.cjs');

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string, detail?: string) {
  if (cond) {
    console.log(`  \x1b[32mPASS\x1b[0m ${label}`);
    passed++;
  } else {
    console.error(`  \x1b[31mFAIL\x1b[0m ${label}${detail ? ` -> ${detail}` : ''}`);
    failed++;
  }
}

function loadIsolatedDatabaseModule(dbPath: string) {
  const resolved = require.resolve('../electron/database.cjs');
  delete require.cache[resolved];
  const dbMod = require('../electron/database.cjs');
  dbMod.initDatabase(dbPath, null, false);
  return dbMod;
}

function buildEmptyDatabaseSnapshot(overrides: Record<string, any> = {}) {
  return {
    patients: [],
    consultations: [],
    prescriptions: [],
    medications: [],
    appointments: [],
    waitingQueue: [],
    medicalDocuments: [],
    medicalActs: [],
    billingRecords: [],
    internalMessages: [],
    users: [],
    patientMedicalHistories: [],
    patientVitalEntries: [],
    clinicalTemplates: [],
    medicalAttachments: [],
    labCatalogues: [],
    labPanels: [],
    settings: {
      clinicName: 'Clinique El-Amel',
      doctorName: 'Dr. Admin',
      specialty: 'Médecine Générale',
      orderNumber: '12345',
      phone: '0550112233',
      email: 'contact@elamel.dz',
      address: 'Alger',
      wilaya: 'Alger',
      receiptFooter: 'Merci',
      currencySymbol: 'DA',
      language: 'fr',
      soundAlertsEnabled: true,
      prescriptionPaperSize: 'A4',
      medicalDocumentPaperSize: 'A5',
      workingHours: {
        start: '08:30',
        end: '17:00',
        slotDurationMinutes: 20,
        workingDays: [0, 1, 2, 3, 4, 6],
      },
    },
    ...overrides,
  };
}

async function run() {
  console.log('\n=== MediFlow DZ — E2E One-License Multi-Device Test ===\n');
  process.env.MEDIFLOW_IS_TEST_ENV = '1';
  delete process.env.MEDIFLOW_TEST_WORKER_STATE;

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-e2e-multidevice-'));
  const centralDbPath = path.join(tmpRoot, 'central.db');
  const dbPathA = path.join(tmpRoot, 'comp-a.sqlite');
  const dbPathB = path.join(tmpRoot, 'comp-b.sqlite');
  const dbPathC = path.join(tmpRoot, 'comp-c.sqlite');

  let serverHandle = await startCentralBackendHttpServer(0, centralDbPath);
  const centralPort = serverHandle.port;
  const backendUrl = serverHandle.url;
  console.log(`Central HTTP server running at ${backendUrl}\n`);

  const dbA = loadIsolatedDatabaseModule(dbPathA);
  const dbB = loadIsolatedDatabaseModule(dbPathB);
  const dbC = loadIsolatedDatabaseModule(dbPathC);

  const clientA = new ClinicSyncClient({
    backendUrl,
    localDatabase: dbA,
    deviceId: 'DEV-COMP-A',
  });
  const clientB = new ClinicSyncClient({
    backendUrl,
    localDatabase: dbB,
    deviceId: 'DEV-COMP-B',
  });
  const clientC = new ClinicSyncClient({
    backendUrl,
    localDatabase: dbC,
    deviceId: 'DEV-COMP-C',
  });

  const LICENSE_KEY = 'MEDI-E2E-CLINIC-0001';

  try {
    // ------------------------------------------------------------------
    // 1. Worker validation rules & strict setupAuthorizationToken
    // ------------------------------------------------------------------
    console.log('[1] Worker rules, setup token binding & interrupted setup resume');

    process.env.MEDIFLOW_TEST_WORKER_STATE = 'unavailable';
    const actWhileUnavailable = await clientA.activateLicense(LICENSE_KEY, 'Poste A');
    assert(
      actWhileUnavailable.valid === false && actWhileUnavailable.isUnavailable === true,
      'New device cannot activate when Worker API is unavailable'
    );

    process.env.MEDIFLOW_TEST_WORKER_STATE = 'invalid';
    const actInvalid = await clientA.activateLicense(LICENSE_KEY, 'Poste A');
    assert(
      actInvalid.valid === false && !actInvalid.isUnavailable,
      'Explicit invalid Worker rejection blocks activation cleanly'
    );
    delete process.env.MEDIFLOW_TEST_WORKER_STATE;

    const actA1 = await clientA.activateLicense(LICENSE_KEY, 'Poste Principal');
    assert(actA1.valid === true && actA1.requiresClinicSetup === true, 'Computer A first activation requires clinic setup');
    assert(typeof actA1.setupAuthorizationToken === 'string' && actA1.setupAuthorizationToken.startsWith('sat-'), 'Computer A received setupAuthorizationToken');

    // Simulate closing app mid-setup and restarting on Computer A
    const verAInterrupted = await clientA.verifyLicense(LICENSE_KEY);
    assert(verAInterrupted.valid === true && verAInterrupted.requiresClinicSetup === true, 'Restart mid-setup on A stays in setup');
    assert(
      verAInterrupted.setupAuthorizationToken === actA1.setupAuthorizationToken,
      'Interrupted setup reuses existing active setupAuthorizationToken instead of duplicating'
    );

    const tokenCountBefore = serverHandle.backend.db
      .prepare('SELECT COUNT(*) as c FROM central_setup_authorizations WHERE license_key = ? AND used_at IS NULL')
      .get(LICENSE_KEY).c;
    assert(tokenCountBefore === 1, 'Only 1 unused setup token exists after resume', `count=${tokenCountBefore}`);

    // Strict rejection without token or wrong device
    const spoofedNoToken = await clientB.makeRequest('/clinic/setup', 'POST', {
      licenseKey: LICENSE_KEY,
      deviceId: 'DEV-COMP-B',
      clinic: { clinicName: 'Fake Clinic', doctorName: 'Fake' },
      admin: { username: 'fake', password: 'Password1234', displayName: 'Fake' },
      databaseData: buildEmptyDatabaseSnapshot(),
    });
    assert(spoofedNoToken.success === false, 'Setup rejected when setupAuthorizationToken is missing');

    const spoofedWrongDevice = await clientB.makeRequest('/clinic/setup', 'POST', {
      licenseKey: LICENSE_KEY,
      deviceId: 'DEV-COMP-B',
      setupAuthorizationToken: actA1.setupAuthorizationToken,
      clinic: { clinicName: 'Fake Clinic', doctorName: 'Fake' },
      admin: { username: 'fake', password: 'Password1234', displayName: 'Fake' },
      databaseData: buildEmptyDatabaseSnapshot(),
    });
    assert(spoofedWrongDevice.success === false, 'Setup rejected when setupAuthorizationToken belongs to another device');

    // ------------------------------------------------------------------
    // 2. Computer A completes clinic setup & creates shared staff accounts
    // ------------------------------------------------------------------
    console.log('\n[2] Computer A clinic setup & shared employee creation');

    const initialSnapshot = buildEmptyDatabaseSnapshot();
    const setupResA = await clientA.setupInitialClinic({
      licenseKey: LICENSE_KEY,
      deviceId: 'DEV-COMP-A',
      deviceName: 'Poste Administrateur',
      clinic: {
        clinicName: 'Clinique El-Amel',
        doctorName: 'Dr. Karim Admin',
        specialty: 'Médecine Générale',
      },
      admin: {
        id: 'usr-admin-1',
        username: 'admin',
        password: 'AdminPassword123!',
        displayName: 'Dr. Karim Admin',
      },
      databaseData: initialSnapshot,
    });

    assert(setupResA.success === true && Boolean(setupResA.sessionToken), 'Computer A initial setup succeeded');
    assert(clientA.getLocalBoundClinic()?.licenseKey === LICENSE_KEY, 'Computer A local SQLite bound to clinic license');
    assert(clientA.getCentralSyncVersion() === 1, 'Computer A central_sync_version initialized to 1');

    // Reusing setup token fails after completion
    const reuseRes = await clientA.makeRequest('/clinic/setup', 'POST', {
      licenseKey: LICENSE_KEY,
      deviceId: 'DEV-COMP-A',
      setupAuthorizationToken: actA1.setupAuthorizationToken,
      clinic: { clinicName: 'Replay', doctorName: 'Replay' },
      admin: { username: 'replay', password: 'Password1234!', displayName: 'Replay' },
      databaseData: initialSnapshot,
    });
    assert(reuseRes.success === false, 'Consumed setupAuthorizationToken cannot be reused');

    const tokenA = setupResA.sessionToken;

    // Create Doctor & Secretary accounts
    const createDocRes = await clientA.makeRequest(
      '/users/create',
      'POST',
      {
        user: {
          id: 'usr-doc-b',
          username: 'doctor1',
          displayName: 'Dr. Amine',
          role: 'DOCTOR',
          requiresPasswordChange: false,
        },
        password: 'DoctorPassword123!',
      },
      tokenA
    );
    assert(createDocRes.success === true, 'Admin created shared Doctor account (doctor1)');

    const createSecRes = await clientA.makeRequest(
      '/users/create',
      'POST',
      {
        user: {
          id: 'usr-sec-c',
          username: 'sec1',
          displayName: 'Mme. Sara',
          role: 'SECRETARY',
          requiresPasswordChange: true,
        },
        password: 'TempPassword123!',
      },
      tokenA
    );
    assert(createSecRes.success === true, 'Admin created Secretary account (sec1) with mustChangePassword');

    // ------------------------------------------------------------------
    // 3. Computer B joins existing clinic, restarts, Worker offline policy
    // ------------------------------------------------------------------
    console.log('\n[3] Computer B join workflow, restart detection & 24h offline grace');

    const actB = await clientB.activateLicense(LICENSE_KEY, 'Poste Docteur B');
    assert(
      actB.valid === true &&
        actB.isExistingClinic === true &&
        actB.requiresEmployeeLogin === true &&
        !actB.setupAuthorizationToken,
      'Computer B activation recognizes existing clinic and requires employee login (no setup token)'
    );
    assert(actB.clinic?.clinicName === 'Clinique El-Amel', 'Computer B receives clinic metadata (Clinique El-Amel)');

    // Restart Computer B BEFORE logging in
    const verBBeforeLogin = await clientB.verifyLicense(LICENSE_KEY);
    assert(
      verBBeforeLogin.valid === true &&
        verBBeforeLogin.isExistingClinic === true &&
        verBBeforeLogin.requiresEmployeeLogin === true &&
        verBBeforeLogin.isDeviceRegistered === false,
      'Computer B restart before employee login still requires employee login'
    );

    // Worker offline check: unauthorized B MUST NOT pass, authorized A passes within 24h
    process.env.MEDIFLOW_TEST_WORKER_STATE = 'unavailable';
    const verBOffline = await clientB.verifyLicense(LICENSE_KEY);
    assert(verBOffline.valid === false && verBOffline.isUnavailable === true, 'Unauthorized device B blocked when Worker unavailable');

    const verAOfflineWithinGrace = await clientA.verifyLicense(LICENSE_KEY, Date.now());
    assert(verAOfflineWithinGrace.valid === true && verAOfflineWithinGrace.isOfflineGrace === true, 'Authorized device A allowed within 24h offline grace');

    // Simulate A's last_verified_at older than 25h
    const old25hIso = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    serverHandle.backend.db
      .prepare('UPDATE central_devices SET last_verified_at = ?, last_activity_at = ? WHERE device_id = ?')
      .run(old25hIso, old25hIso, 'DEV-COMP-A');
    const verAOfflineExpired = await clientA.verifyLicense(LICENSE_KEY, Date.now() - 25 * 60 * 60 * 1000);
    assert(
      verAOfflineExpired.valid === false && verAOfflineExpired.isOfflineGraceExpired === true,
      'Authorized device A blocked after 24h offline grace expires'
    );
    delete process.env.MEDIFLOW_TEST_WORKER_STATE;

    // Even already-authorized device A is blocked immediately if Worker says license revoked
    process.env.MEDIFLOW_TEST_WORKER_STATE = 'revoked';
    const verARevokedByWorker = await clientA.verifyLicense(LICENSE_KEY, Date.now());
    assert(verARevokedByWorker.valid === false, 'Explicit Worker revoked status overrides offline grace');
    delete process.env.MEDIFLOW_TEST_WORKER_STATE;

    // Re-verify A normally
    await clientA.verifyLicense(LICENSE_KEY, Date.now());

    // Now Computer B authorizes as doctor1
    const authB = await clientB.authorizeDevice({
      licenseKey: LICENSE_KEY,
      username: 'doctor1',
      password: 'DoctorPassword123!',
      deviceId: 'DEV-COMP-B',
      deviceName: 'Poste Docteur B',
    });
    assert(authB.success === true && Boolean(authB.token), 'Computer B employee login succeeded');
    assert(authB.databaseData?.settings?.prescriptionPaperSize === 'A4', 'Computer B received clinic A4/A5 paper size preferences');
    assert(clientB.getLocalBoundClinic()?.licenseKey === LICENSE_KEY, 'Computer B local SQLite bound to clinic license');

    const tokenB = authB.token;

    // Check devices list on Admin includes Assigned Employee metadata
    const devicesRes = await clientA.makeRequest('/devices', 'GET', null, tokenA);
    const devBEntry = (devicesRes.devices || []).find((d: any) => d.deviceId === 'DEV-COMP-B');
    assert(
      Boolean(devBEntry && devBEntry.lastUsername === 'doctor1' && devBEntry.lastUserDisplayName === 'Dr. Amine'),
      'Connected Devices list includes Assigned Employee (lastUsername + lastUserDisplayName)'
    );

    // ------------------------------------------------------------------
    // 4. Computer C Secretary forced password change
    // ------------------------------------------------------------------
    console.log('\n[4] Computer C Secretary forced password change');

    const actC = await clientC.activateLicense(LICENSE_KEY, 'Poste Accueil C');
    assert(actC.valid === true && actC.isExistingClinic === true && actC.requiresEmployeeLogin === true, 'Computer C detects existing clinic');

    const authCInitial = await clientC.authorizeDevice({
      licenseKey: LICENSE_KEY,
      username: 'sec1',
      password: 'TempPassword123!',
      deviceId: 'DEV-COMP-C',
      deviceName: 'Poste Accueil C',
    });
    assert(authCInitial.success === true && authCInitial.mustChangePassword === true, 'Computer C login enforces mustChangePassword');

    const changePwdRes = await clientC.makeRequest(
      '/users/forced-password-change',
      'POST',
      {
        temporaryToken: authCInitial.token,
        newPassword: 'SaraNewSecurePassword123!',
      },
      authCInitial.token
    );
    assert(changePwdRes.success === true && Boolean(changePwdRes.token), 'Computer C completed forced password change');
    const tokenC = changePwdRes.token;
    clientC.currentSession = { token: tokenC, user: changePwdRes.session?.user, clinic: authCInitial.clinic };

    // ------------------------------------------------------------------
    // 5. Concurrent Sync, OCC 409 Auto-Merge/Retry, RBAC & Tombstones
    // ------------------------------------------------------------------
    console.log('\n[5] Concurrent OCC 409 auto-merge/retry, RBAC & tombstone propagation');

    const patient1 = {
      id: 'pat-e2e-1',
      reference: 'PAT-2026-0001',
      firstName: 'Yacine',
      lastName: 'Brahimi',
      birthDate: '1988-04-12',
      gender: 'M',
      phone: '0551112233',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const snapA1 = dbA.getDatabase().data;
    snapA1.patients.push(patient1);
    dbA.saveDatabase(snapA1);
    const syncA1 = await clientA.syncUpReliable(tokenA);
    assert(syncA1.success === true && syncA1.synced === true, 'Computer A synced Patient P1');

    // Computer B pulls P1 -> now B is at version 2
    await clientB.syncDown(tokenB);
    assert(dbB.getDatabase().data.patients.some((p: any) => p.id === 'pat-e2e-1'), 'Computer B received Patient P1');

    // Simulate OCC conflict: A pushes Consultation C1 (server moves to version 3) while B still has baseVersion 2
    const consultation1 = {
      id: 'cons-e2e-1',
      reference: 'CONS-2026-0001',
      patientId: 'pat-e2e-1',
      patientName: 'Yacine Brahimi',
      date: '2026-11-17',
      reason: 'Contrôle tension',
      diagnosis: 'Tension normale',
      status: 'COMPLETED',
      fee: 2000,
      billingStatus: 'PAID',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const snapA2 = dbA.getDatabase().data;
    snapA2.consultations.push(consultation1);
    dbA.saveDatabase(snapA2);
    const syncA2 = await clientA.syncUpReliable(tokenA);
    assert(syncA2.success === true && syncA2.version === syncA1.version + 1, 'Computer A advanced central version after OCC setup', `v1=${syncA1.version}, v2=${syncA2.version}`);

    // Now B edits locally (adds Patient P2) WITHOUT pulling version 3 first -> triggers 409 OCC auto-merge & retry
    const patient2 = {
      id: 'pat-e2e-2',
      reference: 'PAT-2026-0002',
      firstName: 'Meriem',
      lastName: 'Khelifi',
      birthDate: '1993-09-21',
      gender: 'F',
      phone: '0662223344',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const snapB1 = dbB.getDatabase().data;
    snapB1.patients.push(patient2);
    dbB.saveDatabase(snapB1);
    const syncBOcc = await clientB.syncUpReliable(tokenB);
    assert(syncBOcc.success === true && syncBOcc.synced === true, 'Computer B syncUpReliable handled 409 OCC conflict & retried cleanly');

    const bAfterOcc = dbB.getDatabase().data;
    assert(
      bAfterOcc.patients.some((p: any) => p.id === 'pat-e2e-1') &&
        bAfterOcc.patients.some((p: any) => p.id === 'pat-e2e-2') &&
        bAfterOcc.consultations.some((c: any) => c.id === 'cons-e2e-1'),
      'Both Patient P2 (from B) and Consultation C1 (from A) preserved after OCC merge'
    );

    // RBAC: Secretary on Computer C cannot delete medical records (consultations/prescriptions)
    const secDeleteAttempt = await clientC.deleteRecord(tokenC, 'consultations', 'cons-e2e-1');
    assert(secDeleteAttempt.success === false, 'RBAC rejects Secretary deletion of medical consultation');

    // Admin permanently deletes Patient P1 -> tombstone propagates to Computer B
    const adminDelete = await clientA.deleteRecord(tokenA, 'patients', 'pat-e2e-1');
    assert(adminDelete.success === true, 'Admin permanently deleted Patient P1 on central backend');
    dbA.purgeRecordsFromLocalDb([{ tableName: 'patients', recordId: 'pat-e2e-1' }]);

    await clientB.syncDown(tokenB);
    assert(
      !dbB.getDatabase().data.patients.some((p: any) => p.id === 'pat-e2e-1'),
      'Deleted Patient P1 purged from Computer B (no zombie resurrection)'
    );

    // ------------------------------------------------------------------
    // 6. Durable Offline Pending Sync Queue & Reconnect Flush
    // ------------------------------------------------------------------
    console.log('\n[6] Offline pending_sync_queue durability & reconnect flush');

    // Stop central server temporarily to simulate real network outage
    await serverHandle.close();

    const patient3 = {
      id: 'pat-e2e-3',
      reference: 'PAT-2026-0003',
      firstName: 'Sofiane',
      lastName: 'Benali',
      birthDate: '1980-01-15',
      gender: 'M',
      phone: '0770445566',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const snapBOffline = dbB.getDatabase().data;
    snapBOffline.patients.push(patient3);
    dbB.saveDatabase(snapBOffline);

    const offlinePushRes = await clientB.syncUpReliable(tokenB);
    assert(
      offlinePushRes.success === true && offlinePushRes.synced === false && offlinePushRes.pendingSync === true,
      'Offline save queues change into pending_sync_queue instead of losing it'
    );
    assert(dbB.getPendingSyncQueue().length === 1, 'Computer B pending_sync_queue has 1 queued item in SQLite');

    // Bring central server back up on the SAME port & central DB
    serverHandle = await startCentralBackendHttpServer(centralPort, centralDbPath);

    // Meanwhile Computer A adds Patient P4 before B reconnects
    const patient4 = {
      id: 'pat-e2e-4',
      reference: 'PAT-2026-0004',
      firstName: 'Nadia',
      lastName: 'Ziani',
      birthDate: '1991-06-05',
      gender: 'F',
      phone: '0559887766',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const snapAOnline = dbA.getDatabase().data;
    snapAOnline.patients.push(patient4);
    dbA.saveDatabase(snapAOnline);
    await clientA.syncUpReliable(tokenA);

    // Now Computer B reconnects and calls syncDown -> flushes pending_sync_queue first, then pulls P4!
    await clientB.syncDown(tokenB);
    assert(dbB.getPendingSyncQueue().length === 0, 'Computer B pending_sync_queue emptied after reconnect flush');

    await clientA.syncDown(tokenA);
    const finalPatientsA = dbA.getDatabase().data.patients.map((p: any) => p.id);
    const finalPatientsB = dbB.getDatabase().data.patients.map((p: any) => p.id);
    assert(
      finalPatientsA.includes('pat-e2e-2') &&
        finalPatientsA.includes('pat-e2e-3') &&
        finalPatientsA.includes('pat-e2e-4') &&
        !finalPatientsA.includes('pat-e2e-1'),
      'Computer A converged to P2, P3, P4 (and kept P1 deleted)'
    );
    assert(
      finalPatientsB.includes('pat-e2e-2') &&
        finalPatientsB.includes('pat-e2e-3') &&
        finalPatientsB.includes('pat-e2e-4') &&
        !finalPatientsB.includes('pat-e2e-1'),
      'Computer B converged to P2, P3, P4 (and did not resurrect P1)'
    );

    // ------------------------------------------------------------------
    // 7. Device Revocation & Cross-Clinic Conflict Protection
    // ------------------------------------------------------------------
    console.log('\n[7] Immediate device revocation & cross-clinic conflict protection');

    const revokeCRes = await clientA.makeRequest('/devices/revoke', 'POST', { deviceId: 'DEV-COMP-C' }, tokenA);
    assert(revokeCRes.success === true, 'Admin revoked Computer C');

    const valCAfterRevoke = await clientC.validateSession(tokenC);
    assert(valCAfterRevoke.valid === false && valCAfterRevoke.isRevoked === true, 'Revoked Computer C session immediately invalidated');

    const syncCAfterRevoke = await clientC.syncUpReliable(tokenC);
    assert(syncCAfterRevoke.success === false && syncCAfterRevoke.isRevoked === true, 'Revoked Computer C blocked from syncUpReliable');

    const verCAfterRevoke = await clientC.verifyLicense(LICENSE_KEY);
    assert(verCAfterRevoke.valid === false && verCAfterRevoke.isRevoked === true, 'Revoked Computer C blocked on license verify');

    // Create Clinic 2 with another computer & test cross-clinic protection on Computer B
    const dbOther = loadIsolatedDatabaseModule(path.join(tmpRoot, 'other.sqlite'));
    const clientOther = new ClinicSyncClient({ backendUrl, localDatabase: dbOther, deviceId: 'DEV-OTHER-1' });
    await clientOther.activateLicense('MEDI-OTHER-CLINIC-0002', 'Autre Poste');
    await clientOther.setupInitialClinic({
      licenseKey: 'MEDI-OTHER-CLINIC-0002',
      deviceId: 'DEV-OTHER-1',
      clinic: { clinicName: 'Autre Clinique', doctorName: 'Dr. Autre', specialty: 'Cardiologie' },
      admin: { username: 'admin2', password: 'OtherAdminPassword123!', displayName: 'Dr. Autre' },
      databaseData: buildEmptyDatabaseSnapshot(),
    });

    const crossClinicCheck = await clientB.activateLicense('MEDI-OTHER-CLINIC-0002', 'Poste Docteur B');
    assert(
      crossClinicCheck.valid === false && crossClinicCheck.isDifferentClinicConflict === true,
      'Cross-clinic conflict blocks Computer B from silently joining a different clinic over existing clinic data'
    );

    // ------------------------------------------------------------------
    // 8. Deployment Sync & Default Local Mode Config Guard
    // ------------------------------------------------------------------
    console.log('\n[8] Deployment centralBackend parity & default Local Mode config check');

    const mainBackendText = fs.readFileSync(path.resolve('electron/centralBackend.cjs'), 'utf8');
    const deployBackendText = fs.readFileSync(path.resolve('central-backend-deployment/centralBackend.cjs'), 'utf8');
    assert(
      mainBackendText === deployBackendText,
      'electron/centralBackend.cjs is byte-for-byte identical to central-backend-deployment/centralBackend.cjs'
    );

    const prevEnvUrl = process.env.MEDIFLOW_CENTRAL_BACKEND_URL;
    try {
      delete process.env.MEDIFLOW_CENTRAL_BACKEND_URL;
      const defaultCfg = getClinicOperatingMode();
      assert(
        defaultCfg.mode === 'local' &&
          defaultCfg.isRemote === false &&
          defaultCfg.provider === 'local' &&
          defaultCfg.backendUrl === null,
        'Unconfigured placeholder central-backend-config.json safely defaults to LOCAL MODE'
      );

      process.env.MEDIFLOW_CENTRAL_BACKEND_URL = serverHandle.url;
      const remoteCfg = getClinicOperatingMode();
      assert(
        remoteCfg.mode === 'remote' &&
          remoteCfg.isRemote === true &&
          remoteCfg.provider === 'express' &&
          remoteCfg.backendUrl === serverHandle.url,
        'Explicit MEDIFLOW_CENTRAL_BACKEND_URL resolves to configured Express Central Backend'
      );
    } finally {
      if (prevEnvUrl === undefined) delete process.env.MEDIFLOW_CENTRAL_BACKEND_URL;
      else process.env.MEDIFLOW_CENTRAL_BACKEND_URL = prevEnvUrl;
    }
  } finally {
    try {
      await serverHandle.close();
    } catch {}
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
