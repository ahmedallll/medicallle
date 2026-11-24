'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const centralConfig = require('../electron/central-config.cjs');
const { prepareCentralConfig } = require('./prepare-central-config.cjs');

console.log('===============================================================');
console.log('   MEDIFLOW DZ — CENTRAL BACKEND CONFIGURATION TEST SUITE      ');
console.log('===============================================================');

delete process.env.MEDIFLOW_CENTRAL_BACKEND_URL;
delete process.env.USE_REMOTE_BACKEND;

// 1. Verify no hardcoded api.mediflow.dz or Supabase dependency in electron/central-config.cjs
const configSource = fs.readFileSync(path.join(__dirname, '../electron/central-config.cjs'), 'utf8');
assert(!configSource.includes('api.mediflow.dz'), 'electron/central-config.cjs must not contain hardcoded api.mediflow.dz');
console.log('   ✔ PASS No hardcoded api.mediflow.dz in electron/central-config.cjs');

// 2. Verify default template central-backend-config.json results in LOCAL mode (not throwing ENOTFOUND)
const defaultMode = centralConfig.getClinicOperatingMode({
  getPath: () => os.tmpdir(),
  getAppPath: () => path.join(__dirname, '..'),
});
assert.strictEqual(defaultMode.mode, 'local', 'Default unconfigured template must resolve to LOCAL mode');
assert.strictEqual(defaultMode.isRemote, false, 'Default unconfigured template must have isRemote === false');
assert.strictEqual(defaultMode.provider, 'local');
assert.strictEqual(defaultMode.backendUrl, null, 'Default unconfigured template must have backendUrl === null');
assert.strictEqual(defaultMode.configError, null);
console.log('   ✔ PASS Default template resolves cleanly to LOCAL MODE without fake domain');

// 3. Verify valid HTTPS URL in MEDIFLOW_CENTRAL_BACKEND_URL resolves to REMOTE Express mode
process.env.MEDIFLOW_CENTRAL_BACKEND_URL = 'https://central.clinic-example.dz/api/central/';
const remoteMode = centralConfig.getClinicOperatingMode();
assert.strictEqual(remoteMode.mode, 'remote', 'Configured HTTPS URL must resolve to REMOTE mode');
assert.strictEqual(remoteMode.isRemote, true, 'Configured HTTPS URL must have isRemote === true');
assert.strictEqual(remoteMode.provider, 'express');
assert.strictEqual(remoteMode.backendUrl, 'https://central.clinic-example.dz/api/central', 'Trailing slash must be normalized');
assert.strictEqual(remoteMode.backendHostname, 'central.clinic-example.dz');
assert.strictEqual(remoteMode.configSource, 'environment');
console.log('   ✔ PASS Valid HTTPS backend URL resolves to REMOTE CLINIC MODE (express)');

// 4. Verify localhost HTTP is allowed for local central server testing
process.env.MEDIFLOW_CENTRAL_BACKEND_URL = 'http://127.0.0.1:4567/api/central/';
const localServerMode = centralConfig.getClinicOperatingMode();
assert.strictEqual(localServerMode.mode, 'remote', 'Localhost HTTP central server must resolve to REMOTE mode');
assert.strictEqual(localServerMode.provider, 'express');
assert.strictEqual(localServerMode.backendUrl, 'http://127.0.0.1:4567/api/central', 'Localhost HTTP URL normalized');
console.log('   ✔ PASS Localhost HTTP URL allowed for central server testing');

// 5. Verify non-HTTPS remote domain is rejected with configError
process.env.MEDIFLOW_CENTRAL_BACKEND_URL = 'http://insecure.clinic-example.dz/api/central';
const insecureMode = centralConfig.getClinicOperatingMode();
assert.strictEqual(insecureMode.mode, 'remote', 'Invalid remote URL stays in remote mode to fail closed');
assert.strictEqual(insecureMode.backendUrl, null, 'Insecure remote URL must not return a backendUrl');
assert(insecureMode.configError && insecureMode.configError.includes('HTTPS'), 'Must report HTTPS requirement');
console.log('   ✔ PASS Non-HTTPS remote URL rejected with clear error');

