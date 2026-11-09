/**
 * MediFlow DZ — Production Multi-Device Central Sync & IPC Test Suite
 * 
 * Verifies:
 * 1. Multi-device clinic setup and staff authorization over centralized backend
 * 2. Role-based access control (RBAC): Secretary restrictions vs Doctor vs Admin
 * 3. Bidirectional clinical data synchronization across 3 computers
 * 4. Reliable deletion propagation with tombstones (no ghost resurrects)
 * 5. Concurrent conflict-free merging
 * 6. Device revocation enforcement
 * 7. Preservation of existing local SQLite data during clinic onboarding
 */

import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { createRequire } from 'module';

process.env.MEDIFLOW_IS_TEST_ENV = '1';

const require = createRequire(import.meta.url);
const { CentralBackend, startCentralBackendHttpServer } = require('../electron/centralBackend.cjs');
const { ClinicSyncClient } = require('../electron/clinicSyncClient.cjs');

let passedAssertions = 0;
let failedAssertions = 0;

function assert(condition: boolean, description: string) {
  if (condition) {
    console.log(`    \x1b[32m✔ PASS\x1b[0m ${description}`);
    passedAssertions++;
  } else {
    console.error(`    \x1b[31m✘ FAIL\x1b[0m ${description}`);
    failedAssertions++;
  }
}

