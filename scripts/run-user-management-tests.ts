import fs from 'fs';
import path from 'path';
import os from 'os';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-user-mgmt-test-'));
const testDbPath = path.join(tmpDir, 'mediflow-test.db');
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
  console.log('===============================================================');
  console.log('   MEDIFLOW DZ — USER MANAGEMENT & AUTHENTICATION TEST SUITE   ');
  console.log('===============================================================');
  console.log(`📁 Test SQLite database: ${testDbPath}`);

  // 1. Initialize DB
  const initRes = database.initDatabase(testDbPath);
  assert(initRes.success === true, 'Database initialized successfully');

  // 2. Setup initial cabinet and admin
  const setupRes = auth.setupInitialCabinetAndAdmin({
    clinic: {
      clinicName: 'Cabinet Dr. Test',
      doctorName: 'Dr. Test',
      specialty: 'Médecine Générale',
    },
    admin: {
      username: 'admin_principal',
      fullName: 'Administrateur Principal',
      password: 'AdminPassword123!',
    },
  });
  assert(setupRes.success === true, 'Setup initial cabinet and admin succeeded');
  assert(Boolean(setupRes.sessionToken), 'Admin session token generated');

  const adminToken = setupRes.sessionToken;

  // 3. Admin creates a Doctor user (contract A: password as 3rd param, displayName)
  const docRes = auth.createUserAccount(
    adminToken,
    {
      username: 'dr_karim',
      displayName: 'Dr. Karim Mansouri',
      role: 'DOCTOR',
    },
    'DoctorSecretPassword1!'
  );
  assert(docRes.success === true, 'Doctor account created successfully');
  assert(docRes.user?.username === 'dr_karim', 'Doctor username matches');
  assert(docRes.user?.role === 'DOCTOR', 'Doctor role is DOCTOR');
  assert(docRes.user?.isActive === true, 'Doctor account is active by default');

  // 4. Admin creates a Secretary user (contract B: password inside userPayload, fullName)
  const secRes = auth.createUserAccount(
    adminToken,
    {
      username: 'secretaire_nour',
      fullName: 'Nour Benali',
      role: 'SECRETARY',
      password: 'SecretarySecurePass2!',
    }
  );
  assert(secRes.success === true, 'Secretary account created with flexible payload');
  assert(secRes.user?.username === 'secretaire_nour', 'Secretary username matches');
  assert(secRes.user?.role === 'SECRETARY', 'Secretary role is SECRETARY');

  // 5. Verify users are saved in SQLite database
  const fullDbRes = database.getDatabase();
  assert(fullDbRes.success === true, 'getDatabase succeeded');
  const fullDb = fullDbRes.data;
  assert(fullDb.users.length >= 3, `Database contains ${fullDb.users.length} users (Admin, Doctor, Secretary)`);
  const foundDoctor = fullDb.users.find((u: any) => u.username === 'dr_karim');
  const foundSecretary = fullDb.users.find((u: any) => u.username === 'secretaire_nour');
  assert(Boolean(foundDoctor), 'Doctor found in database users');
  assert(Boolean(foundSecretary), 'Secretary found in database users');

  // 6. CRUCIAL TEST: Save database without newly created users in payload (e.g. from an un-synced cache)
  // Ensure that saveDatabase DOES NOT wipe the users table!
  const candidateSave = {
    ...fullDb,
    patients: [
      {
        id: 'pat-test-1',
        reference: 'PAT-2026-9999',
        firstName: 'Farid',
        lastName: 'Alili',
        birthDate: '1985-05-12',
        gender: 'M',
        phone: '0555123456',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    // Only pass admin user in payload.users to simulate an older cache
    users: [fullDb.users.find((u: any) => u.username === 'admin_principal')],
  };

  const saveRes = database.saveDatabase(candidateSave);
  assert(saveRes.success === true, 'saveDatabase executed successfully');

  // Verify that dr_karim and secretaire_nour are STILL in the database!
  const dbAfterSaveRes = database.getDatabase();
  const dbAfterSave = dbAfterSaveRes.data;
  const docAfterSave = dbAfterSave.users.find((u: any) => u.username === 'dr_karim');
  const secAfterSave = dbAfterSave.users.find((u: any) => u.username === 'secretaire_nour');
  assert(Boolean(docAfterSave), 'Doctor was NOT wiped by saveDatabase (UPSERT preserved user)');
  assert(Boolean(secAfterSave), 'Secretary was NOT wiped by saveDatabase (UPSERT preserved user)');

  // 7. Test Logins
  // Secretary logs in with valid credentials
  const secLogin = auth.loginUser('secretaire_nour', 'SecretarySecurePass2!');
  assert(secLogin.success === true, 'Secretary logs in with correct password');
  assert(secLogin.session?.role === 'SECRETARY', 'Secretary session role is SECRETARY');

  // Doctor logs in with valid credentials
  const docLogin = auth.loginUser('dr_karim', 'DoctorSecretPassword1!');
  assert(docLogin.success === true, 'Doctor logs in with correct password');
  assert(docLogin.session?.role === 'DOCTOR', 'Doctor session role is DOCTOR');

  // Invalid password rejected
  const wrongLogin = auth.loginUser('secretaire_nour', 'WrongPassword123!');
  assert(wrongLogin.success === false, 'Invalid password is firmly rejected');

  // 8. Toggle Active Status
  // Deactivate Secretary
  const deactRes = auth.toggleUserActiveStatus(adminToken, foundSecretary.id, false);
  assert(deactRes.success === true, 'Admin successfully deactivates Secretary');

  // Attempt login while deactivated
  const disabledLogin = auth.loginUser('secretaire_nour', 'SecretarySecurePass2!');
  assert(disabledLogin.success === false, 'Deactivated account cannot log in');
  assert(disabledLogin.error?.includes('désactivé') === true, 'Error indicates account is deactivated');

  // Reactivate Secretary
  const reactRes = auth.toggleUserActiveStatus(adminToken, foundSecretary.id, true);
  assert(reactRes.success === true, 'Admin successfully reactivates Secretary');

  const reactLogin = auth.loginUser('secretaire_nour', 'SecretarySecurePass2!');
  assert(reactLogin.success === true, 'Reactivated user logs in successfully');

  // 9. Sole Admin Protection
  const adminUser = fullDb.users.find((u: any) => u.username === 'admin_principal');
  const tryDeactSoleAdmin = auth.toggleUserActiveStatus(adminToken, adminUser.id, false);
  assert(tryDeactSoleAdmin.success === false, 'Cannot deactivate sole active administrator');

  const tryDeleteSoleAdmin = auth.deleteUserAccount(adminToken, adminUser.id);
  assert(tryDeleteSoleAdmin.success === false, 'Cannot delete sole active administrator');

  // 10. Non-Admin Authorization Gate
  // Secretary attempts to create user -> must fail
  const trySecCreate = auth.createUserAccount(secLogin.token, {
    username: 'fake_user',
    displayName: 'Fake',
    role: 'ADMIN',
  }, 'FakePassword123!');
  assert(trySecCreate.success === false, 'Non-admin user cannot create accounts');

  // 11. Delete User Account
  const delSec = auth.deleteUserAccount(adminToken, foundSecretary.id);
  assert(delSec.success === true, 'Admin successfully deleted Secretary account');

  const dbAfterDeleteRes = database.getDatabase();
  const dbAfterDelete = dbAfterDeleteRes.data;
  const secAfterDelete = dbAfterDelete.users.find((u: any) => u.username === 'secretaire_nour');
  assert(!secAfterDelete, 'Deleted user no longer exists in database users');

  const postDeleteLogin = auth.loginUser('secretaire_nour', 'SecretarySecurePass2!');
  assert(postDeleteLogin.success === false, 'Deleted user cannot log in');

  // 12. Security Check: Passwords hashed with scrypt, never plaintext
  const dbInstance = database.getDbInstance();
  const creds = dbInstance.prepare('SELECT * FROM user_credentials').all();
  for (const c of creds) {
    assert(c.password_hash !== 'AdminPassword123!', `Password for ${c.username} is hashed, not plaintext`);
    assert(c.salt && c.salt.length === 32, `Salt for ${c.username} is cryptographically random (32 hex chars)`);
  }

  // 13. updateUserAccess & RBAC Persistence Suite
  const permSecRes = auth.createUserAccount(
    adminToken,
    {
      username: 'sec_perms',
      displayName: 'Secrétaire Perms',
      role: 'SECRETARY',
    },
    'SecPermsPass#2026'
  );
  assert(permSecRes.success === true, 'Created secretary account for updateUserAccess tests');
  const permSecId = permSecRes.user.id;
  const permSecLogin = auth.loginUser('sec_perms', 'SecPermsPass#2026');
  assert(permSecLogin.success === true, 'sec_perms logged in');

  // Snapshot credentials before updateUserAccess
  const credsBefore = dbInstance
    .prepare('SELECT password_hash, salt FROM user_credentials WHERE user_id = ?')
    .get(permSecId);

  // 13a. Invalid session rejected
  const badSessRes = auth.updateUserAccess('invalid_token_xyz', {
    userId: permSecId,
    role: 'DOCTOR',
    customPermissions: null,
  });
  assert(badSessRes.success === false, 'updateUserAccess rejects invalid session token');

  // 13b. Non-authorized user (SECRETARY) rejected
  const secDeniedRes = auth.updateUserAccess(permSecLogin.token, {
    userId: permSecId,
    role: 'ADMIN',
    customPermissions: null,
  });
  assert(
    secDeniedRes.success === false && secDeniedRes.forbidden === true,
    'updateUserAccess rejects non-authorized SECRETARY actor'
  );

  // 13c. Invalid role rejected
  const badRoleRes = auth.updateUserAccess(adminToken, {
    userId: permSecId,
    role: 'SUPERADMIN',
    customPermissions: null,
  });
  assert(badRoleRes.success === false, 'updateUserAccess rejects invalid role SUPERADMIN');

  // 13d. Admin updates secretary permissions; unknown/non-boolean keys dropped
  const updatePermsRes = auth.updateUserAccess(adminToken, {
    userId: permSecId,
    role: 'SECRETARY',
    customPermissions: {
      'prescriptions.view': true,
      'billing.delete': true,
      'fake.unknown.key': true,
      'patients.delete': 'yes' as any,
    },
  });
  assert(updatePermsRes.success === true, 'Admin successfully updates secretary custom permissions');
  assert(updatePermsRes.user?.customPermissions?.['prescriptions.view'] === true, 'prescriptions.view override saved');
  assert(updatePermsRes.user?.customPermissions?.['billing.delete'] === true, 'billing.delete override saved');
  assert(!('fake.unknown.key' in (updatePermsRes.user?.customPermissions || {})), 'Unknown permission key dropped');
  assert(!('patients.delete' in (updatePermsRes.user?.customPermissions || {})), 'Non-boolean permission override dropped');
  assert(updatePermsRes.user?.permissions?.['prescriptions.view'] === true, 'Resolved permissions reflect override');
  assert(updatePermsRes.user?.permissions?.['patients.delete'] === false, 'Unmodified default remains false');

  // 13e. Credentials (password_hash & salt) remain untouched
  const credsAfter = dbInstance
    .prepare('SELECT password_hash, salt FROM user_credentials WHERE user_id = ?')
    .get(permSecId);
  assert(
    credsAfter.password_hash === credsBefore.password_hash && credsAfter.salt === credsBefore.salt,
    'updateUserAccess preserves password hash and salt'
  );

  // 13f. Existing session reflects updated permissions live
  const secLiveVal = auth.validateSession(permSecLogin.token);
  assert(
    secLiveVal.valid === true && secLiveVal.session?.permissions?.['prescriptions.view'] === true,
    'Existing session validates with live updated permissions'
  );

  // 13g. Audit log entry recorded
  const auditRow = dbInstance
    .prepare("SELECT * FROM auth_audit_log WHERE event_type = 'USER_ACCESS_UPDATED' AND target_user_id = ? ORDER BY created_at DESC LIMIT 1")
    .get(permSecId);
  assert(Boolean(auditRow), 'USER_ACCESS_UPDATED audit log entry recorded in SQLite');

  // 13h. Last active ADMIN cannot be demoted or lose users.manage_permissions
  const demoteLastAdmin = auth.updateUserAccess(adminToken, {
    userId: adminUser.id,
    role: 'DOCTOR',
    customPermissions: null,
  });
  assert(demoteLastAdmin.success === false, 'Last active ADMIN cannot be demoted');

  // 13i. Clinic owner protected even when a second active ADMIN exists
  const secondAdminRes = auth.createUserAccount(
    adminToken,
    { username: 'admin_secondary', displayName: 'Admin Secondaire', role: 'ADMIN' },
    'SecondAdminPass#2026'
  );
  assert(secondAdminRes.success === true, 'Created secondary ADMIN account');
  const secondAdminLogin = auth.loginUser('admin_secondary', 'SecondAdminPass#2026');
  assert(secondAdminLogin.success === true, 'Secondary ADMIN logged in');

  const demoteOwnerRes = auth.updateUserAccess(secondAdminLogin.token, {
    userId: adminUser.id,
    role: 'DOCTOR',
    customPermissions: null,
  });
  assert(demoteOwnerRes.success === false, 'Clinic owner cannot be demoted even by another active ADMIN');

  const stripOwnerPermRes = auth.updateUserAccess(secondAdminLogin.token, {
    userId: adminUser.id,
    role: 'ADMIN',
    customPermissions: { 'users.manage_permissions': false },
  });
  assert(stripOwnerPermRes.success === false, 'Clinic owner cannot lose users.manage_permissions');

  // 13j. Promote sec_perms to DOCTOR, close DB, reopen DB, verify persistence
  const promoteRes = auth.updateUserAccess(adminToken, {
    userId: permSecId,
    role: 'DOCTOR',
    customPermissions: null,
  });
  assert(promoteRes.success === true && promoteRes.user?.role === 'DOCTOR', 'Promoted sec_perms to DOCTOR');

  if (typeof database.closeDatabase === 'function') {
    database.closeDatabase();
  } else {
    dbInstance.close();
  }
  const reinitRes = database.initDatabase(testDbPath);
  assert(reinitRes.success === true, 'Reopened SQLite database cleanly');
  const persistedRow = database.getDbInstance().prepare('SELECT role, data FROM users WHERE id = ?').get(permSecId);
  const persistedData = JSON.parse(persistedRow.data);
  assert(
    persistedRow.role === 'DOCTOR' && persistedData.role === 'DOCTOR' && persistedData.customPermissions === null,
    'Updated role and cleared overrides persisted in SQLite after DB close and reopen'
  );

  // 13k. Preload, main IPC, and SupabaseSyncClient wiring checks
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const preloadSrc = fs.readFileSync(path.join(rootDir, 'electron/preload.cjs'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(rootDir, 'electron/main.cjs'), 'utf8');
  const supaSrc = fs.readFileSync(path.join(rootDir, 'electron/supabaseSyncClient.cjs'), 'utf8');
  assert(
    preloadSrc.includes("updateUserAccess: (token, payload) => ipcRenderer.invoke('auth:update-user-access', { token, ...payload })"),
    'electron/preload.cjs exposes updateUserAccess -> auth:update-user-access'
  );
  assert(
    mainSrc.includes("ipcMain.handle('auth:update-user-access'") &&
      mainSrc.includes('auth.updateUserAccess(') &&
      mainSrc.includes('client.updateUserAccess('),
    'electron/main.cjs handles auth:update-user-access for local and remote modes'
  );
  assert(
    supaSrc.includes('async updateUserAccess(') && supaSrc.includes("'/users/update-access'"),
    'electron/supabaseSyncClient.cjs implements updateUserAccess -> /users/update-access'
  );

  // Cleanup
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}

  console.log('===============================================================');
  console.log(`   TEST RESULTS: ${passedTests} PASSED, ${failedTests} FAILED   `);
  console.log('===============================================================');

  if (failedTests > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
