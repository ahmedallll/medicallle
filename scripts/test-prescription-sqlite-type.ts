import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sqliteDbEngine = require('../electron/database.cjs');
const DatabaseConstructor = require('better-sqlite3');

// Set up clean browser storage & window globals before importing StorageRepository
const storageMap = new Map<string, string>();
if (typeof window === 'undefined') {
  (globalThis as any).window = {
    localStorage: {
      getItem: (key: string) => storageMap.get(key) || null,
      setItem: (key: string, value: string) => storageMap.set(key, value),
      removeItem: (key: string) => storageMap.delete(key),
      clear: () => storageMap.clear(),
    },
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as any).localStorage = (globalThis as any).window.localStorage;
  (globalThis as any).CustomEvent = class CustomEvent {
    type: string;
    detail: any;
    constructor(type: string, params?: { detail?: any }) {
      this.type = type;
      this.detail = params?.detail;
    }
  };
}

let passed = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    process.exit(1);
  }
  passed++;
  console.log(`✅ PASS: ${message}`);
}

async function runRegressionTests() {
  console.log('=== MEDIFLOW DZ — SQLITE PRESCRIPTION.TYPE NOT NULL REGRESSION TESTS ===\n');

  const { StorageRepository } = await import('../src/services/storage');
  const { DEFAULT_CLINIC_SETTINGS } = await import('../src/services/mockData');

  const sampleItems = [
    {
      id: 'item-1',
      medicationName: 'DOLIPRANE',
      dosage: '1000 mg',
      form: 'Comprimé',
      frequency: '1 comprimé 3x/jour',
      duration: '5 jours',
      quantity: '1 boîte',
    },
  ];

  // =========================================================================
  // PART A: Browser / localStorage Mode Compatibility Tests (Requirement 8)
  // =========================================================================
  console.log('--- Part A: Browser / localStorage StorageRepository Tests ---');
  await StorageRepository.init();
  const browserPatientRes = await StorageRepository.addPatient({
    firstName: 'Ahmed',
    lastName: 'BENALI',
    birthDate: '1988-04-12',
    gender: 'M',
    phone: '0550112233',
  });
  assert(Boolean(browserPatientRes.success && browserPatientRes.data), 'Browser mode created test patient');
  const browserPatient = browserPatientRes.data!;

  // 1. Creating new prescription without explicit type -> STANDARD
  const rxBrowserDefault = await StorageRepository.addPrescription({
    patientId: browserPatient.id,
    patientName: `${browserPatient.lastName} ${browserPatient.firstName}`,
    date: '2026-11-17',
    doctorName: 'Dr. Test',
    items: sampleItems,
  });
  assert(
    Boolean(rxBrowserDefault.success && rxBrowserDefault.data?.type === 'STANDARD'),
    'Scenario 1 (Browser): addPrescription without type defaults to STANDARD'
  );

  // 2. Creating prescription with type CHRONIQUE -> preserves CHRONIQUE
  const rxBrowserChronic = await StorageRepository.addPrescription({
    patientId: browserPatient.id,
    patientName: `${browserPatient.lastName} ${browserPatient.firstName}`,
    date: '2026-11-17',
    doctorName: 'Dr. Test',
    type: 'CHRONIQUE',
    items: sampleItems,
  });
  assert(
    Boolean(rxBrowserChronic.success && rxBrowserChronic.data?.type === 'CHRONIQUE'),
    'Scenario 2 (Browser): addPrescription with CHRONIQUE preserves CHRONIQUE'
  );

  // 3. Editing existing prescription preserves original type
  const rxEditPreserve = await StorageRepository.updatePrescription(rxBrowserChronic.data!.id, {
    notes: 'Renouvellement trimestriel',
  });
  assert(
    Boolean(
      rxEditPreserve.success &&
        rxEditPreserve.data?.type === 'CHRONIQUE' &&
        rxEditPreserve.data?.id === rxBrowserChronic.data!.id &&
        rxEditPreserve.data?.reference === rxBrowserChronic.data!.reference &&
        rxEditPreserve.data?.notes === 'Renouvellement trimestriel'
    ),
    'Scenario 3 (Browser): updatePrescription preserves CHRONIQUE, ID, and reference when type omitted'
  );

  // 4. Updating older prescription without type -> normalizes to STANDARD
  const legacyNoTypeRxId = 'ord-legacy-browser-1';
  const legacyNoTypeRef = 'ORD-2023-0042';
  const dbSnapshot = StorageRepository.cloneDatabase(StorageRepository.getDatabase());
  dbSnapshot.prescriptions.unshift({
    id: legacyNoTypeRxId,
    reference: legacyNoTypeRef,
    patientId: browserPatient.id,
    patientName: 'BENALI Ahmed',
    date: '2023-06-10',
    items: sampleItems,
    createdAt: '2023-06-10T10:00:00.000Z',
  } as any);
  await StorageRepository.saveDatabase(dbSnapshot);

  const rxLegacyUpdated = await StorageRepository.updatePrescription(legacyNoTypeRxId, {
    notes: 'Mis à jour',
  });
  assert(
    Boolean(
      rxLegacyUpdated.success &&
        rxLegacyUpdated.data?.type === 'STANDARD' &&
        rxLegacyUpdated.data?.id === legacyNoTypeRxId &&
        rxLegacyUpdated.data?.reference === legacyNoTypeRef &&
        rxLegacyUpdated.data?.items.length === 1
    ),
    'Scenario 4 (Browser): updating legacy prescription without type normalizes to STANDARD without altering ID/ref/items'
  );

  // savePrescription helper create & update without type
  const quickCreated = StorageRepository.savePrescription({
    patientId: browserPatient.id,
    date: '2026-11-17',
    items: sampleItems,
  });
  assert(quickCreated.type === 'STANDARD', 'savePrescription() create without type defaults to STANDARD');

  const quickUrgent = StorageRepository.savePrescription({
    patientId: browserPatient.id,
    date: '2026-11-17',
    type: 'URGENCE',
    items: sampleItems,
  });
  const quickUrgentUpdated = StorageRepository.savePrescription({
    id: quickUrgent.id,
    patientId: browserPatient.id,
    date: '2026-11-17',
    notes: 'Urgence traitée',
    items: sampleItems,
  });
  assert(quickUrgentUpdated.type === 'URGENCE', 'savePrescription() update preserves existing URGENCE type');

  // 5. Importing batch of prescriptions (one missing type, one RENOUVELLEMENT)
  const batchRes = await StorageRepository.importPrescriptionsBatch([
    {
      patientId: browserPatient.id,
      patientName: 'BENALI Ahmed',
      date: '2026-11-15',
      items: sampleItems,
    },
    {
      patientId: browserPatient.id,
      patientName: 'BENALI Ahmed',
      date: '2026-11-16',
      type: 'RENOUVELLEMENT',
      items: sampleItems,
    },
  ]);
  assert(batchRes.success && batchRes.data === 2, 'Scenario 5 (Browser): importPrescriptionsBatch imports 2 prescriptions');
  const importedAll = StorageRepository.getPrescriptions();
  assert(
    importedAll.every((rx) => ['STANDARD', 'CHRONIQUE', 'URGENCE', 'RENOUVELLEMENT'].includes(rx.type || '')),
    'Scenario 5 (Browser): every imported prescription has a valid PrescriptionType'
  );

  // =========================================================================
  // PART B: Real SQLite & Electron Serialization Path Tests (electron/database.cjs)
  // =========================================================================
  console.log('\n--- Part B: Real SQLite Database Engine (electron/database.cjs + better-sqlite3) ---');

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-rx-sqlite-'));
  const testDbPath = path.join(tempDir, 'mediflow-test.sqlite');

  try {
    const initRes = sqliteDbEngine.initDatabase(testDbPath);
    assert(initRes.success === true, 'SQLite initDatabase succeeds cleanly');

    // Verify Electron StorageRepository IPC bridge end-to-end against real SQLite!
    (globalThis as any).window.electronAPI = {
      isElectron: true,
      getDatabase: async () => sqliteDbEngine.getDatabase(),
      saveDatabase: async (data: any) => sqliteDbEngine.saveDatabase(data),
    };
    StorageRepository.isElectron = true;

    // Seed initial clean schema with one patient into SQLite via IPC
    const initialSchema = {
      patients: [browserPatient],
      consultations: [],
      prescriptions: [],
      medications: [],
      appointments: [],
      waitingQueue: [],
      medicalDocuments: [],
      medicalActs: [],
      billingRecords: [],
      internalMessages: [],
      users: [],
      settings: { ...DEFAULT_CLINIC_SETTINGS, clinicName: 'Clinique SQLite Test' },
      patientMedicalHistories: [],
      patientVitalEntries: [],
      clinicalTemplates: [],
      medicalAttachments: [],
      labCatalogues: [],
      labPanels: [],
    };
    const seedRes = await StorageRepository.saveDatabase(initialSchema as any);
    assert(seedRes.success === true, 'Seeded real SQLite database via Electron IPC bridge');

    // Scenario 1 (Real SQLite via StorageRepository.addPrescription without type)
    const sqliteAddDefault = await StorageRepository.addPrescription({
      patientId: browserPatient.id,
      patientName: `${browserPatient.lastName} ${browserPatient.firstName}`,
      date: '2026-11-17',
      doctorName: 'Dr. SQLite',
      items: sampleItems,
    });
    assert(
      Boolean(sqliteAddDefault.success && sqliteAddDefault.data?.type === 'STANDARD'),
      'Scenario 1 (SQLite IPC): addPrescription without type succeeds against NOT NULL constraint'
    );

    // Scenario 2 (Real SQLite with CHRONIQUE)
    const sqliteAddChronic = await StorageRepository.addPrescription({
      patientId: browserPatient.id,
      patientName: `${browserPatient.lastName} ${browserPatient.firstName}`,
      date: '2026-11-17',
      doctorName: 'Dr. SQLite',
      type: 'CHRONIQUE',
      items: sampleItems,
    });
    assert(
      Boolean(sqliteAddChronic.success && sqliteAddChronic.data?.type === 'CHRONIQUE'),
      'Scenario 2 (SQLite IPC): addPrescription with CHRONIQUE persists CHRONIQUE'
    );

    // Inspect raw SQLite columns on disk
    const rawConn = new DatabaseConstructor(testDbPath, { readonly: true });
    const rowDefault = rawConn
      .prepare('SELECT id, reference, type, data FROM prescriptions WHERE id = ?')
      .get(sqliteAddDefault.data!.id);
    const rowChronic = rawConn
      .prepare('SELECT id, reference, type, data FROM prescriptions WHERE id = ?')
      .get(sqliteAddChronic.data!.id);
    rawConn.close();

    assert(
      rowDefault?.type === 'STANDARD' && JSON.parse(rowDefault.data).type === 'STANDARD',
      'SQLite prescriptions.type column AND data JSON both store STANDARD'
    );
    assert(
      rowChronic?.type === 'CHRONIQUE' && JSON.parse(rowChronic.data).type === 'CHRONIQUE',
      'SQLite prescriptions.type column AND data JSON both store CHRONIQUE'
    );

    // Scenario 3 (SQLite IPC edit preserves CHRONIQUE)
    const sqliteUpdatePreserve = await StorageRepository.updatePrescription(sqliteAddChronic.data!.id, {
      notes: 'Suivi 3 mois',
    });
    assert(
      Boolean(sqliteUpdatePreserve.success && sqliteUpdatePreserve.data?.type === 'CHRONIQUE'),
      'Scenario 3 (SQLite IPC): editing prescription preserves CHRONIQUE in SQLite'
    );

    // Scenario 5 (SQLite IPC batch import without type)
    const sqliteBatch = await StorageRepository.importPrescriptionsBatch([
      {
        patientId: browserPatient.id,
        patientName: 'BENALI Ahmed',
        date: '2026-11-17',
        items: sampleItems,
      },
    ]);
    assert(
      sqliteBatch.success && sqliteBatch.data === 1,
      'Scenario 5 (SQLite IPC): importing prescription without type succeeds in SQLite'
    );

    // Scenario 6: Direct saveDatabase() call containing legacy prescriptions without type + valid types
    const mixedDb = sqliteDbEngine.getDatabase().data;
    const legacyMissingTypeId = 'ord-legacy-direct-sqlite';
    const legacyMissingTypeRef = 'ORD-2022-0001';
    const existingUrgenceId = 'ord-urgence-keep';
    mixedDb.prescriptions.push(
      {
        id: legacyMissingTypeId,
        reference: legacyMissingTypeRef,
        patientId: browserPatient.id,
        patientName: 'BENALI Ahmed',
        date: '2022-09-01',
        items: sampleItems,
        createdAt: '2022-09-01T08:00:00.000Z',
        // Intentionally omitting type!
      },
      {
        id: existingUrgenceId,
        reference: 'ORD-2026-0999',
        patientId: browserPatient.id,
        patientName: 'BENALI Ahmed',
        date: '2026-11-17',
        type: 'URGENCE',
        items: sampleItems,
        createdAt: '2026-11-17T08:00:00.000Z',
      }
    );

    const mixedSaveRes = sqliteDbEngine.saveDatabase(mixedDb);
    assert(
      mixedSaveRes.success === true,
      'Scenario 6 (SQLite direct): saveDatabase with mixed valid + legacy missing-type prescriptions succeeds'
    );

    const verifyMixedConn = new DatabaseConstructor(testDbPath, { readonly: true });
    const legacySqlRow = verifyMixedConn
      .prepare('SELECT id, reference, type, patient_id, data FROM prescriptions WHERE id = ?')
      .get(legacyMissingTypeId);
    const urgenceSqlRow = verifyMixedConn
      .prepare('SELECT id, reference, type, data FROM prescriptions WHERE id = ?')
      .get(existingUrgenceId);
    verifyMixedConn.close();

    assert(
      legacySqlRow?.type === 'STANDARD' &&
        legacySqlRow?.reference === legacyMissingTypeRef &&
        legacySqlRow?.patient_id === browserPatient.id &&
        JSON.parse(legacySqlRow.data).type === 'STANDARD',
      'Scenario 6: legacy prescription without type normalized to STANDARD while preserving ID/ref/patientId/items'
    );
    assert(
      urgenceSqlRow?.type === 'URGENCE' && JSON.parse(urgenceSqlRow.data).type === 'URGENCE',
      'Scenario 6: existing URGENCE prescription type preserved untouched'
    );

    // Scenario 7: Reading older prescription JSON without type from SQLite returns STANDARD
    const corruptJsonDb = new DatabaseConstructor(testDbPath);
    const legacyReadOnlyId = 'ord-legacy-json-read';
    const legacyJsonWithoutType = JSON.stringify({
      id: legacyReadOnlyId,
      reference: 'ORD-2021-0077',
      patientId: browserPatient.id,
      patientName: 'BENALI Ahmed',
      date: '2021-03-14',
      items: sampleItems,
      createdAt: '2021-03-14T09:30:00.000Z',
    });
    corruptJsonDb
      .prepare(
        `INSERT INTO prescriptions (id, reference, patient_id, patient_name, consultation_id, date, type, created_at, data)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        legacyReadOnlyId,
        'ORD-2021-0077',
        browserPatient.id,
        'BENALI Ahmed',
        null,
        '2021-03-14',
        '', // legacy empty column string
        '2021-03-14T09:30:00.000Z',
        legacyJsonWithoutType
      );
    corruptJsonDb.close();

    const readBackRes = sqliteDbEngine.getDatabase();
    assert(readBackRes.success === true, 'Scenario 7: getDatabase() succeeds on legacy row');
    const loadedLegacyRx = readBackRes.data.prescriptions.find((r: any) => r.id === legacyReadOnlyId);
    assert(
      Boolean(
        loadedLegacyRx &&
          loadedLegacyRx.type === 'STANDARD' &&
          loadedLegacyRx.reference === 'ORD-2021-0077' &&
          loadedLegacyRx.items.length === 1
      ),
      'Scenario 7: readFullSchemaFromDb() normalizes legacy prescription JSON without type to STANDARD'
    );

    // Scenario 9: SQLite rollback & error handling remain intact if another constraint fails
    const countBeforeFailure = readBackRes.data.prescriptions.length;
    const brokenDb = JSON.parse(JSON.stringify(readBackRes.data));
    brokenDb.prescriptions.push({
      id: 'ord-broken-patient',
      reference: 'ORD-2026-FAIL',
      // Missing NOT NULL patientId triggers SQLite NOT NULL constraint on prescriptions.patient_id!
      patientId: undefined,
      patientName: 'Broken Patient',
      date: '2026-11-17',
      type: 'STANDARD',
      items: sampleItems,
      createdAt: '2026-11-17T10:00:00.000Z',
    });

    const failSaveRes = sqliteDbEngine.saveDatabase(brokenDb);
    assert(
      failSaveRes.success === false &&
        typeof failSaveRes.error === 'string' &&
        failSaveRes.error.includes('NOT NULL constraint failed: prescriptions.patient_id'),
      'Scenario 9: unrelated SQLite constraint failure returns descriptive error'
    );

    const afterRollbackRes = sqliteDbEngine.getDatabase();
    assert(
      afterRollbackRes.success === true &&
        afterRollbackRes.data.prescriptions.length === countBeforeFailure,
      'Scenario 9: SQLite transaction rolls back completely without losing previously committed prescriptions'
    );

    // Verify modal source includes default STANDARD fallback
    const modalSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/prescriptions/PrescriptionModal.tsx'),
      'utf8'
    );
    assert(
      modalSource.includes("prescriptionToEdit?.type || 'STANDARD'"),
      'PrescriptionModal.handleSave() explicitly sets prescriptionToEdit?.type || STANDARD'
    );

    console.log(`\n🎉 ALL ${passed} SQLITE PRESCRIPTION TYPE REGRESSION TESTS PASSED!`);
  } finally {
    try {
      const dbInst = sqliteDbEngine.getDbInstance();
      if (dbInst) dbInst.close();
    } catch {}
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

runRegressionTests().catch((err) => {
  console.error('Regression suite failed unexpectedly:', err);
  process.exit(1);
});
