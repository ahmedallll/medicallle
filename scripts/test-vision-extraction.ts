/**
 * Comprehensive Automated Test Suite (Tests A–J) for MediFlow DZ
 * Intelligent Table Recognition, Spatial OCR Reconstruction, Validation & Uncertainty Pipeline
 */

import assert from 'node:assert/strict';
import {
  VisionExtractionService,
  CATEGORY_DEFINITIONS,
  enhanceImageDataPixels,
  type OcrPageBlocksInput,
} from '../src/services/visionExtractionService';

const parseMethod = (VisionExtractionService as any).parseOcrTextToCategoryRows.bind(VisionExtractionService);

console.log('--- Testing MediFlow DZ High-Precision Table Recognition & Extraction (Tests A–J) ---');

// ============================================================================
// TEST A — Surrounding Text, Stats, Stamps & Logos Excluded
// ============================================================================
const testADoc = `
CABINET MÉDICAL DR. AHMED MERAIMI
Médecine Générale — 12 Rue Didouche Mourad, Alger Centre
Tél: 021 63 45 12 / Email: contact@cabinet-meraimi.dz
Note : Les patients doivent présenter leur carte Chifa à l'accueil.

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

Total général: 10 dossiers vérifiés
Cachet et signature du médecin traitant:
Dr. Ahmed MERAIMI
Page 1 / 1
`;

const testARows = parseMethod('patients', testADoc);
assert.equal(testARows.length, 10, `Test A expected 10 rows, got ${testARows.length}`);
assert.deepEqual(
  testARows.map((r: any) => r.reference),
  ['PAT-001', 'PAT-002', 'PAT-003', 'PAT-004', 'PAT-005', 'PAT-006', 'PAT-007', 'PAT-008', 'PAT-009', 'PAT-010']
);
assert.ok(!testARows.some((r: any) => /^[0-9]+$/.test(r.lastName) || /^[0-9]+$/.test(r.firstName)));
console.log('✓ TEST A PASS: Logos, clinic info, paragraphs, stats, cachets, and index column N° excluded.');

// ============================================================================
// TEST B — Empty Columns & Irregular Spacing (Zero Column Shifting)
// ============================================================================
const testBDoc = `
N° | Référence | Nom | Prénom | Date de naissance | Sexe | Téléphone | Wilaya
1 | PAT-101 | ZEROUAL | Nadia |  | F | 0550112233 | Alger
2 | PAT-102 | MANSOURI | Hakim | 12/05/1980 |  |  | Blida
`;

const testBRows = parseMethod('patients', testBDoc);
assert.equal(testBRows.length, 2, 'Test B expected 2 rows');
assert.equal(testBRows[0].birthDate, '', 'Test B row 0 missing birthDate must remain empty');
assert.equal(testBRows[0].gender, 'F', 'Test B row 0 gender must NOT shift left into birthDate');
assert.equal(testBRows[0].phone, '0550112233', 'Test B row 0 phone must align properly');
assert.equal(testBRows[0].wilaya, 'Alger', 'Test B row 0 wilaya must align properly');

assert.equal(testBRows[1].birthDate, '1980-05-12');
assert.equal(testBRows[1].gender, '', 'Test B row 1 missing gender must stay empty');
assert.equal(testBRows[1].phone, '', 'Test B row 1 missing phone must stay empty');
assert.equal(testBRows[1].wilaya, 'Blida', 'Test B row 1 wilaya must NOT shift into phone/gender');
console.log('✓ TEST B PASS: Empty columns stay empty without shifting subsequent column values.');

// ============================================================================
// TEST C — Punctuation Preservation (:, /, -, ., ,, ())
// ============================================================================
const testCDocConsult = `
N° | Réf. Patient | Nom Patient | Date | Motif | Diagnostic | Observations
1 | PAT-001 | BENALI Amine | 12/05/2026 | Douleurs thoraciques : depuis 3 jours | Syndrome bronchique (aigu) | Tension: 12/8, pouls 76/min - suivi recommandé
`;
const testCRowsConsult = parseMethod('consultations', testCDocConsult);
assert.equal(testCRowsConsult.length, 1);
assert.equal(testCRowsConsult[0].date, '2026-05-12');
assert.equal(testCRowsConsult[0].reason, 'Douleurs thoraciques : depuis 3 jours');
assert.equal(testCRowsConsult[0].diagnosis, 'Syndrome bronchique (aigu)');
assert.equal(testCRowsConsult[0].observations, 'Tension: 12/8, pouls 76/min - suivi recommandé');

