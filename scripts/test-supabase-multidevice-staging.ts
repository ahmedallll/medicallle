/**
 * MediFlow DZ — Real Deployed Supabase Multi-Device Staging Integration Test
 *
 * SCOPE:
 *  - Executes against an ACTUAL deployed Supabase staging project (clinic-public + clinic-api)
 *    and the real commercial Cloudflare License Worker, using the real `SupabaseSyncClient`
 *    and isolated local `electron/database.cjs` SQLite databases + persistent Device IDs.
 *  - NEVER uses in-memory Supabase mocks or Express CentralBackend.
 *  - NEVER embeds or accepts any service_role / secret key.
 *  - Requires explicit staging environment variables:
 *      MEDIFLOW_STAGING_SUPABASE_URL
 *      MEDIFLOW_STAGING_SUPABASE_PUBLISHABLE_KEY
 *      MEDIFLOW_STAGING_LICENSE_KEY            (fresh disposable commercial test license key)
 *    Optional:
 *      MEDIFLOW_STAGING_EXPIRED_LICENSE_KEY    (expired commercial test license key for Worker expiration check)
 *
 *  If the required staging environment variables are missing or placeholders, this script
 *  reports a clear SKIPPED status rather than a fake PASS.
 */

import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const centralConfig = require('../electron/central-config.cjs');
const {
  SupabaseSyncClient,
  WebSocketTransport,
} = require('../electron/supabaseSyncClient.cjs');

console.log('===================================================================');
console.log('   MEDIFLOW DZ — REAL DEPLOYED SUPABASE STAGING MULTI-DEVICE TEST  ');
console.log('===================================================================');

const rawUrl = String(process.env.MEDIFLOW_STAGING_SUPABASE_URL || '').trim();
const rawPubKey = String(
  process.env.MEDIFLOW_STAGING_SUPABASE_PUBLISHABLE_KEY || ''
).trim();
const rawLicenseKey = String(process.env.MEDIFLOW_STAGING_LICENSE_KEY || '')
  .trim()
  .toUpperCase();
const rawExpiredLicenseKey = String(
  process.env.MEDIFLOW_STAGING_EXPIRED_LICENSE_KEY || ''
)
  .trim()
  .toUpperCase();

