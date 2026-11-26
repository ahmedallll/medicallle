/**
 * MediFlow DZ — AI Vision Extraction & High-Precision Medical Table Engine
 * Handles image preprocessing, multimodal Stage A/B/C extraction with Cloudflare Worker,
 * auto-category detection, coordinate-based Tesseract OCR table reconstruction (FR + AR + EN),
 * strict field validation, AI/OCR uncertainty union preservation, patient matching,
 * intra-batch & database duplicate detection, and safe transactional import.
 */

import { StorageRepository } from './storage';
import { ASSISTANT_CONFIG } from '../config/assistant';
import type { Patient, DatabaseSchema } from '../types';

export type ListCategory =
  | 'patients'
  | 'consultations'
  | 'appointments'
  | 'prescriptions'
  | 'documents'
  | 'payments'
  | 'medicines'
  | 'acts';

export interface CategorySchemaField {
  key: string;
  labelFr: string;
  labelAr: string;
  type: 'text' | 'date' | 'number' | 'select';
  options?: { value: string; label: string }[];
  required?: boolean;
}

export interface CategoryDefinition {
  id: ListCategory;
  labelFr: string;
  labelAr: string;
  moduleNameFr: string;
  moduleNameAr: string;
  fields: CategorySchemaField[];
}

export const CATEGORY_DEFINITIONS: Record<ListCategory, CategoryDefinition> = {
  patients: {
    id: 'patients',
    labelFr: 'Liste de patients',
    labelAr: 'قائمة المرضى',
    moduleNameFr: 'Patients',
    moduleNameAr: 'المرضى',
    fields: [
      { key: 'reference', labelFr: 'Référence', labelAr: 'المرجع', type: 'text' },
      { key: 'lastName', labelFr: 'Nom', labelAr: 'اللقب', type: 'text', required: true },
      { key: 'firstName', labelFr: 'Prénom', labelAr: 'الاسم', type: 'text', required: true },
      { key: 'birthDate', labelFr: 'Date de naissance', labelAr: 'تاريخ الميلاد', type: 'date' },
      {
        key: 'gender',
        labelFr: 'Sexe',
        labelAr: 'الجنس',
        type: 'select',
        options: [
          { value: 'M', label: 'Homme (M)' },
          { value: 'F', label: 'Femme (F)' },
        ],
        required: true,
      },
      { key: 'phone', labelFr: 'Téléphone', labelAr: 'الهاتف', type: 'text' },
      { key: 'email', labelFr: 'Email', labelAr: 'البريد الإلكتروني', type: 'text' },
      { key: 'address', labelFr: 'Adresse', labelAr: 'العنوان', type: 'text' },
      { key: 'wilaya', labelFr: 'Wilaya', labelAr: 'الولاية', type: 'text' },
    ],
  },
  consultations: {
    id: 'consultations',
    labelFr: 'Liste de consultations',
    labelAr: 'قائمة الاستشارات',
    moduleNameFr: 'Consultations',
    moduleNameAr: 'الاستشارات',
    fields: [
      { key: 'patientReference', labelFr: 'Réf. Patient', labelAr: 'مرجع المريض', type: 'text' },
      { key: 'patientName', labelFr: 'Nom Patient', labelAr: 'اسم المريض', type: 'text', required: true },
      { key: 'date', labelFr: 'Date', labelAr: 'التاريخ', type: 'date', required: true },
      { key: 'reason', labelFr: 'Motif', labelAr: 'السبب', type: 'text', required: true },
      { key: 'diagnosis', labelFr: 'Diagnostic', labelAr: 'التشخيص', type: 'text', required: true },
      { key: 'clinicalExamination', labelFr: 'Examen clinique', labelAr: 'الفحص السريري', type: 'text' },
      { key: 'observations', labelFr: 'Observations', labelAr: 'ملاحظات', type: 'text' },
      { key: 'plannedTreatment', labelFr: 'Traitement', labelAr: 'العلاج', type: 'text' },
      { key: 'recommendations', labelFr: 'Recommandations', labelAr: 'توصيات', type: 'text' },
      { key: 'followUpDate', labelFr: 'Date de contrôle', labelAr: 'تاريخ المتابعة', type: 'date' },
    ],
  },
  appointments: {
    id: 'appointments',
    labelFr: 'Liste de rendez-vous',
    labelAr: 'قائمة المواعيد',
    moduleNameFr: 'Rendez-vous',
    moduleNameAr: 'المواعيد',
    fields: [
      { key: 'patientReference', labelFr: 'Réf. Patient', labelAr: 'مرجع المريض', type: 'text' },
      { key: 'patientName', labelFr: 'Nom Patient', labelAr: 'اسم المريض', type: 'text', required: true },
      { key: 'date', labelFr: 'Date', labelAr: 'التاريخ', type: 'date', required: true },
      { key: 'time', labelFr: 'Heure', labelAr: 'الوقت', type: 'text', required: true },
      { key: 'duration', labelFr: 'Durée (min)', labelAr: 'المدة (د)', type: 'number' },
      { key: 'reason', labelFr: 'Motif', labelAr: 'السبب', type: 'text' },
      { key: 'status', labelFr: 'Statut', labelAr: 'الحالة', type: 'text' },
    ],
  },
  prescriptions: {
    id: 'prescriptions',
    labelFr: "Liste d'ordonnances",
    labelAr: 'قائمة الوصفات الطبية',
    moduleNameFr: 'Ordonnances',
    moduleNameAr: 'الوصفات الطبية',
    fields: [
      { key: 'patientReference', labelFr: 'Réf. Patient', labelAr: 'مرجع المريض', type: 'text' },
      { key: 'patientName', labelFr: 'Patient', labelAr: 'المريض', type: 'text', required: true },
      { key: 'date', labelFr: 'Date', labelAr: 'التاريخ', type: 'date', required: true },
      { key: 'medicationName', labelFr: 'Médicament', labelAr: 'الدواء', type: 'text', required: true },
      { key: 'dci', labelFr: 'DCI', labelAr: 'الاسم العلمي', type: 'text' },
      { key: 'dosage', labelFr: 'Dosage', labelAr: 'الجرعة', type: 'text' },
      { key: 'form', labelFr: 'Forme', labelAr: 'الشكل الصيدلاني', type: 'text' },
      { key: 'quantity', labelFr: 'Quantité', labelAr: 'الكمية', type: 'text' },
      { key: 'posology', labelFr: 'Posologie', labelAr: 'طريقة الاستعمال', type: 'text' },
      { key: 'duration', labelFr: 'Durée', labelAr: 'المدة', type: 'text' },
      { key: 'instructions', labelFr: 'Instructions', labelAr: 'تعليمات', type: 'text' },
    ],
  },
  documents: {
    id: 'documents',
    labelFr: 'Liste de documents médicaux',
    labelAr: 'قائمة الوثائق الطبية',
    moduleNameFr: 'Documents',
    moduleNameAr: 'الوثائق',
    fields: [
      { key: 'patientReference', labelFr: 'Réf. Patient', labelAr: 'مرجع المريض', type: 'text' },
      { key: 'patientName', labelFr: 'Patient', labelAr: 'المريض', type: 'text', required: true },
      { key: 'type', labelFr: 'Type de document', labelAr: 'نوع الوثيقة', type: 'text', required: true },
      { key: 'date', labelFr: 'Date', labelAr: 'التاريخ', type: 'date', required: true },
      { key: 'title', labelFr: 'Titre', labelAr: 'العنوان', type: 'text', required: true },
      { key: 'content', labelFr: 'Contenu', labelAr: 'المحتوى', type: 'text' },
      { key: 'doctorName', labelFr: 'Médecin', labelAr: 'الطبيب', type: 'text' },
    ],
  },
  payments: {
    id: 'payments',
    labelFr: 'Liste de paiements',
    labelAr: 'قائمة المدفوعات',
    moduleNameFr: 'Facturation & Paiements',
    moduleNameAr: 'الفواتير والمدفوعات',
    fields: [
      { key: 'patientReference', labelFr: 'Réf. Patient', labelAr: 'مرجع المريض', type: 'text' },
      { key: 'patientName', labelFr: 'Patient', labelAr: 'المريض', type: 'text', required: true },
      { key: 'date', labelFr: 'Date', labelAr: 'التاريخ', type: 'date', required: true },
      { key: 'description', labelFr: 'Prestation', labelAr: 'البيان', type: 'text', required: true },
      { key: 'amount', labelFr: 'Montant (DA)', labelAr: 'المبلغ', type: 'number', required: true },
      { key: 'amountPaid', labelFr: 'Montant payé (DA)', labelAr: 'المبلغ المدفوع', type: 'number' },
      { key: 'paymentMethod', labelFr: 'Mode de paiement', labelAr: 'طريقة الدفع', type: 'text' },
      { key: 'reference', labelFr: 'Référence', labelAr: 'المرجع', type: 'text' },
    ],
  },
  medicines: {
    id: 'medicines',
    labelFr: 'Liste de médicaments',
    labelAr: 'قائمة الأدوية',
    moduleNameFr: 'Catalogue Médicaments',
    moduleNameAr: 'دليل الأدوية',
    fields: [
      { key: 'brandName', labelFr: 'Nom Commercial', labelAr: 'الاسم التجاري', type: 'text', required: true },
      { key: 'dci', labelFr: 'DCI (Générique)', labelAr: 'الاسم العلمي', type: 'text' },
      { key: 'dosage', labelFr: 'Dosage', labelAr: 'العيار', type: 'text' },
      { key: 'form', labelFr: 'Forme', labelAr: 'الشكل', type: 'text' },
      { key: 'packaging', labelFr: 'Conditionnement', labelAr: 'التعليب', type: 'text' },
      { key: 'laboratory', labelFr: 'Laboratoire', labelAr: 'المخبر', type: 'text' },
      { key: 'registrationNumber', labelFr: 'N° Enregistrement', labelAr: 'رقم التسجيل', type: 'text' },
    ],
  },
  acts: {
    id: 'acts',
    labelFr: "Liste d'actes médicaux et tarifs",
    labelAr: 'قائمة الفحوصات والتعريفات',
    moduleNameFr: 'Actes Médicaux',
    moduleNameAr: 'الأعمال الطبية',
    fields: [
      { key: 'name', labelFr: "Nom de l'acte", labelAr: 'اسم العمل الطبي', type: 'text', required: true },
      { key: 'description', labelFr: 'Description', labelAr: 'الوصف', type: 'text' },
      { key: 'price', labelFr: 'Tarif (DA)', labelAr: 'السعر (دج)', type: 'number', required: true },
    ],
  },
};

export type PatientMatchStatus = 'matched' | 'ambiguous' | 'unresolved';

export interface PatientMatchResolution {
  status: PatientMatchStatus;
  patient?: Patient;
  matchesCount: number;
  reason?: string;
}

export type ExtractionQualityStatus =
  | 'verified_complete'
  | 'verified_partial'
  | 'row_count_mismatch'
  | 'verification_unavailable'
  | 'manual_review_required';

export type ManualReviewStatus =
  | 'ai_verified'
  | 'ocr_only'
  | 'manually_reviewed'
  | 'needs_correction'
  | 'invalid_for_import';

export type VisionFailureCategory =
  | 'endpoint_not_found'
  | 'missing_api_key'
  | 'rate_limited'
  | 'payload_too_large'
  | 'upstream_error'
  | 'invalid_json'
  | 'timeout'
  | 'network_error';

export interface VisionProviderFailure {
  failed: boolean;
  category: VisionFailureCategory;
  httpStatus?: number;
  code?: string;
  stage?: string;
  userMessage: string;
  technicalHint: string;
  retryable: boolean;
}

export interface StageStates {
  structureDetected: boolean;
  dataExtracted: boolean;
  independentVerificationCompleted: boolean;
  manualReviewRequired: boolean;
}

export interface RowBlockingIssue {
  fieldKey: string;
  label: string;
  reason: string;
  severity: 'error' | 'warning';
}

export interface PageRowCount {
  page: number;
  dataRows: number;
}

export interface SourceRowManifestEntry {
  page: number;
  row: number;
}

export interface AmbiguousColumnNote {
  header: string;
  candidateFields: string[];
  reason?: string;
}

export interface OcrCrossCheckSummary {
  executed: boolean;
  ocrRowCount?: number;
  disagreementsCount: number;
  disagreements: string[];
  unavailableReason?: string;
}

export interface VerificationSummary {
  verified: boolean;
  secondPassExecuted: boolean;
  discrepanciesFound: string[];
  correctionsApplied: string[];
  observedDataRowCount?: number | null;
  pageRowCounts?: PageRowCount[];
  sourceRowManifest?: SourceRowManifestEntry[];
  rowCountDiscrepancy?: boolean;
  affectedPages?: number[];
  manualReviewRequired?: boolean;
  processingIncomplete?: boolean;
  unprocessedPages?: number[];
}

export interface ExtractedRecordRow {
  _rowId: string;
  _selected: boolean;
  _uncertainFields: string[];
  _aiUncertainFields?: string[];
  _ocrUncertainFields?: string[];
  _editedFields?: string[];
  _uncertainSnapshot?: Record<string, string>;
  _sourcePage?: number;
  _sourceRowNumber?: number;
  _isDuplicate?: boolean;
  _duplicateReason?: string;
  _patientMatchStatus?: PatientMatchStatus;
  _patientMatchReason?: string;
  _matchedPatientId?: string;
  _manuallyConfirmed?: boolean;
  _manuallyConfirmedAt?: string;
  _manualReviewStatus?: ManualReviewStatus;
  _extractionOrigin?: 'remote_ai' | 'local_ocr';
  [key: string]: any;
}

export interface ExtractionResult {
  category: ListCategory;
  totalDetected: number;
  validCount: number;
  uncertainCount: number;
  duplicateCount: number;
  rows: ExtractedRecordRow[];
  summaryMessage: string;
  tableFound?: boolean;
  noTableReason?: string;
  categoryDetected?: ListCategory | null;
  categoryMatchesHint?: boolean;
  categoryAmbiguous?: boolean;
  candidateCategories?: ListCategory[];
  multipleTablesAmbiguous?: boolean;
  detectedHeaders?: string[];
  verificationSummary?: VerificationSummary;
  stageStates?: StageStates;
  providerFailure?: VisionProviderFailure;
  columnMappings?: Array<{ header: string; mappedFieldKey: string; columnIndex?: number }>;
  tableRegions?: Array<{ page: number; tableCount: number; headerSummary?: string; dataRowCount: number }>;
  extractionSource?: 'remote_ai' | 'local_ocr';
  uploadedPages?: number;
  tablesPerPage?: Array<{ page: number; tableCount: number }>;
  observedDataRowCount?: number | null;
  pageRowCounts?: PageRowCount[];
  sourceRowManifest?: SourceRowManifestEntry[];
  rowCountDiscrepancy?: boolean;
  affectedPages?: number[];
  ambiguousColumns?: AmbiguousColumnNote[];
  extractionQualityStatus?: ExtractionQualityStatus;
  manualReviewRequired?: boolean;
  processingIncomplete?: boolean;
  unprocessedPages?: number[];
  ocrCrossCheck?: OcrCrossCheckSummary;
}

export interface OcrBbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWordInput {
  text: string;
  bbox: OcrBbox;
  confidence: number;
}

export interface OcrPageBlocksInput {
  pageIndex: number;
  words: OcrWordInput[];
  text?: string;
  width?: number;
  height?: number;
}

export interface CategoryDetectionOutcome {
  detectedCategory: ListCategory | null;
  confidence: 'high' | 'medium' | 'low';
  ambiguous: boolean;
  candidateCategories: ListCategory[];
  scores: Record<ListCategory, number>;
  reason?: string;
}

export interface TableReconstructionOutcome {
  tableFound: boolean;
  detectedCategory: ListCategory | null;
  categoryAmbiguous: boolean;
  candidateCategories: ListCategory[];
  multipleTablesAmbiguous: boolean;
  detectedHeaders: string[];
  scriptDirection: 'ltr' | 'rtl' | 'mixed';
  noTableReason: string;
  rows: Record<string, any>[];
  pageRowCounts?: PageRowCount[];
  tablesPerPage?: Array<{ page: number; tableCount: number }>;
  ambiguousColumns?: AmbiguousColumnNote[];
}

const ALL_CATEGORIES: ListCategory[] = [
  'patients',
  'consultations',
  'appointments',
  'prescriptions',
  'documents',
  'payments',
  'medicines',
  'acts',
];

/**
 * Normalize Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits to Western (0-9)
 */
function normalizeArabicDigits(input: string): string {
  if (!input) return '';
  return String(input)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Normalize text for case-insensitive, accent-insensitive comparison while preserving Arabic characters
 */
function normalizeComparisonToken(input: string): string {
  if (!input) return '';
  return normalizeArabicDigits(String(input))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isArabicText(input: string): boolean {
  return /[\u0600-\u06FF]/.test(input);
}

export interface CurrencyParseResult {
  value: number | null;
  valid: boolean;
  ambiguous: boolean;
  normalized: string;
  reason?: string;
}

/**
 * Robust Algerian currency parser supporting:
 * - "1500 DA", "1 500 DA", "1.500 DA", "1 500,50 DA", "1.500,50 DA", "1,500.50 DA", "١٥٠٠ دج"
 * Flags genuinely ambiguous numeric/currency expressions instead of guessing silently.
 */
export function parseAlgerianCurrencyValue(raw: unknown): CurrencyParseResult {
  if (raw === null || raw === undefined) {
    return { value: null, valid: false, ambiguous: false, normalized: '' };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { value: null, valid: false, ambiguous: true, normalized: String(raw), reason: 'Nombre non fini' };
    }
    return { value: raw, valid: true, ambiguous: false, normalized: String(raw) };
  }

  const original = String(raw).trim();
  if (!original) {
    return { value: null, valid: false, ambiguous: false, normalized: '' };
  }

  let s = normalizeArabicDigits(original)
    .replace(/\u00A0|\u202F/g, ' ')
    .replace(/(?:DZD|DA|د\.?\s*ج|دينار(?:\s*جزائري)?)/gi, '')
    .trim();

  if (!s) {
    return { value: null, valid: false, ambiguous: true, normalized: original, reason: 'Devise sans valeur numérique' };
  }

  // Flag ranges, slashes, tildes, approx words, or multiple disconnected numeric tokens
  if (/[\/~≈±]|[a-zA-Z\u0600-\u06FF]/.test(s)) {
    return {
      value: null,
      valid: false,
      ambiguous: true,
      normalized: original,
      reason: `Format monétaire ambigu : "${original}"`,
    };
  }

  // Reject negative or multiple signs
  if (/^-/.test(s) || (s.match(/[-+]/g) || []).length > 0) {
    return {
      value: null,
      valid: false,
      ambiguous: true,
      normalized: original,
      reason: `Signe ou intervalle ambigu dans "${original}"`,
    };
  }

  // Collapse internal spaces ONLY when they separate 3-digit thousand groups (e.g. "1 500" or "12 500,50")
  if (/\s/.test(s)) {
    if (/^\d{1,3}(?: \d{3})+(?:[.,]\d{1,2})?$/.test(s)) {
      s = s.replace(/ /g, '');
    } else {
      return {
        value: null,
        valid: false,
        ambiguous: true,
        normalized: original,
        reason: `Espacement numérique ambigu dans "${original}"`,
      };
    }
  }

  // Plain integer: "1500"
  if (/^\d+$/.test(s)) {
    const num = Number(s);
    return { value: num, valid: Number.isFinite(num), ambiguous: false, normalized: String(num) };
  }

  // Algerian/EU thousands with dots + comma decimal: "1.500,50"
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(s)) {
    const clean = s.replace(/\./g, '').replace(',', '.');
    const num = Number(clean);
    return { value: num, valid: Number.isFinite(num), ambiguous: false, normalized: String(num) };
  }

  // EN/US thousands with commas + dot decimal: "1,500.50"
  if (/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(s)) {
    const clean = s.replace(/,/g, '');
    const num = Number(clean);
    return { value: num, valid: Number.isFinite(num), ambiguous: false, normalized: String(num) };
  }

  // Algerian thousands with dots only: "1.500", "12.000", "1.250.000"
  if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) {
    const clean = s.replace(/\./g, '');
    const num = Number(clean);
    return { value: num, valid: Number.isFinite(num), ambiguous: false, normalized: String(num) };
  }

  // Standard comma decimal with 1 or 2 decimal places: "1500,50" or "1500,5"
  if (/^\d+,\d{1,2}$/.test(s)) {
    const clean = s.replace(',', '.');
    const num = Number(clean);
    return { value: num, valid: Number.isFinite(num), ambiguous: false, normalized: String(num) };
  }

  // Standard dot decimal with 1 or 2 decimal places: "1500.50" or "1500.5"
  if (/^\d+\.\d{1,2}$/.test(s)) {
    const num = Number(s);
    return { value: num, valid: Number.isFinite(num), ambiguous: false, normalized: String(num) };
  }

  // Comma followed by 3 digits (e.g. "1,500") is ambiguous in FR/DZ vs EN locales (1.5 vs 1500)
  return {
    value: null,
    valid: false,
    ambiguous: true,
    normalized: original,
    reason: `Format numérique ambigu : "${original}"`,
  };
}

/**
 * Pure pixel-level enhancement for OCR (adaptive contrast stretching + mild sharpening)
 * designed to boost faint/low-contrast ink while preserving thin grid lines and Arabic dots/diacritics.
 */
export function enhanceImageDataPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): { width: number; height: number; data: Uint8ClampedArray; contrastApplied: boolean } {
  const totalPixels = width * height;
  if (totalPixels === 0 || rgba.length < totalPixels * 4) {
    return { width, height, data: new Uint8ClampedArray(rgba), contrastApplied: false };
  }

  const gray = new Uint8Array(totalPixels);
  const hist = new Uint32Array(256);

  for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
    const lum = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
    gray[i] = lum;
    hist[lum]++;
  }

  // Find 2nd and 98th percentile luminance bounds
  const lowTarget = Math.floor(totalPixels * 0.02);
  const highTarget = Math.floor(totalPixels * 0.98);
  let cumulative = 0;
  let minLum = 0;
  let maxLum = 255;

  for (let v = 0; v < 256; v++) {
    cumulative += hist[v];
    if (cumulative >= lowTarget) {
      minLum = v;
      break;
    }
  }
  cumulative = 0;
  for (let v = 255; v >= 0; v--) {
    cumulative += hist[totalPixels > 0 ? v : 0];
    if (cumulative >= totalPixels - highTarget) {
      maxLum = v;
      break;
    }
  }

  const range = Math.max(1, maxLum - minLum);
  const contrastApplied = range < 200;

  const stretched = new Uint8Array(totalPixels);
  if (contrastApplied) {
    for (let i = 0; i < totalPixels; i++) {
      const norm = ((gray[i] - minLum) * 255) / range;
      stretched[i] = Math.max(0, Math.min(255, Math.round(norm)));
    }
  } else {
    stretched.set(gray);
  }

  // Apply a mild 3x3 unsharp kernel [0,-0.25,0; -0.25,2,-0.25; 0,-0.25,0] so thin borders & ink stay sharp
  const output = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      let val = stretched[idx];
      if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        const up = stretched[(y - 1) * width + x];
        const down = stretched[(y + 1) * width + x];
        const left = stretched[y * width + (x - 1)];
        const right = stretched[y * width + (x + 1)];
        val = Math.max(0, Math.min(255, Math.round(2 * val - 0.25 * (up + down + left + right))));
      }
      const p = idx * 4;
      output[p] = val;
      output[p + 1] = val;
      output[p + 2] = val;
      output[p + 3] = rgba[p + 3];
    }
  }

  return { width, height, data: output, contrastApplied };
}

/**
 * Estimates gentle skew angle (-5..+5 deg) from grayscale projection variance on dark foreground pixels.
 */
export function estimateGentleSkewAngle(gray: Uint8Array, width: number, height: number): number {
  if (width < 40 || height < 40) return 0;
  let bestAngle = 0;
  let bestScore = -1;
  const stepX = Math.max(1, Math.floor(width / 120));
  const stepY = Math.max(1, Math.floor(height / 120));

  for (let deg = -5; deg <= 5; deg += 0.5) {
    const rad = (deg * Math.PI) / 180;
    const sinA = Math.sin(rad);
    const cosA = Math.cos(rad);
    const rowBins = new Float64Array(height);
    const cx = width / 2;
    const cy = height / 2;

    for (let y = 0; y < height; y += stepY) {
      for (let x = 0; x < width; x += stepX) {
        const lum = gray[y * width + x];
        if (lum < 185) {
          const ry = Math.round((x - cx) * sinA + (y - cy) * cosA + cy);
          if (ry >= 0 && ry < height) {
            rowBins[ry] += 255 - lum;
          }
        }
      }
    }

    let variance = 0;
    for (let i = 0; i < height; i++) {
      variance += rowBins[i] * rowBins[i];
    }
    if (variance > bestScore) {
      bestScore = variance;
      bestAngle = deg;
    }
  }

  return Math.abs(bestAngle) >= 1.0 ? bestAngle : 0;
}

/**
 * Detects non-empty content bounding box to safely trim excessive blank outer margins
 * without ever clipping headers, totals, side borders, or bottom rows.
 */
export function detectSafeContentBounds(
  gray: Uint8Array,
  width: number,
  height: number
): { x: number; y: number; width: number; height: number; trimmed: boolean } {
  if (width < 80 || height < 80 || gray.length < width * height) {
    return { x: 0, y: 0, width, height, trimmed: false };
  }

  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  const darkThreshold = 232;
  const step = Math.max(1, Math.floor(Math.min(width, height) / 400));

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (gray[y * width + x] < darkThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    return { x: 0, y: 0, width, height, trimmed: false };
  }

  const padX = Math.max(24, Math.round(width * 0.04));
  const padY = Math.max(24, Math.round(height * 0.04));

  const cropX = Math.max(0, minX - padX);
  const cropY = Math.max(0, minY - padY);
  const cropMaxX = Math.min(width, maxX + padX + step);
  const cropMaxY = Math.min(height, maxY + padY + step);
  const cropW = cropMaxX - cropX;
  const cropH = cropMaxY - cropY;

  // Never trim aggressively if remaining content is suspiciously tiny or savings are negligible
  const areaRatio = (cropW * cropH) / (width * height);
  if (areaRatio < 0.35 || areaRatio > 0.92) {
    return { x: 0, y: 0, width, height, trimmed: false };
  }

  return { x: cropX, y: cropY, width: cropW, height: cropH, trimmed: true };
}

