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

export interface VerificationSummary {
  verified: boolean;
  secondPassExecuted: boolean;
  discrepanciesFound: string[];
  correctionsApplied: string[];
  expectedRowCount?: number;
}

export interface VisionPageStats {
  uploadedPages: number;
  processedPages: number;
  verifiedPages: number;
  incompletePages: number[];
  batchesExecuted: number;
  cropsSent: number;
}

export interface VisionQualityWarning {
  pageIndex: number;
  code: 'small_image' | 'extreme_aspect' | 'blur_risk' | 'dark_image' | 'low_contrast' | 'oversized_scaled';
  severity: 'info' | 'warning';
  messageFr: string;
  messageAr: string;
  messageEn: string;
}

export type VisionProgressStage =
  | 'preprocessing'
  | 'structure'
  | 'extraction'
  | 'verification'
  | 'local_ocr'
  | 'asking'
  | 'ready';

export interface VisionProgressEvent {
  stage: VisionProgressStage;
  pageIndex?: number;
  totalPages?: number;
  batchIndex?: number;
  totalBatches?: number;
}

export interface VisionCropBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VisionBatchItem {
  name: string;
  type: string;
  size: number;
  base64: string;
  pageIndex: number;
  regionId: string;
  isCrop: boolean;
  cropBounds?: VisionCropBounds;
}

export interface ReconciledExtractionStats {
  totalNonEmptyRows: number;
  parsedRows: number;
  validRows: number;
  missingRequiredOrInvalidRows: number;
  ambiguousMappingColumns: number;
  duplicateRows: number;
  skippedEmptyRows: number;
  approvedSelectedRows: number;
}

export interface SpreadsheetResultMeta {
  fileName: string;
  sheetName: string;
  headerRowNumber: number;
  headers: string[];
  columnMapping: Record<string, string | null>;
  ambiguousColumns: string[];
  formulaMissingCacheCount: number;
  hiddenSheetsDetected: string[];
  localOnly: true;
  zeroAiCalls: true;
}

export interface ExtractedRecordRow {
  _rowId: string;
  _selected: boolean;
  _uncertainFields: string[];
  _aiUncertainFields?: string[];
  _ocrUncertainFields?: string[];
  _ocrDisagreements?: string[];
  _editedFields?: string[];
  _uncertainSnapshot?: Record<string, string>;
  _sourcePage?: number;
  _sourceRowNumber?: number;
  _sourceRegion?: string;
  _fieldConfidence?: Record<string, 'high' | 'medium' | 'low'>;
  _extractionMethod?: 'remote_ai' | 'local_ocr' | 'spreadsheet_local';
  _sourceSheetName?: string;
  _sourceExcelRowNumber?: number;
  _sourceOriginalCells?: Record<string, string>;
  _sourceColumnMapping?: Record<string, string | null>;
  _isDuplicate?: boolean;
  _duplicateReason?: string;
  _patientMatchStatus?: PatientMatchStatus;
  _patientMatchReason?: string;
  _matchedPatientId?: string;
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
  extractionSource?: 'remote_ai' | 'local_ocr' | 'spreadsheet_local';
  pageStats?: VisionPageStats;
  qualityWarnings?: VisionQualityWarning[];
  diagnostics?: any[];
  spreadsheetMeta?: SpreadsheetResultMeta;
  reconciliationStats?: ReconciledExtractionStats;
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
 * Validates image binary magic bytes (PNG, JPEG, WEBP) to reject spoofed, empty, or corrupt files.
 */
export function validateImageMagicBytes(
  bytes: Uint8Array
): { valid: boolean; detectedMime?: 'image/png' | 'image/jpeg' | 'image/webp' } {
  if (!bytes || bytes.length < 12) return { valid: false };
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { valid: true, detectedMime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { valid: true, detectedMime: 'image/jpeg' };
  }
  // WEBP: "RIFF"...."WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { valid: true, detectedMime: 'image/webp' };
  }
  return { valid: false };
}

/**
 * Non-destructive pixel-level image quality checks (brightness, contrast, edge sharpness / blur risk).
 */
export function assessImageQualityFromPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  pageIndex: number
): VisionQualityWarning[] {
  const warnings: VisionQualityWarning[] = [];
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) return warnings;

  if (width < 450 || height < 300) {
    warnings.push({
      pageIndex,
      code: 'small_image',
      severity: 'warning',
      messageFr: `Page ${pageIndex} : résolution faible (${width}×${height} px). Les petits chiffres peuvent être difficiles à lire.`,
      messageAr: `الصفحة ${pageIndex}: دقة منخفضة (${width}×${height} بكسل). قد يصعب قراءة الأرقام الصغيرة.`,
      messageEn: `Page ${pageIndex}: low resolution (${width}×${height} px). Small numbers may be hard to read.`,
    });
  }

  const ratio = Math.max(width / height, height / width);
  if (ratio >= 2.6) {
    warnings.push({
      pageIndex,
      code: 'extreme_aspect',
      severity: 'info',
      messageFr: `Page ${pageIndex} : format très allongé (${width}×${height} px). Des zooms avec chevauchement seront envoyés.`,
      messageAr: `الصفحة ${pageIndex}: نسبة أبعاد طويلة جداً (${width}×${height} بكسل). سيتم إرسال مقاطع مكبّرة متداخلة.`,
      messageEn: `Page ${pageIndex}: tall/wide aspect ratio (${width}×${height} px). Overlapping zoomed crops will be sent.`,
    });
  }

  const total = width * height;
  const sampleStep = Math.max(1, Math.floor(Math.sqrt(total / 25000)));
  let sumLum = 0;
  let sumLumSq = 0;
  let count = 0;
  let minP = 255;
  let maxP = 0;
  let lapSum = 0;
  let lapCount = 0;

  for (let y = 1; y < height - 1; y += sampleStep) {
    for (let x = 1; x < width - 1; x += sampleStep) {
      const idx = (y * width + x) * 4;
      const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
      sumLum += lum;
      sumLumSq += lum * lum;
      if (lum < minP) minP = lum;
      if (lum > maxP) maxP = lum;
      count++;

      const upIdx = ((y - 1) * width + x) * 4;
      const downIdx = ((y + 1) * width + x) * 4;
      const leftIdx = (y * width + (x - 1)) * 4;
      const rightIdx = (y * width + (x + 1)) * 4;
      const up = 0.299 * rgba[upIdx] + 0.587 * rgba[upIdx + 1] + 0.114 * rgba[upIdx + 2];
      const down = 0.299 * rgba[downIdx] + 0.587 * rgba[downIdx + 1] + 0.114 * rgba[downIdx + 2];
      const left = 0.299 * rgba[leftIdx] + 0.587 * rgba[leftIdx + 1] + 0.114 * rgba[leftIdx + 2];
      const right = 0.299 * rgba[rightIdx] + 0.587 * rgba[rightIdx + 1] + 0.114 * rgba[rightIdx + 2];
      const lap = Math.abs(4 * lum - up - down - left - right);
      lapSum += lap;
      lapCount++;
    }
  }

  if (count > 0) {
    const mean = sumLum / count;
    const variance = Math.max(0, sumLumSq / count - mean * mean);
    const stdDev = Math.sqrt(variance);
    const meanEdge = lapCount > 0 ? lapSum / lapCount : 100;

    if (mean < 70) {
      warnings.push({
        pageIndex,
        code: 'dark_image',
        severity: 'warning',
        messageFr: `Page ${pageIndex} : image sombre (luminosité moyenne ${Math.round(mean)}/255). Améliorez l'éclairage si possible.`,
        messageAr: `الصفحة ${pageIndex}: الصورة داكنة (الإضاءة المتوسطة ${Math.round(mean)}/255). يُنصح بتحسين الإضاءة.`,
        messageEn: `Page ${pageIndex}: dark image (avg brightness ${Math.round(mean)}/255). Better lighting is recommended.`,
      });
    }
    if (stdDev < 24 || maxP - minP < 70) {
      warnings.push({
        pageIndex,
        code: 'low_contrast',
        severity: 'warning',
        messageFr: `Page ${pageIndex} : faible contraste détecté. Une vérification manuelle attentive est recommandée.`,
        messageAr: `الصفحة ${pageIndex}: تباين منخفض. يُنصح بالمراجعة اليدوية الدقيقة.`,
        messageEn: `Page ${pageIndex}: low contrast detected. Careful manual review is recommended.`,
      });
    }
    if (meanEdge < 4.5 && stdDev >= 10) {
      warnings.push({
        pageIndex,
        code: 'blur_risk',
        severity: 'warning',
        messageFr: `Page ${pageIndex} : risque de flou détecté. Vérifiez les chiffres et noms extraits.`,
        messageAr: `الصفحة ${pageIndex}: احتمال وجود ضبابية في الصورة. يرجى التحقق من الأرقام والأسماء.`,
        messageEn: `Page ${pageIndex}: potential blur detected. Verify extracted numbers and names.`,
      });
    }
  }

  return warnings;
}

