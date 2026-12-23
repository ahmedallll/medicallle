/**
 * MediFlow DZ — Fully Local Excel Spreadsheet Extraction Engine (.xlsx / .xls)
 *
 * STRICT PRIVACY GUARANTEE:
 * - Parses spreadsheets 100% locally in the browser/Electron renderer using `xlsx`.
 * - ZERO network calls, ZERO Cloudflare Worker calls, ZERO Gemini / AI calls.
 * - Never executes formulas, macros, or external links (reads cached values only).
 * - Reuses VisionExtractionService validation, patient matching, duplicate detection,
 *   and transactional import workflow.
 */

import * as XLSX from 'xlsx';
import { ASSISTANT_CONFIG } from '../config/assistant';
import type { DatabaseSchema } from '../types';
import {
  CATEGORY_DEFINITIONS,
  ExtractionResult,
  ListCategory,
  VisionExtractionService,
} from './visionExtractionService';

export interface SpreadsheetValidationError {
  code:
    | 'UNSUPPORTED_EXTENSION'
    | 'FILE_EMPTY'
    | 'FILE_TOO_LARGE'
    | 'INVALID_WORKBOOK'
    | 'TOO_MANY_SHEETS'
    | 'SHEET_LIMIT_EXCEEDED'
    | 'CELL_LIMIT_EXCEEDED'
    | 'NO_VISIBLE_SHEETS';
  messageFr: string;
  messageAr: string;
  messageEn: string;
}

export interface SpreadsheetSheetInfo {
  name: string;
  hidden: boolean;
  rowCount: number;
  colCount: number;
  nonEmptyRowCount: number;
  suggestedHeaderRow: number; // 1-based Excel row number
  suggestedCategory: ListCategory | null;
  categoryAmbiguous: boolean;
  candidateCategories: ListCategory[];
}

export interface SpreadsheetColumnMappingItem {
  colIndex: number;
  excelColLetter: string;
  headerText: string;
  sampleValues: string[];
  mappedField: string | null; // schema key or null (ignored)
  confidence: 'high' | 'medium' | 'low' | 'manual' | 'unmapped';
  ambiguous: boolean;
  candidateFields: string[];
}

export interface ParsedWorkbookContext {
  fileName: string;
  fileSize: number;
  date1904: boolean;
  sheets: SpreadsheetSheetInfo[];
  hiddenSheets: string[];
  workbook: XLSX.WorkBook;
}

