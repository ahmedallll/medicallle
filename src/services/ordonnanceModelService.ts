/**
 * MediFlow DZ — Custom Ordonnance PDF Model Service
 * Validates uploaded cabinet ordonnance PDF samples strictly against A4 (210 × 297 mm)
 * and A5 (148 × 210 mm) portrait formats, rasterizes Page 1 at crisp print resolution,
 * and sanitizes persisted model configuration.
 */

import type { ClinicSettings, OrdonnancePdfModel, PaperSize } from '../types';

export const MAX_ORDONNANCE_PDF_BYTES = 15 * 1024 * 1024; // 15 MB
export const PDF_DIMENSION_TOLERANCE_MM = 4.0;
const POINTS_TO_MM = 25.4 / 72;

export const PAPER_MM_DIMENSIONS: Record<PaperSize, { widthMm: number; heightMm: number }> = {
  A4: { widthMm: 210, heightMm: 297 },
  A5: { widthMm: 148, heightMm: 210 },
};

export interface PdfPaperDetectionResult {
  paperSize: PaperSize | null;
  isLandscapeMatch?: PaperSize;
  widthMm: number;
  heightMm: number;
}

export interface OrdonnancePdfValidationResult {
  valid: boolean;
  error?: string;
  model?: OrdonnancePdfModel;
}

/** Converts PostScript points (1/72 inch) to millimeters rounded to 1 decimal place. */
export function pointsToMm(points: number): number {
  if (!Number.isFinite(points) || points <= 0) return 0;
  return Math.round(points * POINTS_TO_MM * 10) / 10;
}

/** Verifies the binary `%PDF-` signature within the first 1024 bytes of a buffer. */
export function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 5) return false;
  const searchLimit = Math.min(bytes.length, 1024);
  for (let i = 0; i <= searchLimit - 5; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether a page dimension in millimeters strictly matches A4 (210 × 297 mm)
 * or A5 (148 × 210 mm) in portrait orientation within tolerance (±4 mm).
 * Rejects US Letter (215.9 × 279.4 mm), Legal, A3, A6, custom sizes, and landscape orientation.
 */
export function detectPdfPaperSizeFromMm(
  rawWidthMm: number,
  rawHeightMm: number,
  toleranceMm: number = PDF_DIMENSION_TOLERANCE_MM
): PdfPaperDetectionResult {
  const widthMm = Math.round(rawWidthMm * 10) / 10;
  const heightMm = Math.round(rawHeightMm * 10) / 10;

  if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm) || widthMm <= 0 || heightMm <= 0) {
    return { paperSize: null, widthMm: 0, heightMm: 0 };
  }

  for (const size of ['A4', 'A5'] as PaperSize[]) {
    const spec = PAPER_MM_DIMENSIONS[size];
    if (
      Math.abs(widthMm - spec.widthMm) <= toleranceMm &&
      Math.abs(heightMm - spec.heightMm) <= toleranceMm
    ) {
      return { paperSize: size, widthMm, heightMm };
    }
  }

  // Detect landscape A4/A5 explicitly to give a precise user error
  for (const size of ['A4', 'A5'] as PaperSize[]) {
    const spec = PAPER_MM_DIMENSIONS[size];
    if (
      Math.abs(widthMm - spec.heightMm) <= toleranceMm &&
      Math.abs(heightMm - spec.widthMm) <= toleranceMm
    ) {
      return { paperSize: null, isLandscapeMatch: size, widthMm, heightMm };
    }
  }

  return { paperSize: null, widthMm, heightMm };
}

/** Convenience wrapper converting PostScript points (viewport at scale 1.0) to A4/A5 detection. */
export function detectPdfPaperSizeFromPoints(
  widthPt: number,
  heightPt: number,
  toleranceMm: number = PDF_DIMENSION_TOLERANCE_MM
): PdfPaperDetectionResult {
  return detectPdfPaperSizeFromMm(widthPt * POINTS_TO_MM, heightPt * POINTS_TO_MM, toleranceMm);
}

/** Default printable safe margins (mm) to sit cleanly inside a pre-printed cabinet PDF template. */
export function getDefaultModelMargins(paperSize: PaperSize): {
  contentTopMm: number;
  contentBottomMm: number;
  contentSideMm: number;
} {
  return paperSize === 'A4'
    ? { contentTopMm: 44, contentBottomMm: 24, contentSideMm: 14 }
    : { contentTopMm: 34, contentBottomMm: 18, contentSideMm: 10 };
}

