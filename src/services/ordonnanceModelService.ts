import type { ClinicSettings, OrdonnancePdfModel, PaperSize } from '../types';

export interface PdfPaperDetectionResult {
  paperSize: PaperSize | null;
  isLandscapeMatch: PaperSize | null;
  widthMm: number;
  heightMm: number;
}

export interface OrdonnanceModelMargins {
  contentTopMm: number;
  contentBottomMm: number;
  contentSideMm: number;
}

const POINTS_TO_MM = 25.4 / 72;
const PAPER_SIZE_TOLERANCE_MM = 3.5;

const SAFE_RASTER_DATA_URL_REGEX =
  /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\r\n]+$/i;

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function matchesDimensionsMm(
  widthMm: number,
  heightMm: number,
  targetW: number,
  targetH: number
): boolean {
  return (
    Math.abs(widthMm - targetW) <= PAPER_SIZE_TOLERANCE_MM &&
    Math.abs(heightMm - targetH) <= PAPER_SIZE_TOLERANCE_MM
  );
}

export function getDefaultModelMargins(paperSize: PaperSize): OrdonnanceModelMargins {
  if (paperSize === 'A4') {
    return {
      contentTopMm: 45,
      contentBottomMm: 28,
      contentSideMm: 15,
    };
  }
  return {
    contentTopMm: 34,
    contentBottomMm: 22,
    contentSideMm: 10,
  };
}

export function hasPdfMagicHeader(bytes: Uint8Array | ArrayLike<number> | null | undefined): boolean {
  if (!bytes || typeof bytes.length !== 'number' || bytes.length < 5) {
    return false;
  }
  const limit = Math.min(bytes.length, 64);
  let header = '';
  for (let i = 0; i < limit; i++) {
    header += String.fromCharCode(bytes[i]);
  }
  return header.trimStart().startsWith('%PDF-');
}

export function detectPdfPaperSizeFromMm(
  widthMm: number,
  heightMm: number
): PdfPaperDetectionResult {
  if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm) || widthMm <= 0 || heightMm <= 0) {
    return {
      paperSize: null,
      isLandscapeMatch: null,
      widthMm: 0,
      heightMm: 0,
    };
  }

  if (matchesDimensionsMm(widthMm, heightMm, 210, 297)) {
    return { paperSize: 'A4', isLandscapeMatch: null, widthMm, heightMm };
  }
  if (matchesDimensionsMm(widthMm, heightMm, 148, 210)) {
    return { paperSize: 'A5', isLandscapeMatch: null, widthMm, heightMm };
  }

  let isLandscapeMatch: PaperSize | null = null;
  if (matchesDimensionsMm(heightMm, widthMm, 210, 297)) {
    isLandscapeMatch = 'A4';
  } else if (matchesDimensionsMm(heightMm, widthMm, 148, 210)) {
    isLandscapeMatch = 'A5';
  }

  return {
    paperSize: null,
    isLandscapeMatch,
    widthMm,
    heightMm,
  };
}

export function detectPdfPaperSizeFromPoints(
  widthPt: number,
  heightPt: number
): PdfPaperDetectionResult {
  return detectPdfPaperSizeFromMm(widthPt * POINTS_TO_MM, heightPt * POINTS_TO_MM);
}

export function sanitizeOrdonnanceModel(raw: unknown): OrdonnancePdfModel | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;

  const paperSize = obj.paperSize === 'A4' || obj.paperSize === 'A5' ? obj.paperSize : null;
  if (!paperSize) return undefined;

  const renderedImageDataUrl =
    typeof obj.renderedImageDataUrl === 'string' ? obj.renderedImageDataUrl.trim() : '';
  if (!SAFE_RASTER_DATA_URL_REGEX.test(renderedImageDataUrl)) {
    return undefined;
  }

  const defaults = getDefaultModelMargins(paperSize);
  const defaultWidthMm = paperSize === 'A4' ? 210 : 148;
  const defaultHeightMm = paperSize === 'A4' ? 297 : 210;

  const widthMm =
    typeof obj.widthMm === 'number' && Number.isFinite(obj.widthMm) && obj.widthMm > 0
      ? obj.widthMm
      : defaultWidthMm;
  const heightMm =
    typeof obj.heightMm === 'number' && Number.isFinite(obj.heightMm) && obj.heightMm > 0
      ? obj.heightMm
      : defaultHeightMm;
  const pageCount =
    typeof obj.pageCount === 'number' && Number.isInteger(obj.pageCount) && obj.pageCount >= 1
      ? obj.pageCount
      : 1;

  const fileName =
    typeof obj.fileName === 'string' && obj.fileName.trim().length > 0
      ? obj.fileName.trim()
      : 'modele-ordonnance.pdf';

  const uploadedAt =
    typeof obj.uploadedAt === 'string' && obj.uploadedAt.trim().length > 0
      ? obj.uploadedAt.trim()
      : new Date().toISOString();

  const fileSizeBytes =
    typeof obj.fileSizeBytes === 'number' &&
    Number.isFinite(obj.fileSizeBytes) &&
    obj.fileSizeBytes >= 0
      ? obj.fileSizeBytes
      : undefined;

  return {
    enabled: Boolean(obj.enabled),
    fileName,
    paperSize,
    widthMm,
    heightMm,
    pageCount,
    renderedImageDataUrl,
    hideDefaultHeaderAndFooter:
      obj.hideDefaultHeaderAndFooter === undefined ? true : Boolean(obj.hideDefaultHeaderAndFooter),
    contentTopMm: clampNumber(obj.contentTopMm, 0, 140, defaults.contentTopMm),
    contentBottomMm: clampNumber(obj.contentBottomMm, 0, 100, defaults.contentBottomMm),
    contentSideMm: clampNumber(obj.contentSideMm, 0, 45, defaults.contentSideMm),
    uploadedAt,
    ...(fileSizeBytes !== undefined ? { fileSizeBytes } : {}),
  };
}

export function getActiveOrdonnanceModel(
  settings?: Partial<ClinicSettings> | null,
  paperSize?: PaperSize
): OrdonnancePdfModel | null {
  if (!settings?.ordonnanceModel) return null;
  const sanitized = sanitizeOrdonnanceModel(settings.ordonnanceModel);
  if (!sanitized || !sanitized.enabled) return null;

  const targetPaperSize: PaperSize =
    paperSize || (settings.prescriptionPaperSize === 'A4' ? 'A4' : 'A5');

  if (sanitized.paperSize !== targetPaperSize) {
    return null;
  }

  return sanitized;
}