export interface SheetPreviewData {
  sheetName: string;
  headerRowNumber: number; // 1-based Excel row number
  category: ListCategory;
  categoryAmbiguous: boolean;
  candidateCategories: ListCategory[];
  headers: string[];
  columns: SpreadsheetColumnMappingItem[];
  totalNonEmptyRows: number;
  skippedEmptyRows: number;
  formulaMissingCacheCount: number;
  sampleExcelRows: Array<{ excelRowNumber: number; cells: string[] }>;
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
 * FR / AR / EN column alias dictionary across all 8 MediFlow DZ categories.
 * Exact normalized matches score highest; substring matches only score when unambiguous.
 */
const FIELD_ALIASES: Record<ListCategory, Record<string, string[]>> = {
  patients: {
    reference: ['reference', 'ref', 'dossier', 'n dossier', 'num dossier', 'matricule', 'code patient', 'id patient', 'المرجع', 'رقم الملف'],
    lastName: ['nom', 'nom de famille', 'patronyme', 'last name', 'lastname', 'surname', 'family name', 'اللقب', 'اسم العائلة'],
    firstName: ['prenom', 'first name', 'firstname', 'given name', 'الاسم', 'الإسم'],
    birthDate: ['date de naissance', 'date naissance', 'naissance', 'ddn', 'dob', 'birth date', 'birthdate', 'تاريخ الميلاد', 'الميلاد'],
    gender: ['sexe', 'genre', 'gender', 'sex', 'الجنس'],
    phone: ['telephone', 'tel', 'mobile', 'gsm', 'portable', 'phone', 'numero telephone', 'num tel', 'الهاتف', 'رقم الهاتف', 'الجوال'],
    email: ['email', 'e mail', 'mail', 'courriel', 'البريد', 'البريد الالكتروني', 'البريد الإلكتروني'],
    address: ['adresse', 'rue', 'address', 'domicile', 'العنوان'],
    wilaya: ['wilaya', 'ville', 'province', 'city', 'الولاية', 'المدينة'],
  },
  consultations: {
    patientReference: ['ref patient', 'reference patient', 'reference', 'ref', 'dossier', 'patient ref', 'مرجع المريض', 'المرجع'],
    patientName: ['nom patient', 'patient', 'nom complet', 'patient name', 'malade', 'اسم المريض', 'المريض'],
    date: ['date', 'date consultation', 'consultation date', 'التاريخ', 'تاريخ الاستشارة'],
    reason: ['motif', 'raison', 'reason', 'motif consultation', 'السبب', 'سبب الزيارة'],
    diagnosis: ['diagnostic', 'diag', 'diagnosis', 'التشخيص'],
    clinicalExamination: ['examen clinique', 'examen', 'clinical exam', 'examination', 'الفحص السريري', 'الفحص'],
    observations: ['observations', 'observation', 'notes', 'remarques', 'ملاحظات'],
    plannedTreatment: ['traitement', 'conduite', 'conduite a tenir', 'treatment', 'العلاج'],
    recommendations: ['recommandations', 'conseils', 'recommendations', 'توصيات'],
    followUpDate: ['date de controle', 'controle', 'suivi', 'prochain rdv', 'follow up', 'follow up date', 'تاريخ المتابعة'],
  },
  appointments: {
    patientReference: ['ref patient', 'reference patient', 'reference', 'ref', 'patient ref', 'مرجع المريض'],
    patientName: ['nom patient', 'patient', 'nom complet', 'patient name', 'اسم المريض', 'المريض'],
    date: ['date', 'date rdv', 'appointment date', 'التاريخ', 'تاريخ الموعد'],
    time: ['heure', 'horaire', 'time', 'start time', 'الوقت', 'الساعة'],
    duration: ['duree', 'duree min', 'min', 'duration', 'المدة'],
    reason: ['motif', 'objet', 'reason', 'السبب'],
    status: ['statut', 'etat', 'status', 'الحالة'],
  },
  prescriptions: {
    patientReference: ['ref patient', 'reference patient', 'reference', 'ref', 'مرجع المريض'],
    patientName: ['patient', 'nom patient', 'patient name', 'المريض', 'اسم المريض'],
    date: ['date', 'date ordonnance', 'prescription date', 'التاريخ'],
    medicationName: ['medicament', 'produit', 'nom medicament', 'medication', 'drug', 'الدواء', 'اسم الدواء'],
    dci: ['dci', 'generique', 'generic', 'generic name', 'الاسم العلمي'],
    dosage: ['dosage', 'concentration', 'strength', 'الجرعة', 'العيار'],
    form: ['forme', 'galenique', 'form', 'الشكل', 'الشكل الصيدلاني'],
    quantity: ['quantite', 'qte', 'quantity', 'qty', 'الكمية'],
    posology: ['posologie', 'prise', 'posology', 'frequence', 'frequency', 'طريقة الاستعمال'],
    duration: ['duree', 'duration', 'المدة'],
    instructions: ['instructions', 'remarque', 'notes', 'تعليمات'],
  },
  documents: {
    patientReference: ['ref patient', 'reference patient', 'reference', 'ref', 'مرجع المريض'],
    patientName: ['patient', 'nom patient', 'patient name', 'المريض', 'اسم المريض'],
    type: ['type de document', 'type document', 'type', 'categorie', 'document type', 'نوع الوثيقة'],
    date: ['date', 'date document', 'document date', 'التاريخ'],
    title: ['titre', 'objet', 'intitule', 'title', 'العنوان'],
    content: ['contenu', 'resume', 'observations', 'content', 'المحتوى'],
    doctorName: ['medecin', 'docteur', 'praticien', 'doctor', 'الطبيب'],
  },
  payments: {
    patientReference: ['ref patient', 'reference patient', 'مرجع المريض'],
    patientName: ['patient', 'nom patient', 'patient name', 'المريض', 'اسم المريض'],
    date: ['date', 'date paiement', 'payment date', 'التاريخ'],
    description: ['prestation', 'libelle', 'acte', 'description', 'motif', 'service', 'البيان'],
    amount: ['montant da', 'montant', 'total', 'prix', 'amount', 'tarif', 'المبلغ'],
    amountPaid: ['montant paye', 'paye', 'verse', 'amount paid', 'paid', 'المبلغ المدفوع', 'المدفوع'],
    paymentMethod: ['mode de paiement', 'mode paiement', 'mode', 'paiement', 'payment method', 'method', 'طريقة الدفع'],
    reference: ['reference', 'recu', 'facture', 'n recu', 'receipt', 'المرجع'],
  },
  medicines: {
    brandName: ['nom commercial', 'commercial', 'marque', 'nom', 'brand', 'brand name', 'الاسم التجاري'],
    dci: ['dci', 'generique', 'generic', 'الاسم العلمي'],
    dosage: ['dosage', 'strength', 'العيار', 'الجرعة'],
    form: ['forme', 'form', 'الشكل'],
    packaging: ['conditionnement', 'boite', 'packaging', 'التعليب'],
    laboratory: ['laboratoire', 'labo', 'fabricant', 'laboratory', 'المخبر'],
    registrationNumber: ['enregistrement', 'n enregistrement', 'num enregistrement', 'registration', 'رقم التسجيل'],
  },
  acts: {
    name: ['nom de l acte', 'nom acte', 'acte', 'nom', 'libelle', 'name', 'service', 'اسم العمل', 'العمل الطبي'],
    description: ['description', 'details', 'desc', 'الوصف'],
    price: ['tarif', 'prix', 'montant', 'price', 'tarif da', 'prix da', 'السعر', 'التعريفة'],
  },
};

function normalizeArabicDigits(input: string): string {
  if (!input) return '';
  return String(input)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeToken(input: string): string {
  if (!input) return '';
  return normalizeArabicDigits(String(input))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isIndexHeader(raw: string): boolean {
  const norm = normalizeToken(raw);
  const t = raw.trim();
  return (
    t === '#' ||
    /^n[°o]$/i.test(t) ||
    norm === 'n' ||
    norm === 'no' ||
    norm === 'num' ||
    norm === 'numero' ||
    norm === 'index' ||
    norm === 'id' ||
    norm === 'رقم' ||
    norm === 'الرقم'
  );
}

/**
 * Converts Excel serial date number to ISO YYYY-MM-DD supporting BOTH 1900 (with Lotus leap bug) and 1904 systems.
 */
export function excelSerialToIsoDate(serial: number, date1904 = false): { normalized: string; valid: boolean } {
  if (!Number.isFinite(serial) || serial < 1 || serial > 100000) {
    return { normalized: String(serial), valid: false };
  }
  const intDays = Math.floor(serial);
  let epochMs: number;
  if (date1904) {
    // Excel 1904 system (Mac): day 0 = 1904-01-01
    epochMs = Date.UTC(1904, 0, 1) + intDays * 86400000;
  } else {
    // Excel 1900 system (Windows): day 1 = 1900-01-01, day 60 is nonexistent 1900-02-29
    const adjusted = intDays >= 60 ? intDays - 2 : intDays - 1;
    epochMs = Date.UTC(1900, 0, 1) + adjusted * 86400000;
  }
  const d = new Date(epochMs);
  if (isNaN(d.getTime())) return { normalized: String(serial), valid: false };
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  if (yyyy < 1900 || yyyy > 2100) return { normalized: `${yyyy}-${mm}-${dd}`, valid: false };
  return { normalized: `${yyyy}-${mm}-${dd}`, valid: true };
}

/**
 * Deterministic currency & numeric parser (DA / DZD / دج / FR comma decimals / spaces / Arabic-Indic digits).
 */
export function parseSpreadsheetNumber(raw: any): { value: number | string; valid: boolean } {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? { value: raw, valid: true } : { value: '', valid: false };
  }
  const rawStr = String(raw ?? '').trim();
  if (!rawStr) return { value: '', valid: false };

  let cleaned = normalizeArabicDigits(rawStr)
    .replace(/\u00a0|\u202f|\s/g, '')
    .replace(/(?:DA|DZD|د\.?ج\.?|دينار)/gi, '');

  // Handle FR format like 1.500,50 or 1,500.50 or 1500,50
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    // Single comma followed by 1-2 digits -> decimal separator; 3 digits -> thousands separator
    if (/,\d{1,2}$/.test(cleaned)) {
      cleaned = cleaned.replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  }

  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return { value: rawStr, valid: false };
  }
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? { value: n, valid: true } : { value: rawStr, valid: false };
}

/**
 * Parses a spreadsheet cell date deterministically (handles Date objects, Excel serials 1900/1904,
 * ISO YYYY-MM-DD, DZ/FR DD/MM/YYYY, and flags ambiguous/invalid strings without guessing).
 */
export function parseSpreadsheetDate(
  rawCellValue: any,
  formattedText: string,
  date1904 = false
): { normalized: string; valid: boolean; ambiguous: boolean } {
  if (rawCellValue instanceof Date && !isNaN(rawCellValue.getTime())) {
    const yyyy = rawCellValue.getFullYear();
    const mm = String(rawCellValue.getMonth() + 1).padStart(2, '0');
    const dd = String(rawCellValue.getDate()).padStart(2, '0');
    return { normalized: `${yyyy}-${mm}-${dd}`, valid: yyyy >= 1900 && yyyy <= 2100, ambiguous: false };
  }

  if (typeof rawCellValue === 'number' && Number.isFinite(rawCellValue)) {
    const conv = excelSerialToIsoDate(rawCellValue, date1904);
    return { ...conv, ambiguous: false };
  }

  const text = normalizeArabicDigits(String(formattedText || rawCellValue || '')).trim();
  if (!text) return { normalized: '', valid: false, ambiguous: false };

  // ISO format YYYY-MM-DD
  if (/^\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}$/.test(text)) {
    const res = VisionExtractionService.parseDateValue(text);
    return { normalized: res.normalized, valid: res.valid, ambiguous: false };
  }

