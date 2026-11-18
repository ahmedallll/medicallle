import fs from 'fs';
import path from 'path';
import os from 'os';
import Database from 'better-sqlite3';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { startCentralBackendHttpServer } = require('../electron/centralBackend.cjs');
const { ClinicSyncClient } = require('../electron/clinicSyncClient.cjs');

let passedTests = 0;
let failedTests = 0;

function assert(condition: boolean, msg: string) {
  if (condition) {
    console.log(`   \x1b[32m✔ PASS\x1b[0m ${msg}`);
    passedTests++;
  } else {
    console.error(`   \x1b[31m✘ FAIL\x1b[0m ${msg}`);
    failedTests++;
  }
}

// Helper to create an isolated local computer database instance
function createLocalComputerDatabase(dbFilePath: string) {
  const db = new Database(dbFilePath);
  db.pragma('journal_mode = WAL');

  // Create local schema
  db.exec(`
    CREATE TABLE IF NOT EXISTS local_metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_patients (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      phone TEXT,
      created_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_consultations (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      patient_id TEXT NOT NULL,
      diagnosis TEXT NOT NULL,
      created_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL,
      data_json TEXT NOT NULL
    );
  `);

  return {
    getDbInstance: () => db,
    getDatabase: () => {
      const patients = db.prepare('SELECT data_json FROM local_patients').all().map((r: any) => JSON.parse(r.data_json));
      const consultations = db.prepare('SELECT data_json FROM local_consultations').all().map((r: any) => JSON.parse(r.data_json));
      const users = db.prepare('SELECT data_json FROM local_users').all().map((r: any) => JSON.parse(r.data_json));
      const metaRow = db.prepare("SELECT value FROM local_metadata WHERE key = 'settings'").get() as any;
      const settings = metaRow ? JSON.parse(metaRow.value) : { clinicName: 'Cabinet Médical' };

      return {
        success: true,
        data: {
          settings,
          patients,
          consultations,
          prescriptions: [],
          medications: [],
          appointments: [],
          waitingQueue: [],
          medicalDocuments: [],
          medicalActs: [],
          billingRecords: [],
          internalMessages: [],
          users,
          patientMedicalHistories: [],
          patientVitalEntries: [],
          clinicalTemplates: [],
          medicalAttachments: [],
          labCatalogues: [],
          labPanels: [],
        },
      };
    },
    saveDatabase: (dbData: any) => {
      const tx = db.transaction(() => {
        if (dbData.settings) {
          db.prepare(`
            INSERT INTO local_metadata (key, value)
            VALUES ('settings', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
          `).run(JSON.stringify(dbData.settings));
        }

        if (Array.isArray(dbData.patients)) {
          for (const p of dbData.patients) {
            db.prepare(`
              INSERT INTO local_patients (id, reference, first_name, last_name, phone, created_at, data_json)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                first_name = excluded.first_name,
                last_name = excluded.last_name,
                phone = excluded.phone,
                data_json = excluded.data_json
            `).run(p.id, p.reference || p.id, p.firstName, p.lastName, p.phone || '', p.createdAt || new Date().toISOString(), JSON.stringify(p));
          }
        }

        if (Array.isArray(dbData.consultations)) {
          for (const c of dbData.consultations) {
            db.prepare(`
              INSERT INTO local_consultations (id, reference, patient_id, diagnosis, created_at, data_json)
              VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                diagnosis = excluded.diagnosis,
                data_json = excluded.data_json
            `).run(c.id, c.reference || c.id, c.patientId, c.diagnosis || '', c.createdAt || new Date().toISOString(), JSON.stringify(c));
          }
        }

        if (Array.isArray(dbData.users)) {
          for (const u of dbData.users) {
            db.prepare(`
              INSERT INTO local_users (id, username, role, data_json)
              VALUES (?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                role = excluded.role,
                data_json = excluded.data_json
            `).run(u.id, u.username, u.role, JSON.stringify(u));
          }
        }
      });
      tx();
      return { success: true };
    },
    close: () => db.close(),
  };
}