/**
 * Payload-aware batch planner: groups full pages (plus their overlapping region crops)
 * so every request's serialized JSON stays safely beneath maxRequestBytes.
 */
export function planVisionBatches(
  pageGroups: Array<{ pageIndex: number; items: VisionBatchItem[] }>,
  maxRequestBytes: number = ASSISTANT_CONFIG.MAX_VISION_REQUEST_BYTES
): Array<{ batchIndex: number; pageIndices: number[]; items: VisionBatchItem[]; estimatedBytes: number }> {
  const jsonOverheadPerRequest = 24 * 1024; // prompt + headers safety margin
  const batches: Array<{ batchIndex: number; pageIndices: number[]; items: VisionBatchItem[]; estimatedBytes: number }> = [];

  let currentItems: VisionBatchItem[] = [];
  let currentPages: number[] = [];
  let currentBytes = jsonOverheadPerRequest;

  const estimateItemBytes = (item: VisionBatchItem) =>
    item.base64.length + 256 + item.name.length + item.regionId.length;

  for (const group of pageGroups) {
    const groupBytes = group.items.reduce((sum, it) => sum + estimateItemBytes(it), 0);

    // If a single page + crops exceeds the limit, include the full page alone first (or drop extra crops safely)
    if (groupBytes + jsonOverheadPerRequest > maxRequestBytes) {
      if (currentItems.length > 0) {
        batches.push({
          batchIndex: batches.length + 1,
          pageIndices: currentPages,
          items: currentItems,
          estimatedBytes: currentBytes,
        });
        currentItems = [];
        currentPages = [];
        currentBytes = jsonOverheadPerRequest;
      }
      const trimmed: VisionBatchItem[] = [];
      let trimmedBytes = jsonOverheadPerRequest;
      for (const it of group.items) {
        const b = estimateItemBytes(it);
        if (trimmed.length === 0 || trimmedBytes + b <= maxRequestBytes) {
          trimmed.push(it);
          trimmedBytes += b;
        }
      }
      batches.push({
        batchIndex: batches.length + 1,
        pageIndices: [group.pageIndex],
        items: trimmed,
        estimatedBytes: trimmedBytes,
      });
      continue;
    }

    if (currentItems.length > 0 && currentBytes + groupBytes > maxRequestBytes) {
      batches.push({
        batchIndex: batches.length + 1,
        pageIndices: currentPages,
        items: currentItems,
        estimatedBytes: currentBytes,
      });
      currentItems = [];
      currentPages = [];
      currentBytes = jsonOverheadPerRequest;
    }

    currentItems.push(...group.items);
    currentPages.push(group.pageIndex);
    currentBytes += groupBytes;
  }

  if (currentItems.length > 0) {
    batches.push({
      batchIndex: batches.length + 1,
      pageIndices: currentPages,
      items: currentItems,
      estimatedBytes: currentBytes,
    });
  }

  return batches;
}

/**
 * Deduplicates exact duplicate rows produced when overlapping crops cover the same table band,
 * preserving page references and keeping distinct same-page records (different rows with similar names).
 */
export function reconcileOverlappingRows(
  rows: Record<string, any>[],
  category: ListCategory
): { rows: Record<string, any>[]; removedOverlapCount: number } {
  const fields = CATEGORY_DEFINITIONS[category].fields.map((f) => f.key);
  const seenCrossRegion = new Map<string, Record<string, any>>();
  const output: Record<string, any>[] = [];
  let removedOverlapCount = 0;

  for (const row of rows) {
    const page = row._sourcePage ?? 1;
    const region = String(row._sourceRegion || 'full');
    const fp = fields
      .map((k) => normalizeComparisonToken(String(row[k] ?? '')))
      .join('|');
    const nonEmptyFp = fp.replace(/\|/g, '');
    if (!nonEmptyFp) {
      output.push(row);
      continue;
    }

    const key = `${page}::${fp}`;
    const existing = seenCrossRegion.get(key);
    // Only collapse as overlap duplicate when coming from DIFFERENT regions/crops on the same page
    if (existing && String(existing._sourceRegion || 'full') !== region) {
      removedOverlapCount++;
      // Merge confidence/uncertain metadata conservatively
      if (Array.isArray(row._uncertainFields) && row._uncertainFields.length > 0) {
        existing._uncertainFields = Array.from(
          new Set([...(existing._uncertainFields || []), ...row._uncertainFields])
        );
      }
      continue;
    }

    if (!existing) {
      seenCrossRegion.set(key, row);
    }
    output.push(row);
  }

  return { rows: output, removedOverlapCount };
}

/**
 * Corroborates AI-extracted rows against local OCR rows by page+order/content.
 * Flags genuine disagreements on critical fields (dates, phones, amounts, names) WITHOUT silently overwriting AI values.
 */
export function corroborateAiRowsWithOcr(
  category: ListCategory,
  aiRows: Record<string, any>[],
  ocrRows: Record<string, any>[]
): { rows: Record<string, any>[]; disagreementCount: number } {
  if (!Array.isArray(aiRows) || aiRows.length === 0 || !Array.isArray(ocrRows) || ocrRows.length === 0) {
    return { rows: aiRows, disagreementCount: 0 };
  }

  const criticalFields = new Set(
    category === 'patients'
      ? ['lastName', 'firstName', 'birthDate', 'phone', 'reference']
      : category === 'payments'
      ? ['patientName', 'date', 'amount', 'amountPaid']
      : category === 'acts'
      ? ['name', 'price']
      : category === 'appointments'
      ? ['patientName', 'date', 'time']
      : ['patientName', 'date', 'medicationName', 'dosage', 'brandName']
  );

  let disagreementCount = 0;
  const annotated = aiRows.map((aiRow, idx) => {
    const match =
      ocrRows.find(
        (o) =>
          o._sourcePage &&
          aiRow._sourcePage &&
          o._sourcePage === aiRow._sourcePage &&
          o._sourceRowNumber &&
          aiRow._sourceRowNumber &&
          o._sourceRowNumber === aiRow._sourceRowNumber
      ) || (ocrRows.length === aiRows.length ? ocrRows[idx] : undefined);

    if (!match) return aiRow;

    const disagreements: string[] = [];
    const uncertainSet = new Set<string>(Array.isArray(aiRow._uncertainFields) ? aiRow._uncertainFields : []);

    for (const key of criticalFields) {
      const aVal = normalizeComparisonToken(String(aiRow[key] ?? ''));
      const oVal = normalizeComparisonToken(String(match[key] ?? ''));
      if (!aVal || !oVal) continue;
      if (aVal !== oVal) {
        // Ignore pure formatting differences on numeric amounts
        const aNum = Number(aVal.replace(/\s/g, ''));
        const oNum = Number(oVal.replace(/\s/g, ''));
        if (!isNaN(aNum) && !isNaN(oNum) && aNum === oNum) continue;
        disagreements.push(key);
        uncertainSet.add(key);
      }
    }

    if (disagreements.length === 0) return aiRow;
    disagreementCount += disagreements.length;
    return {
      ...aiRow,
      _ocrDisagreements: Array.from(new Set([...(aiRow._ocrDisagreements || []), ...disagreements])),
      _uncertainFields: Array.from(uncertainSet),
    };
  });

  return { rows: annotated, disagreementCount };
}

