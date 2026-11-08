import { StorageRepository } from '../src/services/storage';
import { PatientMedicalHistoryEntry, PatientVitalEntry, ClinicalTemplate, MedicalDocument, BillingRecord } from '../src/types';

// Mock localStorage if in node environment
if (typeof window === 'undefined') {
  const storageMap = new Map<string, string>();
  (global as any).window = {
    localStorage: {
      getItem: (key: string) => storageMap.get(key) || null,
      setItem: (key: string, value: string) => storageMap.set(key, value),
      removeItem: (key: string) => storageMap.delete(key),
      clear: () => storageMap.clear(),
    },
  };
  (global as any).localStorage = (global as any).window.localStorage;
}

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    process.exit(1);
  } else {
    console.log(`✅ PASS: ${message}`);
  }
}

async function runTests() {
  console.log('--- RUNNING ADVANCED MEDICAL FEATURES UNIT TESTS ---');

  // Initialize database
  StorageRepository.getDatabase();

  // 1. Structured Patient History Tests
  console.log('\n--- Test 1: Structured Patient Medical History ---');
  const testPatientId = 'pat_test_123';

  const addRes = await StorageRepository.addPatientMedicalHistory({
    patientId: testPatientId,
    category: 'PATHOLOGIE',
    type: 'Diabète de type 2',
    content: 'Suivi régulier sous antidiabétiques oraux',
    eventDate: '2022-05-15',
    createdBy: 'Dr. Test',
  });

  assert(Boolean(addRes.success && addRes.data?.id), 'History entry created with unique ID');
  const historyEntry = addRes.data!;
  assert(historyEntry.category === 'PATHOLOGIE', 'Category matches PATHOLOGIE');

  const historyList = StorageRepository.getPatientMedicalHistories(testPatientId);
  assert(historyList.length >= 1, 'Patient history list includes created entry');

  // Edit entry test (audit history)
  const updateRes = await StorageRepository.updatePatientMedicalHistory(
    historyEntry.id,
    { content: 'Mis sous insuline depuis juin 2025' },
    'Dr. Test Editor',
    'Modification du traitement'
  );

  assert(updateRes.success, 'Update operation succeeded');
  const updatedEntry = updateRes.data!;
  assert(updatedEntry.content === 'Mis sous insuline depuis juin 2025', 'Content updated');
  assert(Boolean(updatedEntry.modifications && updatedEntry.modifications.length === 1), 'Modification history records 1 revision');
  assert(updatedEntry.modifications![0].previousContent === 'Suivi régulier sous antidiabétiques oraux', 'Audit history records previous content');

  // 2. Patient Vitals Tests (Standalone + Consultation merging)
  console.log('\n--- Test 2: Patient Vitals Merging & History ---');
  const vitalRes = await StorageRepository.addPatientVitalEntry({
    patientId: testPatientId,
    date: '2026-11-01',
    systolicBp: 125,
    diastolicBp: 82,
    heartRate: 72,
    weight: 78,
    height: 175,
    bmi: 25.5,
    notes: 'Mesure de garde à domicile',
    source: 'STANDALONE',
  });

  assert(Boolean(vitalRes.success && vitalRes.data?.id), 'Standalone vital entry created');

  const allVitals = StorageRepository.getPatientVitals(testPatientId);
  assert(allVitals.length >= 1, 'getPatientVitals returns records');
  assert(allVitals.some((v) => v.systolicBp === 125), 'Contains standalone vital entry');

  // 3. Clinical Templates Tests
  console.log('\n--- Test 3: Clinical Examination & Diagnosis Templates ---');
  const templates = StorageRepository.getClinicalTemplates();
  assert(templates.length > 0, 'Default clinical templates are loaded');

  const tplRes = await StorageRepository.saveClinicalTemplate({
    title: 'Examen ORL Normal',
    category: 'EXAMEN_CLINIQUE',
    content: 'Tympans nets, pharynx non inflammatoire, pas d adenopathie cervicale.',
    tags: ['ORL', 'Normal'],
  });

  assert(Boolean(tplRes.success && tplRes.data?.id), 'Custom clinical template saved');
  const reloadedTemplates = StorageRepository.getClinicalTemplates();
  assert(reloadedTemplates.some((t) => t.title === 'Examen ORL Normal'), 'Custom template retrievable from library');

  // 4. Lab Analysis Catalogue & Panels
  console.log('\n--- Test 4: Lab Analysis Catalogue & Panel Presets ---');
  const labCatalogue = StorageRepository.getLabCatalogue();
  const labPanels = StorageRepository.getLabPanels();
  assert(labCatalogue.length > 0, 'Default lab catalogue populated');
  assert(labPanels.length > 0, 'Default lab panels populated');

  // 5. Invoice Partial Debt Payment & Transaction Ledger
  console.log('\n--- Test 5: Debt Payment & Receipt Ledger ---');
  const billRes = await StorageRepository.addBillingRecord({
    patientId: testPatientId,
    patientName: 'PATIENT Test',
    date: '2026-11-08',
    acts: [{ actName: 'Consultation Spécialisée', price: 3000 }],
    totalAmount: 3000,
    amountPaid: 1000,
    balanceDue: 2000,
    paymentMethod: 'ESPECES',
    status: 'PARTIAL',
  });

  assert(Boolean(billRes.success && billRes.data?.id), 'Billing record created');
  const testInvoice = billRes.data!;

  const paymentRes = await StorageRepository.recordInvoicePayment(testInvoice.id, {
    amount: 1500,
    paymentMethod: 'ESPECES',
    notes: 'Versement partiel deuxième tranche',
    receivedBy: 'Secrétariat',
  });

  assert(paymentRes.success, 'Payment transaction succeeded');
  const tx1 = paymentRes.data!.transaction;
  const inv1 = paymentRes.data!.billing;

  assert(tx1.receiptNumber.startsWith('REC-'), 'Receipt number starts with REC-');
  assert(inv1.amountPaid === 2500, 'Amount paid is now 2500');
  assert(inv1.balanceDue === 500, 'Balance due is now 500');
  assert(inv1.status === 'PARTIAL', 'Status remains PARTIAL since 500 DA remains');
  assert(inv1.paymentTransactions?.length === 1, 'Payment transaction recorded in ledger');

  // Complete second payment to fully settle
  const finalPaymentRes = await StorageRepository.recordInvoicePayment(testInvoice.id, {
    amount: 500,
    paymentMethod: 'ESPECES',
    notes: 'Solde final',
  });

  assert(finalPaymentRes.success, 'Final payment succeeded');
  const inv2 = finalPaymentRes.data!.billing;
  assert(inv2.amountPaid === 3000, 'Invoice fully paid');
  assert(inv2.balanceDue === 0, 'Balance due is 0');
  assert(inv2.status === 'PAID', 'Invoice status updated to PAID');
  assert(inv2.paymentTransactions?.length === 2, '2 transactions in ledger');

  console.log('\n🎉 ALL ADVANCED MEDICAL FEATURES UNIT TESTS PASSED SUCCESSFULLY!\n');
}

runTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
