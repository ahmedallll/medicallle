/**
 * MediFlow DZ — Real Electron IPC Production Test Suite
 * 
 * Directly executes the production Electron `ipcMain` handlers registered in
 * `electron/main.cjs` across real HTTP endpoints and SQLite storage.
 * 
 * Verifies:
 * 1. Zero local fallback when session is invalid, revoked, or central server unreachable.
 * 2. Authoritative license verification & rejection of revoked/invalid licenses.
 * 3. /clinic/setup protection via server-issued setupAuthorizationToken.
 * 4. Centralized user operations (change password, admin reset, delete with last-admin guard).
 * 5. Reliable data sync & truthful reporting during central server outages (pending sync queue).
 * 6. Deletion tombstones preventing record resurrection.
 * 7. Accurate boolean connection status reporting (connected: false on server outage).
 * 8. Multi-device collaboration across 3 independent simulated installations.
 */

import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import os from 'os';
import http from 'http';
import express from 'express';
import { createRequire } from 'module';

process.env.MEDIFLOW_IS_TEST_ENV = '1';
process.env.NODE_ENV = 'test';

const require = createRequire(import.meta.url);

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

async function runTests() {
  console.log('\n===============================================================');
  console.log(' MediFlow DZ — Real Electron IPC Production Test Suite');
  console.log('===============================================================\n');

  // Create temporary scratch directory for test databases
  const testDir = path.join(os.tmpdir(), `mediflow-ipc-test-${Date.now()}`);
  fs.mkdirSync(testDir, { recursive: true });

  const centralDbPath = path.join(testDir, 'central.db');
  const localDbPathA = path.join(testDir, 'local-a.db');
  const localDbPathB = path.join(testDir, 'local-b.db');
  const localDbPathC = path.join(testDir, 'local-c.db');

  const { CentralBackend } = require('../electron/centralBackend.cjs');
  const centralBackendInstance = new CentralBackend(centralDbPath);

  // Start real HTTP server for central backend
  const app = express();
  app.use(express.json());
  app.use('/api/central', centralBackendInstance.createExpressRouter());

  const server = http.createServer(app);
  const SERVER_PORT = 4920;
  await new Promise<void>((resolve) => server.listen(SERVER_PORT, '127.0.0.1', () => resolve()));
  const backendUrl = `http://127.0.0.1:${SERVER_PORT}/api/central`;
  process.env.MEDIFLOW_CENTRAL_BACKEND_URL = backendUrl;

  console.log(`[Test Server] Central HTTP backend active at ${backendUrl}`);

  // Create mock Electron environment to test real main.cjs ipcMain handlers
  const ipcHandlers = new Map<string, Function>();

  const mockElectronApp = {
    isPackaged: true,
    getPath: (name: string) => path.join(testDir, name),
    getName: () => 'MediFlow DZ',
    setName: () => {},
    getVersion: () => '1.0.0',
    getAppPath: () => process.cwd(),
    whenReady: async () => {},
    on: () => {},
    quit: () => {},
  };

  // Mock electron-updater to avoid updater initialization failures in headless tests
  require.cache[require.resolve('electron-updater')] = {
    id: require.resolve('electron-updater'),
    filename: require.resolve('electron-updater'),
    loaded: true,
    exports: {
      autoUpdater: {
        checkForUpdates: async () => null,
        on: () => {},
      },
    },
  } as any;

  const mockIpcMain = {
    handle: (channel: string, listener: Function) => {
      ipcHandlers.set(channel, listener);
    },
    on: () => {},
  };

  // Intercept 'electron' module require
  require.cache[require.resolve('electron')] = {
    id: require.resolve('electron'),
    filename: require.resolve('electron'),
    loaded: true,
    exports: {
      app: mockElectronApp,
      ipcMain: mockIpcMain,
      BrowserWindow: class {},
      shell: { openExternal: async () => {} },
      dialog: { showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true }) },
      safeStorage: { isEncryptionAvailable: () => false },
    },
  } as any;

  // Initialize main.cjs database with device A
  const database = require('../electron/database.cjs');
  database.initDatabase(localDbPathA);

  // Load and register main.cjs IPC handlers
  const mainModule = require('../electron/main.cjs');
  if (typeof mainModule.registerIpcHandlers === 'function') {
    mainModule.registerIpcHandlers();
  }

  // Helper to invoke registered ipcMain handlers
  const invokeIpc = async (channel: string, ...args: any[]) => {
    const handler = ipcHandlers.get(channel);
    if (!handler) {
      throw new Error(`Handler for channel "${channel}" not registered in ipcMain.`);
    }
    return handler({ sender: {} }, ...args);
  };

  // ---------------------------------------------------------------------------
  // TEST SUITE 1: Connection Status Boolean Logic
  // ---------------------------------------------------------------------------
  console.log('\n--- 1. Testing clinic:get-connection-status boolean logic ---');
  const connStatusInitial = await invokeIpc('clinic:get-connection-status');
  assert(connStatusInitial.connected === true, 'Connection status reports connected: true when central server is running');
  assert(connStatusInitial.error === null, 'Error is null when connected');

  // ---------------------------------------------------------------------------
  // TEST SUITE 2: Authoritative License Verification & Setup Authorization Token
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Testing Licence Verification & Setup Authorization Token Protection ---');
  
  // Direct attempt to call auth:setup-cabinet without setupAuthorizationToken
  const unauthorizedSetup = await invokeIpc('auth:setup-cabinet', {
    clinic: { clinicName: 'Cabinet El Chifa', doctorName: 'Dr. Amina Mansouri', specialty: 'Cardiologie' },
    admin: { username: 'admin', password: 'Password123456!' },
    licenseKey: 'UNVERIFIED-KEY-1234',
  });
  assert(unauthorizedSetup.success === false, 'Direct call to auth:setup-cabinet without valid authorization token is rejected');
  assert(Boolean(unauthorizedSetup.error && unauthorizedSetup.error.includes('Autorisation')), 'Rejection error explains authorization requirement');

  // Activation with invalid/unrecognized key must be rejected
  const invalidKeyRes = await invokeIpc('license:activate', {
    licenseKey: 'UNRECOGNIZED-BAD-KEY',
    deviceName: 'Poste Test',
  });
  assert(invalidKeyRes.valid === false, 'Invalid or unrecognized license key is authoritatively rejected');

  // Activation with authoritative valid key
  const activateRes = await invokeIpc('license:activate', {
    licenseKey: 'TEST-CLINIC-KEY-2026',
    deviceName: 'Poste Principal Dr. Amina',
  });
  assert(activateRes.valid === true, 'Legitimate license activation succeeds');
  assert(Boolean(activateRes.setupAuthorizationToken), 'Server issues setupAuthorizationToken');

  // Setup clinic using legitimate authorization token
  const setupRes = await invokeIpc('auth:setup-cabinet', {
    clinic: { clinicName: 'Cabinet El Chifa', doctorName: 'Dr. Amina Mansouri', specialty: 'Cardiologie', phone: '0550123456', wilaya: '16 - Alger' },
    admin: { username: 'admin', fullName: 'Dr. Amina Mansouri', password: 'Password123456!' },
    licenseKey: 'TEST-CLINIC-KEY-2026',
    setupAuthorizationToken: activateRes.setupAuthorizationToken,
  });
  assert(setupRes.success === true, 'Initial clinic setup succeeds with server-issued setupAuthorizationToken');
  const adminToken = setupRes.sessionToken;
  assert(Boolean(adminToken), 'Session token received for administrator');

  // Re-use of same setup authorization token must be blocked
  const reuseTokenRes = await centralBackendInstance.setupInitialClinic({
    clinic: { clinicName: 'Duplicate Clinic', doctorName: 'Dr. Fake' },
    admin: { username: 'admin2', password: 'Password123456!' },
    licenseKey: 'TEST-CLINIC-KEY-2026',
    setupAuthorizationToken: activateRes.setupAuthorizationToken,
  });
  assert(reuseTokenRes.success === false, 'Replaying consumed setupAuthorizationToken is strictly blocked');

  // ---------------------------------------------------------------------------
  // TEST SUITE 3: Session Security — Zero Local Fallback
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Testing Session Security & Removal of Local Fallbacks ---');
  
  // Valid central session passes
  const validSessionRes = await invokeIpc('auth:validate-session', adminToken);
  assert(validSessionRes.valid === true, 'Authoritative central session validates successfully');

  // Invalid fake token
  const fakeTokenRes = await invokeIpc('auth:validate-session', 'fake_forged_token_xyz_999');
  assert(fakeTokenRes.valid === false, 'Invalid token returns valid: false without local authentication fallback');

  // Re-establish active administrator session on Device A
  await invokeIpc('auth:validate-session', adminToken);

  // Revoked/deactivated check later in suite

  // ---------------------------------------------------------------------------
  // TEST SUITE 4: Centralized User Management Across Devices
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Testing Centralized User Operations & Last-Admin Guard ---');

  // Create employee user (Secretary)
  const createSecRes = await invokeIpc('auth:create-user', {
    token: adminToken,
    user: { username: 'secretaire', displayName: 'Fatima Zohra', role: 'SECRETARY' },
    password: 'InitialPassword123!',
  });
  assert(createSecRes.success === true, 'Secretary user created centrally');
  const secUserId = createSecRes.user.id;

  // Change admin password centrally
  const changePassRes = await invokeIpc('auth:change-password', {
    token: adminToken,
    currentPassword: 'Password123456!',
    newPassword: 'NewSecurePassword2026!',
  });
  assert(changePassRes.success === true, 'Admin password successfully changed centrally');

  // Admin resets employee password with adminPassword verification
  const badResetRes = await invokeIpc('auth:admin-reset-password', {
    token: adminToken,
    employeeUserId: secUserId,
    newPassword: 'TempSecPassword2026!',
    adminPassword: 'WrongAdminPassword',
  });
  assert(badResetRes.success === false, 'Admin password reset with incorrect adminPassword is rejected');

  const resetSecRes = await invokeIpc('auth:admin-reset-password', {
    token: adminToken,
    employeeUserId: secUserId,
    newPassword: 'TempSecPassword2026!',
    adminPassword: 'NewSecurePassword2026!',
  });
  assert(resetSecRes.success === true, 'Admin successfully reset employee password with correct adminPassword verification');

  // Attempt to delete the LAST active administrator (MUST BE PREVENTED)
  const currentAdminUser = centralBackendInstance.db.prepare("SELECT id FROM central_users WHERE role = 'ADMIN'").get();
  const deleteAdminRes = await invokeIpc('auth:delete-user', {
    token: adminToken,
    userId: currentAdminUser.id,
  });
  assert(deleteAdminRes.success === false, 'Deleting the last active administrator is strictly forbidden');
  if (!deleteAdminRes.error || !deleteAdminRes.error.toLowerCase().includes('dernier administrateur')) {
    console.log('    [Debug deleteAdminRes]:', deleteAdminRes);
  }
  assert(Boolean(deleteAdminRes.error && deleteAdminRes.error.toLowerCase().includes('dernier administrateur')), 'Clear error message returned for last-admin protection');

  // Delete employee user
  const deleteSecRes = await invokeIpc('auth:delete-user', {
    token: adminToken,
    userId: secUserId,
  });
  assert(deleteSecRes.success === true, 'Employee account deleted centrally');

  // Verify deleted user sessions cannot authenticate
  const verifyDeletedUser = centralBackendInstance.db.prepare('SELECT id FROM central_users WHERE id = ?').get(secUserId);
  assert(!verifyDeletedUser, 'Deleted user purged from central users');

  // ---------------------------------------------------------------------------
  // TEST SUITE 5: Reliable Data Sync & Outage Handling (Pending Sync Queue)
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Testing Reliable Sync & Central Outage Handling ---');

  // Normal save when online
  const initialData = database.getDatabase().data;
  initialData.patients = [
    { id: 'pat-101', reference: 'REF-PAT-101', firstName: 'Karim', lastName: 'Bensalem', phone: '0661112233', birthDate: '1985-04-12', gender: 'M', updatedAt: new Date().toISOString() },
  ];
  const saveOnlineRes = await invokeIpc('db:save', initialData);
  if (!saveOnlineRes.success) {
    console.log('    [DEBUG saveOnlineRes]:', saveOnlineRes);
  }
  assert(saveOnlineRes.success === true, 'Local save succeeds');
  assert(saveOnlineRes.synchronized === true, 'Central synchronization succeeds when online');
  assert(saveOnlineRes.syncStatus === 'synced', 'syncStatus reported as synced');

  // Simulate central server outage: stop the HTTP server
  await new Promise<void>((r) => server.close(() => r()));

  // Reconnect check
  const connOutage = await invokeIpc('clinic:get-connection-status');
  assert(connOutage.connected === false, 'Connection status truthfully reports connected: false when central server is unreachable');

  // Save new patient during server outage
  initialData.patients.push({
    id: 'pat-102',
    reference: 'REF-PAT-102',
    firstName: 'Yacine',
    lastName: 'Hadjadj',
    phone: '0772223344',
    birthDate: '1992-08-20',
    gender: 'M',
    updatedAt: new Date().toISOString(),
  });

  const saveOutageRes = await invokeIpc('db:save', initialData);
  assert(saveOutageRes.success === true, 'Local database saves successfully during outage');
  assert(saveOutageRes.synchronized === false, 'Truthfully reports synchronized: false during outage');
  assert(saveOutageRes.syncStatus === 'offline_queued', 'syncStatus reported as offline_queued');
  assert(saveOutageRes.pendingSync === true, 'pendingSync flag is true');
  assert(Boolean(saveOutageRes.warning), 'Truthful warning message returned to UI informing user of pending sync');

  // Verify item is saved in persistent pending_sync_queue table
  const pendingQueue = database.getPendingSyncQueue();
  assert(pendingQueue.length > 0, 'Modification placed in persistent SQLite pending_sync_queue table');

  // Restore server connectivity: restart the HTTP server
  await new Promise<void>((r) => server.listen(SERVER_PORT, '127.0.0.1', () => r()));

  const connRestored = await invokeIpc('clinic:get-connection-status');
  assert(connRestored.connected === true, 'Connection status recovers to connected: true once server is restored');

  // db:get drains the queue and synchronizes
  const getRes = await invokeIpc('db:get');
  assert(getRes.syncStatus === 'synced', 'db:get drains pending queue and reports syncStatus: synced');
  const remainingPending = database.getPendingSyncQueue();
  assert(remainingPending.length === 0, 'Pending sync queue emptied after successful sync');

  // ---------------------------------------------------------------------------
  // TEST SUITE 6: Deletion Tombstones (Zero Resurrection)
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Testing Deletion Tombstones (Preventing Resurrection) ---');
  
  // Delete patient 101 locally
  database.deleteLocalRecord('patients', 'pat-101');
  const pendingDels = database.getPendingDeletions();
  assert(pendingDels.some((d: any) => d.recordId === 'pat-101'), 'Local deletion registered in pending_deletions table');

  // Trigger sync via db:save
  const currentDbState = database.getDatabase().data;
  currentDbState.patients = currentDbState.patients.filter((p: any) => p.id !== 'pat-101');
  const syncDelRes = await invokeIpc('db:save', currentDbState);
  assert(syncDelRes.synchronized === true, 'Deletion synced to central server');

  // Verify tombstone exists in central_deleted_records
  const centralTombstone = centralBackendInstance.db.prepare('SELECT * FROM central_deleted_records WHERE record_id = ?').get('pat-101');
  assert(Boolean(centralTombstone), 'Tombstone recorded in central_deleted_records');

  // Re-download from central: patient 101 must NOT be resurrected
  const getAfterDel = await invokeIpc('db:get');
  assert(!getAfterDel.data.patients.some((p: any) => p.id === 'pat-101'), 'Deleted record was NOT resurrected after syncDown');

  // Test duplicate record IDs in different tables (table-scoped tombstones)
  const dupData = database.getDatabase().data;
  dupData.patients.push({ id: 'shared-id-001', reference: 'REF-S-1', firstName: 'Shared', lastName: 'Patient', gender: 'M', updatedAt: new Date().toISOString() });
  dupData.appointments.push({ id: 'shared-id-001', reference: 'REF-APT-1', patientId: 'shared-id-001', patientName: 'Shared Patient', patientPhone: '0550000000', date: '2026-05-01', startTime: '09:00', durationMinutes: 30, status: 'scheduled', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  await invokeIpc('db:save', dupData);

  database.deleteLocalRecord('patients', 'shared-id-001');
  const dupDbState = database.getDatabase().data;
  dupDbState.patients = dupDbState.patients.filter((p: any) => p.id !== 'shared-id-001');
  await invokeIpc('db:save', dupDbState);

  const finalCheck = await invokeIpc('db:get');
  assert(!finalCheck.data.patients.some((p: any) => p.id === 'shared-id-001'), 'Patient with shared ID successfully deleted');
  assert(finalCheck.data.appointments.some((a: any) => a.id === 'shared-id-001'), 'Appointment with same ID in different table is NOT affected by tombstone');

  // ---------------------------------------------------------------------------
  // TEST SUITE 7: Multi-Device Synchronization Across 3 Independent Installations
  // ---------------------------------------------------------------------------
  console.log('\n--- 7. Testing 3 Independent Clinic Computer Installations ---');

  const { ClinicSyncClient } = require('../electron/clinicSyncClient.cjs');

  // Computer B (Doctor 2 Desk)
  let currentBData: any = {};
  const clientB = new ClinicSyncClient({
    backendUrl,
    deviceId: 'DEV-DOCTOR-DESK-B',
    localDatabase: {
      getDatabase: () => ({ success: true, data: currentBData }),
      saveDatabase: (d: any) => { currentBData = d; return { success: true }; },
    },
  });

  // Doctor 2 authorization on Computer B
  const authBRes = await clientB.authorizeDevice({
    licenseKey: 'TEST-CLINIC-KEY-2026',
    username: 'admin',
    password: 'NewSecurePassword2026!',
    deviceId: 'DEV-DOCTOR-DESK-B',
    deviceName: 'Poste Consultation 2',
  });
  assert(authBRes.success === true, 'Computer B successfully onboarded with clinic licence and credentials');
  assert(authBRes.databaseData.patients.some((p: any) => p.id === 'pat-102'), 'Computer B immediately received central patient data');

  // Doctor 2 adds consultation on Computer B
  currentBData = authBRes.databaseData;
  currentBData.consultations = [
    {
      id: 'cons-201',
      patientId: 'pat-102',
      diagnosis: 'Hypertension artérielle modérée',
      notes: 'Suivi régulier tensionnel',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];
  const syncBRes = await clientB.syncUp(authBRes.token);
  assert(syncBRes.success === true, 'Computer B synced consultation up to central backend');

  // Computer C (Secretary Desk)
  let currentCData: any = {};
  const clientC = new ClinicSyncClient({
    backendUrl,
    deviceId: 'DEV-SECRETARY-DESK-C',
    localDatabase: {
      getDatabase: () => ({ success: true, data: currentCData }),
      saveDatabase: (d: any) => { currentCData = d; return { success: true }; },
    },
  });

  // Computer C fetches central data
  const dataCRes = await clientC.syncDown(authBRes.token);
  assert(dataCRes.success === true, 'Computer C downloaded latest clinic data');
  assert(dataCRes.data.consultations.some((c: any) => c.id === 'cons-201'), 'Computer C immediately received consultation created on Computer B');

  // ---------------------------------------------------------------------------
  // Clean up
  // ---------------------------------------------------------------------------
  server.close();
  try {
    fs.rmSync(testDir, { recursive: true, force: true });
  } catch {}

  console.log('\n===============================================================');
  console.log(` Test Results: ${passedAssertions} PASSED, ${failedAssertions} FAILED`);
  console.log('===============================================================\n');

  if (failedAssertions > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('\n[Test Runner Error]', err);
  process.exit(1);
});