const testCDocAppt = `
N° | Réf. Patient | Nom Patient | Date | Heure | Motif
1 | PAT-002 | BOUDIAF Sara | 12/05/2026 | 09:30 | Contrôle : tension artérielle (suite)
`;
const testCRowsAppt = parseMethod('appointments', testCDocAppt);
assert.equal(testCRowsAppt.length, 1);
assert.equal(testCRowsAppt[0].time, '09:30');
assert.equal(testCRowsAppt[0].reason, 'Contrôle : tension artérielle (suite)');
console.log('✓ TEST C PASS: Punctuation (:, /, -, ., ,, ()) preserved intact inside cells without splitting.');

// ============================================================================
// TEST D — Wrapped / Multi-Line Cells & Continuation Merging
// ============================================================================
const testDDoc = `
N° | Réf. Patient | Nom Patient | Date | Motif | Diagnostic
1 | PAT-001 | BENALI Amine | 08/11/2026 | Fièvre persistante depuis | Bronchite aiguë sévère
quatre jours avec toux sèche
2 | PAT-002 | BOUDIAF Sara | 08/11/2026 | Contrôle HTA | Hypertension stabilisée
`;
const testDRows = parseMethod('consultations', testDDoc);
assert.equal(testDRows.length, 2, `Test D expected 2 merged rows, got ${testDRows.length}`);
assert.ok(testDRows[0].diagnosis.includes('quatre jours') || testDRows[0].reason.includes('quatre jours') || JSON.stringify(testDRows[0]).includes('quatre jours'));
console.log('✓ TEST D PASS: Multi-line wrapped text stays merged in its row without creating phantom rows.');

// ============================================================================
// TEST E — Spatial Coordinate-Based Table Reconstruction (Bounding Boxes)
// ============================================================================
const bboxPageLTR: OcrPageBlocksInput = {
  pageIndex: 1,
  words: [
    // Surrounding noise header above table (should be ignored)
    { text: 'CABINET', bbox: { x0: 100, y0: 20, x1: 180, y1: 38 }, confidence: 95 },
    { text: 'MEDICAL', bbox: { x0: 190, y0: 20, x1: 270, y1: 38 }, confidence: 95 },
    // Table Header row (y = 80..98)
    { text: 'N°', bbox: { x0: 20, y0: 80, x1: 42, y1: 98 }, confidence: 96 },
    { text: 'Référence', bbox: { x0: 60, y0: 80, x1: 140, y1: 98 }, confidence: 96 },
    { text: 'Nom', bbox: { x0: 170, y0: 80, x1: 215, y1: 98 }, confidence: 96 },
    { text: 'Prénom', bbox: { x0: 270, y0: 80, x1: 330, y1: 98 }, confidence: 96 },
    { text: 'Sexe', bbox: { x0: 390, y0: 80, x1: 430, y1: 98 }, confidence: 96 },
    { text: 'Téléphone', bbox: { x0: 460, y0: 80, x1: 550, y1: 98 }, confidence: 96 },
    { text: 'Wilaya', bbox: { x0: 600, y0: 80, x1: 660, y1: 98 }, confidence: 96 },
    // Row 1: Complete row (y = 115..133)
    { text: '1', bbox: { x0: 22, y0: 115, x1: 35, y1: 133 }, confidence: 95 },
    { text: 'PAT-301', bbox: { x0: 60, y0: 115, x1: 135, y1: 133 }, confidence: 94 },
    { text: 'BENALI', bbox: { x0: 170, y0: 115, x1: 235, y1: 133 }, confidence: 93 },
    { text: 'Amine', bbox: { x0: 270, y0: 115, x1: 325, y1: 133 }, confidence: 95 },
    { text: 'M', bbox: { x0: 395, y0: 115, x1: 412, y1: 133 }, confidence: 95 },
    { text: '0550123456', bbox: { x0: 460, y0: 115, x1: 560, y1: 133 }, confidence: 95 },
    { text: 'Alger', bbox: { x0: 600, y0: 115, x1: 645, y1: 133 }, confidence: 95 },
    // Row 2: EMPTY Sexe & EMPTY Téléphone, low-confidence Prénom (y = 148..166)
    { text: '2', bbox: { x0: 22, y0: 148, x1: 35, y1: 166 }, confidence: 95 },
    { text: 'PAT-302', bbox: { x0: 60, y0: 148, x1: 135, y1: 166 }, confidence: 94 },
    { text: 'KHELIFA', bbox: { x0: 170, y0: 148, x1: 245, y1: 166 }, confidence: 92 },
    { text: 'Meriem', bbox: { x0: 270, y0: 148, x1: 335, y1: 166 }, confidence: 48 }, // Low confidence!
    { text: 'Oran', bbox: { x0: 600, y0: 148, x1: 642, y1: 166 }, confidence: 94 },
    // Footer stamp (should stop table)
    { text: 'Total:', bbox: { x0: 20, y0: 200, x1: 70, y1: 218 }, confidence: 95 },
    { text: '2', bbox: { x0: 80, y0: 200, x1: 95, y1: 218 }, confidence: 95 },
  ],
};

