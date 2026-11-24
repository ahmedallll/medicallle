/**
 * TechDesk DZ — Unit Tests for License Service & Activation Logic
 * Tests device ID, custom-duration trials, server-reported expiration, lifetime licenses, HTTP status verification,
 * and SQLite UTC timestamp parsing.
 */

import { LicenseService } from '../services/licenseService';
import { parseExpiryTimestamp } from '../utils/licenseUtils';

export async function runLicenseServiceTests(): Promise<{ success: boolean; passed: number; failed: number; logs: string[] }> {
  const logs: string[] = [];
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    if (condition) {
      passed++;
      logs.push(`✓ PASS: ${testName}`);
    } else {
      failed++;
      logs.push(`✗ FAIL: ${testName}`);
    }
  }

  logs.push('--- Starting Licensing Service Unit Tests ---');

  // Test 1: UTC SQLite Expiry Timestamp Parsing
  const sqliteTs = '2026-10-17 12:00:00';
  const parsedSqlite = parseExpiryTimestamp(sqliteTs);
  const expectedSqlite = Date.parse('2026-10-17T12:00:00Z');
  assert(parsedSqlite === expectedSqlite, 'SQLite UTC datetime format parsed correctly as UTC');

  const isoTsZ = '2026-10-17T12:00:00Z';
  assert(parseExpiryTimestamp(isoTsZ) === Date.parse(isoTsZ), 'ISO timestamp with Z parsed correctly');

  const isoTsOffset = '2026-10-17T13:00:00+01:00';
  assert(parseExpiryTimestamp(isoTsOffset) === Date.parse(isoTsOffset), 'ISO timestamp with offset parsed correctly');

  assert(parseExpiryTimestamp(null) === null, 'Null timestamp returns null');
  assert(parseExpiryTimestamp('invalid-date') === null, 'Invalid timestamp returns null');

  // Test 2: Device ID generation & persistence
  const deviceId = await LicenseService.getDeviceId();
  assert(Boolean(deviceId && deviceId.includes('TECHDESK')), 'Stable device ID generated with correct prefix');

  const deviceId2 = await LicenseService.getDeviceId();
  assert(deviceId === deviceId2, 'Same device ID retained across multiple calls');

  // Test 3: Unlicensed state on empty storage
  await LicenseService.clearLicense();
  const emptyVerify = await LicenseService.verifyLicense();
  assert(emptyVerify.valid === false, 'Unlicensed application state correctly rejected on verify');

  // Test 4: Rejection of blank / invalid key
  const blankResult = await LicenseService.activateLicense('  ');
  assert(blankResult.valid === false, 'Empty license key rejected');

  const invalidResult = await LicenseService.activateLicense('INVALID-KEY-12345');
  assert(invalidResult.valid === false, 'Invalid license key rejected by worker backend');

  // Test 5: Custom-duration trial expiration check (e.g. 1-hour trial)
  const mockNow = Date.now();
  const customTrialData = {
    deviceId,
    licenseKey: 'CUSTOM-TRIAL-KEY',
    licenseType: 'trial' as const,
    status: 'active',
    activatedAt: new Date(mockNow - 2 * 3600 * 1000).toISOString(),
    expiresAt: new Date(mockNow - 3600 * 1000).toISOString(), // Expired 1 hour ago
    lastVerifiedAt: mockNow - 3 * 3600 * 1000,
  };
  localStorage.setItem('techdesk_web_license_config', JSON.stringify(customTrialData));

  const originalFetch = global.fetch;
  global.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  const customTrialExpiredVerify = await LicenseService.verifyLicense();
  assert(customTrialExpiredVerify.valid === false, 'Custom-duration expired trial correctly rejected');

  // Test 6: Lifetime license offline grace (within 24h grace window, no expiration)
  const lifetimeData = {
    deviceId,
    licenseKey: 'LIFETIME-KEY-TEST',
    licenseType: 'lifetime' as const,
    status: 'active',
    activatedAt: new Date(mockNow).toISOString(),
    expiresAt: null,
    lastVerifiedAt: mockNow - 2 * 3600 * 1000, // 2 hours ago (< 24h grace)
  };
  localStorage.setItem('techdesk_web_license_config', JSON.stringify(lifetimeData));

  const lifetimeVerify = await LicenseService.verifyLicense();
  assert(Boolean(lifetimeVerify.valid), 'Lifetime license valid without expiration');

  // Test 7: Offline grace logic simulation for standard trial
  const standardTrialData = {
    deviceId,
    licenseKey: 'STANDARD-TRIAL-KEY',
    licenseType: 'trial' as const,
    status: 'active',
    activatedAt: new Date(mockNow).toISOString(),
    expiresAt: new Date(mockNow + 72 * 3600 * 1000).toISOString(),
    lastVerifiedAt: mockNow - 10 * 3600 * 1000, // 10 hours ago (< 24h grace)
  };
  localStorage.setItem('techdesk_web_license_config', JSON.stringify(standardTrialData));

  const offlineVerify = await LicenseService.verifyLicense();
  assert(offlineVerify.valid === true && offlineVerify.isOfflineGrace === true, 'Offline grace permitted within 24h window');

  // Test 8: Offline grace expired (>24h)
  const expiredGraceData = {
    ...standardTrialData,
    lastVerifiedAt: mockNow - 25 * 3600 * 1000, // 25 hours ago (> 24h grace)
  };
  localStorage.setItem('techdesk_web_license_config', JSON.stringify(expiredGraceData));

  const graceExpiredVerify = await LicenseService.verifyLicense();
  assert(graceExpiredVerify.valid === false && graceExpiredVerify.isOfflineGraceExpired === true, 'Offline grace expired (>24h) correctly rejected');

  // Test 9: Web clinic in registry MUST NOT bypass explicit Worker rejection ({ valid: false })
  const expiredWebKey = 'EXPIRED-WEB-TRIAL-KEY';
  localStorage.setItem('techdesk_web_clinic_registry', JSON.stringify({
    [expiredWebKey]: { clinicName: 'Cabinet New Land', activatedAt: new Date(mockNow - 8 * 86400000).toISOString() },
  }));
  localStorage.setItem('techdesk_web_license_config', JSON.stringify({
    deviceId,
    licenseKey: expiredWebKey,
    licenseType: 'trial',
    status: 'active',
    activatedAt: new Date(mockNow - 8 * 86400000).toISOString(),
    expiresAt: new Date(mockNow + 86400000).toISOString(),
    lastVerifiedAt: mockNow,
  }));
  global.fetch = async () =>
    new Response(JSON.stringify({ valid: false, status: 'expired', error: 'Essai expiré' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  const webRejectedVerify = await LicenseService.verifyLicense();
  assert(webRejectedVerify.valid === false, 'Registered web clinic does not fall back to offline grace when Worker rejects license');

  // Test 10: Worker returning valid:true with past expiresAt on trial is STILL rejected
  global.fetch = async () =>
    new Response(
      JSON.stringify({
        valid: true,
        licenseType: 'trial',
        status: 'active',
        expiresAt: new Date(mockNow - 60_000).toISOString(),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  const workerStaleValidTrial = await LicenseService.verifyLicense();
  assert(workerStaleValidTrial.valid === false, 'Trial with past expiresAt rejected even if Worker returns valid:true');

  // Test 11: Worker returning valid:true with status:'expired' is STILL rejected
  global.fetch = async () =>
    new Response(
      JSON.stringify({
        valid: true,
        licenseType: 'trial',
        status: 'expired',
        expiresAt: new Date(mockNow + 60_000).toISOString(),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  const workerExpiredStatus = await LicenseService.verifyLicense();
  assert(workerExpiredStatus.valid === false, 'License with status:expired rejected even if Worker returns valid:true');

  // Test 12: Activating a new valid key replaces expired trial cleanly
  global.fetch = async () =>
    new Response(
      JSON.stringify({
        valid: true,
        licenseType: 'lifetime',
        edition: 'MULTI_USER',
        status: 'active',
        expiresAt: null,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  const renewedActivate = await LicenseService.activateLicense('NEW-VALID-LIFETIME-KEY');
  assert(
    renewedActivate.valid === true && renewedActivate.licenseData?.licenseType === 'lifetime',
    'Renewing with a valid key after expired trial succeeds'
  );

  // Clean up
  localStorage.removeItem('techdesk_web_clinic_registry');
  global.fetch = originalFetch;
  await LicenseService.clearLicense();

  logs.push(`--- Test Summary: ${passed} Passed, ${failed} Failed ---`);
  return { success: failed === 0, passed, failed, logs };
}