function clampMargin(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

/** Validates and normalizes persisted `ordonnanceModel` data from SQLite, JSON backup, or state. */
export function sanitizeOrdonnanceModel(raw: unknown): OrdonnancePdfModel | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const candidate = raw as Partial<OrdonnancePdfModel>;

  if (candidate.paperSize !== 'A4' && candidate.paperSize !== 'A5') {
    return undefined;
  }

  const dataUrl = typeof candidate.renderedImageDataUrl === 'string' ? candidate.renderedImageDataUrl.trim() : '';
  const isSafeRasterDataUrl =
    dataUrl.startsWith('data:image/png;base64,') ||
    dataUrl.startsWith('data:image/jpeg;base64,') ||
    dataUrl.startsWith('data:image/webp;base64,');

  if (!isSafeRasterDataUrl || dataUrl.length < 64) {
    return undefined;
  }

  const defaults = getDefaultModelMargins(candidate.paperSize);
  const spec = PAPER_MM_DIMENSIONS[candidate.paperSize];

  return {
    enabled: Boolean(candidate.enabled),
    fileName:
      typeof candidate.fileName === 'string' && candidate.fileName.trim()
        ? candidate.fileName.trim()
        : `modele-ordonnance-${candidate.paperSize.toLowerCase()}.pdf`,
    paperSize: candidate.paperSize,
    widthMm:
      typeof candidate.widthMm === 'number' && Number.isFinite(candidate.widthMm) && candidate.widthMm > 0
        ? Math.round(candidate.widthMm * 10) / 10
        : spec.widthMm,
    heightMm:
      typeof candidate.heightMm === 'number' && Number.isFinite(candidate.heightMm) && candidate.heightMm > 0
        ? Math.round(candidate.heightMm * 10) / 10
        : spec.heightMm,
    pageCount:
      typeof candidate.pageCount === 'number' && Number.isFinite(candidate.pageCount) && candidate.pageCount >= 1
        ? Math.floor(candidate.pageCount)
        : 1,
    renderedImageDataUrl: dataUrl,
    hideDefaultHeaderAndFooter: candidate.hideDefaultHeaderAndFooter !== false,
    contentTopMm: clampMargin(candidate.contentTopMm, defaults.contentTopMm, 0, candidate.paperSize === 'A4' ? 140 : 100),
    contentBottomMm: clampMargin(candidate.contentBottomMm, defaults.contentBottomMm, 0, candidate.paperSize === 'A4' ? 100 : 75),
    contentSideMm: clampMargin(candidate.contentSideMm, defaults.contentSideMm, 0, candidate.paperSize === 'A4' ? 50 : 35),
    uploadedAt:
      typeof candidate.uploadedAt === 'string' && candidate.uploadedAt.trim()
        ? candidate.uploadedAt
        : new Date().toISOString(),
    fileSizeBytes:
      typeof candidate.fileSizeBytes === 'number' && Number.isFinite(candidate.fileSizeBytes) && candidate.fileSizeBytes > 0
        ? Math.floor(candidate.fileSizeBytes)
        : undefined,
  };
}

/**
 * Returns the active custom ordonnance PDF model ONLY if enabled, structurally valid,
 * and matching the target paper format (`A4` or `A5`).
 */
export function getActiveOrdonnanceModel(
  settings?: Partial<ClinicSettings> | null,
  targetPaperSize?: PaperSize
): OrdonnancePdfModel | null {
  const sanitized = sanitizeOrdonnanceModel(settings?.ordonnanceModel);
  if (!sanitized || !sanitized.enabled) return null;
  if (targetPaperSize && sanitized.paperSize !== targetPaperSize) return null;
  return sanitized;
}

/** Format user-facing bilingual error strings. */
function msg(lang: 'fr' | 'ar', fr: string, ar: string): string {
  return lang === 'ar' ? ar : fr;
}

async function loadPdfJsForBrowser() {
  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  if (pdfjsLib.GlobalWorkerOptions && workerMod?.default) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
  }
  return pdfjsLib;
}

/**
 * Validates that an uploaded file is a genuine PDF whose pages strictly conform
 * to A4 (210 × 297 mm) or A5 (148 × 210 mm) portrait format, then renders Page 1
 * onto a high-DPI raster image for accurate on-screen preview and printing.
 */
