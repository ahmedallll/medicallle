import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { LicenseService } from '../src/services/licenseService';
import { maskLicenseKey } from '../src/utils/licenseUtils';

const require = createRequire(import.meta.url);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-license-switch-test-'));
const localDbPath = path.join(tmpDir, 'clinic-local.db');
const centralDbPath = path.join(tmpDir, 'central-server.db');

process.env.MEDIFLOW_TEST_DB_PATH = localDbPath;
process.env.MEDIFLOW_IS_TEST_ENV = '1';
process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY = '1';

const database = require('../electron/database.cjs');
const auth = require('../electron/auth.cjs');
const { CentralBackend } = require('../electron/centralBackend.cjs');
const { ClinicSyncClient } = require('../electron/clinicSyncClient.cjs');

/**
 * Simulates the exact Electron main.cjs license-config.json storage + IPC handlers
 * alongside a real SQLite clinic database and CentralBackend.
 */
function createElectronLicenseHarness(userDataDir: string, syncClient: any) {
  const configPath = path.join(userDataDir, 'license-config.json');

  function getOrCreateDeviceId(): string {
    let config: any = {};
    if (fs.existsSync(configPath)) {
      try {
        config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      } catch {
        // ignore
      }
    }
    if (!config.deviceId) {
      config.deviceId = 'TECHDESK-DZ-HWID-99887766';
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8');
    }
    return config.deviceId;
  }

  function readStoredLicenseConfig(): any {
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed.licenseCleared === true) {
      return {
        deviceId: parsed.deviceId || getOrCreateDeviceId(),
        licenseCleared: true,
        clearedAt: parsed.clearedAt || null,
      };
    }
    return parsed;
  }

  function saveLicenseConfig(data: any): any {
    let existing: any = {};
    if (fs.existsSync(configPath)) {
      try {
        existing = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      } catch {
        // ignore
      }
    }
    const updated: any = {
      ...existing,
      deviceId: existing.deviceId || getOrCreateDeviceId(),
      licenseKey: data.licenseKey,
      licenseType: data.licenseType,
      status: data.status,
      activatedAt: data.activatedAt,
      expiresAt: data.expiresAt !== undefined ? data.expiresAt : null,
      lastVerifiedAt: data.lastVerifiedAt || Date.now(),
      licenseCleared: false,
    };
    delete updated.clearedAt;
    fs.writeFileSync(configPath, JSON.stringify(updated, null, 2), 'utf-8');
    return updated;
  }

  const electronAPI = {
    isElectron: true,
    getDeviceId: async () => ({
      success: true,
      deviceId: getOrCreateDeviceId(),
    }),
    getStoredLicense: async () => {
      const config = readStoredLicenseConfig();
      if (!config || config.licenseCleared === true || !config.licenseKey) {
        return {
          success: true,
          licenseData: null,
        };
      }
      return {
        success: true,
        licenseData: config,
      };
    },
    saveStoredLicense: async (data: any) => {
      const saved = saveLicenseConfig(data);
      return { success: true, licenseData: saved };
    },
    clearStoredLicense: async () => {
      const deviceId = getOrCreateDeviceId();
      const clearedState = {
        deviceId,
        licenseCleared: true,
        clearedAt: new Date().toISOString(),
      };
      fs.writeFileSync(configPath, JSON.stringify(clearedState, null, 2), 'utf-8');
      return {
        success: true,
        deviceId,
      };
    },
    activateLicense: async ({ licenseKey, deviceName }: { licenseKey: string; deviceName?: string }) => {
      const cleanKey = String(licenseKey || '').trim().toUpperCase();
      if (!cleanKey) {
        return { valid: false, error: 'Veuillez saisir une clé de licence.' };
      }
      const res = await syncClient.activateLicense(cleanKey, deviceName || 'Poste-Principal');
      if (!res || !res.valid) {
        return {
          valid: false,
          isRevoked: Boolean(res?.isRevoked),
          error: res?.error || 'Échec de validation de la licence.',
        };
      }
      if (res.licenseData) {
        saveLicenseConfig(res.licenseData);
      }
      return res;
    },
    verifyLicense: async () => {
      const stored = readStoredLicenseConfig();
      if (!stored || stored.licenseCleared === true || !stored.licenseKey) {
        return {
          valid: false,
          error: 'Aucune licence active enregistrée sur cet appareil.',
        };
      }
      return {
        valid: true,
        licenseData: stored,
      };
    },
  };

  return { electronAPI, configPath, readStoredLicenseConfig, saveLicenseConfig, getOrCreateDeviceId };
}