const reconLTR = VisionExtractionService.reconstructTableFromOcrBlocks([bboxPageLTR], 'auto');
assert.equal(reconLTR.tableFound, true);
assert.equal(reconLTR.detectedCategory, 'patients');
assert.equal(reconLTR.rows.length, 2);
assert.equal(reconLTR.rows[1].gender, '', 'Spatial OCR empty Sexe must stay empty');
assert.equal(reconLTR.rows[1].phone, '', 'Spatial OCR empty Phone must stay empty');
assert.equal(reconLTR.rows[1].wilaya, 'Oran', 'Spatial OCR Wilaya must stay in Wilaya column');
assert.ok(reconLTR.rows[1]._ocrUncertainFields?.includes('firstName'), 'Low confidence word must flag _ocrUncertainFields');
console.log('✓ TEST E PASS: Spatial bounding-box table reconstruction preserves empty columns and flags low confidence OCR cells.');

// ============================================================================
// TEST F — Multilingual (FR, AR, Mixed, Eastern Arabic Digits, RTL Bbox)
// ============================================================================
const bboxPageRTL: OcrPageBlocksInput = {
  pageIndex: 1,
  words: [
    // RTL Header right-to-left in image X coordinates
    { text: 'الولاية', bbox: { x0: 40, y0: 80, x1: 100, y1: 98 }, confidence: 92 },
    { text: 'الهاتف', bbox: { x0: 140, y0: 80, x1: 210, y1: 98 }, confidence: 92 },
    { text: 'الجنس', bbox: { x0: 260, y0: 80, x1: 315, y1: 98 }, confidence: 92 },
    { text: 'الاسم', bbox: { x0: 360, y0: 80, x1: 420, y1: 98 }, confidence: 92 },
    { text: 'اللقب', bbox: { x0: 470, y0: 80, x1: 540, y1: 98 }, confidence: 92 },
    { text: 'المرجع', bbox: { x0: 590, y0: 80, x1: 650, y1: 98 }, confidence: 92 },
    // Row 1 in RTL with Arabic-Indic digits
    { text: 'وهران', bbox: { x0: 42, y0: 118, x1: 95, y1: 136 }, confidence: 90 },
    { text: '٠٦٦١٢٢٣٣٤٤', bbox: { x0: 135, y0: 118, x1: 225, y1: 136 }, confidence: 90 },
    { text: 'أنثى', bbox: { x0: 265, y0: 118, x1: 310, y1: 136 }, confidence: 90 },
    { text: 'فاطمة', bbox: { x0: 365, y0: 118, x1: 418, y1: 136 }, confidence: 90 },
    { text: 'بوضياف', bbox: { x0: 468, y0: 118, x1: 538, y1: 136 }, confidence: 90 },
    { text: 'PAT-401', bbox: { x0: 585, y0: 118, x1: 655, y1: 136 }, confidence: 95 },
  ],
};

