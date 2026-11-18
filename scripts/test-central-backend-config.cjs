'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const centralConfig = require('../electron/central-config.cjs');

console.log('===============================================================');
console.log('   MEDIFLOW DZ — CENTRAL BACKEND CONFIGURATION TEST SUITE      ');
console.log('===============================================================');

delete process.env.MEDIFLOW_CENTRAL_BACKEND_URL;

// 1. Verify no hardcoded api.mediflow.dz in electron/central-config.cjs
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
assert.strictEqual(defaultMode.backendUrl, null, 'Default unconfigured template must have backendUrl === null');
console.log('   ✔ PASS Default template resolves cleanly to LOCAL MODE without fake domain');

// 3. Verify valid HTTPS URL in MEDIFLOW_CENTRAL_BACKEND_URL resolves to REMOTE mode
process.env.MEDIFLOW_CENTRAL_BACKEND_URL = 'https://central.clinic-example.dz/api/central/';
const remoteMode = centralConfig.getClinicOperatingMode();
assert.strictEqual(remoteMode.mode, 'remote', 'Configured HTTPS URL must resolve to REMOTE mode');
assert.strictEqual(remoteMode.isRemote, true, 'Configured HTTPS URL must have isRemote === true');
assert.strictEqual(remoteMode.backendUrl, 'https://central.clinic-example.dz/api/central', 'Trailing slash must be normalized');
console.log('   ✔ PASS Valid HTTPS backend URL resolves to REMOTE CLINIC MODE');

// 4. Verify localhost HTTP is allowed for local central server testing
process.env.MEDIFLOW_CENTRAL_BACKEND_URL = 'http://127.0.0.1:4567/api/central/';
const localServerMode = centralConfig.getClinicOperatingMode();
assert.strictEqual(localServerMode.mode, 'remote', 'Localhost HTTP central server must resolve to REMOTE mode');
assert.strictEqual(localServerMode.backendUrl, 'http://127.0.0.1:4567/api/central', 'Localhost HTTP URL normalized');
console.log('   ✔ PASS Localhost HTTP URL allowed for central server testing');

// 5. Verify non-HTTPS remote domain is rejected with configError
process.env.MEDIFLOW_CENTRAL_BACKEND_URL = 'http://insecure.clinic-example.dz/api/central';
const insecureMode = centralConfig.getClinicOperatingMode();
assert.strictEqual(insecureMode.mode, 'remote', 'Invalid remote URL stays in remote mode to fail closed');
assert.strictEqual(insecureMode.backendUrl, null, 'Insecure remote URL must not return a backendUrl');
assert(insecureMode.configError && insecureMode.configError.includes('HTTPS is required'), 'Must report HTTPS requirement');
console.log('   ✔ PASS Non-HTTPS remote URL rejected with clear error');

delete process.env.MEDIFLOW_CENTRAL_BACKEND_URL;

// 6. Verify prepare-supabase-config.cjs validation & packaged fail-closed behavior
const { prepareSupabaseConfig } = require('./prepare-supabase-config.cjs');
const cfgTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-cfg-test-'));
const fakeResourcesDir = path.join(cfgTmpDir, 'resources');
fs.mkdirSync(fakeResourcesDir, { recursive: true });
const origResourcesProp = Object.getOwnPropertyDescriptor(process, 'resourcesPath');

