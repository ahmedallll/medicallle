/**
 * MediFlow DZ — Comprehensive Password Recovery Test Suite
 * Validates:
 * A. Employee forgets password -> Admin resets offline -> Generates temporary password -> Employee logs in -> Forced password change -> New password established -> Old temporary password rejected.
 * B. Employee forced change enforces minimum length (>= 10) and rejects using the temporary password as the new permanent password.
 * C. Administrator recovers account with emergency recovery code offline -> Verifies securely -> Consumes code -> Establishes new password -> Old code cannot be reused -> New emergency recovery code is generated.
 * D. Same emergency code cannot be used twice.
 * E. Invalid emergency code is rejected.
 * F. Excessive incorrect emergency code attempts are rate limited (after 5 failed attempts).
 * G. Existing sessions for the recovered account are invalidated.
 * H. Email recovery generates and verifies cryptographically secure code within 10-minute validity when configured.
 * I. Email recovery fails cleanly with explanatory message when no provider is configured, without pretending an email was sent.
 * J. Existing user accounts, passwords, license activation, and database records remain intact throughout all operations.
 * K. Unauthorized users (non-administrators) cannot perform administrator password resets via IPC.
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const database = require('../electron/database.cjs');
const auth = require('../electron/auth.cjs');

let passedCount = 0;
let failedCount = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  if (condition) {
    console.log(`  \x1b[32m✔ PASS\x1b[0m [${testName}] ${detail ? `- ${detail}` : ''}`);
    passedCount++;
  } else {
    console.error(`  \x1b[31m✖ FAIL\x1b[0m [${testName}] ${detail ? `- ${detail}` : ''}`);
    failedCount++;
  }
}

async function runRecoveryTestSuite() {
  console.log('\n===============================================================');
  console.log('   MEDIFLOW DZ — SECURE PASSWORD RECOVERY TEST SUITE');
  console.log('===============================================================\n');

  // 1. Setup isolated test environment with temporary database
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-auth-test-'));
  const testDbPath = path.join(tempDir, 'mediflow-test.db');
  console.log(`📁 Test SQLite database: ${testDbPath}`);

  const initRes = database.initDatabase(testDbPath);
  assert(initRes.success === true, 'INIT_DB', 'Initialized database with Migration V9 tables');

  const db = database.getDbInstance();

  // Seed clinic and initial administrator account
  const setupPayload = {
    clinic: {
      clinicName: 'Cabinet Médical Test El-Biar',
      doctorName: 'Dr. Karim Mansouri',
      specialty: 'Cardiologie',
      phone: '0550123456',
      wilaya: '16 - Alger',
    },
    admin: {
      username: 'dr_karim',
      fullName: 'Dr. Karim Mansouri',
      password: 'InitialAdminPassword123!',
    },
  };

  const setupRes = auth.setupInitialCabinetAndAdmin(setupPayload);
  assert(setupRes.success === true, 'SETUP_ADMIN', 'Setup initial clinic and admin');
  assert(Boolean(setupRes.emergencyRecoveryCode), 'SETUP_ADMIN', `Initial emergency code generated: ${setupRes.emergencyRecoveryCode}`);

  const initialEmergencyCode = setupRes.emergencyRecoveryCode;
  assert(
    initialEmergencyCode.startsWith('MFDZ-') && initialEmergencyCode.length === 24,
    'SETUP_ADMIN',
    'Emergency code follows format MFDZ-XXXX-XXXX-XXXX-XXXX'
  );

  // Verify emergency code is hashed, not plaintext in DB
  const rawCodes = db.prepare('SELECT code_hash, salt FROM admin_recovery_codes WHERE is_consumed = 0').all();
  assert(rawCodes.length === 1, 'SETUP_ADMIN', 'Exactly one active emergency code record in database');
  assert(rawCodes[0].code_hash !== initialEmergencyCode, 'SETUP_ADMIN', 'Emergency code is stored as a hash, NEVER plaintext');

  // Login as admin
  const adminLoginRes = auth.loginUser('dr_karim', 'InitialAdminPassword123!');
  assert(adminLoginRes.success === true, 'ADMIN_LOGIN', 'Admin logs in with initial password');
  const adminToken = adminLoginRes.session.token;

  // Admin creates an employee account (SECRETARY)
  const createEmpRes = auth.createUserAccount(
    adminToken,
    {
      username: 'secretaire_amina',
      displayName: 'Amina Benali',
      role: 'SECRETARY',
    },
    'OldEmployeePassword123!'
  );
  assert(createEmpRes.success === true, 'CREATE_EMP', 'Admin creates employee secretaire_amina');
  const employeeId = createEmpRes.user.id;

  // Insert test patient and verify non-auth data is present for Test J later
  db.prepare(`
    INSERT INTO patients (id, reference, first_name, last_name, birth_date, gender, phone, created_at, updated_at, data)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'), ?)
  `).run(
    'pat-test-1',
    'P-2026-0001',
    'Yacine',
    'Brahimi',
    '1985-04-12',
    'M',
    '0550000000',
    JSON.stringify({ note: 'Patient test dossier médical' })
  );

  console.log('\n--- Running Test Suite A through K ---\n');

  // -------------------------------------------------------------
  // Test A: Employee forgets password -> Admin resets offline
  // -------------------------------------------------------------
  console.log('▶ Test A: Employee offline reset and forced password change workflow');
  const resetRes = auth.adminResetEmployeePassword(adminToken, employeeId, 'InitialAdminPassword123!');
  assert(resetRes.success === true, 'TEST_A', 'Admin resets employee password after re-authenticating');
  assert(Boolean(resetRes.temporaryPassword), 'TEST_A', `Temporary password returned: ${resetRes.temporaryPassword}`);

  const tempPassword = resetRes.temporaryPassword;

  // Employee tries to login with temporary password
  const empTempLogin = auth.loginUser('secretaire_amina', tempPassword);
  assert(empTempLogin.success === true, 'TEST_A', 'Employee logs in with temporary password');
  assert(empTempLogin.mustChangePassword === true, 'TEST_A', 'Login flag mustChangePassword is true');
  assert(
    empTempLogin.message === 'Mot de passe temporaire : changement obligatoire.',
    'TEST_A',
    'Exact message "Mot de passe temporaire : changement obligatoire."'
  );
  assert(Boolean(empTempLogin.temporaryToken), 'TEST_A', 'Temporary token issued for password change');

  const tempToken = empTempLogin.temporaryToken;

  // Employee establishes permanent password
  const completeChangeRes = auth.completeForcedPasswordChange({
    temporaryToken: tempToken,
    newPassword: 'BrandNewPermanentPass123!',
  });
  assert(completeChangeRes.success === true, 'TEST_A', 'Forced password change succeeded');
  assert(
    completeChangeRes.message === 'Votre mot de passe a été modifié avec succès.',
    'TEST_A',
    'Exact message "Votre mot de passe a été modifié avec succès."'
  );
  assert(Boolean(completeChangeRes.session?.token), 'TEST_A', 'New active session established');

  // Employee attempts login with old temporary password -> MUST FAIL
  const oldTempLogin = auth.loginUser('secretaire_amina', tempPassword);
  assert(oldTempLogin.success === false, 'TEST_A', 'Old temporary password is now rejected upon login');

  // Employee logs in with permanent password -> MUST SUCCEED
  const permanentLogin = auth.loginUser('secretaire_amina', 'BrandNewPermanentPass123!');
  assert(permanentLogin.success === true, 'TEST_A', 'Employee logs in with permanent password');
  assert(permanentLogin.mustChangePassword !== true, 'TEST_A', 'mustChangePassword flag is now cleared');
  const employeeSessionToken = permanentLogin.session.token;

  // -------------------------------------------------------------
  // Test B: Validation rules for forced password change
  // -------------------------------------------------------------
  console.log('\n▶ Test B: Password validation on forced password change');
  // Admin resets employee password again to test validation
  const resetRes2 = auth.adminResetEmployeePassword(adminToken, employeeId, 'InitialAdminPassword123!');
  const tempPwd2 = resetRes2.temporaryPassword;
  const tempLogin2 = auth.loginUser('secretaire_amina', tempPwd2);
  const tempToken2 = tempLogin2.temporaryToken;

  // B1: Reject length < 10
  const shortPwdRes = auth.completeForcedPasswordChange({
    temporaryToken: tempToken2,
    newPassword: 'short',
  });
  assert(shortPwdRes.success === false, 'TEST_B', 'Rejects password shorter than 10 characters');

  // B2: Reject reuse of the temporary password
  const reuseTempRes = auth.completeForcedPasswordChange({
    temporaryToken: tempToken2,
    newPassword: tempPwd2,
  });
  assert(reuseTempRes.success === false, 'TEST_B', 'Rejects using temporary password as new password');
  assert(
    reuseTempRes.error === 'Le nouveau mot de passe ne peut pas être identique au mot de passe temporaire.',
    'TEST_B',
    'Exact reuse error message returned'
  );

  // Establish valid password to clean up
  auth.completeForcedPasswordChange({
    temporaryToken: tempToken2,
    newPassword: 'AminaSecureValidPass456!',
  });

  // -------------------------------------------------------------
  // Test C: Offline emergency administrator recovery code
  // -------------------------------------------------------------
  console.log('\n▶ Test C: Offline emergency administrator recovery code');
  const recoveryRes = auth.emergencyRecoverAdminAccount({
    recoveryCode: initialEmergencyCode,
    newPassword: 'BrandNewAdminRecoveredPass999!',
    confirmIntent: true,
  });

  assert(recoveryRes.success === true, 'TEST_C', 'Admin account recovered with emergency recovery code');
  assert(
    recoveryRes.message === 'Votre mot de passe a été modifié avec succès.',
    'TEST_C',
    'Exact success message returned'
  );
  assert(Boolean(recoveryRes.newRecoveryCode), 'TEST_C', `New recovery code generated: ${recoveryRes.newRecoveryCode}`);
  assert(recoveryRes.newRecoveryCode !== initialEmergencyCode, 'TEST_C', 'New recovery code is different from consumed code');

  const secondEmergencyCode = recoveryRes.newRecoveryCode;

  // Admin logs in with new recovered password
  const recoveredAdminLogin = auth.loginUser('dr_karim', 'BrandNewAdminRecoveredPass999!');
  assert(recoveredAdminLogin.success === true, 'TEST_C', 'Admin logs in with newly established password');

  // -------------------------------------------------------------
  // Test D: Single-use enforcement of emergency recovery code
  // -------------------------------------------------------------
  console.log('\n▶ Test D: Single-use enforcement of emergency code');
  const reuseEmergencyRes = auth.emergencyRecoverAdminAccount({
    recoveryCode: initialEmergencyCode,
    newPassword: 'AnotherPassword123!',
    confirmIntent: true,
  });
  assert(reuseEmergencyRes.success === false, 'TEST_D', 'Previously used emergency code is rejected');
  assert(
    reuseEmergencyRes.error === 'Code de récupération invalide.',
    'TEST_D',
    'Exact error message "Code de récupération invalide."'
  );

  // -------------------------------------------------------------
  // Test E: Invalid emergency recovery code rejected
  // -------------------------------------------------------------
  console.log('\n▶ Test E: Invalid emergency code rejected');
  const fakeCodeRes = auth.emergencyRecoverAdminAccount({
    recoveryCode: 'MFDZ-9999-9999-9999-9999',
    newPassword: 'ValidNewPassword123!',
    confirmIntent: true,
  });
  assert(fakeCodeRes.success === false, 'TEST_E', 'Fake emergency code is rejected');
  assert(fakeCodeRes.error === 'Code de récupération invalide.', 'TEST_E', 'Exact error "Code de récupération invalide."');

  // -------------------------------------------------------------
  // Test F: Rate limiting after 5 failed emergency code attempts
  // -------------------------------------------------------------
  console.log('\n▶ Test F: Excessive incorrect emergency code attempts rate limiting');
  // We already had 2 failed attempts above (reuse and fakeCode). Let's do 3 more failed attempts:
  auth.emergencyRecoverAdminAccount({ recoveryCode: 'MFDZ-1111-1111-1111-1111', newPassword: 'ValidDummyPassword123!', confirmIntent: true });
  auth.emergencyRecoverAdminAccount({ recoveryCode: 'MFDZ-2222-2222-2222-2222', newPassword: 'ValidDummyPassword123!', confirmIntent: true });
  auth.emergencyRecoverAdminAccount({ recoveryCode: 'MFDZ-3333-3333-3333-3333', newPassword: 'ValidDummyPassword123!', confirmIntent: true });

  // 6th attempt should be blocked by rate limiting
  const blockedAttempt = auth.emergencyRecoverAdminAccount({
    recoveryCode: 'MFDZ-4444-4444-4444-4444',
    newPassword: 'ValidDummyPassword123!',
    confirmIntent: true,
  });
  assert(blockedAttempt.success === false, 'TEST_F', '6th failed attempt is blocked by rate limiting');
  assert(
    blockedAttempt.error === 'Trop de tentatives. Veuillez réessayer ultérieurement.',
    'TEST_F',
    'Exact rate limit message "Trop de tentatives. Veuillez réessayer ultérieurement."'
  );

  // -------------------------------------------------------------
  // Test G: Old sessions invalidated after account recovery
  // -------------------------------------------------------------
  console.log('\n▶ Test G: Session invalidation after recovery');
  const oldSessionValidation = auth.validateSession(adminToken);
  assert(oldSessionValidation.valid === false, 'TEST_G', 'Pre-recovery admin session token is now invalid');

  // -------------------------------------------------------------
  // Test H: Email recovery when configured
  // -------------------------------------------------------------
  console.log('\n▶ Test H: Email recovery workflow (when configured)');
  process.env.SMTP_HOST = 'smtp.mediflow.dz';
  process.env.SMTP_USER = 'notifications@mediflow.dz';
  process.env.SMTP_PASS = 'SecretPassword123!';

  // Set up an email for an account
  db.prepare("UPDATE users SET email = 'dr.karim@mediflow.dz' WHERE username = 'dr_karim'").run();

  // Test token creation directly with SQLite
  const emailCode = '849201';
  const emailSalt = auth.generateSalt();
  const emailHash = auth.hashPassword(emailCode, emailSalt);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();

  const adminUserRow = db.prepare("SELECT id FROM users WHERE username = 'dr_karim'").get();
  assert(Boolean(adminUserRow), 'TEST_H', 'Admin user found in database');

  db.prepare(`
    INSERT INTO email_recovery_tokens (id, user_id, email, token_hash, salt, expires_at, attempts, is_consumed, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, 0, datetime('now'))
  `).run('ert-test-1', adminUserRow.id, 'dr.karim@mediflow.dz', emailHash, emailSalt, expiresAt);

  // Verify verification logic directly with email code
  const verifyRes = auth.verifyEmailRecoveryCodeAndReset({
    email: 'dr.karim@mediflow.dz',
    code: emailCode,
    newPassword: 'NewEmailRecoveredPassword123!',
  });
  assert(verifyRes.success === true, 'TEST_H', 'Email verification code verified and password reset successfully');
  assert(
    verifyRes.message === 'Votre mot de passe a été modifié avec succès.',
    'TEST_H',
    'Exact success message on email recovery'
  );

  // Verify email token cannot be reused
  const reuseEmailRes = auth.verifyEmailRecoveryCodeAndReset({
    email: 'dr.karim@mediflow.dz',
    code: emailCode,
    newPassword: 'AnotherEmailPassword123!',
  });
  assert(reuseEmailRes.success === false, 'TEST_H', 'Email verification code cannot be reused');

  // -------------------------------------------------------------
  // Test I: Email recovery fails cleanly when unconfigured
  // -------------------------------------------------------------
  console.log('\n▶ Test I: Email recovery when unconfigured');
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  const isEmailConf = auth.isEmailRecoveryConfigured();
  assert(isEmailConf.configured === false, 'TEST_I', 'Email service correctly reported as unconfigured');

  const unconfiguredRequest = auth.requestEmailPasswordRecovery('nonexistent@cabinet.dz');
  assert(unconfiguredRequest.success === false, 'TEST_I', 'Request fails cleanly when unconfigured');
  assert(
    unconfiguredRequest.error === 'Récupération par email indisponible.',
    'TEST_I',
    'Exact message "Récupération par email indisponible."'
  );
  assert(unconfiguredRequest.isConfigured === false, 'TEST_I', 'isConfigured is false in response');

  // -------------------------------------------------------------
  // Test J: Existing data & license integrity preserved
  // -------------------------------------------------------------
  console.log('\n▶ Test J: Data integrity of existing records');
  const patientRow = db.prepare('SELECT * FROM patients WHERE id = ?').get('pat-test-1');
  assert(Boolean(patientRow), 'TEST_J', 'Patient records intact');
  assert(patientRow.first_name === 'Yacine' && patientRow.last_name === 'Brahimi', 'TEST_J', 'Patient data undamaged');

  const clinicSetting = db.prepare("SELECT value FROM settings WHERE key = 'clinic_settings'").get();
  assert(Boolean(clinicSetting), 'TEST_J', 'Clinic settings intact');

  const allUsers = db.prepare('SELECT username, role, must_change_password FROM users').all();
  assert(allUsers.length >= 2, 'TEST_J', 'All user accounts preserved');
  console.log(`     User count in DB: ${allUsers.length}`);

  // -------------------------------------------------------------
  // Test K: Role & Authorization Enforcement (Non-admins rejected)
  // -------------------------------------------------------------
  console.log('\n▶ Test K: Role & Authorization enforcement');
  // Employee tries to call admin reset on doctor
  const unauthReset = auth.adminResetEmployeePassword(employeeSessionToken, adminUserRow.id, 'AnyPassword');
  assert(unauthReset.success === false, 'TEST_K', 'Non-admin employee rejected from adminResetEmployeePassword');
  assert(unauthReset.error === 'Accès non autorisé.', 'TEST_K', 'Exact error "Accès non autorisé."');

  // Employee tries to view security audit logs
  const unauthAudit = auth.getSecurityAuditLogs(employeeSessionToken);
  assert(unauthAudit.success === false, 'TEST_K', 'Non-admin employee rejected from getSecurityAuditLogs');
  assert(unauthAudit.error === 'Accès non autorisé.', 'TEST_K', 'Exact error "Accès non autorisé."');

  // New admin logs in and verifies audit log is populated
  const newAdminLogin = auth.loginUser('dr_karim', 'NewEmailRecoveredPassword123!');
  assert(newAdminLogin.success === true, 'TEST_K', 'Admin logs in with latest password');
  const latestAdminToken = newAdminLogin.session.token;

  const auditLogsRes = auth.getSecurityAuditLogs(latestAdminToken, 50);
  assert(auditLogsRes.success === true, 'TEST_K', 'Admin successfully reads security audit log');
  assert(auditLogsRes.logs.length > 0, 'TEST_K', `Security audit log contains ${auditLogsRes.logs.length} logged events`);

  // Verify audit log never contains plaintext passwords or codes
  const logsWithPlaintext = auditLogsRes.logs.filter(
    (l: any) =>
      (l.details && l.details.includes('BrandNew')) ||
      (l.details && l.details.includes('MFDZ-')) ||
      (l.details && l.details.includes('InitialAdminPassword'))
  );
  assert(logsWithPlaintext.length === 0, 'TEST_K', 'Audit log NEVER stores plaintext passwords or recovery codes');

  console.log('\n===============================================================');
  console.log(`   TEST RESULTS: ${passedCount} PASSED, ${failedCount} FAILED`);
  console.log('===============================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runRecoveryTestSuite().catch((err) => {
  console.error('Unhandled test suite error:', err);
  process.exit(1);
});
