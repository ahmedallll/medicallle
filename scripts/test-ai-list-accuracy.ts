/**
 * Automated Verification Suite for MediFlow DZ AI List Analysis & Extraction Accuracy Upgrade
 * Covers:
 *  - Stage C strict verification (explicit verified === true only) & provenance/count reconciliation
 *  - Zero silent row drops on unreadable/partial rows with provenance
 *  - Multi-page sequential batching + MAX_TOKENS single-page fallback in Worker & Client
 *  - Algerian currency parser (FR/AR/dot/space/comma/Western/Eastern Arabic numerals & ambiguity flagging)
 *  - Multilingual header synonyms, header ambiguity detection & RTL Arabic multi-word header ordering
 *  - Non-blocking local OCR cross-check & 5 extraction quality states
 *  - All 8 medical categories: extraction, validation, patient matching, duplicates with page/line origin, & safe import
 */

import assert from 'node:assert/strict';
import worker, {
  validateExtractedRowsJson,
  validateVisionExtractionEnvelope,
  validateVerificationResponseJson,
  reconcileStageCVerification,
  resetRateLimiterForTests,
} from '../worker/worker';
import {
  VisionExtractionService,
  parseAlgerianCurrencyValue,
  detectSafeContentBounds,
  computeOverlappingRegionBounds,
  ListCategory,
} from '../src/services/visionExtractionService';
import { StorageRepository } from '../src/services/storage';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ PASS: ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  ❌ FAIL: ${name}`);
    console.error(`     ${err?.stack || err?.message || err}`);
  }
}

function setupMockClinicStorage() {
  const memoryStore: Record<string, string> = {};
  (globalThis as any).localStorage = {
    getItem: (k: string) => (k in memoryStore ? memoryStore[k] : null),
    setItem: (k: string, v: string) => {
      memoryStore[k] = String(v);
    },
    removeItem: (k: string) => {
      delete memoryStore[k];
    },
    clear: () => {
      Object.keys(memoryStore).forEach((k) => delete memoryStore[k]);
    },
  };

  const mockDb: any = {
    patients: [
      {
        id: 'pat-1',
        reference: 'PAT-001',
        lastName: 'BENALI',
        firstName: 'Amine',
        birthDate: '1988-02-14',
        gender: 'M',
        phone: '0550123456',
        archived: false,
      },
      {
        id: 'pat-2',
        reference: 'PAT-002',
        lastName: 'BOUDIAF',
        firstName: 'Sara',
        birthDate: '1993-07-21',
        gender: 'F',
        phone: '0661234567',
        archived: false,
      },
      {
        id: 'pat-3',
        reference: 'PAT-003',
        lastName: 'HOMONYME',
        firstName: 'Karim',
        birthDate: '1980-01-01',
        gender: 'M',
        phone: '0770112233',
        archived: false,
      },
      {
        id: 'pat-4',
        reference: 'PAT-004',
        lastName: 'HOMONYME',
        firstName: 'Karim',
        birthDate: '1992-05-10',
        gender: 'M',
        phone: '0770998877',
        archived: false,
      },
    ],
    consultations: [
      {
        id: 'cons-1',
        patientId: 'pat-1',
        patientName: 'BENALI Amine',
        date: '2026-11-10T09:00:00.000Z',
        reason: 'Contrôle HTA',
        diagnosis: 'HTA équilibrée',
        archived: false,
      },
    ],
    appointments: [
      {
        id: 'appt-1',
        patientId: 'pat-1',
        patientName: 'BENALI Amine',
        date: '2026-11-15',
        startTime: '09:30',
        time: '09:30',
        status: 'SCHEDULED',
        archived: false,
      },
    ],
    prescriptions: [
      {
        id: 'rx-1',
        patientId: 'pat-1',
        patientName: 'BENALI Amine',
        date: '2026-11-10',
        items: [{ medicationName: 'AUGMENTIN', dosage: '1g/125mg' }],
        archived: false,
      },
    ],
    medicalDocuments: [
      {
        id: 'doc-1',
        patientId: 'pat-2',
        patientName: 'BOUDIAF Sara',
        type: 'CERTIFICAT_MEDICAL',
        title: 'Certificat médical de repos',
        date: '2026-11-10',
        archived: false,
      },
    ],
    billingRecords: [
      {
        id: 'bill-1',
        patientId: 'pat-1',
        patientName: 'BENALI Amine',
        date: '2026-11-10T09:00:00.000Z',
        totalAmount: 2500,
        amountPaid: 2500,
        acts: [{ name: 'Consultation spécialisée', actName: 'Consultation spécialisée', price: 2500, quantity: 1 }],
        notes: 'Réf: PAY-2026-01',
        archived: false,
      },
    ],
    medications: [
      {
        id: 'med-1',
        brandName: 'AMOXIL',
        dosage: '1g',
        form: 'Comprimé',
        archived: false,
      },
    ],
    medicalActs: [
      {
        id: 'act-1',
        name: 'Échocardiographie Doppler',
        defaultPrice: 6000,
        archived: false,
      },
    ],
  };

  (StorageRepository as any).getDatabase = () => mockDb;
  (StorageRepository as any).getSettings = () => ({ language: 'fr' });
  (StorageRepository as any).addPatient = async (item: any) => ({ success: true, data: { id: 'pat-new', ...item } });
  (StorageRepository as any).addConsultation = async (item: any) => ({ success: true, data: { id: 'cons-new', ...item } });
  (StorageRepository as any).addAppointment = async (item: any) => ({ success: true, data: { id: 'appt-new', ...item } });
  (StorageRepository as any).addPrescription = async (item: any) => ({ success: true, data: { id: 'rx-new', ...item } });
  (StorageRepository as any).addMedicalDocument = async (item: any) => ({ success: true, data: { id: 'doc-new', ...item } });
  (StorageRepository as any).addBillingRecord = async (item: any) => ({ success: true, data: { id: 'bill-new', ...item } });
  (StorageRepository as any).addMedication = async (item: any) => ({ success: true, data: { id: 'med-new', ...item } });
  (StorageRepository as any).addMedicalAct = async (item: any) => ({ success: true, data: { id: 'act-new', ...item } });
}

async function main() {
  console.log('================================================================================');
  console.log('🧪 MEDIFLOW DZ — AI LIST ANALYSIS & EXTRACTION ACCURACY TEST SUITE');
  console.log('================================================================================\n');

  setupMockClinicStorage();

  // ============================================================================
  // GROUP 1: STAGE C STRICT VERIFICATION & PROVENANCE RECONCILIATION
  // ============================================================================
  console.log('--- GROUP 1: Stage C Strict Verification, Zero Row Drops & Reconciliation ---');

  await runTest('1.1 validateVerificationResponseJson returns verified: true ONLY when parsed.verified === true explicitly', () => {
    const schema = [{ key: 'lastName', required: true }];
    const omitted = validateVerificationResponseJson(
      JSON.stringify({ correctedRows: [{ lastName: 'BENALI' }] }),
      schema
    );
    assert.equal(omitted.valid, true);
    assert.equal(omitted.verified, false);

    const stringTrue = validateVerificationResponseJson(
      JSON.stringify({ verified: 'true', correctedRows: [{ lastName: 'BENALI' }] }),
      schema
    );
    assert.equal(stringTrue.verified, false);

    const explicitFalse = validateVerificationResponseJson(
      JSON.stringify({ verified: false, correctedRows: [{ lastName: 'BENALI' }] }),
      schema
    );
    assert.equal(explicitFalse.verified, false);

    const explicitTrue = validateVerificationResponseJson(
      JSON.stringify({ verified: true, correctedRows: [{ lastName: 'BENALI' }] }),
      schema
    );
    assert.equal(explicitTrue.verified, true);
  });

  await runTest('1.2 reconcileStageCVerification rejects silent Stage C truncation (10 -> 8 rows) and preserves all 10 Stage B rows', () => {
    const stageBRows = Array.from({ length: 10 }, (_, idx) => ({
      lastName: `PATIENT_${idx + 1}`,
      firstName: 'Test',
      _sourcePage: 1,
      _sourceRowNumber: idx + 1,
    }));
    const stageC = validateVerificationResponseJson(
      JSON.stringify({
        verified: true,
        observedDataRowCount: 10,
        correctedRows: stageBRows.slice(0, 8),
      }),
      [{ key: 'lastName', required: true }, { key: 'firstName', required: true }]
    );

    const reconciled = reconcileStageCVerification(stageBRows, stageC, 10, [{ page: 1, dataRows: 10 }]);
    assert.equal(reconciled.accepted, false);
    assert.equal(reconciled.verified, false);
    assert.equal(reconciled.rowCountDiscrepancy, true);
    assert.equal(reconciled.manualReviewRequired, true);
    assert.equal(reconciled.rows.length, 10);
    assert.equal(reconciled.rows[9].lastName, 'PATIENT_10');
  });

  await runTest('1.3 reconcileStageCVerification rejects duplicate provenance coordinates & manifest mismatch', () => {
    const stageBRows = [
      { lastName: 'A', _sourcePage: 1, _sourceRowNumber: 1 },
      { lastName: 'B', _sourcePage: 1, _sourceRowNumber: 2 },
    ];
    const stageC = validateVerificationResponseJson(
      JSON.stringify({
        verified: true,
        observedDataRowCount: 2,
        sourceRowManifest: [{ page: 1, row: 1 }, { page: 1, row: 1 }],
        correctedRows: [
          { lastName: 'A', _sourcePage: 1, _sourceRowNumber: 1 },
          { lastName: 'B', _sourcePage: 1, _sourceRowNumber: 1 },
        ],
      }),
      [{ key: 'lastName', required: true }]
    );

    const reconciled = reconcileStageCVerification(stageBRows, stageC, 2, [{ page: 1, dataRows: 2 }]);
    assert.equal(reconciled.accepted, false);
    assert.equal(reconciled.verified, false);
    assert.equal(reconciled.rowCountDiscrepancy, true);
    assert.ok(reconciled.affectedPages.includes(1));
    assert.equal(reconciled.rows[1]._sourceRowNumber, 2);
  });

  await runTest('1.4 reconcileStageCVerification rejects Stage C rewrite when provenance is lost across mismatched counts', () => {
    const stageBRows = [
      { lastName: 'A', _sourcePage: 1, _sourceRowNumber: 1 },
      { lastName: 'B', _sourcePage: 1, _sourceRowNumber: 2 },
    ];
    const stageC = validateVerificationResponseJson(
      JSON.stringify({
        verified: true,
        observedDataRowCount: 1,
        discrepanciesFound: ['Ligne 2 illisible'],
        correctedRows: [{ lastName: 'A' }],
      }),
      [{ key: 'lastName', required: true }]
    );

    const reconciled = reconcileStageCVerification(stageBRows, stageC, 2, [{ page: 1, dataRows: 2 }]);
    assert.equal(reconciled.accepted, false);
    assert.equal(reconciled.verified, false);
    assert.equal(reconciled.rows.length, 2);
  });

  await runTest('1.5 Zero silent row drops: blurred/empty row with valid provenance is preserved and flagged uncertain', () => {
    const validated = validateExtractedRowsJson(
      JSON.stringify([
        { lastName: 'BENALI', firstName: 'Amine', _sourcePage: 1, _sourceRowNumber: 1 },
        { lastName: '', firstName: '', _sourcePage: 1, _sourceRowNumber: 2 },
      ]),
      [
        { key: 'lastName', required: true },
        { key: 'firstName', required: true },
      ]
    );
    assert.equal(validated.valid, true);
    assert.equal(validated.rows.length, 2);
    assert.equal(validated.rows[1]._sourcePage, 1);
    assert.equal(validated.rows[1]._sourceRowNumber, 2);
    assert.deepEqual(validated.rows[1]._uncertainFields, ['lastName', 'firstName']);
  });

  await runTest('1.6 validateVisionExtractionEnvelope extracts observedDataRowCount, pageRowCounts, tablesPerPage, and ambiguousColumns', () => {
    const env = validateVisionExtractionEnvelope(
      JSON.stringify({
        tableFound: true,
        detectedCategory: 'payments',
        detectedHeaders: ['Patient', 'Date', 'Montant', 'Payé'],
        observedDataRowCount: 2,
        pageRowCounts: [{ page: 1, dataRows: 2 }],
        tablesPerPage: [{ page: 1, tableCount: 1 }],
        ambiguousColumns: [{ header: 'Montant', candidateFields: ['amount', 'amountPaid'], reason: 'Libellé générique' }],
        rows: [
          { patientName: 'BENALI Amine', date: '2026-11-10', amount: '1 500 DA', _sourcePage: 1, _sourceRowNumber: 1 },
          { patientName: 'BOUDIAF Sara', date: '2026-11-10', amount: '2000 DA', _sourcePage: 1, _sourceRowNumber: 2 },
        ],
      }),
      null
    );
    assert.equal(env.valid, true);
    assert.equal(env.observedDataRowCount, 2);
    assert.deepEqual(env.pageRowCounts, [{ page: 1, dataRows: 2 }]);
    assert.deepEqual(env.tablesPerPage, [{ page: 1, tableCount: 1 }]);
    assert.equal(env.ambiguousColumns.length, 1);
    assert.equal(env.ambiguousColumns[0].header, 'Montant');
  });

  // ============================================================================
  // GROUP 2: WORKER BATCHING, MAX_TOKENS FALLBACK & HTTP /vision/analyze
  // ============================================================================
  console.log('\n--- GROUP 2: Worker Multi-Page Batching & MAX_TOKENS Fallback ---');

  await runTest('2.1 Worker /vision/analyze batches 3 images sequentially (2 + 1) and preserves global _sourcePage 1, 2, 3', async () => {
    resetRateLimiterForTests();
    const origFetch = globalThis.fetch;
    let callIdx = 0;

    (globalThis as any).fetch = async (_url: string, init: any) => {
      callIdx++;
      const body = JSON.parse(init.body);
      const userPrompt: string = body.contents?.[0]?.parts?.[0]?.text || '';
      const isStageC = userPrompt.includes('CONTRÔLE QUALITÉ');

      if (!isStageC && callIdx === 1) {
        // Chunk 1 Stage A+B (pages 1 & 2)
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        tableFound: true,
                        detectedCategory: 'acts',
                        detectedHeaders: ['Acte', 'Tarif'],
                        observedDataRowCount: 2,
                        pageRowCounts: [
                          { page: 1, dataRows: 1 },
                          { page: 2, dataRows: 1 },
                        ],
                        rows: [
                          { name: 'ECG', price: '1500 DA', _sourcePage: 1, _sourceRowNumber: 1 },
                          { name: 'Radio', price: '2500 DA', _sourcePage: 2, _sourceRowNumber: 1 },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (isStageC && callIdx === 2) {
        // Chunk 1 Stage C
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        verified: true,
                        observedDataRowCount: 2,
                        pageRowCounts: [
                          { page: 1, dataRows: 1 },
                          { page: 2, dataRows: 1 },
                        ],
                        sourceRowManifest: [
                          { page: 1, row: 1 },
                          { page: 2, row: 1 },
                        ],
                        discrepanciesFound: [],
                        correctionsApplied: [],
                        correctedRows: [
                          { name: 'ECG', price: '1500 DA', _sourcePage: 1, _sourceRowNumber: 1 },
                          { name: 'Radio', price: '2500 DA', _sourcePage: 2, _sourceRowNumber: 1 },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (!isStageC && callIdx === 3) {
        // Chunk 2 Stage A+B (page 3)
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        tableFound: true,
                        detectedCategory: 'acts',
                        detectedHeaders: ['Acte', 'Tarif'],
                        observedDataRowCount: 1,
                        pageRowCounts: [{ page: 3, dataRows: 1 }],
                        rows: [{ name: 'Spirométrie', price: '3000 DA', _sourcePage: 3, _sourceRowNumber: 1 }],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      // Chunk 2 Stage C
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      verified: true,
                      observedDataRowCount: 1,
                      pageRowCounts: [{ page: 3, dataRows: 1 }],
                      sourceRowManifest: [{ page: 3, row: 1 }],
                      discrepanciesFound: [],
                      correctionsApplied: [],
                      correctedRows: [{ name: 'Spirométrie', price: '3000 DA', _sourcePage: 3, _sourceRowNumber: 1 }],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    };

    try {
      const req = new Request('https://worker.test/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.0.0.1' },
        body: JSON.stringify({
          category: 'acts',
          images: [
            { type: 'image/png', base64: 'AAA=' },
            { type: 'image/png', base64: 'BBB=' },
            { type: 'image/png', base64: 'CCC=' },
          ],
        }),
      });
      const res = await worker.fetch(req, { GEMINI_API_KEY: 'test-key' });
      const data: any = await res.json();
      assert.equal(res.status, 200);
      assert.equal(data.success, true);
      assert.equal(data.rows.length, 3);
      assert.equal(data.rows[0]._sourcePage, 1);
      assert.equal(data.rows[1]._sourcePage, 2);
      assert.equal(data.rows[2]._sourcePage, 3);
      assert.equal(data.verificationSummary.verified, true);
      assert.equal(data.verificationSummary.observedDataRowCount, 3);
      assert.equal(callIdx, 4);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await runTest('2.2 Worker /vision/analyze falls back to page-by-page when 2-image chunk hits MAX_TOKENS', async () => {
    resetRateLimiterForTests();
    const origFetch = globalThis.fetch;
    let callIdx = 0;

    (globalThis as any).fetch = async (_url: string, init: any) => {
      callIdx++;
      const body = JSON.parse(init.body);
      const userPrompt: string = body.contents?.[0]?.parts?.[0]?.text || '';
      const isStageC = userPrompt.includes('CONTRÔLE QUALITÉ');

      // Call 1: batch of 2 returns MAX_TOKENS truncated response
      if (callIdx === 1) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'MAX_TOKENS',
                content: { parts: [{ text: '{"tableFound": true, "rows": [' }] },
              },
            ],
          }),
          { status: 200 }
        );
      }

      // Single-page fallback calls: p1 Stage A+B (call 2), p1 Stage C (call 3), p2 Stage A+B (call 4), p2 Stage C (call 5)
      if (!isStageC && callIdx === 2) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        tableFound: true,
                        detectedCategory: 'acts',
                        observedDataRowCount: 1,
                        pageRowCounts: [{ page: 1, dataRows: 1 }],
                        rows: [{ name: 'Acte P1', price: '1000', _sourcePage: 1, _sourceRowNumber: 1 }],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (isStageC && callIdx === 3) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        verified: true,
                        observedDataRowCount: 1,
                        pageRowCounts: [{ page: 1, dataRows: 1 }],
                        correctedRows: [{ name: 'Acte P1', price: '1000', _sourcePage: 1, _sourceRowNumber: 1 }],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (!isStageC && callIdx === 4) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        tableFound: true,
                        detectedCategory: 'acts',
                        observedDataRowCount: 1,
                        pageRowCounts: [{ page: 2, dataRows: 1 }],
                        rows: [{ name: 'Acte P2', price: '2000', _sourcePage: 2, _sourceRowNumber: 1 }],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      verified: true,
                      observedDataRowCount: 1,
                      pageRowCounts: [{ page: 2, dataRows: 1 }],
                      correctedRows: [{ name: 'Acte P2', price: '2000', _sourcePage: 2, _sourceRowNumber: 1 }],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    };

    try {
      const req = new Request('https://worker.test/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.0.0.2' },
        body: JSON.stringify({
          category: 'acts',
          images: [
            { type: 'image/png', base64: 'AAA=' },
            { type: 'image/png', base64: 'BBB=' },
          ],
        }),
      });
      const res = await worker.fetch(req, { GEMINI_API_KEY: 'test-key' });
      const data: any = await res.json();
      assert.equal(res.status, 200);
      assert.equal(data.rows.length, 2);
      assert.equal(data.rows[0].name, 'Acte P1');
      assert.equal(data.rows[0]._sourcePage, 1);
      assert.equal(data.rows[1].name, 'Acte P2');
      assert.equal(data.rows[1]._sourcePage, 2);
      assert.equal(data.verificationSummary.verified, true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  // ============================================================================
  // GROUP 3: ALGERIAN CURRENCY PARSER & VALIDATION
  // ============================================================================
  console.log('\n--- GROUP 3: Algerian Currency Parser (DA / دج / Separators / Ambiguity) ---');

  await runTest('3.1 parseAlgerianCurrencyValue handles all valid Algerian formats accurately', () => {
    const cases: Array<[string | number, number]> = [
      ['1500 DA', 1500],
      ['1 500 DA', 1500],
      ['1.500 DA', 1500],
      ['1 500,50 DA', 1500.5],
      ['1.500,50 DA', 1500.5],
      ['1,500.50 DA', 1500.5],
      ['١٥٠٠ دج', 1500],
      ['2 500,00 DZD', 2500],
      [3200, 3200],
    ];
    for (const [input, expected] of cases) {
      const parsed = parseAlgerianCurrencyValue(input);
      assert.equal(parsed.valid, true, `Expected valid for ${input}`);
      assert.equal(parsed.ambiguous, false, `Expected unambiguous for ${input}`);
      assert.equal(parsed.value, expected, `Expected ${expected} for ${input}`);
    }
  });

  await runTest('3.2 parseAlgerianCurrencyValue flags genuinely ambiguous currency expressions & ranges', () => {
    const r1 = parseAlgerianCurrencyValue('1500 / 2000');
    assert.equal(r1.valid, false);
    assert.equal(r1.ambiguous, true);

    const r2 = parseAlgerianCurrencyValue('1500-2000 DA');
    assert.equal(r2.valid, false);
    assert.equal(r2.ambiguous, true);

    const r3 = parseAlgerianCurrencyValue('1,500');
    assert.equal(r3.valid, false);
    assert.equal(r3.ambiguous, true);

    const r4 = parseAlgerianCurrencyValue('env. 1500 DA');
    assert.equal(r4.valid, false);

    // Ensure ambiguous amount is flagged uncertain in payments validation
    const validated = VisionExtractionService.formatAndValidateRows('payments', [
      {
        patientReference: 'PAT-001',
        patientName: 'BENALI Amine',
        date: '2026-11-11',
        description: 'Soins',
        amount: '1500 / 2000',
      },
    ]);
    assert.ok(validated.rows[0]._uncertainFields.includes('amount'));
    assert.equal(validated.rows[0]._selected, false);
  });

  // ============================================================================
  // GROUP 4: MULTILINGUAL HEADERS, AMBIGUITY & RTL ARABIC WORD ORDER
  // ============================================================================
  console.log('\n--- GROUP 4: Multilingual Headers, Ambiguity & RTL Header Ordering ---');

  await runTest('4.1 Multilingual FR/AR/EN/Algerian header synonyms map cleanly across categories', () => {
    const patOutcome = VisionExtractionService.resolveHeaderMappingsWithAmbiguity('patients', [
      'N°',
      'N° Dossier',
      'اللقب',
      'Prénom',
      'تاريخ الازدياد',
      'Sexe',
      'الهاتف',
      'الولاية',
    ]);
    assert.deepEqual(patOutcome.mappings, [
      '__INDEX__',
      'reference',
      'lastName',
      'firstName',
      'birthDate',
      'gender',
      'phone',
      'wilaya',
    ]);

    const payOutcome = VisionExtractionService.resolveHeaderMappingsWithAmbiguity('payments', [
      'Patient',
      'Date',
      'Prestation',
      'Montant dû',
      'Versé',
      'Mode de paiement',
    ]);
    assert.deepEqual(payOutcome.mappings, [
      'patientName',
      'date',
      'description',
      'amount',
      'amountPaid',
      'paymentMethod',
    ]);
  });

  await runTest('4.2 RTL multi-word Arabic header cell ("تاريخ الميلاد") joins right-to-left correctly', () => {
    // RTL words: right word 'تاريخ' has larger x0 than left word 'الميلاد'
    const outcome = VisionExtractionService.reconstructTableFromOcrBlocks(
      [
        {
          pageIndex: 1,
          words: [
            // Header line (y0=20..36) from right to left
            { text: 'اللقب', bbox: { x0: 620, y0: 20, x1: 680, y1: 36 }, confidence: 95 },
            { text: 'الاسم', bbox: { x0: 500, y0: 20, x1: 560, y1: 36 }, confidence: 95 },
            { text: 'تاريخ', bbox: { x0: 390, y0: 20, x1: 430, y1: 36 }, confidence: 95 },
            { text: 'الميلاد', bbox: { x0: 335, y0: 20, x1: 382, y1: 36 }, confidence: 95 },
            { text: 'الجنس', bbox: { x0: 230, y0: 20, x1: 280, y1: 36 }, confidence: 95 },
            { text: 'الهاتف', bbox: { x0: 90, y0: 20, x1: 160, y1: 36 }, confidence: 95 },
            // Row 1 (y0=60..76)
            { text: 'منصوري', bbox: { x0: 610, y0: 60, x1: 685, y1: 76 }, confidence: 94 },
            { text: 'كريم', bbox: { x0: 505, y0: 60, x1: 555, y1: 76 }, confidence: 94 },
            { text: '1984-09-18', bbox: { x0: 335, y0: 60, x1: 430, y1: 76 }, confidence: 94 },
            { text: 'ذكر', bbox: { x0: 235, y0: 60, x1: 275, y1: 76 }, confidence: 94 },
            { text: '0661887766', bbox: { x0: 85, y0: 60, x1: 170, y1: 76 }, confidence: 94 },
          ],
          text: '',
        },
      ],
      'patients'
    );

    assert.equal(outcome.tableFound, true);
    assert.ok(outcome.detectedHeaders.includes('تاريخ الميلاد'));
    assert.equal(outcome.rows.length, 1);
    assert.equal(outcome.rows[0].lastName, 'منصوري');
    assert.equal(outcome.rows[0].firstName, 'كريم');
    assert.equal(outcome.rows[0].birthDate, '1984-09-18');
    assert.equal(outcome.rows[0].gender, 'M');
    assert.equal(outcome.rows[0].phone, '0661887766');
  });

  // ============================================================================
  // GROUP 5: OCR CROSS-CHECK & 5 EXTRACTION QUALITY STATUSES
  // ============================================================================
  console.log('\n--- GROUP 5: OCR Cross-Check & 5 Extraction Quality Status States ---');

  await runTest('5.1 crossVerifyRemoteWithLocalOcr flags high-risk disagreements without overwriting AI & ignores low-confidence OCR', () => {
    const remoteRows = [
      {
        patientReference: 'PAT-001',
        patientName: 'BENALI Amine',
        date: '2026-11-11',
        description: 'Consultation',
        amount: 2500,
        _sourcePage: 1,
        _sourceRowNumber: 1,
      },
      {
        patientReference: 'PAT-002',
        patientName: 'BOUDIAF Sara',
        date: '2026-11-11',
        description: 'Écho',
        amount: 4000,
        _sourcePage: 1,
        _sourceRowNumber: 2,
      },
    ];

    const ocrOutcome: any = {
      tableFound: true,
      detectedCategory: 'payments',
      categoryAmbiguous: false,
      candidateCategories: ['payments'],
      multipleTablesAmbiguous: false,
      detectedHeaders: [],
      scriptDirection: 'ltr',
      noTableReason: '',
      rows: [
        {
          // High-confidence OCR disagrees on amount (2500 vs 2600)
          patientReference: 'PAT-001',
          patientName: 'BENALI Amine',
          date: '2026-11-11',
          description: 'Consultation',
          amount: 2600,
          _sourcePage: 1,
          _sourceRowNumber: 1,
          _ocrUncertainFields: [],
        },
        {
          // Low-confidence OCR on amount -> must NOT overwrite or flag clear AI!
          patientReference: 'PAT-002',
          patientName: 'BOUDIAF Sara',
          date: '2026-11-11',
          description: 'Écho',
          amount: 9999,
          _sourcePage: 1,
          _sourceRowNumber: 2,
          _ocrUncertainFields: ['amount'],
        },
      ],
    };

    const cross = VisionExtractionService.crossVerifyRemoteWithLocalOcr('payments', remoteRows, ocrOutcome);
    assert.equal(cross.rowCountDiscrepancy, false);
    assert.equal(cross.summary.disagreementsCount, 1);
    // Clear AI value preserved!
    assert.equal(cross.rows[0].amount, 2500);
    assert.deepEqual(cross.rows[0]._ocrUncertainFields, ['amount']);
    // Low-confidence OCR row did not flag row 2
    assert.equal(cross.rows[1]._ocrUncertainFields, undefined);
  });

  await runTest('5.2 buildReconciledExtractionResult accurately produces all 5 quality status states & updates on live edit', () => {
    const cleanValidated = VisionExtractionService.formatAndValidateRows('acts', [
      { name: 'ECG 12 dérivations', price: 1500, _sourcePage: 1, _sourceRowNumber: 1 },
    ]);

    // 1. verified_complete
    const complete = VisionExtractionService.buildReconciledExtractionResult(cleanValidated, {
      verificationSummary: {
        verified: true,
        secondPassExecuted: true,
        discrepanciesFound: [],
        correctionsApplied: [],
        observedDataRowCount: 1,
        rowCountDiscrepancy: false,
      },
    });
    assert.equal(complete.extractionQualityStatus, 'verified_complete');
    assert.equal(complete.manualReviewRequired, false);

    // 2. verified_partial (with uncertain field)
    const partialValidated = VisionExtractionService.formatAndValidateRows('acts', [
      { name: 'ECG 12 dérivations', price: '1500 / 2000', _sourcePage: 1, _sourceRowNumber: 1 },
    ]);
    const partial = VisionExtractionService.buildReconciledExtractionResult(partialValidated, {
      verificationSummary: {
        verified: true,
        secondPassExecuted: true,
        discrepanciesFound: [],
        correctionsApplied: [],
        observedDataRowCount: 1,
        rowCountDiscrepancy: false,
      },
    });
    assert.equal(partial.extractionQualityStatus, 'verified_partial');
    assert.equal(partial.manualReviewRequired, true);

    // Live edit resolves uncertainty -> verified_complete
    const edited = VisionExtractionService.recalculateRowValidationAndDuplicates('acts', [
      { ...partial.rows[0], price: '1500 DA', _editedFields: ['price'] },
    ]);
    const afterEdit = VisionExtractionService.buildReconciledExtractionResult(edited, {
      verificationSummary: partial.verificationSummary,
    });
    assert.equal(afterEdit.extractionQualityStatus, 'verified_complete');

    // 3. row_count_mismatch
    const mismatch = VisionExtractionService.buildReconciledExtractionResult(cleanValidated, {
      verificationSummary: {
        verified: false,
        secondPassExecuted: true,
        discrepanciesFound: ['Écart de lignes'],
        correctionsApplied: [],
        observedDataRowCount: 3,
        rowCountDiscrepancy: true,
      },
    });
    assert.equal(mismatch.extractionQualityStatus, 'row_count_mismatch');
    assert.equal(mismatch.rowCountDiscrepancy, true);

    // 4. verification_unavailable
    const unavailable = VisionExtractionService.buildReconciledExtractionResult(cleanValidated, {
      verificationSummary: {
        verified: false,
        secondPassExecuted: false,
        discrepanciesFound: [],
        correctionsApplied: [],
        observedDataRowCount: 1,
        rowCountDiscrepancy: false,
      },
    });
    assert.equal(unavailable.extractionQualityStatus, 'verification_unavailable');

    // 5. manual_review_required
    const manual = VisionExtractionService.buildReconciledExtractionResult(cleanValidated, {
      verificationSummary: {
        verified: false,
        secondPassExecuted: true,
        discrepanciesFound: ['Vérification échouée'],
        correctionsApplied: [],
        observedDataRowCount: 1,
        rowCountDiscrepancy: false,
      },
    });
    assert.equal(manual.extractionQualityStatus, 'manual_review_required');
  });

  await runTest('5.3 Client analyzeImage handles >4 pages (5 pages) in sequential batches and flags incomplete batch failures cleanly', async () => {
    const origFetch = globalThis.fetch;
    const origWorkerImport = (VisionExtractionService as any).runLocalOcrExtractionStructured;
    // Stub local OCR as unavailable to ensure non-blocking behavior
    (VisionExtractionService as any).runLocalOcrExtractionStructured = async () => {
      throw new Error('OCR worker unavailable in Node');
    };

    const mockFile = (name: string) => ({ name, type: 'image/png', size: 128, arrayBuffer: async () => new ArrayBuffer(4) } as any as File);
    const fiveFiles = [mockFile('p1.png'), mockFile('p2.png'), mockFile('p3.png'), mockFile('p4.png'), mockFile('p5.png')];

    let batchCalls = 0;
    (globalThis as any).fetch = async (_url: string, init: any) => {
      batchCalls++;
      const payload = JSON.parse(init.body);
      if (batchCalls === 1) {
        assert.equal(payload.images.length, 4);
        assert.equal(payload.pageOffset, 0);
        return new Response(
          JSON.stringify({
            success: true,
            tableFound: true,
            detectedCategory: 'acts',
            detectedHeaders: ['Acte', 'Tarif'],
            observedDataRowCount: 4,
            pageRowCounts: [
              { page: 1, dataRows: 1 },
              { page: 2, dataRows: 1 },
              { page: 3, dataRows: 1 },
              { page: 4, dataRows: 1 },
            ],
            rows: [
              { name: 'Acte 1', price: '1000', _sourcePage: 1, _sourceRowNumber: 1 },
              { name: 'Acte 2', price: '1100', _sourcePage: 2, _sourceRowNumber: 1 },
              { name: 'Acte 3', price: '1200', _sourcePage: 3, _sourceRowNumber: 1 },
              { name: 'Acte 4', price: '1300', _sourcePage: 4, _sourceRowNumber: 1 },
            ],
            verificationSummary: {
              verified: true,
              secondPassExecuted: true,
              observedDataRowCount: 4,
              pageRowCounts: [
                { page: 1, dataRows: 1 },
                { page: 2, dataRows: 1 },
                { page: 3, dataRows: 1 },
                { page: 4, dataRows: 1 },
              ],
              discrepanciesFound: [],
              correctionsApplied: [],
            },
          }),
          { status: 200 }
        );
      }

      // Batch 2 (page 5) simulates worker HTTP 500
      return new Response('Error', { status: 500 });
    };

    try {
      const res = await VisionExtractionService.analyzeImage('acts', fiveFiles);
      assert.equal(batchCalls, 2);
      assert.equal(res.uploadedPages, 5);
      assert.equal(res.rows.length, 4);
      assert.equal(res.processingIncomplete, true);
      assert.deepEqual(res.unprocessedPages, [5]);
      assert.equal(res.extractionQualityStatus, 'manual_review_required');
      assert.ok(res.ocrCrossCheck?.unavailableReason);
    } finally {
      globalThis.fetch = origFetch;
      (VisionExtractionService as any).runLocalOcrExtractionStructured = origWorkerImport;
    }
  });

  // ============================================================================
  // GROUP 6: ALL 8 MEDICAL CATEGORIES — ACCURACY, VALIDATION & DUPLICATES
  // ============================================================================
  console.log('\n--- GROUP 6: All 8 Medical Categories — Exact Extraction, Validation & Duplicates ---');

  await runTest('6.1 Category 1 (patients): FR/AR names, wilayas, phones, unreadable marker, and page/row batch duplicate attribution', () => {
    const parsed = VisionExtractionService.parseMultiPageOcrTextToCategoryRows('patients', [
      `N° | Référence | Nom | Prénom | Date de naissance | Sexe | Téléphone | Wilaya