delete process.env.MEDIFLOW_CENTRAL_BACKEND_URL;

// 6. Verify prepare-central-config.cjs validation & packaged local/remote modes
const cfgTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-cfg-test-'));
const fakeResourcesDir = path.join(cfgTmpDir, 'resources');
fs.mkdirSync(fakeResourcesDir, { recursive: true });
const origResourcesProp = Object.getOwnPropertyDescriptor(process, 'resourcesPath');

try {
  // 6a. Empty env writes intentional local config
  const outLocal1 = path.join(cfgTmpDir, 'out-local1.json');
  const localRes1 = prepareCentralConfig({ outPath: outLocal1, env: {} });
  assert.strictEqual(localRes1.success, true);
  assert.strictEqual(localRes1.mode, 'local');
  const localWritten = JSON.parse(fs.readFileSync(outLocal1, 'utf8'));
  assert.strictEqual(localWritten.provider, 'local');
  assert.strictEqual(localWritten.intentionalLocalBuild, true);

  // 6b. Placeholder backendUrl writes intentional local config cleanly
  const outLocal2 = path.join(cfgTmpDir, 'out-local2.json');
  const localRes2 = prepareCentralConfig({
    outPath: outLocal2,
    env: { MEDIFLOW_CENTRAL_BACKEND_URL: 'https://YOUR-REAL-BACKEND-DOMAIN/api/central' },
  });
  assert.strictEqual(localRes2.success, true);
  assert.strictEqual(localRes2.mode, 'local');

  // 6c. Invalid non-HTTPS or non-/api/central env URL throws
  assert.throws(
    () =>
      prepareCentralConfig({
        outPath: path.join(cfgTmpDir, 'out-invalid.json'),
        env: { MEDIFLOW_CENTRAL_BACKEND_URL: 'https://central.clinic.dz/wrong-path' },
      }),
    /\/api\/central/i
  );

  // 6d. Valid Express URL generates production central-backend-config.json
  const prodOut = path.join(fakeResourcesDir, 'central-backend-config.json');
  const genRes = prepareCentralConfig({
    outPath: prodOut,
    env: {
      MEDIFLOW_CENTRAL_BACKEND_URL: 'https://central.clinic-prod.dz/api/central/',
    },
  });
  assert.strictEqual(genRes.success, true);
  assert.strictEqual(genRes.mode, 'express');
  const writtenProd = JSON.parse(fs.readFileSync(prodOut, 'utf8'));
  assert.strictEqual(writtenProd.provider, 'express');
  assert.strictEqual(writtenProd.mode, 'remote');
  assert.strictEqual(writtenProd.backendUrl, 'https://central.clinic-prod.dz/api/central');
  console.log('   ✔ PASS prepare-central-config validates and generates Express remote config');

  // 6e. Packaged mode WITHOUT remote config defaults cleanly to LOCAL MODE (SQLite standalone)
  Object.defineProperty(process, 'resourcesPath', {
    configurable: true,
    value: path.join(cfgTmpDir, 'empty-resources'),
  });
  const packagedEmpty = centralConfig.getClinicOperatingMode({
    isPackaged: true,
    getPath: () => path.join(cfgTmpDir, 'empty-userdata'),
    getAppPath: () => path.join(__dirname, '..'),
  });
  assert.strictEqual(packagedEmpty.mode, 'local', 'Packaged app without remote config must default cleanly to LOCAL MODE');
  assert.strictEqual(packagedEmpty.isRemote, false);
  assert.strictEqual(packagedEmpty.provider, 'local');
  assert.strictEqual(packagedEmpty.configError, null);
  console.log('   ✔ PASS Packaged app without remote config defaults cleanly to LOCAL MODE');

  // 6f. Valid Supabase config resolves to remote Supabase mode
  const supaUserData = path.join(cfgTmpDir, 'supa-userdata');
  fs.mkdirSync(supaUserData, { recursive: true });
  const mockSupaApp = {
    isPackaged: true,
    getPath: () => supaUserData,
    getAppPath: () => path.join(__dirname, '..'),
  };
  centralConfig.writeUserSupabaseConfig(mockSupaApp, {
    supabaseUrl: 'https://validproj.supabase.co',
    supabasePublishableKey: 'sb_publishable_testkey',
  });
  const supaMode = centralConfig.getClinicOperatingMode(mockSupaApp);
  assert.strictEqual(supaMode.mode, 'remote');
  assert.strictEqual(supaMode.isRemote, true);
  assert.strictEqual(supaMode.provider, 'supabase');
  assert.strictEqual(supaMode.supabaseUrl, 'https://validproj.supabase.co');
  assert.strictEqual(supaMode.configError, null);
  console.log('   ✔ PASS Valid Supabase configuration resolves to REMOTE SUPABASE MODE');

  // 6f2. Forbidden service-role key is rejected
  assert.throws(() => {
    centralConfig.normalizeSupabaseConfig('https://validproj.supabase.co', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig');
  }, /strictement interdite/i);
  console.log('   ✔ PASS Forbidden service-role secret key rejected strictly');

  // 6g. Packaged mode WITH generated Express config enters remote express mode as 'packaged'
  Object.defineProperty(process, 'resourcesPath', {
    configurable: true,
    value: fakeResourcesDir,
  });
  const emptyUserDataDir = path.join(cfgTmpDir, 'empty-userdata');
  const packagedExpress = centralConfig.getClinicOperatingMode({
    isPackaged: true,
    getPath: () => emptyUserDataDir,
    getAppPath: () => path.join(__dirname, '..'),
  });
  assert.strictEqual(packagedExpress.mode, 'remote');
  assert.strictEqual(packagedExpress.isRemote, true);
  assert.strictEqual(packagedExpress.provider, 'express');
  assert.strictEqual(packagedExpress.backendUrl, 'https://central.clinic-prod.dz/api/central');
  assert.strictEqual(packagedExpress.backendHostname, 'central.clinic-prod.dz');
  assert.strictEqual(packagedExpress.configSource, 'packaged');
  assert.strictEqual(packagedExpress.isExplicitOverride, false);
  assert.strictEqual(packagedExpress.configError, null);
  console.log('   ✔ PASS Packaged app loads Express central config from resourcesPath cleanly');

  // 6h. Unmarked userData config with DIFFERENT Express URL must fail closed with clear conflict error
  const conflictUserDataDir = path.join(cfgTmpDir, 'conflict-userdata');
  fs.mkdirSync(conflictUserDataDir, { recursive: true });
  fs.writeFileSync(
    path.join(conflictUserDataDir, 'central-backend-config.json'),
    JSON.stringify({
      provider: 'express',
      backendUrl: 'https://stale-old-central.dz/api/central',
      configuredAt: '2026-01-01T00:00:00.000Z',
    }),
    'utf8'
  );
  const conflictMode = centralConfig.getClinicOperatingMode({
    isPackaged: true,
    getPath: () => conflictUserDataDir,
    getAppPath: () => path.join(__dirname, '..'),
  });
  assert.strictEqual(conflictMode.backendUrl, null, 'Conflicting unmarked userData must NOT pick a backend URL silently');
  assert.strictEqual(conflictMode.configSource, 'conflict');
  assert.strictEqual(conflictMode.isExplicitOverride, false);
  assert(
    conflictMode.configError &&
      conflictMode.configError.includes('central.clinic-prod.dz') &&
      conflictMode.configError.includes('stale-old-central.dz'),
    'Conflict error must clearly report both conflicting hostnames'
  );
  console.log('   ✔ PASS Conflicting unmarked userData vs packaged Express URL fails closed with clear error');

  // 6i. Explicit authorized user override written by writeUserExpressConfig overrides packaged config cleanly
  const overrideUserDataDir = path.join(cfgTmpDir, 'override-userdata');
  const mockOverrideApp = {
    isPackaged: true,
    getPath: () => overrideUserDataDir,
    getAppPath: () => path.join(__dirname, '..'),
  };
  const writeOverrideRes = centralConfig.writeUserExpressConfig(mockOverrideApp, {
    backendUrl: 'https://central.clinic-migrated.dz/api/central/',
  });
  assert.strictEqual(writeOverrideRes.userOverride, true);
  assert.strictEqual(writeOverrideRes.overrideAuthorizedBy, 'mediflow-dz');
  const overrideFileJson = JSON.parse(fs.readFileSync(writeOverrideRes.configPath, 'utf8'));
  assert.strictEqual(overrideFileJson.userOverride, true);
  assert.strictEqual(overrideFileJson.overrideAuthorizedBy, 'mediflow-dz');
  assert.strictEqual(overrideFileJson.provider, 'express');

  const overrideMode = centralConfig.getClinicOperatingMode(mockOverrideApp);
  assert.strictEqual(overrideMode.configError, null);
  assert.strictEqual(overrideMode.mode, 'remote');
  assert.strictEqual(overrideMode.provider, 'express');
  assert.strictEqual(overrideMode.backendUrl, 'https://central.clinic-migrated.dz/api/central');
  assert.strictEqual(overrideMode.backendHostname, 'central.clinic-migrated.dz');
  assert.strictEqual(overrideMode.configSource, 'user_override');
  assert.strictEqual(overrideMode.isExplicitOverride, true);
  console.log('   ✔ PASS Explicit MediFlow writeUserExpressConfig override takes precedence safely');

  // 6j. Safe diagnostics expose provider/hostname/source/override cleanly
  const safeDiag = centralConfig.getSafeConfigDiagnostics(mockOverrideApp);
  assert.strictEqual(safeDiag.provider, 'express');
  assert.strictEqual(safeDiag.backendHostname, 'central.clinic-migrated.dz');
  assert.strictEqual(safeDiag.configSource, 'user_override');
  assert.strictEqual(safeDiag.isExplicitOverride, true);
  console.log('   ✔ PASS Safe config diagnostics expose Express provider, hostname, and source');

  // 6k. Explicit --offline flag produces intentionalLocalBuild that packaged mode honors
  prepareCentralConfig({
    offline: true,
    outPath: prodOut,
  });
  const packagedOffline = centralConfig.getClinicOperatingMode({
    isPackaged: true,
    getPath: () => emptyUserDataDir,
    getAppPath: () => path.join(__dirname, '..'),
  });
  assert.strictEqual(packagedOffline.mode, 'local');
  assert.strictEqual(packagedOffline.isRemote, false);
  assert.strictEqual(packagedOffline.provider, 'local');
  assert.strictEqual(packagedOffline.configSource, 'packaged');
  assert.strictEqual(packagedOffline.configError, null);

  const offlineMigrated = centralConfig.getClinicOperatingMode(mockOverrideApp);
  assert.strictEqual(offlineMigrated.mode, 'remote');
  assert.strictEqual(offlineMigrated.provider, 'express');
  assert.strictEqual(offlineMigrated.configSource, 'user_override');
  assert.strictEqual(offlineMigrated.isExplicitOverride, true);
  console.log('   ✔ PASS Packaged --offline build honors intentional local mode & migration overrides');
} finally {
  delete process.env.MEDIFLOW_CENTRAL_BACKEND_URL;
  delete process.env.USE_REMOTE_BACKEND;
  if (origResourcesProp) {
    Object.defineProperty(process, 'resourcesPath', origResourcesProp);
  }
  fs.rmSync(cfgTmpDir, { recursive: true, force: true });
}

console.log('===============================================================');
console.log('   ALL CENTRAL CONFIG TESTS PASSED!                            ');
console.log('===============================================================');
