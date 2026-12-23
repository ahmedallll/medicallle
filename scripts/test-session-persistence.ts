/**
 * Automated Verification Suite — MediFlow DZ Persistent Open-App Session
 *
 * Verifies:
 *  1. React AuthContext has no automatic inactivity timer or activity auto-lock listeners.
 *  2. Local Electron SQLite sessions stay valid after > 30 minutes, > 2 hours, and > 24 hours idle.
 *  3. No blur/focus/visibilitychange/minimize/restore/suspend/resume auto-lock handlers exist.
 *  4. Manual lockSession() / unlockSession() remain functional and keep sessions locked until unlocked.
 *  5. Explicit logout() invalidates the session and returns to unauthenticated state.
 *  6. Fresh launch does NOT auto-restore an authenticated session from disk/localStorage.
 *  7. Security protections remain intact: account deactivation/revocation, device revocation,
 *     license expiration checks, offline auth lease expiration, and rate limiting.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-session-persist-'));
const testDbPath = path.join(tmpDir, 'mediflow-test.db');
process.env.MEDIFLOW_TEST_DB_PATH = testDbPath;
process.env.MEDIFLOW_IS_TEST_ENV = '1';

const database = require('../electron/database.cjs');
const auth = require('../electron/auth.cjs');
const offlineAuth = require('../electron/offlineAuth.cjs');

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ PASS: ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  ❌ FAIL: ${name}`);
    console.error(`     ${err?.stack || err?.message || err}`);
  }
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function main() {
  console.log('================================================================================');
  console.log('🔐 MEDIFLOW DZ — SESSION PERSISTENCE (NO INACTIVITY AUTO-LOCK) TEST SUITE');
  console.log('================================================================================\n');

  const initRes = database.initDatabase(testDbPath);
  assert.equal(initRes.success, true, 'SQLite DB init failed');
  const db = database.getDbInstance();

  try {
    // Seed admin + secretary
    const setupRes = auth.setupInitialCabinetAndAdmin({
      clinic: { clinicName: 'Cabinet Persistance', doctorName: 'Dr. Test', specialty: 'Médecine Générale' },
      admin: { username: 'admin_test', fullName: 'Admin Test', password: 'AdminStrongPassword1!' },
    });
    assert.equal(setupRes.success, true);
    const adminToken = setupRes.sessionToken;

    const secCreate = auth.createUserAccount(
      adminToken,
      { username: 'sec_test', displayName: 'Secrétaire Test', role: 'SECRETARY' },
      'SecretaryStrongPass1!'
    );
    assert.equal(secCreate.success, true);
    const secLogin = auth.loginUser('sec_test', 'SecretaryStrongPass1!');
    assert.equal(secLogin.success, true);
    const secToken = secLogin.token;

    // 1. React AuthContext: no inactivity auto-lock (>20 min stays authenticated)
    test('1. AuthContext removes INACTIVITY_LOCK_TIMEOUT_MS, idle timer, and mouse/key/touch listeners', () => {
      const src = readRepoFile('src/context/AuthContext.tsx');
      assert.ok(!src.includes('INACTIVITY_LOCK_TIMEOUT_MS'), 'INACTIVITY_LOCK_TIMEOUT_MS must be removed');
      assert.ok(!src.includes('resetInactivityTimer'), 'resetInactivityTimer must be removed');
      assert.ok(!src.includes("'mousemove'"), 'mousemove inactivity listener must be removed');
      assert.ok(!src.includes("'keydown'"), 'keydown inactivity listener must be removed');
      assert.ok(!src.includes("'mousedown'"), 'mousedown inactivity listener must be removed');
      assert.ok(!src.includes("'touchstart'"), 'touchstart inactivity listener must be removed');
      assert.ok(!src.includes('20 * 60 * 1000'), 'No 20-minute lock timeout should remain');
      // Manual lockSession/unlockSession must remain available
      assert.ok(src.includes('const lockSession = async () =>'), 'Manual lockSession must remain');
      assert.ok(src.includes('const unlockSession = async (password: string) =>'), 'Manual unlockSession must remain');
      // Revocation handler must remain intact
      assert.ok(src.includes("addEventListener('mediflow_auth_revoked'"), 'Revocation listener must remain');
    });

    // 2. Electron local session remains valid after > 30 min, 2 hours, and 24 hours without activity
    test('2. Electron local session stays valid after >30 min, 2h, and 24h without activity', () => {
      const authSrc = readRepoFile('electron/auth.cjs');
      assert.ok(!authSrc.includes('SESSION_INACTIVITY_TIMEOUT_MS'), 'SESSION_INACTIVITY_TIMEOUT_MS must be removed');

      const offsets = [
        31 * 60 * 1000, // 31 minutes
        2 * 60 * 60 * 1000, // 2 hours
        24 * 60 * 60 * 1000, // 24 hours
      ];
      for (const offsetMs of offsets) {
        const pastIso = new Date(Date.now() - offsetMs).toISOString();
        db.prepare('UPDATE auth_sessions SET last_activity_at = ? WHERE token = ?').run(pastIso, secToken);

        const res = auth.validateSession(secToken);
        assert.equal(res.valid, true, `Session must stay valid after ${offsetMs / 60000} minutes idle`);
        assert.equal(res.expired, undefined, 'Session must not be marked expired for inactivity');
        assert.equal(res.session.userId, secCreate.user.id);
        assert.equal(res.session.role, 'SECRETARY');
      }
    });

    // 3 & 4. App switching / minimize / restore / sleep-wake do not trigger lock or login
    test('3 & 4. No blur, focus, visibilitychange, minimize, restore, suspend, or resume auto-lock handlers', () => {
      const appSrc = readRepoFile('src/App.tsx');
      const authCtxSrc = readRepoFile('src/context/AuthContext.tsx');
      const mainSrc = readRepoFile('electron/main.cjs');

      for (const [label, content] of [
        ['src/App.tsx', appSrc],
        ['src/context/AuthContext.tsx', authCtxSrc],
      ] as const) {
        assert.ok(!content.includes('visibilitychange'), `${label} must not lock on visibilitychange`);
        assert.ok(!content.includes("addEventListener('blur'"), `${label} must not lock on window blur`);
        assert.ok(!content.includes("addEventListener('pagehide'"), `${label} must not lock on pagehide`);
      }

      assert.ok(!mainSrc.includes('powerMonitor'), 'electron/main.cjs must not lock on suspend/resume');
      assert.ok(!mainSrc.includes("mainWindow.on('blur'"), 'electron/main.cjs must not lock on window blur');
      assert.ok(!mainSrc.includes("mainWindow.on('minimize'"), 'electron/main.cjs must not lock on minimize');
      assert.ok(!mainSrc.includes("mainWindow.on('restore'"), 'electron/main.cjs must not lock on restore');
      assert.ok(!mainSrc.includes("mainWindow.on('hide'"), 'electron/main.cjs must not lock on hide');
    });

    // Manual lock/unlock still works (and does not auto-delete on idle while locked)
    test('4b. Manual lockSession and unlockSession continue working properly', () => {
      const lockRes = auth.lockSession(secToken);
      assert.equal(lockRes.success, true);

      // Even 2 hours later, session row still exists and stays locked until password unlock
      const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      db.prepare('UPDATE auth_sessions SET last_activity_at = ? WHERE token = ?').run(twoHoursAgo, secToken);
      const valLocked = auth.validateSession(secToken);
      assert.equal(valLocked.valid, true);
      assert.equal(valLocked.session.isLocked, true);

      const badUnlock = auth.unlockSession(secToken, 'WrongPassword!');
      assert.equal(badUnlock.success, false);

      const goodUnlock = auth.unlockSession(secToken, 'SecretaryStrongPass1!');
      assert.equal(goodUnlock.success, true);
      const valUnlocked = auth.validateSession(secToken);
      assert.equal(valUnlocked.valid, true);
      assert.equal(valUnlocked.session.isLocked, false);
    });

    // 5. Explicit logout still deletes the session and invalidates the token
    test('5. Explicit logout deletes the session immediately', () => {
      const logoutRes = auth.logoutSession(secToken);
      assert.equal(logoutRes.success, true);
      const afterLogout = auth.validateSession(secToken);
      assert.equal(afterLogout.valid, false);
    });

    // 6. Fresh application launch still shows LoginView (no automatic session restore)
    test('6. Fresh launch starts with null session in memory and never auto-restores login', () => {
      const authCtxSrc = readRepoFile('src/context/AuthContext.tsx');
      const authSvcSrc = readRepoFile('src/services/authService.ts');
      const appSrc = readRepoFile('src/App.tsx');

      assert.ok(
        authCtxSrc.includes('useState<UserSession | null>(null)'),
        'AuthContext must initialize session as null on fresh launch'
      );
      // Must not call localStorage.getItem or validateSession on mount to restore a session
      const mountEffects = authCtxSrc.match(/useEffect\(\(\) => \{[\s\S]*?\}, \[[^\]]*\]\);/g) || [];
      for (const eff of mountEffects) {
        assert.ok(
          !eff.includes('getItem') && !eff.includes('validateSession'),
          `Startup useEffect must not auto-restore a session: ${eff.slice(0, 80)}`
        );
      }
      assert.ok(
        !authSvcSrc.includes('localStorage.setItem(WEB_AUTH_STORAGE_KEY'),
        'Web auth fallback must not persist sessions in localStorage across restarts'
      );
      assert.ok(appSrc.includes('if (!isAuthenticated) {\n    return <LoginView />;') || appSrc.includes('if (!isAuthenticated)'));
    });

    // 7. Security protections remain intact (account deactivation, device revocation, license/offline expiration, rate limiting)
    test('7. Account deactivation, device revocation, license & offline lease expiration remain enforced', () => {
      // 7a. Account deactivation immediately invalidates active session
      const freshSecLogin = auth.loginUser('sec_test', 'SecretaryStrongPass1!');
      assert.equal(freshSecLogin.success, true);
      const toggleRes = auth.toggleUserActiveStatus(adminToken, secCreate.user.id, false);
      assert.equal(toggleRes.success, true);
      assert.equal(auth.validateSession(freshSecLogin.token).valid, false, 'Deactivated user session must be rejected');

      // 7b. Deleted/missing token rejected
      assert.equal(auth.validateSession('sess_nonexistent_token').valid, false);
      assert.equal(auth.validateSession('').valid, false);

      // 7c. Device revocation check in electron/auth.cjs remains enforced
      const authSrc = readRepoFile('electron/auth.cjs');
      assert.ok(authSrc.includes('isRevoked: true'), 'Device revocation response must remain intact');

      // 7d. Offline auth lease expiration & license offline grace remain enforced
      assert.ok(offlineAuth.OFFLINE_AUTH_LEASE_MS > 0, 'Offline auth lease duration must remain defined');
      assert.ok(offlineAuth.LICENSE_OFFLINE_GRACE_MS > 0, 'License offline grace must remain defined');
      assert.ok(offlineAuth.OFFLINE_MAX_FAILED_ATTEMPTS > 0, 'Offline failed-login rate limit must remain defined');
      const nowMs = Date.now();
      const expiredLicenseCheck = offlineAuth.validateLicenseForOfflineAccess(
        {
          licenseKey: 'MEDIFLOW-TEST-KEY',
          status: 'active',
          licenseType: 'annual',
          expiresAt: new Date(nowMs - 60_000).toISOString(),
          lastVerifiedAt: nowMs,
        },
        nowMs
      );
      assert.equal(expiredLicenseCheck.valid, false, 'Expired license must still be rejected offline');
      assert.equal(expiredLicenseCheck.code, 'license_expired');

      const expiredGraceCheck = offlineAuth.validateLicenseForOfflineAccess(
        {
          licenseKey: 'MEDIFLOW-TEST-KEY',
          status: 'active',
          licenseType: 'annual',
          expiresAt: new Date(nowMs + 86_400_000).toISOString(),
          lastVerifiedAt: nowMs - offlineAuth.LICENSE_OFFLINE_GRACE_MS - 60_000,
        },
        nowMs
      );
      assert.equal(expiredGraceCheck.valid, false, 'Expired license offline grace must still be rejected');
      assert.equal(expiredGraceCheck.code, 'license_offline_grace_expired');
    });
  } finally {
    try {
      database.closeDatabase?.();
    } catch {}
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }

  console.log('\n================================================================================');
  console.log(`✅ SESSION PERSISTENCE TEST SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('================================================================================');

  if (failed > 0) process.exit(1);
}

main();