export async function validateAndProcessOrdonnancePdf(
  file: File,
  language: 'fr' | 'ar' = 'fr'
): Promise<OrdonnancePdfValidationResult> {
  if (!file) {
    return {
      valid: false,
      error: msg(language, 'Aucun fichier sélectionné.', 'لم يتم اختيار أي ملف.'),
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      error: msg(language, 'Le fichier PDF sélectionné est vide.', 'ملف PDF المحدد فارغ.'),
    };
  }

  if (file.size > MAX_ORDONNANCE_PDF_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: msg(
        language,
        `Le fichier PDF est trop volumineux (${sizeMb} Mo). Taille maximale autorisée : 15 Mo.`,
        `حجم ملف PDF كبير جداً (${sizeMb} ميجابايت). الحد الأقصى المسموح به هو 15 ميجابايت.`
      ),
    };
  }

  const mime = (file.type || '').toLowerCase().trim();
  const hasPdfExt = file.name.toLowerCase().endsWith('.pdf');
  const isAllowedMime = mime === 'application/pdf' || mime === 'application/x-pdf' || (mime === '' && hasPdfExt);
  if (!isAllowedMime || !hasPdfExt) {
    return {
      valid: false,
      error: msg(
        language,
        'Format non accepté. Seuls les fichiers PDF (.pdf) au format A4 ou A5 sont autorisés.',
        'صيغة الملف غير مقبولة. يُسمح فقط بملفات PDF (.pdf) بمقاس A4 أو A5.'
      ),
    };
  }

  let bytes: Uint8Array;
  try {
    const buffer = await file.arrayBuffer();
    bytes = new Uint8Array(buffer);
  } catch {
    return {
      valid: false,
      error: msg(
        language,
        'Impossible de lire le fichier PDF sélectionné.',
        'تعذر قراءة ملف PDF المحدد.'
      ),
    };
  }

  if (!hasPdfMagicHeader(bytes)) {
    return {
      valid: false,
      error: msg(
        language,
        "Ce fichier n'est pas un PDF valide (signature %PDF manquante). Seuls les échantillons PDF A4 ou A5 sont acceptés.",
        'هذا الملف ليس ملف PDF صالحاً (توقيع %PDF مفقود). تُقبل فقط نماذج PDF بمقاس A4 أو A5.'
      ),
    };
  }

  let pdfDoc: any = null;
  let loadingTask: any = null;
  try {
    const pdfjsLib = await loadPdfJsForBrowser();
    loadingTask = pdfjsLib.getDocument({
      data: bytes,
      useSystemFonts: true,
    });
    pdfDoc = await loadingTask.promise;

    const numPages = Number(pdfDoc?.numPages || 0);
    if (numPages < 1) {
      return {
        valid: false,
        error: msg(
          language,
          'Le document PDF ne contient aucune page exploitable.',
          'لا يحتوي مستند PDF على أي صفحة صالحة.'
        ),
      };
    }

    // Validate all pages in the PDF sample strictly conform to A4 or A5 portrait
    let detectedSize: PaperSize | null = null;
    let firstWidthMm = 0;
    let firstHeightMm = 0;

    for (let pageNumber = 1; pageNumber <= numPages; pageNumber++) {
      const page = await pdfDoc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const check = detectPdfPaperSizeFromPoints(viewport.width, viewport.height);

      if (!check.paperSize) {
        if (check.isLandscapeMatch) {
          return {
            valid: false,
            error: msg(
              language,
              `Orientation paysage détectée (${check.widthMm} × ${check.heightMm} mm, format ${check.isLandscapeMatch} paysage). Seuls les PDF portrait A4 (210 × 297 mm) ou A5 (148 × 210 mm) sont acceptés.`,
              `تم اكتشاف اتجاه أفقي (${check.widthMm} × ${check.heightMm} مم، مقاس ${check.isLandscapeMatch} أفقي). تُقبل فقط ملفات PDF العمودية بمقاس A4 (210 × 297 مم) أو A5 (148 × 210 مم).`
            ),
          };
        }

        return {
          valid: false,
          error: msg(
            language,
            `Dimensions PDF non conformes sur la page ${pageNumber} (${check.widthMm} × ${check.heightMm} mm). Seuls les formats A4 (210 × 297 mm) et A5 (148 × 210 mm) sont acceptés.`,
            `أبعاد PDF غير مطابقة في الصفحة ${pageNumber} (${check.widthMm} × ${check.heightMm} مم). تُقبل فقط مقاسات A4 (210 × 297 مم) و A5 (148 × 210 مم).`
          ),
        };
      }

      if (pageNumber === 1) {
        detectedSize = check.paperSize;
        firstWidthMm = check.widthMm;
        firstHeightMm = check.heightMm;
      } else if (check.paperSize !== detectedSize) {
        return {
          valid: false,
          error: msg(
            language,
            `Le PDF contient des formats mixtes (page 1 en ${detectedSize}, page ${pageNumber} en ${check.paperSize}). Utilisez un modèle PDF homogène en A4 ou A5.`,
            `يحتوي ملف PDF على مقاسات مختلطة (الصفحة 1 بمقاس ${detectedSize}، الصفحة ${pageNumber} بمقاس ${check.paperSize}). يرجى استخدام نموذج موحد بمقاس A4 أو A5.`
          ),
        };
      }
    }

    if (!detectedSize) {
      return {
        valid: false,
        error: msg(
          language,
          'Format PDF non reconnu. Seuls les formats A4 et A5 sont acceptés.',
          'مقاس PDF غير معروف. يُقبل فقط مقاس A4 أو A5.'
        ),
      };
    }

    // Render Page 1 to crisp high-DPI canvas on white background
    const page1 = await pdfDoc.getPage(1);
    const targetScale = detectedSize === 'A5' ? 3.2 : 2.6; // ~230 DPI for A5, ~187 DPI for A4 (crisp + compact)
    const renderViewport = page1.getViewport({ scale: targetScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(renderViewport.width));
    canvas.height = Math.max(1, Math.round(renderViewport.height));

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        valid: false,
        error: msg(
          language,
          "Impossible d'initialiser le rendu graphique pour ce PDF.",
          'تعذر تهيئة العرض الرسومي لملف PDF هذا.'
        ),
      };
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const renderTask = page1.render({
      canvas,
      canvasContext: ctx,
      viewport: renderViewport,
      intent: 'print',
      background: '#ffffff',
    });
    await renderTask.promise;

    let renderedImageDataUrl = canvas.toDataURL('image/png');
    // Keep serialized settings payload lean when PDF contains heavy bitmap scans
    if (renderedImageDataUrl.length > 1_600_000) {
      const jpegCandidate = canvas.toDataURL('image/jpeg', 0.92);
      if (jpegCandidate.length < renderedImageDataUrl.length) {
        renderedImageDataUrl = jpegCandidate;
      }
    }

    const defaultMargins = getDefaultModelMargins(detectedSize);
    const model: OrdonnancePdfModel = {
      enabled: true,
      fileName: file.name,
      paperSize: detectedSize,
      widthMm: firstWidthMm,
      heightMm: firstHeightMm,
      pageCount: numPages,
      renderedImageDataUrl,
      hideDefaultHeaderAndFooter: true,
      contentTopMm: defaultMargins.contentTopMm,
      contentBottomMm: defaultMargins.contentBottomMm,
      contentSideMm: defaultMargins.contentSideMm,
      uploadedAt: new Date().toISOString(),
      fileSizeBytes: file.size,
    };

    return { valid: true, model };
  } catch (err: any) {
    const errMsg = String(err?.message || err || '');
    if (err?.name === 'PasswordException' || errMsg.toLowerCase().includes('password')) {
      return {
        valid: false,
        error: msg(
          language,
          'Ce fichier PDF est protégé par un mot de passe. Veuillez importer un échantillon PDF non chiffré.',
          'ملف PDF هذا محمي بكلمة مرور. يرجى استيراد نموذج PDF غير مشفر.'
        ),
      };
    }
    return {
      valid: false,
      error: msg(
        language,
        'Impossible de décoder ce fichier PDF. Vérifiez qu’il s’agit d’un document PDF A4 ou A5 non corrompu.',
        'تعذر قراءة ملف PDF هذا. تأكد من أنه مستند PDF سليم بمقاس A4 أو A5.'
      ),
    };
  } finally {
    try {
      if (pdfDoc && typeof pdfDoc.destroy === 'function') {
        await pdfDoc.destroy();
      } else if (loadingTask && typeof loadingTask.destroy === 'function') {
        await loadingTask.destroy();
      }
    } catch {}
  }
}