const missingVars: string[] = [];
if (!rawUrl || centralConfig.isPlaceholderUrl(rawUrl)) {
  missingVars.push('MEDIFLOW_STAGING_SUPABASE_URL');
}
if (!rawPubKey || centralConfig.isPlaceholderSupabaseKey(rawPubKey)) {
  missingVars.push('MEDIFLOW_STAGING_SUPABASE_PUBLISHABLE_KEY');
}
if (!rawLicenseKey || /^\[?INSERT/i.test(rawLicenseKey) || /^YOUR[-_]/i.test(rawLicenseKey)) {
  missingVars.push('MEDIFLOW_STAGING_LICENSE_KEY');
}

if (missingVars.length > 0) {
  console.log('');
  console.log('   ○ SKIPPED — Real deployed Supabase staging test was not executed.');
  console.log(`   Missing required staging environment variable(s): ${missingVars.join(', ')}`);
  console.log('   Configure a dedicated Supabase staging project and disposable commercial test license:');
  console.log('     export MEDIFLOW_STAGING_SUPABASE_URL="https://<staging-project-ref>.supabase.co"');
  console.log('     export MEDIFLOW_STAGING_SUPABASE_PUBLISHABLE_KEY="sb_publishable_..."');
  console.log('     export MEDIFLOW_STAGING_LICENSE_KEY="MFDZ-STAGING-..."');
  console.log('     export MEDIFLOW_STAGING_EXPIRED_LICENSE_KEY="MFDZ-EXPIRED-..."  # optional');
  console.log('     npm run test:supabase-multidevice');
  console.log('===================================================================');
  process.exit(0);
}

if (centralConfig.isForbiddenSecretKey(rawPubKey)) {
  console.error(
    '   ✘ FAIL SECURITY VIOLATION: MEDIFLOW_STAGING_SUPABASE_PUBLISHABLE_KEY must NEVER be a service_role or secret key.'
  );
  process.exit(1);
}

const normalizedStaging = centralConfig.normalizeSupabaseConfig(rawUrl, rawPubKey);

function createIsolatedPcEnvironment(baseDir: string, pcTag: string) {
  const userDataDir = path.join(baseDir, pcTag, 'userData');
  fs.mkdirSync(userDataDir, { recursive: true });
  const dbPath = path.join(userDataDir, 'mediflow.db');

  const resolvedDbPath = require.resolve('../electron/database.cjs');
  delete require.cache[resolvedDbPath];
  const localDatabase = require('../electron/database.cjs');
  const initRes = localDatabase.initDatabase(dbPath, null, false);
  if (!initRes?.success) {
    throw new Error(`Failed to initialize isolated SQLite DB for ${pcTag}: ${initRes?.error}`);
  }

  const mockAppInstance = {
    isPackaged: true,
    getPath: (name: string) => {
      if (name === 'userData') return userDataDir;
      return userDataDir;
    },
  };

  return {
    pcTag,
    userDataDir,
    dbPath,
    localDatabase,
    mockAppInstance,
    createClient() {
      return new SupabaseSyncClient({
        supabaseUrl: normalizedStaging.supabaseUrl,
        supabasePublishableKey: normalizedStaging.supabasePublishableKey,
        localDatabase,
        appInstance: mockAppInstance,
        realtimeTransport: WebSocketTransport,
      });
    },
  };
}

async function run() {
  const runId = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-staging-mdev-'));
  const clientsToStop: any[] = [];

  try {
    const pc1Env = createIsolatedPcEnvironment(tmpBase, 'pc1-admin');
    const pc2Env = createIsolatedPcEnvironment(tmpBase, 'pc2-secretary');
    const pc3Env = createIsolatedPcEnvironment(tmpBase, 'pc3-doctor');

    const pc1 = pc1Env.createClient();
    const pc2 = pc2Env.createClient();
    const pc3 = pc3Env.createClient();
    clientsToStop.push(pc1, pc2, pc3);

    // Verify independent persistent device IDs were generated and persisted on disk
    assert.notStrictEqual(pc1.deviceId, pc2.deviceId);
    assert.notStrictEqual(pc1.deviceId, pc3.deviceId);
    assert.notStrictEqual(pc2.deviceId, pc3.deviceId);
    assert(fs.existsSync(path.join(pc1Env.userDataDir, 'license-config.json')));
    assert(fs.existsSync(path.join(pc2Env.userDataDir, 'license-config.json')));
    assert(fs.existsSync(path.join(pc3Env.userDataDir, 'license-config.json')));
    console.log(
      `   ✔ PASS [1/12] Isolated SQLite DBs & persistent Device IDs initialized (${pc1Env.dbPath !== pc2Env.dbPath && pc2Env.dbPath !== pc3Env.dbPath})`
    );

    // Safety check: confirm staging URL health & confirm license key is NOT bound to an existing clinic
    const health = await pc1.checkHealth();
    assert.strictEqual(health?.status, 'ok', 'Staging clinic-public /health must respond ok');

    const preClinicInfo = await pc1.getClinicInfo(rawLicenseKey);
    assert.strictEqual(preClinicInfo?.success, true, 'clinic-public /clinic/info must succeed');
    if (preClinicInfo?.clinic) {
      throw new Error(
        `Safety guard aborted: MEDIFLOW_STAGING_LICENSE_KEY is already bound to existing clinic "${preClinicInfo.clinic.clinicName}" (${preClinicInfo.clinic.id}). Supply a fresh disposable staging commercial license key so existing clinics are never touched.`
      );
    }

    // 2. First clinic activation (PC1)
    const pc1Act = await pc1.activateLicense(rawLicenseKey, 'Staging PC1 Admin');
    assert.strictEqual(pc1Act?.valid, true, `PC1 /license/activate failed: ${pc1Act?.error}`);
    assert.strictEqual(pc1Act?.isNewClinic, true, 'Disposable staging key must resolve as a new clinic');
    assert.strictEqual(pc1Act?.requiresClinicSetup, true);
    assert(pc1Act?.setupAuthorizationToken, 'PC1 activation must return setupAuthorizationToken');
    console.log('   ✔ PASS [2/12] First clinic activation against real staging clinic-public + Worker');

    // 3. Initial ADMIN creation (PC1)
    const adminUsername = `stg_admin_${runId.slice(-6)}`;
    const adminPassword = `StgAdmin#${runId.slice(-6)}!`;
    const setupRes = await pc1.setupInitialClinic({
      licenseKey: rawLicenseKey,
      clinic: {
        clinicName: `MediFlow Staging Disposable Clinic ${runId}`,
        doctorName: 'Dr. Staging Admin',
        specialty: 'Médecine Générale',
        phone: '0550102030',
        address: 'Alger Staging',
        wilaya: 'Alger',
      },
      admin: {
        username: adminUsername,
        displayName: 'Dr. Staging Admin',
        password: adminPassword,
      },
      deviceName: 'Staging PC1 Admin',
    });
    assert.strictEqual(setupRes?.success, true, `Initial clinic setup failed: ${setupRes?.error}`);
    assert(setupRes?.sessionToken, 'setupInitialClinic must return sessionToken');
    assert(setupRes?.clinic?.id, 'setupInitialClinic must return clinic.id');
    const centralClinicId = setupRes.clinic.id;
    const adminToken = setupRes.sessionToken;
    console.log(`   ✔ PASS [3/12] Initial ADMIN & disposable clinic created (clinicId=${centralClinicId})`);

    // 4. Employee creation (SECRETARY + DOCTOR via real clinic-api)
    const secUsername = `stg_sec_${runId.slice(-6)}`;
    const secPassword = `StgSec#${runId.slice(-6)}!`;
    const docUsername = `stg_doc_${runId.slice(-6)}`;
    const docPassword = `StgDoc#${runId.slice(-6)}!`;

    const secCreateRes = await pc1.createUser(
      adminToken,
      {
        username: secUsername,
        displayName: 'Secrétaire Staging',
        role: 'SECRETARY',
        requiresPasswordChange: false,
      },
      secPassword
    );
    assert.strictEqual(secCreateRes?.success, true, `Secretary creation failed: ${secCreateRes?.error}`);
    const secretaryId = secCreateRes.user.id;

    const docCreateRes = await pc1.createUser(
      adminToken,
      {
        username: docUsername,
        displayName: 'Dr. Collaborateur Staging',
        role: 'DOCTOR',
        requiresPasswordChange: false,
      },
      docPassword
    );
    assert.strictEqual(docCreateRes?.success, true, `Doctor creation failed: ${docCreateRes?.error}`);

    // Verify case-insensitive duplicate username rejection
    const dupCaseRes = await pc1.createUser(
      adminToken,
      {
        username: secUsername.toUpperCase(),
        displayName: 'Duplicate Case Check',
        role: 'SECRETARY',
      },
      secPassword
    );
    assert.strictEqual(dupCaseRes?.success, false, 'Case-insensitive duplicate username must be rejected');

    // Verify owner admin cannot be deleted
    const adminUserId = setupRes.user.id;
    const ownerDelAttempt = await pc1.deleteUser(adminToken, adminUserId);
    assert.strictEqual(ownerDelAttempt?.success, false, 'Owner admin deletion must be rejected');
    console.log('   ✔ PASS [4/12] SECRETARY & DOCTOR created + duplicate-username & owner-protection verified');

    // 5. PC2 existing-clinic activation + SECRETARY login
    const pc2Act = await pc2.activateLicense(rawLicenseKey, 'Staging PC2 Secretaire');
    assert.strictEqual(pc2Act?.valid, true, `PC2 /license/activate failed: ${pc2Act?.error}`);
    assert.strictEqual(pc2Act?.isExistingClinic, true);
    assert.strictEqual(pc2Act?.isNewClinic, false);
    assert.strictEqual(pc2Act?.requiresClinicSetup, false);
    assert.strictEqual(pc2Act?.requiresEmployeeLogin, true);
    assert.strictEqual(pc2Act?.isDeviceRegistered, false);

    const pc2Login = await pc2.authorizeDevice({
      licenseKey: rawLicenseKey,
      username: secUsername,
      password: secPassword,
      deviceName: 'Staging PC2 Secretaire',
    });
    assert.strictEqual(pc2Login?.success, true, `PC2 SECRETARY login failed: ${pc2Login?.error}`);
    assert.strictEqual(pc2Login?.user?.role, 'SECRETARY');
    assert.strictEqual(pc2Login?.clinic?.id, centralClinicId);
    const secToken = pc2Login.token;
    console.log('   ✔ PASS [5/12] PC2 existing-clinic activation & SECRETARY login succeeded');

    // 6. PC3 existing-clinic activation + DOCTOR login
    const pc3Act = await pc3.activateLicense(rawLicenseKey, 'Staging PC3 Medecin');
    assert.strictEqual(pc3Act?.valid, true, `PC3 /license/activate failed: ${pc3Act?.error}`);
    assert.strictEqual(pc3Act?.isExistingClinic, true);
    assert.strictEqual(pc3Act?.requiresEmployeeLogin, true);
    assert.strictEqual(pc3Act?.isDeviceRegistered, false);

    const pc3Login = await pc3.authorizeDevice({
      licenseKey: rawLicenseKey,
      username: docUsername,
      password: docPassword,
      deviceName: 'Staging PC3 Medecin',
    });
    assert.strictEqual(pc3Login?.success, true, `PC3 DOCTOR login failed: ${pc3Login?.error}`);
    assert.strictEqual(pc3Login?.user?.role, 'DOCTOR');
    assert.strictEqual(pc3Login?.clinic?.id, centralClinicId);
    const docToken = pc3Login.token;

    // Confirm all 3 devices are registered and all 3 local SQLite DBs bind to the same central clinic ID
    const devicesRes = await pc1.getDevices(adminToken);
    assert.strictEqual(devicesRes?.success, true);
    const activeDeviceIds = (devicesRes.devices || [])
      .filter((d: any) => d.status === 'active')
      .map((d: any) => d.device_id);
    assert(activeDeviceIds.includes(pc1.deviceId), 'PC1 must be registered in clinic_devices');
    assert(activeDeviceIds.includes(pc2.deviceId), 'PC2 must be registered in clinic_devices');
    assert(activeDeviceIds.includes(pc3.deviceId), 'PC3 must be registered in clinic_devices');

    const pc1BoundRow = pc1Env.localDatabase.getDbInstance().prepare('SELECT id FROM clinics LIMIT 1').get();
    const pc2BoundRow = pc2Env.localDatabase.getDbInstance().prepare('SELECT id FROM clinics LIMIT 1').get();
    const pc3BoundRow = pc3Env.localDatabase.getDbInstance().prepare('SELECT id FROM clinics LIMIT 1').get();
    assert.strictEqual(pc1BoundRow?.id, centralClinicId);
    assert.strictEqual(pc2BoundRow?.id, centralClinicId);
    assert.strictEqual(pc3BoundRow?.id, centralClinicId);
    console.log('   ✔ PASS [6/12] PC3 DOCTOR login, 3 registered devices & unified central clinic ID verified');

    // 7. Shared patient & appointment synchronization (PC2 SECRETARY -> PC1 ADMIN & PC3 DOCTOR)
    const nowIso = new Date().toISOString();
    const patientId = `pat-stg-${runId}`;
    const appointmentId = `apt-stg-${runId}`;

    const pc2Db = pc2Env.localDatabase.getDatabase().data;
    pc2Db.patients.push({
      id: patientId,
      reference: `PAT-${runId.slice(-6)}`,
      firstName: 'Karim',
      lastName: 'Benali',
      birthDate: '1988-05-14',
      gender: 'M',
      phone: '0551223344',
      allergies: [],
      chronicDiseases: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    pc2Db.appointments.push({
      id: appointmentId,
      reference: `APT-${runId.slice(-6)}`,
      patientId,
      patientName: 'Karim Benali',
      patientPhone: '0551223344',
      date: nowIso.slice(0, 10),
      startTime: '10:30',
      durationMinutes: 30,
      status: 'CONFIRMED',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    const savePc2 = pc2Env.localDatabase.saveDatabase(pc2Db);
    assert.strictEqual(savePc2.success, true, `PC2 local SQLite save failed: ${savePc2.error}`);

    const pc2Push = await pc2.syncUpReliable(secToken);
    assert.strictEqual(pc2Push.success, true);
    assert.strictEqual(pc2Push.synced, true);

    await pc1.syncDown(adminToken);
    await pc3.syncDown(docToken);
    assert(
      pc1Env.localDatabase.getDatabase().data.patients.some((p: any) => p.id === patientId),
      'Shared patient must sync down to PC1'
    );
    assert(
      pc3Env.localDatabase.getDatabase().data.patients.some((p: any) => p.id === patientId),
      'Shared patient must sync down to PC3'
    );
    assert(
      pc3Env.localDatabase.getDatabase().data.appointments.some((a: any) => a.id === appointmentId),
      'Shared appointment must sync down to PC3'
    );
    console.log('   ✔ PASS [7/12] Shared patient & appointment synchronization verified across PCs');

    // 8. Shared consultation synchronization (PC3 DOCTOR -> PC1 ADMIN & PC2 SECRETARY)
    const consultIso = new Date().toISOString();
    const consultId = `con-stg-${runId}`;
    const pc3Db = pc3Env.localDatabase.getDatabase().data;
    pc3Db.consultations.push({
      id: consultId,
      reference: `CON-${runId.slice(-6)}`,
      patientId,
      patientName: 'Karim Benali',
      date: consultIso,
      reason: 'Contrôle tension artérielle',
      diagnosis: 'Tension stable',
      status: 'COMPLETED',
      fee: 2000,
      billingStatus: 'PAID',
      createdAt: consultIso,
      updatedAt: consultIso,
    });
    const savePc3 = pc3Env.localDatabase.saveDatabase(pc3Db);
    assert.strictEqual(savePc3.success, true, `PC3 local SQLite save failed: ${savePc3.error}`);

    const pc3Push = await pc3.syncUpReliable(docToken);
    assert.strictEqual(pc3Push.success, true);
    assert.strictEqual(pc3Push.synced, true);

    await pc1.syncDown(adminToken);
    await pc2.syncDown(secToken);
    assert(
      pc1Env.localDatabase.getDatabase().data.consultations.some((c: any) => c.id === consultId),
      'Shared consultation must sync down to PC1'
    );
    assert(
      pc2Env.localDatabase.getDatabase().data.consultations.some((c: any) => c.id === consultId),
      'Shared consultation must sync down to PC2'
    );
    console.log('   ✔ PASS [8/12] Shared consultation synchronization verified across PCs');

    // 9. Device restart & existing-clinic recognition after restart
    await pc2.stopRealtimeSync();
    await pc3.stopRealtimeSync();

    const pc2Restarted = pc2Env.createClient();
    const pc3Restarted = pc3Env.createClient();
    clientsToStop.push(pc2Restarted, pc3Restarted);
    assert.strictEqual(pc2Restarted.deviceId, pc2.deviceId, 'PC2 deviceId must persist across restarts');
    assert.strictEqual(pc3Restarted.deviceId, pc3.deviceId, 'PC3 deviceId must persist across restarts');

    const pc2Verify = await pc2Restarted.verifyLicense(rawLicenseKey, Date.now());
    assert.strictEqual(pc2Verify?.valid, true, `PC2 verify after restart failed: ${pc2Verify?.error}`);
    assert.strictEqual(pc2Verify?.isExistingClinic, true);
    assert.strictEqual(pc2Verify?.isDeviceRegistered, true);
    assert.strictEqual(pc2Verify?.requiresClinicSetup, false);

    const pc2ReLogin = await pc2Restarted.authorizeDevice({
      licenseKey: rawLicenseKey,
      username: secUsername,
      password: secPassword,
      deviceName: 'Staging PC2 Secretaire',
    });
    assert.strictEqual(pc2ReLogin?.success, true);
    const secTokenAfterRestart = pc2ReLogin.token;

    const pc3ReLogin = await pc3Restarted.authorizeDevice({
      licenseKey: rawLicenseKey,
      username: docUsername,
      password: docPassword,
      deviceName: 'Staging PC3 Medecin',
    });
    assert.strictEqual(pc3ReLogin?.success, true);
    const docTokenAfterRestart = pc3ReLogin.token;
    console.log('   ✔ PASS [9/12] Device restart preserves Device ID & recognizes existing clinic');

    // 10. Concurrent edits & synchronization conflict (409 OCC auto-merge on real clinic-api)
    await pc1.syncDown(adminToken);
    await pc3Restarted.syncDown(docTokenAfterRestart);
    const sharedVerBeforeConflict = pc1.getCentralSyncVersion();
    assert.strictEqual(pc3Restarted.getCentralSyncVersion(), sharedVerBeforeConflict);

    const concurrentTime = new Date(Date.now() + 2000).toISOString();
    const patPc1Id = `pat-occ-pc1-${runId}`;
    const patPc3Id = `pat-occ-pc3-${runId}`;

    const pc1DbBefore = pc1Env.localDatabase.getDatabase().data;
    pc1DbBefore.patients.push({
      id: patPc1Id,
      reference: `OCC1-${runId.slice(-5)}`,
      firstName: 'Nadia',
      lastName: 'Mansouri',
      birthDate: '1992-03-11',
      gender: 'F',
      phone: '0552110099',
      allergies: [],
      chronicDiseases: [],
      createdAt: concurrentTime,
      updatedAt: concurrentTime,
    });
    pc1Env.localDatabase.saveDatabase(pc1DbBefore);
    const pc1OccPush = await pc1.syncUpReliable(adminToken);
    assert.strictEqual(pc1OccPush.synced, true);

    // PC3 still holds sharedVerBeforeConflict -> triggers real 409 Conflict -> auto-merge -> retry
    const pc3DbBefore = pc3Env.localDatabase.getDatabase().data;
    pc3DbBefore.patients.push({
      id: patPc3Id,
      reference: `OCC3-${runId.slice(-5)}`,
      firstName: 'Yacine',
      lastName: 'Khelifi',
      birthDate: '1984-09-22',
      gender: 'M',
      phone: '0553445566',
      allergies: [],
      chronicDiseases: [],
      createdAt: concurrentTime,
      updatedAt: concurrentTime,
    });
    pc3Env.localDatabase.saveDatabase(pc3DbBefore);
    const pc3OccPush = await pc3Restarted.syncUpReliable(docTokenAfterRestart);
    assert.strictEqual(pc3OccPush.success, true, `OCC merge retry failed: ${pc3OccPush.error}`);
    assert.strictEqual(pc3OccPush.synced, true);

    await pc1.syncDown(adminToken);
    const pc1AfterMerge = pc1Env.localDatabase.getDatabase().data.patients;
    assert(pc1AfterMerge.some((p: any) => p.id === patPc1Id), 'Concurrent PC1 patient preserved');
    assert(pc1AfterMerge.some((p: any) => p.id === patPc3Id), 'Concurrent PC3 patient merged onto PC1');
    console.log('   ✔ PASS [10/12] Concurrent edits resolved cleanly via real 409 OCC auto-merge');

    // 11. Employee deactivation (ADMIN deactivates SECRETARY) & Device revocation (ADMIN revokes PC3)
    const deactivateRes = await pc1.toggleUserActive(adminToken, secretaryId, false);
    assert.strictEqual(deactivateRes?.success, true, `Employee deactivation failed: ${deactivateRes?.error}`);

    // Verify clinic_devices.member_id was cleared for PC2 on deactivation
    const devicesAfterDeact = await pc1.getDevices(adminToken);
    const pc2DeviceAfterDeact = (devicesAfterDeact?.devices || []).find(
      (d: any) => (d.deviceId || d.device_id) === pc2Restarted.deviceId
    );
    assert(pc2DeviceAfterDeact, 'PC2 must still appear in /devices list after employee deactivation');
    assert.strictEqual(
      pc2DeviceAfterDeact?.userId ?? pc2DeviceAfterDeact?.member_id ?? null,
      null,
      'Deactivation must clear clinic_devices.member_id binding'
    );

    const deactivatedSync = await pc2Restarted.syncDown(secTokenAfterRestart);
    assert.notStrictEqual(deactivatedSync?.success, true, 'Deactivated employee session must be rejected');

    const deactivatedLogin = await pc2Restarted.authorizeDevice({
      licenseKey: rawLicenseKey,
      username: secUsername,
      password: secPassword,
      deviceName: 'Staging PC2 Secretaire',
    });
    assert.notStrictEqual(deactivatedLogin?.success, true, 'Deactivated employee login must fail');

    // Reactivate employee -> pre-deactivation token must remain invalid; only fresh login succeeds
    const reactivateRes = await pc1.toggleUserActive(adminToken, secretaryId, true);
    assert.strictEqual(reactivateRes?.success, true, `Employee reactivation failed: ${reactivateRes?.error}`);
    const oldTokenAfterReactivate = await pc2Restarted.syncDown(secTokenAfterRestart);
    assert.notStrictEqual(oldTokenAfterReactivate?.success, true, 'Pre-deactivation session must NOT survive reactivation');

    const freshSecAfterReactivate = await pc2Restarted.authorizeDevice({
      licenseKey: rawLicenseKey,
      username: secUsername,
      password: secPassword,
      deviceName: 'Staging PC2 Secretaire',
    });
    assert.strictEqual(freshSecAfterReactivate?.success, true, 'Fresh login after reactivation must succeed');
    const freshSecToken2 = freshSecAfterReactivate.token;

    // Verify generic /records/delete and /data/sync cannot create or delete employees
    const recDelUserAttempt = await pc1.deleteRecord(adminToken, 'users', secretaryId);
    assert.strictEqual(recDelUserAttempt?.success, false, '/records/delete must reject users deletions');

    const syncTombUserAttempt = await pc1.makeRequest(
      '/data/sync',
      'POST',
      { databaseData: {}, deletedRecords: [{ tableName: 'users', recordId: secretaryId }] },
      adminToken
    );
    assert.strictEqual(syncTombUserAttempt?.success, false, '/data/sync must reject users tombstones');

    const phantomUserSync = await pc1.makeRequest(
      '/data/sync',
      'POST',
      {
        databaseData: {
          users: [{ id: `usr-phantom-${runId}`, username: 'phantom_stg', role: 'ADMIN', isActive: true }],
        },
      },
      adminToken
    );
    assert.strictEqual(phantomUserSync?.success, true);
    const serverUsersAfterPhantom = phantomUserSync?.data?.users || [];
    assert(
      !serverUsersAfterPhantom.some((u: any) => u?.id === `usr-phantom-${runId}` || u?.username === 'phantom_stg'),
      'Ordinary sync must not inject phantom users into server projection'
    );
    for (const u of serverUsersAfterPhantom) {
      assert.strictEqual(u?.authUserId, undefined);
      assert.strictEqual(u?.auth_user_id, undefined);
      assert.strictEqual(u?.internal_auth_email, undefined);
      assert.strictEqual(u?.internalAuthEmail, undefined);
      assert.strictEqual(u?.legacy_password_hash, undefined);
      assert.strictEqual(u?.legacy_password_salt, undefined);
    }

    // Admin password reset must immediately revoke active employee session
    const adminResetRes = await pc1.adminResetPassword(adminToken, {
      userId: secretaryId,
      adminPassword,
    });
    assert.strictEqual(adminResetRes?.success, true, `Admin reset password failed: ${adminResetRes?.error}`);
    const secSessionAfterReset = await pc2Restarted.syncDown(freshSecToken2);
    assert.notStrictEqual(secSessionAfterReset?.success, true, 'Active session must be invalidated after admin password reset');

    // Canonical employee deletion removes user from both clinic_members & users projection
    const delSecRes = await pc1.deleteUser(adminToken, secretaryId);
    assert.strictEqual(delSecRes?.success, true, `Canonical employee deletion failed: ${delSecRes?.error}`);

    const revokeRes = await pc1.revokeDevice(adminToken, pc3Restarted.deviceId);
    assert.strictEqual(revokeRes?.success, true, `Device revocation failed: ${revokeRes?.error}`);

    const revokedSync = await pc3Restarted.syncDown(docTokenAfterRestart);
    assert.strictEqual(revokedSync?.isRevoked, true, 'Revoked PC3 sync must return isRevoked=true');

    const revokedVerify = await pc3Restarted.verifyLicense(rawLicenseKey, Date.now());
    assert.strictEqual(revokedVerify?.valid, false);
    assert.strictEqual(revokedVerify?.isRevoked, true, 'Revoked PC3 verifyLicense must return isRevoked=true');
    console.log('   ✔ PASS [11/12] Lifecycle revocation, admin reset, employee deletion & device revocation enforced');

    // 12. License expiration & Worker rejection
    const unknownKeyRes = await pc1.activateLicense(`MFDZ-INVALID-STG-${runId.slice(-4)}`, 'Invalid Check');
    assert.strictEqual(unknownKeyRes?.valid, false, 'Unrecognized key must be rejected by real Worker');

    if (rawExpiredLicenseKey && !/^\[?INSERT/i.test(rawExpiredLicenseKey)) {
      const expRes = await pc1.verifyLicense(rawExpiredLicenseKey);
      assert.strictEqual(expRes?.valid, false, 'Expired staging license key must be rejected by real Worker');
      console.log('   ✔ PASS [12/12] Worker invalid-key & expired-license rejections verified');
    } else {
      console.log(
        '   ✔ PASS [12/12] Worker invalid-key rejection verified (set MEDIFLOW_STAGING_EXPIRED_LICENSE_KEY to also test an expired commercial key)'
      );
    }

    console.log('===================================================================');
    console.log('   REAL SUPABASE STAGING MULTI-DEVICE SUITE PASSED (12/12)         ');
    console.log('===================================================================');
  } finally {
    for (const c of clientsToStop) {
      try {
        await c.stopRealtimeSync();
      } catch {}
    }
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

run()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n❌ REAL SUPABASE STAGING TEST FAILED:', err);
    process.exit(1);
  });