/**
 * Computes overlapping horizontal region bounds for oversized/very tall tables
 * so large multi-row documents preserve small-text sharpness while retaining the full image for verification.
 */
export function computeOverlappingRegionBounds(
  width: number,
  height: number,
  maxBandHeight = 1800,
  overlapPx = 220
): Array<{ y: number; height: number }> {
  if (height <= maxBandHeight || width <= 0) {
    return [{ y: 0, height }];
  }
  const regions: Array<{ y: number; height: number }> = [];
  let cursor = 0;
  while (cursor < height) {
    const bandH = Math.min(maxBandHeight, height - cursor);
    regions.push({ y: cursor, height: bandH });
    if (cursor + bandH >= height) break;
    cursor += Math.max(200, bandH - overlapPx);
  }
  return regions;
}

export class VisionExtractionService {
  private static ocrCache = new Map<string, TableReconstructionOutcome>();

  public static clearOcrCache(): void {
    this.ocrCache.clear();
  }

  private static computeFilesFingerprint(files: File[], categoryHint: ListCategory | 'auto' | null): string {
    const parts = files.map((f) => `${f.name || 'file'}:${f.size || 0}:${(f as any).lastModified || 0}:${f.type || ''}`);
    return `${categoryHint || 'auto'}|${parts.join('|')}`;
  }

  /**
   * Categorizes remote vision failures without leaking sensitive server details or API keys.
   */
  public static classifyVisionFailure(
    err: any,
    httpStatus?: number,
    serverCode?: string,
    serverMessage?: string,
    stage?: string
  ): VisionProviderFailure {
    const safeMsg = typeof serverMessage === 'string'
      ? serverMessage.replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]').slice(0, 260)
      : '';

    if (httpStatus === 404 || serverCode === 'NOT_FOUND') {
      return {
        failed: true,
        category: 'endpoint_not_found',
        httpStatus: 404,
        code: serverCode || 'NOT_FOUND',
        stage,
        userMessage:
          "Le point d'accès distant /vision/analyze n'est pas déployé sur le serveur Worker (HTTP 404). Déployez worker/worker.ts via Wrangler.",
        technicalHint: safeMsg || 'HTTP 404 Endpoint not found on /vision/analyze',
        retryable: false,
      };
    }

    if (httpStatus === 503 || serverCode === 'SERVICE_UNAVAILABLE') {
      return {
        failed: true,
        category: 'missing_api_key',
        httpStatus: 503,
        code: serverCode || 'SERVICE_UNAVAILABLE',
        stage,
        userMessage:
          'Service IA vision indisponible côté serveur (clé API GEMINI_API_KEY manquante ou service en maintenance, HTTP 503).',
        technicalHint: safeMsg || 'HTTP 503 SERVICE_UNAVAILABLE',
        retryable: true,
      };
    }

    if (httpStatus === 429 || serverCode === 'RATE_LIMITED' || serverCode === 'UPSTREAM_RATE_LIMITED') {
      return {
        failed: true,
        category: 'rate_limited',
        httpStatus: 429,
        code: serverCode || 'RATE_LIMITED',
        stage,
        userMessage:
          'Quota du service IA temporairement atteint (HTTP 429). Patientez quelques secondes puis cliquez sur « Réessayer l’analyse IA ».',
        technicalHint: safeMsg || 'HTTP 429 Rate limited',
        retryable: true,
      };
    }

    if (httpStatus === 413 || serverCode === 'PAYLOAD_TOO_LARGE' || serverCode === 'IMAGE_TOO_LARGE') {
      return {
        failed: true,
        category: 'payload_too_large',
        httpStatus: 413,
        code: serverCode || 'PAYLOAD_TOO_LARGE',
        stage,
        userMessage:
          'La taille totale des images dépasse la limite autorisée par le serveur (HTTP 413). Réduisez le nombre de pages par envoi.',
        technicalHint: safeMsg || 'HTTP 413 Payload too large',
        retryable: false,
      };
    }

    if (
      err?.name === 'AbortError' ||
      String(err?.message || '').toLowerCase().includes('timeout') ||
      String(err?.message || '').toLowerCase().includes('aborted')
    ) {
      return {
        failed: true,
        category: 'timeout',
        code: 'TIMEOUT',
        stage,
        userMessage:
          "Délai d'attente dépassé lors de l'analyse visuelle IA. Cliquez sur « Réessayer l'analyse IA ».",
        technicalHint: 'Request aborted after timeout',
        retryable: true,
      };
    }

    if (serverCode === 'INVALID_JSON' || serverCode === 'INVALID_EXTRACTION_OUTPUT' || String(err?.message || '').includes('JSON')) {
      return {
        failed: true,
        category: 'invalid_json',
        httpStatus,
        code: serverCode || 'INVALID_JSON',
        stage,
        userMessage:
          "La réponse renvoyée par le service IA n'était pas exploitable (JSON invalide). Réessayez l'analyse IA.",
        technicalHint: safeMsg || err?.message || 'Invalid JSON response',
        retryable: true,
      };
    }

    if (httpStatus && httpStatus >= 500) {
      return {
        failed: true,
        category: 'upstream_error',
        httpStatus,
        code: serverCode || `HTTP_${httpStatus}`,
        stage,
        userMessage: safeMsg
          ? `Erreur du service IA (${safeMsg}). Cliquez sur « Réessayer l'analyse IA ».`
          : `Erreur temporaire du service IA distant (HTTP ${httpStatus}).`,
        technicalHint: safeMsg || `HTTP ${httpStatus}`,
        retryable: true,
      };
    }

