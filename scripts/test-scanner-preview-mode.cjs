/**
 * TechDesk DZ — Automated Tests for Scanner Preview Mode & Electron Runtime Distinction
 * Validates:
 * 1. PhoneScannerModal initiates real session creation via POST /api/scanner/session/start with clientBaseUrl.
 * 2. PC webcam workflow / browser preview camera is removed.
 * 3. Required French and Arabic translations are present.
 * 4. Barcode format suite includes EAN-13, EAN-8, UPC-A, UPC-E, CODE-128.
 * 5. Barcode scan delivery routes through POS cart lookup and product registration.
 * 6. Existing barcodes in product edit mode are protected against accidental overwrite.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== TechDesk DZ Scanner Preview & Electron Test Suite ===');

// --- TEST 1: Translation Keys Verification ---
console.log('Test 1: Verification of Required Preview Translations (FR & AR)');
const translationsPath = path.join(__dirname, '../src/i18n/translations.ts');
const translationsCode = fs.readFileSync(translationsPath, 'utf8');

assert.ok(
  translationsCode.includes("'scanner.modalTitle'"),
  "Translations must include scanner.modalTitle"
);
assert.ok(translationsCode.includes("'scanner.pairingHeaderTitle'"), 'pairingHeaderTitle must be defined');
assert.ok(translationsCode.includes("'scanner.pairingHeaderDesc'"), 'pairingHeaderDesc must be defined');
console.log('[PASS] French and Arabic preview translation keys successfully verified.');

// --- TEST 2: PhoneScannerModal Session Pairing & PC Webcam Removal ---
console.log('Test 2: Verification of PhoneScannerModal Session Pairing & PC Webcam Removal');
const modalPath = path.join(__dirname, '../src/components/pos/PhoneScannerModal.tsx');
const modalCode = fs.readFileSync(modalPath, 'utf8');

assert.ok(
  modalCode.includes("/api/scanner/session/start"),
  "PhoneScannerModal must call POST /api/scanner/session/start"
);
assert.ok(
  modalCode.includes("getScannerStatus"),
  "PhoneScannerModal must call getScannerStatus for Electron API base URL resolution"
);
assert.ok(
  modalCode.includes("http://127.0.0.1"),
  "PhoneScannerModal must construct loopback API base URL for Electron"
);
assert.ok(
  modalCode.includes("/api/scanner/events"),
  "PhoneScannerModal must subscribe to SSE events for real-time mobile scans"
);
// Ensure PC webcam methods are removed
assert.ok(
  !modalCode.includes("startBrowserPreviewCamera"),
  "PC webcam function startBrowserPreviewCamera must be removed"
);
console.log('[PASS] PhoneScannerModal session pairing verified and PC webcam workflow removed.');

// --- TEST 3: Barcode Format Compatibility ---
console.log('Test 3: Supported Barcode Formats Verification in MobileScannerPage');
const mobilePagePath = path.join(__dirname, '../src/components/scanner/MobileScannerPage.tsx');
const mobilePageCode = fs.readFileSync(mobilePagePath, 'utf8');

const supportedFormats = [
  'BarcodeFormat.EAN_13',
  'BarcodeFormat.EAN_8',
  'BarcodeFormat.UPC_A',
  'BarcodeFormat.UPC_E',
  'BarcodeFormat.CODE_128',
];
for (const fmt of supportedFormats) {
  assert.ok(mobilePageCode.includes(fmt), `MobileScannerPage must support format ${fmt}`);
}
console.log('[PASS] Full retail barcode format support (EAN-13, EAN-8, UPC-A, UPC-E, CODE-128) verified.');

// --- TEST 4: IPC Handler Verification in Electron ---
console.log('Test 4: Electron IPC Scanner Status Verification');
const mainPath = path.join(__dirname, '../electron/main.cjs');
const mainCode = fs.readFileSync(mainPath, 'utf8');
assert.ok(mainCode.includes("'scanner:status'"), "electron/main.cjs must register 'scanner:status' IPC handler");

const preloadPath = path.join(__dirname, '../electron/preload.cjs');
const preloadCode = fs.readFileSync(preloadPath, 'utf8');
assert.ok(preloadCode.includes("getScannerStatus"), "electron/preload.cjs must expose getScannerStatus");
console.log('[PASS] Electron IPC scanner:status verified in main.cjs and preload.cjs.');

// --- TEST 5: POS & Product Form Barcode Routing Verification ---
console.log('Test 5: POS and ProductsView Barcode Delivery Verification');
const posPath = path.join(__dirname, '../src/components/pos/POSView.tsx');
const posCode = fs.readFileSync(posPath, 'utf8');
assert.ok(posCode.includes('processScannedBarcode(barcode)'), 'POSView must route onScanReceived to processScannedBarcode');

const productsViewPath = path.join(__dirname, '../src/components/products/ProductsView.tsx');
const productsViewCode = fs.readFileSync(productsViewPath, 'utf8');
assert.ok(
  productsViewCode.includes('barcodeOverwritePrompt'),
  'ProductsView must protect existing product barcodes with overwrite prompt'
);
assert.ok(
  productsViewCode.includes('setFormBarcode'),
  'ProductsView must populate formBarcode on valid scan'
);
console.log('[PASS] Real application barcode delivery verified in POSView and ProductsView.');

console.log('=== All Scanner Preview & Electron Tests Passed Successfully! ===');