const reconRTL = VisionExtractionService.reconstructTableFromOcrBlocks([bboxPageRTL], 'auto');
assert.equal(reconRTL.tableFound, true);
assert.equal(reconRTL.detectedCategory, 'patients');
assert.equal(reconRTL.rows.length, 1);
assert.equal(reconRTL.rows[0].reference, 'PAT-401');
assert.equal(reconRTL.rows[0].lastName, 'بوضياف');
assert.equal(reconRTL.rows[0].firstName, 'فاطمة');
assert.equal(reconRTL.rows[0].gender, 'F');
assert.equal(reconRTL.rows[0].phone, '0661223344');
assert.equal(reconRTL.rows[0].wilaya, 'Oran');
console.log('✓ TEST F PASS: RTL Arabic table, Arabic-Indic digits, and verbatim Arabic script handled accurately.');

// ============================================================================
// TEST G — Multi-Page Ordering & Repeated Header Deduplication
// ============================================================================
const page1Multi = `
N° | Patient | Médicament | DCI | Dosage | Posologie
1 | Benali Amine | Amoxicilline | Amoxicilline trihydrate | 1g | 1 cp matin et soir
2 | Boudiaf Sara | Metformine | Metformine chlorhydrate | 850mg | 1 cp midi et soir
Page 1 / 2
`;
const page2Multi = `
N° | Patient | Médicament | DCI | Dosage | Posologie
3 | Benali Amine | Paracétamol | Paracétamol | 1000mg | En cas de fièvre max 3g/j
4 | Merahi Lina | Célestène | Bétaméthasone | 2mg | 1 prise le matin
Cachet du médecin
`;
const multiRx = VisionExtractionService.parseMultiPageOcrTextToCategoryRows('prescriptions', [page1Multi, page2Multi]);
assert.equal(multiRx.length, 4, 'Multi-page prescriptions for same patient with different meds must all be preserved');
assert.equal(multiRx[0]._sourcePage, 1);
assert.equal(multiRx[2]._sourcePage, 2);
assert.equal(multiRx[2].medicationName, 'Paracétamol');
console.log('✓ TEST G PASS: Multi-page extraction preserves page/row order and deduplicates repeated headers without dropping valid rows.');

// ============================================================================
// TEST H — No-Table Rejection (Never Fabricates Rows)
// ============================================================================
const proseNoTable: OcrPageBlocksInput = {
  pageIndex: 1,
  words: [
    { text: 'Compte', bbox: { x0: 40, y0: 40, x1: 110, y1: 60 }, confidence: 95 },
    { text: 'rendu', bbox: { x0: 120, y0: 40, x1: 180, y1: 60 }, confidence: 95 },
    { text: 'médical', bbox: { x0: 190, y0: 40, x1: 260, y1: 60 }, confidence: 95 },
    { text: 'Le', bbox: { x0: 40, y0: 90, x1: 60, y1: 108 }, confidence: 95 },
    { text: 'patient', bbox: { x0: 70, y0: 90, x1: 140, y1: 108 }, confidence: 95 },
    { text: 'se', bbox: { x0: 150, y0: 90, x1: 170, y1: 108 }, confidence: 95 },
    { text: 'porte', bbox: { x0: 180, y0: 90, x1: 230, y1: 108 }, confidence: 95 },
    { text: 'bien.', bbox: { x0: 240, y0: 90, x1: 290, y1: 108 }, confidence: 95 },
  ],
};
const noTableOutcome = VisionExtractionService.reconstructTableFromOcrBlocks([proseNoTable], 'auto');
assert.equal(noTableOutcome.tableFound, false);
assert.equal(noTableOutcome.rows.length, 0);
console.log('✓ TEST H PASS: Non-table prose document cleanly returns tableFound=false with 0 fabricated rows.');