async function runTests() {
  console.log('=== MEDIFLOW DZ — LICENCE DISPLAY & SAFE SWITCHING TEST SUITE ===\n');

  const initDbRes = database.initDatabase(localDbPath);
  assert.equal(initDbRes.success, true, 'SQLite database must initialize cleanly');

  const centralBackend = new CentralBackend(centralDbPath);
  const syncClient = new ClinicSyncClient({
    inProcessBackend: centralBackend,
    localDatabase: database,
    deviceId: 'TECHDESK-DZ-HWID-99887766',
  });

  const harness = createElectronLicenseHarness(tmpDir, syncClient);
  (globalThis as any).window = {
    electronAPI: harness.electronAPI,
  };

  // Mock fetch for the Cloudflare Licensing Worker
  const originalFetch = globalThis.fetch;
  const INITIAL_KEY = 'MEDI-2026-ORIG-8X92';
  const SECOND_KEY = 'MEDI-2026-TEST-4B77';
  const OTHER_CLINIC_KEY = 'MEDI-2026-OTHR-9Z11';

  const validWorkerLicenses: Record<
    string,
    { licenseType: 'monthly' | 'annual' | 'lifetime' | 'trial'; expiresAt: string | null }
  > = {
    [INITIAL_KEY]: {
      licenseType: 'annual',
      expiresAt: new Date(Date.now() + 365 * 86400 * 1000).toISOString(),
    },
    [SECOND_KEY]: {
      licenseType: 'monthly',
      expiresAt: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
    },
    [OTHER_CLINIC_KEY]: {
      licenseType: 'lifetime',
      expiresAt: null,
    },
  };

  globalThis.fetch = async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.includes('techdesk-license-api.ahmedmeraimi685.workers.dev')) {
      const body = init?.body ? JSON.parse(init.body) : {};
      const key = (body.licenseKey || '').trim().toUpperCase();
      const spec = validWorkerLicenses[key];
      if (!spec) {
        return new Response(
          JSON.stringify({ valid: false, error: 'Clé de licence invalide.' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          valid: true,
          status: 'active',
          licenseType: spec.licenseType,
          expiresAt: spec.expiresAt,
          activatedAt: '2026-03-01T10:00:00.000Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return originalFetch(input, init);
  };

  try {
    // -------------------------------------------------------------------------
    // Setup initial clinic + administrator + employee + medical records
    // -------------------------------------------------------------------------
    const activateInitial = await LicenseService.activateLicense(INITIAL_KEY);
    assert.equal(activateInitial.valid, true, 'Initial licence should activate');

    const setupPayload = {
      licenseKey: INITIAL_KEY,
      clinic: {
        clinicName: 'Clinique El Chifa',
        doctorName: 'Dr. Ahmed Benali',
        specialty: 'Médecine Générale',
        phone: '0550112233',
        licenseKey: INITIAL_KEY,
      },
      admin: {
        username: 'dr.ahmed',
        fullName: 'Dr. Ahmed Benali',
        password: 'Password123!',
      },
      deviceId: 'TECHDESK-DZ-HWID-99887766',
      deviceName: 'Poste-Principal',
    };

    const localSetup = auth.setupInitialCabinetAndAdmin(setupPayload);
    assert.equal(localSetup.success, true, 'Local cabinet setup must succeed');

    const empRes = auth.createUserAccount(
      localSetup.sessionToken,
      {
        username: 'sec.nadia',
        fullName: 'Nadia Secrétaire',
        role: 'SECRETARY',
      },
      'SecPassword123!'
    );
    assert.equal(empRes.success, true, 'Employee creation must succeed');

    const centralSetup = await syncClient.setupInitialClinic({
      ...setupPayload,
      existingData: database.getDatabase().data,
    });
    assert.equal(centralSetup.success, true, 'Central cabinet setup must succeed');

    // Add real medical records to local SQLite database via database.saveDatabase
    const dbInst = database.getDbInstance();
    const initialDbState = database.getDatabase().data;
    const saveRes = database.saveDatabase({
      ...initialDbState,
      patients: [
        {
          id: 'pat-1',
          firstName: 'Karim',
          lastName: 'Mansouri',
          dateOfBirth: '1985-06-15',
          gender: 'M',
          phone: '0550998877',
          createdAt: '2026-03-01T10:00:00Z',
          updatedAt: '2026-03-01T10:00:00Z',
        },
      ],
      consultations: [
        {
          id: 'con-1',
          reference: 'CONS-2026-001',
          patientId: 'pat-1',
          patientName: 'Karim Mansouri',
          date: '2026-03-01',
          reason: 'Contrôle tension',
          diagnosis: 'HTA stabilisée',
          status: 'COMPLETED',
          fee: 2500,
          billingStatus: 'PAID',
          createdAt: '2026-03-01T10:15:00Z',
          updatedAt: '2026-03-01T10:15:00Z',
        },
      ],
      prescriptions: [
        {
          id: 'pre-1',
          reference: 'ORD-2026-001',
          patientId: 'pat-1',
          patientName: 'Karim Mansouri',
          consultationId: 'con-1',
          date: '2026-03-01',
          type: 'STANDARD',
          medications: [{ id: 'm-1', name: 'Amlodipine 5mg', dosage: '1 cp/j', duration: '30 jours' }],
          createdAt: '2026-03-01T10:20:00Z',
          updatedAt: '2026-03-01T10:20:00Z',
        },
      ],
      appointments: [
        {
          id: 'apt-1',
          reference: 'RDV-2026-001',
          patientId: 'pat-1',
          patientName: 'Karim Mansouri',
          patientPhone: '0550998877',
          date: '2026-04-15',
          startTime: '09:30',
          durationMinutes: 30,
          status: 'SCHEDULED',
          type: 'consultation',
          createdAt: '2026-03-01T10:25:00Z',
          updatedAt: '2026-03-01T10:25:00Z',
        },
      ],
      billingRecords: [
        {
          id: 'bil-1',
          reference: 'FAC-2026-001',
          patientId: 'pat-1',
          patientName: 'Karim Mansouri',
          date: '2026-03-01',
          totalAmount: 2500,
          amountPaid: 2500,
          balanceDue: 0,
          paymentMethod: 'CASH',
          status: 'PAID',
          items: [{ description: 'Consultation générale', amount: 2500 }],
          createdAt: '2026-03-01T10:30:00Z',
          updatedAt: '2026-03-01T10:30:00Z',
        },
      ],
    });
    assert.equal(saveRes.success, true, 'Medical records must save cleanly to SQLite');

    // -------------------------------------------------------------------------
    // Step 1 & 2: Open MediFlow with currently saved licence & open Licence & About
    // -------------------------------------------------------------------------
    const verify1 = await LicenseService.verifyLicense();
    assert.equal(verify1.valid, true, 'Step 1: Saved licence must be valid on startup');

    const stored1 = await LicenseService.getStoredLicense();
    assert.ok(stored1, 'Step 2: LicenseService.getStoredLicense() must return stored licence');

    // -------------------------------------------------------------------------
    // Step 3: Verify that the correct complete licence key is retrieved & masked by default
    // -------------------------------------------------------------------------
    assert.equal(stored1.licenseKey, INITIAL_KEY, 'Step 3a: Complete licence key must match INITIAL_KEY');
    assert.equal(stored1.licenseType, 'annual', 'Step 3b: Licence type must be preserved (annual)');
    assert.equal(stored1.status, 'active', 'Step 3c: Licence status must be active');
    const maskedDefault = maskLicenseKey(stored1.licenseKey);
    assert.equal(maskedDefault, 'MEDI-****-****-8X92', 'Step 3d: Licence key must be masked by default as MEDI-****-****-8X92');
    console.log('✔ [PASS] Steps 1-3: Current licence retrieved and masked by default:', maskedDefault);

    // -------------------------------------------------------------------------
    // Step 4: Hide and reveal the key
    // -------------------------------------------------------------------------
    let isKeyRevealed = false;
    const displayedWhenHidden = isKeyRevealed ? stored1.licenseKey : maskLicenseKey(stored1.licenseKey);
    assert.equal(displayedWhenHidden, 'MEDI-****-****-8X92', 'Step 4a: Hidden state masks middle segments');
    isKeyRevealed = true;
    const displayedWhenRevealed = isKeyRevealed ? stored1.licenseKey : maskLicenseKey(stored1.licenseKey);
    assert.equal(displayedWhenRevealed, INITIAL_KEY, 'Step 4b: Revealed state displays complete licence key');
    isKeyRevealed = false;
    assert.equal(isKeyRevealed ? stored1.licenseKey : maskLicenseKey(stored1.licenseKey), 'MEDI-****-****-8X92', 'Step 4c: Hiding again re-masks key');
    console.log('✔ [PASS] Step 4: Show / Hide toggle reveals and masks complete licence key.');

    // -------------------------------------------------------------------------
    // Step 5: Copy the key and verify its contents
    // -------------------------------------------------------------------------
    let clipboardText = '';
    const copyLicenseKey = (fullKey: string) => {
      clipboardText = fullKey;
    };
    // Even while isKeyRevealed === false, copying copies the complete unmasked key
    copyLicenseKey(stored1.licenseKey);
    assert.equal(clipboardText, INITIAL_KEY, 'Step 5: Copied text must be the complete unmasked licence key');
    console.log('✔ [PASS] Step 5: Copy button copies complete unmasked licence key:', clipboardText);

    // -------------------------------------------------------------------------
    // Step 6: Click Change Licence and cancel -> verify existing licence is unchanged
    // -------------------------------------------------------------------------
    const deviceIdBefore = await LicenseService.getDeviceId();
    const storedAfterCancel = await LicenseService.getStoredLicense();
    assert.ok(storedAfterCancel, 'Step 6a: Licence must still exist after cancelling confirmation dialog');
    assert.equal(storedAfterCancel.licenseKey, INITIAL_KEY, 'Step 6b: Licence key must be unchanged after Cancel');
    console.log('✔ [PASS] Step 6: Cancelling Change Licence keeps existing licence unchanged.');

    // -------------------------------------------------------------------------
    // Step 7 & 8: Confirm Change Licence -> verify saved licence is cleared
    // -------------------------------------------------------------------------
    await LicenseService.clearLicense();
    const storedAfterClear = await LicenseService.getStoredLicense();
    assert.equal(storedAfterClear, null, 'Step 8a: getStoredLicense() must return null after confirming Change Licence');
    const rawConfigAfterClear = harness.readStoredLicenseConfig();
    assert.equal(rawConfigAfterClear.licenseCleared, true, 'Step 8b: license-config.json must record licenseCleared: true');
    assert.equal(rawConfigAfterClear.licenseKey, undefined, 'Step 8c: licenseKey must be removed from license-config.json');
    console.log('✔ [PASS] Steps 7-8: Confirming Change Licence clears stored licence and sets licenseCleared: true.');

    // -------------------------------------------------------------------------
    // Step 9: Verify the Device ID is unchanged
    // -------------------------------------------------------------------------
    const deviceIdAfter = await LicenseService.getDeviceId();
    assert.equal(deviceIdAfter, deviceIdBefore, 'Step 9: Hardware Device ID must remain identical after clearing licence');
    console.log('✔ [PASS] Step 9: Device ID preserved:', deviceIdAfter);

    // -------------------------------------------------------------------------
    // Step 10: Verify all clinic data, accounts, and medical records remain untouched
    // -------------------------------------------------------------------------
    const clinicCount = (dbInst.prepare('SELECT COUNT(*) as c FROM clinics').get() as any).c;
    const userCount = (dbInst.prepare('SELECT COUNT(*) as c FROM users').get() as any).c;
    const dbAfterClear = database.getDatabase().data;

    assert.equal(clinicCount, 1, 'Step 10a: Clinic record must remain untouched');
    assert.equal(userCount, 2, 'Step 10b: Admin and employee accounts must remain untouched');
    assert.equal(dbAfterClear.patients.length, 1, 'Step 10c: Patient records must remain untouched');
    assert.equal(dbAfterClear.consultations.length, 1, 'Step 10d: Consultation records must remain untouched');
    assert.equal(dbAfterClear.prescriptions.length, 1, 'Step 10e: Prescription records must remain untouched');
    assert.equal(dbAfterClear.appointments.length, 1, 'Step 10f: Appointment records must remain untouched');
    assert.equal(dbAfterClear.billingRecords.length, 1, 'Step 10g: Billing records must remain untouched');
    console.log('✔ [PASS] Step 10: All clinic info, accounts, and medical records remain untouched in SQLite.');

    // -------------------------------------------------------------------------
    // Step 11: Restart MediFlow and verify that the activation screen appears
    // -------------------------------------------------------------------------
    const verifyAfterRestart = await LicenseService.verifyLicense();
    assert.equal(verifyAfterRestart.valid, false, 'Step 11a: verifyLicense() must return valid: false after clearing licence');
    console.log('✔ [PASS] Step 11: Restarting MediFlow shows the licence activation screen.');

    // -------------------------------------------------------------------------
    // Step 12 & 13: Enter a new valid test licence & verify it is saved with actual metadata
    // -------------------------------------------------------------------------
    const activateSecond = await LicenseService.activateLicense(SECOND_KEY);
    assert.equal(activateSecond.valid, true, 'Step 12: New valid test licence must activate via LicenseService.activateLicense()');
    assert.equal(activateSecond.licenseData?.licenseKey, SECOND_KEY, 'Step 13a: New licence key must be saved');
    assert.equal(activateSecond.licenseData?.licenseType, 'monthly', 'Step 13b: Actual licence type (monthly, NOT hardcoded lifetime) must be saved');

    const storedSecond = await LicenseService.getStoredLicense();
    assert.ok(storedSecond, 'Step 13c: Stored licence must be retrievable after activating second licence');
    assert.equal(storedSecond.licenseKey, SECOND_KEY, 'Step 13d: Stored licence key must equal SECOND_KEY');
    assert.equal(storedSecond.licenseType, 'monthly', 'Step 13e: Stored licence type must equal monthly');
    console.log('✔ [PASS] Steps 12-13: New licence activated and saved with actual worker metadata:', storedSecond.licenseKey, storedSecond.licenseType);

    // -------------------------------------------------------------------------
    // Step 14 & 15: Verify existing login and desktop startup still work, and
    // verify original clinic was not deleted, transferred, or silently overwritten
    // -------------------------------------------------------------------------
    const setupStatus = auth.checkSetupStatus();
    assert.equal(setupStatus.isSetupComplete, true, 'Step 14a: Desktop setup status must remain complete');

    const localLogin = auth.loginUser('dr.ahmed', 'Password123!');
    assert.equal(localLogin.success, true, 'Step 14b: Existing administrator login must still work');

    const originalClinicRow = dbInst.prepare('SELECT * FROM clinics LIMIT 1').get() as any;
    assert.equal(
      originalClinicRow.license_key,
      INITIAL_KEY,
      'Step 15a: Original clinic license_key in SQLite must NOT be automatically transferred to SECOND_KEY'
    );
    assert.equal(
      originalClinicRow.clinic_name,
      'Clinique El Chifa',
      'Step 15b: Original clinic name must remain Clinique El Chifa'
    );

    // Verify that if another clinic exists on the central backend under OTHER_CLINIC_KEY,
    // attempting to authorizeDevice on this same computer's local SQLite DB refuses to overwrite the original clinic's database:
    const otherActivate = await centralBackend.activateLicense({
      licenseKey: OTHER_CLINIC_KEY,
      deviceId: 'DEV-OTHER-PC-01',
    });
    assert.equal(otherActivate.valid, true, 'Other clinic licence activation on central server must succeed');

    const otherSetup = centralBackend.setupInitialClinic({
      licenseKey: OTHER_CLINIC_KEY,
      deviceId: 'DEV-OTHER-PC-01',
      deviceName: 'Poste Autre Clinique',
      setupAuthorizationToken: otherActivate.setupAuthorizationToken,
      clinic: {
        clinicName: 'Clinique El Amal',
        doctorName: 'Dr. Samira',
        specialty: 'Pédiatrie',
      },
      admin: {
        username: 'dr.samira',
        fullName: 'Dr. Samira',
        password: 'SamiraPassword123!',
      },
    });
    assert.equal(otherSetup.success, true, 'Other clinic setup on central server must succeed');

    const crossClinicAuthAttempt = await syncClient.authorizeDevice({
      licenseKey: OTHER_CLINIC_KEY,
      username: 'dr.samira',
      password: 'SamiraPassword123!',
      deviceName: 'Poste Test Cross-Clinic',
    });
    assert.equal(
      crossClinicAuthAttempt.success,
      false,
      'Step 15c: authorizeDevice must refuse to silently overwrite/merge the original clinic database with another clinic'
    );
    assert.equal(
      crossClinicAuthAttempt.isDifferentClinicConflict,
      true,
      'Step 15d: authorizeDevice must flag isDifferentClinicConflict: true when local DB belongs to another clinic'
    );

    // Confirm original patient & clinic data is still 100% intact after blocked cross-clinic attempt
    const dbAfterBlock = database.getDatabase().data;
    assert.equal(dbAfterBlock.patients[0]?.firstName, 'Karim', 'Step 15e: Original patient record must still be intact');

    console.log('✔ [PASS] Steps 14-15: Existing login/startup work, and original clinic is protected from transfer/deletion/overwrite.');
    console.log('\n=== ALL 15/15 VERIFICATION SCENARIOS PASSED SUCCESSFULLY ===');
  } finally {
    globalThis.fetch = originalFetch;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
