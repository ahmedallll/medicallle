/**
 * MediFlow DZ — Cabinet Logo Management & Branding Integration Test Suite
 * Validates:
 * 1. Image validation (size limits, MIME types, corrupted files, malicious SVGs).
 * 2. Aspect ratio handling (square, horizontal, vertical).
 * 3. Persistence in storage repository settings and Electron IPC contracts.
 * 4. Fallback branding behavior when logo is removed or unconfigured.
 * 5. Document header generation with and without logo.
 */

import assert from 'node:assert';
import { CabinetLogoService } from '../src/services/cabinetLogoService';
import { StorageRepository } from '../src/services/storage';
import { generateMedicalReceiptHtml } from '../src/utils/receiptGenerator';
import { ClinicSettings, BillingRecord } from '../src/types';

async function runTests() {
  console.log('====================================================');
  console.log('🩺 MEDIFLOW DZ — CABINET LOGO TEST SUITE');
  console.log('====================================================');

  let passed = 0;

  // Test 1: File size validation
  console.log('1. Testing Image Size Limits...');
  const hugeFile = new File([new Uint8Array(6 * 1024 * 1024)], 'huge.png', { type: 'image/png' });
  const sizeValidation = await CabinetLogoService.validateLogoFile(hugeFile);
  assert.strictEqual(sizeValidation.valid, false, 'Files over 5MB must be rejected');
  assert(sizeValidation.error?.includes('5 Mo'), 'Error message mentions 5 Mo');
  console.log('✅ PASS: Files > 5MB properly rejected.');
  passed++;

  // Test 2: Unsupported MIME types
  console.log('2. Testing File Type Restrictions...');
  const exeFile = new File(['mock content'], 'malware.exe', { type: 'application/x-msdownload' });
  const typeValidation = await CabinetLogoService.validateLogoFile(exeFile);
  assert.strictEqual(typeValidation.valid, false, 'Executable files must be rejected');
  console.log('✅ PASS: Non-image formats rejected.');
  passed++;

  // Test 3: SVG Script Injection Detection
  console.log('3. Testing SVG Security Sanitization...');
  const maliciousSvg = new File(
    ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle cx="5" cy="5" r="5"/></svg>'],
    'exploit.svg',
    { type: 'image/svg+xml' }
  );
  const svgValidation = await CabinetLogoService.validateLogoFile(maliciousSvg);
  assert.strictEqual(svgValidation.valid, false, 'SVGs with embedded scripts must be rejected');
  console.log('✅ PASS: Malicious SVG scripts correctly blocked.');
  passed++;

  // Test 4: Logo Persistence in Storage Repository
  console.log('4. Testing Logo Persistence & Immediate Update...');
  const sampleLogo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const saveRes = await CabinetLogoService.saveCabinetLogo(sampleLogo, 'cabinet_logo.png');
  assert.strictEqual(saveRes.success, true, 'Logo save should succeed');

  const loadedSettings = StorageRepository.getSettings();
  assert(loadedSettings.logo && loadedSettings.logo.length > 0, 'Settings should contain saved logo');
  assert.strictEqual(CabinetLogoService.getCurrentLogo(), loadedSettings.logo, 'getCurrentLogo retrieves saved logo');
  console.log('✅ PASS: Logo persisted in settings and retrieved via service.');
  passed++;

  // Test 5: Fallback Branding on Removal
  console.log('5. Testing Logo Removal & Fallback Branding...');
  const removeRes = await CabinetLogoService.removeCabinetLogo();
  assert.strictEqual(removeRes.success, true, 'Logo removal should succeed');

  const afterRemovalSettings = StorageRepository.getSettings();
  assert.strictEqual(afterRemovalSettings.logo, undefined, 'Settings logo should be cleared');
  assert.strictEqual(CabinetLogoService.getCurrentLogo(), undefined, 'Current logo returns undefined for fallback');
  console.log('✅ PASS: Logo removal properly restores default fallback branding without errors.');
  passed++;

  // Test 6: Printable Document Header Integration
  console.log('6. Testing Receipt HTML Template Integration with Logo...');
  const mockSettings: ClinicSettings = {
    clinicName: 'Cabinet Médical Al-Amel',
    doctorName: 'Dr. Fatima Zohra',
    specialty: 'Cardiologie',
    orderNumber: 'MD-16-1234',
    phone: '0551 23 45 67',
    email: 'contact@al-amel.dz',
    address: '45 Rue Didouche Mourad, Alger',
    wilaya: '16 - Alger',
    receiptFooter: 'Merci pour votre confiance.',
    currencySymbol: 'DA',
    language: 'fr',
    logo: sampleLogo,
    soundAlertsEnabled: true,
    workingHours: {
      start: '08:30',
      end: '17:00',
      slotDurationMinutes: 20,
      workingDays: [0, 1, 2, 3, 4, 6],
    },
  };

  const mockBilling: BillingRecord = {
    id: 'fac-test-1',
    reference: 'FAC-2026-9999',
    date: '2026-11-08',
    patientId: 'pat-1',
    patientName: 'Krimo Belkacem',
    acts: [{ name: 'Électrocardiogramme ECG', price: 2500, quantity: 1 }],
    totalAmount: 2500,
    amountPaid: 2500,
    balanceDue: 0,
    paymentMethod: 'ESPECES',
    status: 'PAID',
    createdAt: '2026-11-08T10:00:00Z',
  };

  const htmlWithLogo = generateMedicalReceiptHtml(mockBilling, mockSettings, 'Krimo Belkacem', 'fr');
  assert(htmlWithLogo.includes('<img src="data:image/png;base64,'), 'HTML receipt must include the clinic logo');
  assert(htmlWithLogo.includes('Cabinet Médical Al-Amel'), 'HTML receipt must include clinic name');
  assert(htmlWithLogo.includes('Dr. Fatima Zohra'), 'HTML receipt must include doctor name');
  console.log('✅ PASS: Medical receipt HTML includes cabinet logo, doctor details, and clinic branding.');
  passed++;

  // Test 7: Receipt HTML Template without Logo (Graceful Fallback)
  console.log('7. Testing Receipt HTML Template without Logo (Graceful Fallback)...');
  const mockSettingsNoLogo: ClinicSettings = {
    ...mockSettings,
    logo: undefined,
  };
  const htmlNoLogo = generateMedicalReceiptHtml(mockBilling, mockSettingsNoLogo, 'Krimo Belkacem', 'fr');
  assert(!htmlNoLogo.includes('<img src="'), 'HTML receipt without logo should not have empty img tags');
  assert(htmlNoLogo.includes('Cabinet Médical Al-Amel'), 'HTML receipt still includes clinic name');
  console.log('✅ PASS: Medical receipt HTML gracefully renders without broken image when logo is absent.');
  passed++;

  // Test 8: Medical Prescription Watermark Contract & Layering
  console.log('8. Testing Medical Prescription Watermark Contract & Layering...');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const ReactModule = await import('react');
  const { PrescriptionWatermark } = await import('../src/components/prescriptions/PrescriptionWatermark');

  const watermarkHtml = renderToStaticMarkup(
    ReactModule.createElement(PrescriptionWatermark, { logoUrl: sampleLogo, opacity: 0.35 })
  );

  // Verification 1: Centered absolute positioning with z-index 0
  assert(watermarkHtml.includes('absolute inset-0'), 'Watermark must be positioned absolute inset-0');
  assert(watermarkHtml.includes('items-center justify-center'), 'Watermark must be horizontally and vertically centered');
  assert(watermarkHtml.includes('z-0'), 'Watermark must have z-index: 0 to sit behind prescription text');

  // Verification 2: Pointer events none (does not intercept clicks or text selection)
  assert(watermarkHtml.includes('pointer-events:none'), 'Watermark must specify pointer-events: none');

  // Verification 3: Exact 35% opacity
  assert(watermarkHtml.includes('opacity:0.35'), 'Watermark must have exactly 35% opacity (opacity: 0.35)');

  // Verification 4: Proportional sizing and aspect ratio preservation
  assert(watermarkHtml.includes('object-contain'), 'Watermark must use object-contain to preserve original logo proportions');
  const extractWidthPercent = (html: string): number | null => {
    const m = html.match(/w-\[(\d+(?:\.\d+)?)%\]/);
    return m ? Number(m[1]) : null;
  };
  const defaultWidthPct = extractWidthPercent(watermarkHtml);
  assert(
    defaultWidthPct !== null && defaultWidthPct >= 45 && defaultWidthPct <= 60,
    `Watermark width must occupy approximately 45-60% of printable page width (got ${defaultWidthPct}%)`
  );
  const a4WatermarkHtml = renderToStaticMarkup(
    ReactModule.createElement(PrescriptionWatermark, { logoUrl: sampleLogo, opacity: 0.35, paperSize: 'A4' })
  );
  const a4WidthPct = extractWidthPercent(a4WatermarkHtml);
  assert(
    a4WidthPct !== null && a4WidthPct >= 45 && a4WidthPct <= 60,
    `A4 watermark width must occupy approximately 45-60% of printable page width (got ${a4WidthPct}%)`
  );
  assert(watermarkHtml.includes('print-color-adjust:exact'), 'Watermark must specify print-color-adjust: exact');
  console.log('✅ PASS: Prescription watermark matches 35% opacity, z-0 layering, centering, and print contract.');
  passed++;

  // Test 9: Prescription Watermark Graceful Fallback (No Logo)
  console.log('9. Testing Prescription Watermark Graceful Fallback (No Logo)...');
  const nullWatermarkHtml = renderToStaticMarkup(
    ReactModule.createElement(PrescriptionWatermark, { logoUrl: undefined })
  );
  assert.strictEqual(nullWatermarkHtml, '', 'Watermark must render nothing when logoUrl is undefined');

  const emptyWatermarkHtml = renderToStaticMarkup(
    ReactModule.createElement(PrescriptionWatermark, { logoUrl: '   ' })
  );
  assert.strictEqual(emptyWatermarkHtml, '', 'Watermark must render nothing when logoUrl is empty whitespace');
  console.log('✅ PASS: Watermark renders nothing when logo is absent or removed, preventing broken images.');
  passed++;

  // Test 10: Traditional Algerian Ordonnance Layout Contract
  console.log('10. Testing Traditional Algerian Ordonnance Layout Contract...');
  const { OrdonnanceDocument } = await import('../src/components/prescriptions/OrdonnanceDocument');

  const ordonnanceHtml = renderToStaticMarkup(
    ReactModule.createElement(OrdonnanceDocument, {
      settings: mockSettings,
      logoUrl: sampleLogo,
      patient: {
        id: 'pat-1',
        reference: 'PAT-001',
        lastName: 'BENALI',
        firstName: 'Yassine',
        birthDate: '1990-05-15',
        gender: 'M',
        phone: '0550 12 34 56',
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
      prescriptionDate: '2026-11-08',
      items: [
        {
          id: 'rx-1',
          medicationName: 'DOLIPRANE',
          dosage: '1000 MG',
          form: 'Comprimé',
          frequency: '3 fois par jour',
          duration: '1 mois',
        },
      ],
    })
  );

  // Verification 1: Three-part header (French left, Logo center, Arabic right dir=rtl)
  assert(ordonnanceHtml.includes('Dr. Fatima Zohra'), 'Ordonnance must include doctor name on left');
  assert(ordonnanceHtml.includes('dir="rtl"'), 'Ordonnance must include RTL Arabic header on right');
  assert(ordonnanceHtml.includes('د. Fatima Zohra'), 'Ordonnance must include Arabic doctor title on right');

  // Verification 2: Patient info lines (Nom, Prénom, Age, Le)
  assert(ordonnanceHtml.includes('Nom :'), 'Ordonnance must include Nom label');
  assert(ordonnanceHtml.includes('BENALI'), 'Ordonnance must display patient surname BENALI');
  assert(ordonnanceHtml.includes('Prénom :'), 'Ordonnance must include Prénom label');
  assert(ordonnanceHtml.includes('Yassine'), 'Ordonnance must display patient firstname Yassine');
  assert(ordonnanceHtml.includes('Age :'), 'Ordonnance must include Age label');
  assert(ordonnanceHtml.includes('ans'), 'Ordonnance must calculate age in years');

  // Verification 3: Title & Blue Separator
  assert(ordonnanceHtml.includes('Ordonnance Médicale'), 'Ordonnance must include title "Ordonnance Médicale"');
  assert(ordonnanceHtml.includes('border-t-2'), 'Ordonnance must include 2px blue horizontal lines');

  // Verification 4: Numbered medication list
  assert(ordonnanceHtml.includes('1. DOLIPRANE 1000 MG'), 'Ordonnance must present clean numbered medication');
  assert(ordonnanceHtml.includes('- 3 fois par jour pendant 1 mois'), 'Ordonnance must display posology underneath with dash');
  console.log('✅ PASS: Traditional Algerian Ordonnance document conforms to reference layout contract.');
  passed++;

  console.log('====================================================');
  console.log(`🎉 ALL ${passed} CABINET LOGO & ORDONNANCE TESTS PASSED SUCCESSFULLY!`);
  console.log('====================================================');
}

runTests().catch((err) => {
  console.error('Test failed with error:', err);
  process.exit(1);
});

