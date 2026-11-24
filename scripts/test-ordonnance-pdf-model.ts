import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  hasPdfMagicHeader,
  detectPdfPaperSizeFromMm,
  detectPdfPaperSizeFromPoints,
  sanitizeOrdonnanceModel,
  getActiveOrdonnanceModel,
  getDefaultModelMargins,
} from '../src/services/ordonnanceModelService';
import { buildDynamicPrintCss } from '../src/utils/printLayout';
import { OrdonnanceDocument } from '../src/components/prescriptions/OrdonnanceDocument';
import type { ClinicSettings } from '../src/types';

function createMinimalPdfBytes(widthPt: number, heightPt: number): Uint8Array {
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${widthPt} ${heightPt}] /Contents 4 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Length 0 >>\nstream\n\nendstream\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, 'utf8'));
}

async function run() {
  console.log('1. Testing PDF magic header validation...');
  assert.equal(hasPdfMagicHeader(new Uint8Array(Buffer.from('%PDF-1.7\n'))), true);
  assert.equal(hasPdfMagicHeader(new Uint8Array(Buffer.from('  %PDF-1.4'))), true);
  assert.equal(hasPdfMagicHeader(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])), false); // PNG
  assert.equal(hasPdfMagicHeader(new Uint8Array([])), false);

  console.log('2. Testing strict A4 / A5 page dimension detection...');
  assert.equal(detectPdfPaperSizeFromPoints(595.28, 841.89).paperSize, 'A4');
  assert.equal(detectPdfPaperSizeFromPoints(595, 842).paperSize, 'A4');
  assert.equal(detectPdfPaperSizeFromPoints(419.53, 595.28).paperSize, 'A5');
  assert.equal(detectPdfPaperSizeFromPoints(420, 595).paperSize, 'A5');
  assert.equal(detectPdfPaperSizeFromMm(210, 297).paperSize, 'A4');
  assert.equal(detectPdfPaperSizeFromMm(148, 210).paperSize, 'A5');

  // Non-A4/A5 rejections
  const letterRes = detectPdfPaperSizeFromPoints(612, 792); // US Letter 8.5 x 11 in
  assert.equal(letterRes.paperSize, null, 'US Letter must be rejected');
  assert.equal(detectPdfPaperSizeFromPoints(612, 1008).paperSize, null, 'US Legal must be rejected');
  assert.equal(detectPdfPaperSizeFromPoints(841.89, 1190.55).paperSize, null, 'A3 must be rejected');
  assert.equal(detectPdfPaperSizeFromPoints(297.64, 419.53).paperSize, null, 'A6 must be rejected');

  const landscapeA4 = detectPdfPaperSizeFromPoints(841.89, 595.28);
  assert.equal(landscapeA4.paperSize, null);
  assert.equal(landscapeA4.isLandscapeMatch, 'A4');

  const landscapeA5 = detectPdfPaperSizeFromPoints(595.28, 419.53);
  assert.equal(landscapeA5.paperSize, null);
  assert.equal(landscapeA5.isLandscapeMatch, 'A5');

  console.log('3. Testing real PDF parsing with pdfjs-dist...');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs').catch(() => import('pdfjs-dist'));
  for (const tc of [
    { name: 'A4', w: 595.28, h: 841.89, expected: 'A4' as const },
    { name: 'A5', w: 419.53, h: 595.28, expected: 'A5' as const },
    { name: 'Letter', w: 612, h: 792, expected: null },
  ]) {
    const bytes = createMinimalPdfBytes(tc.w, tc.h);
    const task = pdfjs.getDocument({ data: bytes, verbosity: 0 });
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    const detected = detectPdfPaperSizeFromPoints(vp.width, vp.height);
    assert.equal(detected.paperSize, tc.expected, `PDF.js page box detection failed for ${tc.name}`);
    await (typeof (doc as any).destroy === 'function' ? (doc as any).destroy() : task.destroy());
  }

  console.log('4. Testing ordonnance model sanitization & active format matching...');
  const samplePng = 'data:image/png;base64,' + 'A'.repeat(120);
  const sanitized = sanitizeOrdonnanceModel({
    enabled: true,
    fileName: 'cabinet-a4.pdf',
    paperSize: 'A4',
    widthMm: 210,
    heightMm: 297,
    pageCount: 1,
    renderedImageDataUrl: samplePng,
    contentTopMm: 999,
    contentBottomMm: -5,
    contentSideMm: 16,
  });
  assert(sanitized, 'Valid model should sanitize cleanly');
  assert.equal(sanitized.contentTopMm, 140);
  assert.equal(sanitized.contentBottomMm, 0);
  assert.equal(sanitized.contentSideMm, 16);

  // Reject unsafe SVG or non-A4/A5 paperSize
  assert.equal(
    sanitizeOrdonnanceModel({
      enabled: true,
      paperSize: 'A3',
      renderedImageDataUrl: samplePng,
    }),
    undefined
  );
  assert.equal(
    sanitizeOrdonnanceModel({
      enabled: true,
      paperSize: 'A4',
      renderedImageDataUrl: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4=',
    }),
    undefined
  );

  const settingsWithA4Model: ClinicSettings = {
    clinicName: 'Cabinet Test',
    doctorName: 'Dr. Test',
    specialty: 'Médecine Générale',
    orderNumber: '1234',
    phone: '0550000000',
    email: 'doc@test.dz',
    address: 'Alger',
    wilaya: 'Alger',
    receiptFooter: '',
    currencySymbol: 'DA',
    language: 'fr',
    soundAlertsEnabled: true,
    workingHours: { start: '08:30', end: '17:00', slotDurationMinutes: 20, workingDays: [0, 1, 2, 3, 4] },
    prescriptionPaperSize: 'A4',
    ordonnanceModel: sanitized,
  };

  assert(getActiveOrdonnanceModel(settingsWithA4Model, 'A4') !== null);
  assert.equal(getActiveOrdonnanceModel(settingsWithA4Model, 'A5'), null);

  console.log('5. Testing printLayout zero-margin override for custom PDF templates...');
  const customPrintCss = buildDynamicPrintCss('A4', {
    documentSelector: '#printable-ordonnance-card',
    pageMarginCss: '0mm',
  });
  assert(customPrintCss.includes('size: A4 portrait;'));
  assert(customPrintCss.includes('margin: 0mm;'));

  console.log('6. Testing OrdonnanceDocument SSR rendering with custom A4 PDF model...');
  const htmlCustom = renderToStaticMarkup(
    React.createElement(OrdonnanceDocument, {
      settings: settingsWithA4Model,
      prescriptionDate: '2026-11-24',
      reference: 'ORD-TEST-01',
      items: [
        {
          id: 'item-1',
          medicationName: 'PARACETAMOL',
          dosage: '1000 mg',
          frequency: '1 comprimé 3x/jour',
        },
      ],
      language: 'fr',
      paperSize: 'A4',
    })
  );

  assert(htmlCustom.includes('data-custom-ordonnance-model="true"'));
  assert(htmlCustom.includes('data-testid="ordonnance-custom-pdf-background"'));
  assert(htmlCustom.includes('PARACETAMOL'));
  assert(!htmlCustom.includes('data-testid="prescription-watermark"'), 'Default watermark should be hidden when hideDefaultHeaderAndFooter is true');

  const marginsA5 = getDefaultModelMargins('A5');
  assert.equal(marginsA5.contentTopMm, 34);

  console.log('All ordonnance PDF model validation & rendering checks PASSED!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
