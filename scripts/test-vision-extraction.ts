/**
 * Unit Test Suite for MediFlow DZ Intelligent Table-Only Image Analysis
 * Tests Stage A (Boundary Isolation) and Stage B (Row Extraction & Validation)
 */

import { VisionExtractionService } from '../src/services/visionExtractionService';

const samplePatientDocument = `
CABINET MÉDICAL DR. AHMED MERAIMI
Médecine Générale — 12 Rue Didouche Mourad, Alger Centre
Tél: 021 63 45 12 / Email: contact@cabinet-meraimi.dz

LISTE DES PATIENTS DU JOUR — 08/11/2026

Statistiques: Total patients: 10 (Hommes: 6, Femmes: 4)

N° | Référence | Nom | Prénom | Date de naissance | Sexe | Téléphone | Wilaya
1 | PAT-001 | BENALI | Amine | 14/02/1988 | M | 0550123456 | Alger
2 | PAT-002 | BOUDIAF | Sara | 09/11/1994 | F | 0661234567 | Blida
3 | PAT-003 | KHELIFA | Yacine | 22/06/1976 | M | 0770345678 | Tipaza
4 | PAT-004 | MERAHI | Lina | 03/01/2001 | F | 0555456789 | Boumerdes
5 | PAT-005 | SAIDI | Karim | 17/08/1982 | M | 0662567890 | Alger
6 | PAT-006 | CHAOUCHE | Meriem | 29/03/1990 | F | 0771678901 | Alger
7 | PAT-007 | DJEBAR | Mourad | 11/12/1968 | M | 0558789012 | Médéa
8 | PAT-008 | HADDAD | Amina | 05/05/1997 | F | 0663890123 | Blida
9 | PAT-009 | BELKACEM | Sofiane | 19/10/1985 | M | 0772901234 | Alger
10 | PAT-010 | YAHIAOUI | Fatima | 24/07/1973 | F | 0559012345 | Tipaza

Cachet et signature du médecin traitant:
Dr. Ahmed MERAIMI
Page 1 / 1
`;

console.log('--- Testing Intelligent Table-Only Image Analysis ---');

// Test 1: Patient Table Isolation
// Access private parser via reflection for testing
const parseMethod = (VisionExtractionService as any).parseOcrTextToCategoryRows.bind(VisionExtractionService);
const rows = parseMethod('patients', samplePatientDocument);

console.log(`Test 1 — Patient rows detected: ${rows.length} (Expected: 10)`);
if (rows.length !== 10) {
  console.error(`❌ FAILED: Expected exactly 10 patient rows, got ${rows.length}`);
  process.exit(1);
} else {
  console.log('✓ PASS: Exactly 10 patient rows detected (titles, summary box, headers, stamps excluded).');
}

// Test 2: Check Reference Sequence
const refs = rows.map((r: any) => r.reference);
const expectedRefs = [
  'PAT-001', 'PAT-002', 'PAT-003', 'PAT-004', 'PAT-005',
  'PAT-006', 'PAT-007', 'PAT-008', 'PAT-009', 'PAT-010'
];

const refsMatch = expectedRefs.every((ref, idx) => refs[idx] === ref);
if (!refsMatch) {
  console.error('❌ FAILED: References do not match expected sequence:', refs);
  process.exit(1);
} else {
  console.log('✓ PASS: References match PAT-001 through PAT-010 perfectly.');
}

// Test 3: Check N° column was stripped and not used as reference or name
const hasRowIndexInName = rows.some((r: any) => /^[0-9]+$/.test(r.lastName) || /^[0-9]+$/.test(r.firstName));
if (hasRowIndexInName) {
  console.error('❌ FAILED: Found row index number used as name');
  process.exit(1);
} else {
  console.log('✓ PASS: N° row index column was stripped from patient records.');
}

// Test 5: Consultations Table Isolation
const sampleConsultationDoc = `
CLINIQUE MÉDICO-CHIRURGICALE EL-CHIFFA
Service de Consultations Externes

REGISTRE DES CONSULTATIONS DU 08/11/2026

Statistiques: Total consultations: 3

N° | Réf. Patient | Nom Patient | Motif | Diagnostic
1 | PAT-001 | Benali Amine | Douleurs thoraciques | Syndrome bronchique
2 | PAT-002 | Boudiaf Sara | Contrôle diabète | Diabète type 2 équilibré
3 | PAT-003 | Khelifa Yacine | Céphalées persistantes | Migraine ophtalmique

Total consultations enregistrées: 3
Dr. Ahmed MERAIMI
Cachet du médecin
`;

const consultRows = parseMethod('consultations', sampleConsultationDoc);
console.log(`Test 5 — Consultation rows detected: ${consultRows.length} (Expected: 3)`);
if (consultRows.length !== 3) {
  console.error(`❌ FAILED: Expected 3 consultation rows, got ${consultRows.length}`);
  process.exit(1);
} else {
  console.log('✓ PASS: Exactly 3 consultation rows detected (headers and summary excluded).');
}

// Test 6: Prescriptions Table Isolation
const samplePrescriptionDoc = `
CABINET MÉDICAL DR. AHMED MERAIMI
ORDONNANCES DÉLIVRÉES

N° | Patient | Médicament | DCI | Dosage | Posologie
1 | Benali Amine | Amoxicilline | Amoxicilline trihydrate | 1g | 1 comprimé matin et soir pendant 7 jours
2 | Boudiaf Sara | Metformine | Metformine chlorhydrate | 850mg | 1 comprimé midi et soir
3 | Khelifa Yacine | Paracétamol | Paracétamol | 1000mg | En cas de douleur max 3g/jour
4 | Merahi Lina | Célestène | Bétaméthasone | 2mg | 1 prise le matin pendant 3 jours

Visa du pharmacien responsable
Signature: Dr. Ahmed MERAIMI
`;

const rxRows = parseMethod('prescriptions', samplePrescriptionDoc);
console.log(`Test 6 — Prescription rows detected: ${rxRows.length} (Expected: 4)`);
if (rxRows.length !== 4) {
  console.error(`❌ FAILED: Expected 4 prescription rows, got ${rxRows.length}`);
  process.exit(1);
} else {
  console.log('✓ PASS: Exactly 4 prescription rows detected (headers, visa, signature excluded).');
}

console.log('🎉 ALL TABLE-ONLY EXTRACTION TESTS PASSED SUCCESSFULLY FOR ALL CATEGORIES!');
