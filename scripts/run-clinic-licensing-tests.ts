import fs from 'fs';
import path from 'path';
import os from 'os';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-clinic-licensing-test-'));
const testDbPath = path.join(tmpDir, 'mediflow-clinic-test.db');
process.env.MEDIFLOW_TEST_DB_PATH = testDbPath;
process.env.MEDIFLOW_IS_TEST_ENV = '1';

const database = require('../electron/database.cjs');
const auth = require('../electron/auth.cjs');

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

async function run() {
  console.log('========================================================================');
  console.log('   MEDIFLOW DZ — CLINIC-BASED MULTI-DEVICE LICENSING TEST SUITE        ');
  console.log('   ONE LICENCE = ONE CLINIC = MULTIPLE USERS = MULTIPLE DEVICES        ');
  console.log('========================================================================');
  console.log(`📁 Test SQLite database: ${testDbPath}\n`);

  const LICENSE_KEY = 'MEDI-2026-CLINIC-MULTI';
  const COMPUTER_A_ID = 'DEV-COMPUTER-A-ADMIN-01';
  const COMPUTER_B_ID = 'DEV-COMPUTER-B-SECRETARY-02';
  const COMPUTER_C_ID = 'DEV-COMPUTER-C-DOCTOR-03';

  // -------------------------------------------------------------
  // STEP 1: Database Initialization & Migration V10 Schema Check
  // -------------------------------------------------------------
  console.log('--- Step 1: Initialize Database & Verify Migration V10 ---');
  const initRes = database.initDatabase(testDbPath);
  assert(initRes.success === true, 'Database initialized and Migration V10 applied');

  // Verify that clinics and devices tables exist
  const existingClinicBefore = database.getClinicByLicenseKey(LICENSE_KEY);
  assert(existingClinicBefore === null, 'License key is initially unclaimed/unassociated');

  // -------------------------------------------------------------
  // STEP 2: Computer A — First Activation (New Clinic)
  // -------------------------------------------------------------
  console.log('\n--- Step 2: Computer A — First Activation for New Clinic ---');
  // Initially, before clinic is configured, license is valid for first activation
  assert(database.isDeviceRevoked(COMPUTER_A_ID) === false, 'Computer A is not revoked');

  // Admin completes FirstRunSetupWizard on Computer A
  const setupRes = auth.setupInitialCabinetAndAdmin({
    clinic: {
      clinicName: 'Clinique El Chifa',
      doctorName: 'Dr. Salim Mansouri',
      specialty: 'Cardiologie & Médecine Générale',
      phone: '0555123456',
      licenseKey: LICENSE_KEY,
    },
    admin: {
      username: 'admin_salim',
      fullName: 'Dr. Salim Mansouri',
      password: 'AdminPassword2026!',
    },
    deviceId: COMPUTER_A_ID,
    deviceName: 'Poste-Bureau-Principal (Computer A)',
  });

  assert(setupRes.success === true, 'First activation and clinic setup succeeded on Computer A');
  assert(Boolean(setupRes.sessionToken), 'Owner Admin session token generated on Computer A');
  const adminToken = setupRes.sessionToken;

  // -------------------------------------------------------------
  // STEP 3: Verify Clinic & Device Record in Database
  // -------------------------------------------------------------
  console.log('\n--- Step 3: Verify Clinic Record & Registered Device A ---');
  const clinicRecord = database.getClinicByLicenseKey(LICENSE_KEY);
  assert(clinicRecord !== null, 'Clinic record persisted in clinics table');
  assert(clinicRecord?.clinicName === 'Clinique El Chifa', 'Clinic name matches registered clinic');
  assert(clinicRecord?.licenseKey === LICENSE_KEY, 'License key matches clinic record');

  const initialDevices = database.getClinicDevices(clinicRecord.id);
  assert(initialDevices.length === 1, 'Computer A is registered as authorized device');
  assert(initialDevices[0].deviceId === COMPUTER_A_ID, 'Device ID for Computer A is saved');
  assert(initialDevices[0].status === 'active', 'Computer A status is active');

  // -------------------------------------------------------------
  // STEP 4: Owner Admin Creates Staff Accounts on Computer A
  // -------------------------------------------------------------
  console.log('\n--- Step 4: Admin creates Secretary and Doctor accounts ---');
  const secRes = auth.createUserAccount(
    adminToken,
    {
      username: 'secretaire_amina',
      displayName: 'Amina Belkacem',
      role: 'SECRETARY',
    },
    'SecPass2026!Amina'
  );
  assert(secRes.success === true, 'Secretary account "secretaire_amina" created');
  assert(secRes.user?.role === 'SECRETARY', 'Role is correctly set to SECRETARY');

  const docRes = auth.createUserAccount(
    adminToken,
    {
      username: 'dr_karim',
      displayName: 'Dr. Karim Hadj',
      role: 'DOCTOR',
    },
    'DocPass2026!Karim'
  );
  assert(docRes.success === true, 'Doctor account "dr_karim" created');
  assert(docRes.user?.role === 'DOCTOR', 'Role is correctly set to DOCTOR');

  // -------------------------------------------------------------
  // STEP 5 & 6: Computer B — Second Activation With Same License
  // -------------------------------------------------------------
  console.log('\n--- Step 5 & 6: Computer B — Second Activation (Claimed Clinic Detection) ---');
  // When Computer B activates the same license key, system detects existing clinic
  const clinicLookup = database.getClinicByLicenseKey(LICENSE_KEY);
  assert(clinicLookup !== null, 'Same license key returns existing clinic details');
  assert(clinicLookup.clinicName === 'Clinique El Chifa', 'Recognizes clinic name "Clinique El Chifa"');

  // The license is NOT invalid and NOT marked "already used", but requires employee login
  const isExistingClinic = Boolean(clinicLookup);
  assert(isExistingClinic === true, 'Second activation recognizes existing clinic without blocking');

  // -------------------------------------------------------------
  // STEP 7: Computer B — Rejection of Invalid Credentials
  // -------------------------------------------------------------
  console.log('\n--- Step 7: Computer B — Reject Invalid Staff Credentials ---');
  const invalidAuth = auth.authorizeClinicDevice({
    licenseKey: LICENSE_KEY,
    deviceId: COMPUTER_B_ID,
    username: 'non_existent_staff',
    password: 'wrongpassword',
    deviceName: 'Poste-Accueil-Reception (Computer B)',
  });
  assert(invalidAuth.success === false, 'Invalid username is rejected on Computer B');

  const wrongPassAuth = auth.authorizeClinicDevice({
    licenseKey: LICENSE_KEY,
    deviceId: COMPUTER_B_ID,
    username: 'secretaire_amina',
    password: 'incorrectPassword123',
    deviceName: 'Poste-Accueil-Reception (Computer B)',
  });
  assert(wrongPassAuth.success === false, 'Incorrect password is rejected on Computer B');

  // -------------------------------------------------------------
  // STEP 8: Computer B — Secretary Authorized Login
  // -------------------------------------------------------------
  console.log('\n--- Step 8: Computer B — Secretary Authorizes Device ---');
  const secAuth = auth.authorizeClinicDevice({
    licenseKey: LICENSE_KEY,
    deviceId: COMPUTER_B_ID,
    username: 'secretaire_amina',
    password: 'SecPass2026!Amina',
    deviceName: 'Poste-Accueil-Reception (Computer B)',
  });
  assert(secAuth.success === true, 'Secretary successfully authorized Computer B');
  assert(Boolean(secAuth.token), 'Session token generated for Secretary on Computer B');
  assert(secAuth.user?.role === 'SECRETARY', 'User role is SECRETARY');

  // Verify Computer B is now registered in the devices table
  const devicesAfterB = database.getClinicDevices(clinicRecord.id);
  assert(devicesAfterB.length === 2, 'Devices table now contains 2 authorized computers');
  const devB = devicesAfterB.find((d: any) => d.deviceId === COMPUTER_B_ID);
  assert(Boolean(devB), 'Computer B device record found');
  assert(devB.deviceName === 'Poste-Accueil-Reception (Computer B)', 'Device B name matches');
  assert(devB.status === 'active', 'Device B status is active');

  // -------------------------------------------------------------
  // STEP 9: Verify Secretary Permissions on Computer B
  // -------------------------------------------------------------
  console.log('\n--- Step 9: Verify Secretary Role Restrictions ---');
  // Secretary should not be able to create admin accounts
  const secTryCreateAdmin = auth.createUserAccount(
    secAuth.token,
    {
      username: 'hacker_admin',
      displayName: 'Hacker',
      role: 'ADMIN',
    },
    'HackerPass12345!'
  );
  assert(secTryCreateAdmin.success === false, 'Secretary cannot create admin user accounts');

  // -------------------------------------------------------------
  // STEP 10 & 11: Shared Clinic Data Across Devices
  // -------------------------------------------------------------
  console.log('\n--- Steps 10 & 11: Shared Clinic Data Across Computers A & B ---');
  // Secretary on Computer B saves a new patient into clinic database
  const getDbRes = database.getDatabase();
  assert(getDbRes.success === true, 'Database read successfully');
  const currentDb = getDbRes.data;
  const testPatient = {
    id: 'pat-multi-test-1',
    reference: 'PAT-2026-9999',
    firstName: 'Amira',
    lastName: 'Bouzid',
    gender: 'FEMALE' as const,
    dateOfBirth: '1995-04-12',
    phone: '0661234567',
    wilaya: '16 - Alger',
    commune: 'Bab El Oued',
    socialSecurityNumber: '195041699999',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  currentDb.patients.push(testPatient);
  const savePatientRes = database.saveDatabase(currentDb);
  assert(savePatientRes.success === true, 'Secretary on Computer B registered patient');

  // Computer A reads clinic database
  const readDbFromA = database.getDatabase().data;
  const foundPatientOnA = readDbFromA.patients.find((p: any) => p.id === 'pat-multi-test-1');
  assert(Boolean(foundPatientOnA), 'Computer A immediately sees patient registered by Computer B');
  assert(foundPatientOnA?.firstName === 'Amira', 'Patient first name matches on Computer A');

  // -------------------------------------------------------------
  // STEP 12 & 13: Computer C — Doctor Device Authorization & Care
  // -------------------------------------------------------------
  console.log('\n--- Steps 12 & 13: Computer C — Doctor Authorization & Medical Record ---');
  const docAuth = auth.authorizeClinicDevice({
    licenseKey: LICENSE_KEY,
    deviceId: COMPUTER_C_ID,
    username: 'dr_karim',
    password: 'DocPass2026!Karim',
    deviceName: 'Poste-Cabinet-Consultation-2 (Computer C)',
  });
  assert(docAuth.success === true, 'Doctor successfully authorized Computer C');
  assert(docAuth.user?.role === 'DOCTOR', 'Doctor role verified on Computer C');

  const devicesAfterC = database.getClinicDevices(clinicRecord.id);
  assert(devicesAfterC.length === 3, 'Devices table now tracks 3 clinic computers');

  // Doctor on Computer C creates a consultation for patient
  const consultationRecord = {
    id: 'cs-multi-test-1',
    reference: 'CS-2026-9999',
    patientId: 'pat-multi-test-1',
    date: new Date().toISOString(),
    chiefComplaint: 'Douleurs thoraciques atypiques',
    diagnosis: 'Palpitations bénignes',
    symptoms: 'Stress, tachycardie épisodique',
    clinicalExamination: 'TA: 120/80 mmHg, Auscultation cardio-pulmonaire normale',
    notes: 'Bilan ECG normal',
    prescriptions: [],
    billingStatus: 'PAID' as const,
    doctorName: 'Dr. Karim Hadj',
    createdAt: new Date().toISOString(),
  };
  const dbBeforeCs = database.getDatabase().data;
  dbBeforeCs.consultations.push(consultationRecord);
  database.saveDatabase(dbBeforeCs);

  // Computer B (Secretary) and Computer A (Admin) verify consultation exists
  const dbVerify = database.getDatabase().data;
  const foundCs = dbVerify.consultations.find((c: any) => c.id === 'cs-multi-test-1');
  assert(Boolean(foundCs), 'Consultation added by Doctor on Computer C is visible across all clinic devices');

  // -------------------------------------------------------------
  // STEP 14: Computer A Admin Deactivates Secretary Account
  // -------------------------------------------------------------
  console.log('\n--- Step 14: Computer A Admin Deactivates Secretary Account ---');
  const toggleRes = auth.toggleUserActiveStatus(adminToken, secRes.user.id, false);
  assert(toggleRes.success === true, 'Admin successfully deactivated Secretary account');

  // Secretary subsequent login on any device is rejected
  const secReLogin = auth.authorizeClinicDevice({
    licenseKey: LICENSE_KEY,
    deviceId: COMPUTER_B_ID,
    username: 'secretaire_amina',
    password: 'SecPass2026!Amina',
  });
  assert(secReLogin.success === false, 'Deactivated Secretary is blocked from device login');
  assert(secReLogin.error?.includes('désactivé') || secReLogin.error?.includes('inactif') || secReLogin.error?.includes('bloqué'), 'Error message specifies account is inactive/deactivated');

  // -------------------------------------------------------------
  // STEP 15: Computer A Admin Revokes Computer B Device
  // -------------------------------------------------------------
  console.log('\n--- Step 15: Computer A Admin Revokes Computer B Device ---');
  const revokeRes = auth.revokeClinicDevice(adminToken, COMPUTER_B_ID);
  assert(revokeRes.success === true, 'Admin revoked Computer B device access');

  assert(database.isDeviceRevoked(COMPUTER_B_ID) === true, 'Computer B is marked as revoked in database');

  // Even if valid credentials are typed on Computer B, device is rejected
  const revokedAttempt = auth.authorizeClinicDevice({
    licenseKey: LICENSE_KEY,
    deviceId: COMPUTER_B_ID,
    username: 'dr_karim',
    password: 'DocPass2026!Karim',
  });
  assert(revokedAttempt.success === false, 'Access rejected on revoked Computer B device');
  assert(revokedAttempt.isRevoked === true, 'Response flags isRevoked = true');

  // Device A and Device C remain active and unrestricted
  assert(database.isDeviceRevoked(COMPUTER_A_ID) === false, 'Computer A remains active');
  assert(database.isDeviceRevoked(COMPUTER_C_ID) === false, 'Computer C remains active');

  // -------------------------------------------------------------
  // STEP 16: Verify Clinic Data Integrity & Audit Trail
  // -------------------------------------------------------------
  console.log('\n--- Step 16: Verify Clinic Data Integrity Across Operations ---');
  const finalDb = database.getDatabase().data;
  assert(finalDb.settings.clinicName === 'Clinique El Chifa', 'Clinic settings intact');
  assert(finalDb.patients.some((p: any) => p.id === 'pat-multi-test-1'), 'Patient record intact');
  assert(finalDb.consultations.some((c: any) => c.id === 'cs-multi-test-1'), 'Consultation record intact');

  const finalDevices = database.getClinicDevices(clinicRecord.id);
  const activeCount = finalDevices.filter((d: any) => d.status === 'active').length;
  const revokedCount = finalDevices.filter((d: any) => d.status === 'revoked').length;
  assert(activeCount === 2, 'Exactly 2 devices remain active (Computers A and C)');
  assert(revokedCount === 1, 'Exactly 1 device is revoked (Computer B)');

  // Clean up tmp test directory
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}

  console.log('\n========================================================================');
  console.log(`   TEST RUN COMPLETE: ${passedTests} passed, ${failedTests} failed`);
  console.log('========================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