try {
  // 6a. Missing env vars must fail
  assert.throws(
    () =>
      prepareSupabaseConfig({
        outPath: path.join(cfgTmpDir, 'out1.json'),
        env: {},
      }),
    /manquantes|MEDIFLOW_SUPABASE_URL/i
  );

  // 6b. Placeholder values must fail
  assert.throws(
    () =>
      prepareSupabaseConfig({
        outPath: path.join(cfgTmpDir, 'out2.json'),
        env: {
          MEDIFLOW_SUPABASE_URL: 'https://your-project-ref.supabase.co',
          MEDIFLOW_SUPABASE_PUBLISHABLE_KEY: 'your_supabase_publishable_key',
        },
      }),
    /non configurée|manquante/i
  );

  // 6c. Secret key must fail
  assert.throws(
    () =>
      prepareSupabaseConfig({
        outPath: path.join(cfgTmpDir, 'out3.json'),
        env: {
          MEDIFLOW_SUPABASE_URL: 'https://clinic-prod.supabase.co',
          MEDIFLOW_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_forbidden_key',
        },
      }),
    /secrète|interdite/i
  );

  // 6d. Valid env generates production central-backend-config.json without secrets
  const prodOut = path.join(fakeResourcesDir, 'central-backend-config.json');
  const genRes = prepareSupabaseConfig({
    outPath: prodOut,
    env: {
      MEDIFLOW_SUPABASE_URL: 'https://clinic-prod.supabase.co/',
      MEDIFLOW_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_prod_public_key_123',
    },
  });
  assert.strictEqual(genRes.success, true);
  assert.strictEqual(genRes.mode, 'supabase');
  const writtenProd = JSON.parse(fs.readFileSync(prodOut, 'utf8'));
  assert.strictEqual(writtenProd.provider, 'supabase');
  assert.strictEqual(writtenProd.supabaseUrl, 'https://clinic-prod.supabase.co');
  assert.strictEqual(writtenProd.supabasePublishableKey, 'sb_publishable_prod_public_key_123');
  console.log('   ✔ PASS prepare-supabase-config validates and generates production Supabase config');

  // 6e. Packaged mode WITHOUT valid config fails closed (does not silently fall back to local SQLite)
  Object.defineProperty(process, 'resourcesPath', {
    configurable: true,
    value: path.join(cfgTmpDir, 'empty-resources'),
  });
  const packagedEmpty = centralConfig.getClinicOperatingMode({
    isPackaged: true,
    getPath: () => path.join(cfgTmpDir, 'empty-userdata'),
    getAppPath: () => path.join(__dirname, '..'),
  });
  assert(packagedEmpty.configError && packagedEmpty.configError.length > 0, 'Packaged app without config must fail closed');
  assert.notStrictEqual(packagedEmpty.mode, 'local', 'Packaged app without config must NOT silently enter local SQLite mode');
  console.log('   ✔ PASS Packaged app without production Supabase config fails closed');

  // 6f. Packaged mode WITH generated Supabase config enters remote supabase mode as 'packaged'
  Object.defineProperty(process, 'resourcesPath', {
    configurable: true,
    value: fakeResourcesDir,
  });
  const emptyUserDataDir = path.join(cfgTmpDir, 'empty-userdata');
  const packagedSupa = centralConfig.getClinicOperatingMode({
    isPackaged: true,
    getPath: () => emptyUserDataDir,
    getAppPath: () => path.join(__dirname, '..'),
  });
  assert.strictEqual(packagedSupa.mode, 'remote');
  assert.strictEqual(packagedSupa.provider, 'supabase');
  assert.strictEqual(packagedSupa.supabaseUrl, 'https://clinic-prod.supabase.co');
  assert.strictEqual(packagedSupa.supabaseHostname, 'clinic-prod.supabase.co');
  assert.strictEqual(packagedSupa.configSource, 'packaged');
  assert.strictEqual(packagedSupa.isExplicitOverride, false);
  assert.strictEqual(packagedSupa.configError, null);
  console.log('   ✔ PASS Packaged app loads production Supabase config from resourcesPath cleanly');

  // 6g. Unmarked old userData config with DIFFERENT Supabase URL must NOT silently override packaged config (must return clear conflict error)
  const conflictUserDataDir = path.join(cfgTmpDir, 'conflict-userdata');
  fs.mkdirSync(conflictUserDataDir, { recursive: true });
  fs.writeFileSync(
    path.join(conflictUserDataDir, 'central-backend-config.json'),
    JSON.stringify({
      provider: 'supabase',
      supabaseUrl: 'https://stale-old-project.supabase.co',
      supabasePublishableKey: 'sb_publishable_old_key_999',
      configuredAt: '2026-01-01T00:00:00.000Z',
    }),
    'utf8'
  );
  const conflictMode = centralConfig.getClinicOperatingMode({
    isPackaged: true,
    getPath: () => conflictUserDataDir,
    getAppPath: () => path.join(__dirname, '..'),
  });
  assert.strictEqual(conflictMode.supabaseUrl, null, 'Conflicting unmarked userData must NOT pick a Supabase URL silently');
  assert.strictEqual(conflictMode.backendUrl, null);
  assert.strictEqual(conflictMode.configSource, 'conflict');
  assert.strictEqual(conflictMode.isExplicitOverride, false);
  assert(
    conflictMode.configError &&
      conflictMode.configError.includes('clinic-prod.supabase.co') &&
      conflictMode.configError.includes('stale-old-project.supabase.co'),
    'Conflict error must clearly report both conflicting hostnames'
  );
  console.log('   ✔ PASS Conflicting unmarked userData vs packaged URL fails closed with clear error');

  // 6h. Unmarked userData config with SAME Supabase URL uses packaged config cleanly
  const sameUrlUserDataDir = path.join(cfgTmpDir, 'same-url-userdata');
  fs.mkdirSync(sameUrlUserDataDir, { recursive: true });
  fs.writeFileSync(
    path.join(sameUrlUserDataDir, 'central-backend-config.json'),
    JSON.stringify({
      provider: 'supabase',
      supabaseUrl: 'https://clinic-prod.supabase.co',
      supabasePublishableKey: 'sb_publishable_older_key_same_proj',
    }),
    'utf8'
  );
  const sameUrlMode = centralConfig.getClinicOperatingMode({
    isPackaged: true,
    getPath: () => sameUrlUserDataDir,
    getAppPath: () => path.join(__dirname, '..'),
  });
  assert.strictEqual(sameUrlMode.configError, null);
  assert.strictEqual(sameUrlMode.configSource, 'packaged');
  assert.strictEqual(sameUrlMode.isExplicitOverride, false);
  assert.strictEqual(sameUrlMode.supabasePublishableKey, 'sb_publishable_prod_public_key_123');
  console.log('   ✔ PASS Matching unmarked userData defers to packaged config as authoritative');

  // 6i. Explicit authorized user override written by writeUserSupabaseConfig overrides packaged config cleanly
  const overrideUserDataDir = path.join(cfgTmpDir, 'override-userdata');
  const mockOverrideApp = {
    isPackaged: true,
    getPath: () => overrideUserDataDir,
    getAppPath: () => path.join(__dirname, '..'),
  };
  const writeOverrideRes = centralConfig.writeUserSupabaseConfig(mockOverrideApp, {
    supabaseUrl: 'https://clinic-migrated.supabase.co/',
    supabasePublishableKey: 'sb_publishable_migrated_key_456',
  });
  assert.strictEqual(writeOverrideRes.userOverride, true);
  assert.strictEqual(writeOverrideRes.overrideAuthorizedBy, 'mediflow-dz');
  const overrideFileJson = JSON.parse(fs.readFileSync(writeOverrideRes.configPath, 'utf8'));
  assert.strictEqual(overrideFileJson.userOverride, true);
  assert.strictEqual(overrideFileJson.overrideAuthorizedBy, 'mediflow-dz');
  assert(typeof overrideFileJson.overrideReason === 'string' && overrideFileJson.overrideReason.length > 0);
  const overrideMode = centralConfig.getClinicOperatingMode(mockOverrideApp);
  assert.strictEqual(overrideMode.configError, null);
  assert.strictEqual(overrideMode.mode, 'remote');
  assert.strictEqual(overrideMode.provider, 'supabase');
  assert.strictEqual(overrideMode.supabaseUrl, 'https://clinic-migrated.supabase.co');
  assert.strictEqual(overrideMode.supabaseHostname, 'clinic-migrated.supabase.co');
  assert.strictEqual(overrideMode.configSource, 'user_override');
  assert.strictEqual(overrideMode.isExplicitOverride, true);
  console.log('   ✔ PASS Explicit MediFlow writeUserSupabaseConfig override takes precedence safely');

  // 6j. Safe diagnostics expose provider/hostname/source/override without any key material
  const safeDiag = centralConfig.getSafeConfigDiagnostics(mockOverrideApp);
  assert.strictEqual(safeDiag.provider, 'supabase');
  assert.strictEqual(safeDiag.supabaseHostname, 'clinic-migrated.supabase.co');
  assert.strictEqual(safeDiag.configSource, 'user_override');
  assert.strictEqual(safeDiag.isExplicitOverride, true);
  assert.strictEqual('supabasePublishableKey' in safeDiag, false, 'Diagnostics must never expose publishable key');
  assert.strictEqual(
    JSON.stringify(safeDiag).includes('sb_publishable_'),
    false,
    'Serialized diagnostics must never include key values'
  );
  console.log('   ✔ PASS Safe config diagnostics omit keys while exposing provider, hostname, and source');

  // 6k. Environment variable source reports 'environment' cleanly
  process.env.MEDIFLOW_SUPABASE_URL = 'https://env-override.supabase.co';
  process.env.MEDIFLOW_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_env_test_key';
  const envDiag = centralConfig.getSafeConfigDiagnostics(mockOverrideApp);
  assert.strictEqual(envDiag.provider, 'supabase');
  assert.strictEqual(envDiag.supabaseHostname, 'env-override.supabase.co');
  assert.strictEqual(envDiag.configSource, 'environment');
  assert.strictEqual(envDiag.isExplicitOverride, false);
  delete process.env.MEDIFLOW_SUPABASE_URL;
  delete process.env.MEDIFLOW_SUPABASE_PUBLISHABLE_KEY;
  console.log('   ✔ PASS Environment Supabase override reports configSource=environment');

  // 6l. Explicit --offline flag produces intentionalLocalBuild that packaged mode honors
  //     (and still supports explicit user migration override while rejecting unmarked remote userData)
  prepareSupabaseConfig({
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
  assert.strictEqual(offlineMigrated.provider, 'supabase');
  assert.strictEqual(offlineMigrated.configSource, 'user_override');
  assert.strictEqual(offlineMigrated.isExplicitOverride, true);

  const offlineConflict = centralConfig.getClinicOperatingMode({
    isPackaged: true,
    getPath: () => conflictUserDataDir,
    getAppPath: () => path.join(__dirname, '..'),
  });
  assert.strictEqual(offlineConflict.configSource, 'conflict');
  assert(offlineConflict.configError && offlineConflict.configError.length > 0);
  console.log('   ✔ PASS Packaged --offline build honors intentional local mode & migration overrides');
} finally {
  delete process.env.MEDIFLOW_SUPABASE_URL;
  delete process.env.MEDIFLOW_SUPABASE_PUBLISHABLE_KEY;
  if (origResourcesProp) {
    Object.defineProperty(process, 'resourcesPath', origResourcesProp);
  }
  fs.rmSync(cfgTmpDir, { recursive: true, force: true });
}

console.log('===============================================================');
console.log('   ALL CENTRAL CONFIG TESTS PASSED!                            ');
console.log('===============================================================');