  // DD/MM/YYYY (DZ/FR day-first standard)
  const dmyMatch = text.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (dmyMatch) {
    const a = parseInt(dmyMatch[1], 10);
    const b = parseInt(dmyMatch[2], 10);
    const res = VisionExtractionService.parseDateValue(text);
    if (!res.valid) {
      return { normalized: text, valid: false, ambiguous: false };
    }
    // Note: if both day and month <= 12 and different, we apply DZ/FR day-first without failing;
    // only flag ambiguous when year is 2-digit AND both parts <= 12 (highly ambiguous external export).
    const ambiguous = dmyMatch[3].length === 2 && a <= 12 && b <= 12 && a !== b;
    return { normalized: res.normalized, valid: true, ambiguous };
  }

  return { normalized: text, valid: false, ambiguous: false };
}

/**
 * Formats a raw Excel cell to string safely, preserving leading zeros on phone/ref strings
 * and NEVER evaluating formulas (uses cached .v / .w only).
 */
function readCellSafe(cell: XLSX.CellObject | undefined): {
  text: string;
  rawValue: any;
  isFormulaWithoutCache: boolean;
} {
  if (!cell) return { text: '', rawValue: '', isFormulaWithoutCache: false };
  if (cell.f && (cell.v === undefined || cell.v === null)) {
    return { text: '', rawValue: '', isFormulaWithoutCache: true };
  }
  if (cell.w !== undefined && cell.w !== null && String(cell.w).trim() !== '') {
    return {
      text: String(cell.w).trim(),
      rawValue: cell.v !== undefined ? cell.v : cell.w,
      isFormulaWithoutCache: false,
    };
  }
  if (cell.v === undefined || cell.v === null) {
    return { text: '', rawValue: '', isFormulaWithoutCache: false };
  }
  return {
    text: String(cell.v).trim(),
    rawValue: cell.v,
    isFormulaWithoutCache: false,
  };
}

