/**
 * MediFlow DZ — Realistic Multi-Device Express + SQLite + Simulated Cloudflare Worker Test
 *
 * Uses a real local HTTP simulated Cloudflare License Worker
 * (MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY=1 + MEDIFLOW_WORKER_API=http://127.0.0.1:<port>)
 * with strict device-seat tracking (NO test-mode auto-accept) alongside a real Express
 * CentralBackend HTTP server and isolated local SQLite ClinicSyncClient instances.
 */

import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { startCentralBackendHttpServer } = require('../electron/centralBackend.cjs');
const { ClinicSyncClient } = require('../electron/clinicSyncClient.cjs');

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

interface WorkerCall {
  endpoint: '/verify' | '/activate';
  licenseKey: string;
  deviceId: string;
}

interface SimulatedLicenseRecord {
  maxDevices: number;
  activatedDevices: Set<string>;
  status: 'active' | 'revoked' | 'expired' | 'suspended';
  licenseType: string;
  expiresAt: string | null;
}

function createSimulatedCloudflareWorker() {
  const licenses = new Map<string, SimulatedLicenseRecord>();
  const callLog: WorkerCall[] = [];
  let unavailable = false;
  let verifyReportsLimitWhenFull = false;

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      let body: any = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch {
        body = {};
      }

      const licenseKey = String(body.licenseKey || '').trim().toUpperCase();
      const deviceId = String(body.deviceId || '').trim();
      const endpoint = req.url === '/activate' ? '/activate' : req.url === '/verify' ? '/verify' : null;

      if (!endpoint) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ valid: false, error: 'Unknown endpoint' }));
        return;
      }

      callLog.push({ endpoint, licenseKey, deviceId });

      if (unavailable) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ valid: false, error: 'License worker temporarily unavailable' }));
        return;
      }

      const record = licenses.get(licenseKey);
      if (!record) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            valid: false,
            code: 'LICENSE_NOT_FOUND',
            error: 'License key not found',
          })
        );
        return;
      }

      if (record.status !== 'active') {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            valid: false,
            status: record.status,
            code: `LICENSE_${record.status.toUpperCase()}`,
            error: `License is ${record.status}`,
          })
        );
        return;
      }

      if (record.expiresAt && Date.now() > new Date(record.expiresAt).getTime()) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            valid: false,
            status: 'expired',
            code: 'LICENSE_EXPIRED',
            expiresAt: record.expiresAt,
            error: 'License has expired',
          })
        );
        return;
      }

      if (endpoint === '/verify') {
        if (record.activatedDevices.has(deviceId)) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              valid: true,
              licenseType: record.licenseType,
              status: record.status,
              maxDevices: record.maxDevices,
              activeDevices: record.activatedDevices.size,
              expiresAt: record.expiresAt,
            })
          );
          return;
        }

        if (verifyReportsLimitWhenFull && record.activatedDevices.size >= record.maxDevices) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              valid: false,
              code: 'DEVICE_LIMIT_REACHED',
              isDeviceLimitReached: true,
              maxDevices: record.maxDevices,
              activeDevices: record.activatedDevices.size,
              error: 'Maximum device limit reached for this license',
            })
          );
          return;
        }

        // Realistic Cloudflare Worker /verify response for an unknown device on a valid license
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            valid: false,
            code: 'DEVICE_NOT_ACTIVATED',
            error: 'Device not activated for this license',
          })
        );
        return;
      }

      // endpoint === '/activate'
      if (record.activatedDevices.has(deviceId)) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            valid: true,
            licenseType: record.licenseType,
            status: record.status,
            maxDevices: record.maxDevices,
            activeDevices: record.activatedDevices.size,
            expiresAt: record.expiresAt,
          })
        );
        return;
      }

      if (record.activatedDevices.size >= record.maxDevices) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            valid: false,
            code: 'DEVICE_LIMIT_REACHED',
            isDeviceLimitReached: true,
            maxDevices: record.maxDevices,
            activeDevices: record.activatedDevices.size,
            error: 'Maximum device limit reached for this license',
          })
        );
        return;
      }

      record.activatedDevices.add(deviceId);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          valid: true,
          licenseType: record.licenseType,
          status: record.status,
          maxDevices: record.maxDevices,
          activeDevices: record.activatedDevices.size,
          expiresAt: record.expiresAt,
        })
      );
    });
  });

  return {
    licenses,
    callLog,
    clearLog: () => {
      callLog.length = 0;
    },
    setUnavailable: (val: boolean) => {
      unavailable = val;
    },
    setVerifyReportsLimitWhenFull: (val: boolean) => {
      verifyReportsLimitWhenFull = val;
    },
    start: () =>
      new Promise<{ port: number; url: string; close: () => Promise<void> }>((resolve, reject) => {
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          const port = typeof addr === 'object' && addr ? addr.port : 0;
          resolve({
            port,
            url: `http://127.0.0.1:${port}`,
            close: () => new Promise<void>((done) => server.close(() => done())),
          });
        });
        server.on('error', reject);
      }),
  };
}

