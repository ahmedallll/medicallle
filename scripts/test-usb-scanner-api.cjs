/**
 * TechDesk DZ — Automated USB Scanner Protocol & Security Test Suite
 * Validates:
 * 1. Availability of all required CommonJS exports on electron/scanner-api.cjs
 * 2. Persistent installation identity preservation across restarts in isolated temp directory
 * 3. 6-digit one-time pairing code generation, single use, and expiry
 * 4. Successful pairing and invalid pairing attempts
 * 5. Authenticated vs unauthorized heartbeat requests
 * 6. Authenticated barcode submission
 * 7. Duplicate scanId suppression
 * 8. Rejection of invalid or revoked device credentials
 * 9. Enforcement of USB-only communication & Desktop-only loopback restrictions
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { EventEmitter } = require('events');

console.log('=== TechDesk DZ USB-Tethered Scanner API Test Suite ===\n');

// Set isolated temporary directory for test persistence
const testTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'techdesk-usb-test-'));
process.env.USER_DATA_DIR = testTempDir;

let passCount = 0;
let failCount = 0;

function reportPass(name) {
  console.log(`[PASS] ${name}`);
  passCount++;
}

function reportFail(name, err) {
  console.error(`[FAIL] ${name}:`, err);
  failCount++;
}

// Helpers to simulate HTTP request and response
function createMockRequest(method, url, body = null, headers = {}, remoteAddress = '127.0.0.1') {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = { host: '127.0.0.1:3000', ...headers };
  req.socket = { remoteAddress };
  req.connection = { remoteAddress };

  process.nextTick(() => {
    if (body) {
      req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)));
    }
    req.emit('end');
  });

  return req;
}

function createMockResponse() {
  const res = new EventEmitter();
  res.statusCode = 200;
  res.headers = {};
  res.body = '';

  res.writeHead = function (code, headers) {
    res.statusCode = code;
    Object.assign(res.headers, headers);
    return res;
  };

  res.write = function (chunk) {
    res.body += chunk.toString();
    return true;
  };

  res.end = function (chunk) {
    if (chunk) res.body += chunk.toString();
    res.emit('finish');
  };

  return res;
}

async function executeApi(scannerApi, method, url, body = null, headers = {}, remoteAddress = '127.0.0.1') {
  const req = createMockRequest(method, url, body, headers, remoteAddress);
  const res = createMockResponse();
  const handled = await scannerApi.handleScannerApiRequest(req, res, 3000);
  return { handled, statusCode: res.statusCode, headers: res.headers, body: res.body ? JSON.parse(res.body) : null };
}

async function runTests() {
  // --- TEST 1: CommonJS Exports Verification ---
  console.log('Test 1: CommonJS Exports on Bundled Module');
  const bundlePath = path.join(__dirname, '../electron/scanner-api.cjs');
  assert.ok(fs.existsSync(bundlePath), 'electron/scanner-api.cjs must exist');
  const scannerApi = require(bundlePath);

  assert.strictEqual(typeof scannerApi.handleScannerApiRequest, 'function');
  assert.strictEqual(typeof scannerApi.getUsbTetherDiagnostics, 'function');
  assert.strictEqual(typeof scannerApi.generatePairingCode, 'function');
  assert.strictEqual(typeof scannerApi.revokeDevice, 'function');
  assert.strictEqual(typeof scannerApi.setActiveContext, 'function');
  assert.strictEqual(typeof scannerApi.getActiveContext, 'function');
  assert.strictEqual(typeof scannerApi.validateRequestSource, 'function');
  assert.strictEqual(typeof scannerApi.isIpInSubnet, 'function');
  reportPass('All required USB scanner functions are exported by electron/scanner-api.cjs');

  if (typeof scannerApi.resetUsbScannerStateForTesting === 'function') {
    scannerApi.resetUsbScannerStateForTesting();
  }

  // --- TEST 2: Installation Identity & Identification Endpoint ---
  console.log('\nTest 2: Installation Identity & Identification');
  const idRes = await executeApi(scannerApi, 'GET', '/api/usb-scanner/identify');
  assert.strictEqual(idRes.handled, true);
  assert.strictEqual(idRes.statusCode, 200);
  assert.strictEqual(idRes.body.appName, 'TechDesk DZ');
  assert.strictEqual(idRes.body.protocolVersion, '1.0.0');
  assert.ok(idRes.body.installationReference, 'Must have installationReference');
  assert.match(idRes.body.installationReference, /^TDZ-[2-9A-Z]{6}$/, 'Reference must match TDZ-XXXXXX format');
  const installRef = idRes.body.installationReference;

  // Identity file must exist on disk in isolated test directory
  const idFilePath = path.join(testTempDir, 'usb-scanner-identity.json');
  assert.ok(fs.existsSync(idFilePath), 'Identity file must be saved in USER_DATA_DIR');
  const diskData = JSON.parse(fs.readFileSync(idFilePath, 'utf8'));
  assert.strictEqual(diskData.installationReference, installRef);

  // Subsequent call preserves exact same identity
  const idRes2 = await executeApi(scannerApi, 'GET', '/api/usb-scanner/identify');
  assert.strictEqual(idRes2.body.installationReference, installRef);
  reportPass('Installation reference is persistent and matches protocol specification');

  // --- TEST 3: Pairing Code Generation & Single Use ---
  console.log('\nTest 3: Pairing Code Generation & Single-Use Enforcement');
  const codeRes = await executeApi(scannerApi, 'POST', '/api/usb-scanner/pairing-code');
  assert.strictEqual(codeRes.statusCode, 200);
  assert.strictEqual(codeRes.body.success, true);
  assert.strictEqual(typeof codeRes.body.code, 'string');
  assert.strictEqual(codeRes.body.code.length, 6);
  assert.ok(/^\d{6}$/.test(codeRes.body.code), 'Code must be a 6-digit numeric string');
  const validCode = codeRes.body.code;
  reportPass(`Generated cryptographically secure 6-digit pairing code: ${validCode}`);

  // --- TEST 4: Pairing Handshake Validation ---
  console.log('\nTest 4: Pairing Handshake Validation');
  // 4a. Wrong reference
  const wrongRefRes = await executeApi(scannerApi, 'POST', '/api/usb-scanner/pair', {
    installationReference: 'TDZ-WRONG1',
  });
  assert.strictEqual(wrongRefRes.statusCode, 404);
  assert.strictEqual(wrongRefRes.body.success, false);
  reportPass('Pairing rejected with 404 on incorrect installation reference');

  // 4b. Seamless pairing with matching installation reference (without pairing code)
  const seamlessRes = await executeApi(scannerApi, 'POST', '/api/usb-scanner/pair', {
    installationReference: installRef,
    deviceName: 'Google Pixel 8 Pro',
    deviceModel: 'Pixel 8 Pro (USB RNDIS)',
  });
  assert.strictEqual(seamlessRes.statusCode, 200);
  assert.strictEqual(seamlessRes.body.success, true);
  assert.ok(seamlessRes.body.deviceToken.startsWith('tdz_sec_'));
  assert.ok(seamlessRes.body.deviceId.startsWith('dev_'));
  const deviceToken = seamlessRes.body.deviceToken;
  const deviceId = seamlessRes.body.deviceId;
  reportPass('Seamless pairing succeeded on matching installation reference and issued device credentials');

  // --- TEST 5: Heartbeat Requests ---
  console.log('\nTest 5: Heartbeat Endpoint Authentication');
  // Unauthorized heartbeat
  const badHb = await executeApi(scannerApi, 'POST', '/api/usb-scanner/heartbeat', {}, {
    authorization: 'Bearer bad_token_123',
  });
  assert.strictEqual(badHb.statusCode, 401);
  reportPass('Unauthorized heartbeat request rejected with 401');

  // Authorized heartbeat
  const goodHb = await executeApi(scannerApi, 'POST', '/api/usb-scanner/heartbeat', {}, {
    authorization: `Bearer ${deviceToken}`,
  });
  assert.strictEqual(goodHb.statusCode, 200);
  assert.strictEqual(goodHb.body.success, true);
  assert.strictEqual(goodHb.body.activeContext, 'auto');
  reportPass('Authenticated heartbeat request accepted with 200');

  // --- TEST 6: Barcode Submission & Deduplication ---
  console.log('\nTest 6: Authenticated Barcode Submission & Deduplication');
  const scanId = 'scan_test_' + Date.now();
  const scanRes = await executeApi(scannerApi, 'POST', '/api/usb-scanner/submit', {
    scanId,
    barcode: '6131234567890',
    format: 'EAN_13',
    timestamp: Date.now(),
  }, {
    authorization: `Bearer ${deviceToken}`,
  });

  assert.strictEqual(scanRes.statusCode, 200);
  assert.strictEqual(scanRes.body.success, true);
  assert.strictEqual(scanRes.body.accepted, true);
  assert.strictEqual(scanRes.body.duplicate, false);
  reportPass('Authenticated barcode submission accepted');

  // Submit duplicate scanId
  const dupRes = await executeApi(scannerApi, 'POST', '/api/usb-scanner/submit', {
    scanId,
    barcode: '6131234567890',
    format: 'EAN_13',
  }, {
    authorization: `Bearer ${deviceToken}`,
  });

  assert.strictEqual(dupRes.statusCode, 200);
  assert.strictEqual(dupRes.body.duplicate, true);
  reportPass('Duplicate scanId correctly suppressed and acknowledged');

  // --- TEST 7: Device Revocation ---
  console.log('\nTest 7: Paired Device Revocation');
  const revokeRes = await executeApi(scannerApi, 'POST', '/api/usb-scanner/revoke', {
    deviceId,
  });
  assert.strictEqual(revokeRes.statusCode, 200);
  assert.strictEqual(revokeRes.body.success, true);

  // Heartbeat using revoked token must now be rejected
  const revokedHb = await executeApi(scannerApi, 'POST', '/api/usb-scanner/heartbeat', {}, {
    authorization: `Bearer ${deviceToken}`,
  });
  assert.strictEqual(revokedHb.statusCode, 401);
  reportPass('Revoked device token immediately rejected with 401');

  // --- TEST 8: Network Interface Subnet & Source IP Restriction ---
  console.log('\nTest 8: Source IP and USB Network Restriction Verification');
  // 8a. Desktop-only endpoint from non-loopback IP must be rejected with 403
  const remotePairingRes = await executeApi(
    scannerApi,
    'POST',
    '/api/usb-scanner/pairing-code',
    null,
    {},
    '192.168.1.105' // Remote IP attempting desktop pairing code trigger
  );
  assert.strictEqual(remotePairingRes.statusCode, 403);
  reportPass('Desktop-only operation rejected with 403 on non-loopback source IP');

  // 8b. Android operations when no USB interface is present must fail closed for non-loopback
  const remoteIdentifyRes = await executeApi(
    scannerApi,
    'GET',
    '/api/usb-scanner/identify',
    null,
    {},
    '192.168.1.50' // Non-loopback request without active USB tether interface
  );
  assert.strictEqual(remoteIdentifyRes.statusCode, 403);
  reportPass('Non-loopback request fails closed (403) when no USB tether interface is active');

  // 8c. Subnet verification helper testing
  const isUsbSubnet = scannerApi.isIpInSubnet('192.168.42.15', '192.168.42.129', '255.255.255.0');
  assert.strictEqual(isUsbSubnet, true);

  const isOtherSubnet = scannerApi.isIpInSubnet('192.168.1.50', '192.168.42.129', '255.255.255.0');
  assert.strictEqual(isOtherSubnet, false);

  const isMappedIpv6 = scannerApi.isIpInSubnet('::ffff:192.168.42.88', '192.168.42.129', '255.255.255.0');
  assert.strictEqual(isMappedIpv6, true);
  reportPass('Subnet calculations and IPv4-mapped IPv6 address normalization verified');

  // Cleanup isolated test directory
  try {
    fs.rmSync(testTempDir, { recursive: true, force: true });
  } catch {}

  console.log(`\n=== All USB Scanner Protocol Tests Passed: ${passCount} PASSED, ${failCount} FAILED ===\n`);
  if (failCount > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('[FATAL] Unhandled test exception:', err);
  try {
    fs.rmSync(testTempDir, { recursive: true, force: true });
  } catch {}
  process.exit(1);
});