1 | PAT-501 | منصوري | كريم | 18/09/1984 | ذكر | +213661887766 | تيبازة
2 | PAT-502 | KHELIFI | Nadia | 12/05/1990 | F | 0551223344 | Boumerdes
3 | PAT-503 | KHELIFI | Nadia | 12/05/1990 | F | 0551998877 | Boumerdes
4 | | ??? | | | | |`,
    ]);
    assert.equal(parsed.length, 4);

    const validated = VisionExtractionService.formatAndValidateRows('patients', parsed);
    assert.equal(validated.rows[0].wilaya, 'Tipaza');
    assert.equal(validated.rows[0].phone, '0661887766');
    assert.equal(validated.rows[0].gender, 'M');
    assert.equal(validated.rows[0]._selected, true);

    assert.equal(validated.rows[1].wilaya, 'Boumerdès');
    assert.equal(validated.rows[2]._isDuplicate, true);
    assert.ok(validated.rows[2]._duplicateReason?.includes('page 1, ligne 2'));
    assert.equal(validated.rows[2]._selected, false);

    assert.ok(validated.rows[3]._uncertainFields.includes('lastName'));
    assert.ok(validated.rows[3]._uncertainFields.includes('firstName'));
    assert.equal(validated.rows[3]._selected, false);
  });

  await runTest('6.2 Category 2 (consultations): empty intermediate cells, followUpDate & DB duplicate', () => {
    const parsed = VisionExtractionService.parseMultiPageOcrTextToCategoryRows('consultations', [
      `Patient | Réf. Patient | Date | Motif | Diagnostic | Examen clinique | Observations | Traitement envisagé | Recommandations | Contrôle