export class VisionExtractionService {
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
   * Validates and preprocesses an uploaded image in the browser:
   * - Validates MIME magic bytes and rejects corrupt/empty/unsupported files
   * - Runs non-destructive quality checks (small, extreme aspect, dark, low-contrast, blur risk)
   * - Preserves original upright high-res image for Gemini
   * - Generates enlarged overlapping region crops for tall/dense tables
   * - Prepares enhanced/deskewed canvas for local Tesseract OCR corroboration/fallback
   */
  public static async preprocessImageFile(
    file: File,
    pageIndex = 1
  ): Promise<{
    aiBase64: string;
    aiMimeType: string;
    ocrInput: File | HTMLCanvasElement;
    crops: VisionBatchItem[];
    qualityWarnings: VisionQualityWarning[];
    width?: number;
    height?: number;
  }> {
    const allowedMimes = new Set(ASSISTANT_CONFIG.ALLOWED_IMAGE_MIME_TYPES);
    const declaredMime = String(file?.type || '').toLowerCase();
    if (!file || file.size === 0) {
      throw new Error(this.isAr() ? 'الملف الصوري فارغ أو تالف.' : 'Le fichier image est vide ou corrompu.');
    }
    if (file.size > ASSISTANT_CONFIG.MAX_IMAGE_SIZE_BYTES) {
      throw new Error(
        this.isAr()
          ? `تجاوزت الصورة الحد الأقصى المسموح (${Math.round(ASSISTANT_CONFIG.MAX_IMAGE_SIZE_BYTES / (1024 * 1024))} ميغابايت).`
          : `L'image dépasse la taille maximale autorisée (${Math.round(ASSISTANT_CONFIG.MAX_IMAGE_SIZE_BYTES / (1024 * 1024))} Mo).`
      );
    }

    // Validate binary magic bytes when arrayBuffer is available
    let detectedMime: string | undefined;
    if (typeof (file as any).arrayBuffer === 'function') {
      const ab = await file.arrayBuffer();
      const magic = validateImageMagicBytes(new Uint8Array(ab.slice(0, 16)));
      if (!magic.valid) {
        // Reject files that declare unsupported types or clearly corrupt non-image payloads
        if (!declaredMime || !allowedMimes.has(declaredMime) || ab.byteLength >= 12) {
          throw new Error(
            this.isAr()
              ? 'تنسيق الصورة غير صالح أو الملف تالف (الأنواع المقبولة: PNG، JPEG، WEBP).'
              : 'Format d’image non valide ou fichier corrompu (formats acceptés : PNG, JPEG, WEBP).'
          );
        }
      }
      detectedMime = magic.detectedMime;
    } else if (declaredMime && !allowedMimes.has(declaredMime)) {
      throw new Error(
        this.isAr()
          ? 'تنسيق الصورة غير مدعوم (PNG، JPEG، WEBP).'
          : 'Format d’image non supporté (formats acceptés : PNG, JPEG, WEBP).'
      );
    }

    const effectiveMime = detectedMime || (allowedMimes.has(declaredMime) ? declaredMime : 'image/png');
    const fallback = async () => ({
      aiBase64: await this.fileToBase64(file),
      aiMimeType: effectiveMime === 'image/jpg' ? 'image/jpeg' : effectiveMime,
      ocrInput: file,
      crops: [] as VisionBatchItem[],
      qualityWarnings: [] as VisionQualityWarning[],
    });

    if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
      return fallback();
    }

    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
      if (!bitmap || bitmap.width < 10 || bitmap.height < 10) {
        throw new Error(
          this.isAr()
            ? 'تعذّر فك ترميز الصورة أو أبعادها غير صالحة.'
            : "Impossible de décoder l'image ou dimensions invalides."
        );
      }

      const origW = bitmap.width;
      const origH = bitmap.height;

      // High-res upright image for multimodal Gemini API (cap max dimension at 2400px)
      const maxAiDim = 2400;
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

      const targetMime =
        effectiveMime === 'image/png' || effectiveMime === 'image/webp' ? effectiveMime : 'image/jpeg';
      const dataUrl = aiCanvas.toDataURL(targetMime, 0.94);
      const aiBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;

      // Non-destructive quality assessment
      const sampleImgData = aiCtx.getImageData(0, 0, aiW, aiH);
      const qualityWarnings = assessImageQualityFromPixels(sampleImgData.data, origW, origH, pageIndex);
      if (aiScale < 0.75) {
        qualityWarnings.push({
          pageIndex,
          code: 'oversized_scaled',
          severity: 'info',
          messageFr: `Page ${pageIndex} : image haute résolution redimensionnée (${origW}×${origH} → ${aiW}×${aiH}) avec zooms de détail.`,
          messageAr: `الصفحة ${pageIndex}: تم تحجيم الصورة عالية الدقة (${origW}×${origH} ← ${aiW}×${aiH}) مع مقاطع مكبّرة.`,
          messageEn: `Page ${pageIndex}: high-res image resized (${origW}×${origH} → ${aiW}×${aiH}) with detail crops.`,
        });
      }

      // Generate enlarged overlapping region crops for tall or high-resolution dense tables
      const crops: VisionBatchItem[] = [];
      const shouldCrop = origH >= 1500 || origH / Math.max(1, origW) >= 1.35 || origW >= 2200;
      if (shouldCrop) {
        const cropCount = origH / Math.max(1, origW) >= 2.1 ? 3 : 2;
        const maxCrops = Math.min(cropCount, ASSISTANT_CONFIG.MAX_VISION_CROPS_PER_PAGE || 3);
        const overlap = 0.14; // 14% overlap so boundary rows are never sliced
        const bandH = (1 + overlap * (maxCrops - 1)) / maxCrops;

        for (let c = 0; c < maxCrops; c++) {
          const yNorm = Math.max(0, Math.min(1 - bandH, c * (bandH - overlap)));
          const sy = Math.round(yNorm * origH);
          const sh = Math.max(1, Math.min(origH - sy, Math.round(bandH * origH)));
          const cropScale = Math.min(1, 2000 / Math.max(origW, sh));
          const cw = Math.max(1, Math.round(origW * cropScale));
          const ch = Math.max(1, Math.round(sh * cropScale));

          const cropCanvas = document.createElement('canvas');
          cropCanvas.width = cw;
          cropCanvas.height = ch;
          const cropCtx = cropCanvas.getContext('2d');
          if (!cropCtx) continue;
          cropCtx.imageSmoothingEnabled = true;
          cropCtx.imageSmoothingQuality = 'high';
          cropCtx.drawImage(bitmap, 0, sy, origW, sh, 0, 0, cw, ch);
          const cropDataUrl = cropCanvas.toDataURL('image/jpeg', 0.92);
          const cropBase64 = cropDataUrl.includes(',') ? cropDataUrl.split(',')[1] : cropDataUrl;
          crops.push({
            name: `${file.name}-crop-${c + 1}`,
            type: 'image/jpeg',
            size: Math.round((cropBase64.length * 3) / 4),
            base64: cropBase64,
            pageIndex,
            regionId: `page-${pageIndex}-crop-${c + 1}`,
            isCrop: true,
            cropBounds: {
              x: 0,
              y: Number(yNorm.toFixed(4)),
              width: 1,
              height: Number(Math.min(1 - yNorm, bandH).toFixed(4)),
            },
          });
        }
      }

      // Prepare OCR-enhanced canvas (upscale low-res images to >= 1400px width, gentle contrast + deskew)
      const ocrScale = origW < 1100 ? Math.min(2, 1400 / origW) : Math.min(1.5, 2200 / origW);
      const ocrW = Math.max(1, Math.round(origW * ocrScale));
      const ocrH = Math.max(1, Math.round(origH * ocrScale));

      const ocrCanvas = document.createElement('canvas');
      ocrCanvas.width = ocrW;
      ocrCanvas.height = ocrH;
      const ocrCtx = ocrCanvas.getContext('2d');
      if (ocrCtx) {
        ocrCtx.imageSmoothingEnabled = true;
        ocrCtx.imageSmoothingQuality = 'high';
        ocrCtx.drawImage(bitmap, 0, 0, ocrW, ocrH);

        const imgData = ocrCtx.getImageData(0, 0, ocrW, ocrH);
        const gray = new Uint8Array(ocrW * ocrH);
        for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
          gray[i] = Math.round(0.299 * imgData.data[p] + 0.587 * imgData.data[p + 1] + 0.114 * imgData.data[p + 2]);
        }