// ============================================================================
// TEST I — Uncertain Data Persistence (Union of AI + OCR + Validation Until Edited)
// ============================================================================
const aiFlaggedRows = [
  {
    reference: 'PAT-888',
    lastName: 'KHELIFI',
    firstName: 'Yasmine',
    birthDate: '1992-05-10',
    gender: 'F',
    phone: '0550112299', // Valid format syntactically, BUT flagged uncertain by Gemini!
    _uncertainFields: ['phone', 'birthDate'],
  },
];

const initialValidated = VisionExtractionService.formatAndValidateRows('patients', aiFlaggedRows);
assert.ok(initialValidated.rows[0]._uncertainFields.includes('phone'), 'AI uncertainty on phone must persist');
assert.ok(initialValidated.rows[0]._uncertainFields.includes('birthDate'), 'AI uncertainty on birthDate must persist');
assert.equal(initialValidated.rows[0]._selected, false, 'Row with AI uncertain fields MUST remain unchecked');

// Recalculating (e.g. after editing an unrelated row or field) MUST NOT erase unedited AI uncertainties
const editUnrelated = initialValidated.rows.map((r) => ({ ...r, wilaya: 'Alger', _editedFields: ['wilaya'] }));
const afterUnrelatedRecalc = VisionExtractionService.recalculateRowValidationAndDuplicates('patients', editUnrelated);
assert.ok(afterUnrelatedRecalc.rows[0]._uncertainFields.includes('phone'));
assert.ok(afterUnrelatedRecalc.rows[0]._uncertainFields.includes('birthDate'));
assert.equal(afterUnrelatedRecalc.rows[0]._selected, false);

// Now user reviews and corrects BOTH uncertain fields -> uncertainty resolves cleanly and row becomes selectable!
const editBoth = afterUnrelatedRecalc.rows.map((r) => ({
  ...r,
  phone: '0550112288',
  birthDate: '1992-05-11',
  _editedFields: ['wilaya', 'phone', 'birthDate'],
}));
const afterFullFix = VisionExtractionService.recalculateRowValidationAndDuplicates('patients', editBoth);
assert.equal(afterFullFix.rows[0]._uncertainFields.length, 0);
assert.equal(afterFullFix.rows[0]._selected, true);
console.log('✓ TEST I PASS: AI & OCR uncertainties persist across recalculations and union properly with deterministic validation.');

// ============================================================================
// TEST J — All 8 Medical Categories + Auto Category Detection + Pixel Enhancement
// ============================================================================
const catSamples: Array<{ expected: keyof typeof CATEGORY_DEFINITIONS; lines: string[] }> = [
  { expected: 'patients', lines: ['N° | Référence | Nom | Prénom | Date de naissance | Sexe | Téléphone | Wilaya'] },
  { expected: 'consultations', lines: ['N° | Réf. Patient | Nom Patient | Date | Motif | Diagnostic | Observations'] },
  { expected: 'appointments', lines: ['N° | Réf. Patient | Nom Patient | Date | Heure | Durée | Statut'] },
  { expected: 'prescriptions', lines: ['N° | Patient | Médicament | DCI | Dosage | Posologie'] },
  { expected: 'documents', lines: ['N° | Patient | Type de document | Date | Titre | Médecin'] },
  { expected: 'payments', lines: ['N° | Patient | Date | Prestation | Montant (DA) | Mode de paiement'] },
  { expected: 'medicines', lines: ['Nom Commercial | DCI | Dosage | Forme | Conditionnement | Laboratoire'] },
  { expected: 'acts', lines: ["Nom de l'acte | Description | Tarif (DA)"] },
];

for (const sample of catSamples) {
  const det = VisionExtractionService.detectCategoryFromTableContent(sample.lines);
  assert.equal(det.detectedCategory, sample.expected, `Auto-detect failed for ${sample.expected}, got ${det.detectedCategory}`);
  assert.equal(det.ambiguous, false);
}

