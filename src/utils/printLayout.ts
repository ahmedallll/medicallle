/**
 * MediFlow DZ — Shared Paper Size & Dynamic Print Layout Configuration
 * Manages configurable A4 / A5 formats for medical prescriptions and documents
 * without leaking static global @page rules into 80mm thermal receipts or barcode labels.
 */

import { ClinicSettings, PaperSize } from '../types';

export const DEFAULT_PRESCRIPTION_PAPER_SIZE: PaperSize = 'A5';
export const DEFAULT_MEDICAL_DOCUMENT_PAPER_SIZE: PaperSize = 'A4';

export interface PaperFormatSpec {
  size: PaperSize;
  widthMm: number;
  heightMm: number;
  aspectRatio: string;
  dimensionsLabel: string;
  printMarginCss: string;
  previewMaxWidthClass: string;
}

export const PAPER_FORMAT_SPECS: Record<PaperSize, PaperFormatSpec> = {
  A4: {
    size: 'A4',
    widthMm: 210,
    heightMm: 297,
    aspectRatio: '210 / 297',
    dimensionsLabel: '210 × 297 mm',
    printMarginCss: '12mm',
    previewMaxWidthClass: 'max-w-[760px]',
  },
  A5: {
    size: 'A5',
    widthMm: 148,
    heightMm: 210,
    aspectRatio: '148 / 210',
    dimensionsLabel: '148 × 210 mm',
    printMarginCss: '9mm',
    previewMaxWidthClass: 'max-w-[540px]',
  },
};

export const DYNAMIC_PRINT_STYLE_ID = 'mediflow-dynamic-print-page';
export const PRINT_PORTAL_ATTR = 'data-mediflow-print-portal';

/**
 * Validates any raw setting value against valid PaperSize ('A4' | 'A5'),
 * returning the provided fallback if missing or corrupted.
 */
export function resolvePaperSize(value: unknown, fallback: PaperSize): PaperSize {
  if (value === 'A4' || value === 'A5') {
    return value;
  }
  return fallback;
}

/**
 * Resolves the configured prescription paper format. Defaults strictly to 'A5'.
 */
export function getPrescriptionPaperSize(settings?: Partial<ClinicSettings> | null): PaperSize {
  return resolvePaperSize(settings?.prescriptionPaperSize, DEFAULT_PRESCRIPTION_PAPER_SIZE);
}

/**
 * Resolves the configured medical documents paper format. Defaults strictly to 'A4'.
 */
export function getMedicalDocumentPaperSize(settings?: Partial<ClinicSettings> | null): PaperSize {
  return resolvePaperSize(settings?.medicalDocumentPaperSize, DEFAULT_MEDICAL_DOCUMENT_PAPER_SIZE);
}

/**
 * Returns full physical & preview specifications for a PaperSize.
 */
export function getPaperFormatSpec(size: PaperSize): PaperFormatSpec {
  return PAPER_FORMAT_SPECS[resolvePaperSize(size, 'A4')];
}

export interface DynamicPrintCssOptions {
  /** Selector for the root printable document sheet inside the modal */
  documentSelector?: string;
  /** Isolate a portal wrapper during print so background app UI does not print */
  isolatePortal?: boolean;
  /** Optional override for @page margin (e.g. '0mm' for full-bleed custom PDF ordonnance templates) */
  pageMarginCss?: string;
}

/**
 * Generates dynamic `@page` and `@media print` CSS tailored to the selected A4 or A5 sheet.
 */
export function buildDynamicPrintCss(
  size: PaperSize,
  options: DynamicPrintCssOptions = {}
): string {
  const spec = getPaperFormatSpec(size);
  const { documentSelector, isolatePortal = true, pageMarginCss } = options;
  const resolvedMargin = pageMarginCss ?? spec.printMarginCss;

  const portalIsolationCss = isolatePortal
    ? `
  body > *:not([${PRINT_PORTAL_ATTR}="true"]) {
    display: none !important;
  }
  [${PRINT_PORTAL_ATTR}="true"] {
    position: static !important;
    inset: auto !important;
    width: 100% !important;
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
    padding: 0 !important;
    margin: 0 !important;
    background: #ffffff !important;
    display: block !important;
  }`
    : '';

  const targetSheetCss = documentSelector
    ? `
  ${documentSelector} {
    width: 100% !important;
    max-width: none !important;
    margin: 0 !important;
    box-shadow: none !important;
    border: none !important;
    border-radius: 0 !important;
  }`
    : '';

  return `
@page {
  size: ${spec.size} portrait;
  margin: ${resolvedMargin};
}
@media print {
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
    height: auto !important;
    min-height: 0 !important;
    overflow: visible !important;
  }${portalIsolationCss}${targetSheetCss}
}
`.trim();
}

let activeCleanupTimer: ReturnType<typeof setTimeout> | null = null;
let activeAfterPrintHandler: (() => void) | null = null;

/**
 * Removes any previously injected dynamic `@page` stylesheet.
 */
export function cleanupDynamicPrintStyle(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): void {
  if (activeCleanupTimer) {
    clearTimeout(activeCleanupTimer);
    activeCleanupTimer = null;
  }
  if (typeof window !== 'undefined' && activeAfterPrintHandler) {
    window.removeEventListener('afterprint', activeAfterPrintHandler);
    activeAfterPrintHandler = null;
  }
  if (!doc) return;
  const existing = doc.getElementById(DYNAMIC_PRINT_STYLE_ID);
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }
}

/**
 * Injects temporary `@page` CSS for the given paper size, leaving unrelated print flows untouched.
 */
export function injectDynamicPrintStyle(
  size: PaperSize,
  options: DynamicPrintCssOptions = {},
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined
): HTMLStyleElement | null {
  if (!doc || !doc.head) return null;
  cleanupDynamicPrintStyle(doc);
  const styleEl = doc.createElement('style');
  styleEl.id = DYNAMIC_PRINT_STYLE_ID;
  styleEl.setAttribute('data-paper-size', size);
  styleEl.textContent = buildDynamicPrintCss(size, options);
  doc.head.appendChild(styleEl);
  return styleEl;
}

/**
 * Applies dynamic `@page` sizing for the selected medical paper format, triggers `window.print()`,
 * and cleans up the injected style on `afterprint` (with a safety fallback timeout).
 */
export function printWithPaperSize(
  size: PaperSize,
  options: DynamicPrintCssOptions = {}
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  injectDynamicPrintStyle(size, options, document);

  const cleanup = () => {
    cleanupDynamicPrintStyle(document);
  };

  activeAfterPrintHandler = cleanup;
  window.addEventListener('afterprint', cleanup, { once: true });
  activeCleanupTimer = setTimeout(cleanup, 60000);

  window.print();
}