    return {
      failed: true,
      category: 'network_error',
      httpStatus,
      code: serverCode || 'NETWORK_ERROR',
      stage,
      userMessage:
        "Impossible de joindre le service d'analyse IA (erreur réseau ou hors ligne). Vérifiez la connexion Internet puis réessayez.",
      technicalHint: safeMsg || err?.message || 'Network request failed',
      retryable: true,
    };
  }

  /**
   * Reads a file as base64 string (works in both Browser FileReader and Node Buffer environments)
   */
  public static async fileToBase64(file: File | Blob | { arrayBuffer?: () => Promise<ArrayBuffer> }): Promise<string> {
    if (typeof FileReader !== 'undefined' && file instanceof Blob) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = reader.result as string;
          const base64 = res.includes(',') ? res.split(',')[1] : res;
          resolve(base64);
        };
        reader.onerror = (err) => reject(err);
        reader.readAsDataURL(file);
      });
    }
    if (typeof (file as any)?.arrayBuffer === 'function') {
      const ab = await (file as any).arrayBuffer();
      return Buffer.from(ab).toString('base64');
    }
    return '';
  }

  /**
   * Preprocesses an uploaded image in the browser:
   * - Respects EXIF orientation
   * - Preserves original resolution up to 3840px without destructive lossy downscaling
   * - Safely trims empty outer margins without clipping headers/totals/rows
   * - Applies deskew to both AI and OCR images when tilted >= 1 deg
   * - Enhances contrast & small-text readability while keeping table grid lines intact
   * - Splits oversized tall tables into overlapping region crops while retaining the full image
   */
  public static async preprocessImageFile(file: File): Promise<{
    aiBase64: string;
    aiMimeType: string;
    ocrInput: File | HTMLCanvasElement;
    originalWidth?: number;
    originalHeight?: number;
    skewCorrectedDeg?: number;
    marginsTrimmed?: boolean;
    regionCrops?: Array<{ y: number; height: number; base64: string }>;
  }> {
    const rawMime = String(file.type || 'image/png').trim().toLowerCase();
    const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime === 'image/webp' ? 'image/webp' : rawMime === 'image/jpeg' ? 'image/jpeg' : 'image/png';

    const fallback = async () => ({
      aiBase64: await this.fileToBase64(file),
      aiMimeType: normalizedMime,
      ocrInput: file,
    });

    if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
      return fallback();
    }

    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
      if (!bitmap || bitmap.width < 10 || bitmap.height < 10) {
        return fallback();
      }

      const origW = bitmap.width;
      const origH = bitmap.height;

      // Full-resolution canvas (preserve native resolution up to 3840px so small medical cells stay razor-sharp)
      const maxAiDim = 3840;
      const aiScale = Math.min(1, maxAiDim / Math.max(origW, origH));
      const aiW = Math.max(1, Math.round(origW * aiScale));
      const aiH = Math.max(1, Math.round(origH * aiScale));

      const aiCanvas = document.createElement('canvas');
      aiCanvas.width = aiW;
      aiCanvas.height = aiH;
      const aiCtx = aiCanvas.getContext('2d');
      if (!aiCtx) {
        bitmap.close?.();
        return fallback();
      }
      aiCtx.imageSmoothingEnabled = true;
      aiCtx.imageSmoothingQuality = 'high';
      aiCtx.drawImage(bitmap, 0, 0, aiW, aiH);

      // Compute grayscale sample for skew & safe margin bounds
      const aiImgData = aiCtx.getImageData(0, 0, aiW, aiH);
      const aiGray = new Uint8Array(aiW * aiH);
      for (let i = 0, p = 0; i < aiGray.length; i++, p += 4) {
        aiGray[i] = Math.round(0.299 * aiImgData.data[p] + 0.587 * aiImgData.data[p + 1] + 0.114 * aiImgData.data[p + 2]);
      }

      const skewDeg = estimateGentleSkewAngle(aiGray, aiW, aiH);
      let workingCanvas = aiCanvas;
      if (skewDeg !== 0) {
        const deskewCanvas = document.createElement('canvas');
        deskewCanvas.width = aiW;
        deskewCanvas.height = aiH;
        const deskewCtx = deskewCanvas.getContext('2d');
        if (deskewCtx) {
          deskewCtx.fillStyle = '#ffffff';
          deskewCtx.fillRect(0, 0, aiW, aiH);
          deskewCtx.translate(aiW / 2, aiH / 2);
          deskewCtx.rotate((-skewDeg * Math.PI) / 180);
          deskewCtx.drawImage(aiCanvas, -aiW / 2, -aiH / 2);
          workingCanvas = deskewCanvas;
        }
      }

      const safeBounds = detectSafeContentBounds(aiGray, aiW, aiH);
      let finalAiCanvas = workingCanvas;
      if (safeBounds.trimmed && skewDeg === 0) {
        const trimCanvas = document.createElement('canvas');
        trimCanvas.width = safeBounds.width;
        trimCanvas.height = safeBounds.height;
        const trimCtx = trimCanvas.getContext('2d');
        if (trimCtx) {
          trimCtx.drawImage(
            workingCanvas,
            safeBounds.x,
            safeBounds.y,
            safeBounds.width,
            safeBounds.height,
            0,
            0,
            safeBounds.width,
            safeBounds.height
          );
          finalAiCanvas = trimCanvas;
        }
      }

      // Preserve exact uploaded file bytes when already upright, PNG/JPEG/WEBP, under 8 MB, and unmodified!
      let aiBase64 = '';
      if (
        aiScale === 1 &&
        skewDeg === 0 &&
        !safeBounds.trimmed &&
        file.size > 0 &&
        file.size <= 8 * 1024 * 1024 &&
        (normalizedMime === 'image/png' || normalizedMime === 'image/jpeg' || normalizedMime === 'image/webp')
      ) {
        aiBase64 = await this.fileToBase64(file);
      } else {
        const dataUrl = finalAiCanvas.toDataURL(normalizedMime, normalizedMime === 'image/png' ? undefined : 0.96);
        aiBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      }

      // Generate overlapping region crops for oversized/tall tables while preserving the full image
      let regionCrops: Array<{ y: number; height: number; base64: string }> | undefined;
      if (finalAiCanvas.height > 2600 || finalAiCanvas.height / Math.max(1, finalAiCanvas.width) > 2.1) {
        const bounds = computeOverlappingRegionBounds(finalAiCanvas.width, finalAiCanvas.height, 1800, 220);
        if (bounds.length > 1 && bounds.length <= 4) {
          regionCrops = [];
          for (const b of bounds) {
            const tileCanvas = document.createElement('canvas');
            tileCanvas.width = finalAiCanvas.width;
            tileCanvas.height = b.height;
            const tileCtx = tileCanvas.getContext('2d');
            if (tileCtx) {
              tileCtx.drawImage(
                finalAiCanvas,
                0,
                b.y,
                finalAiCanvas.width,
                b.height,
                0,
                0,
                finalAiCanvas.width,
                b.height
              );
              const tUrl = tileCanvas.toDataURL(normalizedMime, normalizedMime === 'image/png' ? undefined : 0.95);
              regionCrops.push({
                y: b.y,
                height: b.height,
                base64: tUrl.includes(',') ? tUrl.split(',')[1] : tUrl,
              });
            }
          }
        }
      }

      // Prepare OCR-enhanced canvas (upscale low-res images to >= 1500px width, contrast + unsharp + deskew)
      const ocrScale =
        finalAiCanvas.width < 1200
          ? Math.min(2.2, 1500 / finalAiCanvas.width)
          : Math.min(1.5, 2400 / finalAiCanvas.width);
      const ocrW = Math.max(1, Math.round(finalAiCanvas.width * ocrScale));
      const ocrH = Math.max(1, Math.round(finalAiCanvas.height * ocrScale));

      const ocrCanvas = document.createElement('canvas');
      ocrCanvas.width = ocrW;
      ocrCanvas.height = ocrH;
      const ocrCtx = ocrCanvas.getContext('2d');
      if (ocrCtx) {
        ocrCtx.imageSmoothingEnabled = true;
        ocrCtx.imageSmoothingQuality = 'high';
        ocrCtx.drawImage(finalAiCanvas, 0, 0, ocrW, ocrH);

        const imgData = ocrCtx.getImageData(0, 0, ocrW, ocrH);
        const enhanced = enhanceImageDataPixels(imgData.data, ocrW, ocrH);
        imgData.data.set(enhanced.data);
        ocrCtx.putImageData(imgData, 0, 0);
        bitmap.close?.();
        return {
          aiBase64,
          aiMimeType: normalizedMime,
          ocrInput: ocrCanvas,
          originalWidth: origW,
          originalHeight: origH,
          skewCorrectedDeg: skewDeg,
          marginsTrimmed: safeBounds.trimmed,
          regionCrops,
        };
      }

      bitmap.close?.();
      return {
        aiBase64,
        aiMimeType: normalizedMime,
        ocrInput: file,
        originalWidth: origW,
        originalHeight: origH,
        skewCorrectedDeg: skewDeg,
        marginsTrimmed: safeBounds.trimmed,
        regionCrops,
      };
    } catch {
      return fallback();
    }
  }

  /**
   * Main entrypoint to analyze one or multiple images.
   * Sends images to the multimodal Cloudflare Worker (independent Stage A -> B -> C);
   * uses controlled retries on transient failures, classifies exact failure reasons,
   * caches OCR results per image fingerprint to prevent redundant re-OCR on retry,
   * and falls back cleanly to clearly labeled local OCR when remote AI fails.
   */
  private static isAr(): boolean {
    try {
      return StorageRepository.getSettings()?.language === 'ar';
    } catch {
      return false;
    }
  }

  public static async analyzeImage(
    categoryInput: ListCategory | 'auto' | null | undefined,
    files: File[],
    userMessage?: string
  ): Promise<ExtractionResult> {
    const isAr = this.isAr();
    if (!files || files.length === 0) {
      throw new Error(isAr ? 'لم يتم تقديم أي صورة للتحليل.' : "Aucune image n'a été fournie pour l'analyse.");
    }

    const explicitCategory: ListCategory | null =
      categoryInput && categoryInput !== 'auto' ? categoryInput : null;

    if (explicitCategory && !CATEGORY_DEFINITIONS[explicitCategory]) {
      throw new Error(isAr ? `فئة غير معروفة: ${explicitCategory}` : `Catégorie non reconnue: ${explicitCategory}`);
    }

    // Preprocess all files cleanly (preserving resolution, orientation, margins, deskew)
    const preprocessed = await Promise.all(files.map((f) => this.preprocessImageFile(f)));

    const imagesData = preprocessed.map((item, idx) => ({
      name: files[idx].name,
      type: item.aiMimeType || 'image/png',
      size: files[idx].size,
      base64: item.aiBase64,
    }));

    const filesFingerprint = this.computeFilesFingerprint(files, categoryInput || 'auto');

    // Helper: run or reuse cached structured local OCR
    const runOrReuseLocalOcr = async (
      ocrCategory: ListCategory | 'auto',
      ocrInputs: Array<File | HTMLCanvasElement>
    ): Promise<TableReconstructionOutcome> => {
      const cacheKey = `${ocrCategory}|${filesFingerprint}`;
      const cached = this.ocrCache.get(cacheKey);
      if (cached) {
        return {
          ...cached,
          rows: cached.rows.map((r) => ({ ...r })),
        };
      }
      const outcome = await this.runLocalOcrExtractionStructured(ocrCategory, ocrInputs);
      this.ocrCache.set(cacheKey, outcome);
      return {
        ...outcome,
        rows: outcome.rows.map((r) => ({ ...r })),
      };
    };

    // 1. Attempt dedicated multi-stage vision endpoint on Cloudflare Worker
    let remoteFailure: VisionProviderFailure | undefined;

    try {
      const endpoint = ASSISTANT_CONFIG.VISION_ENDPOINT || '/vision/analyze';
      const maxBatchPages = Math.min(4, ASSISTANT_CONFIG.MAX_IMAGES_COUNT || 10);
      const chunks: Array<{ startIdx: number; imgs: typeof imagesData }> = [];
      for (let i = 0; i < imagesData.length; i += maxBatchPages) {
        chunks.push({ startIdx: i, imgs: imagesData.slice(i, i + maxBatchPages) });
      }

      let resolvedCategory: ListCategory | null = explicitCategory;
      let firstEnvelopeData: any = null;
      const mergedRemoteRows: any[] = [];
      const mergedHeaders = new Set<string>();
      const mergedPageRowCounts: PageRowCount[] = [];
      const mergedTablesPerPage: Array<{ page: number; tableCount: number }> = [];
      const mergedColumnMappings: Array<{ header: string; mappedFieldKey: string; columnIndex?: number }> = [];
      const mergedTableRegions: Array<{ page: number; tableCount: number; headerSummary?: string; dataRowCount: number }> = [];
      const mergedManifest: SourceRowManifestEntry[] = [];
      const mergedDiscrepancies: string[] = [];
      const mergedCorrections: string[] = [];
      const mergedAmbiguousCols: AmbiguousColumnNote[] = [];
      const mergedAffectedPages = new Set<number>();
      const clientUnprocessedPages: number[] = [];
      let totalObservedDataRowCount = 0;
      let anyObservedCount = false;
      let allSecondPassExecuted = true;
      let anySecondPassExecuted = false;
      let allVerified = true;
      let anyRowCountDiscrepancy = false;

      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

      const fetchChunkWithRetry = async (chunk: { startIdx: number; imgs: typeof imagesData }) => {
        const isTransientStatus = (status: number) => status === 429 || status === 502 || status === 503 || status === 504;
        const maxAttempts = chunks.length === 1 ? 3 : 2;
        let lastErr: any = null;
        let lastStatus: number | undefined;
        let lastBody: any = null;

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          const controller = new AbortController();
          const timeoutMs = ASSISTANT_CONFIG.VISION_TIMEOUT_MS || 120000;
          const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

          try {
            const response = await fetch(endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                category: resolvedCategory || 'auto',
                images: chunk.imgs,
                schema: resolvedCategory ? CATEGORY_DEFINITIONS[resolvedCategory].fields : undefined,
                userMessage: userMessage || '',
                pageOffset: chunk.startIdx,
                separateStageA: true,
              }),
              signal: controller.signal,
            }).finally(() => clearTimeout(timeoutId));

            lastStatus = response.status;
            if (response.ok) {
              const jsonData = await response.json().catch(() => null);
              if (!jsonData || !jsonData.success) {
                lastErr = new Error('Invalid JSON response from vision worker');
                lastBody = jsonData;
                if (attempt < maxAttempts) {
                  await sleep(400 * attempt);
                  continue;
                }
                return { ok: false as const, status: response.status, data: jsonData, err: lastErr };
              }
              return { ok: true as const, status: response.status, data: jsonData };
            }

            lastBody = await response.json().catch(() => null);
            lastErr = new Error(lastBody?.error || `HTTP ${response.status}`);

            // Retry ONLY on transient statuses (429/502/503/504), never on 404/400/413/500 deterministic responses
            if (isTransientStatus(response.status) && attempt < maxAttempts) {
              await sleep(450 * attempt);
              continue;
            }
            return { ok: false as const, status: response.status, data: lastBody, err: lastErr };
          } catch (err: any) {
            lastErr = err;
            lastStatus = undefined;
            if (attempt < maxAttempts) {
              await sleep(450 * attempt);
              continue;
            }
            return { ok: false as const, status: undefined, data: null, err };
          }
        }
        return { ok: false as const, status: lastStatus, data: lastBody, err: lastErr };
      };

      for (const chunk of chunks) {
        const attemptOutcome = await fetchChunkWithRetry(chunk);

        if (!attemptOutcome.ok) {
          remoteFailure = this.classifyVisionFailure(
            attemptOutcome.err,
            attemptOutcome.status,
            attemptOutcome.data?.code,
            attemptOutcome.data?.error,
            attemptOutcome.data?.stage
          );
          if (chunks.length === 1) {
            throw attemptOutcome.err || new Error(remoteFailure.userMessage);
          }
          for (let p = 0; p < chunk.imgs.length; p++) {
            clientUnprocessedPages.push(chunk.startIdx + p + 1);
            mergedAffectedPages.add(chunk.startIdx + p + 1);
          }
          allVerified = false;
          mergedDiscrepancies.push(
            `Lot de pages ${chunk.startIdx + 1}–${chunk.startIdx + chunk.imgs.length} non traité (${
              attemptOutcome.status ? `HTTP ${attemptOutcome.status}` : remoteFailure.code || 'erreur réseau'
            }).`
          );
          continue;
        }

        const data = attemptOutcome.data;
        if (!firstEnvelopeData) firstEnvelopeData = data;

        // Single-batch early exits: no table or unresolved ambiguity
        if (chunks.length === 1 && data.tableFound === false) {
          const targetCat = explicitCategory || data.detectedCategory || 'patients';
          return {
            category: targetCat,
            totalDetected: 0,
            validCount: 0,
            uncertainCount: 0,
            duplicateCount: 0,
            rows: [],
            tableFound: false,
            noTableReason:
              data.noTableReason ||
              (isAr
                ? 'لم يتم العثور على أي جدول طبي منظم في هذه الصورة.'
                : "Aucun tableau médical structuré n'a été détecté dans cette image."),
            categoryDetected: data.detectedCategory || null,
            candidateCategories: data.candidateCategories || [],
            detectedHeaders: data.detectedHeaders || [],
            stageStates: data.stageStates || {
              structureDetected: false,
              dataExtracted: false,
              independentVerificationCompleted: false,
              manualReviewRequired: false,
            },
            verificationSummary: data.verificationSummary,
            extractionSource: 'remote_ai',
            uploadedPages: files.length,
            observedDataRowCount: 0,
            extractionQualityStatus: 'manual_review_required',
            manualReviewRequired: false,
            summaryMessage:
              data.noTableReason ||
              (isAr
                ? 'لم يتم اكتشاف أي جدول طبي منظم في الصور المقدمة. لم يتم استيراد أي بيانات.'
                : "Aucun tableau médical structuré n'a été détecté sur les images fournies. Aucune donnée n'a été importée."),
          };
        }

        if (
          chunks.length === 1 &&
          (data.multipleTablesAmbiguous ||
            (data.categoryAmbiguous && (!Array.isArray(data.rows) || data.rows.length === 0)))
        ) {
          const targetCat = explicitCategory || data.detectedCategory || 'patients';
          return {
            category: targetCat,
            totalDetected: 0,
            validCount: 0,
            uncertainCount: 0,
            duplicateCount: 0,
            rows: [],
            tableFound: true,
            noTableReason:
              data.noTableReason ||
              (isAr
                ? 'تحتوي الوثيقة على التباس في الفئة أو عدة جداول مختلفة.'
                : 'Le document présente une ambiguïté de catégorie ou plusieurs tableaux distincts.'),
            categoryDetected: data.detectedCategory || null,
            categoryAmbiguous: Boolean(data.categoryAmbiguous),
            multipleTablesAmbiguous: Boolean(data.multipleTablesAmbiguous),
            candidateCategories: data.candidateCategories || [],
            detectedHeaders: data.detectedHeaders || [],
            stageStates: data.stageStates || {
              structureDetected: true,
              dataExtracted: false,
              independentVerificationCompleted: false,
              manualReviewRequired: true,
            },
            verificationSummary: data.verificationSummary,
            extractionSource: 'remote_ai',
            uploadedPages: files.length,
            ambiguousColumns: data.ambiguousColumns || [],
            extractionQualityStatus: 'manual_review_required',
            manualReviewRequired: true,
            summaryMessage:
              data.noTableReason ||
              (isAr
                ? 'يرجى تحديد الفئة الدقيقة للجدول المراد استخراجه.'
                : 'Veuillez préciser la catégorie exacte du tableau à extraire.'),
          };
        }

        if (
          !resolvedCategory &&
          data.detectedCategory &&
          CATEGORY_DEFINITIONS[data.detectedCategory as ListCategory]
        ) {
          resolvedCategory = data.detectedCategory as ListCategory;
        }

        if (Array.isArray(data.detectedHeaders)) {
          data.detectedHeaders.forEach((h: string) => mergedHeaders.add(h));
        }
        if (Array.isArray(data.pageRowCounts)) {
          mergedPageRowCounts.push(...data.pageRowCounts);
        }
        if (Array.isArray(data.tablesPerPage)) {
          mergedTablesPerPage.push(...data.tablesPerPage);
        }
        if (Array.isArray(data.columnMappings)) {
          mergedColumnMappings.push(...data.columnMappings);
        }
        if (Array.isArray(data.tableRegions)) {
          mergedTableRegions.push(...data.tableRegions);
        }
        if (Array.isArray(data.ambiguousColumns)) {
          mergedAmbiguousCols.push(...data.ambiguousColumns);
        }

        const vs = data.verificationSummary;
        if (vs) {
          if (vs.secondPassExecuted) {
            anySecondPassExecuted = true;
          } else {
            allSecondPassExecuted = false;
          }
          if (!vs.verified) allVerified = false;
          if (vs.rowCountDiscrepancy) anyRowCountDiscrepancy = true;
          if (Array.isArray(vs.discrepanciesFound)) mergedDiscrepancies.push(...vs.discrepanciesFound);
          if (Array.isArray(vs.correctionsApplied)) mergedCorrections.push(...vs.correctionsApplied);
          if (Array.isArray(vs.affectedPages)) vs.affectedPages.forEach((p: number) => mergedAffectedPages.add(p));
          if (Array.isArray(vs.sourceRowManifest)) mergedManifest.push(...vs.sourceRowManifest);
          if (Array.isArray(vs.unprocessedPages)) {
            vs.unprocessedPages.forEach((p: number) => {
              clientUnprocessedPages.push(p);
              mergedAffectedPages.add(p);
            });
          }
          if (typeof vs.observedDataRowCount === 'number') {
            anyObservedCount = true;
            totalObservedDataRowCount += vs.observedDataRowCount;
          }
        } else {
          allSecondPassExecuted = false;
          allVerified = false;
        }

        if (Array.isArray(data.rows)) {
          data.rows.forEach((r: any, rIdx: number) => {
            mergedRemoteRows.push({
              ...r,
              _extractionOrigin: 'remote_ai',
              _sourcePage: typeof r._sourcePage === 'number' ? r._sourcePage : chunk.startIdx + 1,
              _sourceRowNumber: typeof r._sourceRowNumber === 'number' ? r._sourceRowNumber : rIdx + 1,
            });
          });
        }
      }

      if (firstEnvelopeData && mergedRemoteRows.length > 0) {
        const finalCategory: ListCategory = resolvedCategory || 'patients';

        // Non-blocking independent local OCR cross-check (uses cache on retry!)
        let ocrOutcome: TableReconstructionOutcome | null = null;
        let ocrUnavailableReason: string | undefined;
        try {
          ocrOutcome = await runOrReuseLocalOcr(
            finalCategory,
            preprocessed.map((p, idx) => p.ocrInput || files[idx])
          );
        } catch (ocrErr: any) {
          ocrUnavailableReason = ocrErr?.message || 'OCR local indisponible dans cet environnement';
        }

        const crossCheck = this.crossVerifyRemoteWithLocalOcr(
          finalCategory,
          mergedRemoteRows,
          ocrOutcome,
          ocrUnavailableReason
        );

        const validated = this.formatAndValidateRows(finalCategory, crossCheck.rows);

        const mergedVerification: VerificationSummary = {
          verified:
            anySecondPassExecuted &&
            allSecondPassExecuted &&
            allVerified &&
            !anyRowCountDiscrepancy &&
            !crossCheck.rowCountDiscrepancy &&
            clientUnprocessedPages.length === 0,
          secondPassExecuted: anySecondPassExecuted && allSecondPassExecuted,
          discrepanciesFound: Array.from(
            new Set([...mergedDiscrepancies, ...crossCheck.discrepanciesFound])
          ),
          correctionsApplied: Array.from(new Set(mergedCorrections)),
          observedDataRowCount: anyObservedCount
            ? totalObservedDataRowCount
            : firstEnvelopeData.observedDataRowCount ?? validated.rows.length,
          pageRowCounts: mergedPageRowCounts,
          sourceRowManifest: mergedManifest,
          rowCountDiscrepancy: anyRowCountDiscrepancy || crossCheck.rowCountDiscrepancy,
          affectedPages: Array.from(
            new Set([...mergedAffectedPages, ...crossCheck.affectedPages])
          ).sort((a, b) => a - b),
          processingIncomplete: clientUnprocessedPages.length > 0,
          unprocessedPages: Array.from(new Set(clientUnprocessedPages)).sort((a, b) => a - b),
        };

        return this.buildReconciledExtractionResult(validated, {
          tableFound: true,
          categoryDetected: finalCategory,
          categoryMatchesHint:
            typeof firstEnvelopeData.categoryMatchesHint === 'boolean'
              ? firstEnvelopeData.categoryMatchesHint
              : true,
          categoryAmbiguous: Boolean(firstEnvelopeData.categoryAmbiguous),
          candidateCategories: firstEnvelopeData.candidateCategories || [],
          detectedHeaders:
            mergedHeaders.size > 0
              ? Array.from(mergedHeaders)
              : firstEnvelopeData.detectedHeaders || [],
          columnMappings: mergedColumnMappings,
          tableRegions: mergedTableRegions,
          stageStates: firstEnvelopeData.stageStates,
          verificationSummary: mergedVerification,
          extractionSource: 'remote_ai',
          uploadedPages: files.length,
          tablesPerPage: mergedTablesPerPage,
          ambiguousColumns: mergedAmbiguousCols,
          ocrCrossCheck: crossCheck.summary,
        });
      }
    } catch (err: any) {
      if (!remoteFailure) {
        remoteFailure = this.classifyVisionFailure(err);
      }
    }

    // 2. Local Coordinate-Based OCR Vision Engine fallback (only after remote failure, never masking cause!)
    const failureNotice =
      remoteFailure?.userMessage ||
      'Service IA vision inaccessible ; brouillon généré par OCR local uniquement.';

    try {
      const localOutcome = await runOrReuseLocalOcr(
        explicitCategory || 'auto',
        preprocessed.map((p, idx) => p.ocrInput || files[idx])
      );

      if (!localOutcome.tableFound) {
        const fallbackCat = explicitCategory || localOutcome.detectedCategory || 'patients';
        return {
          category: fallbackCat,
          totalDetected: 0,
          validCount: 0,
          uncertainCount: 0,
          duplicateCount: 0,
          rows: [],
          tableFound: false,
          noTableReason:
            localOutcome.noTableReason ||
            (isAr
              ? 'لم يتم التعرف على أي جدول طبي منظم في هذه الصورة.'
              : "Aucun tableau médical structuré n'a été reconnu dans cette image."),
          categoryDetected: localOutcome.detectedCategory,
          categoryAmbiguous: localOutcome.categoryAmbiguous,
          candidateCategories: localOutcome.candidateCategories,
          multipleTablesAmbiguous: localOutcome.multipleTablesAmbiguous,
          detectedHeaders: localOutcome.detectedHeaders,
          extractionSource: 'local_ocr',
          providerFailure: remoteFailure,
          stageStates: {
            structureDetected: false,
            dataExtracted: false,
            independentVerificationCompleted: false,
            manualReviewRequired: true,
          },
          uploadedPages: files.length,
          extractionQualityStatus: 'verification_unavailable',
          manualReviewRequired: true,
          summaryMessage: `${
            localOutcome.noTableReason ||
            (isAr
              ? 'لم يتم اكتشاف أي جدول طبي منظم في هذه الصورة.'
              : "Aucun tableau médical structuré n'a été détecté dans cette image.")
          } (${failureNotice})`,
        };
      }

      if (localOutcome.multipleTablesAmbiguous || (localOutcome.categoryAmbiguous && localOutcome.rows.length === 0)) {
        const fallbackCat = explicitCategory || localOutcome.detectedCategory || 'patients';
        return {
          category: fallbackCat,
          totalDetected: 0,
          validCount: 0,
          uncertainCount: 0,
          duplicateCount: 0,
          rows: [],
          tableFound: true,
          noTableReason: localOutcome.noTableReason,
          categoryDetected: localOutcome.detectedCategory,
          categoryAmbiguous: localOutcome.categoryAmbiguous,
          multipleTablesAmbiguous: localOutcome.multipleTablesAmbiguous,
          candidateCategories: localOutcome.candidateCategories,
          detectedHeaders: localOutcome.detectedHeaders,
          extractionSource: 'local_ocr',
          providerFailure: remoteFailure,
          stageStates: {
            structureDetected: true,
            dataExtracted: false,
            independentVerificationCompleted: false,
            manualReviewRequired: true,
          },
          uploadedPages: files.length,
          ambiguousColumns: localOutcome.ambiguousColumns || [],
          extractionQualityStatus: 'manual_review_required',
          manualReviewRequired: true,
          summaryMessage: localOutcome.noTableReason,
        };
      }

      if (localOutcome.rows.length > 0 && localOutcome.detectedCategory) {
        const taggedOcrRows = localOutcome.rows.map((r) => ({
          ...r,
          _extractionOrigin: 'local_ocr' as const,
        }));
        const validated = this.formatAndValidateRows(localOutcome.detectedCategory, taggedOcrRows);
        return this.buildReconciledExtractionResult(validated, {
          tableFound: true,
          categoryDetected: localOutcome.detectedCategory,
          detectedHeaders: localOutcome.detectedHeaders,
          extractionSource: 'local_ocr',
          providerFailure: remoteFailure,
          stageStates: {
            structureDetected: true,
            dataExtracted: true,
            independentVerificationCompleted: false,
            manualReviewRequired: true,
          },
          uploadedPages: files.length,
          tablesPerPage: localOutcome.tablesPerPage || [],
          ambiguousColumns: localOutcome.ambiguousColumns || [],
          verificationSummary: {
            verified: false,
            secondPassExecuted: false,
            discrepanciesFound: [
              `Extraction locale par OCR uniquement ; vérification IA secondaire indisponible (${
                remoteFailure?.code || remoteFailure?.category || 'IA indisponible'
              }).`,
            ],
            correctionsApplied: [],
            observedDataRowCount: validated.rows.length,
            pageRowCounts: localOutcome.pageRowCounts || [],
            rowCountDiscrepancy: false,
            affectedPages: [],
            manualReviewRequired: true,
          },
        });
      }
    } catch (err: any) {
      console.warn('Local OCR processing error:', err);
    }

    throw new Error(
      remoteFailure?.userMessage ||
        (isAr
          ? 'تعذر تحليل الصورة. يرجى المحاولة بصورة أكثر وضوحاً.'
          : "Impossible d'analyser l'image. Veuillez réessayer avec une image plus nette.")
    );
  }

  /**
   * Independent cross-check comparing remote AI extraction with local OCR structural blocks.
   * - Never overwrites clear remote AI values with low-confidence OCR.
   * - Compares row counts & high-confidence OCR values on high-risk fields (dates, phones, amounts, dosages, quantities, patient refs).
   * - Flags disagreements in _ocrUncertainFields & discrepanciesFound.
   */
  public static crossVerifyRemoteWithLocalOcr(
    category: ListCategory,
    remoteRows: Record<string, any>[],
    ocrOutcome: TableReconstructionOutcome | null,
    ocrUnavailableReason?: string
  ): {
    rows: Record<string, any>[];
    rowCountDiscrepancy: boolean;
    affectedPages: number[];
    discrepanciesFound: string[];
    summary: OcrCrossCheckSummary;
  } {
    const clonedRows = remoteRows.map((r) => ({ ...r }));
    if (!ocrOutcome || !ocrOutcome.tableFound || ocrOutcome.rows.length === 0) {
      return {
        rows: clonedRows,
        rowCountDiscrepancy: false,
        affectedPages: [],
        discrepanciesFound: [],
        summary: {
          executed: Boolean(ocrOutcome),
          ocrRowCount: ocrOutcome?.rows.length || 0,
          disagreementsCount: 0,
          disagreements: [],
          unavailableReason: ocrUnavailableReason,
        },
      };
    }

    const ocrRows = ocrOutcome.rows;
    const discrepancies: string[] = [];
    const affectedPages = new Set<number>();
    let rowCountDiscrepancy = false;

    if (ocrRows.length !== clonedRows.length) {
      rowCountDiscrepancy = true;
      discrepancies.push(
        `Contrôle croisé OCR : ${ocrRows.length} ligne(s) détectée(s) localement contre ${clonedRows.length} par l'IA.`
      );
      for (const r of clonedRows) {
        if (typeof r._sourcePage === 'number') affectedPages.add(r._sourcePage);
      }
      for (const orow of ocrRows) {
        if (typeof orow._sourcePage === 'number') affectedPages.add(orow._sourcePage);
      }
    }

    const highRiskKeys = new Set([
      'date',
      'birthDate',
      'followUpDate',
      'time',
      'phone',
      'amount',
      'amountPaid',
      'price',
      'dosage',
      'quantity',
      'patientReference',
      'reference',
    ]);

    const normalizeForCompare = (key: string, val: any): string => {
      if (val === null || val === undefined) return '';
      const str = String(val).trim();
      if (!str) return '';
      if (key === 'date' || key === 'birthDate' || key === 'followUpDate') {
        const d = this.parseDateValue(str);
        return d.valid ? d.normalized : normalizeComparisonToken(str);
      }
      if (key === 'phone') {
        const p = this.parsePhoneValue(str);
        return p.normalized || normalizeComparisonToken(str);
      }
      if (key === 'time') {
        const t = this.parseTimeValue(str);
        return t.valid ? t.normalized : normalizeComparisonToken(str);
      }
      if (key === 'amount' || key === 'amountPaid' || key === 'price') {
        const c = parseAlgerianCurrencyValue(str);
        return c.valid && c.value !== null ? String(c.value) : normalizeComparisonToken(str);
      }
      return normalizeComparisonToken(str);
    };

    const disagreements: string[] = [];
    // Pair rows either by (_sourcePage, _sourceRowNumber) or by exact index when counts align
    for (let i = 0; i < clonedRows.length; i++) {
      const r = clonedRows[i];
      let matchedOcr = ocrRows.find(
        (orow) =>
          typeof r._sourcePage === 'number' &&
          typeof r._sourceRowNumber === 'number' &&
          orow._sourcePage === r._sourcePage &&
          orow._sourceRowNumber === r._sourceRowNumber
      );
      if (!matchedOcr && ocrRows.length === clonedRows.length) {
        matchedOcr = ocrRows[i];
      }
      if (!matchedOcr) continue;

      const ocrLowConf = new Set<string>(
        Array.isArray(matchedOcr._ocrUncertainFields) ? matchedOcr._ocrUncertainFields : []
      );
      const schemaFields = CATEGORY_DEFINITIONS[category].fields;

      for (const f of schemaFields) {
        if (!highRiskKeys.has(f.key)) continue;
        // Never compare low-confidence OCR guesses against clear AI extraction
        if (ocrLowConf.has(f.key)) continue;

        const aiRaw = r[f.key];
        const ocrRaw = matchedOcr[f.key];
        if (ocrRaw === undefined || ocrRaw === null || String(ocrRaw).trim() === '') continue;
        if (aiRaw === undefined || aiRaw === null || String(aiRaw).trim() === '') continue;

        const aiNorm = normalizeForCompare(f.key, aiRaw);
        const ocrNorm = normalizeForCompare(f.key, ocrRaw);
        if (aiNorm && ocrNorm && aiNorm !== ocrNorm) {
          // Flag disagreement without overwriting clear AI value
          r._ocrUncertainFields = Array.from(new Set([...(r._ocrUncertainFields || []), f.key]));
          const pageLbl = r._sourcePage ? `Page ${r._sourcePage}` : `Ligne ${i + 1}`;
          const rowLbl = r._sourceRowNumber ? `ligne ${r._sourceRowNumber}` : `n°${i + 1}`;
          disagreements.push(
            `${pageLbl}, ${rowLbl} — désaccord IA/OCR sur "${f.labelFr}" (IA : "${aiRaw}" vs OCR : "${ocrRaw}").`
          );
        }
      }
    }

    return {
      rows: clonedRows,
      rowCountDiscrepancy,
      affectedPages: Array.from(affectedPages).sort((a, b) => a - b),
      discrepanciesFound: Array.from(new Set([...discrepancies, ...disagreements])),
      summary: {
        executed: true,
        ocrRowCount: ocrRows.length,
        disagreementsCount: disagreements.length,
        disagreements,
      },
    };
  }

  /**
   * Computes deterministic extraction quality status, 4-stage pipeline states, & reconciliation metadata.
   */
  public static buildReconciledExtractionResult(
    validated: ExtractionResult,
    meta: Partial<ExtractionResult>
  ): ExtractionResult {
    const verification = meta.verificationSummary;
    const observed =
      verification?.observedDataRowCount !== undefined
        ? verification.observedDataRowCount
        : meta.observedDataRowCount !== undefined
        ? meta.observedDataRowCount
        : validated.totalDetected;

    const countMismatch =
      Boolean(verification?.rowCountDiscrepancy) ||
      Boolean(meta.rowCountDiscrepancy) ||
      (typeof observed === 'number' && observed !== validated.totalDetected);

    const affectedPages = Array.from(
      new Set([...(verification?.affectedPages || []), ...(meta.affectedPages || [])])
    ).sort((a, b) => a - b);

    const processingIncomplete = Boolean(verification?.processingIncomplete || meta.processingIncomplete);
    const unprocessedPages = verification?.unprocessedPages || meta.unprocessedPages || [];
    const ambiguousColumns = meta.ambiguousColumns || [];
    const secondPassExecuted = Boolean(verification?.secondPassExecuted);
    const explicitVerified = Boolean(verification?.verified) && !countMismatch && !processingIncomplete;

    const hasUnresolvedOcrDisagreement = validated.rows.some(
      (r) => Array.isArray(r._ocrUncertainFields) && r._ocrUncertainFields.length > 0
    );

    const hasUnconfirmedRows = validated.rows.some(
      (r) => r._uncertainFields.length > 0 || (meta.extractionSource === 'local_ocr' && !r._manuallyConfirmed)
    );

    let extractionQualityStatus: ExtractionQualityStatus;
    if (countMismatch) {
      extractionQualityStatus = 'row_count_mismatch';
    } else if (processingIncomplete || ambiguousColumns.length > 0) {
      extractionQualityStatus = 'manual_review_required';
    } else if (!secondPassExecuted) {
      extractionQualityStatus = 'verification_unavailable';
    } else if (!explicitVerified) {
      extractionQualityStatus = 'manual_review_required';
    } else if (validated.uncertainCount > 0 || hasUnresolvedOcrDisagreement) {
      extractionQualityStatus = 'verified_partial';
    } else {
      extractionQualityStatus = 'verified_complete';
    }

    const manualReviewRequired = extractionQualityStatus !== 'verified_complete' && hasUnconfirmedRows;

    const stageStates: StageStates = {
      structureDetected: Boolean(meta.stageStates?.structureDetected ?? meta.tableFound ?? validated.rows.length > 0),
      dataExtracted: Boolean(meta.stageStates?.dataExtracted ?? (validated.rows.length > 0)),
      independentVerificationCompleted: Boolean(secondPassExecuted),
      manualReviewRequired:
        extractionQualityStatus !== 'verified_complete'
          ? meta.extractionSource === 'local_ocr'
            ? hasUnconfirmedRows
            : true
          : false,
    };

    const pageRowCounts = verification?.pageRowCounts || meta.pageRowCounts || [];
    const sourceRowManifest =
      verification?.sourceRowManifest && verification.sourceRowManifest.length > 0
        ? verification.sourceRowManifest
        : validated.rows
            .filter((r) => typeof r._sourcePage === 'number' && typeof r._sourceRowNumber === 'number')
            .map((r) => ({ page: r._sourcePage!, row: r._sourceRowNumber! }));

    return {
      ...validated,
      ...meta,
      stageStates,
      verificationSummary: verification
        ? {
            ...verification,
            verified: explicitVerified,
            rowCountDiscrepancy: countMismatch,
            observedDataRowCount: observed,
            affectedPages,
            manualReviewRequired,
          }
        : undefined,
      uploadedPages: meta.uploadedPages ?? 1,
      observedDataRowCount: observed,
      pageRowCounts,
      sourceRowManifest,
      rowCountDiscrepancy: countMismatch,
      affectedPages,
      ambiguousColumns,
      extractionQualityStatus,
      manualReviewRequired,
      processingIncomplete,
      unprocessedPages,
    };
  }

  /**
   * Backwards-compatible local OCR extraction returning extracted raw rows array.
   */
  public static async runLocalOcrExtraction(
    category: ListCategory | 'auto' | null,
    filesInput: File | File[]
  ): Promise<any[]> {
    const files = Array.isArray(filesInput) ? filesInput : [filesInput];
    const outcome = await this.runLocalOcrExtractionStructured(category || 'auto', files);
    return outcome.rows;
  }

  /**
   * Structured local OCR extraction using Tesseract.js v7 bounding boxes (`blocks: true`),
   * coordinate-based column alignment, empty-cell preservation, and auto-category detection.
   */
  public static async runLocalOcrExtractionStructured(
    categoryHint: ListCategory | 'auto' | null,
    inputs: Array<File | HTMLCanvasElement>
  ): Promise<TableReconstructionOutcome> {
    const isAr = this.isAr();
    if (!inputs || inputs.length === 0) {
      return {
        tableFound: false,
        detectedCategory: categoryHint && categoryHint !== 'auto' ? categoryHint : null,
        categoryAmbiguous: false,
        candidateCategories: [],
        multipleTablesAmbiguous: false,
        detectedHeaders: [],
        scriptDirection: 'ltr',
        noTableReason: isAr ? 'لم يتم تقديم أي صورة.' : 'Aucune image fournie.',
        rows: [],
      };
    }

    const { createWorker } = await import('tesseract.js');
    let worker: any = null;
    try {
      try {
        worker = await createWorker(['fra', 'ara', 'eng'], 1);
      } catch {
        worker = await createWorker(['fra', 'eng'], 1);
      }

      if (typeof worker.setParameters === 'function') {
        await worker.setParameters({
          preserve_interword_spaces: '1',
        }).catch(() => {});
      }

      const pagesBlocks: OcrPageBlocksInput[] = [];
      const pageTexts: string[] = [];

      for (let i = 0; i < inputs.length; i++) {
        // Tesseract.js v7 requires explicit { blocks: true, text: true } to populate structured blocks/lines/words
        const ret = await worker.recognize(inputs[i], {}, { blocks: true, text: true });
        const text = ret?.data?.text || '';
        const words: OcrWordInput[] = [];

        if (Array.isArray(ret?.data?.blocks)) {
          for (const block of ret.data.blocks) {
            for (const para of block?.paragraphs || []) {
              for (const line of para?.lines || []) {
                for (const w of line?.words || []) {
                  const wordText = String(w?.text || '').trim();
                  if (wordText && w?.bbox) {
                    words.push({
                      text: wordText,
                      bbox: {
                        x0: Number(w.bbox.x0) || 0,
                        y0: Number(w.bbox.y0) || 0,
                        x1: Number(w.bbox.x1) || 0,
                        y1: Number(w.bbox.y1) || 0,
                      },
                      confidence: typeof w.confidence === 'number' ? w.confidence : 80,
                    });
                  }
                }
              }
            }
          }
        }

        if (words.length > 0 || text.trim().length > 0) {
          pagesBlocks.push({ pageIndex: i + 1, words, text });
          if (text.trim().length > 0) pageTexts.push(text);
        }
      }

      await worker.terminate();
      worker = null;

      // Prefer coordinate-based spatial table reconstruction when word bounding boxes are available
      if (pagesBlocks.some((p) => p.words.length > 0)) {
        const reconstructed = this.reconstructTableFromOcrBlocks(pagesBlocks, categoryHint);
        if (reconstructed.tableFound || reconstructed.categoryAmbiguous || reconstructed.multipleTablesAmbiguous) {
          return reconstructed;
        }
      }

      // Fallback to text-line structured isolation
      if (pageTexts.length > 0) {
        const effectiveCategory =
          categoryHint && categoryHint !== 'auto'
            ? categoryHint
            : this.detectCategoryFromTableContent(pageTexts.join('\n').split('\n')).detectedCategory;

        if (!effectiveCategory) {
          const detectRes = this.detectCategoryFromTableContent(pageTexts.join('\n').split('\n'));
          return {
            tableFound: false,
            detectedCategory: null,
            categoryAmbiguous: detectRes.ambiguous,
            candidateCategories: detectRes.candidateCategories,
            multipleTablesAmbiguous: false,
            detectedHeaders: [],
            scriptDirection: isArabicText(pageTexts.join(' ')) ? 'rtl' : 'ltr',
            noTableReason:
              detectRes.reason ||
              (isAr
                ? 'لم يتم العثور على جدول طبي قابل للتعرف في هذه الوثيقة.'
                : "Aucun tableau médical identifiable n'a été trouvé dans ce document."),
            rows: [],
          };
        }

        const rows = this.parseMultiPageOcrTextToCategoryRows(effectiveCategory, pageTexts);
        return {
          tableFound: rows.length > 0,
          detectedCategory: effectiveCategory,
          categoryAmbiguous: false,
          candidateCategories: [],
          multipleTablesAmbiguous: false,
          detectedHeaders: [],
          scriptDirection: isArabicText(pageTexts.join(' ')) ? 'rtl' : 'ltr',
          noTableReason:
            rows.length === 0
              ? (isAr
                  ? 'لم يتم استخراج أي صف جدول صالح للاستغلال.'
                  : "Aucune ligne de tableau exploitable n'a été extraite.")
              : '',
          rows,
        };
      }

      return {
        tableFound: false,
        detectedCategory: categoryHint && categoryHint !== 'auto' ? categoryHint : null,
        categoryAmbiguous: false,
        candidateCategories: [],
        multipleTablesAmbiguous: false,
        detectedHeaders: [],
        scriptDirection: 'ltr',
        noTableReason: isAr
          ? 'لم يتم اكتشاف أي نص قابل للقراءة في الصورة.'
          : "Aucun texte lisible n'a été détecté sur l'image.",
        rows: [],
      };
    } catch (err) {
      if (worker) {
        try {
          await worker.terminate();
        } catch {}
      }
      throw err;
    }
  }

  /**
   * Header keyword lexicon across all 8 medical categories (FR + AR + EN).
   */
  private static readonly HEADER_KEYWORDS_MAP: Record<ListCategory, string[]> = {
    patients: [
      'référence', 'reference', 'ref', 'dossier', 'nom', 'prénom', 'prenom', 'naissance', 'sexe', 'genre',
      'téléphone', 'telephone', 'tel', 'mobile', 'email', 'adresse', 'wilaya', 'family name', 'first name', 'dob',
      'المرجع', 'رقم الملف', 'اللقب', 'الاسم', 'الإسم', 'تاريخ الميلاد', 'تاريخ الازدياد', 'الميلاد', 'الجنس', 'الهاتف', 'الولاية', 'العنوان',
    ],
    consultations: [
      'patient', 'nom patient', 'date', 'date consultation', 'motif', 'diagnostic', 'examen', 'clinique',
      'observations', 'traitement', 'conduite', 'recommandations', 'contrôle', 'controle', 'suivi',
      'المريض', 'اسم المريض', 'مرجع المريض', 'التاريخ', 'تاريخ الاستشارة', 'السبب', 'التشخيص', 'الفحص', 'ملاحظات', 'العلاج', 'توصيات', 'المتابعة',
    ],
    appointments: [
      'patient', 'date', 'date rdv', 'heure', 'horaire', 'créneau', 'durée', 'duree', 'motif', 'statut', 'rdv', 'rendez-vous',
      'المريض', 'اسم المريض', 'التاريخ', 'تاريخ الموعد', 'الوقت', 'التوقيت', 'الساعة', 'المدة', 'السبب', 'الحالة',
    ],
    prescriptions: [
      'patient', 'médicament', 'medicament', 'dci', 'dosage', 'forme', 'quantité', 'quantite', 'qte',
      'posologie', 'durée', 'duree', 'instructions', 'ordonnance', 'boites', 'boîtes',
      'المريض', 'الدواء', 'الاسم العلمي', 'الجرعة', 'الشكل', 'الكمية', 'طريقة الاستعمال', 'المدة', 'تعليمات',
    ],
    documents: [
      'patient', 'type', 'type de document', 'date', 'titre', 'contenu', 'médecin', 'medecin', 'document', 'certificat',
      'المريض', 'نوع الوثيقة', 'التاريخ', 'العنوان', 'المحتوى', 'الطبيب', 'اسم الطبيب',
    ],
    payments: [
      'patient', 'date', 'prestation', 'montant', 'montant total', 'montant payé', 'payé', 'paye', 'solde', 'reste',
      'mode', 'paiement', 'versement', 'règlement', 'facture', 'reçu', 'référence',
      'المريض', 'التاريخ', 'البيان', 'الخدمة', 'المبلغ', 'المبلغ الإجمالي', 'المدفوع', 'المبلغ المدفوع', 'طريقة الدفع', 'المرجع',
    ],
    medicines: [
      'nom commercial', 'commercial', 'marque', 'dci', 'dosage', 'forme', 'conditionnement', 'boite', 'boîte',
      'laboratoire', 'enregistrement', 'amm', 'الاسم التجاري', 'الاسم العلمي', 'العيار', 'الشكل', 'التعليب', 'المخبر', 'رقم التسجيل',
    ],
    acts: [
      'acte', "nom de l'acte", 'libellé', 'libelle', 'description', 'tarif', 'prix', 'prix unitaire', 'honoraire', 'coût', 'cout',
      'العمل الطبي', 'اسم العمل', 'الوصف', 'السعر', 'التعريفة', 'الأتعاب',
    ],
  };

  /**
   * Automatically scores and detects which of the 8 medical categories a table belongs to
   * based on header lines and optional sample data lines. Flags genuine ambiguity rather than guessing.
   */
  public static detectCategoryFromTableContent(
    lines: string[],
    sampleDataLines: string[] = []
  ): CategoryDetectionOutcome {
    const scores: Record<ListCategory, number> = {
      patients: 0,
      consultations: 0,
      appointments: 0,
      prescriptions: 0,
      documents: 0,
      payments: 0,
      medicines: 0,
      acts: 0,
    };

    const normalizedLines = lines.map((l) => normalizeComparisonToken(l)).filter(Boolean);
    const joinedHeaderText = normalizedLines.slice(0, 15).join(' ');
    const joinedBodyText = sampleDataLines.map((l) => normalizeArabicDigits(l)).join('\n');

    for (const cat of ALL_CATEGORIES) {
      let bestLineScore = 0;
      const keywords = this.HEADER_KEYWORDS_MAP[cat];
      for (const normLine of normalizedLines) {
        let lineHits = 0;
        for (const kw of keywords) {
          const normKw = normalizeComparisonToken(kw);
          if (normKw && normLine.includes(normKw)) {
            // Give multi-word exact column headers extra weight
            lineHits += normKw.includes(' ') ? 2 : 1;
          }
        }
        if (lineHits > bestLineScore) bestLineScore = lineHits;
      }
      scores[cat] = bestLineScore;
    }

    // Specific disambiguation bonuses based on unique column combinations
    if (joinedHeaderText.includes('sexe') || joinedHeaderText.includes('naissance') || joinedHeaderText.includes('wilaya') || joinedHeaderText.includes('الجنس') || joinedHeaderText.includes('الولاية')) {
      scores.patients += 3;
    }
    if (joinedHeaderText.includes('diagnostic') || joinedHeaderText.includes('التشخيص') || joinedHeaderText.includes('examen clinique')) {
      scores.consultations += 4;
    }
    if ((joinedHeaderText.includes('heure') || joinedHeaderText.includes('الوقت')) && !joinedHeaderText.includes('montant')) {
      scores.appointments += 4;
    }
    if (/\b([01]?\d|2[0-3]):[0-5]\d\b/.test(joinedBodyText) && !joinedHeaderText.includes('diagnostic')) {
      scores.appointments += 2;
    }
    if (joinedHeaderText.includes('posologie') || joinedHeaderText.includes('medicament') || joinedHeaderText.includes('الدواء') || joinedHeaderText.includes('طريقة الاستعمال')) {
      scores.prescriptions += 3;
    }
    if (joinedHeaderText.includes('laboratoire') || joinedHeaderText.includes('conditionnement') || joinedHeaderText.includes('enregistrement') || joinedHeaderText.includes('الاسم التجاري') || joinedHeaderText.includes('التعليب')) {
      scores.medicines += 4;
      if (!joinedHeaderText.includes('patient') && !joinedHeaderText.includes('المريض')) {
        scores.prescriptions = Math.max(0, scores.prescriptions - 1);
      }
    }
    if (joinedHeaderText.includes('type de document') || joinedHeaderText.includes('titre') || joinedHeaderText.includes('نوع الوثيقة')) {
      scores.documents += 4;
    }
    if (joinedHeaderText.includes('montant') || joinedHeaderText.includes('mode de paiement') || joinedHeaderText.includes('prestation') || joinedHeaderText.includes('المبلغ') || joinedHeaderText.includes('طريقة الدفع')) {
      scores.payments += 4;
    }
    if (joinedHeaderText.includes('tarif') || joinedHeaderText.includes('nom de l acte') || joinedHeaderText.includes('السعر') || joinedHeaderText.includes('العمل الطبي')) {
      scores.acts += 4;
    }
    if ((joinedHeaderText.includes('prix') || joinedHeaderText.includes('tarif')) && !joinedHeaderText.includes('patient') && !joinedHeaderText.includes('المريض')) {
      scores.acts += 2;
    }
    if ((joinedHeaderText.includes('patient') || joinedHeaderText.includes('المريض')) && (joinedHeaderText.includes('medicament') || joinedHeaderText.includes('الدواء'))) {
      scores.prescriptions += 2;
    }

    const ranked = ALL_CATEGORIES
      .map((cat) => ({ cat, score: scores[cat] }))
      .sort((a, b) => b.score - a.score);

    const top = ranked[0];
    const second = ranked[1];

    const isAr = this.isAr();
    if (top.score < 2) {
      return {
        detectedCategory: null,
        confidence: 'low',
        ambiguous: false,
        candidateCategories: [],
        scores,
        reason: isAr
          ? 'لم يتم التعرف على أي رأس جدول طبي ضمن الفئات الثماني لـ MediFlow DZ.'
          : "Aucun en-tête de tableau médical reconnu parmi les 8 catégories MediFlow DZ.",
      };
    }

    if (second && second.score >= 2 && top.score - second.score <= 1) {
      const topLabel = isAr ? CATEGORY_DEFINITIONS[top.cat].labelAr : top.cat;
      const secondLabel = isAr ? CATEGORY_DEFINITIONS[second.cat].labelAr : second.cat;
      return {
        detectedCategory: null,
        confidence: 'low',
        ambiguous: true,
        candidateCategories: ranked.filter((r) => r.score >= top.score - 1 && r.score >= 2).map((r) => r.cat),
        scores,
        reason: isAr
          ? `يطابق الجدول عدة فئات محتملة (${topLabel}، ${secondLabel}). يرجى اختيار الفئة الدقيقة.`
          : `Le tableau correspond à plusieurs catégories possibles (${top.cat}, ${second.cat}). Veuillez sélectionner la catégorie exacte.`,
      };
    }

    return {
      detectedCategory: top.cat,
      confidence: top.score >= 5 ? 'high' : 'medium',
      ambiguous: false,
      candidateCategories: [top.cat],
      scores,
    };
  }

  private static getHeaderMatchers(): Record<ListCategory, Array<{ key: string; patterns: string[] }>> {
    return {
      patients: [
        { key: 'reference', patterns: ['reference', 'ref', 'dossier', 'n dossier', 'numero dossier', 'matricule', 'patient id', 'id patient', 'المرجع', 'رقم الملف'] },
        { key: 'lastName', patterns: ['nom', 'nom de famille', 'patronyme', 'last name', 'family name', 'surname', 'اللقب'] },
        { key: 'firstName', patterns: ['prenom', 'first name', 'given name', 'الاسم', 'الإسم'] },
        { key: 'birthDate', patterns: ['naissance', 'date de naissance', 'ddn', 'date naissance', 'dob', 'date of birth', 'birth date', 'تاريخ الميلاد', 'تاريخ الازدياد', 'تاريخ الإزدياد', 'الميلاد'] },
        { key: 'gender', patterns: ['sexe', 'genre', 'gender', 'sex', 'الجنس'] },
        { key: 'phone', patterns: ['telephone', 'tel', 'num tel', 'n tel', 'mobile', 'gsm', 'phone', 'telephone number', 'الهاتف', 'رقم الهاتف', 'الهاتف النقال'] },
        { key: 'email', patterns: ['email', 'e mail', 'mail', 'courriel', 'البريد', 'البريد الالكتروني'] },
        { key: 'address', patterns: ['adresse', 'rue', 'address', 'العنوان', 'العنوان الشخصي'] },
        { key: 'wilaya', patterns: ['wilaya', 'ville', 'commune', 'الولاية'] },
      ],
      consultations: [
        { key: 'patientReference', patterns: ['ref patient', 'patient ref', 'reference', 'ref', 'مرجع المريض', 'المرجع'] },
        { key: 'patientName', patterns: ['nom patient', 'patient', 'nom complet', 'اسم المريض', 'المريض'] },
        { key: 'date', patterns: ['date', 'date consultation', 'date de consultation', 'التاريخ', 'تاريخ الاستشارة'] },
        { key: 'reason', patterns: ['motif', 'motif consultation', 'motif de consultation', 'raison', 'السبب', 'سبب الاستشارة'] },
        { key: 'diagnosis', patterns: ['diagnostic', 'diagnostic medical', 'diagnostique', 'diag', 'التشخيص'] },
        { key: 'clinicalExamination', patterns: ['examen clinique', 'examen', 'الفحص السريري', 'الفحص'] },
        { key: 'observations', patterns: ['observations', 'observation', 'notes', 'remarques', 'ملاحظات', 'الملاحظات'] },
        { key: 'plannedTreatment', patterns: ['traitement', 'traitement propose', 'conduite', 'conduite a tenir', 'cat', 'العلاج'] },
        { key: 'recommendations', patterns: ['recommandations', 'conseils', 'توصيات'] },
        { key: 'followUpDate', patterns: ['controle', 'date de controle', 'date controle', 'rdv controle', 'prochain rdv', 'suivi', 'تاريخ المتابعة', 'المراقبة'] },
      ],
      appointments: [
        { key: 'patientReference', patterns: ['ref patient', 'patient ref', 'reference', 'ref', 'مرجع المريض'] },
        { key: 'patientName', patterns: ['nom patient', 'patient', 'اسم المريض', 'المريض'] },
        { key: 'date', patterns: ['date', 'date rdv', 'date du rdv', 'التاريخ', 'تاريخ الموعد'] },
        { key: 'time', patterns: ['heure', 'heure rdv', 'horaire', 'creneau', 'الوقت', 'التوقيت', 'الساعة'] },
        { key: 'duration', patterns: ['duree', 'duree min', 'min', 'المدة'] },
        { key: 'reason', patterns: ['motif', 'objet', 'objet rdv', 'السبب'] },
        { key: 'status', patterns: ['statut', 'etat', 'etat rdv', 'الحالة', 'حالة الموعد'] },
      ],
      prescriptions: [
        { key: 'patientReference', patterns: ['ref patient', 'patient ref', 'reference', 'ref', 'مرجع المريض'] },
        { key: 'patientName', patterns: ['patient', 'nom patient', 'المريض', 'اسم المريض'] },
        { key: 'date', patterns: ['date', 'date ordonnance', 'التاريخ'] },
        { key: 'medicationName', patterns: ['medicament', 'nom medicament', 'medicaments', 'produit', 'produit pharmaceutique', 'specialite', 'الدواء'] },
        { key: 'dci', patterns: ['dci', 'generique', 'molecule', 'الاسم العلمي'] },
        { key: 'dosage', patterns: ['dosage', 'concentration', 'الجرعة', 'العيار'] },
        { key: 'form', patterns: ['forme', 'forme pharmaceutique', 'forme galenique', 'galenique', 'الشكل', 'الشكل الصيدلاني'] },
        { key: 'quantity', patterns: ['quantite', 'qte', 'nombre de boites', 'nb boites', 'الكمية'] },
        { key: 'posology', patterns: ['posologie', 'rythme', 'frequence', 'prise', 'طريقة الاستعمال'] },
        { key: 'duration', patterns: ['duree', 'duree traitement', 'المدة', 'مدة العلاج'] },
        { key: 'instructions', patterns: ['instructions', 'remarque', 'conseils', 'تعليمات'] },
      ],
      documents: [
        { key: 'patientReference', patterns: ['ref patient', 'reference', 'ref', 'مرجع المريض'] },
        { key: 'patientName', patterns: ['patient', 'nom patient', 'المريض', 'اسم المريض'] },
        { key: 'type', patterns: ['type de document', 'type document', 'nature document', 'type', 'categorie', 'نوع الوثيقة'] },
        { key: 'date', patterns: ['date', 'التاريخ'] },
        { key: 'title', patterns: ['titre', 'objet', 'intitule', 'العنوان'] },
        { key: 'content', patterns: ['contenu', 'resume', 'observations', 'المحتوى'] },
        { key: 'doctorName', patterns: ['medecin', 'nom medecin', 'docteur', 'praticien', 'الطبيب', 'اسم الطبيب'] },
      ],
      payments: [
        { key: 'patientReference', patterns: ['ref patient', 'patient ref', 'مرجع المريض'] },
        { key: 'patientName', patterns: ['patient', 'nom patient', 'المريض', 'اسم المريض'] },
        { key: 'date', patterns: ['date', 'date paiement', 'التاريخ'] },
        { key: 'description', patterns: ['prestation', 'libelle prestation', 'libelle', 'designation', 'acte', 'acte effectue', 'service', 'description', 'البيان', 'الخدمة'] },
        { key: 'amount', patterns: ['montant da', 'montant total', 'montant du', 'total a payer', 'net a payer', 'somme due', 'montant', 'total', 'prix', 'المبلغ', 'المبلغ الإجمالي', 'المبلغ المستحق'] },
        { key: 'amountPaid', patterns: ['montant paye', 'montant verse', 'paye', 'verse', 'acompte', 'reglement', 'encaisse', 'المبلغ المدفوع', 'المدفوع', 'المبلغ المسدد'] },
        { key: 'paymentMethod', patterns: ['mode de paiement', 'mode reglement', 'moyen de paiement', 'mode', 'paiement', 'طريقة الدفع'] },
        { key: 'reference', patterns: ['reference', 'recu', 'n recu', 'facture', 'n facture', 'numero facture', 'المرجع', 'رقم الفاتورة', 'رقم الوصل'] },
      ],
      medicines: [
        { key: 'brandName', patterns: ['nom commercial', 'denomination commerciale', 'nom de marque', 'commercial', 'marque', 'nom', 'الاسم التجاري'] },
        { key: 'dci', patterns: ['dci', 'generique', 'principe actif', 'الاسم العلمي'] },
        { key: 'dosage', patterns: ['dosage', 'concentration', 'cierre', 'العيار', 'الجرعة'] },
        { key: 'form', patterns: ['forme', 'forme galenique', 'الشكل'] },
        { key: 'packaging', patterns: ['conditionnement', 'presentation', 'boitage', 'boite', 'التعليب'] },
        { key: 'laboratory', patterns: ['laboratoire', 'labo', 'fabricant', 'المخبر'] },
        { key: 'registrationNumber', patterns: ['enregistrement', 'n enregistrement', 'num enregistrement', 'n enreg', 'amm', 'رقم التسجيل'] },
      ],
      acts: [
        { key: 'name', patterns: ['nom de l acte', 'intitule acte', 'designation acte', 'acte medical', 'acte', 'nom', 'libelle', 'اسم العمل', 'العمل الطبي'] },
        { key: 'description', patterns: ['description', 'details', 'الوصف'] },
        { key: 'price', patterns: ['tarif', 'tarif da', 'prix unitaire', 'prix', 'honoraire', 'honoraires', 'montant da', 'montant', 'السعر', 'التعريفة', 'الأتعاب'] },
      ],
    };
  }

  /**
   * Maps raw column header text (FR / AR / EN) directly to a schema field key for a given category.
   * Returns '__INDEX__' for row-index columns ("N°", "رقم", "#") so visual row numbers are cleanly ignored.
   */
  public static mapHeaderCellToSchemaKey(category: ListCategory, headerText: string): string | '__INDEX__' | null {
    const rawTrim = (headerText || '').trim();
    if (!rawTrim) return null;
    const norm = normalizeComparisonToken(rawTrim);
    if (!norm) return null;

    if (
      norm === 'n' ||
      norm === 'no' ||
      norm === 'num' ||
      norm === 'numero' ||
      norm === 'رقم' ||
      norm === 'الرقم' ||
      rawTrim === '#' ||
      /^n[°o]$/i.test(rawTrim)
    ) {
      return '__INDEX__';
    }

    const catMatchers = this.getHeaderMatchers()[category];
    // Pass 1: exact normalized match
    for (const m of catMatchers) {
      if (m.patterns.some((p) => norm === p)) return m.key;
    }
    // Pass 2: best substring match (prefer longest pattern so "montant paye" beats "montant")
    let bestKey: string | null = null;
    let bestLen = 0;
    for (const m of catMatchers) {
      for (const p of m.patterns) {
        if ((norm.includes(p) || (p.length >= 4 && p.includes(norm))) && p.length > bestLen) {
          bestLen = p.length;
          bestKey = m.key;
        }
      }
    }
    return bestKey;
  }

  /**
   * Resolves column headers while detecting genuinely ambiguous column-to-field mappings
   * (e.g., combined headers or duplicate schema keys mapped by different columns).
   */
  public static resolveHeaderMappingsWithAmbiguity(
    category: ListCategory,
    headerLabels: string[]
  ): {
    mappings: Array<string | '__INDEX__' | null>;
    ambiguousColumns: AmbiguousColumnNote[];
  } {
    const mappings: Array<string | '__INDEX__' | null> = [];
    const ambiguousColumns: AmbiguousColumnNote[] = [];
    const keyCounts = new Map<string, string[]>();

    for (const label of headerLabels) {
      const norm = normalizeComparisonToken(label);
      const mapped = this.mapHeaderCellToSchemaKey(category, label);
      mappings.push(mapped);

      if (mapped && mapped !== '__INDEX__') {
        const list = keyCounts.get(mapped) || [];
        list.push(label);
        keyCounts.set(mapped, list);
      }

      // Flag combined ambiguous headers like "Nom & Prénom" in patients or "Montant / Payé" in payments
      if (category === 'patients' && (norm === 'nom et prenom' || norm === 'nom prenom' || norm === 'الاسم واللقب')) {
        ambiguousColumns.push({
          header: label,
          candidateFields: ['lastName', 'firstName'],
          reason: `Colonne combinée "${label}" ambiguë entre Nom et Prénom.`,
        });
      }
    }

    for (const [key, labels] of keyCounts.entries()) {
      if (labels.length > 1) {
        ambiguousColumns.push({
          header: labels.join(' / '),
          candidateFields: [key],
          reason: `Plusieurs colonnes (${labels.join(', ')}) correspondent au même champ "${key}".`,
        });
      }
    }

    return { mappings, ambiguousColumns };
  }

  /**
   * Coordinate-based spatial OCR table reconstruction engine.
   * Reconstructs exact column boundaries using header word clusters + vertical alignment gaps,
   * supports LTR & RTL tables, preserves empty cells as "" without shifting,
   * merges multi-line wrapped rows, ignores surrounding chrome, and flags low-confidence OCR cells.
   */
  public static reconstructTableFromOcrBlocks(
    pages: OcrPageBlocksInput[],
    categoryHint: ListCategory | 'auto' | null = 'auto'
  ): TableReconstructionOutcome {
    const explicitCat = categoryHint && categoryHint !== 'auto' ? categoryHint : null;
    const allWordsSample = pages.flatMap((p) => p.words).map((w) => w.text).join(' ');
    const scriptDirection: 'ltr' | 'rtl' | 'mixed' = isArabicText(allWordsSample)
      ? /[a-zA-Z]{3,}/.test(allWordsSample)
        ? 'mixed'
        : 'rtl'
      : 'ltr';

    type VisualLine = {
      yCenter: number;
      y0: number;
      y1: number;
      words: OcrWordInput[];
      text: string;
    };

    const pageLineTextSets: string[][] = [];
    const seenHeaderSignatures = new Set<string>();
    const allExtractedRows: Record<string, any>[] = [];
    const pageRowCounts: PageRowCount[] = [];
    const tablesPerPage: Array<{ page: number; tableCount: number }> = [];
    const allAmbiguousColumns: AmbiguousColumnNote[] = [];
    let resolvedCategory: ListCategory | null = explicitCat;
    let detectedHeaders: string[] = [];
    let categoryAmbiguous = false;
    let multipleTablesAmbiguous = false;
    let candidateCategories: ListCategory[] = [];
    let noTableReason = '';

    const groupWordsIntoVisualLines = (words: OcrWordInput[]): VisualLine[] => {
      if (!words || words.length === 0) return [];
      const heights = words
        .map((w) => Math.max(6, w.bbox.y1 - w.bbox.y0))
        .sort((a, b) => a - b);
      const medianH = heights[Math.floor(heights.length / 2)] || 14;
      const yTol = Math.max(7, medianH * 0.55);

      const sorted = [...words].sort((a, b) => {
        const ya = (a.bbox.y0 + a.bbox.y1) / 2;
        const yb = (b.bbox.y0 + b.bbox.y1) / 2;
        return ya - yb || a.bbox.x0 - b.bbox.x0;
      });

      const lines: VisualLine[] = [];
      for (const w of sorted) {
        const wy = (w.bbox.y0 + w.bbox.y1) / 2;
        const last = lines[lines.length - 1];
        if (last && Math.abs(wy - last.yCenter) <= yTol) {
          last.words.push(w);
          last.y0 = Math.min(last.y0, w.bbox.y0);
          last.y1 = Math.max(last.y1, w.bbox.y1);
          last.yCenter =
            last.words.reduce((acc, item) => acc + (item.bbox.y0 + item.bbox.y1) / 2, 0) /
            last.words.length;
        } else {
          lines.push({
            yCenter: wy,
            y0: w.bbox.y0,
            y1: w.bbox.y1,
            words: [w],
            text: '',
          });
        }
      }

      for (const line of lines) {
        line.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
        line.text = line.words.map((w) => w.text).join(' ');
      }
      return lines;
    };

    const terminationPatterns = [
      /^(?:total|totaux|statistique|statistiques|somme|moyenne|nombre total|nombre de|effectif|hommes\s*:|femmes\s*:)/i,
      /^(?:cachet|tampon|signature|signé|visa|dr\.?|docteur|directeur|médecin traitant)/i,
      /^(?:page\s+\d+|imprimé le|généré le|édité le|merci|remarque|nota bene)/i,
      /^(?:المجموع|الإحصائيات|الاحصائيات|العدد الإجمالي|العدد الاجمالي|الختم|التوقيع|إمضاء|امضاء|الصفحة|الطبيب المعالج)/i,
    ];

    // Process each page sequentially
    let prevPageEndSignatures = new Set<string>();
    for (let pIdx = 0; pIdx < pages.length; pIdx++) {
      const page = pages[pIdx];
      const visualLines = groupWordsIntoVisualLines(page.words);
      if (visualLines.length === 0) continue;

      pageLineTextSets.push(visualLines.map((l) => l.text));

      // 1. Score every line against medical column headers to locate the table header
      let headerIdx = -1;
      let bestHeaderScore = 0;
      let bestHeaderCat: ListCategory | null = explicitCat;

      for (let i = 0; i < visualLines.length; i++) {
        const normLine = normalizeComparisonToken(visualLines[i].text);
        const candidates = explicitCat ? [explicitCat] : ALL_CATEGORIES;
        for (const cat of candidates) {
          const hits = this.HEADER_KEYWORDS_MAP[cat].filter((kw) => {
            const nkw = normalizeComparisonToken(kw);
            return nkw && normLine.includes(nkw);
          }).length;
          if (hits >= 2 && hits > bestHeaderScore) {
            bestHeaderScore = hits;
            headerIdx = i;
            bestHeaderCat = cat;
          }
        }
      }

      if (!resolvedCategory) {
        const autoDetect = this.detectCategoryFromTableContent(
          visualLines.map((l) => l.text),
          headerIdx >= 0 ? visualLines.slice(headerIdx + 1).map((l) => l.text) : []
        );
        if (autoDetect.ambiguous) {
          categoryAmbiguous = true;
          candidateCategories = autoDetect.candidateCategories;
          noTableReason = autoDetect.reason || (this.isAr() ? 'فئة الجدول ملتبسة.' : 'Catégorie de tableau ambiguë.');
          break;
        }
        resolvedCategory = autoDetect.detectedCategory || bestHeaderCat;
      }

      if (!resolvedCategory || headerIdx === -1) {
        continue;
      }

      // 2. Locate table end boundary (ignore totals, signatures, page footers)
      let endIdx = visualLines.length;
      for (let i = headerIdx + 1; i < visualLines.length; i++) {
        const lineText = normalizeArabicDigits(visualLines[i].text.trim());
        const lower = lineText.toLowerCase();
        const isEnd =
          terminationPatterns.some((pat) => pat.test(lineText)) ||
          lower.includes('total patient') ||
          lower.includes('cachet et signature') ||
          lineText.includes('الختم والتوقيع') ||
          lineText.includes('مجموع المرضى') ||
          /(?:page|الصفحة)\s+\d+\s*\/\s*\d+/i.test(lineText);
        if (isEnd) {
          // Check if a genuinely DIFFERENT table starts later on the same page -> multiple tables ambiguity
          const remainingLines = visualLines.slice(i + 1).map((l) => l.text);
          if (remainingLines.length >= 2) {
            const secondCheck = this.detectCategoryFromTableContent(remainingLines);
            if (
              secondCheck.detectedCategory &&
              secondCheck.detectedCategory !== resolvedCategory &&
              secondCheck.confidence !== 'low'
            ) {
              multipleTablesAmbiguous = true;
              candidateCategories = Array.from(
                new Set([resolvedCategory, secondCheck.detectedCategory])
              );
              const firstLbl = this.isAr() ? CATEGORY_DEFINITIONS[resolvedCategory].labelAr : resolvedCategory;
              const secondLbl = this.isAr() ? CATEGORY_DEFINITIONS[secondCheck.detectedCategory].labelAr : secondCheck.detectedCategory;
              noTableReason = this.isAr()
                ? `تم اكتشاف عدة جداول مختلفة في نفس الصفحة (${firstLbl} و ${secondLbl}).`
                : `Plusieurs tableaux distincts détectés sur la même page (${resolvedCategory} et ${secondCheck.detectedCategory}).`;
            }
          }
          endIdx = i;
          break;
        }
      }

      if (multipleTablesAmbiguous) break;

      const headerLine = visualLines[headerIdx];
      const bodyLines = visualLines.slice(headerIdx + 1, endIdx);
      if (bodyLines.length === 0) continue;

      // 3. Reconstruct column horizontal clusters from header words using gap analysis + body X-gaps
      const avgCharW =
        headerLine.words.reduce(
          (sum, w) => sum + (w.bbox.x1 - w.bbox.x0) / Math.max(1, w.text.length),
          0
        ) / Math.max(1, headerLine.words.length);
      const colGapThreshold = Math.max(12, avgCharW * 2.1);

      // Group consecutive header words into header cells (e.g. "Date de naissance" or "تاريخ الميلاد" stays one cell)
      const headerCells: Array<{ words: OcrWordInput[]; x0: number; x1: number; label: string }> = [];
      for (const hw of headerLine.words) {
        const prevCell = headerCells[headerCells.length - 1];
        if (prevCell && hw.bbox.x0 - prevCell.x1 <= colGapThreshold) {
          prevCell.words.push(hw);
          prevCell.x1 = Math.max(prevCell.x1, hw.bbox.x1);
          const isRtlHeaderCell =
            prevCell.words.some((w) => isArabicText(w.text)) &&
            !prevCell.words.some((w) => /[a-zA-Z]{2,}/.test(w.text));
          const orderedWords = [...prevCell.words].sort((a, b) =>
            isRtlHeaderCell ? b.bbox.x0 - a.bbox.x0 : a.bbox.x0 - b.bbox.x0
          );
          prevCell.label = orderedWords.map((w) => w.text).join(' ');
        } else {
          headerCells.push({
            words: [hw],
            x0: hw.bbox.x0,
            x1: hw.bbox.x1,
            label: hw.text,
          });
        }
      }

      if (headerCells.length < 2) continue;

      const { mappings: resolvedColMappings, ambiguousColumns: pageAmbigCols } =
        this.resolveHeaderMappingsWithAmbiguity(
          resolvedCategory!,
          headerCells.map((c) => c.label)
        );
      if (pageAmbigCols.length > 0 && allAmbiguousColumns.length === 0) {
        allAmbiguousColumns.push(...pageAmbigCols);
      }

      // Refine midpoints between adjacent header cells as column dividers
      const columnBounds: Array<{
        xLeft: number;
        xRight: number;
        xCenter: number;
        headerLabel: string;
        schemaKey: string | '__INDEX__' | null;
      }> = headerCells.map((cell, idx) => {
        const prev = headerCells[idx - 1];
        const next = headerCells[idx + 1];
        const xLeft = prev ? (prev.x1 + cell.x0) / 2 : -Infinity;
        const xRight = next ? (cell.x1 + next.x0) / 2 : Infinity;
        return {
          xLeft,
          xRight,
          xCenter: (cell.x0 + cell.x1) / 2,
          headerLabel: cell.label,
          schemaKey: resolvedColMappings[idx] ?? this.mapHeaderCellToSchemaKey(resolvedCategory!, cell.label),
        };
      });

      if (detectedHeaders.length === 0) {
        detectedHeaders = columnBounds.map((c) => c.headerLabel);
      }

      // Compute median vertical line gap across bodyLines to detect wrapped continuation lines
      const lineGaps: number[] = [];
      for (let i = 1; i < bodyLines.length; i++) {
        lineGaps.push(bodyLines[i].y0 - bodyLines[i - 1].y1);
      }
      lineGaps.sort((a, b) => a - b);
      const medianLineGap = lineGaps.length > 0 ? Math.max(2, lineGaps[Math.floor(lineGaps.length / 2)]) : 8;

      const headerSig = normalizeComparisonToken(headerLine.text);
      seenHeaderSignatures.add(headerSig);

      const pageRowObjects: Record<string, any>[] = [];
      const currentPageRowSigs = new Set<string>();

      for (let bIdx = 0; bIdx < bodyLines.length; bIdx++) {
        const bLine = bodyLines[bIdx];
        const bNormSig = normalizeComparisonToken(bLine.text);
        if (!bNormSig || seenHeaderSignatures.has(bNormSig)) continue;

        // Skip duplicate carry-over row at the boundary of page >= 2
        const cleanSigNoIdx = normalizeComparisonToken(
          normalizeArabicDigits(bLine.text).replace(/^\s*(?:n[°o]?\s*|رقم\s*)?\d{1,4}\s*[.)|]?\s*/i, '')
        );
        if (pIdx > 0 && cleanSigNoIdx && prevPageEndSignatures.has(cleanSigNoIdx)) {
          continue;
        }
        if (cleanSigNoIdx) currentPageRowSigs.add(cleanSigNoIdx);

        // Assign each word in bLine to its horizontal column bucket (empty columns remain [])
        const colBuckets: OcrWordInput[][] = columnBounds.map(() => []);
        for (const w of bLine.words) {
          const wCenter = (w.bbox.x0 + w.bbox.x1) / 2;
          let targetCol = columnBounds.findIndex((c) => wCenter >= c.xLeft && wCenter < c.xRight);
          if (targetCol === -1) {
            let bestDist = Infinity;
            columnBounds.forEach((c, cIdx) => {
              const dist = Math.abs(wCenter - c.xCenter);
              if (dist < bestDist) {
                bestDist = dist;
                targetCol = cIdx;
              }
            });
          }
          if (targetCol >= 0) {
            colBuckets[targetCol].push(w);
          }
        }

        // Convert buckets to cell strings + low-confidence tracking
        const cellTexts = colBuckets.map((bucket) => {
          if (bucket.length === 0) return '';
          // Preserve horizontal reading order within the cell
          const isRtlCell = bucket.some((w) => isArabicText(w.text)) && !bucket.some((w) => /[a-zA-Z]{2,}/.test(w.text));
          const ordered = [...bucket].sort((a, b) =>
            isRtlCell ? b.bbox.x0 - a.bbox.x0 : a.bbox.x0 - b.bbox.x0
          );
          return ordered.map((w) => w.text).join(' ').trim();
        });

        // Check if this line is a wrapped multi-line continuation of the previous row:
        // No index/ref/date in anchor columns AND fewer than half of key columns filled AND tight vertical gap
        const indexColIdx = columnBounds.findIndex((c) => c.schemaKey === '__INDEX__');
        const hasIndexVal =
          indexColIdx >= 0 && /^\d{1,4}$/.test(normalizeArabicDigits(cellTexts[indexColIdx]));
        const hasRefOrDate = cellTexts.some(
          (t) => /(?:PAT|REF)-[A-Z0-9-]+/i.test(t) || /\b\d{1,4}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/.test(normalizeArabicDigits(t))
        );
        const populatedSchemaCols = columnBounds
          .map((c, idx) => ({ schemaKey: c.schemaKey, text: cellTexts[idx] }))
          .filter((x) => x.schemaKey && x.schemaKey !== '__INDEX__' && x.text.length > 0);

        const prevLine = bIdx > 0 ? bodyLines[bIdx - 1] : null;
        const vGap = prevLine ? bLine.y0 - prevLine.y1 : Infinity;
        const looksLikeContinuation =
          pageRowObjects.length > 0 &&
          !hasIndexVal &&
          !hasRefOrDate &&
          populatedSchemaCols.length > 0 &&
          populatedSchemaCols.length <= 2 &&
          vGap <= Math.max(6, medianLineGap * 1.15);

        if (looksLikeContinuation) {
          const prevRow = pageRowObjects[pageRowObjects.length - 1];
          for (let cIdx = 0; cIdx < columnBounds.length; cIdx++) {
            const key = columnBounds[cIdx].schemaKey;
            const txt = cellTexts[cIdx];
            if (key && key !== '__INDEX__' && txt) {
              prevRow[key] = prevRow[key] ? `${prevRow[key]} ${txt}` : txt;
              const hasLowConf = colBuckets[cIdx].some((w) => w.confidence < 62);
              if (hasLowConf) {
                prevRow._ocrUncertainFields = Array.from(
                  new Set([...(prevRow._ocrUncertainFields || []), key])
                );
              }
            }
          }
          continue;
        }

        // Build row object strictly aligned to schema keys, leaving empty cells as ""
        const rowObj: Record<string, any> = {};
        for (const f of CATEGORY_DEFINITIONS[resolvedCategory].fields) {
          rowObj[f.key] = '';
        }
        const ocrUncertain = new Set<string>();
        let nonEmptySchemaCount = 0;

        for (let cIdx = 0; cIdx < columnBounds.length; cIdx++) {
          const schemaKey = columnBounds[cIdx].schemaKey;
          if (!schemaKey || schemaKey === '__INDEX__') continue;

          let val = cellTexts[cIdx];
          if (val === '-' || val === '—' || val === '/') {
            val = '';
          }

          if (val) {
            nonEmptySchemaCount++;
            rowObj[schemaKey] = this.normalizeExtractedFieldValue(resolvedCategory, schemaKey, val);
          }

          if (colBuckets[cIdx].some((w) => w.confidence < 62)) {
            ocrUncertain.add(schemaKey);
          }
        }

        if (nonEmptySchemaCount > 0 || hasIndexVal) {
          rowObj._sourcePage = page.pageIndex;
          rowObj._sourceRowNumber = pageRowObjects.length + 1;
          if (nonEmptySchemaCount === 0) {
            // Unreadable or blank numbered row: preserve without dropping and flag required fields
            const reqKeys = CATEGORY_DEFINITIONS[resolvedCategory].fields
              .filter((f) => f.required)
              .map((f) => f.key);
            reqKeys.forEach((k) => ocrUncertain.add(k));
          }
          if (ocrUncertain.size > 0) {
            rowObj._ocrUncertainFields = Array.from(ocrUncertain);
            rowObj._uncertainFields = Array.from(ocrUncertain);
          }
          pageRowObjects.push(rowObj);
        }
      }

      pageRowCounts.push({ page: page.pageIndex, dataRows: pageRowObjects.length });
      tablesPerPage.push({ page: page.pageIndex, tableCount: pageRowObjects.length > 0 ? 1 : 0 });
      allExtractedRows.push(...pageRowObjects);
      prevPageEndSignatures = currentPageRowSigs;
    }

    if (categoryAmbiguous || multipleTablesAmbiguous) {
      return {
        tableFound: allExtractedRows.length > 0 || categoryAmbiguous || multipleTablesAmbiguous,
        detectedCategory: resolvedCategory,
        categoryAmbiguous,
        candidateCategories,
        multipleTablesAmbiguous,
        detectedHeaders,
        scriptDirection,
        noTableReason,
        rows: [],
        pageRowCounts,
        tablesPerPage,
        ambiguousColumns: allAmbiguousColumns,
      };
    }

    return {
      tableFound: allExtractedRows.length > 0,
      detectedCategory: resolvedCategory,
      categoryAmbiguous: false,
      candidateCategories: resolvedCategory ? [resolvedCategory] : [],
      multipleTablesAmbiguous: false,
      detectedHeaders,
      scriptDirection,
      noTableReason:
        allExtractedRows.length === 0
          ? noTableReason ||
            (this.isAr()
              ? 'لم يتم العثور على أي جدول طبي منظم في هذه الصفحات.'
              : "Aucun tableau médical structuré n'a été trouvé dans ces pages.")
          : '',
      rows: allExtractedRows,
      pageRowCounts,
      tablesPerPage,
      ambiguousColumns: allAmbiguousColumns,
    };
  }

  /**
   * Normalizes single cell values without breaking internal punctuation or translating clinical text.
   */
  private static normalizeExtractedFieldValue(category: ListCategory, key: string, rawVal: string): any {
    const trimmed = rawVal.trim();
    if (!trimmed) return '';

    if (key === 'reference' || key === 'patientReference') {
      const m = normalizeArabicDigits(trimmed).match(/(?:PAT|REF)-[A-Z0-9-]+/i);
      return m ? m[0].toUpperCase() : trimmed;
    }
    if (key === 'birthDate' || key === 'date' || key === 'followUpDate') {
      return this.parseDateValue(trimmed).normalized;
    }
    if (key === 'phone') {
      return this.parsePhoneValue(trimmed).normalized;
    }
    if (key === 'gender') {
      return this.parseGenderValue(trimmed);
    }
    if (key === 'time') {
      return this.parseTimeValue(trimmed).normalized;
    }
    if (key === 'wilaya') {
      const lower = trimmed.toLowerCase();
      for (const w of this.ALGERIAN_WILAYAS) {
        if (w.toLowerCase() === lower) {
          return w === 'Boumerdes' ? 'Boumerdès' : w === 'Medea' ? 'Médéa' : w === 'Setif' ? 'Sétif' : w === 'Bejaia' ? 'Béjaïa' : w;
        }
      }
      if (this.ARABIC_WILAYAS_MAP[trimmed]) return this.ARABIC_WILAYAS_MAP[trimmed];
      return trimmed;
    }
    if (key === 'amount' || key === 'amountPaid' || key === 'price') {
      const parsedCurrency = parseAlgerianCurrencyValue(trimmed);
      if (parsedCurrency.valid && parsedCurrency.value !== null) {
        return parsedCurrency.value;
      }
      return trimmed;
    }
    if (key === 'duration' && category === 'appointments') {
      const cleanNum = normalizeArabicDigits(trimmed).replace(/(?:min|د|\s)/gi, '');
      if (/^\d+$/.test(cleanNum)) {
        return parseInt(cleanNum, 10);
      }
      return trimmed;
    }
    if (category === 'patients' && key === 'lastName') {
      return isArabicText(trimmed) ? trimmed : trimmed.toUpperCase();
    }
    return trimmed;
  }

  /**
   * Combines isolated table regions from multiple pages in exact page order,
   * deduplicating repeated table header rows or page-boundary carry-over rows,
   * while preserving legitimate distinct or same-page records.
   */
  public static parseMultiPageOcrTextToCategoryRows(category: ListCategory, pageTexts: string[]): any[] {
    const allRows: any[] = [];
    const seenCrossPageBoundarySigs = new Set<string>();

    for (let pageIdx = 0; pageIdx < pageTexts.length; pageIdx++) {
      const pageText = pageTexts[pageIdx];
      const { headerLine, dataLines } = this.isolateTableRegionWithHeader(category, pageText);
      const uniquePageLines: string[] = [];
      const currentPageSigs: string[] = [];

      for (const line of dataLines) {
        const hasDelimOrIndex =
          /[|\t;]/.test(line) ||
          /^\s*(?:n[°o]?\s*|رقم\s*)?[0-9]{1,4}\s*[.)|]/i.test(normalizeArabicDigits(line));

        // Strip leading row index ("1 |", "1.", "N° 1", "رقم 1") ONLY when clearly an index prefix, never dates/times!
        const withoutIndex = normalizeArabicDigits(line)
          .replace(/^\s*(?:n[°o]?\s*|رقم\s*)?[0-9]{1,4}\s*(?:[.)|]|\s+(?=[\p{L}\u0600-\u06FF]|PAT-|REF-))\s*/iu, '')
          .trim();
        const sig = normalizeComparisonToken(withoutIndex);
        if (!hasDelimOrIndex && (!sig || sig.length < 3)) continue;

        // Deduplicate identical rows repeated across a page break (carry-over lines on page >= 2)
        if (pageIdx > 0 && sig && seenCrossPageBoundarySigs.has(sig)) continue;

        if (sig) currentPageSigs.push(sig);
        uniquePageLines.push(line);
      }

      for (const s of currentPageSigs) {
        seenCrossPageBoundarySigs.add(s);
      }

      if (uniquePageLines.length > 0) {
        const pageRows = this.parseIsolatedLinesToCategoryRows(category, uniquePageLines, headerLine);
        pageRows.forEach((r, idx) => {
          r._sourcePage = pageIdx + 1;
          r._sourceRowNumber = idx + 1;
        });
        allRows.push(...pageRows);
      }
    }

    return allRows;
  }

  /**
   * Algerian Wilayas dictionary (Latin + Arabic names) for high-precision address & location resolution
   */
  private static readonly ALGERIAN_WILAYAS = [
    'Adrar', 'Chlef', 'Laghouat', 'Oum El Bouaghi', 'Batna', 'Béjaïa', 'Bejaia', 'Biskra', 'Béchar', 'Bechar',
    'Blida', 'Bouira', 'Tamanrasset', 'Tébessa', 'Tebessa', 'Tlemcen', 'Tiaret', 'Tizi Ouzou', 'Alger',
    'Djelfa', 'Jijel', 'Sétif', 'Setif', 'Saïda', 'Saida', 'Skikda', 'Sidi Bel Abbès', 'Sidi Bel Abbes', 'Annaba', 'Guelma',
    'Constantine', 'Médéa', 'Medea', 'Mostaganem', "M'Sila", 'Msila', 'Mascara', 'Ouargla', 'Oran', 'El Bayadh',
    'Illizi', 'Bordj Bou Arréridj', 'Bordj Bou Arreridj', 'Boumerdès', 'Boumerdes', 'El Tarf', 'Tindouf', 'Tissemsilt', 'El Oued',
    'Khenchela', 'Souk Ahras', 'Tipaza', 'Mila', 'Aïn Defla', 'Ain Defla', 'Naâma', 'Naama', 'Aïn Témouchent', 'Ain Temouchent',
    'Ghardaïa', 'Ghardaia', 'Relizane', 'Timimoun', 'Bordj Badji Mokhtar', 'Ouled Djellal', 'Béni Abbès', 'Beni Abbes',
    'In Salah', 'In Guezzam', 'Touggourt', 'Djanet', "El M'Ghair", 'El Meniaa',
  ];

  private static readonly ARABIC_WILAYAS_MAP: Record<string, string> = {
    'أدرار': 'Adrar',
    'ادرار': 'Adrar',
    'الشلف': 'Chlef',
    'الأغواط': 'Laghouat',
    'أم البواقي': 'Oum El Bouaghi',
    'باتنة': 'Batna',
    'بجاية': 'Béjaïa',
    'بسكرة': 'Biskra',
    'بشار': 'Béchar',
    'البليدة': 'Blida',
    'البويرة': 'Bouira',
    'تمنراست': 'Tamanrasset',
    'تبسة': 'Tébessa',
    'تلمسان': 'Tlemcen',
    'تيارت': 'Tiaret',
    'تيزي وزو': 'Tizi Ouzou',
    'الجزائر': 'Alger',
    'الجلفة': 'Djelfa',
    'جيجل': 'Jijel',
    'سطيف': 'Sétif',
    'سعيدة': 'Saïda',
    'سكيكدة': 'Skikda',
    'سيدي بلعباس': 'Sidi Bel Abbès',
    'عنابة': 'Annaba',
    'قالمة': 'Guelma',
    'قسنطينة': 'Constantine',
    'المدية': 'Médéa',
    'مستغانم': 'Mostaganem',
    'المسيلة': "M'Sila",
    'معسكر': 'Mascara',
    'ورقلة': 'Ouargla',
    'وهران': 'Oran',
    'البيض': 'El Bayadh',
    'إليزي': 'Illizi',
    'برج بوعريريج': 'Bordj Bou Arréridj',
    'بومرداس': 'Boumerdès',
    'الطارف': 'El Tarf',
    'تندوف': 'Tindouf',
    'تيسمسيلت': 'Tissemsilt',
    'الوادي': 'El Oued',
    'خنشلة': 'Khenchela',
    'سوق أهراس': 'Souk Ahras',
    'تيبازة': 'Tipaza',
    'ميلة': 'Mila',
    'عين الدفلى': 'Aïn Defla',
    'النعامة': 'Naâma',
    'عين تموشنت': 'Aïn Témouchent',
    'غرداية': 'Ghardaïa',
    'غليزان': 'Relizane',
  };

  /**
   * Words that must NEVER be accepted as patient or record names (titles, summaries, headers, chrome)
   */
  private static readonly EXCLUDED_NAME_TOKENS = new Set([
    'TOTAL', 'TOTAUX', 'STATISTIQUE', 'STATISTIQUES', 'EFFECTIF', 'SOMME', 'MOYENNE',
    'CABINET', 'CLINIQUE', 'CENTRE', 'POLYCLINIQUE', 'HOPITAL', 'HÔPITAL', 'SERVICE',
    'DR', 'DOCTEUR', 'MEDECIN', 'MÉDECIN', 'TRAITANT', 'DIRECTEUR', 'CHEF',
    'LISTE', 'REGISTRE', 'REPERTOIRE', 'RÉPERTOIRE', 'FICHIER', 'TABLEAU',
    'PATIENT', 'PATIENTS', 'MALADE', 'MALADES', 'HOMME', 'HOMMES', 'FEMME', 'FEMMES',
    'DATE', 'HEURE', 'PAGE', 'CACHET', 'SIGNATURE', 'VISA', 'TAMPON', 'GÉNÉRÉ', 'IMPRIMÉ',
    'SUGGESTIONS', 'POSEZ', 'QUESTION', 'APPUYEZ', 'ENTRÉE', 'MEDIFLOW', 'INTELLIGENCE',
    'REFERENCE', 'RÉFÉRENCE', 'DOSSIER', 'MATRICULE', 'NUMERO', 'NUMÉRO', 'WILAYA',
    'NOM', 'PRENOM', 'PRÉNOM', 'INCONNU', 'SEXE', 'TELEPHONE', 'TÉLÉPHONE',
    'المجموع', 'الإحصائيات', 'الاحصائيات', 'الختم', 'التوقيع', 'إمضاء', 'الصفحة',
    'عيادة', 'قائمة', 'سجل', 'المرضى', 'المريض', 'اللقب', 'الاسم', 'الإسم', 'الجنس', 'الهاتف', 'الولاية',
  ]);

  /**
   * Stage 1: Detects and isolates the table header line & exact table rows from OCR text,
   * merging wrapped multi-line cell continuations and discarding titles, stats, stamps, and footers.
   */
  private static isolateTableRegionWithHeader(
    category: ListCategory,
    text: string
  ): { headerLine: string | null; dataLines: string[] } {
    const rawLines = text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (rawLines.length === 0) return { headerLine: null, dataLines: [] };

    const targetKeywords = this.HEADER_KEYWORDS_MAP[category] || this.HEADER_KEYWORDS_MAP.patients;

    // 1. Locate the main table header line
    let headerIndex = -1;
    let maxKeywordScore = 0;

    for (let i = 0; i < rawLines.length; i++) {
      const lineLower = rawLines[i].toLowerCase();
      const score = targetKeywords.filter((kw) => lineLower.includes(kw)).length;
      if (score >= 2 && score > maxKeywordScore) {
        maxKeywordScore = score;
        headerIndex = i;
      }
    }

    const headerLine = headerIndex >= 0 ? rawLines[headerIndex] : null;
    let startIndex = headerIndex >= 0 ? headerIndex + 1 : 0;

    // If no explicit header row was identified (e.g. tight crop), find the first structured data row
    if (headerIndex === -1) {
      let foundStructured = false;
      for (let i = 0; i < rawLines.length; i++) {
        const line = normalizeArabicDigits(rawLines[i]);
        if (
          /PAT-[A-Z0-9-]+/i.test(line) ||
          /\|.+\|/.test(line) ||
          /\t/.test(rawLines[i]) ||
          /^\s*(?:n[°o]?\s*|رقم\s*)?[0-9]+\s*[.)|]\s*[\p{L}\u0600-\u06FF]{2,}/iu.test(line)
        ) {
          startIndex = i;
          foundStructured = true;
          break;
        }
      }
      if (!foundStructured) {
        return { headerLine: null, dataLines: [] };
      }
    }

    // 2. Locate the bottom boundary of the table
    const terminationPatterns = [
      /^(?:total|totaux|statistique|statistiques|somme|moyenne|nombre total|nombre de|effectif|hommes\s*:|femmes\s*:)/i,
      /^(?:cachet|tampon|signature|signé|visa|dr\.?|docteur|directeur|médecin traitant)/i,
      /^(?:page\s+\d+|imprimé le|généré le|édité le|merci|remarque|nota bene)/i,
      /^(?:suggestions\s*:|posez une question|appuyez sur entrée)/i,
      /^(?:المجموع|الإحصائيات|الاحصائيات|العدد الإجمالي|العدد الاجمالي|الختم|التوقيع|إمضاء|امضاء|الصفحة|الطبيب المعالج|الدكتور)/i,
    ];

    let endIndex = rawLines.length;
    for (let i = startIndex; i < rawLines.length; i++) {
      const line = normalizeArabicDigits(rawLines[i].trim());
      const lineLower = line.toLowerCase();

      const isTerminator =
        terminationPatterns.some((pattern) => pattern.test(line)) ||
        lineLower.includes('total patient') ||
        lineLower.includes('cachet et signature') ||
        lineLower.includes('statistiques:') ||
        line.includes('الختم والتوقيع') ||
        line.includes('مجموع المرضى') ||
        /(?:page|الصفحة)\s+\d+\s*\/\s*\d+/i.test(line);

      if (isTerminator) {
        endIndex = i;
        break;
      }
    }

    const rawTableLines = rawLines.slice(startIndex, endIndex);

    // 3. Filter non-data noise and merge multi-line wrapped continuations
    const filtered: string[] = [];
    for (const line of rawTableLines) {
      const trimmed = line.trim();
      if (trimmed.length < 2) continue;
      if (/^[-=_|+]{3,}$/.test(trimmed)) continue; // ASCII border lines

      const lower = trimmed.toLowerCase();
      const score = targetKeywords.filter((kw) => lower.includes(kw)).length;
      if (score >= 3) continue;

      if (
        /^(total|statistique|hommes|femmes|effectif|page|cachet|signature|dr\.|المجموع|الإحصائيات|الاحصائيات|الختم|التوقيع|إمضاء|الصفحة)/i.test(
          trimmed
        )
      ) {
        continue;
      }

      if (
        /^(cabinet|clinique|centre|liste des|republique|ministère|عيادة|مركز|قائمة المرضى|سجل الاستشارات|الجمهورية)/i.test(
          trimmed
        )
      ) {
        continue;
      }

      if (lower.includes('combien de') || lower.includes('posez une question') || lower.includes('appuyez sur')) {
        continue;
      }

      filtered.push(trimmed);
    }

    // Merge wrapped continuation lines when pipes/tabs exist on main rows and continuation lacks leading index/pipes
    const mergedLines: string[] = [];
    for (const line of filtered) {
      const hasDelimiter = /[|\t;]/.test(line);
      const norm = normalizeArabicDigits(line);
      const startsNewRow =
        /^\s*(?:n[°o]?\s*|رقم\s*)?\d{1,4}\s*[.)|]/i.test(norm) ||
        /(?:PAT|REF)-[A-Z0-9-]+/i.test(norm);

      if (
        mergedLines.length > 0 &&
        /[|\t;]/.test(mergedLines[mergedLines.length - 1]) &&
        !hasDelimiter &&
        !startsNewRow
      ) {
        mergedLines[mergedLines.length - 1] = `${mergedLines[mergedLines.length - 1]} ${line}`;
      } else if (
        hasDelimiter &&
        mergedLines.length > 0 &&
        line.startsWith('|') &&
        /^\|\s*\|/.test(line) &&
        !startsNewRow
      ) {
        // Explicit continuation line like "| | | suite du diagnostic |"
        const contCols = line.split(/[|\t;]+/).map((c) => c.trim());
        const prevCols = mergedLines[mergedLines.length - 1].split(/[|\t;]+/).map((c) => c.trim());
        if (contCols.length === prevCols.length) {
          for (let c = 0; c < prevCols.length; c++) {
            if (contCols[c]) {
              prevCols[c] = prevCols[c] ? `${prevCols[c]} ${contCols[c]}` : contCols[c];
            }
          }
          mergedLines[mergedLines.length - 1] = prevCols.join(' | ');
          continue;
        }
        mergedLines.push(line);
      } else {
        mergedLines.push(line);
      }
    }

    return { headerLine, dataLines: mergedLines };
  }

  private static isolateTableRegion(category: ListCategory, text: string): string[] {
    return this.isolateTableRegionWithHeader(category, text).dataLines;
  }

  /**
   * Parses and validates a date string (supports DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, DD.MM.YYYY and Arabic digits).
   * Never invents a date when none is present.
   */
  public static parseDateValue(rawInput: string): { normalized: string; valid: boolean } {
    if (!rawInput || typeof rawInput !== 'string') {
      return { normalized: '', valid: false };
    }
    const clean = normalizeArabicDigits(rawInput).trim();
    if (!clean) return { normalized: '', valid: false };

    let year = 0;
    let month = 0;
    let day = 0;

    const isoMatch = clean.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
    const dmyMatch = clean.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);

    if (isoMatch) {
      year = parseInt(isoMatch[1], 10);
      month = parseInt(isoMatch[2], 10);
      day = parseInt(isoMatch[3], 10);
    } else if (dmyMatch) {
      day = parseInt(dmyMatch[1], 10);
      month = parseInt(dmyMatch[2], 10);
      const yStr = dmyMatch[3];
      if (yStr.length === 2) {
        const yNum = parseInt(yStr, 10);
        year = yNum > 30 ? 1900 + yNum : 2000 + yNum;
      } else {
        year = parseInt(yStr, 10);
      }
    } else {
      return { normalized: clean, valid: false };
    }

    if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
      return { normalized: clean, valid: false };
    }

    const daysInMonth = new Date(year, month, 0).getDate();
    if (day > daysInMonth) {
      return { normalized: clean, valid: false };
    }

    const normalized = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { normalized, valid: true };
  }

  /**
   * Validates an Algerian or international phone number.
   */
  public static parsePhoneValue(rawInput: string): { normalized: string; valid: boolean } {
    if (!rawInput || typeof rawInput !== 'string') {
      return { normalized: '', valid: true };
    }
    const digitsAndPlus = normalizeArabicDigits(rawInput).replace(/[\s.\-()]/g, '').trim();
    if (!digitsAndPlus) return { normalized: '', valid: true };

    let normalized = digitsAndPlus;
    if (normalized.startsWith('+213')) {
      normalized = '0' + normalized.slice(4);
    } else if (normalized.startsWith('00213')) {
      normalized = '0' + normalized.slice(5);
    }

    const isValid = /^(0[567]\d{8}|0[234]\d{7,8})$/.test(normalized);
    return { normalized, valid: isValid };
  }

  /**
   * Normalizes gender from French, Arabic, or English tokens.
   * Returns '' when unknown — NEVER defaults to 'M'.
   */
  public static parseGenderValue(rawInput: string): 'M' | 'F' | '' {
    if (!rawInput || typeof rawInput !== 'string') return '';
    const trimmed = rawInput.trim();
    if (!trimmed) return '';

    if (/^(M|H|HOMME|MASCULIN|MALE|ذكر)$/i.test(trimmed)) return 'M';
    if (/^(F|FEMME|FEMININ|FÉMININ|FEMALE|أنثى|انثى)$/i.test(trimmed)) return 'F';
    return '';
  }

  /**
   * Normalizes time string (e.g. "9h30", "09:30", "١٤:٠٠") to "HH:MM".
   * Returns '' if invalid or missing — NEVER defaults to '09:00'.
   */
  public static parseTimeValue(rawInput: string): { normalized: string; valid: boolean } {
    if (!rawInput || typeof rawInput !== 'string') {
      return { normalized: '', valid: false };
    }
    const clean = normalizeArabicDigits(rawInput).trim().replace(/[hH]/, ':');
    const match = clean.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
    if (!match) {
      return { normalized: clean, valid: false };
    }
    return {
      normalized: `${match[1].padStart(2, '0')}:${match[2]}`,
      valid: true,
    };
  }

  /**
   * Stage 2: Parses isolated table lines into category records (single-page helper).
   */
  private static parseOcrTextToCategoryRows(category: ListCategory, text: string): any[] {
    const { headerLine, dataLines } = this.isolateTableRegionWithHeader(category, text);
    return this.parseIsolatedLinesToCategoryRows(category, dataLines, headerLine);
  }

  /**
   * Splits a raw delimited line (pipe/tab/semicolon) WITHOUT discarding empty cells,
   * and maps columns cleanly using header column positions when available.
   */
  private static splitPreservingEmptyColumns(
    line: string,
    expectedCols?: number,
    outerBorders?: { leadingPipe: boolean; trailingPipe: boolean }
  ): string[] {
    const parts = line.split(/[|\t;]/).map((c) => c.trim());
    const trimmed = line.trim();
    const stripLeading = outerBorders
      ? outerBorders.leadingPipe || (expectedCols !== undefined && parts.length > expectedCols)
      : trimmed.startsWith('|');
    const stripTrailing = outerBorders
      ? outerBorders.trailingPipe || (expectedCols !== undefined && parts.length > expectedCols)
      : trimmed.endsWith('|');

    if (stripLeading && parts.length > 0 && parts[0] === '') {
      parts.shift();
    }
    if (stripTrailing && parts.length > 0 && parts[parts.length - 1] === '') {
      parts.pop();
    }
    return parts;
  }

  /**
   * Parses isolated table lines into category rows without inventing missing clinical/financial values
   * and without shifting columns when intermediate cells are blank or contain punctuation.
   */
  private static parseIsolatedLinesToCategoryRows(
    category: ListCategory,
    tableLines: string[],
    headerLine: string | null = null
  ): any[] {
    const rows: any[] = [];
    const schemaFields = CATEGORY_DEFINITIONS[category].fields;

    // Build header column-index -> schemaKey map when delimited header exists
    let headerColMap: Array<string | '__INDEX__' | null> | null = null;
    const headerOuterBorders = headerLine
      ? {
          leadingPipe: headerLine.trim().startsWith('|'),
          trailingPipe: headerLine.trim().endsWith('|'),
        }
      : undefined;

    if (headerLine && /[|\t;]/.test(headerLine)) {
      const headerCols = this.splitPreservingEmptyColumns(headerLine);
      const mapped = headerCols.map((hc) => this.mapHeaderCellToSchemaKey(category, hc));
      if (mapped.filter((m) => m && m !== '__INDEX__').length >= 2) {
        headerColMap = mapped;
      }
    }

    for (const rawLine of tableLines) {
      const normalizedDigitsLine = normalizeArabicDigits(rawLine);

      // HEADER-ALIGNED EXTRACTION (preserves empty cells & all internal punctuation ':', '/', '-', '.', ',')
      if (headerColMap && /[|\t;]/.test(rawLine)) {
        const rawCols = this.splitPreservingEmptyColumns(
          normalizedDigitsLine,
          headerColMap.length,
          headerOuterBorders
        );
        const alignedCols =
          rawCols.length === headerColMap.length
            ? rawCols
            : rawCols.length < headerColMap.length && rawCols.length >= Math.max(2, headerColMap.length - 2)
            ? [...rawCols, ...Array(headerColMap.length - rawCols.length).fill('')]
            : null;
        if (alignedCols) {
          const rowObj: Record<string, any> = {};
          for (const f of schemaFields) rowObj[f.key] = '';
          let hasData = false;

          for (let c = 0; c < alignedCols.length; c++) {
            const key = headerColMap[c];
            if (!key || key === '__INDEX__') continue;
            let cellVal = alignedCols[c];
            if (cellVal === '-' || cellVal === '—') cellVal = '';
            if (cellVal) {
              hasData = true;
              rowObj[key] = this.normalizeExtractedFieldValue(category, key, cellVal);
            }
          }

          if (category === 'patients' && rowObj.wilaya && !rowObj.address) {
            rowObj.address = `Wilaya de ${rowObj.wilaya}`;
          }

          // Skip accidental header / summary rows
          const keyName = String(
            rowObj.lastName || rowObj.patientName || rowObj.brandName || rowObj.name || ''
          ).toUpperCase();
          if (keyName && this.EXCLUDED_NAME_TOKENS.has(keyName)) continue;

          const hasLeadingIdx =
            headerColMap[0] === '__INDEX__' && /^\d{1,4}$/.test(alignedCols[0] || '');

          if (hasData || hasLeadingIdx) {
            if (!hasData && hasLeadingIdx) {
              rowObj._uncertainFields = schemaFields.filter((f) => f.required).map((f) => f.key);
            }
            rows.push(rowObj);
            continue;
          }
        }
      }

      // NON-HEADER-ALIGNED DELIMITED OR POSITIONAL FALLBACK
      const hasLeadingIdxPrefix = /^\s*(?:n[°o]?\s*|رقم\s*)?[0-9]{1,4}\s*[.)|]/i.test(normalizedDigitsLine);
      // Strip leading row index safely ONLY if followed by delimiter/space-before-text (never strip 12/05/2026 or 09:30!)
      const line = normalizedDigitsLine
        .replace(/^\s*(?:n[°o]?\s*|رقم\s*)?[0-9]{1,4}\s*(?:[.)|]|\s+(?=[\p{L}\u0600-\u06FF]|PAT-|REF-))\s*/iu, '')
        .trim();

      if (line.length < 3) {
        if (hasLeadingIdxPrefix) {
          const blankRow: Record<string, any> = {
            _uncertainFields: schemaFields.filter((f) => f.required).map((f) => f.key),
          };
          for (const f of schemaFields) blankRow[f.key] = '';
          rows.push(blankRow);
        }
        continue;
      }

      // Preserve empty intermediate cells even when header wasn't matched!
      const rawDelimitedCols = /[|\t;]/.test(line)
        ? this.splitPreservingEmptyColumns(line)
        : [line];
      const nonEmptyDelimitedCols = rawDelimitedCols.filter((c) => c.length > 0);

      if (category === 'patients') {
        const refMatch = line.match(/(?:PAT|REF)-[A-Z0-9-]+/i);
        const reference = refMatch ? refMatch[0].toUpperCase() : '';

        const phoneMatch = line.match(/(?:\+213|00213|0)[234567][0-9]{7,8}/);
        const phone = phoneMatch ? this.parsePhoneValue(phoneMatch[0]).normalized : '';

        const dateTokenMatch = line.match(/\b(\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})\b/);
        const birthDate = dateTokenMatch ? this.parseDateValue(dateTokenMatch[1]).normalized : '';

        let gender: 'M' | 'F' | '' = '';
        if (/(?:^|[\s|,;])(F|FEMME|FEMININ|FÉMININ|FEMALE|أنثى|انثى)(?:$|[\s|,;])/i.test(line)) {
          gender = 'F';
        } else if (/(?:^|[\s|,;])(M|H|HOMME|MASCULIN|MALE|ذكر)(?:$|[\s|,;])/i.test(line)) {
          gender = 'M';
        }

        let wilaya = '';
        for (const w of this.ALGERIAN_WILAYAS) {
          const regex = new RegExp(`(?:^|[\\s|,;])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[\\s|,;])`, 'i');
          if (regex.test(line)) {
            wilaya = w === 'Boumerdes' ? 'Boumerdès' : w === 'Medea' ? 'Médéa' : w === 'Setif' ? 'Sétif' : w === 'Bejaia' ? 'Béjaïa' : w;
            break;
          }
        }
        if (!wilaya) {
          for (const [arName, frName] of Object.entries(this.ARABIC_WILAYAS_MAP)) {
            if (line.includes(arName)) {
              wilaya = frName;
              break;
            }
          }
        }

        let lastName = '';
        let firstName = '';

        const nonMetaCols = nonEmptyDelimitedCols.filter((col) => {
          if (reference && col.toUpperCase() === reference) return false;
          if (dateTokenMatch && col.includes(dateTokenMatch[1])) return false;
          if (phoneMatch && col.replace(/[\s.\-()]/g, '').includes(phoneMatch[0])) return false;
          if (this.parseGenderValue(col) !== '') return false;
          if (wilaya && col.toLowerCase() === wilaya.toLowerCase()) return false;
          for (const arW of Object.keys(this.ARABIC_WILAYAS_MAP)) {
            if (col === arW) return false;
          }
          if (/^[0-9]+$/.test(col)) return false;
          return true;
        });

        if (nonMetaCols.length >= 2 && nonEmptyDelimitedCols.length >= 3) {
          const candLast = nonMetaCols[0].replace(/[^\p{L}\s'-]/gu, '').trim();
          const candFirst = nonMetaCols[1].replace(/[^\p{L}\s'-]/gu, '').trim();
          if (candLast && !this.EXCLUDED_NAME_TOKENS.has(candLast.toUpperCase())) {
            lastName = isArabicText(candLast) ? candLast : candLast.toUpperCase();
          }
          if (candFirst && !this.EXCLUDED_NAME_TOKENS.has(candFirst.toUpperCase())) {
            firstName = candFirst;
          }
        }

        if (!lastName && !firstName) {
          let remaining = line;
          if (reference) remaining = remaining.replace(reference, ' ');
          if (phoneMatch) remaining = remaining.replace(phoneMatch[0], ' ');
          if (dateTokenMatch) remaining = remaining.replace(dateTokenMatch[0], ' ');
          if (wilaya) remaining = remaining.replace(new RegExp(wilaya.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
          for (const arW of Object.keys(this.ARABIC_WILAYAS_MAP)) {
            remaining = remaining.replace(arW, ' ');
          }
          remaining = remaining.replace(/(?:^|[\s|,;])(M|F|H|Homme|Femme|Masculin|Féminin|ذكر|أنثى|انثى)(?:$|[\s|,;])/gi, ' ');
          remaining = remaining.replace(/[|\t,;]/g, ' ').replace(/\s+/g, ' ').trim();

          const words = remaining
            .split(' ')
            .map((w) => w.trim().replace(/[^\p{L}'-]/gu, ''))
            .filter((w) => w.length > 1 && !this.EXCLUDED_NAME_TOKENS.has(w.toUpperCase()));

          if (words[0]) {
            lastName = isArabicText(words[0]) ? words[0] : words[0].toUpperCase();
          }
          firstName = words.slice(1).join(' ');
        }

        const hasValidRef = Boolean(reference && /^(?:PAT|REF)-/i.test(reference));
        const hasValidName = Boolean(lastName && lastName.length >= 2 && !this.EXCLUDED_NAME_TOKENS.has(lastName.toUpperCase()));
        const hasContactOrDate = Boolean(phone || birthDate);

        if (hasValidRef || (hasValidName && (firstName || hasContactOrDate))) {
          rows.push({
            reference: reference || '',
            lastName: lastName || '',
            firstName: firstName || '',
            birthDate: birthDate || '',
            gender: gender || '',
            phone: phone || '',
            email: '',
            address: wilaya ? `Wilaya de ${wilaya}` : '',
            wilaya: wilaya || '',
          });
        }
      } else {
        if (nonEmptyDelimitedCols.length === 0) {
          if (hasLeadingIdxPrefix) {
            const blankRow: Record<string, any> = {
              _uncertainFields: schemaFields.filter((f) => f.required).map((f) => f.key),
            };
            for (const f of schemaFields) blankRow[f.key] = '';
            rows.push(blankRow);
          }
          continue;
        }

        const dateInLineMatch = line.match(/\b(\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})\b/);
        const extractedDate = dateInLineMatch ? this.parseDateValue(dateInLineMatch[1]).normalized : '';

        if (category === 'consultations') {
          const refMatch = line.match(/PAT-[A-Z0-9-]+/i);
          const patientReference = refMatch ? refMatch[0].toUpperCase() : '';
          const nonRefParts = rawDelimitedCols.filter(
            (p) =>
              (!patientReference || p.toUpperCase() !== patientReference) &&
              (!dateInLineMatch || p !== dateInLineMatch[1])
          );
          const patientName = (nonRefParts[0] || '').trim();
          if (patientName && this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

          rows.push({
            patientReference,
            patientName,
            date: extractedDate,
            reason: nonRefParts[1] || '',
            diagnosis: nonRefParts[2] || '',
            clinicalExamination: nonRefParts[3] || '',
            observations: nonRefParts[4] || '',
            plannedTreatment: nonRefParts[5] || '',
            recommendations: nonRefParts[6] || '',
            followUpDate: '',
          });
        } else if (category === 'appointments') {
          const refMatch = line.match(/PAT-[A-Z0-9-]+/i);
          const patientReference = refMatch ? refMatch[0].toUpperCase() : '';
          const timeMatch = line.match(/\b([01]?\d|2[0-3])[:hH]([0-5]\d)\b/);
          const extractedTime = timeMatch ? this.parseTimeValue(timeMatch[0]).normalized : '';

          const remainingParts = rawDelimitedCols.filter(
            (p) =>
              (!patientReference || p.toUpperCase() !== patientReference) &&
              (!dateInLineMatch || p !== dateInLineMatch[1]) &&
              (!timeMatch || !p.includes(timeMatch[0]))
          );
          const patientName = (remainingParts[0] || '').trim();
          if (patientName && this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

          const durationCand = remainingParts.find((p) => /^\d{1,3}\s*(?:min|د)?$/i.test(p));
          const duration = durationCand ? parseInt(durationCand.replace(/\D/g, ''), 10) : '';
          const reasonParts = remainingParts.slice(1).filter((p) => p !== durationCand);

          rows.push({
            patientReference,
            patientName,
            date: extractedDate,
            time: extractedTime,
            duration: duration || '',
            reason: reasonParts[0] || '',
            status: reasonParts[1] || '',
          });
        } else if (category === 'prescriptions') {
          const refMatch = line.match(/PAT-[A-Z0-9-]+/i);
          const patientReference = refMatch ? refMatch[0].toUpperCase() : '';
          const nonMetaParts = rawDelimitedCols.filter(
            (p) =>
              (!patientReference || p.toUpperCase() !== patientReference) &&
              (!dateInLineMatch || p !== dateInLineMatch[1])
          );
          const patientName = (nonMetaParts[0] || '').trim();
          if (patientName && this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

          rows.push({
            patientReference,
            patientName,
            date: extractedDate,
            medicationName: nonMetaParts[1] || '',
            dci: nonMetaParts[2] || '',
            dosage: nonMetaParts[3] || '',
            form: '',
            quantity: '',
            posology: nonMetaParts[4] || '',
            duration: nonMetaParts[5] || '',
            instructions: nonMetaParts[6] || '',
          });
        } else if (category === 'medicines') {
          const brandName = (rawDelimitedCols[0] || '').trim();
          if (brandName && this.EXCLUDED_NAME_TOKENS.has(brandName.toUpperCase())) continue;

          rows.push({
            brandName,
            dci: rawDelimitedCols[1] || '',
            dosage: rawDelimitedCols[2] || '',
            form: rawDelimitedCols[3] || '',
            packaging: rawDelimitedCols[4] || '',
            laboratory: rawDelimitedCols[5] || '',
            registrationNumber: rawDelimitedCols[6] || '',
          });
        } else if (category === 'acts') {
          const name = (rawDelimitedCols[0] || '').trim();
          if (name && this.EXCLUDED_NAME_TOKENS.has(name.toUpperCase())) continue;
          const parsedCurrency = parseAlgerianCurrencyValue(rawDelimitedCols[1] || '');
          const priceVal =
            parsedCurrency.valid && parsedCurrency.value !== null && parsedCurrency.value > 0
              ? parsedCurrency.value
              : rawDelimitedCols[1] || '';

          rows.push({
            name,
            price: priceVal,
            description: rawDelimitedCols[2] || '',
          });
        } else if (category === 'payments') {
          const refMatch = line.match(/PAT-[A-Z0-9-]+/i);
          const patientReference = refMatch ? refMatch[0].toUpperCase() : '';
          const nonMetaParts = rawDelimitedCols.filter(
            (p) =>
              (!patientReference || p.toUpperCase() !== patientReference) &&
              (!dateInLineMatch || p !== dateInLineMatch[1])
          );
          const patientName = (nonMetaParts[0] || '').trim();
          if (patientName && this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

          let description = '';
          let amount: number | string = '';
          let amountPaid: number | string = '';
          let paymentMethod = '';

          for (let i = 1; i < nonMetaParts.length; i++) {
            const p = nonMetaParts[i];
            if (!p) continue;
            const parsedCur = parseAlgerianCurrencyValue(p);
            if (parsedCur.valid && parsedCur.value !== null) {
              if (amount === '') {
                amount = parsedCur.value;
              } else if (amountPaid === '') {
                amountPaid = parsedCur.value;
              }
            } else if (parsedCur.ambiguous && /(?:DA|DZD|دج|\d)/i.test(p) && amount === '') {
              amount = p;
            } else if (!description) {
              description = p;
            } else if (!paymentMethod) {
              paymentMethod = p;
            }
          }

          rows.push({
            patientReference,
            patientName,
            date: extractedDate,
            description,
            amount,
            amountPaid,
            paymentMethod,
            reference: '',
          });
        } else if (category === 'documents') {
          const refMatch = line.match(/PAT-[A-Z0-9-]+/i);
          const patientReference = refMatch ? refMatch[0].toUpperCase() : '';
          const nonMetaParts = rawDelimitedCols.filter(
            (p) =>
              (!patientReference || p.toUpperCase() !== patientReference) &&
              (!dateInLineMatch || p !== dateInLineMatch[1])
          );
          const patientName = (nonMetaParts[0] || '').trim();
          if (patientName && this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

          rows.push({
            patientReference,
            patientName,
            type: nonMetaParts[1] || '',
            date: extractedDate,
            title: nonMetaParts[2] || '',
            content: nonMetaParts[3] || '',
            doctorName: nonMetaParts[4] || '',
          });
        }
      }
    }

    return rows;
  }

  /**
   * Resolves a patient reference or name against existing patients in the database:
   * 1. Exact patientReference match first.
   * 2. Exact normalized full-name match ONLY when it uniquely identifies one patient.
   * 3. Multiple matches -> 'ambiguous' (requires manual selection / reference).
   * 4. No match -> 'unresolved' (prevents import until resolved).
   * 5. Never links to db.patients[0] or a fake placeholder patient ID.
   */
  public static resolvePatientMatch(
    row: { patientReference?: string; patientName?: string },
    existingPatients?: Patient[]
  ): PatientMatchResolution {
    const patients = (existingPatients || StorageRepository.getDatabase().patients || []).filter((p) => !p.archived);
    const refInput = String(row.patientReference || '').trim().toUpperCase();
    const nameInput = normalizeComparisonToken(row.patientName || '');

    if (refInput) {
      const refMatches = patients.filter((p) => (p.reference || '').trim().toUpperCase() === refInput);
      if (refMatches.length === 1) {
        return {
          status: 'matched',
          patient: refMatches[0],
          matchesCount: 1,
        };
      }
      if (refMatches.length > 1) {
        return {
          status: 'ambiguous',
          matchesCount: refMatches.length,
          reason: `Plusieurs patients partagent la référence "${refInput}".`,
        };
      }
    }

    if (nameInput) {
      const nameMatches = patients.filter((p) => {
        const lastFirst = normalizeComparisonToken(`${p.lastName} ${p.firstName}`);
        const firstLast = normalizeComparisonToken(`${p.firstName} ${p.lastName}`);
        return lastFirst === nameInput || firstLast === nameInput;
      });

      if (nameMatches.length === 1) {
        if (refInput && (nameMatches[0].reference || '').trim().toUpperCase() !== refInput) {
          return {
            status: 'unresolved',
            matchesCount: 0,
            reason: `La référence "${refInput}" ne correspond pas au patient "${nameMatches[0].lastName} ${nameMatches[0].firstName}" (${nameMatches[0].reference}).`,
          };
        }
        return {
          status: 'matched',
          patient: nameMatches[0],
          matchesCount: 1,
        };
      }

      if (nameMatches.length > 1) {
        return {
          status: 'ambiguous',
          matchesCount: nameMatches.length,
          reason: `Homonymie détectée : ${nameMatches.length} patients portent le nom "${row.patientName}". Veuillez renseigner la Réf. Patient exacte.`,
        };
      }
    }

    return {
      status: 'unresolved',
      matchesCount: 0,
      reason: `Patient introuvable dans la base ("${row.patientName || row.patientReference || 'Non renseigné'}").`,
    };
  }

  /**
   * Computes a normalized duplicate key for a row in any of the 8 categories
   */
  private static getDuplicateSignature(category: ListCategory, row: any, matchedPatientId?: string): string {
    const patientKey = matchedPatientId || normalizeComparisonToken(row.patientReference || row.patientName || '');

    switch (category) {
      case 'patients': {
        const fullName = normalizeComparisonToken(`${row.lastName || ''} ${row.firstName || ''}`);
        const birth = row.birthDate ? this.parseDateValue(String(row.birthDate)).normalized : '';
        return fullName ? `pat:${fullName}|${birth}` : '';
      }
      case 'consultations': {
        const date = row.date ? this.parseDateValue(String(row.date)).normalized : '';
        const reason = normalizeComparisonToken(row.reason || '');
        const diag = normalizeComparisonToken(row.diagnosis || '');
        if (!patientKey || !date) return '';
        return `cons:${patientKey}|${date}|${reason}|${diag}`;
      }
      case 'appointments': {
        const date = row.date ? this.parseDateValue(String(row.date)).normalized : '';
        const time = row.time ? this.parseTimeValue(String(row.time)).normalized : '';
        if (!patientKey || !date || !time) return '';
        return `appt:${patientKey}|${date}|${time}`;
      }
      case 'prescriptions': {
        const date = row.date ? this.parseDateValue(String(row.date)).normalized : '';
        const med = normalizeComparisonToken(row.medicationName || '');
        const dosage = normalizeComparisonToken(row.dosage || '');
        if (!patientKey || !date || !med) return '';
        return `rx:${patientKey}|${date}|${med}|${dosage}`;
      }
      case 'documents': {
        const date = row.date ? this.parseDateValue(String(row.date)).normalized : '';
        const type = normalizeComparisonToken(row.type || '');
        const title = normalizeComparisonToken(row.title || '');
        if (!patientKey || !date || !title) return '';
        return `doc:${patientKey}|${date}|${type}|${title}`;
      }
      case 'payments': {
        const date = row.date ? this.parseDateValue(String(row.date)).normalized : '';
        const amountNum = Number(row.amount);
        const desc = normalizeComparisonToken(row.description || '');
        if (!patientKey || !date || isNaN(amountNum) || amountNum <= 0) return '';
        return `pay:${patientKey}|${date}|${amountNum}|${desc}`;
      }
      case 'medicines': {
        const brand = normalizeComparisonToken(row.brandName || '');
        const dosage = normalizeComparisonToken(row.dosage || '');
        const form = normalizeComparisonToken(row.form || '');
        if (!brand) return '';
        return `med:${brand}|${dosage}|${form}`;
      }
      case 'acts': {
        const name = normalizeComparisonToken(row.name || '');
        if (!name) return '';
        return `act:${name}`;
      }
    }
  }

  /**
   * Checks if a row duplicates an existing record in the database across all 8 categories
   */
  private static checkDatabaseDuplicate(
    category: ListCategory,
    row: any,
    existingDb: DatabaseSchema,
    matchedPatientId?: string
  ): { isDuplicate: boolean; reason?: string } {
    if (category === 'patients') {
      const refUpper = String(row.reference || '').trim().toUpperCase();
      const phoneParsed = this.parsePhoneValue(String(row.phone || ''));
      const phoneClean = phoneParsed.valid ? phoneParsed.normalized : '';
      const fullName = normalizeComparisonToken(`${row.lastName || ''} ${row.firstName || ''}`);
      const reverseName = normalizeComparisonToken(`${row.firstName || ''} ${row.lastName || ''}`);
      const birthNorm = row.birthDate ? this.parseDateValue(String(row.birthDate)).normalized : '';

      for (const p of existingDb.patients || []) {
        if (p.archived) continue;
        if (refUpper && (p.reference || '').trim().toUpperCase() === refUpper) {
          return { isDuplicate: true, reason: `Référence patient existante (${refUpper})` };
        }
        const existingPhone = this.parsePhoneValue(p.phone || '').normalized;
        if (phoneClean && existingPhone && existingPhone === phoneClean) {
          return { isDuplicate: true, reason: `Numéro de téléphone déjà attribué (${phoneClean})` };
        }
        const pFull = normalizeComparisonToken(`${p.lastName} ${p.firstName}`);
        if (fullName && (pFull === fullName || pFull === reverseName)) {
          const pBirth = p.birthDate ? this.parseDateValue(p.birthDate).normalized : '';
          if (!birthNorm || !pBirth || birthNorm === pBirth) {
            return { isDuplicate: true, reason: `Patient homonyme déjà enregistré (${p.lastName} ${p.firstName})` };
          }
        }
      }
      return { isDuplicate: false };
    }

    if (category === 'consultations') {
      const dateNorm = row.date ? this.parseDateValue(String(row.date)).normalized : '';
      const reasonNorm = normalizeComparisonToken(row.reason || '');
      const diagNorm = normalizeComparisonToken(row.diagnosis || '');
      if (!dateNorm) return { isDuplicate: false };

      for (const c of existingDb.consultations || []) {
        if (c.archived) continue;
        const cDate = (c.date || '').slice(0, 10);
        const samePatient =
          (matchedPatientId && c.patientId === matchedPatientId) ||
          normalizeComparisonToken(c.patientName || '') === normalizeComparisonToken(row.patientName || '');
        if (
          samePatient &&
          cDate === dateNorm &&
          normalizeComparisonToken(c.reason || '') === reasonNorm &&
          normalizeComparisonToken(c.diagnosis || '') === diagNorm
        ) {
          return { isDuplicate: true, reason: 'Consultation identique déjà enregistrée à cette date' };
        }
      }
      return { isDuplicate: false };
    }

    if (category === 'appointments') {
      const dateNorm = row.date ? this.parseDateValue(String(row.date)).normalized : '';
      const timeNorm = row.time ? this.parseTimeValue(String(row.time)).normalized : '';
      if (!dateNorm || !timeNorm) return { isDuplicate: false };

      for (const a of existingDb.appointments || []) {
        if (a.archived || a.status === 'CANCELLED') continue;
        const aTime = this.parseTimeValue(a.startTime || a.time || '').normalized;
        const samePatient =
          (matchedPatientId && a.patientId === matchedPatientId) ||
          normalizeComparisonToken(a.patientName || '') === normalizeComparisonToken(row.patientName || '');
        if (samePatient && a.date === dateNorm && aTime === timeNorm) {
          return { isDuplicate: true, reason: `Rendez-vous déjà existant le ${dateNorm} à ${timeNorm}` };
        }
      }
      return { isDuplicate: false };
    }

    if (category === 'prescriptions') {
      const dateNorm = row.date ? this.parseDateValue(String(row.date)).normalized : '';
      const medNorm = normalizeComparisonToken(row.medicationName || '');
      const dosageNorm = normalizeComparisonToken(row.dosage || '');
      if (!dateNorm || !medNorm) return { isDuplicate: false };

      for (const rx of existingDb.prescriptions || []) {
        if (rx.archived) continue;
        const rxDate = (rx.date || '').slice(0, 10);
        const samePatient =
          (matchedPatientId && rx.patientId === matchedPatientId) ||
          normalizeComparisonToken(rx.patientName || '') === normalizeComparisonToken(row.patientName || '');
        if (samePatient && rxDate === dateNorm) {
          const hasSameItem = (rx.items || []).some(
            (item) =>
              normalizeComparisonToken(item.medicationName || '') === medNorm &&
              (!dosageNorm || normalizeComparisonToken(item.dosage || '') === dosageNorm)
          );
          if (hasSameItem) {
            return { isDuplicate: true, reason: 'Ordonnance identique déjà enregistrée' };
          }
        }
      }
      return { isDuplicate: false };
    }

    if (category === 'documents') {
      const dateNorm = row.date ? this.parseDateValue(String(row.date)).normalized : '';
      const typeNorm = normalizeComparisonToken(row.type || '');
      const titleNorm = normalizeComparisonToken(row.title || '');
      if (!dateNorm || !titleNorm) return { isDuplicate: false };

      for (const d of existingDb.medicalDocuments || []) {
        if (d.archived) continue;
        const dDate = (d.date || '').slice(0, 10);
        const samePatient =
          (matchedPatientId && d.patientId === matchedPatientId) ||
          normalizeComparisonToken(d.patientName || '') === normalizeComparisonToken(row.patientName || '');
        if (
          samePatient &&
          dDate === dateNorm &&
          normalizeComparisonToken(d.type || '') === typeNorm &&
          normalizeComparisonToken(d.title || '') === titleNorm
        ) {
          return { isDuplicate: true, reason: 'Document médical identique déjà enregistré' };
        }
      }
      return { isDuplicate: false };
    }

    if (category === 'payments') {
      const dateNorm = row.date ? this.parseDateValue(String(row.date)).normalized : '';
      const amountNum = Number(row.amount);
      const descNorm = normalizeComparisonToken(row.description || '');
      const refUpper = String(row.reference || '').trim().toUpperCase();
      if (!dateNorm || isNaN(amountNum) || amountNum <= 0) return { isDuplicate: false };

      for (const b of existingDb.billingRecords || (existingDb as any).billing || []) {
        if (b.archived) continue;
        const bDate = (b.date || '').slice(0, 10);
        const samePatient =
          (matchedPatientId && b.patientId === matchedPatientId) ||
          normalizeComparisonToken(b.patientName || '') === normalizeComparisonToken(row.patientName || '');
        const bDesc = normalizeComparisonToken(
          (b.acts || []).map((a: any) => a.actName || a.name || '').join(' ') || b.notes || ''
        );
        const bNotesUpper = String(b.notes || '').toUpperCase();
        if (refUpper && bNotesUpper.includes(refUpper)) {
          return { isDuplicate: true, reason: `Paiement identique déjà enregistré (réf. ${refUpper})` };
        }
        if (
          samePatient &&
          bDate === dateNorm &&
          Number(b.totalAmount) === amountNum &&
          (!descNorm || !bDesc || bDesc.includes(descNorm) || descNorm.includes(bDesc))
        ) {
          return { isDuplicate: true, reason: `Paiement identique déjà enregistré (${amountNum} DA le ${dateNorm})` };
        }
      }
      return { isDuplicate: false };
    }

    if (category === 'medicines') {
      const brandNorm = normalizeComparisonToken(row.brandName || '');
      const dosageNorm = normalizeComparisonToken(row.dosage || '');
      const formNorm = normalizeComparisonToken(row.form || '');
      if (!brandNorm) return { isDuplicate: false };

      for (const m of existingDb.medications || []) {
        if (m.archived) continue;
        const mBrand = normalizeComparisonToken(m.brandName || m.commercialName || '');
        const mDosage = normalizeComparisonToken(m.dosage || m.strength || '');
        const mForm = normalizeComparisonToken(m.form || '');
        if (mBrand === brandNorm && mDosage === dosageNorm && (!formNorm || !mForm || mForm === formNorm)) {
          return { isDuplicate: true, reason: `Médicament déjà présent au catalogue (${m.brandName})` };
        }
      }
      return { isDuplicate: false };
    }

    if (category === 'acts') {
      const nameNorm = normalizeComparisonToken(row.name || '');
      if (!nameNorm) return { isDuplicate: false };

      for (const a of existingDb.medicalActs || []) {
        if (a.archived) continue;
        if (normalizeComparisonToken(a.name || '') === nameNorm) {
          return { isDuplicate: true, reason: `Acte médical déjà présent (${a.name})` };
        }
      }
      return { isDuplicate: false };
    }

    return { isDuplicate: false };
  }

  /**
   * Validates a single row according to strict medical and financial rules,
   * returning normalized field values, deterministic uncertain fields, and patient match metadata.
   */
  private static validateSingleRow(
    category: ListCategory,
    raw: any,
    existingPatients: Patient[]
  ): {
    rowData: Record<string, any>;
    uncertainFields: string[];
    patientMatch?: PatientMatchResolution;
  } {
    const schema = CATEGORY_DEFINITIONS[category];
    const uncertain = new Set<string>();
    const rowData: Record<string, any> = {};

    for (const field of schema.fields) {
      const val = raw[field.key];
      if (val === undefined || val === null || String(val).trim() === '') {
        if (field.required) {
          uncertain.add(field.key);
        }
        rowData[field.key] = '';
      } else {
        const cleanedVal = typeof val === 'string' ? val.trim() : val;
        rowData[field.key] = cleanedVal;
        if (
          typeof cleanedVal === 'string' &&
          /(?:\?\?\?|\[illisible\]|\billisible\b|غير واضح|\[\?\])/i.test(cleanedVal)
        ) {
          uncertain.add(field.key);
        }
      }
    }

    let patientMatch: PatientMatchResolution | undefined;

    if (category === 'patients') {
      const lastName = String(rowData.lastName || '').trim();
      const firstName = String(rowData.firstName || '').trim();
      if (!lastName || lastName.length < 2 || this.EXCLUDED_NAME_TOKENS.has(lastName.toUpperCase())) {
        uncertain.add('lastName');
      }
      if (!firstName || firstName.length < 2 || this.EXCLUDED_NAME_TOKENS.has(firstName.toUpperCase())) {
        uncertain.add('firstName');
      }

      const genderNorm = this.parseGenderValue(String(rowData.gender || ''));
      rowData.gender = genderNorm;
      if (!genderNorm) {
        uncertain.add('gender');
      }

      if (rowData.birthDate) {
        const parsedBirth = this.parseDateValue(String(rowData.birthDate));
        rowData.birthDate = parsedBirth.normalized;
        const todayIso = new Date().toISOString().slice(0, 10);
        if (!parsedBirth.valid || parsedBirth.normalized > todayIso) {
          uncertain.add('birthDate');
        }
      }

      if (rowData.phone) {
        const parsedPhone = this.parsePhoneValue(String(rowData.phone));
        rowData.phone = parsedPhone.normalized;
        if (!parsedPhone.valid) {
          uncertain.add('phone');
        }
      }
    } else if (
      category === 'consultations' ||
      category === 'appointments' ||
      category === 'prescriptions' ||
      category === 'documents' ||
      category === 'payments'
    ) {
      const explicitPatient =
        raw._matchedPatientId
          ? existingPatients.find((p) => p.id === raw._matchedPatientId)
          : undefined;

      patientMatch = explicitPatient
        ? { status: 'matched', patient: explicitPatient, matchesCount: 1 }
        : this.resolvePatientMatch(
            {
              patientReference: rowData.patientReference,
              patientName: rowData.patientName,
            },
            existingPatients
          );

      if (patientMatch.status !== 'matched') {
        uncertain.add('patientName');
        if (rowData.patientReference) {
          uncertain.add('patientReference');
        }
      } else if (patientMatch.patient) {
        if (!rowData.patientReference) {
          rowData.patientReference = patientMatch.patient.reference;
        }
        if (!rowData.patientName) {
          rowData.patientName = `${patientMatch.patient.lastName} ${patientMatch.patient.firstName}`.trim();
          uncertain.delete('patientName');
        }
      }

      if (!rowData.date) {
        uncertain.add('date');
      } else {
        const parsedDate = this.parseDateValue(String(rowData.date));
        rowData.date = parsedDate.normalized;
        if (!parsedDate.valid) {
          uncertain.add('date');
        }
      }

      if (category === 'consultations') {
        if (!rowData.reason || String(rowData.reason).trim().length < 2) {
          uncertain.add('reason');
        }
        if (!rowData.diagnosis || String(rowData.diagnosis).trim().length < 2) {
          uncertain.add('diagnosis');
        }
        if (rowData.followUpDate) {
          const parsedFollowUp = this.parseDateValue(String(rowData.followUpDate));
          rowData.followUpDate = parsedFollowUp.normalized;
          if (!parsedFollowUp.valid) {
            uncertain.add('followUpDate');
          }
        }
      } else if (category === 'appointments') {
        if (!rowData.time) {
          uncertain.add('time');
        } else {
          const parsedTime = this.parseTimeValue(String(rowData.time));
          rowData.time = parsedTime.normalized;
          if (!parsedTime.valid) {
            uncertain.add('time');
          }
        }
      } else if (category === 'prescriptions') {
        if (!rowData.medicationName || String(rowData.medicationName).trim().length < 2) {
          uncertain.add('medicationName');
        }
        if (!rowData.dosage || String(rowData.dosage).trim().length === 0) {
          uncertain.add('dosage');
        }
      } else if (category === 'documents') {
        if (!rowData.type || String(rowData.type).trim().length < 2) {
          uncertain.add('type');
        }
        if (!rowData.title || String(rowData.title).trim().length < 2) {
          uncertain.add('title');
        }
      } else if (category === 'payments') {
        if (!rowData.description || String(rowData.description).trim().length < 2) {
          uncertain.add('description');
        }
        const parsedAmount = parseAlgerianCurrencyValue(rowData.amount);
        if (!parsedAmount.valid || parsedAmount.value === null || parsedAmount.value <= 0) {
          uncertain.add('amount');
        } else {
          rowData.amount = parsedAmount.value;
        }

        if (rowData.amountPaid !== '' && rowData.amountPaid !== undefined && rowData.amountPaid !== null) {
          const parsedPaid = parseAlgerianCurrencyValue(rowData.amountPaid);
          if (
            !parsedPaid.valid ||
            parsedPaid.value === null ||
            parsedPaid.value < 0 ||
            (parsedAmount.valid && parsedAmount.value !== null && parsedPaid.value > parsedAmount.value)
          ) {
            uncertain.add('amountPaid');
          } else {
            rowData.amountPaid = parsedPaid.value;
          }
        }
      }
    } else if (category === 'medicines') {
      if (!rowData.brandName || String(rowData.brandName).trim().length < 2) {
        uncertain.add('brandName');
      }
    } else if (category === 'acts') {
      if (!rowData.name || String(rowData.name).trim().length < 2) {
        uncertain.add('name');
      }
      const parsedPrice = parseAlgerianCurrencyValue(rowData.price);
      if (!parsedPrice.valid || parsedPrice.value === null || parsedPrice.value <= 0) {
        uncertain.add('price');
      } else {
        rowData.price = parsedPrice.value;
      }
    }

    return {
      rowData,
      uncertainFields: Array.from(uncertain),
      patientMatch,
    };
  }

  /**
   * Format, validate, and check duplicate rows against existing database AND within the batch itself.
   * Preserves AI & OCR uncertainty flags and computes the union with deterministic validation.
   * Duplicate and incomplete/uncertain rows are unchecked by default (_selected: false).
   */
  public static formatAndValidateRows(category: ListCategory, rawRows: any[]): ExtractionResult {
    return this.recalculateRowValidationAndDuplicates(category, rawRows, undefined, true);
  }

  /**
   * Recalculates validation (_uncertainFields as UNION of AI/OCR uncertainties + deterministic failures,
   * patient matching), duplicate flags (_isDuplicate) across both database and batch, and summary counts
   * whenever rows are extracted, edited, added, or deleted.
   */
  public static recalculateRowValidationAndDuplicates(
    category: ListCategory,
    rowsInput: any[],
    existingDbInput?: DatabaseSchema,
    isInitialExtraction = false
  ): ExtractionResult {
    const schema = CATEGORY_DEFINITIONS[category];
    const existingDb = existingDbInput || StorageRepository.getDatabase();
    const existingPatients = (existingDb.patients || []).filter((p) => !p.archived);
    const schemaKeys = new Set(schema.fields.map((f) => f.key));

    const seenBatchSignatures = new Map<string, { page?: number; row?: number; index: number }>();
    const seenBatchRefs = new Map<string, { page?: number; row?: number; index: number }>();
    const seenBatchPhones = new Map<string, { page?: number; row?: number; index: number }>();

    const formattedRows: ExtractedRecordRow[] = rowsInput.map((raw, idx) => {
      const prevUncertainCount = Array.isArray(raw._uncertainFields) ? raw._uncertainFields.length : 0;
      const prevIsDuplicate = Boolean(raw._isDuplicate);

      const { rowData, uncertainFields: deterministicUncertain, patientMatch } = this.validateSingleRow(
        category,
        raw,
        existingPatients
      );

      // Preserve AI-flagged & OCR-flagged uncertain fields unless user manually edited or explicitly confirmed after review
      const editedFields = new Set<string>(Array.isArray(raw._editedFields) ? raw._editedFields : []);
      const prevSnapshot: Record<string, string> =
        raw._uncertainSnapshot && typeof raw._uncertainSnapshot === 'object' ? { ...raw._uncertainSnapshot } : {};

      const manuallyConfirmed = Boolean(raw._manuallyConfirmed) && deterministicUncertain.length === 0;
      const extractionOrigin: 'remote_ai' | 'local_ocr' | undefined = raw._extractionOrigin;

      const initialAiUncertain: string[] = manuallyConfirmed
        ? []
        : isInitialExtraction
        ? Array.isArray(raw._aiUncertainFields)
          ? raw._aiUncertainFields
          : Array.isArray(raw._uncertainFields) && !Array.isArray(raw._ocrUncertainFields)
          ? raw._uncertainFields
          : []
        : Array.isArray(raw._aiUncertainFields)
        ? raw._aiUncertainFields
        : [];

      const initialOcrUncertain: string[] = manuallyConfirmed
        ? []
        : isInitialExtraction
        ? Array.isArray(raw._ocrUncertainFields)
          ? raw._ocrUncertainFields
          : []
        : Array.isArray(raw._ocrUncertainFields)
        ? raw._ocrUncertainFields
        : [];

      if (isInitialExtraction && !manuallyConfirmed) {
        for (const k of [...initialAiUncertain, ...initialOcrUncertain]) {
          if (schemaKeys.has(k) && prevSnapshot[k] === undefined) {
            prevSnapshot[k] = String(rowData[k] ?? '');
          }
        }
      }

      const filterRemainingUncertain = (list: string[]): string[] => {
        if (manuallyConfirmed) return [];
        return list
          .filter((k) => schemaKeys.has(k))
          .filter((k) => {
            if (isInitialExtraction) return true;
            if (editedFields.has(k)) return false;
            const currentVal = String(rowData[k] ?? '');
            if (prevSnapshot[k] !== undefined && currentVal !== prevSnapshot[k]) {
              editedFields.add(k);
              return false;
            }
            return true;
          });
      };

      const remainingAiUncertain = filterRemainingUncertain(initialAiUncertain);
      const remainingOcrUncertain = filterRemainingUncertain(initialOcrUncertain);

      const finalUncertainSet = new Set<string>([
        ...remainingAiUncertain,
        ...remainingOcrUncertain,
        ...deterministicUncertain,
      ]);
      const mergedUncertainFields = Array.from(finalUncertainSet);

      let manualReviewStatus: ManualReviewStatus;
      if (deterministicUncertain.length > 0) {
        manualReviewStatus = 'invalid_for_import';
      } else if (mergedUncertainFields.length > 0) {
        manualReviewStatus = 'needs_correction';
      } else if (manuallyConfirmed) {
        manualReviewStatus = 'manually_reviewed';
      } else if (extractionOrigin === 'local_ocr') {
        manualReviewStatus = 'ocr_only';
      } else {
        manualReviewStatus = 'ai_verified';
      }

      // 1. Check duplicate against existing database
      const dbDup = this.checkDatabaseDuplicate(
        category,
        rowData,
        existingDb,
        patientMatch?.patient?.id
      );

      let isDuplicate = dbDup.isDuplicate;
      let duplicateReason = dbDup.reason;

      // 2. Check duplicate within the current batch itself
      const formatOrigin = (origin: { page?: number; row?: number; index: number }): string => {
        if (typeof origin.page === 'number' && typeof origin.row === 'number') {
          return `page ${origin.page}, ligne ${origin.row}`;
        }
        return `ligne ${origin.row ?? origin.index + 1}`;
      };

      const batchSig = this.getDuplicateSignature(category, rowData, patientMatch?.patient?.id);
      if (!isDuplicate && batchSig) {
        const firstOrigin = seenBatchSignatures.get(batchSig);
        if (firstOrigin) {
          isDuplicate = true;
          duplicateReason = `Doublon détecté dans le lot extrait (identique à ${formatOrigin(firstOrigin)})`;
        }
      }
      if (batchSig && !seenBatchSignatures.has(batchSig)) {
        seenBatchSignatures.set(batchSig, {
          page: raw._sourcePage,
          row: raw._sourceRowNumber,
          index: idx,
        });
      }

      if (category === 'patients') {
        const refUpper = String(rowData.reference || '').trim().toUpperCase();
        const phoneNorm = rowData.phone ? String(rowData.phone).trim() : '';
        if (!isDuplicate && refUpper && seenBatchRefs.has(refUpper)) {
          const firstRefOrigin = seenBatchRefs.get(refUpper)!;
          isDuplicate = true;
          duplicateReason = `Référence en doublon dans le lot (${refUpper}, voir ${formatOrigin(firstRefOrigin)})`;
        }
        if (!isDuplicate && phoneNorm && seenBatchPhones.has(phoneNorm)) {
          const firstPhoneOrigin = seenBatchPhones.get(phoneNorm)!;
          isDuplicate = true;
          duplicateReason = `Téléphone en doublon dans le lot (${phoneNorm}, voir ${formatOrigin(firstPhoneOrigin)})`;
        }
        if (refUpper && !seenBatchRefs.has(refUpper)) {
          seenBatchRefs.set(refUpper, {
            page: raw._sourcePage,
            row: raw._sourceRowNumber,
            index: idx,
          });
        }
        if (phoneNorm && !seenBatchPhones.has(phoneNorm)) {
          seenBatchPhones.set(phoneNorm, {
            page: raw._sourcePage,
            row: raw._sourceRowNumber,
            index: idx,
          });
        }
      }

      // Incomplete / AI-flagged uncertain / invalid rows are ALWAYS unchecked (_selected: false)
      let selected = true;
      if (mergedUncertainFields.length > 0) {
        selected = false;
      } else if (isInitialExtraction) {
        selected = !isDuplicate;
      } else {
        if (!prevIsDuplicate && isDuplicate) {
          selected = false;
        } else if (prevUncertainCount > 0 && mergedUncertainFields.length === 0 && !isDuplicate) {
          selected = true;
        } else if (typeof raw._selected === 'boolean') {
          selected = raw._selected;
        } else {
          selected = !isDuplicate;
        }
      }

      return {
        _rowId: raw._rowId || `row-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        _selected: selected,
        _uncertainFields: mergedUncertainFields,
        _aiUncertainFields: remainingAiUncertain,
        _ocrUncertainFields: remainingOcrUncertain,
        _editedFields: Array.from(editedFields),
        _uncertainSnapshot: prevSnapshot,
        _sourcePage: raw._sourcePage,
        _sourceRowNumber: raw._sourceRowNumber,
        _isDuplicate: isDuplicate,
        _duplicateReason: duplicateReason,
        _patientMatchStatus: patientMatch?.status,
        _patientMatchReason: patientMatch?.reason,
        _matchedPatientId: patientMatch?.patient?.id,
        _manuallyConfirmed: manuallyConfirmed,
        _manuallyConfirmedAt: manuallyConfirmed ? raw._manuallyConfirmedAt : undefined,
        _manualReviewStatus: manualReviewStatus,
        _extractionOrigin: extractionOrigin,
        ...rowData,
      };
    });

    const totalDetected = formattedRows.length;
    const uncertainCount = formattedRows.filter((r) => r._uncertainFields.length > 0).length;
    const duplicateCount = formattedRows.filter((r) => r._isDuplicate).length;
    const validCount = formattedRows.filter((r) => r._uncertainFields.length === 0 && !r._isDuplicate).length;

    const summaryMessage = `Analyse terminée — ${schema.labelFr} : ${totalDetected} ${
      totalDetected === 1 ? 'ligne détectée' : 'lignes détectées'
    } (${validCount} ${validCount <= 1 ? 'valide' : 'valides'}, ${uncertainCount} à vérifier, ${duplicateCount} ${
      duplicateCount <= 1 ? 'doublon' : 'doublons'
    }).`;

    return {
      category,
      totalDetected,
      validCount,
      uncertainCount,
      duplicateCount,
      rows: formattedRows,
      summaryMessage,
      tableFound: true,
    };
  }

  /**
   * Returns field-level & patient-match blocking issues explaining why a row needs review or cannot be imported.
   */
  public static getRowBlockingIssues(
    category: ListCategory,
    row: Record<string, any>,
    existingPatientsInput?: Patient[]
  ): RowBlockingIssue[] {
    const schema = CATEGORY_DEFINITIONS[category];
    const existingPatients =
      existingPatientsInput || (StorageRepository.getDatabase().patients || []).filter((p) => !p.archived);
    const validation = this.validateSingleRow(category, row, existingPatients);
    const deterministicSet = new Set(validation.uncertainFields);
    const aiSet = new Set(Array.isArray(row._aiUncertainFields) ? row._aiUncertainFields : []);
    const ocrSet = new Set(Array.isArray(row._ocrUncertainFields) ? row._ocrUncertainFields : []);
    const issues: RowBlockingIssue[] = [];

    for (const f of schema.fields) {
      const val = String(validation.rowData[f.key] ?? '').trim();
      if (deterministicSet.has(f.key)) {
        if ((f.key === 'patientName' || f.key === 'patientReference') && validation.patientMatch && validation.patientMatch.status !== 'matched') {
          if (f.key === 'patientName') {
            issues.push({
              fieldKey: 'patientName',
              label: f.labelFr,
              reason: validation.patientMatch.reason || 'Patient non résolu — sélectionnez un patient existant.',
              severity: 'error',
            });
          }
          continue;
        }
        let reason = `${f.labelFr} invalide ou illisible.`;
        if (!val && f.required) {
          reason = `Champ obligatoire "${f.labelFr}" manquant.`;
        } else if (f.type === 'date' && val) {
          reason = `Date invalide pour "${f.labelFr}" (format attendu : AAAA-MM-JJ).`;
        } else if (f.key === 'time') {
          reason = !val ? 'Heure obligatoire manquante.' : 'Heure invalide (format attendu : HH:mm).';
        } else if (f.key === 'amount' || f.key === 'price') {
          reason = 'Montant numérique positif obligatoire.';
        } else if (f.key === 'amountPaid') {
          reason = 'Montant payé invalide ou supérieur au montant total.';
        } else if (f.key === 'gender') {
          reason = 'Sexe obligatoire (M ou F).';
        }
        issues.push({ fieldKey: f.key, label: f.labelFr, reason, severity: 'error' });
      } else if (ocrSet.has(f.key) || aiSet.has(f.key)) {
        issues.push({
          fieldKey: f.key,
          label: f.labelFr,
          reason: ocrSet.has(f.key)
            ? `Désaccord détecté entre IA et OCR sur "${f.labelFr}". Vérifiez la valeur sur l'image.`
            : `Cellule "${f.labelFr}" signalée incertaine par l'extraction. Vérifiez sur l'image.`,
          severity: 'warning',
        });
      }
    }

    return issues;
  }

  /**
   * Searches clinic patients cleanly for the manual Row Review patient picker (never auto-selects approximate matches).
   */
  public static searchPatientsForReview(query: string, existingPatientsInput?: Patient[]): Patient[] {
    const patients =
      existingPatientsInput || (StorageRepository.getDatabase().patients || []).filter((p) => !p.archived);
    const normQuery = normalizeComparisonToken(query || '');
    if (!normQuery) return patients.slice(0, 25);

    const tokens = normQuery.split(' ').filter(Boolean);
    return patients
      .filter((p) => {
        const hay = normalizeComparisonToken(`${p.reference || ''} ${p.lastName} ${p.firstName} ${p.phone || ''}`);
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 25);
  }

  /**
   * Explicitly binds an existing clinic patient to a row during manual review.
   */
  public static assignPatientToRow(
    category: ListCategory,
    rows: ExtractedRecordRow[],
    rowId: string,
    patient: Patient,
    existingDbInput?: DatabaseSchema
  ): ExtractionResult {
    const updated = rows.map((r) => {
      if (r._rowId !== rowId) return r;
      const nextEdited = Array.from(new Set([...(r._editedFields || []), 'patientReference', 'patientName']));
      return {
        ...r,
        patientReference: patient.reference || r.patientReference || '',
        patientName: `${patient.lastName.toUpperCase()} ${patient.firstName}`.trim(),
        _matchedPatientId: patient.id,
        _patientMatchStatus: 'matched' as const,
        _patientMatchReason: undefined,
        _editedFields: nextEdited,
      };
    });
    return this.recalculateRowValidationAndDuplicates(category, updated, existingDbInput, false);
  }

  /**
   * Splits an extracted patient display name (e.g. "BENALI Karim") into lastName & firstName.
   */
  public static splitPatientDisplayName(rawName: string): { lastName: string; firstName: string } {
    const cleaned = String(rawName || '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return { lastName: '', firstName: '' };
    const parts = cleaned.split(' ');
    if (parts.length === 1) {
      return { lastName: parts[0].toUpperCase(), firstName: parts[0] };
    }
    return {
      lastName: parts[0].toUpperCase(),
      firstName: parts.slice(1).join(' '),
    };
  }

  /**
   * Creates confirmed missing patients in StorageRepository and links them to their rows.
   */
  public static async createAndAssignPatients(
    category: ListCategory,
    rows: ExtractedRecordRow[],
    entries: Array<{
      lastName: string;
      firstName: string;
      gender: 'M' | 'F';
      preferredReference?: string;
      birthDate?: string;
      phone?: string;
      rowIds: string[];
    }>
  ): Promise<{
    result: ExtractionResult;
    createdPatients: Patient[];
    errors: string[];
  }> {
    const createdPatients: Patient[] = [];
    const errors: string[] = [];
    const rowBindings = new Map<string, Patient>();

    for (const entry of entries) {
      const lastName = String(entry.lastName || '').trim().toUpperCase();
      const firstName = String(entry.firstName || '').trim();
      if (lastName.length < 2 || firstName.length < 2) {
        errors.push(`Nom et prénom valides requis pour "${lastName} ${firstName}".`);
        continue;
      }

      const addRes = await StorageRepository.addPatient({
        firstName,
        lastName,
        birthDate: entry.birthDate?.trim() || '',
        gender: entry.gender === 'F' ? 'F' : 'M',
        phone: entry.phone?.trim() || '',
      });

      if (!addRes.success || !addRes.data) {
        errors.push(addRes.error || `Impossible de créer le patient ${lastName} ${firstName}.`);
        continue;
      }

      let finalPatient = addRes.data;
      const preferredRef = String(entry.preferredReference || '').trim().toUpperCase();
      if (preferredRef) {
        const dbNow = StorageRepository.getDatabase();
        const refTaken = (dbNow.patients || []).some(
          (p) =>
            !p.archived &&
            p.id !== finalPatient.id &&
            String(p.reference || '').trim().toUpperCase() === preferredRef
        );
        if (!refTaken) {
          const upd = await StorageRepository.updatePatient(finalPatient.id, { reference: preferredRef });
          if (upd.success && upd.data) {
            finalPatient = upd.data;
          }
        }
      }

      createdPatients.push(finalPatient);
      for (const rid of entry.rowIds) {
        rowBindings.set(rid, finalPatient);
      }
    }

    const updatedRows = rows.map((r) => {
      const bound = rowBindings.get(r._rowId);
      if (!bound) return r;
      const nextEdited = Array.from(new Set([...(r._editedFields || []), 'patientReference', 'patientName']));
      return {
        ...r,
        patientReference: bound.reference || r.patientReference || '',
        patientName: `${bound.lastName.toUpperCase()} ${bound.firstName}`.trim(),
        _matchedPatientId: bound.id,
        _patientMatchStatus: 'matched' as const,
        _patientMatchReason: undefined,
        _editedFields: nextEdited,
      };
    });

    const freshDb = StorageRepository.getDatabase();
    const result = this.recalculateRowValidationAndDuplicates(category, updatedRows, freshDb, false);
    return { result, createdPatients, errors };
  }

  /**
   * Explicitly confirms a single row after human verification.
   * Refuses confirmation if any mandatory schema field or required patient match is still invalid.
   * Marks row as 'manually_reviewed' (NOT AI verified) and unlocks selection.
   */
  public static confirmRowAfterReview(
    category: ListCategory,
    rows: ExtractedRecordRow[],
    rowId: string,
    existingDbInput?: DatabaseSchema
  ): {
    confirmed: boolean;
    result: ExtractionResult;
    blockingIssues: RowBlockingIssue[];
  } {
    const db = existingDbInput || StorageRepository.getDatabase();
    const existingPatients = (db.patients || []).filter((p) => !p.archived);
    const target = rows.find((r) => r._rowId === rowId);
    if (!target) {
      return {
        confirmed: false,
        result: this.recalculateRowValidationAndDuplicates(category, rows, db, false),
        blockingIssues: [],
      };
    }

    const validation = this.validateSingleRow(category, target, existingPatients);
    if (validation.uncertainFields.length > 0) {
      const blockingIssues = this.getRowBlockingIssues(category, target, existingPatients);
      const result = this.recalculateRowValidationAndDuplicates(
        category,
        rows.map((r) => (r._rowId === rowId ? { ...r, _manuallyConfirmed: false, _selected: false } : r)),
        db,
        false
      );
      return { confirmed: false, result, blockingIssues };
    }

    const nowIso = new Date().toISOString();
    const updatedRows = rows.map((r) => {
      if (r._rowId !== rowId) return r;
      return {
        ...r,
        _manuallyConfirmed: true,
        _manuallyConfirmedAt: nowIso,
        _aiUncertainFields: [],
        _ocrUncertainFields: [],
        _uncertainFields: [],
        _selected: !r._isDuplicate,
      };
    });

    const result = this.recalculateRowValidationAndDuplicates(category, updatedRows, db, false);
    return { confirmed: true, result, blockingIssues: [] };
  }

  /**
   * Bulk confirms targeted (or all non-duplicate) rows that already satisfy all mandatory schema & patient checks.
   * Never bypasses missing/invalid required fields or unresolved patients.
   */
  public static bulkConfirmRows(
    category: ListCategory,
    rows: ExtractedRecordRow[],
    targetRowIds?: string[],
    existingDbInput?: DatabaseSchema
  ): {
    result: ExtractionResult;
    confirmedCount: number;
    blockedCount: number;
    blockedReasons: string[];
  } {
    const db = existingDbInput || StorageRepository.getDatabase();
    const existingPatients = (db.patients || []).filter((p) => !p.archived);
    const idFilter = targetRowIds ? new Set(targetRowIds) : null;
    const nowIso = new Date().toISOString();

    let confirmedCount = 0;
    let blockedCount = 0;
    const blockedReasons: string[] = [];

    const nextRows = rows.map((r) => {
      if (idFilter && !idFilter.has(r._rowId)) return r;
      if (r._isDuplicate && !idFilter) return r;

      const validation = this.validateSingleRow(category, r, existingPatients);
      if (validation.uncertainFields.length > 0) {
        blockedCount++;
        const issues = this.getRowBlockingIssues(category, r, existingPatients)
          .filter((i) => i.severity === 'error')
          .map((i) => i.reason);
        if (issues.length > 0) {
          blockedReasons.push(
            `Ligne ${r._sourceRowNumber || '?'}: ${issues[0]}`
          );
        }
        return { ...r, _manuallyConfirmed: false, _selected: false };
      }

      confirmedCount++;
      return {
        ...r,
        _manuallyConfirmed: true,
        _manuallyConfirmedAt: nowIso,
        _aiUncertainFields: [],
        _ocrUncertainFields: [],
        _uncertainFields: [],
        _selected: !r._isDuplicate,
      };
    });

    const result = this.recalculateRowValidationAndDuplicates(category, nextRows, db, false);
    return { result, confirmedCount, blockedCount, blockedReasons };
  }

  /**
   * Persists approved extracted records to the appropriate database module.
   * Re-validates every selected row and refuses to fabricate missing medical/financial values
   * or link records to arbitrary/placeholder patients.
   */
  public static async importApprovedRecords(
    category: ListCategory,
    rows: ExtractedRecordRow[]
  ): Promise<{
    importedCount: number;
    skippedCount: number;
    errorCount: number;
    errors: string[];
    importedItems: any[];
  }> {
    const selectedRows = rows.filter((r) => r._selected);
    const unselectedCount = rows.length - selectedRows.length;
    let importedCount = 0;
    const skippedCount = unselectedCount;
    let errorCount = 0;
    const errors: string[] = [];
    const importedItems: any[] = [];

    for (const row of selectedRows) {
      try {
        const db = StorageRepository.getDatabase();
        const existingPatients = (db.patients || []).filter((p) => !p.archived);
        const validation = this.validateSingleRow(category, row, existingPatients);

        if (
          validation.uncertainFields.length > 0 ||
          (Array.isArray(row._uncertainFields) && row._uncertainFields.length > 0)
        ) {
          errorCount++;
          const reason =
            validation.patientMatch && validation.patientMatch.status !== 'matched'
              ? validation.patientMatch.reason || 'Patient non résolu'
              : `Champs requis ou à vérifier : ${Array.from(
                  new Set([...(row._uncertainFields || []), ...validation.uncertainFields])
                ).join(', ')}`;
          errors.push(reason);
          continue;
        }

        const cleanRow = validation.rowData;

        if (category === 'patients') {
          const res = await StorageRepository.addPatient({
            firstName: cleanRow.firstName,
            lastName: cleanRow.lastName,
            birthDate: cleanRow.birthDate || '',
            gender: cleanRow.gender as 'M' | 'F',
            phone: cleanRow.phone || '',
            email: cleanRow.email || undefined,
            address: cleanRow.address || (cleanRow.wilaya ? `Wilaya de ${cleanRow.wilaya}` : undefined),
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
            errors.push(res.error || "Erreur lors de l'ajout du patient.");
          }
        } else if (category === 'consultations') {
          const matchedPatient = validation.patientMatch?.patient;
          if (!matchedPatient) {
            errorCount++;
            errors.push(validation.patientMatch?.reason || 'Patient introuvable pour cette consultation.');
            continue;
          }

          const res = await StorageRepository.addConsultation({
            patientId: matchedPatient.id,
            patientName: `${matchedPatient.lastName.toUpperCase()} ${matchedPatient.firstName}`,
            date: new Date(`${cleanRow.date}T09:00:00`).toISOString(),
            vitals: {},
            reason: cleanRow.reason,
            clinicalExamination: cleanRow.clinicalExamination || '',
            observations: cleanRow.observations || '',
            diagnosis: cleanRow.diagnosis,
            actionPlan: cleanRow.actionPlan || '',
            plannedTreatment: cleanRow.plannedTreatment || '',
            recommendations: cleanRow.recommendations || '',
            followUpDate: cleanRow.followUpDate || undefined,
            status: 'DRAFT',
            fee: 0,
            billingStatus: 'UNPAID',
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
            errors.push(res.error || "Erreur lors de l'ajout de la consultation.");
          }
        } else if (category === 'appointments') {
          const matchedPatient = validation.patientMatch?.patient;
          if (!matchedPatient) {
            errorCount++;
            errors.push(validation.patientMatch?.reason || 'Patient introuvable pour ce rendez-vous.');
            continue;
          }

          const durationMin = cleanRow.duration ? parseInt(String(cleanRow.duration), 10) : 30;
          const res = await StorageRepository.addAppointment({
            patientId: matchedPatient.id,
            patientName: `${matchedPatient.lastName.toUpperCase()} ${matchedPatient.firstName}`,
            patientPhone: matchedPatient.phone || '',
            date: cleanRow.date,
            startTime: cleanRow.time,
            time: cleanRow.time,
            durationMinutes: !isNaN(durationMin) && durationMin > 0 ? durationMin : 30,
            type: 'CONSULTATION',
            status: 'SCHEDULED',
            reason: cleanRow.reason || '',
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
            errors.push(res.error || "Erreur lors de l'ajout du rendez-vous.");
          }
        } else if (category === 'prescriptions') {
          const matchedPatient = validation.patientMatch?.patient;
          if (!matchedPatient) {
            errorCount++;
            errors.push(validation.patientMatch?.reason || "Patient introuvable pour cette ordonnance.");
            continue;
          }

          const res = await StorageRepository.addPrescription({
            patientId: matchedPatient.id,
            patientName: `${matchedPatient.lastName.toUpperCase()} ${matchedPatient.firstName}`,
            date: cleanRow.date,
            items: [
              {
                id: `rx-item-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                medicationName: cleanRow.medicationName,
                dci: cleanRow.dci || '',
                dosage: cleanRow.dosage || '',
                form: cleanRow.form || '',
                quantity: cleanRow.quantity || '',
                frequency: cleanRow.posology || '',
                duration: cleanRow.duration || '',
                instructions: cleanRow.instructions || '',
              },
            ],
            notes: '',
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
            errors.push(res.error || "Erreur lors de l'ajout de l'ordonnance.");
          }
        } else if (category === 'documents') {
          const matchedPatient = validation.patientMatch?.patient;
          if (!matchedPatient) {
            errorCount++;
            errors.push(validation.patientMatch?.reason || 'Patient introuvable pour ce document.');
            continue;
          }

          const res = await StorageRepository.addMedicalDocument({
            patientId: matchedPatient.id,
            patientName: `${matchedPatient.lastName.toUpperCase()} ${matchedPatient.firstName}`,
            type: cleanRow.type as any,
            title: cleanRow.title,
            content: cleanRow.content || '',
            doctorName: cleanRow.doctorName || '',
            date: cleanRow.date,
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
            errors.push(res.error || "Erreur lors de l'ajout du document médical.");
          }
        } else if (category === 'payments') {
          const matchedPatient = validation.patientMatch?.patient;
          if (!matchedPatient) {
            errorCount++;
            errors.push(validation.patientMatch?.reason || 'Patient introuvable pour ce paiement.');
            continue;
          }

          const total = Number(cleanRow.amount);
          if (isNaN(total) || total <= 0) {
            errorCount++;
            errors.push('Montant du paiement invalide ou manquant.');
            continue;
          }

          const hasExplicitPaid =
            cleanRow.amountPaid !== '' && cleanRow.amountPaid !== undefined && cleanRow.amountPaid !== null;
          const paid = hasExplicitPaid ? Number(cleanRow.amountPaid) : 0;
          if (isNaN(paid) || paid < 0 || paid > total) {
            errorCount++;
            errors.push('Montant payé invalide.');
            continue;
          }

          const balanceDue = Math.max(0, total - paid);
          const status = paid >= total ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID';

          const res = await StorageRepository.addBillingRecord({
            patientId: matchedPatient.id,
            patientName: `${matchedPatient.lastName.toUpperCase()} ${matchedPatient.firstName}`,
            consultationId: undefined,
            acts: [
              {
                name: cleanRow.description,
                actName: cleanRow.description,
                quantity: 1,
                price: total,
              },
            ],
            totalAmount: total,
            amountPaid: paid,
            balanceDue,
            status,
            paymentMethod: (cleanRow.paymentMethod as any) || undefined,
            notes: cleanRow.reference ? `Réf: ${cleanRow.reference}` : '',
            date: new Date(`${cleanRow.date}T09:00:00`).toISOString(),
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
            errors.push(res.error || "Erreur lors de l'ajout du paiement.");
          }
        } else if (category === 'medicines') {
          const res = await StorageRepository.addMedication({
            brandName: cleanRow.brandName,
            commercialName: cleanRow.brandName,
            genericName: cleanRow.dci || '',
            dci: cleanRow.dci || '',
            dosage: cleanRow.dosage || '',
            strength: cleanRow.dosage || '',
            form: cleanRow.form || '',
            packaging: cleanRow.packaging || '',
            notes: cleanRow.laboratory ? `Laboratoire: ${cleanRow.laboratory}` : undefined,
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
            errors.push(res.error || "Erreur lors de l'ajout du médicament.");
          }
        } else if (category === 'acts') {
          const price = Number(cleanRow.price);
          if (isNaN(price) || price <= 0) {
            errorCount++;
            errors.push("Tarif de l'acte médical invalide ou manquant.");
            continue;
          }

          const res = await StorageRepository.addMedicalAct({
            code: `ACT-${Date.now().toString().slice(-4)}-${Math.floor(Math.random() * 100)}`,
            name: cleanRow.name,
            description: cleanRow.description || '',
            defaultPrice: price,
            category: 'SOIN',
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
            errors.push(res.error || "Erreur lors de l'ajout de l'acte médical.");
          }
        }
      } catch (err: any) {
        console.error('Failed to import row:', err);
        errorCount++;
        errors.push(err?.message || 'Erreur inattendue lors de l’importation.');
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mediflow_data_imported', { detail: { category } }));
    }

    return {
      importedCount,
      skippedCount,
      errorCount,
      errors,
      importedItems,
    };
  }
}
