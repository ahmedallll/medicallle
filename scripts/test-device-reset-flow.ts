import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const database = require('../electron/database.cjs');
const deviceReset = require('../electron/deviceReset.cjs');
const { startCentralBackendHttpServer } = require('../electron/centralBackend.cjs');
const { ClinicSyncClient } = require('../electron/clinicSyncClient.cjs');

console.log('===================================================================');
console.log('   MEDIFLOW DZ — DEVICE RESET & REACTIVATION TEST SUITE (EXPRESS)  ');
console.log('===================================================================');

const rootDir = path.resolve('.');
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-device-reset-test-'));

async function runTests() {
  const prevForceRemote = process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY;
  process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY = '1';
  const originalFetch = global.fetch;
  let startedServer: any = null;
  let simulateOffline = false;

  try {
    const centralDbPath = path.join(tmpBase, 'central-authoritative.db');
    startedServer = await startCentralBackendHttpServer(0, centralDbPath);
    const backend = startedServer.backend;
    const backendUrl = startedServer.url;

    const workerCalls: Array<{ endpoint: string; licenseKey: string; deviceId: string }> = [];
    const activatedDevicesByLicense = new Map<string, Set<string>>();

    global.fetch = (async (url: any, init: any = {}) => {
      const urlStr = String(url || '');
      if (urlStr.includes('techdesk-license-api')) {
        const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
        const reqKey = String(parsedBody?.licenseKey || '').trim().toUpperCase();
        const reqDevId = String(parsedBody?.deviceId || '').trim();
        const endpoint = urlStr.split('/').pop() || '';
        workerCalls.push({ endpoint, licenseKey: reqKey, deviceId: reqDevId });

        if (urlStr.includes('/devices/revoke')) {
          throw new Error('SECURITY VIOLATION: Commercial license worker /devices/revoke MUST NEVER be called!');
        }

        if (reqKey.includes('INVALID')) {
          return new Response(
            JSON.stringify({
              valid: false,
              error: 'Clé de licence commerciale invalide.',
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        let devSet = activatedDevicesByLicense.get(reqKey);
        if (!devSet) {
          devSet = new Set<string>();
          activatedDevicesByLicense.set(reqKey, devSet);
        }
        if (urlStr.endsWith('/verify') && (!reqDevId || !devSet.has(reqDevId))) {
          return new Response(
            JSON.stringify({
              valid: false,
              error: 'Appareil non activé pour cette licence sur le serveur officiel.',
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (urlStr.endsWith('/activate') && reqDevId) {
          devSet.add(reqDevId);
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

      if (simulateOffline && urlStr.includes('/api/central')) {
        throw new Error('ECONNREFUSED: Simulated network outage');
      }

      return originalFetch(url, init);
    }) as typeof fetch;

    // =========================================================================
    // TEST A — Initialize local desktop state on PC1 (Admin + clinic + files)
    // =========================================================================
    const userDataDir = path.join(tmpBase, 'pc1-userdata');
    const prodDbDir = path.join(userDataDir, 'prod');
    fs.mkdirSync(prodDbDir, { recursive: true });
    const dbPath = path.join(prodDbDir, 'mediflow.sqlite');
    assert.strictEqual(database.initDatabase(dbPath).success, true);

    const persistentDeviceId = 'TECHDESK-DZ-RESET-PC1-FIXED';
    const licenseFilePath = path.join(userDataDir, 'license-config.json');
    const writeLicenseFile = (licenseData: Record<string, any>) => {
      fs.writeFileSync(licenseFilePath, JSON.stringify(licenseData, null, 2), 'utf8');
    };
    const readLicenseFile = () => JSON.parse(fs.readFileSync(licenseFilePath, 'utf8'));
    const readEffectiveStoredLicense = () => {
      if (!fs.existsSync(licenseFilePath)) return null;
      const parsed = readLicenseFile();
      if (parsed.licenseCleared === true || !parsed.licenseKey) return null;
      return parsed;
    };

    const backupsDir = path.join(userDataDir, 'backups');
    const migBackupsDir = path.join(userDataDir, 'pre-central-migration-backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    fs.mkdirSync(migBackupsDir, { recursive: true });
    fs.writeFileSync(path.join(backupsDir, 'auto-backup.json'), '{"ok":true}', 'utf8');
    fs.writeFileSync(path.join(migBackupsDir, 'pre-mig.json'), '{"ok":true}', 'utf8');
    fs.writeFileSync(path.join(userDataDir, 'central-backend-config.json'), JSON.stringify({ provider: 'express', backendUrl }), 'utf8');
    fs.writeFileSync(path.join(userDataDir, 'usb-scanner-identity.json'), JSON.stringify({ pairedDevices: [] }), 'utf8');

    const brandingDir = path.join(userDataDir, 'branding');
    const productImgDir = path.join(userDataDir, 'product-images');
    fs.mkdirSync(brandingDir, { recursive: true });
    fs.mkdirSync(productImgDir, { recursive: true });
    fs.writeFileSync(path.join(brandingDir, 'cabinet_logo_1.png'), 'PNGDATA');
    fs.writeFileSync(path.join(productImgDir, 'img_1.png'), 'IMGDATA');

    const getOrCreateDeviceId = () => {
      if (fs.existsSync(licenseFilePath)) {
        const cfg = readLicenseFile();
        if (cfg?.deviceId) return cfg.deviceId;
      }
      return persistentDeviceId;
    };

    const clientPC1 = new ClinicSyncClient({
      backendUrl,
      localDatabase: database,
      deviceId: persistentDeviceId,
    });

    const licenseKey = 'MFDZ-RESET-TEST-2026';
    const actRes = await clientPC1.activateLicense(licenseKey, 'Poste Principal');
    assert.strictEqual(actRes.valid, true);
    assert.strictEqual(actRes.isNewClinic, true);

    const setupRes = await clientPC1.setupInitialClinic({
      licenseKey,
      clinic: {
        clinicName: 'Cabinet El-Chifa',
        doctorName: 'Dr. Meriem',
        specialty: 'Cardiologie',
      },
      admin: {
        username: 'admin',
        password: 'AdminStrongPassword#2026',
        fullName: 'Dr. Meriem',
      },
      databaseData: {
        patients: [
          { id: 'pat-reset-1', firstName: 'Karim', lastName: 'B.', updatedAt: '2026-11-17T08:00:00Z' },
        ],
        consultations: [
          { id: 'cons-reset-1', patientId: 'pat-reset-1', date: '2026-11-17', diagnosis: 'HTA', updatedAt: '2026-11-17T08:10:00Z' },
        ],
        prescriptions: [
          {
            id: 'rx-reset-1',
            reference: 'ORD-RESET-001',
            patientId: 'pat-reset-1',
            patientName: 'Karim B.',
            date: '2026-11-17',
            type: 'STANDARD',
            medications: [],
            createdAt: '2026-11-17T08:15:00Z',
            updatedAt: '2026-11-17T08:15:00Z',
          },
        ],
      },
    });
    assert.strictEqual(setupRes.success, true, `Setup failed: ${setupRes.error}`);
    let adminToken = setupRes.sessionToken;
    const clinicId = setupRes.clinic.id;

    // Create Secretary and Doctor accounts centrally
    const secCreate = await clientPC1.createUser(
      adminToken,
      { username: 'secretaire', displayName: 'Nadia Secrétaire', role: 'SECRETARY' },
      'SecPassword#2026'
    );
    assert.strictEqual(secCreate.success, true);

    const docCreate = await clientPC1.createUser(
      adminToken,
      { username: 'drsalim', displayName: 'Dr. Salim', role: 'DOCTOR' },
      'DocPassword#2026'
    );
    assert.strictEqual(docCreate.success, true);

    writeLicenseFile({
      deviceId: persistentDeviceId,
      licenseKey,
      licenseType: 'lifetime',
      status: 'active',
      activatedAt: new Date().toISOString(),
      licenseCleared: false,
    });

    const modeInfo = { isRemote: true, provider: 'express', mode: 'remote' };
    let activeClientSessionToken: string | null = adminToken;

    const resetDeps = () => ({
      modeInfo,
      database,
      client: clientPC1,
      userDataDir,
      getOrCreateDeviceId,
      getLicenseFilePath: () => licenseFilePath,
      getActiveClientSessionToken: () => activeClientSessionToken,
      onClearActiveToken: () => {
        activeClientSessionToken = null;
      },
      isArabic: () => false,
    });

    console.log('   ✔ PASS [Test A] Initialized clinic, license, SQLite data, local branding & preserved archives');

    // =========================================================================
    // TEST B — Non-Admin rejection (DOCTOR / SECRETARY + UI gate inspection)
    // =========================================================================
    const secLoginTmp = await clientPC1.authorizeDevice({
      licenseKey,
      username: 'secretaire',
      password: 'SecPassword#2026',
      deviceName: 'Poste Principal',
    });
    assert.strictEqual(secLoginTmp.success, true);

    const secResetRes = await deviceReset.performCurrentDeviceReset(resetDeps(), {
      token: secLoginTmp.token,
      confirmation: 'RESET',
    });
    assert.strictEqual(secResetRes.success, false);
    assert.strictEqual(secResetRes.statusCode, 403);
    assert.strictEqual(secResetRes.isForbidden, true);

    const docLoginTmp = await clientPC1.authorizeDevice({
      licenseKey,
      username: 'drsalim',
      password: 'DocPassword#2026',
      deviceName: 'Poste Principal',
    });
    assert.strictEqual(docLoginTmp.success, true);

    const docResetRes = await deviceReset.performCurrentDeviceReset(resetDeps(), {
      token: docLoginTmp.token,
      confirmation: 'RESET',
    });
    assert.strictEqual(docResetRes.success, false);
    assert.strictEqual(docResetRes.statusCode, 403);
    assert.strictEqual(docResetRes.isForbidden, true);

    assert.strictEqual(database.getDatabase().data.patients.length, 1);
    assert(fs.existsSync(path.join(brandingDir, 'cabinet_logo_1.png')));
    assert.strictEqual(readEffectiveStoredLicense()?.licenseKey, licenseKey);

    const aboutViewSrc = fs.readFileSync(
      path.join(rootDir, 'src/components/about/AboutLicenseView.tsx'),
      'utf8'
    );
    assert(aboutViewSrc.includes("const isAdmin = role === 'ADMIN';"), 'AboutLicenseView must derive isAdmin');
    assert(aboutViewSrc.includes('{isAdmin && ('), 'Danger Zone must only render when isAdmin');

    const adminRelogin = await clientPC1.authorizeDevice({
      licenseKey,
      username: 'admin',
      password: 'AdminStrongPassword#2026',
      deviceName: 'Poste Principal',
    });
    assert.strictEqual(adminRelogin.success, true);
    adminToken = adminRelogin.token;
    activeClientSessionToken = adminToken;
    console.log('   ✔ PASS [Test B] Non-Admin (DOCTOR & SECRETARY) rejected with 403 & UI gated on role === ADMIN');

    // =========================================================================
    // TEST C — Wrong confirmation string rejection
    // =========================================================================
    for (const badConfirm of ['', 'reset', 'DELETE', 'Reset', null]) {
      const badRes = await deviceReset.performCurrentDeviceReset(resetDeps(), {
        token: adminToken,
        confirmation: badConfirm,
      });
      assert.strictEqual(badRes.success, false);
      assert.strictEqual(badRes.statusCode, 400);
    }
    assert.strictEqual(database.getDatabase().data.patients.length, 1);
    assert.strictEqual(readEffectiveStoredLicense()?.licenseKey, licenseKey);
    console.log('   ✔ PASS [Test C] Missing or mismatched confirmation rejected without mutating data');

    // =========================================================================
    // TEST D — Unsynced / offline failure protection (fail-safe abort)
    // =========================================================================
    const localDbBeforeOffline = database.getDatabase().data;
    localDbBeforeOffline.patients.push({
      id: 'pat-unsynced-local',
      firstName: 'Samira',
      lastName: 'Z.',
      updatedAt: '2026-11-17T09:30:00Z',
    });
    database.saveDatabase(localDbBeforeOffline);
    database.enqueuePendingSync({
      action: 'sync_up',
      payload: localDbBeforeOffline,
      baseVersion: clientPC1.getCentralSyncVersion(),
      lastError: 'Offline earlier',
    });

    clientPC1.backendUrl = 'http://127.0.0.1:1/api/central';
    const offlineResetRes = await deviceReset.performCurrentDeviceReset(resetDeps(), {
      token: adminToken,
      confirmation: 'RESET',
    });
    clientPC1.backendUrl = backendUrl;

    assert.strictEqual(offlineResetRes.success, false);
    assert.strictEqual(offlineResetRes.isSyncError, true);
    assert.strictEqual(
      database.getDatabase().data.patients.length,
      2,
      'Local SQLite MUST remain intact when central sync fails'
    );
    assert(database.getPendingSyncQueue().length >= 1, 'Pending sync queue must remain intact');
    assert.strictEqual(readEffectiveStoredLicense()?.licenseKey, licenseKey);
    assert(fs.existsSync(path.join(brandingDir, 'cabinet_logo_1.png')));
    console.log('   ✔ PASS [Test D] Offline / failed sync aborts safely without wiping local SQLite or license');

    // =========================================================================
    // TEST E — Valid Admin RESET (syncs unsynced patient, wipes local clinic state, preserves deviceId & backups)
    // =========================================================================
    const workerCallsBeforeReset = workerCalls.length;
    const resetRes = await deviceReset.performCurrentDeviceReset(resetDeps(), {
      token: adminToken,
      confirmation: 'RESET',
    });
    assert.strictEqual(resetRes.success, true, `Reset failed: ${resetRes.error}`);
    assert.strictEqual(resetRes.deviceId, persistentDeviceId);
    assert.strictEqual(activeClientSessionToken, null);
    assert.strictEqual(clientPC1.currentSession, null);

    assert.strictEqual(
      workerCalls.slice(workerCallsBeforeReset).some((c) => c.endpoint === 'revoke'),
      false,
      'Reset must never call Cloudflare /devices/revoke'
    );

    const postResetDb = database.getDatabase().data;
    assert.strictEqual(postResetDb.patients.length, 0);
    assert.strictEqual(postResetDb.consultations.length, 0);
    assert.strictEqual(postResetDb.prescriptions.length, 0);
    assert.strictEqual(postResetDb.users.length, 0);
    assert.strictEqual(database.getPendingSyncQueue().length, 0);
    const dbInst = database.getDbInstance();
    assert.strictEqual(dbInst.prepare('SELECT COUNT(*) as c FROM clinics').get().c, 0);
    assert.strictEqual(dbInst.prepare('SELECT COUNT(*) as c FROM user_credentials').get().c, 0);
    assert.strictEqual(dbInst.prepare('SELECT COUNT(*) as c FROM devices').get().c, 0);
    assert(dbInst.prepare('SELECT COUNT(*) as c FROM medicine_catalogue').get().c > 0);
    assert.strictEqual(dbInst.pragma('integrity_check')[0].integrity_check, 'ok');

    assert.strictEqual(fs.existsSync(brandingDir), false, 'branding/ cache must be deleted');
    assert.strictEqual(fs.existsSync(productImgDir), false, 'product-images/ cache must be deleted');
    assert(fs.existsSync(path.join(backupsDir, 'auto-backup.json')), 'backups/ must be preserved');
    assert(fs.existsSync(path.join(migBackupsDir, 'pre-mig.json')), 'migration backups must be preserved');
    assert(fs.existsSync(path.join(userDataDir, 'central-backend-config.json')), 'central-backend-config.json must be preserved');
    assert(fs.existsSync(path.join(userDataDir, 'usb-scanner-identity.json')), 'usb-scanner-identity.json must be preserved');

    const postResetLicRaw = readLicenseFile();
    assert.strictEqual(postResetLicRaw.deviceId, persistentDeviceId, 'deviceId MUST be strictly preserved');
    assert.strictEqual(postResetLicRaw.licenseCleared, true);
    assert.strictEqual(postResetLicRaw.licenseKey, undefined);
    assert.strictEqual(readEffectiveStoredLicense(), null);
    console.log('   ✔ PASS [Test E] Valid Admin RESET synced pending records, wiped SQLite & assets, preserved deviceId & backups');

    // =========================================================================
    // TEST F — Central Express SQLite clinic integrity verification
    // =========================================================================
    const centralClinics = backend.db.prepare('SELECT * FROM central_clinics').all();
    assert.strictEqual(centralClinics.length, 1);
    assert.strictEqual(centralClinics[0].id, clinicId);
    assert.strictEqual(backend.db.prepare('SELECT COUNT(*) as c FROM central_users WHERE clinic_id = ?').get(clinicId).c, 3);
    const centralDevices = backend.db.prepare('SELECT * FROM central_devices WHERE clinic_id = ?').all(clinicId);
    assert.strictEqual(centralDevices.length, 1);
    assert.strictEqual(centralDevices[0].status, 'active');

    const centralDataRow = backend.db.prepare('SELECT database_json FROM central_clinic_data WHERE clinic_id = ?').get(clinicId);
    const centralDbJson = JSON.parse(centralDataRow.database_json);
    const cloudPatients = centralDbJson.patients.map((p: any) => p.id).sort();
    assert.deepStrictEqual(
      cloudPatients,
      ['pat-reset-1', 'pat-unsynced-local'],
      'Unsynced patient from Test D must have been flushed to Central Express BEFORE local SQLite wipe!'
    );
    assert.strictEqual(centralDbJson.consultations.length, 1);
    assert.strictEqual(centralDbJson.prescriptions.length, 1);
    console.log('   ✔ PASS [Test F] Express central clinic, users, devices & flushed patient records intact');

    // =========================================================================
    // TEST G — Post-Reset Reactivation & Role Change (Secretary logs in on reset PC1)
    // =========================================================================
    assert.strictEqual(readEffectiveStoredLicense(), null);

    const reactivateRes = await clientPC1.activateLicense(licenseKey, 'Poste Accueil');
    assert.strictEqual(reactivateRes.valid, true);
    assert.strictEqual(reactivateRes.isExistingClinic, true);
    assert.strictEqual(reactivateRes.isNewClinic, false);
    assert.strictEqual(reactivateRes.requiresClinicSetup, false);
    assert.strictEqual(reactivateRes.requiresEmployeeLogin, true);
    assert.strictEqual(reactivateRes.clinic?.id, clinicId);

    const secJoinRes = await clientPC1.authorizeDevice({
      licenseKey,
      username: 'secretaire',
      password: 'SecPassword#2026',
      deviceName: 'Poste Accueil',
    });
    assert.strictEqual(secJoinRes.success, true, `Secretary join failed: ${secJoinRes.error}`);
    assert.strictEqual(secJoinRes.user?.role, 'SECRETARY');

    const clinicDevicesAfterRejoin = backend.db.prepare('SELECT * FROM central_devices WHERE clinic_id = ?').all(clinicId);
    assert.strictEqual(clinicDevicesAfterRejoin.length, 1, 'Preserved deviceId must reuse the same device slot');
    assert.strictEqual(clinicDevicesAfterRejoin[0].device_id, persistentDeviceId);

    const restoredPatients = database.getDatabase().data.patients.map((p: any) => p.id).sort();
    assert.deepStrictEqual(restoredPatients, ['pat-reset-1', 'pat-unsynced-local']);
    console.log('   ✔ PASS [Test G] Reset computer re-activated license, logged in as Secretary & restored clinic data cleanly');

    // =========================================================================
    // TEST H — Normal Logout Regression Check (must NOT wipe SQLite or license)
    // =========================================================================
    writeLicenseFile({
      deviceId: persistentDeviceId,
      licenseKey,
      licenseType: 'lifetime',
      status: 'active',
      activatedAt: new Date().toISOString(),
      licenseCleared: false,
    });
    const logoutRes = await clientPC1.logout(secJoinRes.token);
    assert.strictEqual(logoutRes.success, true);
    assert.strictEqual(database.getDatabase().data.patients.length, 2, 'Normal logout MUST NOT wipe SQLite');
    assert.strictEqual(readEffectiveStoredLicense()?.licenseKey, licenseKey, 'Normal logout MUST NOT clear license');
    console.log('   ✔ PASS [Test H] Normal logout regression check: SQLite & license remain intact');

    // Sanity-check i18n keys & StartupSplashScreen UI copy
    const translationsSrc = fs.readFileSync(path.join(rootDir, 'src/i18n/translations.ts'), 'utf8');
    assert(translationsSrc.includes("'license.dangerZoneTitle'"));
    assert(translationsSrc.includes("'license.dangerZoneBtn'"));
    assert(translationsSrc.includes("'license.resetConfirmBtn'"));

    const splashSrc = fs.readFileSync(
      path.join(rootDir, 'src/components/common/StartupSplashScreen.tsx'),
      'utf8'
    );
    assert(splashSrc.includes('Réinitialiser cet appareil'));
    assert(splashSrc.includes('Réinitialiser les données locales de cet appareil'));

    // =========================================================================
    // TEST I — PC2 Starts With Local Clinic A & Encounters Conflict Joining Clinic B
    // =========================================================================
    const pc2UserDataDir = path.join(tmpBase, 'pc2-userdata');
    const pc2ProdDbDir = path.join(pc2UserDataDir, 'prod');
    fs.mkdirSync(pc2ProdDbDir, { recursive: true });
    const pc2DbPath = path.join(pc2ProdDbDir, 'mediflow-pc2.sqlite');
    assert.strictEqual(database.initDatabase(pc2DbPath).success, true);

    const pc2DeviceId = 'TECHDESK-DZ-PC2-CONFLICT-FIXED';
    const pc2LicenseFilePath = path.join(pc2UserDataDir, 'license-config.json');
    const writePc2LicenseFile = (licenseData: Record<string, any>) => {
      fs.writeFileSync(pc2LicenseFilePath, JSON.stringify(licenseData, null, 2), 'utf8');
    };
    const readPc2LicenseFile = () => JSON.parse(fs.readFileSync(pc2LicenseFilePath, 'utf8'));
    const readPc2EffectiveStoredLicense = () => {
      if (!fs.existsSync(pc2LicenseFilePath)) return null;
      const parsed = readPc2LicenseFile();
      if (parsed.licenseCleared === true || !parsed.licenseKey) return null;
      return parsed;
    };
    const getOrCreatePc2DeviceId = () => {
      if (fs.existsSync(pc2LicenseFilePath)) {
        const cfg = readPc2LicenseFile();
        if (cfg?.deviceId) return cfg.deviceId;
      }
      return pc2DeviceId;
    };

    const pc2CentralConfigPath = path.join(pc2UserDataDir, 'central-backend-config.json');
    fs.writeFileSync(
      pc2CentralConfigPath,
      JSON.stringify({ provider: 'express', backendUrl }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(pc2UserDataDir, 'usb-scanner-identity.json'),
      JSON.stringify({ pairedDevices: ['SCANNER-PC2'] }),
      'utf8'
    );

    const clinicALicenseKey = 'MFDZ-OLD-CLINIC-A-1111';
    writePc2LicenseFile({
      deviceId: pc2DeviceId,
      licenseKey: clinicALicenseKey,
      licenseType: 'annual',
      status: 'active',
      activatedAt: '2026-01-10T10:00:00Z',
      licenseCleared: false,
    });

    database.saveClinicRecord({
      id: 'clinic-local-a-id',
      licenseKey: clinicALicenseKey,
      clinicName: 'jfdnvn',
      doctorName: 'Dr. Ancien',
      ownerAdminId: 'usr-old-a',
      createdAt: '2026-01-10T10:00:00Z',
      updatedAt: '2026-01-10T10:00:00Z',
    });
    database.upsertClinicDevice({
      id: 'dev-local-a-1',
      clinicId: 'clinic-local-a-id',
      deviceId: pc2DeviceId,
      userId: 'usr-old-a',
      deviceName: 'PC2 Poste Secondaire',
      registeredAt: '2026-01-10T10:00:00Z',
      lastActivityAt: '2026-01-10T10:00:00Z',
      status: 'active',
    });

    const clinicADbData = database.getDatabase().data;
    clinicADbData.settings.clinicName = 'jfdnvn';
    clinicADbData.settings.doctorName = 'Dr. Ancien';
    clinicADbData.patients = [
      {
        id: 'pat-local-clinic-a-1',
        firstName: 'Yacine',
        lastName: 'AncienCabinet',
        updatedAt: '2026-02-01T09:00:00Z',
      },
    ];
    database.saveDatabase(clinicADbData);
    database.enqueuePendingSync({
      action: 'sync_up',
      payload: { note: 'pending_from_clinic_a' },
      baseVersion: 3,
      lastError: 'Pending from old clinic A',
    });

    const pc2BrandingDir = path.join(pc2UserDataDir, 'branding');
    const pc2ProductImgDir = path.join(pc2UserDataDir, 'product-images');
    fs.mkdirSync(pc2BrandingDir, { recursive: true });
    fs.mkdirSync(pc2ProductImgDir, { recursive: true });
    fs.writeFileSync(path.join(pc2BrandingDir, 'logo_clinic_a.png'), 'CLINIC_A_LOGO_BYTES');
    fs.writeFileSync(path.join(pc2ProductImgDir, 'med_clinic_a.png'), 'CLINIC_A_IMG_BYTES');

    const clientPC2 = new ClinicSyncClient({
      backendUrl,
      localDatabase: database,
      deviceId: pc2DeviceId,
    });

    const pc2ConflictActivate = await clientPC2.activateLicense(licenseKey, 'PC2 Poste Secrétaire');
    assert.strictEqual(pc2ConflictActivate.success, false);
    assert.strictEqual(pc2ConflictActivate.valid, false);
    assert.strictEqual(pc2ConflictActivate.isDifferentClinicConflict, true);
    assert(String(pc2ConflictActivate.error).includes('déjà associée à une autre clinique (jfdnvn)'));

    const pc2ConflictAuth = await clientPC2.authorizeDevice({
      licenseKey,
      username: 'secretaire',
      password: 'SecPassword#2026',
      deviceName: 'PC2 Poste Secrétaire',
    });
    assert.strictEqual(pc2ConflictAuth.success, false);
    assert.strictEqual(pc2ConflictAuth.isDifferentClinicConflict, true);
    assert(String(pc2ConflictAuth.error).includes('jfdnvn'));
    console.log('   ✔ PASS [Test I] PC2 local clinic A ("jfdnvn") conflict accurately detected before login');

    // =========================================================================
    // TEST J — Failure Scenarios for Pre-Login Local Reset (`performLocalClinicReset`)
    // =========================================================================
    let pc2ActiveToken: string | null = 'stale-local-token';
    const pc2LocalResetDeps = (overrides: Record<string, any> = {}) => ({
      database,
      client: clientPC2,
      userDataDir: pc2UserDataDir,
      getOrCreateDeviceId: getOrCreatePc2DeviceId,
      getLicenseFilePath: () => pc2LicenseFilePath,
      isTrustedWindow: true,
      onClearActiveToken: () => {
        pc2ActiveToken = null;
      },
      isArabic: () => false,
      ...overrides,
    });

    const untrustedRes = await deviceReset.performLocalClinicReset(
      pc2LocalResetDeps({ isTrustedWindow: false }),
      { confirmation: 'RESET' }
    );
    assert.strictEqual(untrustedRes.success, false);
    assert.strictEqual(untrustedRes.statusCode, 403);
    assert.strictEqual(untrustedRes.isUntrustedSender, true);

    for (const wrongText of ['', 'reset', 'Reset', 'DELETE', null]) {
      const wrongRes = await deviceReset.performLocalClinicReset(pc2LocalResetDeps(), {
        confirmation: wrongText,
      });
      assert.strictEqual(wrongRes.success, false);
      assert.strictEqual(wrongRes.statusCode, 400);
    }

    const backupFailRes = await deviceReset.performLocalClinicReset(pc2LocalResetDeps(), {
      confirmation: 'RESET',
      simulateBackupFailure: true,
    });
    assert.strictEqual(backupFailRes.success, false);
    assert.strictEqual(backupFailRes.isBackupError, true);
    assert.strictEqual(database.getDatabase().data.patients.length, 1);
    assert.strictEqual(readPc2EffectiveStoredLicense()?.licenseKey, clinicALicenseKey);
    assert(fs.existsSync(path.join(pc2BrandingDir, 'logo_clinic_a.png')));

    const activeDbInstance = database.getDbInstance();
    const originalClose = activeDbInstance.close.bind(activeDbInstance);
    activeDbInstance.close = () => {
      throw new Error('SQLITE_BUSY: unable to close due to unfinalized statements');
    };
    const sqliteCloseFailRes = await deviceReset.performLocalClinicReset(pc2LocalResetDeps(), {
      confirmation: 'RESET',
    });
    activeDbInstance.close = originalClose;

    assert.strictEqual(sqliteCloseFailRes.success, false);
    assert.strictEqual(sqliteCloseFailRes.isSqliteCloseError, true);
    assert(fs.existsSync(pc2DbPath));
    assert.strictEqual(database.getDatabase().data.patients.length, 1);
    assert.strictEqual(readPc2EffectiveStoredLicense()?.licenseKey, clinicALicenseKey);
    console.log(
      '   ✔ PASS [Test J] Failure scenarios (untrusted window, wrong confirmation, backup failure, SQLite close error) safely abort'
    );

    // =========================================================================
    // TEST K — Execute Pre-Login Local Clinic Reset on PC2 (`performLocalClinicReset`)
    // =========================================================================
    const remotePatientCountBeforePc2Reset = JSON.parse(
      backend.db.prepare('SELECT database_json FROM central_clinic_data WHERE clinic_id = ?').get(clinicId).database_json
    ).patients.length;
    const workerCallsBeforePc2Reset = workerCalls.length;

    const pc2ResetRes = await deviceReset.performLocalClinicReset(pc2LocalResetDeps(), {
      confirmation: 'RESET',
    });
    assert.strictEqual(pc2ResetRes.success, true, `PC2 local reset failed: ${pc2ResetRes.error}`);
    assert.strictEqual(pc2ResetRes.deviceId, pc2DeviceId);
    assert.strictEqual(pc2ActiveToken, null);

    assert(pc2ResetRes.sqliteBackupPath && fs.existsSync(pc2ResetRes.sqliteBackupPath));
    assert(fs.statSync(pc2ResetRes.sqliteBackupPath).size > 0);
    assert(pc2ResetRes.jsonBackupPath && fs.existsSync(pc2ResetRes.jsonBackupPath));
    assert(fs.statSync(pc2ResetRes.jsonBackupPath).size > 0);
    assert(
      pc2ResetRes.assetsBackupDir &&
        fs.existsSync(path.join(pc2ResetRes.assetsBackupDir, 'branding', 'logo_clinic_a.png'))
    );

    const parsedBackupJson = JSON.parse(fs.readFileSync(pc2ResetRes.jsonBackupPath, 'utf8'));
    assert.strictEqual(parsedBackupJson.patients.length, 1);
    assert.strictEqual(parsedBackupJson.patients[0].id, 'pat-local-clinic-a-1');
    assert.strictEqual(parsedBackupJson._localResetBackupMeta.clinics[0].clinic_name, 'jfdnvn');
    assert.strictEqual(parsedBackupJson._localResetBackupMeta.pendingSyncQueue.length, 1);

    assert.strictEqual(workerCalls.slice(workerCallsBeforePc2Reset).length, 0);
    const remotePatientCountAfterPc2Reset = JSON.parse(
      backend.db.prepare('SELECT database_json FROM central_clinic_data WHERE clinic_id = ?').get(clinicId).database_json
    ).patients.length;
    assert.strictEqual(remotePatientCountAfterPc2Reset, remotePatientCountBeforePc2Reset);

    const pc2DbAfterReset = database.getDatabase().data;
    assert.strictEqual(pc2DbAfterReset.patients.length, 0);
    assert.strictEqual(database.getPendingSyncQueue().length, 0);
    const pc2DbInst = database.getDbInstance();
    assert.strictEqual(pc2DbInst.prepare('SELECT COUNT(*) as c FROM clinics').get().c, 0);
    assert.strictEqual(pc2DbInst.prepare('SELECT COUNT(*) as c FROM devices').get().c, 0);
    assert.strictEqual(pc2DbInst.pragma('integrity_check')[0].integrity_check, 'ok');

    assert.strictEqual(fs.existsSync(pc2BrandingDir), false);
    assert.strictEqual(fs.existsSync(pc2ProductImgDir), false);
    assert(fs.existsSync(pc2CentralConfigPath));
    assert.strictEqual(readPc2LicenseFile().deviceId, pc2DeviceId);
    assert.strictEqual(readPc2EffectiveStoredLicense(), null);

    const repeatedResetRes = await deviceReset.performLocalClinicReset(pc2LocalResetDeps(), {
      confirmation: 'RESET',
    });
    assert.strictEqual(repeatedResetRes.success, true);
    assert(fs.existsSync(pc2ResetRes.sqliteBackupPath));
    assert(fs.existsSync(pc2ResetRes.jsonBackupPath));

    const invalidLicAfterReset = await clientPC2.activateLicense(
      'MFDZ-INVALID-KEY-0000',
      'PC2 Poste Secrétaire'
    );
    assert.strictEqual(invalidLicAfterReset.valid, false);
    assert.strictEqual(backend.db.prepare('SELECT COUNT(*) as c FROM central_clinics').get().c, 1);
    console.log(
      '   ✔ PASS [Test K] Pre-login local reset backed up Clinic A, cleared local profile & license, preserved deviceId & survived repeated reset + invalid key'
    );

    // =========================================================================
    // TEST L — PC2 Joins Existing Clinic B & Secretary Logs In Cleanly
    // =========================================================================
    const pc2ActivateClinicB = await clientPC2.activateLicense(licenseKey, 'PC2 Poste Secrétaire');
    assert.strictEqual(pc2ActivateClinicB.valid, true, `PC2 activation failed: ${pc2ActivateClinicB.error}`);
    assert.strictEqual(pc2ActivateClinicB.isExistingClinic, true);
    assert.strictEqual(pc2ActivateClinicB.requiresEmployeeLogin, true);
    assert.strictEqual(pc2ActivateClinicB.requiresClinicSetup, false);
    assert.strictEqual(pc2ActivateClinicB.clinic?.id, clinicId);
    assert.strictEqual(pc2ActivateClinicB.clinic?.clinicName, 'Cabinet El-Chifa');

    const pc2SecAuth = await clientPC2.authorizeDevice({
      licenseKey,
      username: 'secretaire',
      password: 'SecPassword#2026',
      deviceName: 'PC2 Poste Secrétaire',
    });
    assert.strictEqual(pc2SecAuth.success, true, `PC2 Secretary login failed: ${pc2SecAuth.error}`);
    assert.strictEqual(pc2SecAuth.user?.role, 'SECRETARY');
    assert.strictEqual(pc2SecAuth.clinic?.id, clinicId);

    const pc2SyncedPatients = database
      .getDatabase()
      .data.patients.map((p: any) => p.id)
      .sort();
    assert.deepStrictEqual(pc2SyncedPatients, ['pat-reset-1', 'pat-unsynced-local']);
    const pc2BoundClinicAfterJoin = clientPC2.getLocalBoundClinic();
    assert.strictEqual(pc2BoundClinicAfterJoin?.clinicName, 'Cabinet El-Chifa');
    assert.strictEqual(pc2BoundClinicAfterJoin?.licenseKey, licenseKey);

    assert.strictEqual(backend.db.prepare('SELECT COUNT(*) as c FROM central_clinics').get().c, 1);
    const activeDevicesForClinicB = backend.db
      .prepare('SELECT * FROM central_devices WHERE clinic_id = ?')
      .all(clinicId);
    assert.strictEqual(activeDevicesForClinicB.length, 2, 'Clinic B must have exactly 2 registered devices');

    const pc2SecRelogin = await clientPC2.authorizeDevice({
      licenseKey,
      username: 'secretaire',
      password: 'SecPassword#2026',
      deviceName: 'PC2 Poste Secrétaire',
    });
    assert.strictEqual(pc2SecRelogin.success, true);
    assert.strictEqual(
      backend.db.prepare('SELECT COUNT(*) as c FROM central_devices WHERE clinic_id = ?').get(clinicId).c,
      2
    );
    console.log(
      '   ✔ PASS [Test L] PC2 activated Clinic B license, logged in as Secretary, downloaded Clinic B DB & registered device cleanly'
    );

    // =========================================================================
    // TEST M — Verify Previous Local Clinic A Backup Remains Fully Recoverable
    // =========================================================================
    const recoveryUserDataDir = path.join(tmpBase, 'pc2-recovery-verify');
    fs.mkdirSync(recoveryUserDataDir, { recursive: true });
    const restoreRes = database.restoreLocalClinicResetBackup(pc2ResetRes.jsonBackupPath, {
      userDataDir: recoveryUserDataDir,
    });
    assert.strictEqual(restoreRes.success, true, `Backup restore failed: ${restoreRes.error}`);
    assert.strictEqual(restoreRes.data.patients.length, 1);
    assert.strictEqual(restoreRes.data.patients[0].id, 'pat-local-clinic-a-1');
    assert.strictEqual(restoreRes.data.settings.clinicName, 'jfdnvn');
    assert.strictEqual(clientPC2.getLocalBoundClinic()?.clinicName, 'jfdnvn');
    assert.strictEqual(database.getPendingSyncQueue().length, 1);
    assert(fs.existsSync(path.join(recoveryUserDataDir, 'branding', 'logo_clinic_a.png')));
    console.log(
      '   ✔ PASS [Test M] Previous local Clinic A backup (.json/.sqlite + assets + sync queue) is 100% recoverable'
    );

    console.log('===================================================================');
    console.log('   ALL DEVICE RESET & LOCAL CLINIC RECOVERY TESTS PASSED (13/13)   ');
    console.log('===================================================================');
  } finally {
    if (prevForceRemote === undefined) delete process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY;
    else process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY = prevForceRemote;
    global.fetch = originalFetch;
    if (startedServer) {
      await startedServer.close();
    }
    try {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    } catch {}
  }
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