BENALI Amine | PAT-001 | 10/11/2026 | Contrôle HTA | HTA équilibrée | | | | | 10/12/2026
BOUDIAF Sara | PAT-002 | 12/11/2026 | Angine | Angine érythémateuse | Gorge rouge | | Amoxicilline | Repos 3j |`,
    ]);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].followUpDate, '2026-12-10');
    assert.equal(parsed[1].plannedTreatment, 'Amoxicilline');
    assert.equal(parsed[1].clinicalExamination, 'Gorge rouge');

    const validated = VisionExtractionService.formatAndValidateRows('consultations', parsed);
    assert.equal(validated.rows[0]._isDuplicate, true);
    assert.equal(validated.rows[1]._isDuplicate, false);
    assert.equal(validated.rows[1]._selected, true);
  });

  await runTest('6.3 Category 3 (appointments): time normalization (9h30 -> 09:30), missing time never defaults to 09:00 & DB duplicate', () => {
    const parsed = VisionExtractionService.parseMultiPageOcrTextToCategoryRows('appointments', [
      `Patient | Réf. Patient | Date | Heure | Durée | Motif | Statut
BENALI Amine | PAT-001 | 15/11/2026 | 9h30 | 30 min | Suivi | Confirmé
BOUDIAF Sara | PAT-002 | 16/11/2026 | | 20 | Bilan |`,
    ]);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].time, '09:30');
    assert.equal(parsed[1].time, '');

    const validated = VisionExtractionService.formatAndValidateRows('appointments', parsed);
    assert.equal(validated.rows[0]._isDuplicate, true);
    assert.ok(validated.rows[1]._uncertainFields.includes('time'));
    assert.equal(validated.rows[1]._selected, false);
  });

  await runTest('6.4 Category 4 (prescriptions): slash dosage (1g/125mg) preserved intact, missing dosage flagged & DB duplicate', () => {
    const parsed = VisionExtractionService.parseMultiPageOcrTextToCategoryRows('prescriptions', [
      `Patient | Réf. Patient | Date | Médicament | DCI | Dosage | Forme | Quantité | Posologie | Durée | Instructions
