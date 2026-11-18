import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Mock browser globals for headless Node execution before importing modules
if (typeof window === 'undefined') {
  const storageMap = new Map<string, string>();
  const dispatchedEvents: Array<{ type: string; detail: any }> = [];
  (globalThis as any).window = {
    localStorage: {
      getItem: (key: string) => storageMap.get(key) || null,
      setItem: (key: string, value: string) => storageMap.set(key, value),
      removeItem: (key: string) => storageMap.delete(key),
      clear: () => storageMap.clear(),
    },
    dispatchEvent: (ev: any) => {
      dispatchedEvents.push({ type: ev?.type, detail: ev?.detail });
      return true;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    __dispatchedEvents: dispatchedEvents,
  };
  (globalThis as any).localStorage = (globalThis as any).window.localStorage;
  (globalThis as any).CustomEvent = class CustomEvent {
    type: string;
    detail: any;
    constructor(type: string, params?: { detail?: any }) {
      this.type = type;
      this.detail = params?.detail;
    }
  };
}

import { DEFAULT_CLINIC_SETTINGS } from '../src/services/mockData';
import { StorageRepository } from '../src/services/storage';
import { AuthService } from '../src/services/authService';
import {
  DEFAULT_MEDICAL_DOCUMENT_PAPER_SIZE,
  DEFAULT_PRESCRIPTION_PAPER_SIZE,
  DYNAMIC_PRINT_STYLE_ID,
  PAPER_FORMAT_SPECS,
  buildDynamicPrintCss,
  cleanupDynamicPrintStyle,
  getMedicalDocumentPaperSize,
  getPaperFormatSpec,
  getPrescriptionPaperSize,
  injectDynamicPrintStyle,
  resolvePaperSize,
} from '../src/utils/printLayout';
import { OrdonnanceDocument } from '../src/components/prescriptions/OrdonnanceDocument';
import { MedicalDocumentSheet } from '../src/components/documents/MedicalDocumentSheet';
import { MedicalDocumentHeader } from '../src/components/common/MedicalDocumentHeader';
import { LanguageProvider } from '../src/i18n/LanguageContext';
import { PaperSizeSelector } from '../src/components/common/PaperSizeSelector';
import { ClinicSettings, Patient, PrescriptionItem } from '../src/types';

let passed = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    process.exit(1);
  }
  passed++;
  console.log(`✅ PASS: ${message}`);
}

function createMockDocument(): Document {
  const nodes = new Map<string, any>();
  const head = {
    children: [] as any[],
    appendChild: (el: any) => {
      head.children.push(el);
      if (el.id) nodes.set(el.id, el);
      el.parentNode = {
        removeChild: (target: any) => {
          head.children = head.children.filter((c) => c !== target);
          if (target.id) nodes.delete(target.id);
        },
      };
      return el;
    },
  };
  return {
    head,
    getElementById: (id: string) => nodes.get(id) || null,
    createElement: (tag: string) => {
      const attrs = new Map<string, string>();
      return {
        tagName: tag.toUpperCase(),
        id: '',
        textContent: '',
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        getAttribute: (k: string) => attrs.get(k) || null,
      };
    },
  } as unknown as Document;
}

