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

export interface OrdonnancePdfValidationResult {
  valid: boolean;
  model?: OrdonnancePdfModel;
  error?: string;
}

export const PAPER_MM_DIMENSIONS: Record<PaperSize, { widthMm: number; heightMm: number }> = {
  A4: { widthMm: 210, heightMm: 297 },
  A5: { widthMm: 148, heightMm: 210 },
};

const MAX_ORDONNANCE_PDF_BYTES = 15 * 1024 * 1024;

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

export async function validateAndProcessOrdonnancePdf(
  file: File,
  language: 'fr' | 'ar' = 'fr'
): Promise<OrdonnancePdfValidationResult> {
  const isAr = language === 'ar';

  if (!file) {
    return {
      valid: false,
      error: isAr ? 'لم يتم اختيار أي ملف PDF.' : 'Aucun fichier PDF sélectionné.',
    };
  }

  const lowerName = String(file.name || '').toLowerCase();
  const isPdfType = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
  if (!isPdfType) {
    return {
      valid: false,
      error: isAr
        ? 'صيغة الملف غير مقبولة. يرجى اختيار ملف PDF فقط (.pdf).'
        : 'Format de fichier refusé. Veuillez sélectionner un fichier PDF (.pdf) uniquement.',
    };
  }

  if (file.size <= 0 || file.size > MAX_ORDONNANCE_PDF_BYTES) {
    return {
      valid: false,
      error: isAr
        ? 'حجم ملف PDF غير صالح (الحد الأقصى 15 ميجابايت).'
        : 'Taille du fichier PDF invalide (15 Mo maximum).',
    };
  }

  let bytes: Uint8Array;
  try {
    const buffer = await file.arrayBuffer();
    bytes = new Uint8Array(buffer);
  } catch {
    return {
      valid: false,
      error: isAr ? 'تعذر قراءة محتوى ملف PDF.' : 'Impossible de lire le contenu du fichier PDF.',
    };
  }

  if (!hasPdfMagicHeader(bytes)) {
    return {
      valid: false,
      error: isAr
        ? 'الملف المحدد ليس مستند PDF صالحاً.'
        : 'Le fichier sélectionné n’est pas un document PDF valide.',
    };
  }

  let doc: any = null;
  try {
    const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs').catch(
      () => import('pdfjs-dist')
    );

    if (
      pdfjs?.GlobalWorkerOptions &&
      !pdfjs.GlobalWorkerOptions.workerSrc &&
      typeof window !== 'undefined'
    ) {
      try {
        const workerUrlMod: any = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
        if (workerUrlMod?.default) {
          pdfjs.GlobalWorkerOptions.workerSrc = workerUrlMod.default;
        }
      } catch {
        // Fallback: pdfjs will attempt fake worker if worker URL cannot be resolved
      }
    }

    const loadingTask = pdfjs.getDocument({
      data: bytes.slice(),
      verbosity: 0,
    });
    doc = await loadingTask.promise;

    const pageCount = Math.max(1, Number(doc?.numPages || 1));
    const page = await doc.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const detection = detectPdfPaperSizeFromPoints(baseViewport.width, baseViewport.height);

    if (!detection.paperSize) {
      if (detection.isLandscapeMatch) {
        return {
          valid: false,
          error: isAr
            ? `تم اكتشاف حجم ${detection.isLandscapeMatch} بوضعية أفقية. يرجى رفع نموذج ${detection.isLandscapeMatch} عمودي فقط.`
            : `Format ${detection.isLandscapeMatch} paysage détecté. Veuillez importer un modèle ${detection.isLandscapeMatch} portrait uniquement.`,
        };
      }

      const w = Math.round(detection.widthMm);
      const h = Math.round(detection.heightMm);
      return {
        valid: false,
        error: isAr
          ? `حجم الصفحة (${w} × ${h} مم) غير مقبول. الأحجام المقبولة فقط: A4 (210 × 297 مم) أو A5 (148 × 210 مم).`
          : `Dimensions de page (${w} × ${h} mm) refusées. Formats acceptés uniquement : A4 portrait (210 × 297 mm) ou A5 portrait (148 × 210 mm).`,
      };
    }

    let renderedImageDataUrl = '';
    if (typeof document !== 'undefined') {
      const renderScale = detection.paperSize === 'A4' ? 2 : 2.2;
      const viewport = page.getViewport({ scale: renderScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return {
          valid: false,
          error: isAr
            ? 'تعذر إنشاء صورة معاينة للنموذج.'
            : 'Impossible de préparer l’aperçu du modèle PDF.',
        };
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      renderedImageDataUrl = canvas.toDataURL('image/png');
    } else {
      return {
        valid: false,
        error: isAr
          ? 'معالجة معاينة PDF تتطلب بيئة المتصفح/الرسوميات.'
          : 'Le rendu de l’aperçu PDF nécessite un environnement graphique.',
      };
    }

    const defaults = getDefaultModelMargins(detection.paperSize);
    const widthMm = Math.round(detection.widthMm * 10) / 10;
    const heightMm = Math.round(detection.heightMm * 10) / 10;

    const model = sanitizeOrdonnanceModel({
      enabled: true,
      fileName: file.name || 'modele-ordonnance.pdf',
      paperSize: detection.paperSize,
      widthMm,
      heightMm,
      pageCount,
      renderedImageDataUrl,
      hideDefaultHeaderAndFooter: true,
      contentTopMm: defaults.contentTopMm,
      contentBottomMm: defaults.contentBottomMm,
      contentSideMm: defaults.contentSideMm,
      uploadedAt: new Date().toISOString(),
      fileSizeBytes: file.size,
    });

    if (!model) {
      return {
        valid: false,
        error: isAr
          ? 'تعذر التحقق من بيانات نموذج PDF بعد معالجته.'
          : 'Le modèle PDF traité n’a pas pu être validé.',
      };
    }

    return { valid: true, model };
  } catch (err: any) {
    return {
      valid: false,
      error:
        err?.message ||
        (isAr
          ? 'تعذر تحليل ملف PDF. تأكد من أن الملف غير تالف وغير محمي بكلمة مرور.'
          : 'Impossible d’analyser ce fichier PDF. Vérifiez qu’il n’est pas corrompu ni protégé par mot de passe.'),
    };
  } finally {
    if (doc && typeof doc.destroy === 'function') {
      try {
        await doc.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