BENALI Amine | PAT-001 | 10/11/2026 | AUGMENTIN | Amoxicilline/Ac. clavulanique | 1g/125mg | Sachet | 1 boîte | 1 sach x 2/j | 7 jours | Pendant repas
BOUDIAF Sara | PAT-002 | 11/11/2026 | DOLIPRANE | Paracétamol | | Comprimé | 1 boîte | 1 cp x 3/j | 5 jours |`,
    ]);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].dosage, '1g/125mg');
    assert.equal(parsed[0].posology, '1 sach x 2/j');

    const validated = VisionExtractionService.formatAndValidateRows('prescriptions', parsed);
    assert.equal(validated.rows[0]._isDuplicate, true);
    assert.ok(validated.rows[1]._uncertainFields.includes('dosage'));
    assert.equal(validated.rows[1]._selected, false);
  });

  await runTest('6.5 Category 5 (documents): zero-drop delimited parsing, no invented doctorName, & DB duplicate', () => {
    const parsed = VisionExtractionService.parseMultiPageOcrTextToCategoryRows('documents', [
      `Patient | Réf. Patient | Type | Date | Titre | Contenu | Médecin
BOUDIAF Sara | PAT-002 | CERTIFICAT_MEDICAL | 10/11/2026 | Certificat médical de repos | Repos 5 jours |
| PAT-001 | ORDONNANCE_BIOLOGIE | 12/11/2026 | Bilan lipidique | Cholestérol |`,
    ]);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].doctorName, '');

    const validated = VisionExtractionService.formatAndValidateRows('documents', parsed);
    assert.equal(validated.rows[0]._isDuplicate, true);
    // Row 2 has PAT-001 so resolvePatientMatch resolves BENALI Amine cleanly
    assert.equal(validated.rows[1]._matchedPatientId, 'pat-1');
    assert.equal(validated.rows[1]._selected, true);
  });

  await runTest('6.6 Category 6 (payments): Algerian currency formatting, unpaid balance, overpaid error, & ref duplicate', async () => {
    const parsed = VisionExtractionService.parseMultiPageOcrTextToCategoryRows('payments', [
      `Patient | Réf. Patient | Date | Prestation | Montant | Montant payé | Mode | Référence