        const skewDeg = estimateGentleSkewAngle(gray, ocrW, ocrH);
        if (skewDeg !== 0) {
          const rotCanvas = document.createElement('canvas');
          rotCanvas.width = ocrW;
          rotCanvas.height = ocrH;
          const rotCtx = rotCanvas.getContext('2d');
          if (rotCtx) {
            rotCtx.fillStyle = '#ffffff';
            rotCtx.fillRect(0, 0, ocrW, ocrH);
            rotCtx.translate(ocrW / 2, ocrH / 2);
            rotCtx.rotate((-skewDeg * Math.PI) / 180);
            rotCtx.drawImage(ocrCanvas, -ocrW / 2, -ocrH / 2);
            const rotData = rotCtx.getImageData(0, 0, ocrW, ocrH);
            const enhanced = enhanceImageDataPixels(rotData.data, ocrW, ocrH);
            rotData.data.set(enhanced.data);
            rotCtx.putImageData(rotData, 0, 0);
            bitmap.close?.();
            return {
              aiBase64,
              aiMimeType: targetMime,
              ocrInput: rotCanvas,
              crops,
              qualityWarnings,
              width: origW,
              height: origH,
            };
          }
        }

        const enhanced = enhanceImageDataPixels(imgData.data, ocrW, ocrH);
        imgData.data.set(enhanced.data);
        ocrCtx.putImageData(imgData, 0, 0);
        bitmap.close?.();
        return {
          aiBase64,
          aiMimeType: targetMime,
          ocrInput: ocrCanvas,
          crops,
          qualityWarnings,
          width: origW,
          height: origH,
        };
      }

      bitmap.close?.();
      return {
        aiBase64,
        aiMimeType: targetMime,
        ocrInput: file,
        crops,
        qualityWarnings,
        width: origW,
        height: origH,
      };
    } catch (err: any) {
      if (err?.message && /invalide|تالف|décoder|ترميز/i.test(err.message)) {
        throw err;
      }
      return fallback();
    }
  }

  private static isAr(): boolean {
    try {
      return StorageRepository.getSettings()?.language === 'ar';
    } catch {
      return false;
    }
  }

  /**
   * Visual Q&A mode: asks a free-form question about attached image(s) (FR / AR / Darija / EN)
   * without forcing a medical table schema. Non-diagnostic safety guidance is enforced server-side.
   */
  public static async askQuestionAboutImages(
    files: File[],
    question: string,
    onProgress?: (event: VisionProgressEvent) => void
  ): Promise<{ answer: string; qualityWarnings: VisionQualityWarning[]; diagnostics?: any[] }> {
    const isAr = this.isAr();
    if (!files || files.length === 0) {
      throw new Error(isAr ? 'لم يتم تقديم أي صورة.' : "Aucune image n'a été fournie.");
    }
    const cleanQuestion = (question || '').trim();
    if (!cleanQuestion) {
      throw new Error(isAr ? 'يرجى كتابة سؤالك حول الصورة.' : 'Veuillez saisir votre question sur l’image.');
    }

    onProgress?.({ stage: 'preprocessing', totalPages: files.length });
    const preprocessed = await Promise.all(files.map((f, idx) => this.preprocessImageFile(f, idx + 1)));
    const qualityWarnings = preprocessed.flatMap((p) => p.qualityWarnings || []);

    const imagesPayload: VisionBatchItem[] = preprocessed.map((item, idx) => ({
      name: files[idx].name,
      type: item.aiMimeType || 'image/png',
      size: files[idx].size,
      base64: item.aiBase64,
      pageIndex: idx + 1,
      regionId: `page-${idx + 1}-full`,
      isCrop: false,
    }));

    onProgress?.({ stage: 'asking', totalPages: files.length });

    const controller = new AbortController();
    const timeoutMs = ASSISTANT_CONFIG.VISION_TIMEOUT_MS || 180000;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const endpoint = ASSISTANT_CONFIG.VISION_ASK_ENDPOINT || '/vision/ask';

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'question',
        question: cleanQuestion,
        images: imagesPayload,
      }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timeoutId));

    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.success) {
      throw new Error(
        data?.error ||
          (isAr
            ? 'تعذر الحصول على إجابة من خدمة تحليل الصور.'
            : "Impossible d'obtenir une réponse du service d'analyse visuelle.")
      );
    }

    onProgress?.({ stage: 'ready', totalPages: files.length });
    return {
      answer: String(data.answer || '').trim(),
      qualityWarnings,
      diagnostics: Array.isArray(data.diagnostics) ? data.diagnostics : undefined,
    };
  }

  /**
   * Main entrypoint to analyze one or multiple images.
   * - Validates image magic bytes and checks quality warnings
   * - Uses payload-aware batching preserving exact page numbering & overlapping crops
   * - Runs separated Stage A / B / C on Cloudflare Worker (Gemini Interactions API)
   * - Retries transient failures only and NEVER silently skips pages
   * - Reports uploaded/processed/verified page counts and keeps verified=false if any check fails
   * - Falls back to local coordinate-based OCR only when remote service is unreachable
   */
  public static async analyzeImage(
    categoryInput: ListCategory | 'auto' | null | undefined,
    files: File[],
    userMessage?: string,
    onProgress?: (event: VisionProgressEvent) => void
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

    onProgress?.({ stage: 'preprocessing', totalPages: files.length });
    const preprocessed = await Promise.all(files.map((f, idx) => this.preprocessImageFile(f, idx + 1)));
    const qualityWarnings = preprocessed.flatMap((p) => p.qualityWarnings || []);

    const pageGroups = preprocessed.map((item, idx) => {
      const pageIndex = idx + 1;
      const fullItem: VisionBatchItem = {
        name: files[idx].name,
        type: item.aiMimeType || 'image/png',
        size: files[idx].size,
        base64: item.aiBase64,
        pageIndex,
        regionId: `page-${pageIndex}-full`,
        isCrop: false,
      };
      return {
        pageIndex,
        items: [fullItem, ...(item.crops || [])],
      };
    });

    const batches = planVisionBatches(pageGroups, ASSISTANT_CONFIG.MAX_VISION_REQUEST_BYTES);
    const totalCropsSent = pageGroups.reduce((s, g) => s + Math.max(0, g.items.length - 1), 0);

    // 1. Payload-aware remote execution against Cloudflare Worker (Gemini Interactions API)
    try {
      const endpoint = ASSISTANT_CONFIG.VISION_ENDPOINT || '/vision/analyze';
      const timeoutMs = ASSISTANT_CONFIG.VISION_TIMEOUT_MS || 180000;

      const mergedRows: Record<string, any>[] = [];
      const mergedDiagnostics: any[] = [];
      const mergedDiscrepancies: string[] = [];
      const mergedCorrections: string[] = [];
      const mergedHeaders = new Set<string>();
      const candidateSet = new Set<ListCategory>();
      const incompletePages: number[] = [];
      let processedPages = 0;
      let verifiedPages = 0;
      let anySecondPass = false;
      let allBatchesVerified = true;
      let anyTableFound = false;
      let anyMultiTableAmbig = false;
      let anyCategoryAmbig = false;
      let resolvedCategory: ListCategory | null = explicitCategory;
      let lastNoTableReason = '';
      let remoteReachable = false;

      for (let bIdx = 0; bIdx < batches.length; bIdx++) {
        const batch = batches[bIdx];
        onProgress?.({
          stage: 'structure',
          batchIndex: bIdx + 1,
          totalBatches: batches.length,
          totalPages: files.length,
        });

        let data: any = null;
        let lastBatchErr = '';
        for (let attempt = 0; attempt <= 1; attempt++) {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
          try {
            const response = await fetch(endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                category: resolvedCategory || explicitCategory || 'auto',
                images: batch.items,
                schema: (resolvedCategory || explicitCategory)
                  ? CATEGORY_DEFINITIONS[(resolvedCategory || explicitCategory)!].fields
                  : undefined,
                userMessage: userMessage || '',
              }),
              signal: controller.signal,
            }).finally(() => clearTimeout(timeoutId));

            remoteReachable = true;
            if (response.ok) {
              data = await response.json().catch(() => null);
              break;
            }
            const errJson = await response.json().catch(() => null);
            lastBatchErr = errJson?.error || `HTTP ${response.status}`;
            const isTransient = [429, 500, 502, 503, 504].includes(response.status);
            if (!isTransient || attempt === 1) break;
          } catch (err: any) {
            lastBatchErr = err?.name === 'AbortError' ? 'timeout' : 'network_error';
            if (attempt === 1) break;
          }
        }

        if (!data || !data.success) {
          allBatchesVerified = false;
          incompletePages.push(...batch.pageIndices);
          mergedDiscrepancies.push(
            `Lot ${bIdx + 1}/${batches.length} (pages ${batch.pageIndices.join(', ')}) incomplet : ${lastBatchErr || 'erreur'}.`
          );
          if (!remoteReachable) {
            break; // Go straight to local OCR fallback if service is totally unreachable
          }
          continue;
        }

        processedPages += batch.pageIndices.length;
        if (Array.isArray(data.diagnostics)) mergedDiagnostics.push(...data.diagnostics);
        if (Array.isArray(data.detectedHeaders)) data.detectedHeaders.forEach((h: string) => mergedHeaders.add(h));
        if (Array.isArray(data.candidateCategories)) {
          data.candidateCategories.forEach((c: ListCategory) => {
            if (CATEGORY_DEFINITIONS[c]) candidateSet.add(c);
          });
        }
        if (data.multipleTablesAmbiguous) anyMultiTableAmbig = true;
        if (data.categoryAmbiguous) anyCategoryAmbig = true;
        if (data.noTableReason) lastNoTableReason = data.noTableReason;

        if (!resolvedCategory && data.detectedCategory && CATEGORY_DEFINITIONS[data.detectedCategory as ListCategory]) {
          resolvedCategory = data.detectedCategory as ListCategory;
        }

        if (data.verificationSummary) {
          if (data.verificationSummary.secondPassExecuted) anySecondPass = true;
          if (data.verificationSummary.verified) {
            verifiedPages += batch.pageIndices.length;
          } else {
            allBatchesVerified = false;
          }
          if (Array.isArray(data.verificationSummary.discrepanciesFound)) {
            mergedDiscrepancies.push(...data.verificationSummary.discrepanciesFound);
          }
          if (Array.isArray(data.verificationSummary.correctionsApplied)) {
            mergedCorrections.push(...data.verificationSummary.correctionsApplied);
          }
        } else {
          allBatchesVerified = false;
        }

        if (data.tableFound !== false && Array.isArray(data.rows) && data.rows.length > 0) {
          anyTableFound = true;
          for (const r of data.rows) {
            // Preserve original page number from the batch map if model emitted batch-local pageIndex
            const rawPage = Number(r._sourcePage);
            const mappedPage =
              Number.isFinite(rawPage) && rawPage >= 1 && rawPage <= batch.pageIndices.length
                ? batch.pageIndices[rawPage - 1]
                : batch.pageIndices[0];
            mergedRows.push({
              ...r,
              _sourcePage: rawPage && batch.pageIndices.includes(rawPage) ? rawPage : mappedPage,
              _extractionMethod: 'remote_ai',
            });
          }
        }
      }

      if (remoteReachable && processedPages > 0) {
        const pageStats: VisionPageStats = {
          uploadedPages: files.length,
          processedPages,
          verifiedPages,
          incompletePages: Array.from(new Set(incompletePages)).sort((a, b) => a - b),
          batchesExecuted: batches.length,
          cropsSent: totalCropsSent,
        };

        const targetCat: ListCategory = resolvedCategory || explicitCategory || 'patients';

        if (!anyTableFound && pageStats.incompletePages.length === 0) {
          onProgress?.({ stage: 'ready', totalPages: files.length });
          return {
            category: targetCat,
            totalDetected: 0,
            validCount: 0,
            uncertainCount: 0,
            duplicateCount: 0,
            rows: [],
            tableFound: false,
            noTableReason:
              lastNoTableReason ||
              (isAr
                ? 'لم يتم العثور على أي جدول طبي منظم في هذه الصورة.'
                : "Aucun tableau médical structuré n'a été détecté dans cette image."),
            categoryDetected: resolvedCategory,
            categoryAmbiguous: anyCategoryAmbig,
            multipleTablesAmbiguous: anyMultiTableAmbig,
            candidateCategories: Array.from(candidateSet),
            detectedHeaders: Array.from(mergedHeaders),
            verificationSummary: {
              verified: false,
              secondPassExecuted: anySecondPass,
              discrepanciesFound: mergedDiscrepancies,
              correctionsApplied: mergedCorrections,
            },
            extractionSource: 'remote_ai',
            pageStats,
            qualityWarnings,
            diagnostics: mergedDiagnostics,
            summaryMessage:
              lastNoTableReason ||
              (isAr
                ? 'لم يتم اكتشاف أي جدول طبي منظم في الصور المقدمة. لم يتم استيراد أي بيانات.'
                : "Aucun tableau médical structuré n'a été détecté sur les images fournies. Aucune donnée n'a été importée."),
          };
        }

        if (anyMultiTableAmbig || (anyCategoryAmbig && mergedRows.length === 0)) {
          onProgress?.({ stage: 'ready', totalPages: files.length });
          return {
            category: targetCat,
            totalDetected: 0,
            validCount: 0,
            uncertainCount: 0,
            duplicateCount: 0,
            rows: [],
            tableFound: true,
            noTableReason:
              lastNoTableReason ||
              (isAr
                ? 'تحتوي الوثيقة على التباس في الفئة أو عدة جداول مختلفة.'
                : 'Le document présente une ambiguïté de catégorie ou plusieurs tableaux distincts.'),
            categoryDetected: resolvedCategory,
            categoryAmbiguous: anyCategoryAmbig,
            multipleTablesAmbiguous: anyMultiTableAmbig,
            candidateCategories: Array.from(candidateSet),
            detectedHeaders: Array.from(mergedHeaders),
            verificationSummary: {
              verified: false,
              secondPassExecuted: anySecondPass,
              discrepanciesFound: mergedDiscrepancies,
              correctionsApplied: mergedCorrections,
            },
            extractionSource: 'remote_ai',
            pageStats,
            qualityWarnings,
            diagnostics: mergedDiagnostics,
            summaryMessage:
              lastNoTableReason ||
              (isAr
                ? 'يرجى تحديد الفئة الدقيقة للجدول المراد استخراجه.'
                : 'Veuillez préciser la catégorie exacte du tableau à extraire.'),
          };
        }

        if (mergedRows.length > 0) {
          onProgress?.({ stage: 'verification', totalPages: files.length });
          const overlapResult = reconcileOverlappingRows(mergedRows, targetCat);
          if (overlapResult.removedOverlapCount > 0) {
            mergedCorrections.push(
              `${overlapResult.removedOverlapCount} doublon(s) de chevauchement entre crops réconciliés.`
            );
          }

          const result = this.formatAndValidateRows(targetCat, overlapResult.rows);
          const finalVerified =
            allBatchesVerified &&
            anySecondPass &&
            pageStats.incompletePages.length === 0 &&
            mergedDiscrepancies.length === 0;

          onProgress?.({ stage: 'ready', totalPages: files.length });
          return {
            ...result,
            tableFound: true,
            categoryDetected: targetCat,
            categoryMatchesHint: explicitCategory ? targetCat === explicitCategory : true,
            categoryAmbiguous: anyCategoryAmbig,
            candidateCategories: Array.from(candidateSet),
            detectedHeaders: Array.from(mergedHeaders),
            verificationSummary: {
              verified: finalVerified,
              secondPassExecuted: anySecondPass,
              discrepanciesFound: mergedDiscrepancies,
              correctionsApplied: mergedCorrections,
            },
            extractionSource: 'remote_ai',
            pageStats,
            qualityWarnings,
            diagnostics: mergedDiagnostics,
            reconciliationStats: this.buildReconciledExtractionResult(result, 0, 0).reconciliationStats,
          };
        }
      }
    } catch {
      // Remote service unreachable or offline -> fall back cleanly to local coordinate-based OCR
    }

      // Local OCR fallback below executes if remote service is unreachable

    // 2. Local Coordinate-Based OCR Vision Engine fallback (Tesseract.js structured blocks)
    try {
      const localOutcome = await this.runLocalOcrExtractionStructured(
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
          summaryMessage:
            localOutcome.noTableReason ||
            (isAr
              ? 'لم يتم اكتشاف أي جدول طبي منظم في هذه الصورة.'
              : "Aucun tableau médical structuré n'a été détecté dans cette image."),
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
          summaryMessage: localOutcome.noTableReason,
        };
      }

      if (localOutcome.rows.length > 0 && localOutcome.detectedCategory) {
        const validated = this.formatAndValidateRows(localOutcome.detectedCategory, localOutcome.rows);
        return {
          ...validated,
          tableFound: true,
          categoryDetected: localOutcome.detectedCategory,
          detectedHeaders: localOutcome.detectedHeaders,
          extractionSource: 'local_ocr',
        };
      }
    } catch (err: any) {
      console.warn('Local OCR processing error:', err);
    }

    throw new Error(
      isAr
        ? 'تعذر تحليل الصورة. يرجى المحاولة بصورة أكثر وضوحاً.'
        : "Impossible d'analyser l'image. Veuillez réessayer avec une image plus nette."
    );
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
      'référence', 'reference', 'ref', 'nom', 'prénom', 'prenom', 'naissance', 'sexe', 'genre',
      'téléphone', 'telephone', 'tel', 'email', 'adresse', 'wilaya',
      'المرجع', 'اللقب', 'الاسم', 'الإسم', 'تاريخ الميلاد', 'الميلاد', 'الجنس', 'الهاتف', 'الولاية', 'العنوان',
    ],
    consultations: [
      'patient', 'nom patient', 'date', 'motif', 'diagnostic', 'examen', 'clinique',
      'observations', 'traitement', 'recommandations', 'contrôle', 'controle',
      'المريض', 'اسم المريض', 'مرجع المريض', 'التاريخ', 'السبب', 'التشخيص', 'الفحص', 'ملاحظات', 'العلاج', 'توصيات',
    ],
    appointments: [
      'patient', 'date', 'heure', 'horaire', 'durée', 'duree', 'motif', 'statut', 'rdv', 'rendez-vous',
      'المريض', 'اسم المريض', 'التاريخ', 'الوقت', 'الساعة', 'المدة', 'السبب', 'الحالة',
    ],
    prescriptions: [
      'patient', 'médicament', 'medicament', 'dci', 'dosage', 'forme', 'quantité', 'quantite',
      'posologie', 'durée', 'duree', 'instructions', 'ordonnance',
      'المريض', 'الدواء', 'الاسم العلمي', 'الجرعة', 'الشكل', 'الكمية', 'طريقة الاستعمال', 'المدة', 'تعليمات',
    ],
    documents: [
      'patient', 'type', 'type de document', 'date', 'titre', 'contenu', 'médecin', 'medecin', 'document', 'certificat',
      'المريض', 'نوع الوثيقة', 'التاريخ', 'العنوان', 'المحتوى', 'الطبيب',
    ],
    payments: [
      'patient', 'date', 'prestation', 'montant', 'payé', 'paye', 'solde', 'reste', 'mode', 'paiement', 'versement', 'référence',
      'المريض', 'التاريخ', 'البيان', 'المبلغ', 'المدفوع', 'طريقة الدفع', 'المرجع',
    ],
    medicines: [
      'nom commercial', 'commercial', 'marque', 'dci', 'dosage', 'forme', 'conditionnement', 'boite',
      'laboratoire', 'enregistrement', 'مخبر', 'الاسم التجاري', 'الاسم العلمي', 'العيار', 'الشكل', 'التعليب', 'المخبر', 'رقم التسجيل',
    ],
    acts: [
      'acte', "nom de l'acte", 'libellé', 'libelle', 'description', 'tarif', 'prix', 'coût', 'cout',
      'العمل الطبي', 'اسم العمل', 'الوصف', 'السعر', 'التعريفة',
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

  /**
   * Maps raw column header text (FR / AR / EN) directly to a schema field key for a given category.
   * Returns null for row-index columns ("N°", "رقم", "#") so visual row numbers are cleanly ignored.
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

    const matchers: Record<ListCategory, Array<{ key: string; patterns: string[] }>> = {
      patients: [
        { key: 'reference', patterns: ['reference', 'ref', 'dossier', 'matricule', 'المرجع'] },
        { key: 'lastName', patterns: ['nom', 'nom de famille', 'patronyme', 'اللقب'] },
        { key: 'firstName', patterns: ['prenom', 'الاسم', 'الإسم'] },
        { key: 'birthDate', patterns: ['naissance', 'date de naissance', 'ddn', 'تاريخ الميلاد', 'الميلاد'] },
        { key: 'gender', patterns: ['sexe', 'genre', 'الجنس'] },
        { key: 'phone', patterns: ['telephone', 'tel', 'mobile', 'gsm', 'الهاتف'] },
        { key: 'email', patterns: ['email', 'mail', 'courriel', 'البريد'] },
        { key: 'address', patterns: ['adresse', 'rue', 'العنوان'] },
        { key: 'wilaya', patterns: ['wilaya', 'ville', 'الولاية'] },
      ],
      consultations: [
        { key: 'patientReference', patterns: ['ref patient', 'reference', 'ref', 'مرجع المريض', 'المرجع'] },
        { key: 'patientName', patterns: ['nom patient', 'patient', 'nom complet', 'اسم المريض', 'المريض'] },
        { key: 'date', patterns: ['date', 'التاريخ'] },
        { key: 'reason', patterns: ['motif', 'raison', 'السبب'] },
        { key: 'diagnosis', patterns: ['diagnostic', 'diag', 'التشخيص'] },
        { key: 'clinicalExamination', patterns: ['examen clinique', 'examen', 'الفحص السريري', 'الفحص'] },
        { key: 'observations', patterns: ['observations', 'observation', 'notes', 'ملاحظات'] },
        { key: 'plannedTreatment', patterns: ['traitement', 'conduite', 'العلاج'] },
        { key: 'recommendations', patterns: ['recommandations', 'conseils', 'توصيات'] },
        { key: 'followUpDate', patterns: ['controle', 'date de controle', 'suivi', 'تاريخ المتابعة'] },
      ],
      appointments: [
        { key: 'patientReference', patterns: ['ref patient', 'reference', 'ref', 'مرجع المريض'] },
        { key: 'patientName', patterns: ['nom patient', 'patient', 'اسم المريض', 'المريض'] },
        { key: 'date', patterns: ['date', 'التاريخ'] },
        { key: 'time', patterns: ['heure', 'horaire', 'الوقت', 'الساعة'] },
        { key: 'duration', patterns: ['duree', 'min', 'المدة'] },
        { key: 'reason', patterns: ['motif', 'objet', 'السبب'] },
        { key: 'status', patterns: ['statut', 'etat', 'الحالة'] },
      ],
      prescriptions: [
        { key: 'patientReference', patterns: ['ref patient', 'reference', 'ref', 'مرجع المريض'] },
        { key: 'patientName', patterns: ['patient', 'nom patient', 'المريض'] },
        { key: 'date', patterns: ['date', 'التاريخ'] },
        { key: 'medicationName', patterns: ['medicament', 'produit', 'الدواء'] },
        { key: 'dci', patterns: ['dci', 'generique', 'الاسم العلمي'] },
        { key: 'dosage', patterns: ['dosage', 'concentration', 'الجرعة', 'العيار'] },
        { key: 'form', patterns: ['forme', 'galenique', 'الشكل'] },
        { key: 'quantity', patterns: ['quantite', 'qte', 'الكمية'] },
        { key: 'posology', patterns: ['posologie', 'prise', 'طريقة الاستعمال'] },
        { key: 'duration', patterns: ['duree', 'المدة'] },
        { key: 'instructions', patterns: ['instructions', 'remarque', 'تعليمات'] },
      ],
      documents: [
        { key: 'patientReference', patterns: ['ref patient', 'reference', 'ref', 'مرجع المريض'] },
        { key: 'patientName', patterns: ['patient', 'nom patient', 'المريض'] },
        { key: 'type', patterns: ['type de document', 'type', 'categorie', 'نوع الوثيقة'] },
        { key: 'date', patterns: ['date', 'التاريخ'] },
        { key: 'title', patterns: ['titre', 'objet', 'intitule', 'العنوان'] },
        { key: 'content', patterns: ['contenu', 'resume', 'observations', 'المحتوى'] },
        { key: 'doctorName', patterns: ['medecin', 'docteur', 'praticien', 'الطبيب'] },
      ],
      payments: [
        { key: 'patientReference', patterns: ['ref patient', 'مرجع المريض'] },
        { key: 'patientName', patterns: ['patient', 'nom patient', 'المريض'] },
        { key: 'date', patterns: ['date', 'التاريخ'] },
        { key: 'description', patterns: ['prestation', 'libelle', 'acte', 'description', 'البيان'] },
        { key: 'amount', patterns: ['montant da', 'montant', 'total', 'prix', 'المبلغ'] },
        { key: 'amountPaid', patterns: ['montant paye', 'paye', 'verse', 'المبلغ المدفوع', 'المدفوع'] },
        { key: 'paymentMethod', patterns: ['mode de paiement', 'mode', 'paiement', 'طريقة الدفع'] },
        { key: 'reference', patterns: ['reference', 'recu', 'facture', 'المرجع'] },
      ],
      medicines: [
        { key: 'brandName', patterns: ['nom commercial', 'commercial', 'marque', 'nom', 'الاسم التجاري'] },
        { key: 'dci', patterns: ['dci', 'generique', 'الاسم العلمي'] },
        { key: 'dosage', patterns: ['dosage', 'cierre', 'العيار', 'الجرعة'] },
        { key: 'form', patterns: ['forme', 'الشكل'] },
        { key: 'packaging', patterns: ['conditionnement', 'boite', 'التعليب'] },
        { key: 'laboratory', patterns: ['laboratoire', 'labo', 'fabricant', 'المخبر'] },
        { key: 'registrationNumber', patterns: ['enregistrement', 'n enregistrement', 'num enregistrement', 'رقم التسجيل'] },
      ],
      acts: [
        { key: 'name', patterns: ['nom de l acte', 'acte', 'nom', 'libelle', 'اسم العمل', 'العمل الطبي'] },
        { key: 'description', patterns: ['description', 'details', 'الوصف'] },
        { key: 'price', patterns: ['tarif', 'prix', 'montant', 'السعر', 'التعريفة'] },
      ],
    };

    const catMatchers = matchers[category];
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

      // Group consecutive header words into header cells (e.g. "Date de naissance" stays one cell)
      const headerCells: Array<{ words: OcrWordInput[]; x0: number; x1: number; label: string }> = [];
      for (const hw of headerLine.words) {
        const prevCell = headerCells[headerCells.length - 1];
        if (prevCell && hw.bbox.x0 - prevCell.x1 <= colGapThreshold) {
          prevCell.words.push(hw);
          prevCell.x1 = Math.max(prevCell.x1, hw.bbox.x1);
          prevCell.label = prevCell.words.map((w) => w.text).join(' ');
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
          schemaKey: this.mapHeaderCellToSchemaKey(resolvedCategory!, cell.label),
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

        if (nonEmptySchemaCount > 0) {
          rowObj._sourcePage = page.pageIndex;
          rowObj._sourceRowNumber = pageRowObjects.length + 1;
          if (ocrUncertain.size > 0) {
            rowObj._ocrUncertainFields = Array.from(ocrUncertain);
            rowObj._uncertainFields = Array.from(ocrUncertain);
          }
          pageRowObjects.push(rowObj);
        }
      }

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
    if (key === 'amount' || key === 'amountPaid' || key === 'price' || key === 'duration') {
      const cleanNum = normalizeArabicDigits(trimmed).replace(/(?:DA|DZD|دج|min|د|\s)/gi, '').replace(',', '.');
      if (/^\d+(?:\.\d+)?$/.test(cleanNum)) {
        return parseFloat(cleanNum);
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
        // Strip leading row index ("1 |", "1.", "N° 1", "رقم 1") ONLY when clearly an index prefix, never dates/times!
        const withoutIndex = normalizeArabicDigits(line)
          .replace(/^\s*(?:n[°o]?\s*|رقم\s*)?[0-9]{1,4}\s*(?:[.)|]|\s+(?=[\p{L}\u0600-\u06FF]|PAT-|REF-))\s*/iu, '')
          .trim();
        const sig = normalizeComparisonToken(withoutIndex);
        if (!sig || sig.length < 3) continue;

        // Deduplicate identical rows repeated across a page break (carry-over lines on page >= 2)
        if (pageIdx > 0 && seenCrossPageBoundarySigs.has(sig)) continue;

        currentPageSigs.push(sig);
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
  private static splitPreservingEmptyColumns(line: string): string[] {
    const parts = line.split(/[|\t;]+/).map((c) => c.trim());
    // Trim leading/trailing empty strings caused only by outer borders like "| a | b |"
    if (line.trim().startsWith('|') && parts.length > 0 && parts[0] === '') {
      parts.shift();
    }
    if (line.trim().endsWith('|') && parts.length > 0 && parts[parts.length - 1] === '') {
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
        const rawCols = this.splitPreservingEmptyColumns(normalizedDigitsLine);
        if (rawCols.length === headerColMap.length) {
          const rowObj: Record<string, any> = {};
          for (const f of schemaFields) rowObj[f.key] = '';
          let hasData = false;

          for (let c = 0; c < rawCols.length; c++) {
            const key = headerColMap[c];
            if (!key || key === '__INDEX__') continue;
            let cellVal = rawCols[c];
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

          if (hasData) {
            rows.push(rowObj);
            continue;
          }
        }
      }

      // NON-HEADER-ALIGNED DELIMITED OR POSITIONAL FALLBACK
      // Strip leading row index safely ONLY if followed by delimiter/space-before-text (never strip 12/05/2026 or 09:30!)
      const line = normalizedDigitsLine
        .replace(/^\s*(?:n[°o]?\s*|رقم\s*)?[0-9]{1,4}\s*(?:[.)|]|\s+(?=[\p{L}\u0600-\u06FF]|PAT-|REF-))\s*/iu, '')
        .trim();

      if (line.length < 3) continue;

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
        if (nonEmptyDelimitedCols.length === 0) continue;

        const dateInLineMatch = line.match(/\b(\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})\b/);
        const extractedDate = dateInLineMatch ? this.parseDateValue(dateInLineMatch[1]).normalized : '';
        const parts = nonEmptyDelimitedCols;

        if (category === 'consultations') {
          const refMatch = line.match(/PAT-[A-Z0-9-]+/i);
          const patientReference = refMatch ? refMatch[0].toUpperCase() : '';
          const nonRefParts = rawDelimitedCols.filter(
            (p) =>
              (!patientReference || p.toUpperCase() !== patientReference) &&
              (!dateInLineMatch || p !== dateInLineMatch[1])
          );
          const patientName = (nonRefParts[0] || '').trim();
          if (!patientName || this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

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
          if (!patientName || this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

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
          if (!patientName || this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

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
          if (!brandName || this.EXCLUDED_NAME_TOKENS.has(brandName.toUpperCase())) continue;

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
          if (!name || this.EXCLUDED_NAME_TOKENS.has(name.toUpperCase())) continue;
          const rawPriceStr = rawDelimitedCols[1]
            ? normalizeArabicDigits(rawDelimitedCols[1]).replace(/[^\d.]/g, '')
            : '';
          const parsedPrice = rawPriceStr ? parseFloat(rawPriceStr) : NaN;

          rows.push({
            name,
            price: !isNaN(parsedPrice) && parsedPrice > 0 ? parsedPrice : '',
            description: rawDelimitedCols[2] || '',
          });
        } else if (category === 'payments') {
          const refMatch = line.match(/PAT-[A-Z0-9-]+/i);
          const patientReference = refMatch ? refMatch[0].toUpperCase() : '';
          const nonMetaParts = parts.filter(
            (p) =>
              (!patientReference || p.toUpperCase() !== patientReference) &&
              (!dateInLineMatch || p !== dateInLineMatch[1])
          );
          const patientName = nonMetaParts[0] || '';
          if (!patientName || this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

          let description = '';
          let amount: number | '' = '';
          let amountPaid: number | '' = '';
          let paymentMethod = '';

          for (let i = 1; i < nonMetaParts.length; i++) {
            const p = nonMetaParts[i];
            const numClean = normalizeArabicDigits(p).replace(/(?:DA|DZD|دج|\s)/gi, '');
            if (/^\d+(?:\.\d+)?$/.test(numClean)) {
              const val = parseFloat(numClean);
              if (amount === '') {
                amount = val;
              } else if (amountPaid === '') {
                amountPaid = val;
              }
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
          if (!patientName || this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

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
      if (!dateNorm || isNaN(amountNum) || amountNum <= 0) return { isDuplicate: false };

      for (const b of existingDb.billingRecords || (existingDb as any).billing || []) {
        if (b.archived) continue;
        const bDate = (b.date || '').slice(0, 10);
        const samePatient =
          (matchedPatientId && b.patientId === matchedPatientId) ||
          normalizeComparisonToken(b.patientName || '') === normalizeComparisonToken(row.patientName || '');
        const bDesc = normalizeComparisonToken(
          (b.acts || []).map((a) => a.actName || a.name || '').join(' ') || b.notes || ''
        );
        if (samePatient && bDate === dateNorm && Number(b.totalAmount) === amountNum && (!descNorm || bDesc.includes(descNorm))) {
          return { isDuplicate: true, reason: 'Paiement identique déjà enregistré' };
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
        rowData[field.key] = typeof val === 'string' ? val.trim() : val;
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
      patientMatch = this.resolvePatientMatch(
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
      } else if (patientMatch.patient && !rowData.patientReference) {
        rowData.patientReference = patientMatch.patient.reference;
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
        const amountStr = normalizeArabicDigits(String(rowData.amount ?? '')).replace(/(?:DA|DZD|دج|\s)/gi, '');
        const amountNum = amountStr !== '' ? Number(amountStr) : NaN;
        if (isNaN(amountNum) || amountNum <= 0) {
          uncertain.add('amount');
        } else {
          rowData.amount = amountNum;
        }

        if (rowData.amountPaid !== '' && rowData.amountPaid !== undefined && rowData.amountPaid !== null) {
          const paidStr = normalizeArabicDigits(String(rowData.amountPaid)).replace(/(?:DA|DZD|دج|\s)/gi, '');
          const paidNum = paidStr !== '' ? Number(paidStr) : NaN;
          if (isNaN(paidNum) || paidNum < 0 || (!isNaN(amountNum) && paidNum > amountNum)) {
            uncertain.add('amountPaid');
          } else {
            rowData.amountPaid = paidNum;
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
      const priceStr = normalizeArabicDigits(String(rowData.price ?? '')).replace(/(?:DA|DZD|دج|\s)/gi, '');
      const priceNum = priceStr !== '' ? Number(priceStr) : NaN;
      if (isNaN(priceNum) || priceNum <= 0) {
        uncertain.add('price');
      } else {
        rowData.price = priceNum;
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

    const seenBatchSignatures = new Set<string>();
    const seenBatchRefs = new Set<string>();
    const seenBatchPhones = new Set<string>();

    const formattedRows: ExtractedRecordRow[] = rowsInput.map((raw, idx) => {
      const prevUncertainCount = Array.isArray(raw._uncertainFields) ? raw._uncertainFields.length : 0;
      const prevIsDuplicate = Boolean(raw._isDuplicate);

      const { rowData, uncertainFields: deterministicUncertain, patientMatch } = this.validateSingleRow(
        category,
        raw,
        existingPatients
      );

      // Preserve AI-flagged & OCR-flagged uncertain fields unless user manually reviewed/edited that specific field
      const editedFields = new Set<string>(Array.isArray(raw._editedFields) ? raw._editedFields : []);
      const prevSnapshot: Record<string, string> =
        raw._uncertainSnapshot && typeof raw._uncertainSnapshot === 'object' ? { ...raw._uncertainSnapshot } : {};

      const initialAiUncertain: string[] = isInitialExtraction
        ? Array.isArray(raw._aiUncertainFields)
          ? raw._aiUncertainFields
          : Array.isArray(raw._uncertainFields) && !Array.isArray(raw._ocrUncertainFields)
          ? raw._uncertainFields
          : []
        : Array.isArray(raw._aiUncertainFields)
        ? raw._aiUncertainFields
        : [];

      const initialOcrUncertain: string[] = isInitialExtraction
        ? Array.isArray(raw._ocrUncertainFields)
          ? raw._ocrUncertainFields
          : []
        : Array.isArray(raw._ocrUncertainFields)
        ? raw._ocrUncertainFields
        : [];

      if (isInitialExtraction) {
        for (const k of [...initialAiUncertain, ...initialOcrUncertain]) {
          if (schemaKeys.has(k) && prevSnapshot[k] === undefined) {
            prevSnapshot[k] = String(rowData[k] ?? '');
          }
        }
      }

      const filterRemainingUncertain = (list: string[]): string[] =>
        list
          .filter((k) => schemaKeys.has(k))
          .filter((k) => {
            if (isInitialExtraction) return true;
            if (editedFields.has(k)) return false;
            // Also detect direct value edits even if caller did not maintain _editedFields
            const currentVal = String(rowData[k] ?? '');
            if (prevSnapshot[k] !== undefined && currentVal !== prevSnapshot[k]) {
              editedFields.add(k);
              return false;
            }
            return true;
          });

      const remainingAiUncertain = filterRemainingUncertain(initialAiUncertain);
      const remainingOcrUncertain = filterRemainingUncertain(initialOcrUncertain);

      const finalUncertainSet = new Set<string>([
        ...remainingAiUncertain,
        ...remainingOcrUncertain,
        ...deterministicUncertain,
      ]);
      const mergedUncertainFields = Array.from(finalUncertainSet);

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
      const batchSig = this.getDuplicateSignature(category, rowData, patientMatch?.patient?.id);
      if (!isDuplicate && batchSig) {
        if (seenBatchSignatures.has(batchSig)) {
          isDuplicate = true;
          duplicateReason = 'Doublon détecté dans le lot extrait';
        }
      }
      if (batchSig) {
        seenBatchSignatures.add(batchSig);
      }

      if (category === 'patients') {
        const refUpper = String(rowData.reference || '').trim().toUpperCase();
        const phoneNorm = rowData.phone ? String(rowData.phone).trim() : '';
        if (!isDuplicate && refUpper && seenBatchRefs.has(refUpper)) {
          isDuplicate = true;
          duplicateReason = `Référence en doublon dans le lot (${refUpper})`;
        }
        if (!isDuplicate && phoneNorm && seenBatchPhones.has(phoneNorm)) {
          isDuplicate = true;
          duplicateReason = `Téléphone en doublon dans le lot (${phoneNorm})`;
        }
        if (refUpper) seenBatchRefs.add(refUpper);
        if (phoneNorm) seenBatchPhones.add(phoneNorm);
      }

      // Incomplete / AI-flagged uncertain rows are ALWAYS unchecked (_selected: false)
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
        _ocrDisagreements: Array.isArray(raw._ocrDisagreements) ? raw._ocrDisagreements : undefined,
        _editedFields: Array.from(editedFields),
        _uncertainSnapshot: prevSnapshot,
        _sourcePage: raw._sourcePage,
        _sourceRowNumber: raw._sourceRowNumber,
        _sourceRegion: raw._sourceRegion,
        _fieldConfidence: raw._fieldConfidence,
        _extractionMethod: raw._extractionMethod,
        _sourceSheetName: raw._sourceSheetName,
        _sourceExcelRowNumber: raw._sourceExcelRowNumber,
        _sourceOriginalCells: raw._sourceOriginalCells,
        _sourceColumnMapping: raw._sourceColumnMapping,
        _isDuplicate: isDuplicate,
        _duplicateReason: duplicateReason,
        _patientMatchStatus: patientMatch?.status,
        _patientMatchReason: patientMatch?.reason,
        _matchedPatientId: patientMatch?.patient?.id,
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
   * Builds a reconciled ExtractionResult with guaranteed arithmetic statistics
   * reused by both Vision extraction and local Excel spreadsheet import.
   */
  public static buildReconciledExtractionResult(
    baseResult: ExtractionResult,
    skippedEmptyRows = 0,
    ambiguousMappingColumns = 0
  ): ExtractionResult {
    const rows = baseResult.rows || [];
    const parsedRows = rows.length;
    const validRows = rows.filter((r) => (!r._uncertainFields || r._uncertainFields.length === 0) && !r._isDuplicate).length;
    const duplicateRows = rows.filter((r) => Boolean(r._isDuplicate)).length;
    const missingRequiredOrInvalidRows = rows.filter(
      (r) => !r._isDuplicate && Array.isArray(r._uncertainFields) && r._uncertainFields.length > 0
    ).length;
    const approvedSelectedRows = rows.filter(
      (r) => r._selected && (!r._uncertainFields || r._uncertainFields.length === 0)
    ).length;

    const reconciliationStats: ReconciledExtractionStats = {
      totalNonEmptyRows: parsedRows,
      parsedRows,
      validRows,
      missingRequiredOrInvalidRows,
      ambiguousMappingColumns,
      duplicateRows,
      skippedEmptyRows,
      approvedSelectedRows,
    };

    return {
      ...baseResult,
      totalDetected: parsedRows,
      validCount: validRows,
      uncertainCount: rows.filter((r) => Array.isArray(r._uncertainFields) && r._uncertainFields.length > 0).length,
      duplicateCount: duplicateRows,
      reconciliationStats,
    };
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