/**
 * Validates file extension, emptiness, and size before parsing.
 */
export function validateExcelFileMeta(fileName: string, fileSize: number): SpreadsheetValidationError | null {
  const lower = String(fileName || '').toLowerCase();
  const hasAllowedExt = ASSISTANT_CONFIG.ALLOWED_EXCEL_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!hasAllowedExt) {
    return {
      code: 'UNSUPPORTED_EXTENSION',
      messageFr: 'Format de fichier non supporté. Veuillez sélectionner un fichier Excel (.xlsx ou .xls).',
      messageAr: 'تنسيق الملف غير مدعوم. يرجى اختيار ملف Excel (.xlsx أو .xls).',
      messageEn: 'Unsupported file format. Please select an Excel file (.xlsx or .xls).',
    };
  }
  if (!fileSize || fileSize <= 0) {
    return {
      code: 'FILE_EMPTY',
      messageFr: 'Le fichier Excel sélectionné est vide.',
      messageAr: 'ملف Excel المحدد فارغ.',
      messageEn: 'The selected Excel file is empty.',
    };
  }
  if (fileSize > ASSISTANT_CONFIG.MAX_EXCEL_SIZE_BYTES) {
    const maxMb = Math.round(ASSISTANT_CONFIG.MAX_EXCEL_SIZE_BYTES / (1024 * 1024));
    return {
      code: 'FILE_TOO_LARGE',
      messageFr: `Le fichier Excel dépasse la taille maximale autorisée (${maxMb} Mo).`,
      messageAr: `يتجاوز ملف Excel الحد الأقصى المسموح به (${maxMb} ميغابايت).`,
      messageEn: `The Excel file exceeds the maximum allowed size (${maxMb} MB).`,
    };
  }
  return null;
}

export class SpreadsheetExtractionService {
  /**
   * Builds a dense 2D matrix from a worksheet, preserving 1-based Excel row positions,
   * propagating header/single-row merged cell values safely, and tracking formulas missing cached values.
   */
  private static extractSheetMatrix(
    sheet: XLSX.WorkSheet,
    maxRows: number = ASSISTANT_CONFIG.MAX_EXCEL_ROWS,
    maxCols: number = ASSISTANT_CONFIG.MAX_EXCEL_COLS
  ): {
    rows: Array<{ excelRowNumber: number; cells: string[]; rawValues: any[]; formulaMissingCols: number[] }>;
    colCount: number;
    rowCount: number;
    formulaMissingCacheCount: number;
  } {
    const ref = sheet['!ref'];
    if (!ref) {
      return { rows: [], colCount: 0, rowCount: 0, formulaMissingCacheCount: 0 };
    }
    const range = XLSX.utils.decode_range(ref);
    const totalRows = range.e.r - range.s.r + 1;
    const totalCols = range.e.c - range.s.c + 1;

    if (totalRows > maxRows || totalCols > maxCols) {
      const err: any = new Error(
        `Limites dépassées (${totalRows} lignes × ${totalCols} colonnes ; max ${maxRows}×${maxCols}).`
      );
      err.code = 'SHEET_LIMIT_EXCEEDED';
      throw err;
    }
    if (totalRows * totalCols > ASSISTANT_CONFIG.MAX_EXCEL_CELLS) {
      const err: any = new Error(
        `Nombre total de cellules excessif (${totalRows * totalCols} ; max ${ASSISTANT_CONFIG.MAX_EXCEL_CELLS}).`
      );
      err.code = 'CELL_LIMIT_EXCEEDED';
      throw err;
    }

    // Build merge lookup for top-left values (safe propagation for merged headers / cells)
    const mergeMap = new Map<string, { r: number; c: number }>();
    if (Array.isArray(sheet['!merges'])) {
      for (const m of sheet['!merges']) {
        for (let r = m.s.r; r <= m.e.r; r++) {
          for (let c = m.s.c; c <= m.e.c; c++) {
            if (r !== m.s.r || c !== m.s.c) {
              mergeMap.set(`${r}:${c}`, { r: m.s.r, c: m.s.c });
            }
          }
        }
      }
    }

    let formulaMissingCacheCount = 0;
    const matrix: Array<{ excelRowNumber: number; cells: string[]; rawValues: any[]; formulaMissingCols: number[] }> = [];

    for (let r = range.s.r; r <= range.e.r; r++) {
      const cells: string[] = [];
      const rawValues: any[] = [];
      const formulaMissingCols: number[] = [];

      for (let c = range.s.c; c <= range.e.c; c++) {
        const directAddr = XLSX.utils.encode_cell({ r, c });
        let cellObj = sheet[directAddr] as XLSX.CellObject | undefined;
        if (!cellObj) {
          const origin = mergeMap.get(`${r}:${c}`);
          if (origin) {
            cellObj = sheet[XLSX.utils.encode_cell(origin)] as XLSX.CellObject | undefined;
          }
        }
        const read = readCellSafe(cellObj);
        if (read.isFormulaWithoutCache) {
          formulaMissingCacheCount++;
          formulaMissingCols.push(c - range.s.c);
        }
        cells.push(read.text);
        rawValues.push(read.rawValue);
      }

      matrix.push({
        excelRowNumber: r + 1, // True 1-based Excel row number
        cells,
        rawValues,
        formulaMissingCols,
      });
    }

    return {
      rows: matrix,
      colCount: totalCols,
      rowCount: totalRows,
      formulaMissingCacheCount,
    };
  }