BENALI Amine | PAT-001 | 10/11/2026 | Consultation spécialisée | 2 500 DA | 2 500 DA | Espèces | PAY-2026-01
BOUDIAF Sara | PAT-002 | 12/11/2026 | Échographie | 3 500,50 DA | | Espèces | PAY-2026-02
BOUDIAF Sara | PAT-002 | 13/11/2026 | ECG | 1 500 DA | 2 000 DA | Espèces | PAY-2026-03`,
    ]);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[1].amount, 3500.5);

    const validated = VisionExtractionService.formatAndValidateRows('payments', parsed);
    assert.equal(validated.rows[0]._isDuplicate, true);
    assert.equal(validated.rows[1]._isDuplicate, false);
    assert.equal(validated.rows[1]._selected, true);
    assert.ok(validated.rows[2]._uncertainFields.includes('amountPaid'));
    assert.equal(validated.rows[2]._selected, false);

    const imp = await VisionExtractionService.importApprovedRecords('payments', validated.rows);
    assert.equal(imp.importedCount, 1);
    assert.equal(imp.importedItems[0].totalAmount, 3500.5);
    assert.equal(imp.importedItems[0].amountPaid, 0);
    assert.equal(imp.importedItems[0].balanceDue, 3500.5);
    assert.equal(imp.importedItems[0].status, 'UNPAID');
  });

  await runTest('6.7 Category 7 (medicines): trailing omitted cells padded safely without column shift & DB duplicate', () => {
    const parsed = VisionExtractionService.parseMultiPageOcrTextToCategoryRows('medicines', [
      `Nom commercial | DCI | Dosage | Forme | Conditionnement | Laboratoire | Enregistrement
AMOXIL | Amoxicilline | 1g | Comprimé | Boîte de 12 | Saidal | DZ-1001
CLAMOXYL | Amoxicilline | 500mg | Gélule | Boîte de 12`,
    ]);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[1].brandName, 'CLAMOXYL');
    assert.equal(parsed[1].packaging, 'Boîte de 12');
    assert.equal(parsed[1].laboratory, '');

    const validated = VisionExtractionService.formatAndValidateRows('medicines', parsed);
    assert.equal(validated.rows[0]._isDuplicate, true);
    assert.equal(validated.rows[1]._isDuplicate, false);
    assert.equal(validated.rows[1]._selected, true);
  });

  await runTest('6.8 Category 8 (acts): Algerian tariffs (6.000 DA, ١٥٠٠ دج), invalid/ambiguous tariff flagged & DB duplicate', () => {
    const parsed = VisionExtractionService.parseMultiPageOcrTextToCategoryRows('acts', [
      `Acte | Tarif | Description