async function run() {
  console.log('========================================================================');
  console.log('   MEDIFLOW DZ — THREE INDEPENDENT COMPUTERS CLINIC SYNC TEST           ');
  console.log('   Real HTTP Server + 3 Separate Local SQLite Databases                 ');
  console.log('========================================================================\n');

  const LICENSE_KEY = 'MEDI-2026-MULTI-CLINIC-KEY';

  // Create isolated temp directories
  const baseTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-3-computers-'));
  const centralDbPath = path.join(baseTmp, 'central-authoritative.db');
  const compADir = path.join(baseTmp, 'computer-A');
  const compBDir = path.join(baseTmp, 'computer-B');
  const compCDir = path.join(baseTmp, 'computer-C');

  fs.mkdirSync(compADir);
  fs.mkdirSync(compBDir);
  fs.mkdirSync(compCDir);

  const compADbPath = path.join(compADir, 'local-sqlite-A.db');
  const compBDbPath = path.join(compBDir, 'local-sqlite-B.db');
  const compCDbPath = path.join(compCDir, 'local-sqlite-C.db');

  console.log(`📁 Central Server Database: ${centralDbPath}`);
  console.log(`💻 Computer A Database:     ${compADbPath}`);
  console.log(`💻 Computer B Database:     ${compBDbPath}`);
  console.log(`💻 Computer C Database:     ${compCDbPath}\n`);

  // 1. Start Authoritative Central Backend HTTP Server on a dynamic port
  console.log('--- Phase 1: Start Authoritative Central Backend Server ---');
  const serverInstance = await startCentralBackendHttpServer(0, centralDbPath);
  console.log(`🚀 Central Server listening on ${serverInstance.url}`);
  assert(serverInstance.port > 0, 'Central Server started successfully on real dynamic TCP port');

  // Initialize 3 independent local databases
  const localDbA = createLocalComputerDatabase(compADbPath);
  const localDbB = createLocalComputerDatabase(compBDbPath);
  const localDbC = createLocalComputerDatabase(compCDbPath);

  // Initialize 3 independent clients pointing to the central server
  const clientA = new ClinicSyncClient({
    backendUrl: serverInstance.url,
    localDatabase: localDbA,
    deviceId: 'HARDWARE-ID-COMPUTER-A-ADMIN',
  });

  const clientB = new ClinicSyncClient({
    backendUrl: serverInstance.url,
    localDatabase: localDbB,
    deviceId: 'HARDWARE-ID-COMPUTER-B-SECRETARY',
  });

  const clientC = new ClinicSyncClient({
    backendUrl: serverInstance.url,
    localDatabase: localDbC,
    deviceId: 'HARDWARE-ID-COMPUTER-C-DOCTOR',
  });

  // -------------------------------------------------------------
  // Phase 1b: Invalid Licence Keys Rejected
  // -------------------------------------------------------------
  console.log('\n--- Phase 1b: Invalid, Fake & Expired Licence Keys Rejected ---');
  const invalidKeyRes = await clientA.activateLicense('INVALID-KEY-0000', 'Poste-Test');
  assert(invalidKeyRes.valid === false, 'Invalid licence key is firmly rejected');
  const expiredKeyRes = await clientA.activateLicense('EXPIRED-KEY-2020', 'Poste-Test');
  assert(expiredKeyRes.valid === false, 'Expired licence key is firmly rejected');

  // Calling setupInitialClinic without activating licence first (missing setupAuthorizationToken) is rejected
  const unauthSetup = await clientA.setupInitialClinic({
    licenseKey: LICENSE_KEY,
    deviceId: 'HARDWARE-ID-COMPUTER-A-ADMIN',
    clinic: { clinicName: 'Unauthorized Clinic', doctorName: 'Dr. Rogue' },
    admin: { username: 'rogue_admin', fullName: 'Rogue', password: 'RoguePassword123!' },
  });
  assert(unauthSetup.success === false, 'setupInitialClinic rejected when called without valid setupAuthorizationToken');

  // -------------------------------------------------------------
  // Phase 2: Computer A — Initial Activation & Clinic Creation
  // -------------------------------------------------------------
  console.log('\n--- Phase 2: Computer A — Unused Licence Activation & Clinic Setup ---');
  const actResA = await clientA.activateLicense(LICENSE_KEY, 'Poste-Bureau-DrBenali (Computer A)');
  assert(actResA.success === true, 'Computer A activates unused licence key');
  assert(actResA.isNewClinic === true, 'Server confirms licence is for a NEW clinic');
  assert(actResA.isExistingClinic === false, 'Not flagged as existing clinic yet');
  assert(Boolean(actResA.setupAuthorizationToken), 'Server issues one-time setupAuthorizationToken');

  const setupRes = await clientA.setupInitialClinic({
    licenseKey: LICENSE_KEY,
    deviceId: 'HARDWARE-ID-COMPUTER-A-ADMIN',
    deviceName: 'Poste-Bureau-DrBenali (Computer A)',
    clinic: {
      clinicName: 'Cabinet Médical El Hana',
      doctorName: 'Dr. Amine Benali',
      specialty: 'Cardiologie & Médecine Interne',
      phone: '0550123456',
      wilaya: '16 - Alger',
      address: 'Didouche Mourad, Alger',
      licenseKey: LICENSE_KEY,
    },
    admin: {
      username: 'admin_benali',
      fullName: 'Dr. Amine Benali',
      password: 'AdminPassword2026!',
    },
  });

  assert(setupRes.success === true, 'Computer A completes initial clinic setup');
  assert(Boolean(setupRes.sessionToken), 'Admin session token received from Central Server');
  const adminToken = setupRes.sessionToken;

  // Duplicate clinic setup with the same licence is rejected
  const duplicateSetup = await clientB.setupInitialClinic({
    licenseKey: LICENSE_KEY,
    deviceId: 'HARDWARE-ID-COMPUTER-B-SECRETARY',
    clinic: { clinicName: 'Duplicate Clinic', doctorName: 'Dr. Dup' },
    admin: { username: 'dup_admin', fullName: 'Dup', password: 'DupPassword2026!' },
  });
  assert(duplicateSetup.success === false, 'Duplicate clinic setup for the same licence is firmly rejected');

  // Verify Computer A's local DB is hydrated, but Computers B & C are still empty
  const dbAInitial = localDbA.getDatabase();
  const dbBInitial = localDbB.getDatabase();
  const dbCInitial = localDbC.getDatabase();
  assert(dbAInitial.data.settings.clinicName === 'Cabinet Médical El Hana', 'Computer A local DB has clinic settings');
  assert(dbAInitial.data.users.length === 1, 'Computer A local DB has 1 user (Admin)');
  assert(dbBInitial.data.patients.length === 0, 'Computer B local DB is completely independent & empty');
  assert(dbCInitial.data.patients.length === 0, 'Computer C local DB is completely independent & empty');

  // -------------------------------------------------------------
  // Phase 3: Computer A Admin Creates Staff Accounts
  // -------------------------------------------------------------
  console.log('\n--- Phase 3: Computer A Admin Creates Staff Accounts ---');
  const createSecRes = await clientA.createUser(
    adminToken,
    {
      username: 'sec_fatima',
      displayName: 'Fatima Zohra (Secrétaire)',
      role: 'SECRETARY',
    },
    'SecFatima2026!'
  );
  assert(createSecRes.success === true, 'Admin on Computer A creates Secretary account "sec_fatima"');

  const createDocRes = await clientA.createUser(
    adminToken,
    {
      username: 'dr_mourad',
      displayName: 'Dr. Mourad Kaci',
      role: 'DOCTOR',
    },
    'DocMourad2026!'
  );
  assert(createDocRes.success === true, 'Admin on Computer A creates Doctor account "dr_mourad"');

  // -------------------------------------------------------------
  // Phase 4: Computer B (Secretary) — Second Activation with Same Licence
  // -------------------------------------------------------------
  console.log('\n--- Phase 4: Computer B — Second Activation Recognizes Existing Clinic ---');
  const actResB = await clientB.activateLicense(LICENSE_KEY, 'Poste-Reception-Accueil (Computer B)');
  assert(actResB.success === true, 'Computer B checks the same licence key');
  assert(actResB.isExistingClinic === true, 'Server detects licence is already claimed by a clinic');
  assert(actResB.requiresEmployeeLogin === true, 'Triggers employee login workflow (not "already used" error)');
  assert(actResB.clinic?.clinicName === 'Cabinet Médical El Hana', 'Identifies correct clinic name');

  // Verify invalid credentials rejected
  const badAuthB = await clientB.authorizeDevice({
    licenseKey: LICENSE_KEY,
    deviceId: 'HARDWARE-ID-COMPUTER-B-SECRETARY',
    username: 'sec_fatima',
    password: 'wrong_password_123',
  });
  assert(badAuthB.success === false, 'Invalid password correctly rejected on Computer B');

  // Secretary logs in with valid credentials
  const goodAuthB = await clientB.authorizeDevice({
    licenseKey: LICENSE_KEY,
    deviceId: 'HARDWARE-ID-COMPUTER-B-SECRETARY',
    deviceName: 'Poste-Reception-Accueil (Computer B)',
    username: 'sec_fatima',
    password: 'SecFatima2026!',
  });
  assert(goodAuthB.success === true, 'Secretary successfully logs in on Computer B');
  assert(goodAuthB.user?.role === 'SECRETARY', 'Session role is SECRETARY on Computer B');
  const secToken = goodAuthB.token;

  // Verify Computer B's local database was hydrated from central server
  const dbBAfterAuth = localDbB.getDatabase();
  assert(dbBAfterAuth.data.settings.clinicName === 'Cabinet Médical El Hana', 'Computer B local DB synced clinic settings');
  assert(dbBAfterAuth.data.users.length >= 2, 'Computer B local DB synced clinic user accounts');

  // -------------------------------------------------------------
  // Phase 5: Secretary on Computer B Registers a Patient & Syncs
  // -------------------------------------------------------------
  console.log('\n--- Phase 5: Secretary on Computer B Registers Patient & Syncs Up ---');
  const newPatient = {
    id: 'pat-nadia-001',
    reference: 'PAT-2026-0881',
    firstName: 'Nadia',
    lastName: 'Khelifi',
    phone: '0661998877',
    gender: 'FEMALE',
    dateOfBirth: '1988-11-23',
    createdAt: new Date().toISOString(),
  };

  // Save into Computer B's local database
  localDbB.saveDatabase({ patients: [newPatient] });
  assert(localDbB.getDatabase().data.patients.length === 1, 'Patient saved into Computer B local SQLite database');

  // Computer B syncs up to Central Server
  const syncResB = await clientB.syncUp(secToken);
  assert(syncResB.success === true, 'Computer B pushed new patient to Central Server');

  // Verify Computer C does NOT have the patient yet (isolated local storage!)
  assert(localDbC.getDatabase().data.patients.length === 0, 'Computer C local DB still isolated & has 0 patients');

  // -------------------------------------------------------------
  // Phase 6: Computer C (Doctor) — Activation, Login & Shared Patient Record
  // -------------------------------------------------------------
  console.log('\n--- Phase 6: Computer C (Doctor) Activates, Logs in & Sees Patient ---');
  const actResC = await clientC.activateLicense(LICENSE_KEY, 'Poste-Consultation-DrKaci (Computer C)');
  assert(actResC.success === true, 'Computer C validates licence');
  assert(actResC.isExistingClinic === true, 'Computer C recognizes existing clinic');

  const authResC = await clientC.authorizeDevice({
    licenseKey: LICENSE_KEY,
    deviceId: 'HARDWARE-ID-COMPUTER-C-DOCTOR',
    deviceName: 'Poste-Consultation-DrKaci (Computer C)',
    username: 'dr_mourad',
    password: 'DocMourad2026!',
  });
  assert(authResC.success === true, 'Doctor successfully authorized on Computer C');
  assert(authResC.user?.role === 'DOCTOR', 'Session role is DOCTOR on Computer C');
  const docToken = authResC.token;

  // Verify Computer C received the patient created by Secretary on Computer B!
  const dbCAfterSync = localDbC.getDatabase();
  assert(dbCAfterSync.data.patients.length === 1, 'Computer C local DB now has 1 patient');
  const foundPatOnC = dbCAfterSync.data.patients.find((p: any) => p.id === 'pat-nadia-001');
  assert(Boolean(foundPatOnC), 'Patient registered by Secretary on Computer B is present on Computer C');
  assert(foundPatOnC?.firstName === 'Nadia', 'Patient first name matches on Computer C');

  // Doctor on Computer C creates a consultation for patient Nadia
  const newConsultation = {
    id: 'cs-nadia-001',
    reference: 'CS-2026-0881',
    patientId: 'pat-nadia-001',
    diagnosis: 'Hypertension artérielle modérée',
    date: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };

  localDbC.saveDatabase({ consultations: [newConsultation] });
  assert(localDbC.getDatabase().data.consultations.length === 1, 'Consultation saved in Computer C local database');

  // Computer C syncs up to Central Server
  const syncResC = await clientC.syncUp(docToken);
  assert(syncResC.success === true, 'Computer C pushed consultation to Central Server');

  // -------------------------------------------------------------
  // Phase 7: Computer A Pulls Updates & Verifies Multi-Device Consistency
  // -------------------------------------------------------------
  console.log('\n--- Phase 7: Computer A Syncs Down & Verifies Complete Clinical Record ---');
  const syncResA = await clientA.syncDown(adminToken);
  assert(syncResA.success === true, 'Computer A synced latest data from Central Server');

  const dbAFinal = localDbA.getDatabase();
  assert(dbAFinal.data.patients.some((p: any) => p.id === 'pat-nadia-001'), 'Computer A sees patient created by Computer B');
  assert(dbAFinal.data.consultations.some((c: any) => c.id === 'cs-nadia-001'), 'Computer A sees consultation created by Computer C');

  // -------------------------------------------------------------
  // Phase 8: Multi-Device Management & Access Revocation
  // -------------------------------------------------------------
  console.log('\n--- Phase 8: Admin Manages Connected Devices & Tests Access Revocation ---');
  const devicesRes = await clientA.getDevices(adminToken);
  assert(devicesRes.success === true, 'Admin retrieves registered clinic devices');
  assert(devicesRes.devices?.length === 3, 'Exactly 3 devices registered (Computers A, B, and C)');

  const devA = devicesRes.devices?.find((d: any) => d.deviceId === 'HARDWARE-ID-COMPUTER-A-ADMIN');
  const devB = devicesRes.devices?.find((d: any) => d.deviceId === 'HARDWARE-ID-COMPUTER-B-SECRETARY');
  const devC = devicesRes.devices?.find((d: any) => d.deviceId === 'HARDWARE-ID-COMPUTER-C-DOCTOR');
  assert(devA?.status === 'active', 'Computer A status is active');
  assert(devB?.status === 'active', 'Computer B status is active');
  assert(devC?.status === 'active', 'Computer C status is active');

  // Computer A Admin resets Doctor password (requires admin password verification)
  console.log('\n--- Admin Password Reset & Forced Password Change on Computer C ---');
  const resetWithoutAdminPwd = await clientA.adminResetPassword(adminToken, {
    employeeUserId: createDocRes.user.id,
  });
  assert(resetWithoutAdminPwd.success === false, 'Admin password reset rejected when adminPassword is missing');

  const resetWithGoodAdminPwd = await clientA.adminResetPassword(adminToken, {
    employeeUserId: createDocRes.user.id,
    adminPassword: 'AdminPassword2026!',
  });
  assert(resetWithGoodAdminPwd.success === true, 'Admin resets Doctor password after verifying admin password');
  assert(Boolean(resetWithGoodAdminPwd.temporaryPassword), 'Temporary password generated for Doctor');

  // Doctor logs in with temporary password -> mustChangePassword = true
  const tempLoginC = await clientC.authorizeDevice({
    licenseKey: LICENSE_KEY,
    deviceId: 'HARDWARE-ID-COMPUTER-C-DOCTOR',
    username: 'dr_mourad',
    password: resetWithGoodAdminPwd.temporaryPassword,
  });
  assert(tempLoginC.success === true && tempLoginC.mustChangePassword === true, 'Doctor login with temporary password requires forced password change');

  // Doctor completes forced password change
  const forcedChangeRes = await clientC.completeForcedPasswordChange({
    temporaryToken: tempLoginC.temporaryToken,
    newPassword: 'DocMouradNewPassword2026!',
  });
  assert(forcedChangeRes.success === true, 'Doctor completes forced password change');

  // Computer A Admin deactivates Secretary account
  console.log('\n--- Deactivating Secretary Account ---');
  const deactRes = await clientA.toggleUserActive(adminToken, createSecRes.user.id, false);
  assert(deactRes.success === true, 'Admin successfully deactivates Secretary account');

  // Active Secretary session token is immediately invalidated
  const valDeactSec = await clientB.validateSession(secToken);
  assert(valDeactSec.valid === false, 'Deactivated Secretary active session is immediately revoked');

  // Subsequent login by Secretary is blocked
  const blockedSecAuth = await clientB.authorizeDevice({
    licenseKey: LICENSE_KEY,
    deviceId: 'HARDWARE-ID-COMPUTER-B-SECRETARY',
    username: 'sec_fatima',
    password: 'SecFatima2026!',
  });
  assert(blockedSecAuth.success === false, 'Deactivated Secretary login is firmly rejected');
  assert(blockedSecAuth.error?.includes('désactivé'), 'Error explicitly states account is deactivated');

  // Computer A Admin revokes Computer B device
  console.log('\n--- Revoking Computer B Device Access ---');
  const revokeDevRes = await clientA.revokeDevice(adminToken, 'HARDWARE-ID-COMPUTER-B-SECRETARY');
  assert(revokeDevRes.success === true, 'Admin successfully revokes Computer B device');

  // Subsequent sync or authentication on Computer B is rejected
  const revokedAttemptB = await clientB.authorizeDevice({
    licenseKey: LICENSE_KEY,
    deviceId: 'HARDWARE-ID-COMPUTER-B-SECRETARY',
    username: 'dr_mourad', // Even with active doctor credentials
    password: 'DocMouradNewPassword2026!',
  });
  assert(revokedAttemptB.success === false, 'Access rejected on revoked Computer B device');
  assert(revokedAttemptB.isRevoked === true, 'Server flags isRevoked = true for Computer B');

  // Computer C and Computer A remain active and unrestricted
  const verifyDevC = await clientC.syncDown(forcedChangeRes.token);
  assert(verifyDevC.success === true, 'Computer C continues to sync normally');

  // Simulate Computer C restart: real electron/database.cjs + electron/auth.cjs setup status check
  console.log('\n--- Phase 8b: Computer C Restart Persistence & Setup Status Check ---');
  const realDbPathC = path.join(compCDir, 'real-mediflow-C.db');
  const realDatabase = require('../electron/database.cjs');
  const realAuth = require('../electron/auth.cjs');
  realDatabase.initDatabase(realDbPathC);
  const restartClientC = new ClinicSyncClient({
    backendUrl: serverInstance.url,
    localDatabase: realDatabase,
    deviceId: 'HARDWARE-ID-COMPUTER-C-DOCTOR',
  });
  const restartAuthC = await restartClientC.authorizeDevice({
    licenseKey: LICENSE_KEY,
    deviceId: 'HARDWARE-ID-COMPUTER-C-DOCTOR',
    deviceName: 'Poste-Consultation-DrKaci (Computer C)',
    username: 'dr_mourad',
    password: 'DocMouradNewPassword2026!',
  });
  assert(restartAuthC.success === true, 'Computer C reconnects cleanly after restart');
  const setupStatusAfterJoin = realAuth.checkSetupStatus();
  assert(
    setupStatusAfterJoin.isSetupComplete === true,
    'Computer C checkSetupStatus().isSetupComplete === true (FirstRunSetupWizard never appears on employee computer)'
  );

  // -------------------------------------------------------------
  // Phase 9: Clean Up
  // -------------------------------------------------------------
  localDbA.close();
  localDbB.close();
  localDbC.close();
  await serverInstance.close();

  try {
    fs.rmSync(baseTmp, { recursive: true, force: true });
  } catch {}

  console.log('\n========================================================================');
  console.log(`   MULTI-DEVICE TEST COMPLETE: ${passedTests} passed, ${failedTests} failed`);
  console.log('========================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal multi-device test error:', err);
  process.exit(1);
});