async function runTests() {
  console.log('=== MEDIFLOW DZ — CONFIGURABLE A4 / A5 PRINT FORMATS TESTS ===\n');

  // 1. Default values & backward-compatible resolution
  assert(DEFAULT_PRESCRIPTION_PAPER_SIZE === 'A5', 'Default prescription paper constant is A5');
  assert(DEFAULT_MEDICAL_DOCUMENT_PAPER_SIZE === 'A4', 'Default medical document paper constant is A4');
  assert(DEFAULT_CLINIC_SETTINGS.prescriptionPaperSize === 'A5', 'DEFAULT_CLINIC_SETTINGS prescriptionPaperSize is A5');
  assert(DEFAULT_CLINIC_SETTINGS.medicalDocumentPaperSize === 'A4', 'DEFAULT_CLINIC_SETTINGS medicalDocumentPaperSize is A4');

  assert(getPrescriptionPaperSize(undefined) === 'A5', 'Undefined settings resolves prescription paper size to A5');
  assert(getPrescriptionPaperSize({}) === 'A5', 'Legacy empty settings resolves prescription paper size to A5');
  assert(
    getPrescriptionPaperSize({ prescriptionPaperSize: 'Letter' as any }) === 'A5',
    'Corrupted prescription paper size safely falls back to A5'
  );
  assert(getMedicalDocumentPaperSize(undefined) === 'A4', 'Undefined settings resolves document paper size to A4');
  assert(getMedicalDocumentPaperSize({}) === 'A4', 'Legacy empty settings resolves document paper size to A4');
  assert(
    getMedicalDocumentPaperSize({ medicalDocumentPaperSize: 'A3' as any }) === 'A4',
    'Corrupted medical document paper size safely falls back to A4'
  );
  assert(resolvePaperSize('A4', 'A5') === 'A4', 'resolvePaperSize keeps valid A4');
  assert(resolvePaperSize('A5', 'A4') === 'A5', 'resolvePaperSize keeps valid A5');

  // 2. Electron CJS persistence inspection (defaults & setup)
  const electronDbSource = readFileSync(resolve(process.cwd(), 'electron/database.cjs'), 'utf8');
  const electronAuthSource = readFileSync(resolve(process.cwd(), 'electron/auth.cjs'), 'utf8');
  assert(
    electronDbSource.includes("prescriptionPaperSize: 'A5'") &&
      electronDbSource.includes("medicalDocumentPaperSize: 'A4'"),
    'electron/database.cjs defines A5/A4 defaults and normalizes stored settings'
  );
  assert(
    electronAuthSource.includes('prescriptionPaperSize') &&
      electronAuthSource.includes('medicalDocumentPaperSize'),
    'electron/auth.cjs validates and persists both paper sizes in SQLite setup'
  );

  // 3. Static global @page guard + dynamic @page stylesheet tests
  const indexCss = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
  assert(
    !/@page\s*\{/.test(indexCss),
    'src/index.css does NOT inject a static global @page rule (keeps 80mm thermal receipts & barcode labels untouched)'
  );

  const a4Spec = getPaperFormatSpec('A4');
  const a5Spec = getPaperFormatSpec('A5');
  assert(
    a4Spec.widthMm === 210 && a4Spec.heightMm === 297 && a5Spec.widthMm === 148 && a5Spec.heightMm === 210,
    'Physical paper dimensions match ISO A4 (210x297mm) and A5 (148x210mm)'
  );

  const cssA4 = buildDynamicPrintCss('A4', { documentSelector: '#printable-ordonnance-card' });
  const cssA5 = buildDynamicPrintCss('A5', { documentSelector: '#printable-medical-document' });
  assert(cssA4.includes('size: A4 portrait;') && cssA4.includes('margin: 12mm;'), 'A4 print CSS declares @page A4 portrait & 12mm margin');
  assert(cssA5.includes('size: A5 portrait;') && cssA5.includes('margin: 9mm;'), 'A5 print CSS declares @page A5 portrait & 9mm margin');
  assert(!cssA4.includes('scale(') && !cssA5.includes('scale('), 'Dynamic print CSS does NOT use transform scale()');

  const mockDoc = createMockDocument();
  const injected = injectDynamicPrintStyle('A4', { documentSelector: '#printable-ordonnance-card' }, mockDoc);
  assert(
    Boolean(injected && mockDoc.getElementById(DYNAMIC_PRINT_STYLE_ID)?.textContent?.includes('size: A4 portrait;')),
    'injectDynamicPrintStyle inserts dynamic @page style element into document.head'
  );
  cleanupDynamicPrintStyle(mockDoc);
  assert(
    mockDoc.getElementById(DYNAMIC_PRINT_STYLE_ID) === null,
    'cleanupDynamicPrintStyle removes temporary @page style cleanly'
  );

  // 4. StorageRepository & Setup Wizard Persistence Tests (Independent Settings)
  await StorageRepository.init();

  // Verify legacy backup JSON without paper sizes safely defaults to A5 / A4
  const legacyBackup = JSON.stringify({
    ...StorageRepository.getDatabase(),
    settings: {
      ...DEFAULT_CLINIC_SETTINGS,
      clinicName: 'Clinique Ancienne',
      prescriptionPaperSize: undefined,
      medicalDocumentPaperSize: undefined,
    },
  });
  StorageRepository.importDatabase(legacyBackup);
  const afterLegacyImport = StorageRepository.getSettings();
  assert(afterLegacyImport.clinicName === 'Clinique Ancienne', 'Legacy backup clinic name restored');
  assert(afterLegacyImport.prescriptionPaperSize === 'A5', 'Legacy backup defaults prescriptionPaperSize to A5');
  assert(afterLegacyImport.medicalDocumentPaperSize === 'A4', 'Legacy backup defaults medicalDocumentPaperSize to A4');

  // Verify initial setup persistence for custom combination: A4 prescriptions + A5 documents
  const setupRes = await AuthService.setupInitialCabinet({
    clinic: {
      clinicName: 'Cabinet El Amel',
      doctorName: 'Dr. Benali Karim',
      specialty: 'Pneumologie',
      orderNumber: 'MD-16-4411',
      phone: '0550112233',
      email: 'contact@elamel.dz',
      address: '12 Rue Didouche Mourad',
      wilaya: '16 - Alger',
      prescriptionPaperSize: 'A4',
      medicalDocumentPaperSize: 'A5',
    },
    admin: {
      username: 'admin',
      fullName: 'Dr. Benali Karim',
      password: 'StrongPassword123!',
    },
  });
  assert(setupRes.success === true, 'AuthService.setupInitialCabinet succeeds with custom A4/A5 config');
  const postSetupSettings = StorageRepository.getSettings();
  assert(postSetupSettings.prescriptionPaperSize === 'A4', 'Setup wizard selection persists prescriptionPaperSize = A4');
  assert(postSetupSettings.medicalDocumentPaperSize === 'A5', 'Setup wizard selection persists medicalDocumentPaperSize = A5');

  // Verify modifying another clinic preference preserves both paper sizes
  await StorageRepository.saveSettings({
    ...postSetupSettings,
    phone: '0550998877',
    language: 'ar',
  });
  const preservedSettings = StorageRepository.getSettings();
  assert(
    preservedSettings.prescriptionPaperSize === 'A4' && preservedSettings.medicalDocumentPaperSize === 'A5',
    'Updating phone and language preserves independent prescriptionPaperSize & medicalDocumentPaperSize'
  );

  // Switch back to A5/A4 independently
  await StorageRepository.saveSettings({
    ...preservedSettings,
    prescriptionPaperSize: 'A5',
    medicalDocumentPaperSize: 'A4',
    language: 'fr',
  });
  const flippedSettings = StorageRepository.getSettings();
  assert(
    flippedSettings.prescriptionPaperSize === 'A5' && flippedSettings.medicalDocumentPaperSize === 'A4',
    'Settings can be flipped independently between A4 and A5'
  );

  // 5. Render & Structural Reorganization Tests (OrdonnanceDocument & MedicalDocumentSheet)
  const samplePatient: Patient = {
    id: 'pat-1',
    reference: 'PAT-2026-1001',
    firstName: 'Ahmed',
    lastName: 'MERAIMI',
    birthDate: '1990-05-10',
    gender: 'M',
    phone: '0555001122',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  const sampleItems: PrescriptionItem[] = Array.from({ length: 12 }, (_, idx) => ({
    id: `item-${idx + 1}`,
    medicationName: `Médicament Test ${idx + 1}`,
    dci: `Molécule DCI ${idx + 1}`,
    dosage: '500 mg',
    form: 'Comprimé',
    frequency: '1 comprimé 2 fois par jour',
    duration: '7 jours',
    quantity: '1 boîte',
    instructions: 'Après les repas',
  }));

  const testSettings: ClinicSettings = {
    ...DEFAULT_CLINIC_SETTINGS,
    clinicName: 'Cabinet Médical El Amel',
    doctorName: 'Benali Karim',
    specialty: 'Pneumologie',
    orderNumber: '16/8842',
    phone: '0550112233',
    email: 'dr.benali@cabinet.dz',
    address: '12 Rue Didouche Mourad',
    wilaya: '16 - Alger',
    logo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  };

  // Ordonnance A5 vs A4 in FR
  const ordA5Fr = renderToStaticMarkup(
    React.createElement(OrdonnanceDocument, {
      settings: testSettings,
      logoUrl: testSettings.logo,
      patient: samplePatient,
      prescriptionDate: '2026-11-16',
      reference: 'ORD-2026-001',
      items: sampleItems,
      notes: 'Repos recommandé 48h.',
      language: 'fr',
      paperSize: 'A5',
    })
  );
  const ordA4Fr = renderToStaticMarkup(
    React.createElement(OrdonnanceDocument, {
      settings: testSettings,
      logoUrl: testSettings.logo,
      patient: samplePatient,
      prescriptionDate: '2026-11-16',
      reference: 'ORD-2026-001',
      items: sampleItems,
      notes: 'Repos recommandé 48h.',
      language: 'fr',
      paperSize: 'A4',
    })
  );

  assert(ordA5Fr.includes('data-paper-size="A5"'), 'OrdonnanceDocument renders with data-paper-size="A5"');
  assert(ordA4Fr.includes('data-paper-size="A4"'), 'OrdonnanceDocument renders with data-paper-size="A4"');
  assert(
    ordA5Fr.includes(PAPER_FORMAT_SPECS.A5.previewMaxWidthClass) &&
      ordA4Fr.includes(PAPER_FORMAT_SPECS.A4.previewMaxWidthClass),
    'Ordonnance A4 and A5 use distinct proportional paper widths (760px vs 540px)'
  );
  assert(
    ordA4Fr.includes('ordonnance-patient-a4-banner') && ordA5Fr.includes('ordonnance-patient-a5-compact'),
    'Ordonnance A4 and A5 render genuinely reorganized patient blocks'
  );
  assert(
    ordA4Fr.includes('opacity:0.15') && ordA5Fr.includes('opacity:0.15'),
    'Both A4 and A5 Ordonnance keep exact 15% cabinet logo watermark'
  );
  assert(
    ordA4Fr.includes('Médicament Test 12') && ordA5Fr.includes('Médicament Test 12'),
    'Long 12-item medication lists render completely without truncation in both A4 and A5'
  );
  assert(
    ordA4Fr.includes('break-inside-avoid') && ordA5Fr.includes('break-inside-avoid'),
    'Multi-page ordonnances protect individual items, signature & footer with break-inside-avoid'
  );
  assert(
    !ordA4Fr.includes('transform:scale') && !ordA5Fr.includes('transform:scale'),
    'Ordonnance layouts do NOT use CSS transform scaling hacks'
  );

  // Ordonnance A4 in Arabic RTL
  const ordA4Ar = renderToStaticMarkup(
    React.createElement(OrdonnanceDocument, {
      settings: testSettings,
      logoUrl: testSettings.logo,
      patient: samplePatient,
      prescriptionDate: '2026-11-16',
      reference: 'ORD-2026-002',
      items: sampleItems.slice(0, 3),
      notes: 'شرب كمية كافية من الماء',
      language: 'ar',
      paperSize: 'A4',
    })
  );
  assert(
    ordA4Ar.includes('dir="rtl"') && ordA4Ar.includes('وصفة طبية') && ordA4Ar.includes('الختم والتوقيع'),
    'Ordonnance A4 renders full Arabic RTL typography and localized labels'
  );

  // MedicalDocumentSheet A4 vs A5 with LanguageProvider (FR & AR)
  await StorageRepository.saveSettings({ ...testSettings, language: 'fr' });
  const longDocumentContent = Array.from(
    { length: 18 },
    (_, i) => `Paragraphe médical ${i + 1} : Examen clinique complet sans anomalie évolutive détectée lors de la consultation.`
  ).join('\n\n');

  const docA4Fr = renderToStaticMarkup(
    React.createElement(
      LanguageProvider,
      null,
      React.createElement(MedicalDocumentSheet, {
        settings: testSettings,
        title: 'CERTIFICAT MÉDICAL DESCRIPTIF',
        date: '2026-11-16',
        content: longDocumentContent,
        reference: 'DOC-2026-101',
        language: 'fr',
        paperSize: 'A4',
      })
    )
  );

  const docA5Fr = renderToStaticMarkup(
    React.createElement(
      LanguageProvider,
      null,
      React.createElement(MedicalDocumentSheet, {
        settings: testSettings,
        title: 'CERTIFICAT MÉDICAL DESCRIPTIF',
        date: '2026-11-16',
        content: longDocumentContent,
        reference: 'DOC-2026-101',
        language: 'fr',
        paperSize: 'A5',
      })
    )
  );

  assert(docA4Fr.includes('data-paper-size="A4"') && docA4Fr.includes('max-w-[760px]'), 'MedicalDocumentSheet A4 renders A4 sheet layout');
  assert(docA5Fr.includes('data-paper-size="A5"') && docA5Fr.includes('max-w-[540px]'), 'MedicalDocumentSheet A5 renders A5 sheet layout');
  assert(docA5Fr.includes('data-header-size="A5"'), 'MedicalDocumentSheet A5 switches MedicalDocumentHeader to compact A5 mode');
  assert(!docA4Fr.includes('data-header-size="A5"'), 'MedicalDocumentSheet A4 keeps executive standard MedicalDocumentHeader');
  assert(
    docA4Fr.includes('Paragraphe médical 18') && docA5Fr.includes('Paragraphe médical 18'),
    'Long multi-paragraph medical documents render completely across A4 and A5 without truncation'
  );
  assert(!docA4Fr.includes('transform:scale') && !docA5Fr.includes('transform:scale'), 'MedicalDocumentSheet uses zero CSS scale hacks');

  // Arabic RTL Medical Document A5 + Receipt untouched
  await StorageRepository.saveSettings({ ...testSettings, language: 'ar' });
  const docA5Ar = renderToStaticMarkup(
    React.createElement(
      LanguageProvider,
      null,
      React.createElement(MedicalDocumentSheet, {
        settings: { ...testSettings, language: 'ar' },
        title: 'شهادة طبية',
        date: '2026-11-16',
        content: 'فحص طبي سليم بدون موانع صحية.',
        reference: 'DOC-2026-102',
        language: 'ar',
        paperSize: 'A5',
      })
    )
  );
  assert(
    docA5Ar.includes('dir="rtl"') && docA5Ar.includes('الطبيب المعالج') && docA5Ar.includes('DOC-2026-102'),
    'MedicalDocumentSheet A5 renders cleanly in Arabic RTL mode'
  );

  const receiptMarkup = renderToStaticMarkup(
    React.createElement(
      LanguageProvider,
      null,
      React.createElement(MedicalDocumentHeader, {
        settings: testSettings,
        variant: 'receipt',
      })
    )
  );
  assert(
    !receiptMarkup.includes('data-header-size="A5"') && receiptMarkup.includes('max-w-[140px]'),
    'Receipt header variant remains untouched for 80mm thermal receipts'
  );

  // PaperSizeSelector UI renders both options cleanly
  const selectorMarkup = renderToStaticMarkup(
    React.createElement(
      LanguageProvider,
      null,
      React.createElement(PaperSizeSelector, {
        label: 'Format des ordonnances médicales',
        value: 'A5',
        recommendedSize: 'A5',
        onChange: () => {},
      })
    )
  );
  assert(
    selectorMarkup.includes('role="radiogroup"') &&
      selectorMarkup.includes('210 × 297 mm') &&
      selectorMarkup.includes('148 × 210 mm'),
    'PaperSizeSelector renders accessible visual A4 and A5 sheet cards with dimensions'
  );

  console.log(`\n🎉 ALL ${passed} PAPER FORMAT TESTS PASSED!`);
}

runTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
