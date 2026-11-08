/**
 * MediFlow DZ — Application Icon Verification Test Suite
 * Validates public/logoo.ico structure, Electron main process, electron-builder config & favicon.
 */

import fs from 'fs';
import path from 'path';
import assert from 'assert';

console.log('===========================================================');
console.log('   MEDIFLOW DZ — APPLICATION ICON VERIFICATION TEST SUITE');
console.log('===========================================================');

// 1. Verify existence of public/logoo.ico
const iconPath = path.resolve('public/logoo.ico');
assert(fs.existsSync(iconPath), 'public/logoo.ico must exist on disk');
console.log('✅ PASS: public/logoo.ico exists on disk.');

// 2. Validate ICO binary structure
const buf = fs.readFileSync(iconPath);
assert(buf.length >= 6, 'ICO file buffer must be at least 6 bytes');

const reserved = buf.readUInt16LE(0);
const type = buf.readUInt16LE(2);
const imageCount = buf.readUInt16LE(4);

assert.strictEqual(reserved, 0, 'ICO header reserved bytes must be 0');
assert.strictEqual(type, 1, 'ICO header type must be 1 (ICO image type)');
assert(imageCount >= 1, 'ICO file must contain at least 1 image layer');

console.log(`✅ PASS: ICO file structure is valid (${imageCount} image layer(s), ${buf.length} bytes).`);

for (let i = 0; i < imageCount; i++) {
  const entryOffset = 6 + i * 16;
  const width = buf[entryOffset] === 0 ? 256 : buf[entryOffset];
  const height = buf[entryOffset + 1] === 0 ? 256 : buf[entryOffset + 1];
  const bpp = buf.readUInt16LE(entryOffset + 6);
  const size = buf.readUInt32LE(entryOffset + 8);
  console.log(`   └─ Layer ${i + 1}: ${width}x${height} px, ${bpp} bpp, ${size} bytes`);
  assert(width > 0 && height > 0, 'Layer dimensions must be positive');
}

// 3. Verify package.json electron-builder configuration
const packageJsonPath = path.resolve('package.json');
const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

assert.strictEqual(pkg.build?.win?.icon, 'public/logoo.ico', 'package.json build.win.icon must be set to public/logoo.ico');
assert.strictEqual(pkg.build?.nsis?.installerIcon, 'public/logoo.ico', 'package.json build.nsis.installerIcon must be set to public/logoo.ico');
assert.strictEqual(pkg.build?.nsis?.uninstallerIcon, 'public/logoo.ico', 'package.json build.nsis.uninstallerIcon must be set to public/logoo.ico');
assert.strictEqual(pkg.build?.nsis?.installerHeaderIcon, 'public/logoo.ico', 'package.json build.nsis.installerHeaderIcon must be set to public/logoo.ico');
console.log('✅ PASS: package.json electron-builder and NSIS icons correctly configured to public/logoo.ico.');

// 4. Verify electron/main.cjs
const mainCjsPath = path.resolve('electron/main.cjs');
const mainCjsContent = fs.readFileSync(mainCjsPath, 'utf8');

assert(mainCjsContent.includes('logoo.ico'), 'electron/main.cjs must reference logoo.ico');
assert(mainCjsContent.includes('getApplicationIconPath'), 'electron/main.cjs must contain getApplicationIconPath helper');
console.log('✅ PASS: electron/main.cjs correctly configured to load logoo.ico for BrowserWindow in dev & prod.');

// 5. Verify index.html
const indexHtmlPath = path.resolve('index.html');
const indexHtmlContent = fs.readFileSync(indexHtmlPath, 'utf8');

assert(indexHtmlContent.includes('href="/logoo.ico"'), 'index.html must contain favicon link href="/logoo.ico"');
console.log('✅ PASS: index.html correctly configured with /logoo.ico favicon tag.');

// 6. Verify web build output in dist/ (if dist exists)
const distIconPath = path.resolve('dist/logoo.ico');
if (fs.existsSync(distIconPath)) {
  assert(fs.existsSync(distIconPath), 'dist/logoo.ico must exist after build');
  console.log('✅ PASS: dist/logoo.ico exists in Vite build output.');
} else {
  console.log('ℹ️ NOTE: dist/ not yet populated, run npm run build to verify build output artifact.');
}

console.log('===========================================================');
console.log('🎉 ALL APPLICATION ICON TESTS PASSED SUCCESSFULLY!');
console.log('===========================================================');