Échocardiographie Doppler | 6.000 DA | Cœur complet
Bilan ECG | ١٥٠٠ دج | ECG repos
Suture plaie | 1500 / 2500 DA | Selon taille`,
    ]);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0].price, 6000);
    assert.equal(parsed[1].price, 1500);

    const validated = VisionExtractionService.formatAndValidateRows('acts', parsed);
    assert.equal(validated.rows[0]._isDuplicate, true);
    assert.equal(validated.rows[1]._isDuplicate, false);
    assert.equal(validated.rows[1]._selected, true);
    assert.ok(validated.rows[2]._uncertainFields.includes('price'));
    assert.equal(validated.rows[2]._selected, false);
  });

  await runTest('6.9 Homonym patient resolution requires exact reference; unresolved patient never imports', async () => {
    const homonymRow = VisionExtractionService.formatAndValidateRows('consultations', [
      {
        patientReference: '',
        patientName: 'HOMONYME Karim',
        date: '2026-11-20',
        reason: 'Fièvre',
        diagnosis: 'Syndrome viral',
      },
    ]);
    assert.equal(homonymRow.rows[0]._patientMatchStatus, 'ambiguous');
    assert.ok(homonymRow.rows[0]._uncertainFields.includes('patientName'));
    assert.equal(homonymRow.rows[0]._selected, false);

    const resolvedByRef = VisionExtractionService.formatAndValidateRows('consultations', [
      {
        patientReference: 'PAT-004',
        patientName: 'HOMONYME Karim',
        date: '2026-11-20',
        reason: 'Fièvre',
        diagnosis: 'Syndrome viral',
      },
    ]);
    assert.equal(resolvedByRef.rows[0]._patientMatchStatus, 'matched');
    assert.equal(resolvedByRef.rows[0]._matchedPatientId, 'pat-4');
    assert.equal(resolvedByRef.rows[0]._selected, true);
  });

  // ============================================================================
  // GROUP 7: CRITICAL VISION REPAIR — 3-STAGE PIPELINE, RETRY/ERRORS & MANUAL REVIEW
  // ============================================================================
  console.log('\n--- GROUP 7: Critical Vision Repair — 3-Stage Worker, Diagnostics & Manual Review ---');

  await runTest('7.1 Screenshot 10-column consultations table: full text, empty intermediate cells & date preservation', () => {
    const parsed = VisionExtractionService.parseMultiPageOcrTextToCategoryRows('consultations', [
      `Réf. Patient | Nom Patient | Date | Motif | Diagnostic | Examen clinique | Observations | Traitement | Recommandations | Date de contrôle