  /**
   * Parses an Excel workbook strictly locally from an ArrayBuffer (zero network/AI calls).
   */
  public static parseWorkbookBuffer(
    buffer: ArrayBuffer | Uint8Array,
    fileName: string,
    fileSize: number
  ): ParsedWorkbookContext {
    const validationErr = validateExcelFileMeta(fileName, fileSize);
    if (validationErr) {
      const err: any = new Error(validationErr.messageFr);
      err.code = validationErr.code;
      err.localized = validationErr;
      throw err;
    }

    let workbook: XLSX.WorkBook;
    try {
      const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
      workbook = XLSX.read(data, {
        type: 'array',
        cellDates: false, // Handle serials explicitly with 1900/1904 awareness
        cellFormula: true,
        cellText: true,
        cellNF: true,
      });
    } catch {
      const err: any = new Error("Impossible de lire le fichier Excel. Vérifiez qu'il n'est pas corrompu ou protégé par mot de passe.");
      err.code = 'INVALID_WORKBOOK';
      throw err;
    }

    const sheetNames = workbook.SheetNames || [];
    if (sheetNames.length === 0) {
      const err: any = new Error('Le classeur Excel ne contient aucune feuille.');
      err.code = 'INVALID_WORKBOOK';
      throw err;
    }
    if (sheetNames.length > ASSISTANT_CONFIG.MAX_EXCEL_SHEETS) {
      const err: any = new Error(`Trop de feuilles (${sheetNames.length} ; max ${ASSISTANT_CONFIG.MAX_EXCEL_SHEETS}).`);
      err.code = 'TOO_MANY_SHEETS';
      throw err;
    }

    const date1904 = Boolean(workbook.Workbook?.WBProps?.date1904);
    const metaSheets = workbook.Workbook?.Sheets || [];
    const hiddenSheets: string[] = [];
    const sheets: SpreadsheetSheetInfo[] = [];

    for (let i = 0; i < sheetNames.length; i++) {
      const name = sheetNames[i];
      const hidden = Boolean(metaSheets[i]?.Hidden && metaSheets[i].Hidden !== 0);
      if (hidden) hiddenSheets.push(name);

      const ws = workbook.Sheets[name];
      const mat = this.extractSheetMatrix(ws);
      const nonEmptyRows = mat.rows.filter((r) => r.cells.some((c) => c.trim().length > 0));
      const headerDetection = this.detectHeaderRowFromMatrix(mat.rows);
      const headerCells = headerDetection.headerCells;
      const sampleLines = mat.rows
        .slice(headerDetection.rowIdx + 1, headerDetection.rowIdx + 6)
        .map((r) => r.cells.filter(Boolean).join(' | '));
      const catOutcome = VisionExtractionService.detectCategoryFromTableContent(
        [headerCells.filter(Boolean).join(' | ')],
        sampleLines
      );

      sheets.push({
        name,
        hidden,
        rowCount: mat.rowCount,
        colCount: mat.colCount,
        nonEmptyRowCount: nonEmptyRows.length,
        suggestedHeaderRow: headerDetection.excelRowNumber,
        suggestedCategory: catOutcome.detectedCategory,
        categoryAmbiguous: catOutcome.ambiguous,
        candidateCategories: catOutcome.candidateCategories,
      });
    }

    return {
      fileName,
      fileSize,
      date1904,
      sheets,
      hiddenSheets,
      workbook,
    };
  }

