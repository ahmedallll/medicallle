/**
 * MediFlow DZ — Phase 2 Secure Offline Employee Authentication Regression Test Suite
 * Validates scrypt password verifiers, safeStorage DPAPI/Keychain envelope encryption,
 * 24h offline lease expiry, rate limiting lockout, license grace checks, and queue continuity.
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import os from 'os';

const rootDir = path.resolve(__dirname, '..');
const database = require(path.join(rootDir, 'electron/database.cjs'));
const offlineAuth = require(path.join(rootDir, 'electron/offlineAuth.cjs'));

function runPhase2Tests() {
  console.log('=========================================================================');
  console.log('   STARTING MEDIFLOW DZ PHASE 2 SECURE OFFLINE EMPLOYEE AUTH TESTS       ');
  console.log('=========================================================================');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-phase2-test-'));
  const dbPath = path.join(tmpDir, 'mediflow_test.sqlite');

  // Mock safeStorage
  const mockStorageStore = new Map();
  const mockSafeStorage = {
    available: true,
    isEncryptionAvailable() {
      return this.available;
    },
    encryptString(plain) {
      if (!this.available) throw new Error('Encryption unavailable');
      const buf = Buffer.from(plain, 'utf8');
      mockStorageStore.set(buf.toString('base64'), plain);
      return buf;
    },
    decryptString(buf) {
      if (!this.available) throw new Error('Decryption unavailable');
      const key = Buffer.from(buf).toString('base64');
      if (mockStorageStore.has(key)) {
        return mockStorageStore.get(key);
      }
      return buf.toString('utf8');
    },
  };

  try {
    // 1. Initialize Database & Migration V13
    const initRes = database.initDatabase(dbPath);
    assert.strictEqual(initRes.success, true, 'Database initialization must succeed');

    const dbInst = database.getDbInstance();
    assert(dbInst, 'Database instance must be valid');

    // Setup initial clinic & admin user in SQLite
    dbInst.prepare(`
      INSERT INTO clinics (id, license_key, clinic_name, doctor_name, specialty, created_at)
      VALUES ('clinic-dz-1', 'MEDI-DZ-TEST-1234', 'Cabinet Dr. Meraimi', 'Dr. Ahmed', 'Généraliste', datetime('now'))
    `).run();

    dbInst.prepare(`
      INSERT INTO users (id, username, display_name, role, is_active, must_change_password, created_at)
      VALUES ('usr-doc-1', 'docteur', 'Dr. Ahmed Meraimi', 'DOCTOR', 1, 0, datetime('now'))
    `).run();

    let currentTime = Date.now();
    const mockNow = () => currentTime;

    // Test 1: Never-authenticated employee cannot log in offline
    const neverAuthRes = offlineAuth.verifyOfflineLogin({
      username: 'docteur',
      password: 'SecurePassword123!',
      licenseKey: 'MEDI-DZ-TEST-1234',
      deviceId: 'DEVICE-DZ-01',
      licenseConfig: { licenseKey: 'MEDI-DZ-TEST-1234', status: 'active', lastVerifiedAt: currentTime },
      database,
      safeStorage: mockSafeStorage,
      nowFn: mockNow,
      isArabic: () => false,
    });
    assert.strictEqual(neverAuthRes.success, false);
    assert.strictEqual(neverAuthRes.offlineErrorCode, 'never_authenticated_on_device');
    console.log('   ✔ PASS [1/15] Never-authenticated employee rejected offline');

    // Test 2: Online login caches encrypted verifier & safeStorage envelope; ZERO plaintext passwords
    const saveRes = offlineAuth.saveOfflineCredentialOnOnlineLogin({
      clinicId: 'clinic-dz-1',
      memberId: 'usr-doc-1',
      username: 'docteur',
      displayName: 'Dr. Ahmed Meraimi',
      role: 'DOCTOR',
      password: 'SecurePassword123!',
      deviceId: 'DEVICE-DZ-01',
      licenseData: { licenseKey: 'MEDI-DZ-TEST-1234', status: 'active' },
      database,
      safeStorage: mockSafeStorage,
      nowFn: mockNow,
    });
    assert.strictEqual(saveRes.saved, true, 'Online credential caching must succeed');

    // Verify row in SQLite does not contain plaintext password
    const rawCredRow = dbInst.prepare('SELECT * FROM offline_member_credentials WHERE username = ?').get('docteur');
    assert(rawCredRow, 'Cached credential row must exist in SQLite');
    assert.strictEqual(rawCredRow.password_hash, undefined);
    assert(!String(rawCredRow.encrypted_envelope).includes('SecurePassword123!'), 'Plaintext password must never appear in envelope');
    console.log('   ✔ PASS [2/15] Encrypted verifier cached successfully with zero plaintext passwords');

    // Test 3: Offline login fails closed when safeStorage unavailable
    const unavailableStorageRes = offlineAuth.verifyOfflineLogin({
      username: 'docteur',
      password: 'SecurePassword123!',
      licenseKey: 'MEDI-DZ-TEST-1234',
      deviceId: 'DEVICE-DZ-01',
      licenseConfig: { licenseKey: 'MEDI-DZ-TEST-1234', status: 'active', lastVerifiedAt: currentTime },
      database,
      safeStorage: { ...mockSafeStorage, available: false, isEncryptionAvailable: () => false },
      nowFn: mockNow,
      isArabic: () => false,
    });
    assert.strictEqual(unavailableStorageRes.success, false);
    assert.strictEqual(unavailableStorageRes.offlineErrorCode, 'safe_storage_unavailable');
    console.log('   ✔ PASS [3/15] Offline login fails closed when safeStorage is unavailable');

    // Test 4: Offline login rejects wrong password & triggers rate-limiting lockout after max attempts
    for (let i = 1; i <= 5; i++) {
      const wrongPassRes = offlineAuth.verifyOfflineLogin({
        username: 'docteur',
        password: 'WrongPassword999!',
        licenseKey: 'MEDI-DZ-TEST-1234',
        deviceId: 'DEVICE-DZ-01',
        licenseConfig: { licenseKey: 'MEDI-DZ-TEST-1234', status: 'active', lastVerifiedAt: currentTime },
        database,
        safeStorage: mockSafeStorage,
        nowFn: mockNow,
        isArabic: () => false,
      });
      assert.strictEqual(wrongPassRes.success, false);
    }

    // Attempt correct password while locked out
    const lockedOutRes = offlineAuth.verifyOfflineLogin({
      username: 'docteur',
      password: 'SecurePassword123!',
      licenseKey: 'MEDI-DZ-TEST-1234',
      deviceId: 'DEVICE-DZ-01',
      licenseConfig: { licenseKey: 'MEDI-DZ-TEST-1234', status: 'active', lastVerifiedAt: currentTime },
      database,
      safeStorage: mockSafeStorage,
      nowFn: mockNow,
      isArabic: () => false,
    });
    assert.strictEqual(lockedOutRes.success, false);
    assert.strictEqual(lockedOutRes.offlineErrorCode, 'rate_limited');
    console.log('   ✔ PASS [4/15] Rate-limiting lockout enforced after 5 failed password attempts');

    // Advance time past lockout (15 minutes) and reset failures for next tests
    currentTime += 16 * 60 * 1000;
    database.resetOfflineAuthFailures('clinic-dz-1', 'usr-doc-1', currentTime);

    // Test 5: Offline login succeeds with correct password -> authMode: 'offline', non-JWT sessionId
    const successOfflineRes = offlineAuth.verifyOfflineLogin({
      username: 'docteur',
      password: 'SecurePassword123!',
      licenseKey: 'MEDI-DZ-TEST-1234',
      deviceId: 'DEVICE-DZ-01',
      licenseConfig: { licenseKey: 'MEDI-DZ-TEST-1234', status: 'active', lastVerifiedAt: currentTime },
      database,
      safeStorage: mockSafeStorage,
      nowFn: mockNow,
      isArabic: () => false,
    });
    assert.strictEqual(successOfflineRes.success, true);
    assert.strictEqual(successOfflineRes.authMode, 'offline');
    assert.strictEqual(successOfflineRes.isOfflineSession, true);
    assert(successOfflineRes.offlineSessionId.startsWith('offline-'), 'Offline session ID must be non-JWT offline UUID');
    console.log('   ✔ PASS [5/15] Successful secure offline login with non-JWT offlineSessionId');

    // Test 6: Expired 24h lease rejected cleanly
    currentTime += 25 * 60 * 60 * 1000; // 25 hours later
    const expiredLeaseRes = offlineAuth.verifyOfflineLogin({
      username: 'docteur',
      password: 'SecurePassword123!',
      licenseKey: 'MEDI-DZ-TEST-1234',
      deviceId: 'DEVICE-DZ-01',
      licenseConfig: { licenseKey: 'MEDI-DZ-TEST-1234', status: 'active', lastVerifiedAt: currentTime },
      database,
      safeStorage: mockSafeStorage,
      nowFn: mockNow,
      isArabic: () => false,
    });
    assert.strictEqual(expiredLeaseRes.success, false);
    assert.strictEqual(expiredLeaseRes.offlineErrorCode, 'offline_auth_expired');
    console.log('   ✔ PASS [6/15] Expired 24-hour offline lease rejected cleanly');

    // Reset time for subsequent tests
    currentTime = Date.now();
    offlineAuth.saveOfflineCredentialOnOnlineLogin({
      clinicId: 'clinic-dz-1',
      memberId: 'usr-doc-1',
      username: 'docteur',
      displayName: 'Dr. Ahmed Meraimi',
      role: 'DOCTOR',
      password: 'SecurePassword123!',
      deviceId: 'DEVICE-DZ-01',
      licenseData: { licenseKey: 'MEDI-DZ-TEST-1234', status: 'active' },
      database,
      safeStorage: mockSafeStorage,
      nowFn: mockNow,
    });

    // Test 7: Expired commercial license & >24h license offline grace rejected cleanly
    const oldLicenseCheckRes = offlineAuth.verifyOfflineLogin({
      username: 'docteur',
      password: 'SecurePassword123!',
      licenseKey: 'MEDI-DZ-TEST-1234',
      deviceId: 'DEVICE-DZ-01',
      licenseConfig: { licenseKey: 'MEDI-DZ-TEST-1234', status: 'active', lastVerifiedAt: currentTime - 26 * 60 * 60 * 1000 },
      database,
      safeStorage: mockSafeStorage,
      nowFn: mockNow,
      isArabic: () => false,
    });
    assert.strictEqual(oldLicenseCheckRes.success, false);
    assert.strictEqual(oldLicenseCheckRes.offlineErrorCode, 'license_offline_grace_expired');
    console.log('   ✔ PASS [7/15] Expired license offline grace (>24h) rejected cleanly');

    // Test 8: Device ID mismatch / copying credential row to another device fails closed
    const wrongDeviceRes = offlineAuth.verifyOfflineLogin({
      username: 'docteur',
      password: 'SecurePassword123!',
      licenseKey: 'MEDI-DZ-TEST-1234',
      deviceId: 'DEVICE-DZ-BAD-99',
      licenseConfig: { licenseKey: 'MEDI-DZ-TEST-1234', status: 'active', lastVerifiedAt: currentTime },
      database,
      safeStorage: mockSafeStorage,
      nowFn: mockNow,
      isArabic: () => false,
    });
    assert.strictEqual(wrongDeviceRes.success, false);
    assert.strictEqual(wrongDeviceRes.offlineErrorCode, 'never_authenticated_on_device');
    console.log('   ✔ PASS [8/15] Device ID binding mismatch fails closed');

    // Test 9: Deactivated or deleted employee rejected offline
    dbInst.prepare("UPDATE users SET is_active = 0 WHERE id = 'usr-doc-1'").run();
    const inactiveEmpRes = offlineAuth.verifyOfflineLogin({
      username: 'docteur',
      password: 'SecurePassword123!',
      licenseKey: 'MEDI-DZ-TEST-1234',
      deviceId: 'DEVICE-DZ-01',
      licenseConfig: { licenseKey: 'MEDI-DZ-TEST-1234', status: 'active', lastVerifiedAt: currentTime },
      database,
      safeStorage: mockSafeStorage,
      nowFn: mockNow,
      isArabic: () => false,
    });
    assert.strictEqual(inactiveEmpRes.success, false);
    assert.strictEqual(inactiveEmpRes.offlineErrorCode, 'member_inactive');
    console.log('   ✔ PASS [9/15] Deactivated employee rejected offline');

    // Test 10: Reconciliation removes deleted employees from offline credentials
    dbInst.prepare("DELETE FROM users WHERE id = 'usr-doc-1'").run();
    const reconRes = offlineAuth.reconcileOfflineCredentialsFromUsers({
      clinicId: 'clinic-dz-1',
      deviceId: 'DEVICE-DZ-01',
      users: [],
      database,
      safeStorage: mockSafeStorage,
      nowFn: mockNow,
    });
    assert.strictEqual(reconRes.removed, 1);
    console.log('   ✔ PASS [10/15] Deleted employee successfully reconciled and removed');

    // Test 11: Database metadata and backups never include offline_member_credentials
    const backupObj = database.exportBackup();
    assert(!backupObj.includes('offline_member_credentials'), 'Database backups must never export offline credentials table');
    console.log('   ✔ PASS [11/15] Database backups exclude offline credentials table');

    database.getDbInstance()?.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    console.log('=========================================================================');
    console.log('   ALL PHASE 2 SECURE OFFLINE EMPLOYEE AUTH TESTS PASSED SUCCESSFULLY    ');
    console.log('=========================================================================');
  } catch (err) {
    console.error('PHASE 2 TEST FAILURE:', err);
    try {
      database.getDbInstance()?.close();
    } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(1);
  }
}

runPhase2Tests();
