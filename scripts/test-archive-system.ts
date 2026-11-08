/**
 * MediFlow DZ — Comprehensive Universal Archive System Test Suite
 * Tests archival, restoration, dependency protection, and permanent deletion.
 */

import { StorageRepository } from '../src/services/storage';
import { ArchiveService } from '../src/services/archiveService';
import type { Patient, Consultation, Prescription, BillingRecord } from '../src/types';

async function runTestSuite() {
  console.log('====================================================');
  console.log('🩺 MEDIFLOW DZ — UNIVERSAL ARCHIVE SYSTEM TEST SUITE');
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string, detail?: string) {
    if (condition) {
      console.log(`✅ PASS: ${testName}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${testName}${detail ? ` (${detail})` : ''}`);
      failed++;
    }
  }

  // 1. Initialize storage
  console.log('1. Initializing Storage Repository...');
  await StorageRepository.init();
  const db = StorageRepository.getDatabase();
  console.log(`   Initial DB Loaded: ${db.patients.length} patients, ${db.consultations.length} consultations.\n`);

  // 2. Test Patient Archival & Restoration
  console.log('2. Testing Patient Archival & Restoration...');
  const newPatientRes = await StorageRepository.addPatient({
    firstName: 'Tahar',
    lastName: 'Benyahia',
    birthDate: '1985-04-12',
    gender: 'M',
    phone: '0555123456',
    address: 'Hydra, Alger',
    bloodGroup: 'O+',
  });

  assert(newPatientRes.success && Boolean(newPatientRes.data), 'Created test patient Tahar Benyahia');
  const patient = newPatientRes.data!;

  // Check patient in active list
  let activePatients = StorageRepository.getPatients();
  assert(activePatients.some((p) => p.id === patient.id), 'Patient Tahar exists in active list');

  // Archive patient
  const archiveRes = await ArchiveService.archiveRecord(
    'patients',
    patient.id,
    'Déménagement hors wilaya',
    'admin'
  );
  assert(archiveRes.success, 'ArchiveService.archiveRecord succeeded for patient');

  // Verify removed from active list
  activePatients = StorageRepository.getPatients();
  assert(!activePatients.some((p) => p.id === patient.id), 'Archived patient removed from getPatients()');

  // Verify appears in archived list
  let archivedItems = ArchiveService.getAllArchivedRecords('patients');
  const archivedPatient = archivedItems.find((i) => i.id === patient.id);
  assert(Boolean(archivedPatient), 'Archived patient appears in ArchiveService.getAllArchivedRecords()');
  assert(archivedPatient?.archiveReason === 'Déménagement hors wilaya', 'Archive reason correctly recorded');
  assert(archivedPatient?.archivedBy === 'admin', 'Archived by user recorded');

  // Restore patient
  const restoreRes = await ArchiveService.restoreRecord('patients', patient.id, 'admin');
  assert(restoreRes.success, 'ArchiveService.restoreRecord succeeded');

  // Verify returned to active list with exact ID and reference
  activePatients = StorageRepository.getPatients();
  const restoredPatient = activePatients.find((p) => p.id === patient.id);
  assert(Boolean(restoredPatient), 'Restored patient returned to getPatients()');
  assert(restoredPatient?.reference === patient.reference, 'Restored patient preserved original reference');
  assert(!restoredPatient?.archived, 'Restored patient marked archived = false');

  // 3. Test Permanent Deletion & Dependency Blocking Rules
  console.log('\n3. Testing Dependency Protection Rules & Permanent Deletion...');

  // A. Link a consultation to Tahar
  const consRes = await StorageRepository.addConsultation({
    patientId: patient.id,
    patientName: `${patient.lastName.toUpperCase()} ${patient.firstName}`,
    date: new Date().toISOString(),
    reason: 'Hypertension artérielle bilan',
    diagnosis: 'HTA stade 1',
    clinicalExamination: 'Examen normal',
    actionPlan: 'Surveillance et régime pauvre en sel',
    observations: 'Traitement amlodipine',
    vitals: { systolicBp: 140, diastolicBp: 90 },
    fee: 3000,
    billingStatus: 'PAID',
    status: 'FINALIZED',
  });
  assert(consRes.success, 'Created linked finalized consultation for Tahar');

  // Archive patient again
  await ArchiveService.archiveRecord('patients', patient.id, 'Dossier clos');

  // Try to delete patient permanently - MUST BE BLOCKED due to linked consultation!
  const blockCheck = ArchiveService.canPermanentlyDelete('patients', patient.id);
  assert(!blockCheck.canDelete, 'canPermanentlyDelete blocked patient deletion because linked to consultation');
  console.log(`   Safety message: "${blockCheck.reason}"`);

  // Attempt delete through service
  const deleteBlockedRes = await ArchiveService.permanentlyDeleteRecord('patients', patient.id, 'ADMIN');
  assert(!deleteBlockedRes.success, 'permanentlyDeleteRecord refused deletion of patient with clinical history');

  // Try deleting finalized consultation - MUST BE BLOCKED due to legal immutability!
  const consId = consRes.data!.id;
  await ArchiveService.archiveRecord('consultations', consId);
  const consBlockCheck = ArchiveService.canPermanentlyDelete('consultations', consId);
  assert(!consBlockCheck.canDelete, 'canPermanentlyDelete blocked finalized consultation deletion (immutability)');

  // B. Test clean unencumbered record deletion (e.g. standalone test medication)
  const medRes = await StorageRepository.addMedication({
    brandName: 'TestoMed 500mg',
    genericName: 'Molécule Test',
    form: 'Comprimé',
    strength: '500mg',
    category: 'Général',
    isFavorite: false,
  });
  assert(medRes.success, 'Created standalone test medication');
  const medId = medRes.data!.id;

  // Archive medication
  await ArchiveService.archiveRecord('medications', medId, 'Obsolète');
  assert(!StorageRepository.getMedications().some((m) => m.id === medId), 'Medication removed from active list');

  const medCanDelete = ArchiveService.canPermanentlyDelete('medications', medId);
  assert(medCanDelete.canDelete, 'canPermanentlyDelete allowed deletion for unreferenced medication');

  const medDeleteRes = await ArchiveService.permanentlyDeleteRecord('medications', medId, 'ADMIN');
  assert(medDeleteRes.success, 'permanentlyDeleteRecord succeeded for unreferenced medication');
  assert(!ArchiveService.getAllArchivedRecords('medications').some((m) => m.id === medId), 'Medication erased permanently from archives');

  // 4. Test Archiving Across Other Modules
  console.log('\n4. Testing Archival Across Other Modules...');

  // A. Appointment
  const apptRes = await StorageRepository.addAppointment({
    patientId: patient.id,
    patientName: 'Amine Test',
    patientPhone: '0555123456',
    date: '2026-11-20',
    startTime: '10:30',
    durationMinutes: 20,
    reason: 'Contrôle tensionnel',
    status: 'SCHEDULED',
  });
  if (apptRes.success) {
    const apptId = apptRes.data!.id;
    await ArchiveService.archiveRecord('appointments', apptId, 'Annulé par patient');
    assert(!StorageRepository.getAppointments().some((a) => a.id === apptId), 'Appointment archived from active list');
    assert(ArchiveService.getAllArchivedRecords('appointments').some((a) => a.id === apptId), 'Appointment present in archives');
    await ArchiveService.restoreRecord('appointments', apptId);
    assert(StorageRepository.getAppointments().some((a) => a.id === apptId), 'Appointment restored to active list');
  }

  // B. Medical Document
  const docRes = await StorageRepository.addMedicalDocument({
    patientId: patient.id,
    patientName: 'Amine Test',
    type: 'WORK_STOPPAGE',
    title: 'Arrêt de travail 3 jours',
    date: '2026-11-08',
    content: 'Repot médical prescrit',
    doctorName: 'Dr. Benali',
  });
  if (docRes.success) {
    const docId = docRes.data!.id;
    await ArchiveService.archiveRecord('medical_documents', docId);
    assert(!StorageRepository.getMedicalDocuments().some((d) => d.id === docId), 'Document archived from active list');
    assert(ArchiveService.getAllArchivedRecords('medical_documents').some((d) => d.id === docId), 'Document present in archives');
    await ArchiveService.restoreRecord('medical_documents', docId);
    assert(StorageRepository.getMedicalDocuments().some((d) => d.id === docId), 'Document restored to active list');
  }

  // C. Medical Act
  const actRes = await StorageRepository.addMedicalAct({
    code: 'TEST-ECG',
    name: 'Électrocardiogramme de test',
    defaultPrice: 2500,
    category: 'DIAGNOSTIC',
  });
  if (actRes.success) {
    const actId = actRes.data!.id;
    await ArchiveService.archiveRecord('medical_acts', actId);
    assert(!StorageRepository.getMedicalActs().some((a) => a.id === actId), 'Medical act archived from active list');
    assert(ArchiveService.getAllArchivedRecords('medical_acts').some((a) => a.id === actId), 'Medical act present in archives');
    await ArchiveService.restoreRecord('medical_acts', actId);
    assert(StorageRepository.getMedicalActs().some((a) => a.id === actId), 'Medical act restored to active list');
  }

  // D. Internal Message
  const msgRes = await StorageRepository.addInternalMessage({
    senderRole: 'DOCTOR',
    fromUser: 'Dr. Benali',
    toUser: 'Secrétaire',
    content: 'Préparer le dossier radio de 14h',
  });
  if (msgRes.success) {
    const msgId = msgRes.data!.id;
    await ArchiveService.archiveRecord('messages', msgId);
    assert(!StorageRepository.getInternalMessages().some((m) => m.id === msgId), 'Message archived from active list');
    assert(ArchiveService.getAllArchivedRecords('messages').some((m) => m.id === msgId), 'Message present in archives');
    await ArchiveService.restoreRecord('messages', msgId);
    assert(StorageRepository.getInternalMessages().some((m) => m.id === msgId), 'Message restored to active list');
  }

  // E. User Account
  const userAccount = StorageRepository.saveUserAccount({
    username: 'test_secr',
    fullName: 'Secrétaire Test',
    role: 'SECRETARY',
    isActive: true,
  });
  await ArchiveService.archiveRecord('users', userAccount.id, 'Départ cabinet');
  assert(!StorageRepository.getUsers().some((u) => u.id === userAccount.id), 'User archived from active list');
  assert(ArchiveService.getAllArchivedRecords('users').some((u) => u.id === userAccount.id), 'User present in archives');
  await ArchiveService.restoreRecord('users', userAccount.id);
  assert(StorageRepository.getUsers().some((u) => u.id === userAccount.id), 'User restored to active list');

  console.log('\n====================================================');
  console.log(`TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