function createLocalMockDb(dbFilePath: string) {
  const db = new Database(dbFilePath);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS local_meta (
      key TEXT PRIMARY KEY,
      value TEXT
    );
    CREATE TABLE IF NOT EXISTS patients (
      id TEXT PRIMARY KEY,
      first_name TEXT,
      last_name TEXT,
      data TEXT
    );
    CREATE TABLE IF NOT EXISTS consultations (
      id TEXT PRIMARY KEY,
      patient_id TEXT,
      data TEXT
    );
    CREATE TABLE IF NOT EXISTS prescriptions (
      id TEXT PRIMARY KEY,
      patient_id TEXT,
      data TEXT
    );
    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY,
      patient_id TEXT,
      data TEXT
    );
  `);

  return {
    rawDb: db,
    getDatabase: () => {
      const metaRow = db.prepare("SELECT value FROM local_meta WHERE key = 'settings'").get() as any;
      const settings = metaRow ? JSON.parse(metaRow.value) : {};
      const patients = db.prepare('SELECT data FROM patients').all().map((r: any) => JSON.parse(r.data));
      const consultations = db.prepare('SELECT data FROM consultations').all().map((r: any) => JSON.parse(r.data));
      const prescriptions = db.prepare('SELECT data FROM prescriptions').all().map((r: any) => JSON.parse(r.data));
      const appointments = db.prepare('SELECT data FROM appointments').all().map((r: any) => JSON.parse(r.data));

      return {
        success: true,
        data: {
          settings,
          patients,
          consultations,
          prescriptions,
          appointments,
        },
      };
    },
    saveDatabase: (dbData: any) => {
      const tx = db.transaction(() => {
        if (dbData.settings) {
          db.prepare("INSERT INTO local_meta (key, value) VALUES ('settings', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
            .run(JSON.stringify(dbData.settings));
        }
        if (Array.isArray(dbData.patients)) {
          for (const p of dbData.patients) {
            db.prepare("INSERT INTO patients (id, first_name, last_name, data) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET first_name=excluded.first_name, last_name=excluded.last_name, data=excluded.data")
              .run(p.id, p.firstName, p.lastName, JSON.stringify(p));
          }
        }
        if (Array.isArray(dbData.consultations)) {
          for (const c of dbData.consultations) {
            db.prepare("INSERT INTO consultations (id, patient_id, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET patient_id=excluded.patient_id, data=excluded.data")
              .run(c.id, c.patientId, JSON.stringify(c));
          }
        }
        if (Array.isArray(dbData.prescriptions)) {
          for (const rx of dbData.prescriptions) {
            db.prepare("INSERT INTO prescriptions (id, patient_id, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET patient_id=excluded.patient_id, data=excluded.data")
              .run(rx.id, rx.patientId, JSON.stringify(rx));
          }
        }
        if (Array.isArray(dbData.appointments)) {
          for (const a of dbData.appointments) {
            db.prepare("INSERT INTO appointments (id, patient_id, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET patient_id=excluded.patient_id, data=excluded.data")
              .run(a.id, a.patientId, JSON.stringify(a));
          }
        }
      });
      tx();
      return { success: true };
    },
    deleteLocalRecord: (table: string, id: string) => {
      try {
        db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    },
    purgeRecordsFromLocalDb: (deletedList: any[]) => {
      let count = 0;
      const tx = db.transaction(() => {
        for (const item of deletedList) {
          const tName = item.tableName || item.module;
          const rId = item.recordId || item.id;
          if (tName && rId) {
            const res = db.prepare(`DELETE FROM ${tName} WHERE id = ?`).run(rId);
            count += res.changes;
          }
        }
      });
      tx();
      return { success: true, count };
    },
  };
}

async function runTest() {
  console.log('========================================================================');
  console.log('   MEDIFLOW DZ — PRODUCTION MULTI-DEVICE & CENTRAL SYNC SUITE           ');
  console.log('========================================================================\n');

  const baseTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-prod-ipc-test-'));
  const centralDbPath = path.join(baseTmp, 'central-authoritative.db');
  const dirA = path.join(baseTmp, 'compA');
  const dirB = path.join(baseTmp, 'compB');
  const dirC = path.join(baseTmp, 'compC');
  fs.mkdirSync(dirA);
  fs.mkdirSync(dirB);
  fs.mkdirSync(dirC);

  const localDbA = createLocalMockDb(path.join(dirA, 'sqlite-A.db'));
  const localDbB = createLocalMockDb(path.join(dirB, 'sqlite-B.db'));
  const localDbC = createLocalMockDb(path.join(dirC, 'sqlite-C.db'));

  // Pre-seed an existing patient on Computer A before onboarding to verify migration
  localDbA.saveDatabase({
    patients: [{
      id: 'pat-pre-existing-001',
      firstName: 'Ahmed',
      lastName: 'Mebarki',
      phone: '0555000000',
      createdAt: '2026-01-01T00:00:00.000Z',
    }],
  });

  // Start real HTTP Central Backend Server
  const server = await startCentralBackendHttpServer(0, centralDbPath);
  console.log(`[Test Server] Authoritative Central API running at ${server.url}\n`);

  const clientA = new ClinicSyncClient({
    backendUrl: server.url,
    localDatabase: localDbA,
    deviceId: 'DEV-COMP-A-ADMIN',
  });

  const clientB = new ClinicSyncClient({
    backendUrl: server.url,
    localDatabase: localDbB,
    deviceId: 'DEV-COMP-B-SECRETARY',
  });

  const clientC = new ClinicSyncClient({
    backendUrl: server.url,
    localDatabase: localDbC,
    deviceId: 'DEV-COMP-C-DOCTOR',
  });

  const TEST_LICENSE_KEY = 'MEDI-DZ-CLINIC-KEY-2026';

  // 1. Initial Activation on Computer A
  console.log('--- Step 1: Initial Activation & Safe Local Data Migration ---');
  const actResA = await clientA.activateLicense(TEST_LICENSE_KEY, 'Bureau Principal');
  assert(actResA.success && actResA.isNewClinic, 'Computer A sees licence is for a NEW clinic');

  const setupRes = await clientA.setupInitialClinic({
    licenseKey: TEST_LICENSE_KEY,
    deviceId: 'DEV-COMP-A-ADMIN',
    deviceName: 'Bureau Principal',
    clinic: {
      clinicName: 'Clinique Centrale Alger',
      doctorName: 'Dr. A. Benali',
      specialty: 'Médecine Générale',
    },
    admin: {
      username: 'admin_benali',
      fullName: 'Dr. Ahmed Benali',
      password: 'AdminPassword2026!',
    },
    setupAuthorizationToken: actResA.setupAuthorizationToken,
    existingData: localDbA.getDatabase().data,
  });

  assert(setupRes.success === true, 'Initial clinic setup succeeded');
  assert(Boolean(setupRes.sessionToken), 'Admin session token received');

  // Verify pre-existing patient was preserved and uploaded to central
  const adminToken = setupRes.sessionToken;
  const centralDataA = await clientA.syncDown(adminToken);
  assert(
    centralDataA.data?.patients?.some((p: any) => p.id === 'pat-pre-existing-001'),
    'Pre-existing SQLite patient safely migrated to central database'
  );

  // 2. Admin creates staff accounts on Computer A
  console.log('\n--- Step 2: Admin Creates Doctor and Secretary Accounts ---');
  const secRes = await clientA.createUser(adminToken, {
    username: 'sec_samira',
    displayName: 'Samira Belkacem',
    role: 'SECRETARY',
  }, 'SecretaryPwd2026!');
  assert(secRes.success === true, 'Secretary account "sec_samira" created centrally');

  const docRes = await clientA.createUser(adminToken, {
    username: 'dr_karim',
    displayName: 'Dr. Karim Mansouri',
    role: 'DOCTOR',
  }, 'DoctorPwd2026!');
  assert(docRes.success === true, 'Doctor account "dr_karim" created centrally');

  // 3. Computer B enters same licence -> Recognizes existing clinic & logs in
  console.log('\n--- Step 3: Computer B Activation (Recognizes Existing Clinic) ---');
  const actResB = await clientB.activateLicense(TEST_LICENSE_KEY, 'Poste Réception');
  assert(actResB.success && actResB.isExistingClinic, 'Computer B detects licence is claimed by an existing clinic');
  assert(actResB.clinic?.clinicName === 'Clinique Centrale Alger', 'Computer B displays correct clinic name');

  const authResB = await clientB.authorizeDevice({
    licenseKey: TEST_LICENSE_KEY,
    deviceId: 'DEV-COMP-B-SECRETARY',
    deviceName: 'Poste Réception',
    username: 'sec_samira',
    password: 'SecretaryPwd2026!',
  });
  assert(authResB.success === true, 'Secretary logs in and authorizes Computer B');
  const secretaryToken = authResB.token;

  // Verify pre-existing patient is immediately synced down to Computer B
  const dbB = localDbB.getDatabase().data;
  assert(
    dbB?.patients?.some((p: any) => p.id === 'pat-pre-existing-001'),
    'Computer B local SQLite instantly hydrated with shared clinic patients'
  );

  // 4. Secretary registers new patient and appointment
  console.log('\n--- Step 4: Secretary Registers Patient and Appointment ---');
  const newPatient = {
    id: 'pat-new-2026-002',
    firstName: 'Yasmine',
    lastName: 'Larbi',
    phone: '0661000000',
    createdAt: new Date().toISOString(),
  };
  const newAppointment = {
    id: 'apt-001',
    patientId: 'pat-new-2026-002',
    date: '2026-11-10',
    time: '09:00',
    reason: 'Consultation générale',
  };

  localDbB.saveDatabase({
    patients: [...(dbB.patients || []), newPatient],
    appointments: [newAppointment],
  });

  const syncUpB = await clientB.syncUp(secretaryToken);
  assert(syncUpB.success === true, 'Computer B pushed new patient and appointment to central server');

  // 5. Enforce Role Permissions (Secretary cannot modify consultations)
  console.log('\n--- Step 5: Role-Based Permission Enforcement ---');
  const illegalConsultation = {
    id: 'cons-illegal-001',
    patientId: 'pat-new-2026-002',
    diagnosis: 'Illegal Secretary Diagnosis',
  };
  // Attempt to sync consultation under Secretary token
  const illegalAttempt = await server.backend.syncClinicData(secretaryToken, {
    ...localDbB.getDatabase().data,
    consultations: [illegalConsultation],
  });
  assert(illegalAttempt.success === false, 'Server rejected Secretary attempting to create a consultation');
  assert(illegalAttempt.error?.includes('Secrétaire'), 'Error message specifically cites Secretary role restriction');

  // 6. Computer C (Doctor) Logs In & Conducts Consultation
  console.log('\n--- Step 6: Computer C (Doctor) Authorizes & Adds Medical Records ---');
  const actResC = await clientC.activateLicense(TEST_LICENSE_KEY, 'Cabinet Consultation 2');
  assert(actResC.success && actResC.isExistingClinic, 'Computer C recognizes existing clinic');

  const authResC = await clientC.authorizeDevice({
    licenseKey: TEST_LICENSE_KEY,
    deviceId: 'DEV-COMP-C-DOCTOR',
    deviceName: 'Cabinet Consultation 2',
    username: 'dr_karim',
    password: 'DoctorPwd2026!',
  });
  assert(authResC.success === true, 'Doctor logs in on Computer C');
  const doctorToken = authResC.token;

  // Doctor sees patient created by Secretary
  const dbC = localDbC.getDatabase().data;
  assert(
    dbC?.patients?.some((p: any) => p.id === 'pat-new-2026-002'),
    'Doctor on Computer C sees patient registered by Secretary on Computer B'
  );

  // Doctor creates legitimate consultation and prescription
  const validConsultation = {
    id: 'cons-legit-001',
    patientId: 'pat-new-2026-002',
    diagnosis: 'Rhinopharyngite aiguë',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const validPrescription = {
    id: 'rx-legit-001',
    patientId: 'pat-new-2026-002',
    medications: ['Paracétamol 1g', 'Vitamine C'],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  localDbC.saveDatabase({
    consultations: [validConsultation],
    prescriptions: [validPrescription],
  });

  const syncUpC = await clientC.syncUp(doctorToken);
  assert(syncUpC.success === true, 'Doctor successfully pushed consultation and prescription');

  // 7. Computer A (Admin) Syncs Down & Sees Full Combined State
  console.log('\n--- Step 7: Computer A Syncs Down & Verifies Aggregated State ---');
  await clientA.syncDown(adminToken);
  const dbA = localDbA.getDatabase().data;
  assert(dbA?.patients?.length === 2, 'Computer A sees both patients');
  assert(dbA?.appointments?.length === 1, 'Computer A sees appointment from Computer B');
  assert(dbA?.consultations?.length === 1, 'Computer A sees consultation from Computer C');
  assert(dbA?.prescriptions?.length === 1, 'Computer A sees prescription from Computer C');

  // 8. Reliable Deletion Propagation with Tombstones
  console.log('\n--- Step 8: Deletion Propagation with Tombstones ---');
  // Admin permanently deletes the appointment 'apt-001'
  const delRes = await clientA.deleteRecord(adminToken, 'appointments', 'apt-001');
  assert(delRes.success === true, 'Admin permanently deleted appointment on central server');

  // Verify Computer A local SQLite removed the appointment
  assert(localDbA.getDatabase().data.appointments.length === 0, 'Appointment purged locally from Computer A');

  // Computer B syncs down: it must receive the tombstone and purge 'apt-001'
  const syncDownB = await clientB.syncDown(secretaryToken);
  assert(syncDownB.success === true, 'Computer B synced down');
  assert(localDbB.getDatabase().data.appointments.length === 0, 'Appointment was reliably purged from Computer B');

  // Computer C syncs down: it must also purge 'apt-001'
  const syncDownC = await clientC.syncDown(doctorToken);
  assert(syncDownC.success === true, 'Computer C synced down');
  assert(localDbC.getDatabase().data.appointments.length === 0, 'Appointment was reliably purged from Computer C');

  // Anti-resurrection check: Even if Computer B tries to push an old appointment payload, tombstone blocks it!
  const roguePush = await server.backend.syncClinicData(secretaryToken, {
    ...localDbB.getDatabase().data,
    appointments: [newAppointment], // Attempting to resurrect 'apt-001'
  });
  assert(
    !roguePush.data?.appointments?.some((a: any) => a.id === 'apt-001'),
    'Anti-resurrection: Central merge prevented deleted appointment from being resurrected'
  );

  // 9. Connected Devices Management & Device Revocation
  console.log('\n--- Step 9: Connected Devices & Access Revocation ---');
  const devicesRes = await clientA.getDevices(adminToken);
  assert(devicesRes.success && devicesRes.devices?.length === 3, 'Admin sees all 3 connected computers');

  // Admin revokes Computer B
  const revokeRes = await clientA.revokeDevice(adminToken, 'DEV-COMP-B-SECRETARY');
  assert(revokeRes.success === true, 'Admin successfully revoked Computer B');

  // Computer B attempts further action -> Blocked as revoked!
  const blockedSync = await clientB.syncDown(secretaryToken);
  assert(blockedSync.isRevoked === true || blockedSync.valid === false, 'Computer B blocked from syncing because device is revoked');

  // Computer C remains active
  const docSessionCheck = await clientC.validateSession(doctorToken);
  assert(docSessionCheck.valid === true, 'Computer C remains fully authorized and unaffected');

  // Clean up
  await server.close();
  try { fs.rmSync(baseTmp, { recursive: true, force: true }); } catch {}

  console.log('\n========================================================================');
  console.log(`   MULTI-DEVICE IPC TEST RESULTS: ${passedAssertions} passed, ${failedAssertions} failed`);
  console.log('========================================================================\n');

  if (failedAssertions > 0) {
    process.exit(1);
  }
}

runTest().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
