import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import {
  callWorkerActivate,
  callWorkerVerify,
  evaluateDeviceOfflineGrace,
} from '../supabase/functions/_shared/licenseWorker.ts';

const require = createRequire(import.meta.url);

let passed = 0;
let failed = 0;

function check(condition: boolean, msg: string) {
  if (condition) {
    console.log(`   \x1b[32m✔ PASS\x1b[0m ${msg}`);
    passed++;
  } else {
    console.error(`   \x1b[31m✘ FAIL\x1b[0m ${msg}`);
    failed++;
  }
}

interface MockWorkerEntry {
  valid: boolean;
  licenseType: string;
  edition: string;
  status: string;
  expiresAt: string | null;
  maxDevices?: number;
  error?: string;
}

async function run() {
  console.log('===================================================================');
  console.log('   MEDIFLOW DZ — EXPIRED TRIAL ENFORCEMENT REGRESSION SUITE        ');
  console.log('===================================================================');

  // 1. Parity guard
  const mainBackend = fs.readFileSync(path.resolve('electron/centralBackend.cjs'), 'utf8');
  const deployBackend = fs.readFileSync(path.resolve('central-backend-deployment/centralBackend.cjs'), 'utf8');
  check(
    mainBackend === deployBackend,
    'electron/centralBackend.cjs matches central-backend-deployment/centralBackend.cjs byte-for-byte'
  );

  // 2. Dynamic Mock Cloudflare Worker HTTP Server
  const futureExpiry = new Date(Date.now() + 7 * 86400 * 1000).toISOString();
  const pastExpiry = new Date(Date.now() - 60 * 1000).toISOString();
  const futureYear = new Date(Date.now() + 365 * 86400 * 1000).toISOString();

  let workerMode: 'normal' | 'stale_valid_expired' | 'unavailable' = 'normal';
  const licenses = new Map<string, MockWorkerEntry>([
    [
      'MEDI-TRIAL-NEWLAND-01',
      {
        valid: true,
        licenseType: 'trial',
        edition: 'MULTI_USER',
        status: 'active',
        expiresAt: futureExpiry,
        maxDevices: 3,
      },
    ],
    [
      'MEDI-RENEWED-SUB-02',
      {
        valid: true,
        licenseType: 'subscription',
        edition: 'MULTI_USER',
        status: 'active',
        expiresAt: futureYear,
        maxDevices: 3,
      },
    ],
  ]);

  const workerServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      if (workerMode === 'unavailable') {
        res.statusCode = 503;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Worker unavailable' }));
        return;
      }

      const body = raw ? JSON.parse(raw) : {};
      const key = String(body.licenseKey || '').trim().toUpperCase();
      const entry = licenses.get(key);

      res.setHeader('Content-Type', 'application/json');
      if (!entry) {
        res.statusCode = 404;
        res.end(JSON.stringify({ valid: false, error: 'Clé introuvable' }));
        return;
      }

      if (workerMode === 'stale_valid_expired') {
        // Simulate buggy/cached worker returning valid:true despite past expiresAt
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            valid: true,
            licenseType: 'trial',
            edition: entry.edition,
            status: 'active',
            expiresAt: pastExpiry,
            maxDevices: entry.maxDevices,
          })
        );
        return;
      }

      res.statusCode = 200;
      res.end(
        JSON.stringify({
          valid: entry.valid,
          licenseType: entry.licenseType,
          edition: entry.edition,
          status: entry.status,
          expiresAt: entry.expiresAt,
          maxDevices: entry.maxDevices,
          error: entry.error,
        })
      );
    });
  });

  await new Promise<void>((resolve) => workerServer.listen(0, '127.0.0.1', resolve));
  const workerPort = (workerServer.address() as any).port;
  const workerUrl = `http://127.0.0.1:${workerPort}`;

  const prevForce = process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY;
  const prevWorkerApi = process.env.MEDIFLOW_WORKER_API;
  const prevLegacyWorker = process.env.WORKER_LICENSE_API;

  process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY = '1';
  process.env.MEDIFLOW_WORKER_API = workerUrl;
  process.env.WORKER_LICENSE_API = workerUrl;

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-expired-trial-'));
  const deployDbPath = path.join(tmpRoot, 'deploy-central.db');
  const { startCentralBackendHttpServer } = require('../central-backend-deployment/centralBackend.cjs');
  const server = await startCentralBackendHttpServer(0, deployDbPath);

  try {
    const TRIAL_KEY = 'MEDI-TRIAL-NEWLAND-01';
    const RENEW_KEY = 'MEDI-RENEWED-SUB-02';
    const DEVICE_1 = 'DEV-NEWLAND-PC1';

    // Phase 1: Activate valid 7-day trial and setup Cabinet New Land
    const act1 = await fetch(`${server.url}/license/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: TRIAL_KEY, deviceId: DEVICE_1, deviceName: 'PC Accueil' }),
    }).then((r) => r.json());
    check(act1.valid === true && act1.isNewClinic === true, 'Phase 1a: Initial active trial activates cleanly');

    const setupRes = await fetch(`${server.url}/clinic/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: TRIAL_KEY,
        deviceId: DEVICE_1,
        deviceName: 'PC Accueil',
        setupAuthorizationToken: act1.setupAuthorizationToken,
        clinic: { clinicName: 'Cabinet New Land', doctorName: 'Dr Ahmed Meraimi', specialty: 'Médecine Générale' },
        admin: { username: 'dr_ahmed', fullName: 'Dr Ahmed', password: 'StrongPassword2026!' },
        databaseData: {
          patients: [{ id: 'pat-newland-1', firstName: 'Karim', lastName: 'Boudiaf' }],
          consultations: [],
          settings: { clinicName: 'Cabinet New Land' },
        },
      }),
    }).then((r) => r.json());
    check(
      setupRes.success === true && Boolean(setupRes.sessionToken),
      'Phase 1b: Cabinet New Land setup completed with admin session'
    );

    const activeToken = setupRes.sessionToken;
    const validSessionBefore = await fetch(`${server.url}/validate-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
      body: JSON.stringify({}),
    }).then((r) => r.json());
    check(validSessionBefore.valid === true, 'Phase 1c: Session is valid while trial is active');

    // Phase 2: Trial expires on Worker
    licenses.set(TRIAL_KEY, {
      valid: false,
      licenseType: 'trial',
      edition: 'MULTI_USER',
      status: 'expired',
      expiresAt: pastExpiry,
      error: "Votre période d'essai a expiré.",
    });

    const verifyExpired = await fetch(`${server.url}/license/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: TRIAL_KEY, deviceId: DEVICE_1 }),
    }).then((r) => r.json());
    check(verifyExpired.valid === false, 'Phase 2a: /license/verify immediately rejects expired trial');

    const sessionAfterExpiry = await fetch(`${server.url}/validate-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
      body: JSON.stringify({}),
    }).then((r) => r.json());
    check(
      sessionAfterExpiry.valid === false,
      'Phase 2b: Active session immediately invalidated when trial expires'
    );

    const loginAfterExpiry = await fetch(`${server.url}/devices/authorize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: TRIAL_KEY,
        deviceId: DEVICE_1,
        username: 'dr_ahmed',
        password: 'StrongPassword2026!',
      }),
    }).then((r) => r.json());
    check(loginAfterExpiry.success === false, 'Phase 2c: Employee login rejected when trial has expired');

    // Phase 3: Even if Worker returns stale valid:true with past expiresAt, backend MUST still reject
    workerMode = 'stale_valid_expired';
    const staleVerify = await fetch(`${server.url}/license/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: TRIAL_KEY, deviceId: DEVICE_1 }),
    }).then((r) => r.json());
    check(
      staleVerify.valid === false,
      'Phase 3a: centralBackend rejects trial with past expiresAt even if Worker returns valid:true'
    );

    // Also verify Supabase licenseWorker.ts rejects stale valid:true with past expiresAt
    const supaWorkerStale = await callWorkerVerify(TRIAL_KEY, DEVICE_1);
    check(
      supaWorkerStale.valid === false && supaWorkerStale.status === 'expired',
      'Phase 3b: supabase callWorkerVerify rejects trial with past expiresAt even if Worker returns valid:true'
    );
    const supaActivateStale = await callWorkerActivate(TRIAL_KEY, DEVICE_1);
    check(
      supaActivateStale.valid === false && supaActivateStale.status === 'expired',
      'Phase 3c: supabase callWorkerActivate rejects trial with past expiresAt even if Worker returns valid:true'
    );

    // Phase 4: Worker goes offline after trial expired -> offline grace MUST NOT allow access!
    workerMode = 'unavailable';
    const offlineExpiredVerify = await fetch(`${server.url}/license/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: TRIAL_KEY, deviceId: DEVICE_1 }),
    }).then((r) => r.json());
    check(
      offlineExpiredVerify.valid === false && offlineExpiredVerify.isOfflineGrace !== true,
      'Phase 4a: Offline grace NEVER rescues an expired trial in centralBackend'
    );

    const supaOfflineGrace = evaluateDeviceOfflineGrace(
      { last_verified_at: new Date(Date.now() - 60 * 1000).toISOString() },
      pastExpiry
    );
    check(
      supaOfflineGrace.allowed === false,
      'Phase 4b: supabase evaluateDeviceOfflineGrace denies offline grace for expired trial'
    );

    // Phase 5: Renew trial license on Worker -> /license/verify unlocks clinic & preserves data
    workerMode = 'normal';
    licenses.set(TRIAL_KEY, {
      valid: true,
      licenseType: 'subscription',
      edition: 'MULTI_USER',
      status: 'active',
      expiresAt: futureYear,
      maxDevices: 3,
    });

    const renewVerify = await fetch(`${server.url}/license/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: TRIAL_KEY, deviceId: DEVICE_1 }),
    }).then((r) => r.json());
    check(renewVerify.valid === true, 'Phase 5a: Renewed subscription license verifies cleanly');

    const renewAuth = await fetch(`${server.url}/devices/authorize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: TRIAL_KEY,
        deviceId: DEVICE_1,
        username: 'dr_ahmed',
        password: 'StrongPassword2026!',
        deviceName: 'PC Accueil',
      }),
    }).then((r) => r.json());
    check(
      renewAuth.success === true && Boolean(renewAuth.token),
      'Phase 5b: Re-authorizing device after license renewal succeeds'
    );

    const syncPull = await fetch(`${server.url}/data`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${renewAuth.token}` },
    }).then((r) => r.json());
    check(
      syncPull.success === true &&
        Array.isArray(syncPull.data?.patients) &&
        syncPull.data.patients.some((p: any) => p.id === 'pat-newland-1'),
      'Phase 5c: Existing clinic patients (Cabinet New Land) preserved after license renewal'
    );
  } finally {
    if (prevForce === undefined) delete process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY;
    else process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY = prevForce;

    if (prevWorkerApi === undefined) delete process.env.MEDIFLOW_WORKER_API;
    else process.env.MEDIFLOW_WORKER_API = prevWorkerApi;

    if (prevLegacyWorker === undefined) delete process.env.WORKER_LICENSE_API;
    else process.env.WORKER_LICENSE_API = prevLegacyWorker;

    await server.close();
    await new Promise<void>((res) => workerServer.close(() => res()));
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  console.log('\n===================================================================');
  console.log(`   EXPIRED TRIAL ENFORCEMENT SUITE: ${passed} passed, ${failed} failed`);
  console.log('===================================================================');
  assert.strictEqual(failed, 0, `${failed} assertions failed`);
}

run().catch((err) => {
  console.error('Fatal error in test-expired-trial-enforcement:', err);
  process.exit(1);
});