// Also verify pixel contrast enhancement boosts compressed grayscale scans cleanly
const lowContrastPixels = new Uint8ClampedArray(16 * 16 * 4);
for (let i = 0; i < 16 * 16; i++) {
  const v = i % 2 === 0 ? 110 : 150; // Low-contrast gray range [110..150]
  lowContrastPixels[i * 4] = v;
  lowContrastPixels[i * 4 + 1] = v;
  lowContrastPixels[i * 4 + 2] = v;
  lowContrastPixels[i * 4 + 3] = 255;
}
const enhanced = enhanceImageDataPixels(lowContrastPixels, 16, 16);
assert.equal(enhanced.contrastApplied, true);
assert.ok(enhanced.data[0] < 40, 'Dark ink pixel should be stretched darker');
assert.ok(enhanced.data[4] > 200, 'Light background pixel should be stretched brighter');

console.log('✓ TEST J PASS: All 8 categories auto-detected accurately and image contrast enhancement verified.');

// ============================================================================
// TEST K — Confirming Already-Correct Doubted Rows, Single Cells & Space-Preserving Edits
// ============================================================================
const doubtedValidRow = VisionExtractionService.formatAndValidateRows('patients', [
  {
    reference: 'PAT-990',
    lastName: 'ZIANI',
    firstName: 'Karim',
    birthDate: '1985-03-14',
    gender: 'M',
    phone: '0550778899',
    _uncertainFields: ['phone', 'birthDate'], // AI doubted them, but values are already valid
  },
  {
    reference: 'PAT-991',
    lastName: 'BEN',
    firstName: '', // Truly missing required field -> deterministic error!
    birthDate: '1991-07-20',
    gender: 'F',
    phone: '0551998877',
    _uncertainFields: ['firstName', 'phone'],
  },
]);

assert.equal(doubtedValidRow.rows[0]._uncertainFields.length, 2);
assert.equal(doubtedValidRow.rows[0]._deterministicUncertainFields?.length, 0, 'Valid doubted row has zero deterministic blocking errors');
assert.equal(doubtedValidRow.rows[0]._selected, false);
assert.ok(doubtedValidRow.rows[1]._deterministicUncertainFields?.includes('firstName'), 'Missing firstName is deterministic error');

// 1. User confirms a single already-correct doubted cell ('phone') without modifying text
const afterCellConfirm = VisionExtractionService.confirmFieldAsVerified(
  'patients',
  doubtedValidRow.rows,
  doubtedValidRow.rows[0]._rowId,
  'phone'
);
assert.deepEqual(afterCellConfirm.rows[0]._uncertainFields, ['birthDate']);
assert.equal(afterCellConfirm.rows[0]._selected, false);

// 2. User confirms the entire row as visually verified -> AI doubts clear & row becomes selected
const afterRowConfirm = VisionExtractionService.confirmRowAsVerified(
  'patients',
  afterCellConfirm.rows,
  afterCellConfirm.rows[0]._rowId
);
assert.equal(afterRowConfirm.rows[0]._uncertainFields.length, 0);
assert.equal(afterRowConfirm.rows[0]._selected, true);

// 3. Attempting confirmRowAsVerified on row with missing required field keeps firstName blocked!
const afterBlockedConfirm = VisionExtractionService.confirmRowAsVerified(
  'patients',
  afterRowConfirm.rows,
  afterRowConfirm.rows[1]._rowId
);
assert.ok(afterBlockedConfirm.rows[1]._uncertainFields.includes('firstName'));
assert.equal(afterBlockedConfirm.rows[1]._selected, false);

// 4. Typing spaces in text fields is preserved during interactive cell updates
const spaceEditRows = afterBlockedConfirm.rows.map((r, i) =>
  i === 1 ? { ...r, firstName: 'Mohamed ', _editedFields: [...(r._editedFields || []), 'firstName'] } : r
);
const afterSpaceEdit = VisionExtractionService.recalculateRowValidationAndDuplicates(
  'patients',
  spaceEditRows,
  undefined,
  false,
  { preserveInputText: true }
);
assert.equal(afterSpaceEdit.rows[1].firstName, 'Mohamed ', 'Trailing space must be preserved while typing');
assert.equal(afterSpaceEdit.rows[1]._uncertainFields.length, 0);
assert.equal(afterSpaceEdit.rows[1]._selected, true);

console.log('✓ TEST K PASS: Confirming already-correct doubted rows/cells, deterministic blocking, and space-preserving edits verified.');
console.log('🎉 ALL TESTS A–K PASSED SUCCESSFULLY!');

