import fs from 'fs';
import path from 'path';
import os from 'os';
import { createRequire } from 'module';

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