async function run() {
  console.log('\n=== MediFlow DZ — Realistic Multi-Device Worker + Express + SQLite Test ===\n');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-worker-multidevice-'));
  const centralDbPath = path.join(tmpRoot, 'central.sqlite');

  const worker = createSimulatedCloudflareWorker();
  const workerHandle = await worker.start();

  // Force real HTTP calls to our simulated Cloudflare Worker (disable test-mode auto-accept)
  const prevForce = process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY;
  const prevWorkerApi = process.env.MEDIFLOW_WORKER_API;
  process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY = '1';
  process.env.MEDIFLOW_WORKER_API = workerHandle.url;

  const LICENSE_KEY = 'MEDI-CLINIC-3SEAT-2026';
  worker.licenses.set(LICENSE_KEY, {
    maxDevices: 3,
    activatedDevices: new Set<string>(),
    status: 'active',
    licenseType: 'lifetime',
    expiresAt: null,
  });

  const centralServer = await startCentralBackendHttpServer(0, centralDbPath);
  const backendUrl = centralServer.url;

  const dbPC1 = loadIsolatedDatabaseModule(path.join(tmpRoot, 'pc1.sqlite'));
  const dbPC2 = loadIsolatedDatabaseModule(path.join(tmpRoot, 'pc2.sqlite'));
  const dbPC3 = loadIsolatedDatabaseModule(path.join(tmpRoot, 'pc3.sqlite'));
  const dbPC4 = loadIsolatedDatabaseModule(path.join(tmpRoot, 'pc4.sqlite'));
  const dbPC5 = loadIsolatedDatabaseModule(path.join(tmpRoot, 'pc5.sqlite'));

  const PC1_ID = 'TECHDESK-DZ-PC1-ADMIN';
  const PC2_ID = 'TECHDESK-DZ-PC2-SEC';
  const PC3_ID = 'TECHDESK-DZ-PC3-DOC';
  const PC4_ID = 'TECHDESK-DZ-PC4-OVERLIMIT';
  const PC5_ID = 'TECHDESK-DZ-PC5-EDGE';

  const pc1 = new ClinicSyncClient({ backendUrl, localDatabase: dbPC1, deviceId: PC1_ID });
  const pc2 = new ClinicSyncClient({ backendUrl, localDatabase: dbPC2, deviceId: PC2_ID });
  const pc3 = new ClinicSyncClient({ backendUrl, localDatabase: dbPC3, deviceId: PC3_ID });
  const pc4 = new ClinicSyncClient({ backendUrl, localDatabase: dbPC4, deviceId: PC4_ID });
  const pc5 = new ClinicSyncClient({ backendUrl, localDatabase: dbPC5, deviceId: PC5_ID });

  try {
    // -------------------------------------------------------------------------
    // 1. PC1 activates license and creates the clinic
    // -------------------------------------------------------------------------
    console.log('1. PC1 First Activation & Clinic Creation');
    worker.clearLog();
    const pc1Act = await pc1.activateLicense(LICENSE_KEY, 'PC1 Administrateur');
    assert(pc1Act.valid === true && pc1Act.isNewClinic === true, 'PC1 first activation identifies new clinic');
    assert(pc1Act.requiresClinicSetup === true && Boolean(pc1Act.setupAuthorizationToken), 'PC1 receives setup authorization token');
    assert(
      worker.callLog.length === 1 && worker.callLog[0].endpoint === '/activate' && worker.callLog[0].deviceId === PC1_ID,
      'PC1 called Worker /activate exactly once',
      JSON.stringify(worker.callLog)
    );
    assert(worker.licenses.get(LICENSE_KEY)!.activatedDevices.size === 1, 'Worker tracks 1/3 active devices');

    const setupRes = await pc1.setupInitialClinic({
      licenseKey: LICENSE_KEY,
      deviceName: 'PC1 Administrateur',
      clinic: {
        clinicName: 'Clinique El-Shifa',
        doctorName: 'Dr. Amine Mansouri',
        specialty: 'Cardiologie',
        wilaya: '16 - Alger',
      },
      admin: {
        username: 'admin',
        fullName: 'Dr. Amine Mansouri',
        password: 'AdminStrongPassword2026!',
      },
    });
    assert(setupRes.success === true && Boolean(setupRes.sessionToken), 'PC1 clinic setup succeeded');
    const clinicId = setupRes.clinic.id;

    // Create Secretary and Doctor employee accounts from PC1 (Admin)
    const createSec = await pc1.createUser(
      setupRes.sessionToken,
      { username: 'sec1', displayName: 'Samira Accueil', role: 'SECRETARY' },
      'SecretaryPass2026!'
    );
    const createDoc = await pc1.createUser(
      setupRes.sessionToken,
      { username: 'doc1', displayName: 'Dr. Karim Benali', role: 'DOCTOR' },
      'DoctorPass2026!'
    );
    assert(createSec.success === true && createDoc.success === true, 'Admin created Secretary and Doctor accounts');

    // -------------------------------------------------------------------------
    // 2. Already-registered PC1 does NOT consume another /activate
    // -------------------------------------------------------------------------
    console.log('\n2. Already-Registered PC1 Never Consumes Another Activation');
    worker.clearLog();
    const pc1ReAct = await pc1.activateLicense(LICENSE_KEY, 'PC1 Administrateur');
    assert(pc1ReAct.valid === true && pc1ReAct.isExistingClinic === true, 'PC1 re-activation succeeds against existing clinic');
    assert(pc1ReAct.isDeviceRegistered === true && pc1ReAct.isNewClinic === false, 'PC1 is marked as already registered device');
    assert(
      worker.callLog.length === 1 && worker.callLog[0].endpoint === '/verify',
      'Registered PC1 called /verify ONLY (0 /activate calls)',
      JSON.stringify(worker.callLog)
    );

    worker.clearLog();
    const pc1Verify = await pc1.verifyLicense(LICENSE_KEY);
    assert(pc1Verify.valid === true && pc1Verify.isDeviceRegistered === true, 'PC1 verifyLicense succeeds');
    assert(
      worker.callLog.length === 1 && worker.callLog[0].endpoint === '/verify',
      'PC1 verifyLicense called /verify ONLY',
      JSON.stringify(worker.callLog)
    );

    // -------------------------------------------------------------------------
    // 3. PC2 joins existing clinic with the same license
    // -------------------------------------------------------------------------
    console.log('\n3. PC2 Joins Existing Clinic (Same Commercial License)');
    worker.clearLog();
    const pc2Act = await pc2.activateLicense(LICENSE_KEY, 'PC2 Accueil');
    assert(pc2Act.valid === true && pc2Act.success === true, 'PC2 license activation succeeded', JSON.stringify(pc2Act));
    assert(pc2Act.isExistingClinic === true && pc2Act.isNewClinic === false, 'PC2 recognized existing clinic (not new clinic)');
    assert(pc2Act.requiresClinicSetup === false && !pc2Act.setupAuthorizationToken, 'PC2 does NOT prompt clinic setup or receive setup token');
    assert(pc2Act.isDeviceRegistered === false && pc2Act.requiresEmployeeLogin === true, 'PC2 returns isDeviceRegistered: false and requiresEmployeeLogin: true');
    assert(pc2Act.clinic?.id === clinicId, 'PC2 bound to PC1 clinic ID');
    assert(
      worker.callLog.length === 2 &&
        worker.callLog[0].endpoint === '/verify' &&
        worker.callLog[1].endpoint === '/activate' &&
        worker.callLog[1].deviceId === PC2_ID,
      'PC2 called /verify (unknown device) then /activate exactly once',
      JSON.stringify(worker.callLog)
    );
    assert(worker.licenses.get(LICENSE_KEY)!.activatedDevices.size === 2, 'Worker tracks 2/3 active devices');

    // Confirm PC2 is NOT yet registered in central SQLite before employee login
    const devicesBeforePc2Login = await pc1.getDevices(setupRes.sessionToken);
    assert(
      devicesBeforePc2Login.success === true &&
        !devicesBeforePc2Login.devices.some((d: any) => d.deviceId === PC2_ID),
      'PC2 is not yet registered in SQLite central_devices before employee login'
    );

    // Retrying activateLicense on PC2 before employee login MUST NOT call /activate again
    worker.clearLog();
    const pc2RetryAct = await pc2.activateLicense(LICENSE_KEY, 'PC2 Accueil');
    assert(pc2RetryAct.valid === true && pc2RetryAct.isDeviceRegistered === false && pc2RetryAct.requiresEmployeeLogin === true, 'PC2 retry before login succeeds cleanly');
    assert(
      worker.callLog.length === 1 && worker.callLog[0].endpoint === '/verify',
      'PC2 retry calls /verify ONLY and avoids duplicate /activate',
      JSON.stringify(worker.callLog)
    );

    // PC2 employee (Secretary) logs in with the exact same deviceId
    worker.clearLog();
    const pc2Auth = await pc2.authorizeDevice({
      licenseKey: LICENSE_KEY,
      username: 'sec1',
      password: 'SecretaryPass2026!',
      deviceName: 'PC2 Accueil',
    });
    assert(pc2Auth.success === true && Boolean(pc2Auth.token), 'PC2 Secretary login succeeded');
    assert(pc2Auth.user?.role === 'SECRETARY' && pc2Auth.clinic?.id === clinicId, 'PC2 received SECRETARY role and same clinic');
    assert(
      worker.callLog.length === 1 && worker.callLog[0].endpoint === '/verify' && worker.callLog[0].deviceId === PC2_ID,
      'PC2 authorizeDevice verified via /verify ONLY (0 duplicate /activate calls)',
      JSON.stringify(worker.callLog)
    );

    // Verify PC2 is now registered in SQLite central_devices
    const devicesAfterPc2Login = await pc1.getDevices(setupRes.sessionToken);
    const pc2DeviceRow = devicesAfterPc2Login.devices.find((d: any) => d.deviceId === PC2_ID);
    assert(
      Boolean(pc2DeviceRow && pc2DeviceRow.status === 'active' && pc2DeviceRow.lastUsername === 'sec1'),
      'PC2 registered in central_devices as active with sec1 user binding after employee login'
    );

    // Enforce Secretary permissions on PC2: can create patient, cannot create consultation
    const pc2DbBefore = dbPC2.getDatabase().data;
    const patientFromPc2 = {
      id: 'pat-pc2-001',
      firstName: 'Yasmine',
      lastName: 'Khelifi',
      phone: '0551234567',
      gender: 'F',
      dateOfBirth: '1992-05-14',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    dbPC2.saveDatabase({
      ...pc2DbBefore,
      patients: [...(pc2DbBefore.patients || []), patientFromPc2],
    });
    const pc2SyncPatient = await pc2.syncUpReliable(pc2Auth.token);
    assert(pc2SyncPatient.success === true && pc2SyncPatient.synced === true, 'PC2 Secretary synced new patient to central SQLite');

    // Attempt forbidden consultation creation by Secretary -> must be rejected by RBAC
    const pc2DbWithPatient = dbPC2.getDatabase().data;
    dbPC2.saveDatabase({
      ...pc2DbWithPatient,
      consultations: [
        ...(pc2DbWithPatient.consultations || []),
        {
          id: 'cons-illegal-sec',
          patientId: 'pat-pc2-001',
          date: new Date().toISOString(),
          diagnosis: 'Unauthorized Secretary Diagnosis',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    });
    const pc2IllegalSync = await pc2.syncUpReliable(pc2Auth.token);
    assert(pc2IllegalSync.success === false && pc2IllegalSync.rejected === true, 'PC2 Secretary blocked from creating clinical consultation (RBAC)');

    // -------------------------------------------------------------------------
    // 4. PC3 joins when license permits 3 devices & all 3 sync data
    // -------------------------------------------------------------------------
    console.log('\n4. PC3 Joins (3rd Permitted Seat) & All 3 Computers Sync Shared Clinic Data');
    worker.clearLog();
    const pc3Act = await pc3.activateLicense(LICENSE_KEY, 'PC3 Cabinet Docteur');
    assert(
      pc3Act.valid === true &&
        pc3Act.isExistingClinic === true &&
        pc3Act.isNewClinic === false &&
        pc3Act.isDeviceRegistered === false &&
        pc3Act.requiresEmployeeLogin === true,
      'PC3 activated on 3rd seat and routed to existing clinic employee login'
    );
    assert(
      worker.callLog.length === 2 &&
        worker.callLog[0].endpoint === '/verify' &&
        worker.callLog[1].endpoint === '/activate' &&
        worker.callLog[1].deviceId === PC3_ID,
      'PC3 called /verify then /activate once',
      JSON.stringify(worker.callLog)
    );
    assert(worker.licenses.get(LICENSE_KEY)!.activatedDevices.size === 3, 'Worker tracks 3/3 active devices');

    worker.clearLog();
    const pc3Auth = await pc3.authorizeDevice({
      licenseKey: LICENSE_KEY,
      username: 'doc1',
      password: 'DoctorPass2026!',
      deviceName: 'PC3 Cabinet Docteur',
    });
    assert(pc3Auth.success === true && pc3Auth.user?.role === 'DOCTOR' && pc3Auth.clinic?.id === clinicId, 'PC3 Doctor login succeeded and bound to same clinic');
    assert(
      worker.callLog.length === 1 && worker.callLog[0].endpoint === '/verify',
      'PC3 authorizeDevice called /verify ONLY',
      JSON.stringify(worker.callLog)
    );

    // PC3 sees PC2's patient immediately and adds a consultation
    const pc3InitialData = dbPC3.getDatabase().data;
    assert(
      pc3InitialData.patients.some((p: any) => p.id === 'pat-pc2-001'),
      'PC3 immediately received patient created on PC2'
    );
    dbPC3.saveDatabase({
      ...pc3InitialData,
      consultations: [
        ...(pc3InitialData.consultations || []),
        {
          id: 'cons-pc3-001',
          patientId: 'pat-pc2-001',
          date: new Date().toISOString(),
          diagnosis: 'Hypertension artérielle contrôlée',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    });
    const pc3SyncRes = await pc3.syncUpReliable(pc3Auth.token);
    assert(pc3SyncRes.success === true && pc3SyncRes.synced === true, 'PC3 Doctor synced consultation to central SQLite');

    // PC1 and PC2 sync down and see the same shared patient + consultation
    await pc1.syncDown(setupRes.sessionToken);
    await pc2.syncDown(pc2Auth.token);
    const pc1Data = dbPC1.getDatabase().data;
    const pc2Data = dbPC2.getDatabase().data;
    assert(
      pc1Data.patients.some((p: any) => p.id === 'pat-pc2-001') &&
        pc1Data.consultations.some((c: any) => c.id === 'cons-pc3-001'),
      'PC1 synchronized both PC2 patient and PC3 consultation'
    );
    assert(
      pc2Data.patients.some((p: any) => p.id === 'pat-pc2-001') &&
        pc2Data.consultations.some((c: any) => c.id === 'cons-pc3-001'),
      'PC2 synchronized PC3 consultation'
    );

    const allDevicesRes = await pc1.getDevices(setupRes.sessionToken);
    assert(
      allDevicesRes.devices.filter((d: any) => d.status === 'active').length === 3,
      'Central SQLite lists exactly 3 active devices (PC1, PC2, PC3)'
    );

    // -------------------------------------------------------------------------
    // 5. PC4 rejected when license device limit (3) is reached
    // -------------------------------------------------------------------------
    console.log('\n5. PC4 Rejected When License Limit (3) Is Reached');
    // 5a: Worker /verify says unknown device, then /activate returns 409 DEVICE_LIMIT_REACHED
    worker.setVerifyReportsLimitWhenFull(false);
    worker.clearLog();
    const pc4ActViaActivate = await pc4.activateLicense(LICENSE_KEY, 'PC4 Overlimit');
    assert(
      pc4ActViaActivate.valid === false &&
        pc4ActViaActivate.isDeviceLimitReached === true &&
        pc4ActViaActivate.maxDevices === 3 &&
        pc4ActViaActivate.activeDevices === 3,
      'PC4 rejected by Worker /activate HTTP 409 with isDeviceLimitReached: true (3/3)',
      JSON.stringify(pc4ActViaActivate)
    );
    assert(
      worker.callLog.length === 2 &&
        worker.callLog[0].endpoint === '/verify' &&
        worker.callLog[1].endpoint === '/activate',
      'PC4 checked /verify then attempted /activate and got rejected',
      JSON.stringify(worker.callLog)
    );

    // 5b: Worker /verify itself reports DEVICE_LIMIT_REACHED -> must NOT call /activate
    worker.setVerifyReportsLimitWhenFull(true);
    worker.clearLog();
    const pc4ActViaVerify = await pc4.activateLicense(LICENSE_KEY, 'PC4 Overlimit');
    assert(
      pc4ActViaVerify.valid === false && pc4ActViaVerify.isDeviceLimitReached === true,
      'PC4 rejected immediately when /verify reports DEVICE_LIMIT_REACHED'
    );
    assert(
      worker.callLog.length === 1 && worker.callLog[0].endpoint === '/verify',
      'PC4 did NOT call /activate when /verify already reported device limit reached',
      JSON.stringify(worker.callLog)
    );
    worker.setVerifyReportsLimitWhenFull(false);

    // 5c: PC4 attempts to bypass /license/activate by calling /devices/authorize directly
    worker.clearLog();
    const pc4Bypass = await pc4.authorizeDevice({
      licenseKey: LICENSE_KEY,
      username: 'doc1',
      password: 'DoctorPass2026!',
      deviceName: 'PC4 Bypass Attempt',
    });
    assert(pc4Bypass.success === false, 'PC4 direct authorizeDevice bypass is rejected');
    assert(
      worker.callLog.length === 1 && worker.callLog[0].endpoint === '/verify',
      'PC4 authorizeDevice checked /verify ONLY and never called /activate',
      JSON.stringify(worker.callLog)
    );
    const devicesAfterPc4 = await pc1.getDevices(setupRes.sessionToken);
    assert(
      !devicesAfterPc4.devices.some((d: any) => d.deviceId === PC4_ID),
      'PC4 was NOT inserted into SQLite central_devices'
    );

    // -------------------------------------------------------------------------
    // 6. Revoked device remains rejected and never triggers /activate
    // -------------------------------------------------------------------------
    console.log('\n6. Revoked Device Remains Rejected & Never Triggers /activate');
    const revokeRes = await pc1.revokeDevice(setupRes.sessionToken, PC2_ID);
    assert(revokeRes.success === true, 'Admin revoked PC2 successfully');

    worker.clearLog();
    const pc2RevokedAct = await pc2.activateLicense(LICENSE_KEY, 'PC2 Accueil');
    const pc2RevokedVerify = await pc2.verifyLicense(LICENSE_KEY);
    const pc2RevokedAuth = await pc2.authorizeDevice({
      licenseKey: LICENSE_KEY,
      username: 'sec1',
      password: 'SecretaryPass2026!',
      deviceName: 'PC2 Accueil',
    });
    const pc2RevokedSync = await pc2.syncDown(pc2Auth.token);
    assert(pc2RevokedAct.valid === false && pc2RevokedAct.isRevoked === true, 'Revoked PC2 rejected on activateLicense');
    assert(pc2RevokedVerify.valid === false && pc2RevokedVerify.isRevoked === true, 'Revoked PC2 rejected on verifyLicense');
    assert(pc2RevokedAuth.success === false && pc2RevokedAuth.isRevoked === true, 'Revoked PC2 rejected on authorizeDevice');
    assert(pc2RevokedSync.success === false && pc2RevokedSync.isRevoked === true, 'Revoked PC2 rejected on syncDown');
    assert(
      worker.callLog.length === 0,
      'Revoked PC2 triggered ZERO Worker calls (never /activate)',
      JSON.stringify(worker.callLog)
    );

    // -------------------------------------------------------------------------
    // 7. Worker unavailable (HTTP 503): no /activate, new PC rejected, registered PC gets 24h grace
    // -------------------------------------------------------------------------
    console.log('\n7. Worker Unavailable (503) Behavior');
    worker.setUnavailable(true);

    worker.clearLog();
    const pc5UnavailableAct = await pc5.activateLicense(LICENSE_KEY, 'PC5 New');
    assert(
      pc5UnavailableAct.valid === false && pc5UnavailableAct.isUnavailable === true,
      'New PC5 rejected with isUnavailable: true when Worker returns 503'
    );
    assert(
      worker.callLog.length === 1 && worker.callLog[0].endpoint === '/verify',
      'New PC5 did NOT call /activate when Worker was unavailable',
      JSON.stringify(worker.callLog)
    );

    worker.clearLog();
    const pc5UnavailableAuth = await pc5.authorizeDevice({
      licenseKey: LICENSE_KEY,
      username: 'doc1',
      password: 'DoctorPass2026!',
      deviceName: 'PC5 New',
    });
    assert(
      pc5UnavailableAuth.success === false && pc5UnavailableAuth.isUnavailable === true,
      'New PC5 direct authorizeDevice rejected when Worker is unavailable'
    );

    // Registered PC1 still works within 24h offline grace and never calls /activate
    worker.clearLog();
    const pc1OfflineVerify = await pc1.verifyLicense(LICENSE_KEY);
    const pc1OfflineAct = await pc1.activateLicense(LICENSE_KEY, 'PC1 Administrateur');
    assert(pc1OfflineVerify.valid === true && pc1OfflineVerify.isOfflineGrace === true, 'Registered PC1 verifyLicense allowed within 24h offline grace');
    assert(pc1OfflineAct.valid === true && pc1OfflineAct.isOfflineGrace === true && pc1OfflineAct.isDeviceRegistered === true, 'Registered PC1 activateLicense allowed within 24h offline grace');
    assert(
      worker.callLog.every((c) => c.endpoint === '/verify'),
      'Registered PC1 offline grace triggered /verify ONLY (0 /activate calls)',
      JSON.stringify(worker.callLog)
    );

    worker.setUnavailable(false);

    // -------------------------------------------------------------------------
    // 8. Suspended, revoked, and expired licenses never trigger /activate
    // -------------------------------------------------------------------------
    console.log('\n8. Suspended / Revoked / Expired Licenses Never Trigger /activate');
    const licRec = worker.licenses.get(LICENSE_KEY)!;

    for (const badStatus of ['suspended', 'revoked', 'expired'] as const) {
      licRec.status = badStatus;
      worker.clearLog();
      const res = await pc5.activateLicense(LICENSE_KEY, 'PC5 Edge');
      assert(res.valid === false, `New PC5 rejected when Worker license status is "${badStatus}"`);
      assert(
        worker.callLog.length === 1 && worker.callLog[0].endpoint === '/verify',
        `License status "${badStatus}" did NOT trigger /activate`,
        JSON.stringify(worker.callLog)
      );
    }

    // Past expiresAt while status is 'active'
    licRec.status = 'active';
    licRec.expiresAt = new Date(Date.now() - 60_000).toISOString();
    worker.clearLog();
    const expiredRes = await pc5.activateLicense(LICENSE_KEY, 'PC5 Expired');
    assert(expiredRes.valid === false, 'New PC5 rejected when license expiresAt is in the past');
    assert(
      worker.callLog.length === 1 && worker.callLog[0].endpoint === '/verify',
      'Expired license did NOT trigger /activate',
      JSON.stringify(worker.callLog)
    );

    // -------------------------------------------------------------------------
    // 9. Clinic Identity Protection (Same Clinic ID + Different License Key vs Different Clinic IDs)
    // -------------------------------------------------------------------------
    console.log('\n9. Clinic Identity Protection & PC1 Reconnection ("Ahmed Cabinet")');
    const KEY_AHMED_ORIG = 'MEDI-AHMED-ORIG-0001';
    const KEY_AHMED_NEW = 'MEDI-AHMED-NEWW-0002';
    const KEY_OTHER_CLINIC = 'MEDI-OTHER-CLN2-0003';

    worker.licenses.set(KEY_AHMED_ORIG, {
      maxDevices: 3,
      activatedDevices: new Set<string>(),
      status: 'active',
      licenseType: 'lifetime',
      expiresAt: null,
    });
    worker.licenses.set(KEY_AHMED_NEW, {
      maxDevices: 3,
      activatedDevices: new Set<string>(),
      status: 'active',
      licenseType: 'lifetime',
      expiresAt: null,
    });
    worker.licenses.set(KEY_OTHER_CLINIC, {
      maxDevices: 3,
      activatedDevices: new Set<string>(),
      status: 'active',
      licenseType: 'lifetime',
      expiresAt: null,
    });

    const dbAhmedPC1 = loadIsolatedDatabaseModule(path.join(tmpRoot, 'ahmed-pc1.sqlite'));
    const dbAhmedPC2 = loadIsolatedDatabaseModule(path.join(tmpRoot, 'ahmed-pc2.sqlite'));
    const dbOtherPC = loadIsolatedDatabaseModule(path.join(tmpRoot, 'other-pc.sqlite'));

    const AHMED_PC1_ID = 'TECHDESK-DZ-AHMED-PC1';
    const AHMED_PC2_ID = 'TECHDESK-DZ-AHMED-PC2';
    const OTHER_PC_ID = 'TECHDESK-DZ-OTHER-PC1';

    const ahmedPC1 = new ClinicSyncClient({ backendUrl, localDatabase: dbAhmedPC1, deviceId: AHMED_PC1_ID });
    const ahmedPC2 = new ClinicSyncClient({ backendUrl, localDatabase: dbAhmedPC2, deviceId: AHMED_PC2_ID });
    const otherPC = new ClinicSyncClient({ backendUrl, localDatabase: dbOtherPC, deviceId: OTHER_PC_ID });

    // Setup "Ahmed Cabinet" on PC1 with KEY_AHMED_ORIG
    const ahmedInitAct = await ahmedPC1.activateLicense(KEY_AHMED_ORIG, 'PC1 Ahmed');
    assert(ahmedInitAct.valid === true && ahmedInitAct.isNewClinic === true, 'Ahmed PC1 initial activation succeeded');
    const ahmedSetup = await ahmedPC1.setupInitialClinic({
      licenseKey: KEY_AHMED_ORIG,
      deviceName: 'PC1 Ahmed',
      clinic: {
        clinicName: 'Ahmed Cabinet',
        doctorName: 'Dr. Ahmed',
        specialty: 'Médecine Générale',
      },
      admin: {
        username: 'ahmed',
        fullName: 'Dr. Ahmed',
        password: 'AhmedStrongPassword2026!',
      },
    });
    assert(ahmedSetup.success === true, 'Ahmed Cabinet created on PC1');
    const ahmedClinicId = ahmedSetup.clinic.id;

    // Create a patient in "Ahmed Cabinet" on PC1 and sync up
    const ahmedDb0 = dbAhmedPC1.getDatabase().data;
    dbAhmedPC1.saveDatabase({
      ...ahmedDb0,
      patients: [
        {
          id: 'pat-ahmed-001',
          firstName: 'Mohamed',
          lastName: 'Brahimi',
          phone: '0550778899',
          gender: 'M',
          dateOfBirth: '1988-03-10',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    });
    const ahmedSync1 = await ahmedPC1.syncUpReliable(ahmedSetup.sessionToken);
    assert(ahmedSync1.success === true && ahmedSync1.synced === true, 'Ahmed PC1 patient synced to central SQLite');

    const boundBeforeSwitch = ahmedPC1.getLocalBoundClinic();
    assert(
      boundBeforeSwitch !== null &&
        boundBeforeSwitch.id === ahmedClinicId &&
        boundBeforeSwitch.licenseKey === KEY_AHMED_ORIG &&
        boundBeforeSwitch.clinicName === 'Ahmed Cabinet',
      'getLocalBoundClinic() returns clinic id, licenseKey, and clinicName',
      JSON.stringify(boundBeforeSwitch)
    );

    // Setup an unrelated Clinic B ("Clinique Sud") under KEY_OTHER_CLINIC
    await otherPC.activateLicense(KEY_OTHER_CLINIC, 'Other PC');
    const otherSetup = await otherPC.setupInitialClinic({
      licenseKey: KEY_OTHER_CLINIC,
      deviceName: 'Other PC',
      clinic: {
        clinicName: 'Clinique Sud',
        doctorName: 'Dr. Nadia',
        specialty: 'Pédiatrie',
      },
      admin: {
        username: 'nadia',
        fullName: 'Dr. Nadia',
        password: 'NadiaStrongPassword2026!',
      },
    });
    assert(otherSetup.success === true && otherSetup.clinic.id !== ahmedClinicId, 'Separate Clinic B created with different clinic ID');
    const otherDb0 = dbOtherPC.getDatabase().data;
    dbOtherPC.saveDatabase({
      ...otherDb0,
      patients: [
        {
          id: 'pat-clinic-b-999',
          firstName: 'Intrus',
          lastName: 'ClinicB',
          phone: '0660000000',
          gender: 'F',
          dateOfBirth: '1995-01-01',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    });
    await otherPC.syncUpReliable(otherSetup.sessionToken);

    // Rotate/change the license key of "Ahmed Cabinet" on the Express central backend (same clinic ID!)
    centralServer.backend.db
      .prepare('UPDATE central_clinics SET license_key = ? WHERE id = ?')
      .run(KEY_AHMED_NEW, ahmedClinicId);

    // PC1 activates the new license key belonging to the SAME clinic ID
    const ahmedReAct = await ahmedPC1.activateLicense(KEY_AHMED_NEW, 'PC1 Ahmed');
    assert(
      ahmedReAct.valid === true &&
        ahmedReAct.isExistingClinic === true &&
        ahmedReAct.clinic?.id === ahmedClinicId &&
        !ahmedReAct.isDifferentClinicConflict,
      'Same clinic ID + different license key is accepted during activateLicense on original PC1',
      JSON.stringify(ahmedReAct)
    );
    assert(
      ahmedPC1.getLocalBoundClinic()?.licenseKey === KEY_AHMED_ORIG,
      'Local clinic licenseKey is NOT updated before successful server authorization'
    );

    // PC1 reconnects via authorizeDevice using the new license key
    const ahmedReAuth = await ahmedPC1.authorizeDevice({
      licenseKey: KEY_AHMED_NEW,
      username: 'ahmed',
      password: 'AhmedStrongPassword2026!',
      deviceName: 'PC1 Ahmed',
    });
    assert(
      ahmedReAuth.success === true && ahmedReAuth.clinic?.id === ahmedClinicId,
      'Same clinic ID + different license key is accepted during authorizeDevice and PC1 reconnects',
      JSON.stringify(ahmedReAuth)
    );
    const boundAfterAuth = ahmedPC1.getLocalBoundClinic();
    assert(
      boundAfterAuth?.id === ahmedClinicId && boundAfterAuth?.licenseKey === KEY_AHMED_NEW,
      'Local clinic license association updated cleanly to KEY_AHMED_NEW only after server authorization',
      JSON.stringify(boundAfterAuth)
    );
    assert(
      dbAhmedPC1.getDatabase().data.patients.some((p: any) => p.id === 'pat-ahmed-001'),
      'Original PC1 patient data preserved after reconnecting with new license key'
    );

    // PC2 joins the same clinic ("Ahmed Cabinet") under KEY_AHMED_NEW
    const ahmedPc2Act = await ahmedPC2.activateLicense(KEY_AHMED_NEW, 'PC2 Ahmed Accueil');
    assert(
      ahmedPc2Act.valid === true && ahmedPc2Act.isExistingClinic === true && ahmedPc2Act.clinic?.id === ahmedClinicId,
      'PC2 joins same Ahmed Cabinet clinic under KEY_AHMED_NEW'
    );
    const ahmedPc2Auth = await ahmedPC2.authorizeDevice({
      licenseKey: KEY_AHMED_NEW,
      username: 'ahmed',
      password: 'AhmedStrongPassword2026!',
      deviceName: 'PC2 Ahmed Accueil',
    });
    assert(
      ahmedPc2Auth.success === true &&
        ahmedPc2Auth.clinic?.id === ahmedClinicId &&
        dbAhmedPC2.getDatabase().data.patients.some((p: any) => p.id === 'pat-ahmed-001'),
      'PC2 authorized into same clinic and received Ahmed Cabinet patient data'
    );

    // Different clinic IDs MUST be rejected on both activateLicense and authorizeDevice, protecting PC1 data
    const diffClinicAct = await ahmedPC1.activateLicense(KEY_OTHER_CLINIC, 'PC1 Ahmed');
    assert(
      diffClinicAct.valid === false && diffClinicAct.isDifferentClinicConflict === true,
      'Different clinic ID is rejected on activateLicense with isDifferentClinicConflict: true',
      JSON.stringify(diffClinicAct)
    );

    const diffClinicAuth = await ahmedPC1.authorizeDevice({
      licenseKey: KEY_OTHER_CLINIC,
      username: 'nadia',
      password: 'NadiaStrongPassword2026!',
      deviceName: 'PC1 Ahmed',
    });
    assert(
      diffClinicAuth.success === false && diffClinicAuth.isDifferentClinicConflict === true,
      'Different clinic ID is rejected on authorizeDevice with isDifferentClinicConflict: true',
      JSON.stringify(diffClinicAuth)
    );

    const ahmedPatientsAfterConflict = dbAhmedPC1.getDatabase().data.patients;
    assert(
      ahmedPatientsAfterConflict.some((p: any) => p.id === 'pat-ahmed-001') &&
        !ahmedPatientsAfterConflict.some((p: any) => p.id === 'pat-clinic-b-999') &&
        ahmedPC1.getLocalBoundClinic()?.id === ahmedClinicId &&
        ahmedPC1.getLocalBoundClinic()?.licenseKey === KEY_AHMED_NEW,
      'Existing PC1 clinic record and patient data are never overwritten by another clinic'
    );

    // Fail safely when central backend does not return a reliable clinic ID
    const failSafeClient = new ClinicSyncClient({ backendUrl, localDatabase: dbAhmedPC1, deviceId: AHMED_PC1_ID });
    (failSafeClient as any).makeRequest = async (endpoint: string) => {
      if (endpoint === '/license/activate') {
        return {
          success: true,
          valid: true,
          isExistingClinic: true,
          clinic: { clinicName: 'Ahmed Cabinet' }, // Missing clinic.id!
        };
      }
      if (endpoint === '/devices/authorize') {
        return {
          success: true,
          token: 'sess_cen_unreliable',
          clinic: { clinicName: 'Ahmed Cabinet', id: '' }, // Empty/unreliable clinic.id!
          databaseData: { ...dbOtherPC.getDatabase().data },
          version: 99,
        };
      }
      return { success: true };
    };

    const missingIdAct = await failSafeClient.activateLicense(KEY_AHMED_NEW, 'PC1 Ahmed');
    assert(
      missingIdAct.valid === false && missingIdAct.isDifferentClinicConflict === true,
      'Missing remote clinic ID fails safely on activateLicense'
    );
    const missingIdAuth = await failSafeClient.authorizeDevice({
      licenseKey: KEY_AHMED_NEW,
      username: 'ahmed',
      password: 'AhmedStrongPassword2026!',
      deviceName: 'PC1 Ahmed',
    });
    assert(
      missingIdAuth.success === false && missingIdAuth.isDifferentClinicConflict === true,
      'Missing remote clinic ID fails safely on authorizeDevice'
    );
    assert(
      dbAhmedPC1.getDatabase().data.patients.some((p: any) => p.id === 'pat-ahmed-001') &&
        !dbAhmedPC1.getDatabase().data.patients.some((p: any) => p.id === 'pat-clinic-b-999'),
      'Unreliable remote clinic ID never overwrites existing local patient data'
    );

    // -------------------------------------------------------------------------
    // 10. Parity check between electron/centralBackend.cjs & central-backend-deployment/
    // -------------------------------------------------------------------------
    console.log('\n10. Central Backend Deployment Parity Check');
    const mainBackendCode = fs.readFileSync(path.resolve('electron/centralBackend.cjs'), 'utf8');
    const deployBackendCode = fs.readFileSync(
      path.resolve('central-backend-deployment/centralBackend.cjs'),
      'utf8'
    );
    assert(
      mainBackendCode === deployBackendCode,
      'electron/centralBackend.cjs and central-backend-deployment/centralBackend.cjs are byte-for-byte identical'
    );
  } finally {
    if (prevForce === undefined) delete process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY;
    else process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY = prevForce;

    if (prevWorkerApi === undefined) delete process.env.MEDIFLOW_WORKER_API;
    else process.env.MEDIFLOW_WORKER_API = prevWorkerApi;

    try {
      await centralServer.close();
    } catch {}
    try {
      await workerHandle.close();
    } catch {}
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  }

  console.log(`\n========================================`);
  console.log(`Passed: ${passed} | Failed: ${failed}`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Unhandled test error:', err);
  process.exit(1);
});