PAT-001 | BENALI Amine | 18/11/2026 | Douleurs thoraciques atypiques | Angor stable probable | Auscultation cardiopulmonaire normale, TA 130/80 | ECG à contrôler | Aspirine 100mg + Bisoprolol 5mg | Repos relatif et arrêt tabac | 25/11/2026
PAT-002 | BOUDIAF Sara | 19/11/2026 | Bilan annuel | Bilan satisfaisant | | Patient asymptomatique | | Hydratation suffisante |
 | PATIENT INCONNU | 20/11/2026 | Toux sèche | Bronchite aiguë | Râles bronchiques bilatéraux | | Carbocistéine sirop | |`,
    ]);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0].clinicalExamination, 'Auscultation cardiopulmonaire normale, TA 130/80');
    assert.equal(parsed[0].plannedTreatment, 'Aspirine 100mg + Bisoprolol 5mg');
    assert.equal(parsed[0].followUpDate, '2026-11-25');
    assert.equal(parsed[1].clinicalExamination, '');
    assert.equal(parsed[1].plannedTreatment, '');

    const validated = VisionExtractionService.formatAndValidateRows('consultations', parsed);
    assert.equal(validated.rows[0]._matchedPatientId, 'pat-1');
    assert.equal(validated.rows[0]._manualReviewStatus, 'ai_verified');
    assert.equal(validated.rows[1]._matchedPatientId, 'pat-2');
    assert.equal(validated.rows[2]._patientMatchStatus, 'unresolved');
    assert.equal(validated.rows[2]._manualReviewStatus, 'invalid_for_import');
    assert.equal(validated.rows[2]._selected, false);
  });

  await runTest('7.2 Worker GET /health & true 3-pass Stage A -> B -> C + Stage A non-table early exit', async () => {
    resetRateLimiterForTests();
    const origFetch = globalThis.fetch;

    try {
      // 1. Health endpoint
      const healthRes = await worker.fetch(
        new Request('https://worker.test/health', { method: 'GET' }),
        { GEMINI_API_KEY: 'test-secret-key' }
      );
      assert.equal(healthRes.status, 200);
      const healthJson: any = await healthRes.json();
      assert.equal(healthJson.ok, true);
      assert.equal(healthJson.apiKeyConfigured, true);
      assert.equal(healthJson.capabilities.vision, true);

      // 2. True 3-stage pipeline when separateStageA: true
      let geminiCalls = 0;
      (globalThis as any).fetch = async () => {
        geminiCalls++;
        if (geminiCalls === 1) {
          // Stage A: structure only
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          tableFound: true,
                          detectedCategory: 'acts',
                          categoryMatchesHint: true,
                          categoryAmbiguous: false,
                          candidateCategories: ['acts'],
                          multipleTablesAmbiguous: false,
                          detectedHeaders: ['Acte', 'Tarif (DA)'],
                          columnMappings: [
                            { header: 'Acte', mappedFieldKey: 'name', columnIndex: 0 },
                            { header: 'Tarif (DA)', mappedFieldKey: 'price', columnIndex: 1 },
                          ],
                          tableRegions: [{ page: 1, tableCount: 1, headerSummary: 'Acte | Tarif', dataRowCount: 1 }],
                          tablesPerPage: [{ page: 1, tableCount: 1 }],
                          pageRowCounts: [{ page: 1, dataRows: 1 }],
                          observedDataRowCount: 1,
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (geminiCalls === 2) {
          // Stage B: row extraction
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          rows: [{ name: 'Consultation spécialisée', price: 2500, _sourcePage: 1, _sourceRowNumber: 1 }],
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        // Stage C: independent verification
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        verified: true,
                        observedDataRowCount: 1,
                        pageRowCounts: [{ page: 1, dataRows: 1 }],
                        discrepanciesFound: [],
                        correctionsApplied: [],
                        correctedRows: [{ name: 'Consultation spécialisée', price: 2500, _sourcePage: 1, _sourceRowNumber: 1 }],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      };

      const threeStageRes = await worker.fetch(
        new Request('https://worker.test/vision/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category: 'acts',
            separateStageA: true,
            images: [{ name: 'acts.png', type: 'image/jpg', base64: 'AAAA' }],
          }),
        }),
        { GEMINI_API_KEY: 'test-secret-key' }
      );
      assert.equal(threeStageRes.status, 200);
      assert.equal(geminiCalls, 3);
      const threeJson: any = await threeStageRes.json();
      assert.equal(threeJson.success, true);
      assert.deepEqual(threeJson.stageStates, {
        structureDetected: true,
        dataExtracted: true,
        independentVerificationCompleted: true,
        manualReviewRequired: false,
      });
      assert.equal(threeJson.columnMappings.length, 2);

      // 3. Early exit when Stage A finds no table (should NOT invoke Stage B or Stage C)
      geminiCalls = 0;
      (globalThis as any).fetch = async () => {
        geminiCalls++;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        tableFound: false,
                        noTableReason: 'Photo floue sans tableau médical lisible.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      };

      const noTableRes = await worker.fetch(
        new Request('https://worker.test/vision/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category: 'auto',
            separateStageA: true,
            images: [{ name: 'selfie.png', type: 'image/png', base64: 'AAAA' }],
          }),
        }),
        { GEMINI_API_KEY: 'test-secret-key' }
      );
      assert.equal(noTableRes.status, 200);
      assert.equal(geminiCalls, 1);
      const noTableJson: any = await noTableRes.json();
      assert.equal(noTableJson.tableFound, false);
      assert.deepEqual(noTableJson.stageStates, {
        structureDetected: false,
        dataExtracted: false,
        independentVerificationCompleted: false,
        manualReviewRequired: false,
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await runTest('7.3 Transient retry, exact failure categorization, API key redaction, & OCR cache reuse', async () => {
    VisionExtractionService.clearOcrCache();
    const origFetch = globalThis.fetch;
    const origOcrFn = (VisionExtractionService as any).runLocalOcrExtractionStructured;

    const sampleFile = {
      name: 'table_consultations.png',
      type: 'image/png',
      size: 2048,
      lastModified: 1700000100,
      arrayBuffer: async () => new ArrayBuffer(8),
    } as any as File;

    // 1. Failure classification checks & redaction
    const f404 = VisionExtractionService.classifyVisionFailure(new Error('HTTP 404'), 404, 'NOT_FOUND', 'Endpoint not found');
    assert.equal(f404.category, 'endpoint_not_found');
    assert.equal(f404.retryable, false);

    const f503 = VisionExtractionService.classifyVisionFailure(new Error('HTTP 503'), 503, 'SERVICE_UNAVAILABLE', 'Missing key AIzaSySecret12345');
    assert.equal(f503.category, 'missing_api_key');
    assert.ok(!f503.technicalHint.includes('AIzaSySecret12345'));

    const f429 = VisionExtractionService.classifyVisionFailure(new Error('HTTP 429'), 429);
    assert.equal(f429.category, 'rate_limited');
    const f413 = VisionExtractionService.classifyVisionFailure(new Error('HTTP 413'), 413);
    assert.equal(f413.category, 'payload_too_large');
    const fTimeout = VisionExtractionService.classifyVisionFailure(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    assert.equal(fTimeout.category, 'timeout');

    try {
      // 2. Transient HTTP 503 twice -> HTTP 200 on attempt 3
      let fetchAttempts = 0;
      (globalThis as any).fetch = async () => {
        fetchAttempts++;
        if (fetchAttempts < 3) {
          return new Response(JSON.stringify({ success: false, code: 'SERVICE_UNAVAILABLE', error: 'Temporary outage' }), { status: 503 });
        }
        return new Response(
          JSON.stringify({
            success: true,
            tableFound: true,
            detectedCategory: 'acts',
            detectedHeaders: ['Acte', 'Tarif'],
            observedDataRowCount: 1,
            pageRowCounts: [{ page: 1, dataRows: 1 }],
            rows: [{ name: 'Acte Retried', price: 1800, _sourcePage: 1, _sourceRowNumber: 1 }],
            verificationSummary: {
              verified: true,
              secondPassExecuted: true,
              observedDataRowCount: 1,
              pageRowCounts: [{ page: 1, dataRows: 1 }],
              discrepanciesFound: [],
              correctionsApplied: [],
            },
          }),
          { status: 200 }
        );
      };
      (VisionExtractionService as any).runLocalOcrExtractionStructured = async () => ({
        tableFound: false,
        detectedCategory: 'acts',
        categoryAmbiguous: false,
        candidateCategories: [],
        multipleTablesAmbiguous: false,
        detectedHeaders: [],
        scriptDirection: 'ltr',
        noTableReason: '',
        rows: [],
      });

      const retriedRes = await VisionExtractionService.analyzeImage('acts', [sampleFile]);
      assert.equal(fetchAttempts, 3);
      assert.equal(retriedRes.extractionSource, 'remote_ai');
      assert.equal(retriedRes.rows[0]._manualReviewStatus, 'ai_verified');

      // 3. Non-retryable HTTP 404 falls back to OCR + exposes providerFailure + caches OCR on retry
      VisionExtractionService.clearOcrCache();
      let ocrCallCount = 0;
      let remote404Calls = 0;
      (globalThis as any).fetch = async () => {
        remote404Calls++;
        return new Response(JSON.stringify({ error: 'Endpoint not found.' }), { status: 404 });
      };
      (VisionExtractionService as any).runLocalOcrExtractionStructured = async () => {
        ocrCallCount++;
        return {
          tableFound: true,
          detectedCategory: 'acts',
          categoryAmbiguous: false,
          candidateCategories: ['acts'],
          multipleTablesAmbiguous: false,
          detectedHeaders: ['Acte', 'Tarif'],
          scriptDirection: 'ltr',
          noTableReason: '',
          rows: [{ name: 'Acte OCR', price: '1500 DA', _sourcePage: 1, _sourceRowNumber: 1 }],
          pageRowCounts: [{ page: 1, dataRows: 1 }],
        };
      };

      const firstFallback = await VisionExtractionService.analyzeImage('acts', [sampleFile]);
      assert.equal(remote404Calls, 1); // 404 is not retried automatically
      assert.equal(ocrCallCount, 1);
      assert.equal(firstFallback.extractionSource, 'local_ocr');
      assert.equal(firstFallback.providerFailure?.category, 'endpoint_not_found');
      assert.equal(firstFallback.providerFailure?.httpStatus, 404);
      assert.equal(firstFallback.stageStates?.independentVerificationCompleted, false);
      assert.equal(firstFallback.stageStates?.manualReviewRequired, true);
      assert.equal(firstFallback.rows[0]._manualReviewStatus, 'ocr_only');

      // Second analyzeImage on identical file reuses cached OCR without re-running Tesseract
      const secondFallback = await VisionExtractionService.analyzeImage('acts', [sampleFile]);
      assert.equal(ocrCallCount, 1);
      assert.equal(secondFallback.rows.length, 1);
      assert.equal(secondFallback.rows[0].name, 'Acte OCR');
    } finally {
      globalThis.fetch = origFetch;
      (VisionExtractionService as any).runLocalOcrExtractionStructured = origOcrFn;
      VisionExtractionService.clearOcrCache();
    }
  });

  await runTest('7.4 Image preprocessing pure helpers: safe margin trimming preserves content & region splitter overlaps tall tables', () => {
    // 1. 200x200 image with central content [60..140] and wide white outer margins
    const width = 200;
    const height = 200;
    const gray = new Uint8Array(width * height).fill(255);
    for (let y = 60; y < 140; y++) {
      for (let x = 60; x < 140; x++) {
        gray[y * width + x] = 40;
      }
    }
    const bounds = detectSafeContentBounds(gray, width, height);
    assert.equal(bounds.trimmed, true);
    // Must include generous safety margin around [60..140] so no border/header/row can clip
    assert.ok(bounds.x <= 40);
    assert.ok(bounds.y <= 40);
    assert.ok(bounds.x + bounds.width >= 160);
    assert.ok(bounds.y + bounds.height >= 160);

    // 2. Overlapping vertical regions for a tall 1200x4000 table
    const regions = computeOverlappingRegionBounds(1200, 4000, 1800, 220);
    assert.ok(regions.length >= 3);
    assert.equal(regions[0].y, 0);
    for (let i = 1; i < regions.length; i++) {
      const prevEnd = regions[i - 1].y + regions[i - 1].height;
      assert.ok(regions[i].y < prevEnd, 'Successive regions must overlap cleanly');
    }
    const last = regions[regions.length - 1];
    assert.equal(last.y + last.height, 4000);
  });

  await runTest('7.5 Manual Review workflow: confirm valid row without edit, block invalid/unresolved patient, assign patient, & bulk confirm', () => {
    // Row 1: AI-uncertain diagnosis but non-empty valid fields & matched patient -> can be confirmed directly without changing text
    // Row 2: missing mandatory diagnosis -> MUST stay blocked on both confirmRowAfterReview & bulkConfirmRows
    // Row 3: homonym patient without ref -> MUST stay blocked until manual assignPatientToRow
    const baseValidated = VisionExtractionService.formatAndValidateRows('consultations', [
      {
        _rowId: 'r-1',
        patientReference: 'PAT-001',
        patientName: 'BENALI Amine',
        date: '2026-11-22',
        reason: 'Contrôle tension',
        diagnosis: 'HTA stable',
        _aiUncertainFields: ['diagnosis'],
        _extractionOrigin: 'remote_ai',
        _sourceRowNumber: 1,
      },
      {
        _rowId: 'r-2',
        patientReference: 'PAT-002',
        patientName: 'BOUDIAF Sara',
        date: '2026-11-22',
        reason: 'Douleur abdominale',
        diagnosis: '',
        _extractionOrigin: 'local_ocr',
        _sourceRowNumber: 2,
      },
      {
        _rowId: 'r-3',
        patientReference: '',
        patientName: 'HOMONYME Karim',
        date: '2026-11-22',
        reason: 'Céphalées',
        diagnosis: 'Migraine',
        _extractionOrigin: 'local_ocr',
        _sourceRowNumber: 3,
      },
    ]);

    assert.equal(baseValidated.rows[0]._manualReviewStatus, 'needs_correction');
    assert.equal(baseValidated.rows[0]._selected, false);
    assert.equal(baseValidated.rows[1]._manualReviewStatus, 'invalid_for_import');
    assert.equal(baseValidated.rows[2]._manualReviewStatus, 'invalid_for_import');

    // Confirm Row 1 cleanly WITHOUT altering its text
    const confirm1 = VisionExtractionService.confirmRowAfterReview('consultations', baseValidated.rows, 'r-1');
    assert.equal(confirm1.confirmed, true);
    assert.equal(confirm1.result.rows[0]._manuallyConfirmed, true);
    assert.equal(confirm1.result.rows[0]._manualReviewStatus, 'manually_reviewed');
    assert.equal(confirm1.result.rows[0]._selected, true);

    // Attempt to confirm Row 2 (missing diagnosis) -> blocked
    const confirm2 = VisionExtractionService.confirmRowAfterReview('consultations', confirm1.result.rows, 'r-2');
    assert.equal(confirm2.confirmed, false);
    assert.ok(confirm2.blockingIssues.some((b) => b.fieldKey === 'diagnosis' && b.severity === 'error'));
    assert.equal(confirm2.result.rows[1]._selected, false);

    // Attempt to confirm Row 3 (homonym) -> blocked until explicit patient assignment via searchPatientsForReview
    const confirm3Blocked = VisionExtractionService.confirmRowAfterReview('consultations', confirm2.result.rows, 'r-3');
    assert.equal(confirm3Blocked.confirmed, false);
    assert.ok(confirm3Blocked.blockingIssues.some((b) => b.fieldKey === 'patientName' && b.severity === 'error'));

    const searchMatches = VisionExtractionService.searchPatientsForReview('HOMONYME');
    assert.equal(searchMatches.length, 2);
    const chosenPatient = searchMatches.find((p) => p.reference === 'PAT-004')!;
    const afterAssign = VisionExtractionService.assignPatientToRow('consultations', confirm3Blocked.result.rows, 'r-3', chosenPatient);
    assert.equal(afterAssign.rows[2]._matchedPatientId, 'pat-4');
    assert.equal(afterAssign.rows[2]._patientMatchStatus, 'matched');

    // Now Row 3 can be confirmed, while Row 2 remains blocked in bulkConfirmRows
    const bulkOutcome = VisionExtractionService.bulkConfirmRows('consultations', afterAssign.rows);
    assert.equal(bulkOutcome.confirmedCount, 2); // r-1 + r-3
    assert.equal(bulkOutcome.blockedCount, 1);   // r-2 missing diagnosis
    assert.equal(bulkOutcome.result.rows[1]._selected, false);
    assert.equal(bulkOutcome.result.rows[2]._manualReviewStatus, 'manually_reviewed');
    assert.equal(bulkOutcome.result.rows[2]._selected, true);

    // Regression: emptying a mandatory field on an already confirmed row revokes _manuallyConfirmed
    const brokenAfterConfirm = VisionExtractionService.recalculateRowValidationAndDuplicates(
      'consultations',
      bulkOutcome.result.rows.map((r) => (r._rowId === 'r-3' ? { ...r, diagnosis: '' } : r))
    );
    assert.equal(brokenAfterConfirm.rows[2]._manuallyConfirmed, false);
    assert.equal(brokenAfterConfirm.rows[2]._manualReviewStatus, 'invalid_for_import');
    assert.equal(brokenAfterConfirm.rows[2]._selected, false);
  });

  await runTest('7.6 Quick-create missing patients unblocks unresolved consultation rows (with OCR uncertainties) for bulk confirmation & import', async () => {
    const split1 = VisionExtractionService.splitPatientDisplayName('BENALI Karim');
    assert.deepEqual(split1, { lastName: 'BENALI', firstName: 'Karim' });
    const split2 = VisionExtractionService.splitPatientDisplayName('ait ali Sara');
    assert.deepEqual(split2, { lastName: 'AIT', firstName: 'ali Sara' });

    const origAddPatient = StorageRepository.addPatient;
    const origUpdatePatient = StorageRepository.updatePatient;
    const db = StorageRepository.getDatabase();
    const initialPatientCount = db.patients.length;
    let nextIdSeq = 1;

    (StorageRepository as any).addPatient = async (item: any) => {
      const created: any = {
        id: `pat-created-${nextIdSeq}`,
        reference: `PAT-AUTO-${nextIdSeq}`,
        ...item,
        archived: false,
      };
      nextIdSeq++;
      db.patients.unshift(created);
      return { success: true, data: created };
    };
    (StorageRepository as any).updatePatient = async (id: string, updates: any) => {
      const idx = db.patients.findIndex((p) => p.id === id);
      if (idx === -1) return { success: false, error: 'Patient introuvable.' };
      db.patients[idx] = { ...db.patients[idx], ...updates };
      return { success: true, data: db.patients[idx] };
    };

    try {
      const screenshotRows = [
        {
          _rowId: 'sc-1',
          patientReference: 'PAT-901',
          patientName: 'BENALI Karim',
          date: '05/10/2025',
          reason: 'Contrôle tensionnel',
          diagnosis: 'HTA équilibrée',
          _extractionOrigin: 'local_ocr',
          _sourcePage: 1,
          _sourceRowNumber: 1,
        },
        {
          _rowId: 'sc-2',
          patientReference: 'PAT-902',
          patientName: 'MANSOURI Amina',
          date: '05/10/2025',
          reason: 'Touxet fievre',
          diagnosis: 'Bronchiteaiguë',
          _ocrUncertainFields: ['reason'],
          _extractionOrigin: 'local_ocr',
          _sourcePage: 1,
          _sourceRowNumber: 2,
        },
        {
          _rowId: 'sc-3',
          patientReference: 'PAT-903',
          patientName: 'KHELIFI Yacine',
          date: '05/11/2025',
          reason: 'Bilan glycémique',
          diagnosis: 'Diabète type 2',
          _ocrUncertainFields: ['date'],
          _extractionOrigin: 'local_ocr',
          _sourcePage: 1,
          _sourceRowNumber: 3,
        },
        {
          _rowId: 'sc-4',
          patientReference: 'PAT-904',
          patientName: 'BOUZID Meriem',
          date: '05/12/2025',
          reason: 'Douleur épigastrique',
          diagnosis: 'Gastrite aiguë',
          _ocrUncertainFields: ['diagnosis'],
          _extractionOrigin: 'local_ocr',
          _sourcePage: 1,
          _sourceRowNumber: 4,
        },
      ];

      // Before creating patients: all 4 are unresolved and blocked as invalid_for_import
      const initial = VisionExtractionService.formatAndValidateRows('consultations', screenshotRows);
      assert.equal(initial.rows.length, 4);
      for (const r of initial.rows) {
        assert.equal(r._patientMatchStatus, 'unresolved');
        assert.equal(r._manualReviewStatus, 'invalid_for_import');
        assert.equal(r._selected, false);
      }

      // User creates the 4 missing patients via Quick Create Missing Patients modal
      const creationEntries = initial.rows.map((r, i) => {
        const split = VisionExtractionService.splitPatientDisplayName(String(r.patientName));
        return {
          lastName: split.lastName,
          firstName: split.firstName,
          gender: (i % 2 === 1 ? 'F' : 'M') as 'M' | 'F',
          preferredReference: String(r.patientReference || ''),
          rowIds: [r._rowId],
        };
      });

      const createOutcome = await VisionExtractionService.createAndAssignPatients(
        'consultations',
        initial.rows,
        creationEntries
      );
      assert.equal(createOutcome.errors.length, 0);
      assert.equal(createOutcome.createdPatients.length, 4);
      assert.deepEqual(
        createOutcome.createdPatients.map((p) => p.reference),
        ['PAT-901', 'PAT-902', 'PAT-903', 'PAT-904']
      );

      // After creating patients:
      // - Row 1 has no OCR uncertainty and matched patient -> ocr_only, selectable
      // - Rows 2..4 still have _ocrUncertainFields so they move from 'invalid_for_import' to 'needs_correction'
      assert.equal(createOutcome.result.rows[0]._patientMatchStatus, 'matched');
      assert.equal(createOutcome.result.rows[0]._manualReviewStatus, 'ocr_only');
      assert.equal(createOutcome.result.rows[1]._manualReviewStatus, 'needs_correction');
      assert.equal(createOutcome.result.rows[2]._manualReviewStatus, 'needs_correction');
      assert.equal(createOutcome.result.rows[3]._manualReviewStatus, 'needs_correction');

      // User reviews/fixes OCR typos or clicks "Confirmer les lignes valides"
      const bulkOutcome = VisionExtractionService.bulkConfirmRows('consultations', createOutcome.result.rows);
      assert.equal(bulkOutcome.confirmedCount, 4);
      assert.equal(bulkOutcome.blockedCount, 0);
      for (const r of bulkOutcome.result.rows) {
        assert.equal(r._manualReviewStatus, 'manually_reviewed');
        assert.equal(r._selected, true);
      }

      // Finally import into StorageRepository
      const importOutcome = await VisionExtractionService.importApprovedRecords('consultations', bulkOutcome.result.rows);
      assert.equal(importOutcome.importedCount, 4);
      assert.equal(importOutcome.errors.length, 0);
    } finally {
      (StorageRepository as any).addPatient = origAddPatient;
      (StorageRepository as any).updatePatient = origUpdatePatient;
      db.patients.splice(0, db.patients.length - initialPatientCount);
    }
  });

  console.log('\n================================================================================');
  console.log(`📊 TEST SUMMARY: ${passed} passed, ${failed} failed (total ${passed + failed})`);
  console.log('================================================================================');
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal test suite failure:', err);
  process.exit(1);
});