  /**
   * Convenience wrapper to parse a browser File object strictly locally.
   */
  public static async parseWorkbookFile(file: File): Promise<ParsedWorkbookContext> {
    const validationErr = validateExcelFileMeta(file.name, file.size);
    if (validationErr) {
      const err: any = new Error(validationErr.messageFr);
      err.code = validationErr.code;
      err.localized = validationErr;
      throw err;
    }
    const ab = await file.arrayBuffer();
    return this.parseWorkbookBuffer(ab, file.name, file.size);
  }

  /**
   * Deterministic header-row detection by scoring alias hits and non-empty text density across top 15 rows.
   */
  private static detectHeaderRowFromMatrix(
    rows: Array<{ excelRowNumber: number; cells: string[] }>
  ): { rowIdx: number; excelRowNumber: number; headerCells: string[] } {
    let bestIdx = 0;
    let bestScore = -1;
    const limit = Math.min(rows.length, 15);

    const allKnownAliases = new Set<string>();
    for (const cat of ALL_CATEGORIES) {
      for (const aliases of Object.values(FIELD_ALIASES[cat])) {
        aliases.forEach((a) => allKnownAliases.add(normalizeToken(a)));
      }
    }

    for (let i = 0; i < limit; i++) {
      const nonEmpty = rows[i].cells.filter((c) => c.trim().length > 0);
      if (nonEmpty.length < 2) continue;

      let score = 0;
      for (const cell of nonEmpty) {
        const norm = normalizeToken(cell);
        if (!norm) continue;
        if (allKnownAliases.has(norm) || isIndexHeader(cell)) {
          score += 3;
        } else if (Array.from(allKnownAliases).some((a) => a.length >= 4 && norm.includes(a))) {
          score += 1;
        }
        // Penalize rows full of numbers or dates (likely data rows, not headers)
        if (/^\d{4}-\d{2}-\d{2}$/.test(cell) || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(cell) || /^\d{8,}$/.test(cell.replace(/\s/g, ''))) {
          score -= 2;
        }
      }
      // Bonus for wider candidate header rows
      score += Math.min(nonEmpty.length, 10) * 0.25;

      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    const row = rows[bestIdx];
    return {
      rowIdx: bestIdx,
      excelRowNumber: row ? row.excelRowNumber : 1,
      headerCells: row ? row.cells : [],
    };
  }

  /**
   * Deterministically maps each header column to a schema field with scoring & ambiguity detection.
   * Never silently assigns two columns to the same field or hides tied alias scores.
   */
  public static mapHeadersToFields(
    category: ListCategory,
    headers: string[],
    sampleRows: string[][]
  ): SpreadsheetColumnMappingItem[] {
    const aliasesByField = FIELD_ALIASES[category];
    const items: SpreadsheetColumnMappingItem[] = headers.map((headerText, colIndex) => {
      const sampleValues = sampleRows
        .map((r) => (r[colIndex] || '').trim())
        .filter(Boolean)
        .slice(0, 3);
      const excelColLetter = XLSX.utils.encode_col(colIndex);
      const cleanHeader = (headerText || '').trim();

      if (!cleanHeader || isIndexHeader(cleanHeader)) {
        return {
          colIndex,
          excelColLetter,
          headerText: cleanHeader,
          sampleValues,
          mappedField: null,
          confidence: 'unmapped',
          ambiguous: false,
          candidateFields: [],
        };
      }

      const norm = normalizeToken(cleanHeader);
      const scored: Array<{ field: string; score: number }> = [];

      for (const [field, aliases] of Object.entries(aliasesByField)) {
        let best = 0;
        for (const alias of aliases) {
          const nAlias = normalizeToken(alias);
          if (!nAlias) continue;
          if (norm === nAlias) {
            best = Math.max(best, 100);
          } else if (nAlias.length >= 4 && norm.includes(nAlias)) {
            // Prefer longer specific matches (e.g. "montant paye" beats "montant")
            best = Math.max(best, 50 + Math.min(30, nAlias.length));
          } else if (norm.length >= 4 && nAlias.includes(norm)) {
            best = Math.max(best, 35);
          }
        }
        if (best > 0) scored.push({ field, score: best });
      }

      scored.sort((a, b) => b.score - a.score);
      if (scored.length === 0) {
        return {
          colIndex,
          excelColLetter,
          headerText: cleanHeader,
          sampleValues,
          mappedField: null,
          confidence: 'unmapped',
          ambiguous: false,
          candidateFields: [],
        };
      }

      const top = scored[0];
      const second = scored[1];
      if (second && top.score < 100 && top.score - second.score <= 8) {
        return {
          colIndex,
          excelColLetter,
          headerText: cleanHeader,
          sampleValues,
          mappedField: null, // Do not auto-guess when genuinely ambiguous
          confidence: 'low',
          ambiguous: true,
          candidateFields: scored.filter((s) => top.score - s.score <= 8).map((s) => s.field),
        };
      }

      return {
        colIndex,
        excelColLetter,
        headerText: cleanHeader,
        sampleValues,
        mappedField: top.field,
        confidence: top.score >= 100 ? 'high' : top.score >= 60 ? 'medium' : 'low',
        ambiguous: false,
        candidateFields: scored.map((s) => s.field),
      };
    });

    // Detect duplicate auto-assignments (two columns claiming the same schema field)
    const fieldCount = new Map<string, number>();
    for (const item of items) {
      if (item.mappedField) {
        fieldCount.set(item.mappedField, (fieldCount.get(item.mappedField) || 0) + 1);
      }
    }
    for (const item of items) {
      if (item.mappedField && (fieldCount.get(item.mappedField) || 0) > 1) {
        item.ambiguous = true;
        item.confidence = 'low';
      }
    }

    return items;
  }

  /**
   * Produces a sheet preview for the manual column-mapping UI.
   */
  public static getSheetPreview(
    context: ParsedWorkbookContext,
    sheetName?: string,
    headerRowOverride?: number,
    categoryOverride?: ListCategory
  ): SheetPreviewData {
    const visibleSheets = context.sheets.filter((s) => !s.hidden);
    const chosenSheetInfo =
      context.sheets.find((s) => s.name === sheetName) || visibleSheets[0] || context.sheets[0];

    if (!chosenSheetInfo) {
      throw new Error('Aucune feuille disponible dans ce classeur.');
    }

    const ws = context.workbook.Sheets[chosenSheetInfo.name];
    const mat = this.extractSheetMatrix(ws);
    const headerRowNumber = headerRowOverride && headerRowOverride >= 1 ? headerRowOverride : chosenSheetInfo.suggestedHeaderRow;
    const headerIdx = Math.max(
      0,
      mat.rows.findIndex((r) => r.excelRowNumber === headerRowNumber)
    );
    const headerRow = mat.rows[headerIdx];
    const headers = headerRow ? headerRow.cells : [];

    const dataRows = mat.rows.slice(headerIdx + 1);
    const nonEmptyDataRows = dataRows.filter((r) => r.cells.some((c) => c.trim().length > 0));
    const skippedEmptyRows = dataRows.length - nonEmptyDataRows.length;

    const catDetect = VisionExtractionService.detectCategoryFromTableContent(
      [headers.filter(Boolean).join(' | ')],
      nonEmptyDataRows.slice(0, 5).map((r) => r.cells.filter(Boolean).join(' | '))
    );
    const category: ListCategory =
      categoryOverride && CATEGORY_DEFINITIONS[categoryOverride]
        ? categoryOverride
        : catDetect.detectedCategory || chosenSheetInfo.suggestedCategory || 'patients';

    const columns = this.mapHeadersToFields(
      category,
      headers,
      nonEmptyDataRows.slice(0, 5).map((r) => r.cells)
    );

    return {
      sheetName: chosenSheetInfo.name,
      headerRowNumber: headerRow ? headerRow.excelRowNumber : headerRowNumber,
      category,
      categoryAmbiguous: !categoryOverride && catDetect.ambiguous,
      candidateCategories: catDetect.candidateCategories,
      headers,
      columns,
      totalNonEmptyRows: nonEmptyDataRows.length,
      skippedEmptyRows,
      formulaMissingCacheCount: mat.formulaMissingCacheCount,
      sampleExcelRows: nonEmptyDataRows.slice(0, 5).map((r) => ({
        excelRowNumber: r.excelRowNumber,
        cells: r.cells,
      })),
    };
  }

  /**
   * Extracts rows from a parsed workbook using user-confirmed (or auto-suggested) column mapping,
   * validates them through VisionExtractionService, preserves original Excel row provenance & raw cells,
   * and returns reconciled arithmetic stats. ZERO AI / network calls.
   */
  public static extractRowsFromWorkbook(params: {
    context: ParsedWorkbookContext;
    sheetName: string;
    headerRowNumber: number;
    category: ListCategory;
    columnMapping: Record<number, string | null>; // colIndex -> schemaKey or null
    existingDb?: DatabaseSchema;
  }): ExtractionResult {
    const { context, sheetName, headerRowNumber, category, columnMapping, existingDb } = params;
    const schema = CATEGORY_DEFINITIONS[category];
    if (!schema) {
      throw new Error(`Catégorie non reconnue : ${category}`);
    }

    const ws = context.workbook.Sheets[sheetName];
    if (!ws) {
      throw new Error(`Feuille introuvable : ${sheetName}`);
    }

    const mat = this.extractSheetMatrix(ws);
    const headerIdx = Math.max(
      0,
      mat.rows.findIndex((r) => r.excelRowNumber === headerRowNumber)
    );
    const headerRow = mat.rows[headerIdx];
    const headers = headerRow ? headerRow.cells : [];

    const mappingByHeader: Record<string, string | null> = {};
    const fieldCounts = new Map<string, number>();
    for (let c = 0; c < headers.length; c++) {
      const colLabel = headers[c] || XLSX.utils.encode_col(c);
      const target = columnMapping[c] ?? null;
      mappingByHeader[colLabel] = target;
      if (target) fieldCounts.set(target, (fieldCounts.get(target) || 0) + 1);
    }
    const ambiguousColumns = Object.entries(mappingByHeader)
      .filter(([, target]) => target && (fieldCounts.get(target) || 0) > 1)
      .map(([header]) => header);

    const dataRows = mat.rows.slice(headerIdx + 1);
    let skippedEmptyRows = 0;
    const rawExtractedRows: Record<string, any>[] = [];

    for (const row of dataRows) {
      const hasAnyValue = row.cells.some((c) => c.trim().length > 0) || row.formulaMissingCols.length > 0;
      if (!hasAnyValue) {
        skippedEmptyRows++;
        continue;
      }

      const originalCells: Record<string, string> = {};
      const record: Record<string, any> = {};
      for (const f of schema.fields) record[f.key] = '';
      const uncertainFields = new Set<string>();

      for (let c = 0; c < headers.length; c++) {
        const colLabel = headers[c] || XLSX.utils.encode_col(c);
        const formatted = (row.cells[c] || '').trim();
        const rawVal = row.rawValues[c];
        // Retain ALL original source values (including unmapped columns) in evidence
        originalCells[colLabel] = formatted;

        const targetKey = columnMapping[c];
        if (!targetKey) continue;

        if (row.formulaMissingCols.includes(c)) {
          uncertainFields.add(targetKey);
          continue;
        }

        if (!formatted && (rawVal === '' || rawVal === null || rawVal === undefined)) {
          continue;
        }

        if (targetKey === 'birthDate' || targetKey === 'date' || targetKey === 'followUpDate') {
          const parsed = parseSpreadsheetDate(rawVal, formatted, context.date1904);
          record[targetKey] = parsed.normalized;
          if (!parsed.valid || parsed.ambiguous) uncertainFields.add(targetKey);
        } else if (targetKey === 'amount' || targetKey === 'amountPaid' || targetKey === 'price' || targetKey === 'duration') {
          const parsed = parseSpreadsheetNumber(rawVal !== '' ? rawVal : formatted);
          record[targetKey] = parsed.value;
          if (!parsed.valid) uncertainFields.add(targetKey);
        } else if (targetKey === 'phone') {
          // Preserve phone as string with leading zeros
          const strVal = normalizeArabicDigits(formatted || String(rawVal)).trim();
          const parsed = VisionExtractionService.parsePhoneValue(strVal);
          record[targetKey] = parsed.normalized || strVal;
          if (strVal && !parsed.valid) uncertainFields.add(targetKey);
        } else if (targetKey === 'gender') {
          const parsed = VisionExtractionService.parseGenderValue(formatted);
          record[targetKey] = parsed;
          if (formatted && !parsed) uncertainFields.add(targetKey);
        } else if (targetKey === 'time') {
          const parsed = VisionExtractionService.parseTimeValue(formatted);
          record[targetKey] = parsed.normalized;
          if (formatted && !parsed.valid) uncertainFields.add(targetKey);
        } else {
          // Preserve original Arabic/French text spelling — never translate or invent
          record[targetKey] = formatted;
        }
      }

      if (ambiguousColumns.length > 0) {
        for (const h of ambiguousColumns) {
          const key = mappingByHeader[h];
          if (key) uncertainFields.add(key);
        }
      }

      record._sourceSheetName = sheetName;
      record._sourceExcelRowNumber = row.excelRowNumber;
      record._sourceOriginalCells = originalCells;
      record._sourceColumnMapping = mappingByHeader;
      record._extractionMethod = 'spreadsheet_local';
      record._uncertainFields = Array.from(uncertainFields);
      rawExtractedRows.push(record);
    }

    const validated = VisionExtractionService.recalculateRowValidationAndDuplicates(
      category,
      rawExtractedRows,
      existingDb,
      true
    );

    const reconciled = VisionExtractionService.buildReconciledExtractionResult(
      {
        ...validated,
        extractionSource: 'spreadsheet_local',
        detectedHeaders: headers.filter(Boolean),
        categoryDetected: category,
        spreadsheetMeta: {
          fileName: context.fileName,
          sheetName,
          headerRowNumber,
          headers,
          columnMapping: mappingByHeader,
          ambiguousColumns,
          formulaMissingCacheCount: mat.formulaMissingCacheCount,
          hiddenSheetsDetected: context.hiddenSheets,
          localOnly: true,
          zeroAiCalls: true,
        },
        summaryMessage: `Analyse Excel locale terminée (aucune donnée envoyée vers l'IA) — ${schema.labelFr} : ${validated.totalDetected} ligne(s) lue(s) (${validated.validCount} valide(s), ${validated.uncertainCount} à vérifier, ${validated.duplicateCount} doublon(s)).`,
      },
      skippedEmptyRows,
      ambiguousColumns.length
    );

    return reconciled;
  }
}
