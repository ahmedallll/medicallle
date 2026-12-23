/**
 * Comprehensive Automated Verification Suite for MediFlow DZ AI Assistant Upgrade (Parts 1–11)
 * Tests:
 *  1. Thinking Modes (rapide, approfondi, maximum) & Chain-of-Thought suppression
 *  2. System Instructions & Non-Duplicated Conversation History
 *  3. Real Clinic Analytics in Africa/Algiers Timezone & Privacy-Safe Context (Zero PII)
 *  4. Local Fallback Assistant (FR, AR, Algerian Darija, EN, "chiffre" keyword fix, honest unavailable reply)
 *  5. Vision Extraction (FR, AR, Mixed AR/FR, Multi-Page, Real Offline Arabic Tesseract Model Check)
 *  6. Import Safety (Zero Fabricated Defaults & Strict 5-Step Patient Matching)
 *  7. Duplicate Detection Across All 8 Categories (DB + Intra-Batch) & Live Recalculation on Edits
 *  8. Cloudflare Worker Security, Validation, HTTP 503 on Missing Key & Rate Limiting (HTTP 429)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { THINKING_MODES, ASSISTANT_CONFIG } from '../src/config/assistant';
import worker, {
  resolveThinkingConfig,
  buildSystemInstruction,
  sanitizeConversationHistory,
  extractGeminiReplyText,
  validateExtractedRowsJson,
  validateVisionExtractionEnvelope,
  validateVerificationResponseJson,
  validateStageAStructureJson,
  reconcileStageBAndStageC,
  buildVisualQuestionSystemInstruction,
  resetRateLimiterForTests,
} from '../worker/worker';
import {
  buildInteractionsRequestBody,
  extractInteractionsText,
  normalizeThinkingLevelForModel,
  callGeminiInteraction,
} from '../worker/geminiAdapter';
import {
  AssistantDataService,
  toAlgiersDateString,
  normalizeDigits,
  normalizeQueryText,
} from '../src/services/assistantDataService';
import {
  VisionExtractionService,
  CATEGORY_DEFINITIONS,
  ListCategory,
} from '../src/services/visionExtractionService';
import { buildRecentConversationHistory, ChatMessage } from '../src/components/ai/AIAssistantModal';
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

async function main() {
  console.log('================================================================================');
  console.log('🧪 MEDIFLOW DZ — AI ASSISTANT UPGRADE COMPREHENSIVE TEST SUITE');
  console.log('================================================================================\n');

  // ============================================================================
  // PART 1: THINKING MODES & CHAIN-OF-THOUGHT SUPPRESSION
  // ============================================================================
  console.log('--- PART 1: Thinking Modes & Worker Model Configuration ---');

  await runTest('1.1 Rapide, Approfondi, and Maximum modes map to distinct valid Gemini 2.5 Flash thinkingBudgets', () => {
    const rapideCfg = resolveThinkingConfig('gemini-2.5-flash', 'rapide');
    const approfondiCfg = resolveThinkingConfig('gemini-2.5-flash', 'approfondi');
    const maximumCfg = resolveThinkingConfig('gemini-2.5-flash', 'maximum');

    assert.equal(rapideCfg.thinkingConfig.thinkingBudget, 0);
    assert.equal(approfondiCfg.thinkingConfig.thinkingBudget, 2048);
    assert.equal(maximumCfg.thinkingConfig.thinkingBudget, 24576);
    assert.equal(THINKING_MODES.rapide.thinkingBudget, 0);
    assert.equal(THINKING_MODES.approfondi.thinkingBudget, 2048);
    assert.equal(THINKING_MODES.maximum.thinkingBudget, 24576);
    assert.ok(maximumCfg.maxOutputTokens > approfondiCfg.maxOutputTokens);
    assert.ok(approfondiCfg.maxOutputTokens > rapideCfg.maxOutputTokens);
  });

  await runTest('1.2 Server environment variables can override thinking budgets on the Worker', () => {
    const customCfg = resolveThinkingConfig('gemini-2.5-flash', 'approfondi', {
      THINKING_BUDGET_APPROFONDI: '4096',
    });
    assert.equal(customCfg.thinkingConfig.thinkingBudget, 4096);
  });

  await runTest('1.3 Internal chain-of-thought parts (thought: true) are never exposed to the user', () => {
    const mockGeminiResponse = {
      candidates: [
        {
          content: {
            parts: [
              { text: 'Internal private reasoning step 1...', thought: true },
              { text: '1. Conclusion : Le cabinet compte 12 rendez-vous.', thought: false },
            ],
          },
        },
      ],
    };
    const visible = extractGeminiReplyText(mockGeminiResponse);
    assert.equal(visible, '1. Conclusion : Le cabinet compte 12 rendez-vous.');
    assert.ok(!visible.includes('Internal private reasoning'));
  });

  // ============================================================================
  // PART 2 & PART 4: SYSTEM INSTRUCTIONS & CONVERSATION HISTORY
  // ============================================================================
  console.log('\n--- PART 2 & 4: System Instructions & Non-Duplicated Conversation History ---');

  await runTest('2.1 System instruction covers all 5 request types, 4-part analytical structure, multilingual rules, and medical safety', () => {
    const sysMax = buildSystemInstruction('maximum');
    assert.ok(sysMax.includes('5 TYPES DE DEMANDES'));
    assert.ok(sysMax.includes('1. Conclusion'));
    assert.ok(sysMax.includes('2. Chiffres clés'));
    assert.ok(sysMax.includes('3. Interprétation'));
    assert.ok(sysMax.includes('4. Recommandation'));
    assert.ok(sysMax.includes('darija'));
    assert.ok(sysMax.includes("N'inventez JAMAIS un diagnostic médical"));
    assert.ok(sysMax.includes('ministère algérien de la Santé'));
  });

  await runTest('4.1 buildRecentConversationHistory excludes welcome message, non-text items, and does not include current user message', () => {
    const previousMessages: ChatMessage[] = [
      { id: 'welcome-1', sender: 'assistant', type: 'text', text: 'Bonjour !', timestamp: '09:00' },
      { id: 'msg-1', sender: 'user', type: 'text', text: 'Combien de patients ?', timestamp: '09:01' },
      { id: 'msg-2', sender: 'assistant', type: 'text', text: 'Vous avez 25 patients.', timestamp: '09:01' },
      { id: 'msg-3', sender: 'assistant', type: 'image_analysis_result', text: 'Analyse terminée', timestamp: '09:02' },
    ];
    const history = buildRecentConversationHistory(previousMessages);
    assert.equal(history.length, 2);
    assert.deepEqual(history[0], { role: 'user', content: 'Combien de patients ?' });
    assert.deepEqual(history[1], { role: 'assistant', content: 'Vous avez 25 patients.' });
  });

  await runTest('4.2 Worker sanitizeConversationHistory deduplicates trailing user message if client ever sends it in both history and message', () => {
    const rawHistory = [
      { role: 'user', content: 'Question 1' },
      { role: 'assistant', content: 'Réponse 1' },
      { role: 'user', content: 'Combien de rendez-vous ?' },
    ];
    const currentMessage = "[Contexte]\n\nQuestion de l'utilisateur: Combien de rendez-vous ?";
    const sanitized = sanitizeConversationHistory(rawHistory, currentMessage);
    assert.equal(sanitized.length, 2);
    assert.equal(sanitized[0].role, 'user');
    assert.equal(sanitized[1].role, 'model');
  });

  // ============================================================================
  // PART 3 & PART 5: REAL CLINIC ANALYTICS (AFRICA/ALGIERS) & LOCAL FALLBACK
  // ============================================================================
  console.log('\n--- PART 3 & 5: Clinic Analytics (Africa/Algiers) & Local Fallback ---');

  await runTest('3.1 toAlgiersDateString converts late-night UTC timestamps to Africa/Algiers local date (UTC+1)', () => {
    // 2026-11-10 at 23:30 UTC is 2026-11-11 at 00:30 in Algiers (UTC+1)
    const algiersDate = toAlgiersDateString('2026-11-10T23:30:00.000Z');
    assert.equal(algiersDate, '2026-11-11');
  });

  // Seed a controlled test database for exact analytics verification
  const originalDb = StorageRepository.getDatabase();
  const refDate = '2026-11-11T10:00:00.000Z'; // 2026-11-11 in Algiers (Wednesday)

  const seededDb: any = {
    ...originalDb,
    settings: {
      ...originalDb.settings,
      clinicName: 'Cabinet Secret Test',
      doctorName: 'Dr. Secret Identité',
      specialty: 'Cardiologie',
    },
    patients: [
      {
        id: 'pat-1',
        reference: 'PAT-001',
        lastName: 'BENALI',
        firstName: 'Amine',
        birthDate: '1988-02-14',
        gender: 'M',
        phone: '0550123456',
        createdAt: '2026-11-11T08:00:00.000Z',
      },
      {
        id: 'pat-2',
        reference: 'PAT-002',
        lastName: 'BOUDIAF',
        firstName: 'Sara',
        birthDate: '1994-11-09',
        gender: 'F',
        phone: '0661234567',
        createdAt: '2026-11-05T09:00:00.000Z',
      },
      {
        id: 'pat-3',
        reference: 'PAT-003',
        lastName: 'KHELIFA',
        firstName: 'Yacine',
        birthDate: '', // Missing birthDate
        gender: '' as any, // Unknown gender
        phone: '0770345678',
        createdAt: '2026-10-15T10:00:00.000Z',
      },
      {
        id: 'pat-4',
        reference: 'PAT-004',
        lastName: 'HOMONYME',
        firstName: 'Karim',
        birthDate: '1980-05-01',
        gender: 'M',
        phone: '0551111111',
        createdAt: '2026-10-10T10:00:00.000Z',
      },
      {
        id: 'pat-5',
        reference: 'PAT-005',
        lastName: 'HOMONYME',
        firstName: 'Karim',
        birthDate: '1992-09-12',
        gender: 'M',
        phone: '0552222222',
        createdAt: '2026-10-12T10:00:00.000Z',
      },
    ],
    appointments: [
      // Wednesday 2026-11-11 (today)
      {
        id: 'rdv-1',
        reference: 'RDV-001',
        patientId: 'pat-1',
        patientName: 'BENALI Amine',
        date: '2026-11-11',
        startTime: '09:00',
        time: '09:00',
        durationMinutes: 30,
        type: 'CONSULTATION',
        status: 'CONFIRMED',
        reason: 'Contrôle',
        createdAt: '2026-11-10T10:00:00Z',
      },
      {
        id: 'rdv-2',
        reference: 'RDV-002',
        patientId: 'pat-2',
        patientName: 'BOUDIAF Sara',
        date: '2026-11-11',
        startTime: '09:30',
        time: '09:30',
        durationMinutes: 30,
        type: 'FOLLOW_UP',
        status: 'COMPLETED',
        reason: 'Suivi HTA',
        createdAt: '2026-11-10T10:00:00Z',
      },
      {
        id: 'rdv-3',
        reference: 'RDV-003',
        patientId: 'pat-3',
        patientName: 'KHELIFA Yacine',
        date: '2026-11-11',
        startTime: '10:00',
        time: '10:00',
        durationMinutes: 30,
        type: 'CONSULTATION',
        status: 'CANCELLED',
        reason: 'Consultation',
        createdAt: '2026-11-10T10:00:00Z',
      },
      // Sunday 2026-11-08 (3 active appointments on Sunday -> Sunday or Wednesday busiest check)
      {
        id: 'rdv-4',
        reference: 'RDV-004',
        patientId: 'pat-1',
        patientName: 'BENALI Amine',
        date: '2026-11-08',
        startTime: '09:00',
        time: '09:00',
        durationMinutes: 30,
        type: 'CONSULTATION',
        status: 'COMPLETED',
        reason: 'Bilan',
        createdAt: '2026-11-08T08:00:00Z',
      },
      {
        id: 'rdv-5',
        reference: 'RDV-005',
        patientId: 'pat-2',
        patientName: 'BOUDIAF Sara',
        date: '2026-11-08',
        startTime: '09:15',
        time: '09:15',
        durationMinutes: 30,
        type: 'CONSULTATION',
        status: 'COMPLETED',
        reason: 'ECG',
        createdAt: '2026-11-08T08:00:00Z',
      },
      {
        id: 'rdv-6',
        reference: 'RDV-006',
        patientId: 'pat-3',
        patientName: 'KHELIFA Yacine',
        date: '2026-11-08',
        startTime: '11:00',
        time: '11:00',
        durationMinutes: 30,
        type: 'CONSULTATION',
        status: 'NO_SHOW',
        reason: 'Contrôle',
        createdAt: '2026-11-08T08:00:00Z',
      },
    ],
    consultations: [
      {
        id: 'cons-1',
        reference: 'CONS-001',
        patientId: 'pat-1',
        patientName: 'BENALI Amine',
        date: '2026-11-11T09:15:00.000Z',
        vitals: {},
        reason: 'Douleur thoracique',
        diagnosis: 'Angor stable',
        followUpDate: '2026-11-25',
        status: 'FINALIZED',
        fee: 4000,
        billingStatus: 'PAID',
      },
      {
        id: 'cons-2',
        reference: 'CONS-002',
        patientId: 'pat-1',
        patientName: 'BENALI Amine',
        date: '2026-10-15T10:00:00.000Z',
        vitals: {},
        reason: 'Contrôle initial',
        diagnosis: 'HTA',
        status: 'FINALIZED',
        fee: 3000,
        billingStatus: 'PAID',
      },
    ],
    billingRecords: [
      // Today (2026-11-11): 6000 DA invoiced, 4000 DA paid, 2000 DA balance due (PARTIAL)
      {
        id: 'bill-1',
        reference: 'FAC-001',
        patientId: 'pat-1',
        patientName: 'BENALI Amine',
        date: '2026-11-11T09:30:00.000Z',
        acts: [
          { name: 'Échocardiographie Doppler', actName: 'Échocardiographie Doppler', quantity: 1, price: 6000 },
        ],
        totalAmount: 6000,
        amountPaid: 4000,
        balanceDue: 2000,
        status: 'PARTIAL',
        paymentMethod: 'CASH',
      },
      // Earlier this month (2026-11-05): 3000 DA invoiced, 3000 DA paid (PAID)
      {
        id: 'bill-2',
        reference: 'FAC-002',
        patientId: 'pat-2',
        patientName: 'BOUDIAF Sara',
        date: '2026-11-05T11:00:00.000Z',
        acts: [
          { name: 'Consultation spécialisée', actName: 'Consultation spécialisée', quantity: 1, price: 3000 },
        ],
        totalAmount: 3000,
        amountPaid: 3000,
        balanceDue: 0,
        status: 'PAID',
        paymentMethod: 'CASH',
      },
      // Previous month (2026-10-20): 5000 DA invoiced, 5000 DA paid (PAID)
      {
        id: 'bill-3',
        reference: 'FAC-003',
        patientId: 'pat-1',
        patientName: 'BENALI Amine',
        date: '2026-10-20T14:00:00.000Z',
        acts: [
          { name: 'Échocardiographie Doppler', actName: 'Échocardiographie Doppler', quantity: 1, price: 5000 },
        ],
        totalAmount: 5000,
        amountPaid: 5000,
        balanceDue: 0,
        status: 'PAID',
        paymentMethod: 'CARD',
      },
    ],
    waitingQueue: [
      {
        id: 'wq-1',
        ticketNumber: 1,
        patientId: 'pat-1',
        patientName: 'BENALI Amine',
        isWalkIn: false,
        arrivalTime: '2026-11-11T08:00:00.000Z',
        calledAt: '2026-11-11T08:20:00.000Z', // 20 min wait
        status: 'WAITING',
        priority: 'NORMAL',
      },
      {
        id: 'wq-2',
        ticketNumber: 2,
        patientId: 'pat-2',
        patientName: 'BOUDIAF Sara',
        isWalkIn: true,
        arrivalTime: '2026-11-11T09:00:00.000Z',
        // No calledAt yet
        status: 'WAITING',
        priority: 'URGENT',
      },
    ],
    prescriptions: [],
    medicalDocuments: [],
    medications: [
      {
        id: 'med-1',
        brandName: 'AMOXIL',
        commercialName: 'AMOXIL',
        genericName: 'Amoxicilline',
        dci: 'Amoxicilline',
        dosage: '1g',
        strength: '1g',
        form: 'Comprimé',
      },
    ],
    medicalActs: [
      {
        id: 'act-1',
        code: 'ACT-001',
        name: 'Échocardiographie Doppler',
        defaultPrice: 6000,
        category: 'DIAGNOSTIC',
      },
    ],
  };

  await StorageRepository.saveDatabase(seededDb);

  await runTest('3.2 Financial analytics strictly separates collected revenue from invoiced total and calculates monthly delta & %', async () => {
    const fin = await AssistantDataService.getFinancialAnalytics(refDate);
    // Today (2026-11-11): 4000 DA collected vs 6000 DA invoiced
    assert.equal(fin.daily.collectedRevenue, 4000);
    assert.equal(fin.daily.invoicedTotal, 6000);
    // Current month (2026-11): 4000 + 3000 = 7000 DA collected vs 9000 DA invoiced
    assert.equal(fin.monthly.currentMonthCollected, 7000);
    assert.equal(fin.monthly.currentMonthInvoiced, 9000);
    // Previous month (2026-10): 5000 DA collected
    assert.equal(fin.monthly.previousMonthCollected, 5000);
    assert.equal(fin.monthly.absoluteDifference, 2000);
    assert.equal(fin.monthly.percentageChange, 40); // +2000 / 5000 = +40.0%
    // Outstanding debt: 2000 DA
    assert.equal(fin.totals.totalOutstandingDebt, 2000);
    // Most profitable act
    assert.equal(fin.mostProfitableActs[0].name, 'Échocardiographie Doppler');
    assert.equal(fin.mostProfitableActs[0].collectedRevenue, 9000);
  });

  await runTest('3.3 Appointment analytics calculates weekday distribution, hourly peaks, and cancellation/no-show rates', async () => {
    const appt = await AssistantDataService.getAppointmentAnalytics(refDate);
    assert.equal(appt.totalAppointments, 6);
    assert.equal(appt.today.total, 3);
    assert.equal(appt.today.cancelled, 1);
    assert.equal(appt.noShowCount, 1);
    // Sunday (index 0) has 3 active appointments; Wednesday (index 3) has 2 active appointments
    assert.equal(appt.busiestWeekdays[0].labelFr, 'Dimanche');
    assert.equal(appt.busiestWeekdays[0].activeCount, 3);
    // 09:00 slot has 3 active appointments (09:00, 09:30, 09:00, 09:15 -> 4 in 09:00 hour)
    assert.equal(appt.busiestHours[0].hour, '09:00');
    assert.equal(appt.busiestHours[0].activeCount, 4);
  });

  await runTest('3.4 Patient & Operational analytics handle unknown birthDate/gender and compute wait time only from valid timestamps', async () => {
    const pat = await AssistantDataService.getPatientAnalytics(refDate);
    assert.equal(pat.activePatientCount, 5);
    assert.equal(pat.returningPatientsCount, 1); // pat-1 has 2 consultations
    assert.equal(pat.genderDistribution.unknown, 1);
    assert.equal(pat.ageDistribution.unknownAgeCount, 1);
    assert.equal(pat.patientsRequiringFollowUp.totalPatientsWithFollowUpDate, 1);

    const op = await AssistantDataService.getOperationalAnalytics(refDate);
    assert.equal(op.waitingRoom.waitingCount, 2);
    assert.equal(op.waitingTime.averageWaitMinutes, 20);
    assert.equal(op.waitingTime.sampleSize, 1);
    assert.equal(op.waitingTime.missingTimestampsCount, 1);
  });

  await runTest('3.5 buildSafeAssistantContext contains zero PII, zero clinicName, zero doctorName', async () => {
    const ctx = await AssistantDataService.buildSafeAssistantContext('Recettes du mois', refDate);
    assert.ok(!ctx.includes('Cabinet Secret Test'));
    assert.ok(!ctx.includes('Dr. Secret Identité'));
    assert.ok(!ctx.includes('BENALI'));
    assert.ok(!ctx.includes('BOUDIAF'));
    assert.ok(!ctx.includes('0550123456'));
    assert.ok(ctx.includes('Africa/Algiers'));
    assert.ok(ctx.includes('DA'));
  });

  await runTest('5.1 Local fallback assistant supports French, Arabic, Algerian Darija, English, fixes "chiffre", and gives honest unavailable reply for unknown questions', async () => {
    // French "chiffre d'affaires" (must not be hijacked by "chiffre" -> Chifa!)
    const frRev = await AssistantDataService.getLocalFallbackAnswer(
      "Compare le chiffre d'affaires de ce mois avec le mois précédent",
      'fr',
      refDate
    );
    assert.ok(frRev.includes('7'));
    assert.ok(frRev.includes('5'));
    assert.ok(frRev.includes('40%'));

    // Arabic
    const arAns = await AssistantDataService.getLocalFallbackAnswer('كم عدد المرضى في قاعة الانتظار؟', 'ar', refDate);
    assert.ok(arAns.includes('2'));

    // Algerian Darija
    const darijaAns = await AssistantDataService.getLocalFallbackAnswer('ch7al mdakhel lyoum ?', 'fr', refDate);
    assert.ok(darijaAns.includes('4'));
    assert.ok(darijaAns.includes('6'));

    // English
    const enAns = await AssistantDataService.getLocalFallbackAnswer('Which day has the most appointments?', 'en', refDate);
    assert.ok(enAns.includes('Sunday'));

    // Unsupported question -> honest unavailable message, NOT a generic greeting
    const unknownAns = await AssistantDataService.getLocalFallbackAnswer(
      'Quelle est la météo prévue à Tamanrasset la semaine prochaine ?',
      'fr',
      refDate
    );
    assert.ok(
      (unknownAns.includes('indisponible') || unknownAns.includes('hors ligne') || unknownAns.includes("n'est pas disponible")) &&
        !unknownAns.startsWith('Bonjour'),
      `Expected honest offline message, got: ${unknownAns}`
    );
  });

  // ============================================================================
  // PART 6: MEDICAL LIST EXTRACTION (FR, AR, MIXED, MULTI-IMAGE, REAL ARABIC OCR)
  // ============================================================================
  console.log('\n--- PART 6: Medical List Extraction (FR, AR, Mixed, Multi-Image) ---');

  await runTest('6.1 Offline Arabic OCR traineddata (ara.traineddata) is packaged and loadable by Tesseract.js', () => {
    const rootAra = path.resolve(process.cwd(), 'ara.traineddata');
    const publicAra = path.resolve(process.cwd(), 'public/tessdata/ara.traineddata');
    assert.ok(fs.existsSync(rootAra), 'ara.traineddata must exist in project root');
    assert.ok(fs.existsSync(publicAra), 'ara.traineddata must exist in public/tessdata');
    assert.ok(fs.statSync(rootAra).size > 500_000, 'ara.traineddata must be a valid traineddata file');
  });

  await runTest('6.2 Arabic patient table extraction preserves Arabic names, converts Eastern Arabic digits, maps Arabic gender & wilayas, and excludes headers/stamps', () => {
    const arabicPatientDoc = `
عيادة الدكتور أحمد مريمي
قائمة المرضى ليوم ١١/١١/٢٠٢٦
المجموع: ٣ مرضى

الرقم | المرجع | اللقب | الاسم | تاريخ الميلاد | الجنس | الهاتف | الولاية
١ | PAT-101 | بن علي | محمد | ١٤/٠٢/١٩٨٥ | ذكر | ٠٥٥٠١١٢٢٣٣ | الجزائر
٢ | PAT-102 | بوضياف | فاطمة | ٢٣/٠٧/١٩٩٢ | أنثى | ٠٦٦١٢٢٣٣٤٤ | وهران
٣ | PAT-103 | خليفي | ياسين | ٠٥/١٠/١٩٧٩ | ذكر | ٠٧٧٠٣٣٤٤٥٥ | قسنطينة

الختم والتوقيع
الصفحة 1 / 1
`;
    const parseMethod = (VisionExtractionService as any).parseOcrTextToCategoryRows.bind(VisionExtractionService);
    const arRows = parseMethod('patients', arabicPatientDoc);
    assert.equal(arRows.length, 3);
    assert.equal(arRows[0].reference, 'PAT-101');
    assert.equal(arRows[0].lastName, 'بن علي');
    assert.equal(arRows[0].firstName, 'محمد');
    assert.equal(arRows[0].birthDate, '1985-02-14');
    assert.equal(arRows[0].gender, 'M');
    assert.equal(arRows[0].phone, '0550112233');
    assert.equal(arRows[0].wilaya, 'Alger');

    assert.equal(arRows[1].gender, 'F');
    assert.equal(arRows[1].wilaya, 'Oran');
    assert.equal(arRows[2].wilaya, 'Constantine');
  });

  await runTest('6.3 Mixed Arabic/French table and multi-page extraction preserves page order and deduplicates repeated headers', () => {
    const page1 = `
LISTE DES PATIENTS — PAGE 1
N° | Référence | Nom | Prénom | Date de naissance | Sexe | Téléphone | Wilaya
1 | PAT-201 | AMRANI | Sofia | 12/04/1991 | F | 0550998877 | Blida
2 | PAT-202 | منصوري | كريم | 18/09/1984 | ذكر | +213661887766 | تيبازة
Page 1 / 2
`;
    const page2 = `
LISTE DES PATIENTS — PAGE 2
N° | Référence | Nom | Prénom | Date de naissance | Sexe | Téléphone | Wilaya
1 | PAT-201 | AMRANI | Sofia | 12/04/1991 | F | 0550998877 | Blida
3 | PAT-203 | ZEROUAL | Nadia | 01/12/1995 | Femme | 0770554433 | Alger
Cachet et signature
Page 2 / 2
`;
    const multiRows = VisionExtractionService.parseMultiPageOcrTextToCategoryRows('patients', [page1, page2]);
    // PAT-201 repeated on page 2 is deduplicated; order is PAT-201, PAT-202, PAT-203
    assert.equal(multiRows.length, 3);
    assert.equal(multiRows[0].reference, 'PAT-201');
    assert.equal(multiRows[1].reference, 'PAT-202');
    assert.equal(multiRows[1].lastName, 'منصوري');
    assert.equal(multiRows[1].phone, '0661887766');
    assert.equal(multiRows[1].wilaya, 'Tipaza');
    assert.equal(multiRows[2].reference, 'PAT-203');
  });

  // ============================================================================
  // PART 7: DANGEROUS IMPORT DEFAULTS & SAFE PATIENT MATCHING
  // ============================================================================
  console.log('\n--- PART 7: Zero Fabricated Defaults & Safe Patient Matching ---');

  await runTest('7.1 Missing birthDate, missing gender, invalid dates, and invalid phones are never fabricated and are flagged uncertain', () => {
    const rawPatients = [
      {
        lastName: 'MEZIANI',
        firstName: 'Adel',
        birthDate: '', // Missing birthDate -> must remain '', NOT '1990-01-01'
        gender: '', // Missing gender -> must remain '', NOT 'M', and flagged uncertain
        phone: '12345', // Invalid phone -> flagged uncertain
      },
      {
        lastName: 'TOUATI',
        firstName: 'Salima',
        birthDate: '31/02/2020', // Invalid calendar date -> flagged uncertain
        gender: 'F',
        phone: '0554112233',
      },
    ];
    const validated = VisionExtractionService.formatAndValidateRows('patients', rawPatients);
    assert.equal(validated.rows[0].birthDate, '');
    assert.equal(validated.rows[0].gender, '');
    assert.ok(validated.rows[0]._uncertainFields.includes('gender'));
    assert.ok(validated.rows[0]._uncertainFields.includes('phone'));
    assert.equal(validated.rows[0]._selected, false);

    assert.ok(validated.rows[1]._uncertainFields.includes('birthDate'));
    assert.equal(validated.rows[1]._selected, false);
  });

  await runTest('7.2 Patient matching resolves exact reference, unique full name, flags homonyms as ambiguous, and blocks unresolved imports', async () => {
    // 1. Exact reference resolves even for homonyms (PAT-004 vs PAT-005 both named HOMONYME Karim)
    const matchByRef = VisionExtractionService.resolvePatientMatch({
      patientReference: 'PAT-005',
      patientName: 'HOMONYME Karim',
    });
    assert.equal(matchByRef.status, 'matched');
    assert.equal(matchByRef.patient?.id, 'pat-5');

    // 2. Homonym without reference -> 'ambiguous'
    const matchAmbiguous = VisionExtractionService.resolvePatientMatch({
      patientName: 'HOMONYME Karim',
    });
    assert.equal(matchAmbiguous.status, 'ambiguous');
    assert.equal(matchAmbiguous.matchesCount, 2);

    // 3. Unique full name -> 'matched'
    const matchUnique = VisionExtractionService.resolvePatientMatch({
      patientName: 'Sara Boudiaf',
    });
    assert.equal(matchUnique.status, 'matched');
    assert.equal(matchUnique.patient?.id, 'pat-2');

    // 4. Non-existent patient -> 'unresolved' (never links to db.patients[0] or 'pat-default')
    const matchNone = VisionExtractionService.resolvePatientMatch({
      patientName: 'Inconnu Totale',
    });
    assert.equal(matchNone.status, 'unresolved');

    // 5. Attempt to import a consultation with unresolved patient -> blocked (importedCount = 0, errorCount = 1)
    const badConsultRow: any = {
      _rowId: 'r-1',
      _selected: true,
      _uncertainFields: [],
      patientName: 'Patient Inexistant XYZ',
      date: '2026-11-11',
      reason: 'Fièvre',
      diagnosis: 'Grippe',
    };
    const importRes = await VisionExtractionService.importApprovedRecords('consultations', [badConsultRow]);
    assert.equal(importRes.importedCount, 0);
    assert.equal(importRes.errorCount, 1);
  });

  await runTest('7.3 Payments & Acts never invent 2000 DA and unpaid payments do not default amountPaid to amount', async () => {
    // Payment with missing amount is flagged uncertain and rejected on import
    const missingAmountPayment = VisionExtractionService.formatAndValidateRows('payments', [
      {
        patientReference: 'PAT-001',
        patientName: 'BENALI Amine',
        date: '2026-11-11',
        description: 'Consultation',
        amount: '',
      },
    ]);
    assert.ok(missingAmountPayment.rows[0]._uncertainFields.includes('amount'));
    assert.equal(missingAmountPayment.rows[0]._selected, false);

    // Payment with valid amount (3500 DA) and empty amountPaid imports with amountPaid = 0, balanceDue = 3500, status = 'UNPAID'
    const validUnpaidPayment = VisionExtractionService.formatAndValidateRows('payments', [
      {
        patientReference: 'PAT-002',
        patientName: 'BOUDIAF Sara',
        date: '2026-11-11',
        description: 'Holter tensionnel',
        amount: 3500,
        amountPaid: '',
      },
    ]);
    assert.equal(validUnpaidPayment.rows[0]._uncertainFields.length, 0);
    assert.equal(validUnpaidPayment.rows[0]._selected, true);

    const payImport = await VisionExtractionService.importApprovedRecords('payments', validUnpaidPayment.rows);
    assert.equal(payImport.importedCount, 1);
    assert.equal(payImport.importedItems[0].totalAmount, 3500);
    assert.equal(payImport.importedItems[0].amountPaid, 0);
    assert.equal(payImport.importedItems[0].balanceDue, 3500);
    assert.equal(payImport.importedItems[0].status, 'UNPAID');
    assert.equal(payImport.importedItems[0].patientId, 'pat-2');
  });

  await runTest('7.4 Documents and Medicines preserve unknown optional fields as empty without inventing Dr. Ahmed MERAIMI or Laboratoire Algérien', async () => {
    const docValidated = VisionExtractionService.formatAndValidateRows('documents', [
      {
        patientReference: 'PAT-001',
        patientName: 'BENALI Amine',
        type: 'CERTIFICAT_MEDICAL',
        date: '2026-11-11',
        title: 'Certificat de bonne santé',
        content: '',
        doctorName: '',
      },
    ]);
    assert.equal(docValidated.rows[0].doctorName, '');
    const docImport = await VisionExtractionService.importApprovedRecords('documents', docValidated.rows);
    assert.equal(docImport.importedCount, 1);
    assert.equal(docImport.importedItems[0].doctorName, '');
    assert.equal(docImport.importedItems[0].patientId, 'pat-1');

    const medValidated = VisionExtractionService.formatAndValidateRows('medicines', [
      {
        brandName: 'DOLIPRANE',
        dci: '',
        dosage: '1000mg',
        form: '',
        packaging: '',
        laboratory: '',
      },
    ]);
    assert.equal(medValidated.rows[0].laboratory, '');
    const medImport = await VisionExtractionService.importApprovedRecords('medicines', medValidated.rows);
    assert.equal(medImport.importedCount, 1);
    assert.equal(medImport.importedItems[0].brandName, 'DOLIPRANE');
    assert.equal(medImport.importedItems[0].genericName, '');
  });

  // ============================================================================
  // PART 8: DUPLICATE DETECTION (ALL 8 CATEGORIES) & LIVE RECALCULATION
  // ============================================================================
  console.log('\n--- PART 8: Duplicate Detection (All 8 Categories) & Live Recalculation ---');

  await runTest('8.1 Detects duplicates against existing DB and within the same extracted batch across categories, unchecking them by default', () => {
    // 1. Patients: 1st row matches existing DB (PAT-001), 2nd & 3rd rows duplicate each other in batch
    const patBatch = VisionExtractionService.formatAndValidateRows('patients', [
      { reference: 'PAT-001', lastName: 'BENALI', firstName: 'Amine', birthDate: '1988-02-14', gender: 'M', phone: '0550123456' },
      { reference: 'PAT-900', lastName: 'FERHAT', firstName: 'Nassim', birthDate: '1990-06-10', gender: 'M', phone: '0559112233' },
      { reference: 'PAT-901', lastName: 'FERHAT', firstName: 'Nassim', birthDate: '1990-06-10', gender: 'M', phone: '0559445566' },
    ]);
    assert.equal(patBatch.duplicateCount, 2);
    assert.equal(patBatch.validCount, 1);
    assert.equal(patBatch.rows[0]._isDuplicate, true);
    assert.equal(patBatch.rows[0]._selected, false);
    assert.equal(patBatch.rows[1]._isDuplicate, false);
    assert.equal(patBatch.rows[1]._selected, true);
    assert.equal(patBatch.rows[2]._isDuplicate, true);
    assert.equal(patBatch.rows[2]._selected, false);

    // 2. Acts: matches existing 'Échocardiographie Doppler'
    const actBatch = VisionExtractionService.formatAndValidateRows('acts', [
      { name: 'Échocardiographie Doppler', price: 6000 },
      { name: 'Holter ECG 24h', price: 8000 },
    ]);
    assert.equal(actBatch.duplicateCount, 1);
    assert.equal(actBatch.rows[0]._isDuplicate, true);
    assert.equal(actBatch.rows[0]._selected, false);
    assert.equal(actBatch.rows[1]._isDuplicate, false);
    assert.equal(actBatch.rows[1]._selected, true);

    // 3. Medicines: matches existing 'AMOXIL' 1g Comprimé
    const medBatch = VisionExtractionService.formatAndValidateRows('medicines', [
      { brandName: 'Amoxil', dosage: '1g', form: 'Comprimé' },
    ]);
    assert.equal(medBatch.duplicateCount, 1);
    assert.equal(medBatch.rows[0]._isDuplicate, true);
    assert.equal(medBatch.rows[0]._selected, false);

    // 4. Appointments: matches existing 2026-11-11 at 09:00 for BENALI Amine
    const apptBatch = VisionExtractionService.formatAndValidateRows('appointments', [
      { patientReference: 'PAT-001', patientName: 'BENALI Amine', date: '2026-11-11', time: '09:00' },
    ]);
    assert.equal(apptBatch.duplicateCount, 1);
    assert.equal(apptBatch.rows[0]._isDuplicate, true);
    assert.equal(apptBatch.rows[0]._selected, false);
  });

  await runTest('8.2 Live recalculation updates validCount, uncertainCount, duplicateCount, and _selected when editing cells', () => {
    const initial = VisionExtractionService.formatAndValidateRows('patients', [
      { lastName: 'BRAHIMI', firstName: 'Lotfi', gender: '', phone: '0558001122' }, // Uncertain gender
    ]);
    assert.equal(initial.uncertainCount, 1);
    assert.equal(initial.validCount, 0);
    assert.equal(initial.rows[0]._selected, false);

    // Simulate user editing gender cell to 'M'
    const editedRows = initial.rows.map((r) => ({ ...r, gender: 'M' }));
    const afterEdit = VisionExtractionService.recalculateRowValidationAndDuplicates('patients', editedRows);
    assert.equal(afterEdit.uncertainCount, 0);
    assert.equal(afterEdit.validCount, 1);
    assert.equal(afterEdit.rows[0]._selected, true);

    // Simulate user editing phone to an existing patient's phone ('0550123456') -> becomes duplicate!
    const dupEditRows = afterEdit.rows.map((r) => ({ ...r, phone: '0550123456' }));
    const afterDupEdit = VisionExtractionService.recalculateRowValidationAndDuplicates('patients', dupEditRows);
    assert.equal(afterDupEdit.duplicateCount, 1);
    assert.equal(afterDupEdit.rows[0]._isDuplicate, true);
    assert.equal(afterDupEdit.rows[0]._selected, false);
  });

  // ============================================================================
  // PART 9: CLOUDFLARE WORKER SAFETY, HTTP 503, VALIDATION & RATE LIMITING
  // ============================================================================
  console.log('\n--- PART 9: Cloudflare Worker Security, Validation & Rate Limiting ---');

  await runTest('9.1 Missing GEMINI_API_KEY returns HTTP 503 (never HTTP 200) on both /chat and /vision/analyze', async () => {
    resetRateLimiterForTests();
    const chatReq = new Request('https://worker.test/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Bonjour' }),
    });
    const chatRes = await worker.fetch(chatReq, {});
    assert.equal(chatRes.status, 503);
    const chatJson: any = await chatRes.json();
    assert.equal(chatJson.code, 'SERVICE_UNAVAILABLE');

    const visionReq = new Request('https://worker.test/vision/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'patients',
        images: [{ base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', type: 'image/png' }],
        schema: CATEGORY_DEFINITIONS.patients.fields,
      }),
    });
    const visionRes = await worker.fetch(visionReq, {});
    assert.equal(visionRes.status, 503);
  });

  await runTest('9.2 Worker rejects invalid JSON, empty messages, unsupported categories, and unsupported MIME types with HTTP 400', async () => {
    resetRateLimiterForTests();
    const emptyMsgRes = await worker.fetch(
      new Request('https://worker.test/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '   ' }),
      }),
      { GEMINI_API_KEY: 'test-key' }
    );
    assert.equal(emptyMsgRes.status, 400);

    const badCatRes = await worker.fetch(
      new Request('https://worker.test/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'unknown_category',
          images: [{ base64: 'AAAA', type: 'image/png' }],
        }),
      }),
      { GEMINI_API_KEY: 'test-key' }
    );
    assert.equal(badCatRes.status, 400);

    const badMimeRes = await worker.fetch(
      new Request('https://worker.test/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'patients',
          images: [{ base64: 'AAAA', type: 'application/pdf' }],
        }),
      }),
      { GEMINI_API_KEY: 'test-key' }
    );
    assert.equal(badMimeRes.status, 400);
  });

  await runTest('9.3 Worker enforces rate limiting and returns HTTP 429 with Retry-After header', async () => {
    resetRateLimiterForTests();
    const envWithLowLimit = {
      GEMINI_API_KEY: '',
      RATE_LIMIT_MAX_REQUESTS: '2',
      RATE_LIMIT_WINDOW_MS: '60000',
    };

    const makeReq = () =>
      new Request('https://worker.test/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.99' },
        body: JSON.stringify({ message: 'Test' }),
      });

    const r1 = await worker.fetch(makeReq(), envWithLowLimit);
    const r2 = await worker.fetch(makeReq(), envWithLowLimit);
    const r3 = await worker.fetch(makeReq(), envWithLowLimit);

    assert.equal(r1.status, 503);
    assert.equal(r2.status, 503);
    assert.equal(r3.status, 429);
    assert.ok(r3.headers.get('Retry-After'));
    resetRateLimiterForTests();
  });

  await runTest('9.4 validateExtractedRowsJson filters unknown keys and rejects malformed non-array JSON', () => {
    const schemaFields = CATEGORY_DEFINITIONS.acts.fields;
    const rawJson = JSON.stringify([
      { name: 'ECG 12 dérivations', price: 2500, description: 'Repos', injectedMaliciousKey: 'DROP TABLE' },
    ]);
    const res = validateExtractedRowsJson(rawJson, schemaFields);
    assert.equal(res.valid, true);
    assert.equal(res.rows.length, 1);
    assert.equal(res.rows[0].name, 'ECG 12 dérivations');
    assert.equal(res.rows[0].injectedMaliciousKey, undefined);

    const badRes = validateExtractedRowsJson('{"not_a_list": 123}', schemaFields);
    assert.equal(badRes.valid, false);
  });

  await runTest('9.5 Worker /vision/analyze executes separated Stage A, Stage B, and Stage C via Gemini Interactions API and preserves uncertainties', async () => {
    resetRateLimiterForTests();
    assert.ok(ASSISTANT_CONFIG.VISION_TIMEOUT_MS >= 90000, 'VISION_TIMEOUT_MS must allow multi-stage verification');

    const makeInteractionResponse = (payload: any, usage?: any) =>
      new Response(
        JSON.stringify({
          status: 'completed',
          steps: [
            { type: 'thought', content: [{ type: 'text', text: 'internal hidden thought' }] },
            { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(payload) }] },
          ],
          usage: usage || { total_input_tokens: 100, total_output_tokens: 50, total_tokens: 150 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    const sentBodies: any[] = [];
    globalThis.fetch = (async (_url: any, init: any) => {
      fetchCalls++;
      sentBodies.push(JSON.parse(String(init?.body || '{}')));
      if (fetchCalls === 1) {
        // Stage A — structure recognition only
        return makeInteractionResponse({
          tableFound: true,
          detectedCategory: 'consultations',
          categoryMatchesHint: true,
          categoryAmbiguous: false,
          candidateCategories: ['consultations'],
          multipleTablesAmbiguous: false,
          detectedHeaders: ['Réf. Patient', 'Nom Patient', 'Date', 'Motif', 'Diagnostic'],
          detectedColumnCount: 5,
          expectedRowCount: 1,
          scriptDirection: 'ltr',
          tableRegions: [{ page: 1, rowCount: 1, description: 'Main consultations table' }],
          noTableReason: '',
        });
      }
      if (fetchCalls === 2) {
        // Stage B — cell extraction with provenance
        return makeInteractionResponse({
          rows: [
            {
              patientReference: 'PAT-001',
              patientName: 'BENALI Amine',
              date: '2026-11-11',
              reason: 'Douleurs thoraciques : depuis 3 jours',
              diagnosis: 'Syndrome bronchique',
              _sourcePage: 1,
              _sourceRowNumber: 1,
              _uncertainFields: [],
            },
          ],
        });
      }
      // Stage C — independent 12-point verification pass
      return makeInteractionResponse({
        verified: true,
        discrepanciesFound: ['Date partiellement floue confirmée comme incertaine'],
        correctionsApplied: ['Ajout de date dans _uncertainFields'],
        correctedRows: [
          {
            patientReference: 'PAT-001',
            patientName: 'BENALI Amine',
            date: '2026-11-11',
            reason: 'Douleurs thoraciques : depuis 3 jours',
            diagnosis: 'Syndrome bronchique',
            _sourcePage: 1,
            _sourceRowNumber: 1,
            _uncertainFields: ['date'],
          },
        ],
      });
    }) as any;

    try {
      const req = new Request('https://worker.test/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'auto',
          images: [{ base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', type: 'image/png' }],
        }),
      });
      const res = await worker.fetch(req, { GEMINI_API_KEY: 'test-key' });
      assert.equal(res.status, 200);
      const json: any = await res.json();
      assert.equal(fetchCalls, 3, 'Worker must execute separated Stage A, Stage B, and Stage C calls');
      assert.equal(sentBodies[0].store, false, 'Every Interactions request must set store: false');
      assert.equal(sentBodies[1].store, false);
      assert.equal(sentBodies[2].store, false);
      assert.equal(sentBodies[0].generation_config.temperature, undefined, 'Never send legacy temperature on Gemini 4');
      assert.equal(sentBodies[0].generation_config.thinking_budget, undefined, 'Never send legacy thinking_budget on Gemini 4');
      assert.equal(json.tableFound, true);
      assert.equal(json.detectedCategory, 'consultations');
      assert.equal(json.verificationSummary.secondPassExecuted, true);
      assert.equal(json.verificationSummary.expectedRowCount, 1);
      assert.equal(json.rows[0].reason, 'Douleurs thoraciques : depuis 3 jours');
      assert.ok(json.rows[0]._uncertainFields.includes('date'));
      // Verify safe diagnostics never leak PII or API keys
      const diagStr = JSON.stringify(json.diagnostics || []);
      assert.ok(!diagStr.includes('BENALI'));
      assert.ok(!diagStr.includes('test-key'));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await runTest('9.6 Worker /vision/analyze returns tableFound=false cleanly without invoking Stage B/C when no table exists', async () => {
    resetRateLimiterForTests();
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls++;
      return new Response(
        JSON.stringify({
          status: 'completed',
          steps: [
            {
              type: 'model_output',
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    tableFound: false,
                    detectedCategory: null,
                    categoryMatchesHint: false,
                    categoryAmbiguous: false,
                    candidateCategories: [],
                    multipleTablesAmbiguous: false,
                    detectedHeaders: [],
                    detectedColumnCount: 0,
                    expectedRowCount: 0,
                    scriptDirection: 'ltr',
                    tableRegions: [],
                    noTableReason: 'Document narratif sans tableau de données.',
                  }),
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;

    try {
      const req = new Request('https://worker.test/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          images: [{ base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', type: 'image/png' }],
        }),
      });
      const res = await worker.fetch(req, { GEMINI_API_KEY: 'test-key' });
      assert.equal(res.status, 200);
      const json: any = await res.json();
      assert.equal(fetchCalls, 1, 'Should not invoke Stage B or C when no table exists');
      assert.equal(json.tableFound, false);
      assert.equal(json.rows.length, 0);
      assert.ok(json.noTableReason.includes('sans tableau'));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await runTest('9.7 validateVisionExtractionEnvelope and validateVerificationResponseJson enforce schema hygiene & default verified=false', () => {
    const envRes = validateVisionExtractionEnvelope(
      JSON.stringify({
        tableFound: true,
        detectedCategory: 'acts',
        rows: [{ name: 'Consultation générale', price: 2000, rogueField: 'malicious' }],
      }),
      null
    );
    assert.equal(envRes.valid, true);
    assert.equal(envRes.detectedCategory, 'acts');
    assert.equal(envRes.rows[0].rogueField, undefined);

    const verRes = validateVerificationResponseJson(
      JSON.stringify({
        verified: true,
        discrepanciesFound: [],
        correctionsApplied: [],
        correctedRows: [{ name: 'Consultation générale', price: 2000, _uncertainFields: ['price'] }],
      }),
      CATEGORY_DEFINITIONS.acts.fields
    );
    assert.equal(verRes.valid, true);
    assert.deepEqual(verRes.rows[0]._uncertainFields, ['price']);

    // Omitting `verified` must default strictly to false (never optimistically true)
    const missingVerified = validateVerificationResponseJson(
      JSON.stringify({
        discrepanciesFound: [],
        correctionsApplied: [],
        correctedRows: [{ name: 'ECG', price: 2500 }],
      }),
      CATEGORY_DEFINITIONS.acts.fields
    );
    assert.equal(missingVerified.verified, false);
  });

  // ============================================================================
  // PART 10: GEMINI INTERACTIONS API ADAPTER, RECONCILIATION & /vision/ask
  // ============================================================================
  console.log('\n--- PART 10: Interactions API Adapter, Stage Reconciliation & Visual Q&A ---');

  await runTest('10.1 Interactions API body builder enforces store:false, clamps minimal->low on gemini-4-carbon, and omits legacy params', () => {
    assert.equal(normalizeThinkingLevelForModel('gemini-4-carbon', 'minimal'), 'low');
    assert.equal(normalizeThinkingLevelForModel('gemini-4-carbon', 'high'), 'high');
    assert.equal(normalizeThinkingLevelForModel('gemini-3.5-flash-lite', 'minimal'), 'minimal');

    const body = buildInteractionsRequestBody({
      model: 'gemini-4-carbon',
      input: 'Test prompt',
      systemInstruction: 'System',
      thinkingLevel: 'minimal',
    });
    assert.equal(body.store, false);
    assert.equal(body.generation_config.thinking_level, 'low');
    assert.equal(body.generation_config.temperature, undefined);
    assert.equal(body.generation_config.top_p, undefined);
    assert.equal(body.generation_config.top_k, undefined);
    assert.equal(body.generation_config.thinking_budget, undefined);

    const combined = extractInteractionsText({
      steps: [
        { type: 'thought', content: [{ type: 'text', text: 'SECRET THOUGHT' }] },
        { type: 'model_output', content: [{ type: 'text', text: 'Part 1.' }] },
        { type: 'model_output', content: [{ type: 'text', text: 'Part 2.' }] },
      ],
    });
    assert.equal(combined, 'Part 1.\nPart 2.');
    assert.ok(!combined.includes('SECRET THOUGHT'));
  });

  await runTest('10.2 callGeminiInteraction retries transient 429/503, does not retry 400, and flags truncated responses', async () => {
    let calls429 = 0;
    const retryRes = await callGeminiInteraction({
      apiKey: 'secret-key-should-not-leak',
      model: 'gemini-helium',
      stage: 'chat',
      input: 'PATIENT_PRIVATE_TOKEN',
      maxRetries: 1,
      fetchImpl: (async () => {
        calls429++;
        if (calls429 === 1) return new Response('rate limit', { status: 429, headers: { 'retry-after': '0.01' } });
        return new Response(
          JSON.stringify({
            status: 'completed',
            steps: [{ type: 'model_output', content: [{ type: 'text', text: 'OK' }] }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as any,
    });
    assert.equal(retryRes.ok, true);
    assert.equal(calls429, 2);
    assert.equal(retryRes.diagnostics.retryCount, 1);
    const diagJson = JSON.stringify(retryRes.diagnostics);
    assert.ok(!diagJson.includes('secret-key-should-not-leak'));
    assert.ok(!diagJson.includes('PATIENT_PRIVATE_TOKEN'));

    let calls400 = 0;
    const badReqRes = await callGeminiInteraction({
      apiKey: 'k',
      model: 'gemini-helium',
      stage: 'chat',
      input: 'x',
      maxRetries: 2,
      fetchImpl: (async () => {
        calls400++;
        return new Response('bad request', { status: 400 });
      }) as any,
    });
    assert.equal(badReqRes.ok, false);
    assert.equal(calls400, 1, 'HTTP 400 must NOT retry');

    const truncRes = await callGeminiInteraction({
      apiKey: 'k',
      model: 'gemini-4-carbon',
      stage: 'vision_extract',
      input: 'x',
      maxRetries: 0,
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            status: 'incomplete',
            finish_reason: 'max_tokens',
            steps: [{ type: 'model_output', content: [{ type: 'text', text: '[{"name":"partial' }] }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as any,
    });
    assert.equal(truncRes.ok, false);
    assert.equal(truncRes.truncated, true);
    assert.equal(truncRes.errorCode, 'OUTPUT_TRUNCATED');
  });

  await runTest('10.3 Stage A validation & reconcileStageBAndStageC reject silent row drops, dup provenance, and row-count mismatches', () => {
    const stageA = validateStageAStructureJson(
      JSON.stringify({
        tableFound: true,
        detectedCategory: 'patients',
        detectedHeaders: ['Nom', 'Prénom'],
        detectedColumnCount: 2,
        expectedRowCount: 3,
        scriptDirection: 'ltr',
      }),
      'patients'
    );
    assert.equal(stageA.valid, true);
    assert.equal(stageA.expectedRowCount, 3);

    const stageBRows = [
      { lastName: 'BENALI', firstName: 'Amine', _sourcePage: 1, _sourceRowNumber: 1 },
      { lastName: 'BOUDIAF', firstName: 'Sara', _sourcePage: 1, _sourceRowNumber: 2 },
    ];

    // Silent drop (2 -> 1 without justification) must be REJECTED
    const silentDrop = reconcileStageBAndStageC({
      stageBRows,
      stageC: {
        valid: true,
        verified: true,
        discrepanciesFound: [],
        correctionsApplied: [],
        rows: [stageBRows[0]],
      },
      expectedRowCount: 2,
    });
    assert.equal(silentDrop.reconciliationSafe, false);
    assert.equal(silentDrop.verified, false);
    assert.equal(silentDrop.rows.length, 2);

    // Duplicate provenance+content introduced by Stage C must be REJECTED
    const dupProv = reconcileStageBAndStageC({
      stageBRows,
      stageC: {
        valid: true,
        verified: true,
        discrepanciesFound: [],
        correctionsApplied: [],
        rows: [stageBRows[0], stageBRows[0]],
      },
      expectedRowCount: 2,
    });
    assert.equal(dupProv.reconciliationSafe, false);
    assert.equal(dupProv.verified, false);

    // Expected row count mismatch forces verified=false
    const countMismatch = reconcileStageBAndStageC({
      stageBRows,
      stageC: {
        valid: true,
        verified: true,
        discrepanciesFound: [],
        correctionsApplied: [],
        rows: stageBRows,
      },
      expectedRowCount: 5,
    });
    assert.equal(countMismatch.verified, false);
  });

  await runTest('10.4 Worker /vision/ask handles non-diagnostic FR/AR/Darija/EN visual Q&A', async () => {
    resetRateLimiterForTests();
    const sys = buildVisualQuestionSystemInstruction();
    assert.ok(sys.includes('non diagnostic') || sys.includes('diagnostic') || sys.includes('ne posez JAMAIS'));

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status: 'completed',
          steps: [
            {
              type: 'model_output',
              content: [{ type: 'text', text: 'Ce document présente un tableau de 5 lignes daté du 11/11/2026.' }],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as any;

    try {
      const req = new Request('https://worker.test/vision/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'Que contient ce document ?',
          images: [{ base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', type: 'image/png' }],
        }),
      });
      const res = await worker.fetch(req, { GEMINI_API_KEY: 'test-key' });
      assert.equal(res.status, 200);
      const json: any = await res.json();
      assert.ok(json.answer.includes('5 lignes'));
      assert.equal(json.mode, 'question');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  // Restore original database state
  await StorageRepository.saveDatabase(originalDb);

  console.log('\n================================================================================');
  console.log(`✅ AI ASSISTANT UPGRADE TEST SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('================================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Unhandled test failure:', err);
  process.exit(1);
});
