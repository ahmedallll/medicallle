'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const centralConfig = require('../electron/central-config.cjs');
const { prepareCentralConfig } = require('./prepare-central-config.cjs');

console.log('===============================================================');
console.log('   MEDIFLOW DZ — EXPRESS CENTRAL BACKEND CONFIG TEST SUITE     ');
console.log('===============================================================');

delete process.env.MEDIFLOW_CENTRAL_BACKEND_URL;
delete process.env.MEDIFLOW_SUPABASE_URL;
delete process.env.MEDIFLOW_SUPABASE_PUBLISHABLE_KEY;

// 1. Verify no hardcoded api.mediflow.dz in electron/central-config.cjs
const configSource = fs.readFileSync(path.join(__dirname, '../electron/central-config.cjs'), 'utf8');
assert(!configSource.includes('api.mediflow.dz'), 'electron/central-config.cjs must not contain hardcoded api.mediflow.dz');
console.log('   ✔ PASS No hardcoded api.mediflow.dz in electron/central-config.cjs');

// 2. Verify root central-backend-config.json configures the ngrok Express Central Backend
const rootConfigPath = path.join(__dirname, '../central-backend-config.json');
const rootConfig = JSON.parse(fs.readFileSync(rootConfigPath, 'utf8'));
assert.strictEqual(rootConfig.provider, 'express', 'Root central-backend-config.json provider must be express');
assert.strictEqual(
  rootConfig.backendUrl,
  'https://unopened-blast-tackling.ngrok-free.dev/api/central',
  'Root central-backend-config.json must target the configured ngrok Express backend URL'
);
assert.strictEqual('supabaseUrl' in rootConfig, false, 'Root central-backend-config.json must not contain supabaseUrl');
assert.strictEqual('supabasePublishableKey' in rootConfig, false, 'Root central-backend-config.json must not contain supabasePublishableKey');

const devMode = centralConfig.getClinicOperatingMode({
  isPackaged: false,
  getPath: () => os.tmpdir(),
  getAppPath: () => path.join(__dirname, '..'),
});
assert.strictEqual(devMode.mode, 'remote', 'Configured root Express config must resolve to remote mode');
assert.strictEqual(devMode.isRemote, true);
assert.strictEqual(devMode.provider, 'express');
assert.strictEqual(devMode.backendUrl, 'https://unopened-blast-tackling.ngrok-free.dev/api/central');
assert.strictEqual(devMode.backendHostname, 'unopened-blast-tackling.ngrok-free.dev');
assert.strictEqual(devMode.configSource, 'development');
assert.strictEqual(devMode.configError, null);
console.log('   ✔ PASS Root central-backend-config.json resolves cleanly to Express REMOTE MODE');

// 3. Verify valid HTTPS URL in MEDIFLOW_CENTRAL_BACKEND_URL overrides cleanly
process.env.MEDIFLOW_CENTRAL_BACKEND_URL = 'https://central.clinic-example.dz/api/central/';
const remoteMode = centralConfig.getClinicOperatingMode();
assert.strictEqual(remoteMode.mode, 'remote');
assert.strictEqual(remoteMode.isRemote, true);
assert.strictEqual(remoteMode.provider, 'express');
assert.strictEqual(remoteMode.backendUrl, 'https://central.clinic-example.dz/api/central');
assert.strictEqual(remoteMode.configSource, 'environment');
console.log('   ✔ PASS Valid HTTPS backend URL env var resolves to REMOTE CLINIC MODE');

// 4. Verify localhost HTTP is allowed for local central server testing
process.env.MEDIFLOW_CENTRAL_BACKEND_URL = 'http://127.0.0.1:4567/api/central/';
const localServerMode = centralConfig.getClinicOperatingMode();
assert.strictEqual(localServerMode.mode, 'remote');
assert.strictEqual(localServerMode.provider, 'express');
assert.strictEqual(localServerMode.backendUrl, 'http://127.0.0.1:4567/api/central');
console.log('   ✔ PASS Localhost HTTP URL allowed for central server testing');

// 5. Verify non-HTTPS remote domain is rejected with configError
process.env.MEDIFLOW_CENTRAL_BACKEND_URL = 'http://insecure.clinic-example.dz/api/central';
const insecureMode = centralConfig.getClinicOperatingMode();
assert.strictEqual(insecureMode.mode, 'remote');
assert.strictEqual(insecureMode.backendUrl, null);
assert(insecureMode.configError && insecureMode.configError.includes('HTTPS is required'));
console.log('   ✔ PASS Non-HTTPS remote URL rejected with clear error');

delete process.env.MEDIFLOW_CENTRAL_BACKEND_URL;

// 6. Verify prepare-central-config.cjs validation & packaged precedence behavior
const cfgTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-cfg-test-'));
const fakeResourcesDir = path.join(cfgTmpDir, 'resources');
fs.mkdirSync(fakeResourcesDir, { recursive: true });
const origResourcesProp = Object.getOwnPropertyDescriptor(process, 'resourcesPath');

try {
  // 6a. Missing source & env fails clearly
  assert.throws(
    () =>
      prepareCentralConfig({
        outPath: path.join(cfgTmpDir, 'out1.json'),
        sourcePath: path.join(cfgTmpDir, 'missing.json'),
        env: {},
      }),
    /manquante|non configurée/i
  );

  // 6b. Placeholder backendUrl fails clearly
  const placeholderSource = path.join(cfgTmpDir, 'placeholder.json');
  fs.writeFileSync(
    placeholderSource,
    JSON.stringify({ provider: 'express', backendUrl: 'https://YOUR-REAL-BACKEND-DOMAIN/api/central' }),
    'utf8'
  );
  assert.throws(
    () =>
      prepareCentralConfig({
        outPath: path.join(cfgTmpDir, 'out2.json'),
        sourcePath: placeholderSource,
        env: {},
      }),
    /manquante|non configurée/i
  );

  // 6c. Default invocation reads root central-backend-config.json without requiring any env vars
  const prodOut = path.join(fakeResourcesDir, 'central-backend-config.json');
  const genRes = prepareCentralConfig({
    outPath: prodOut,
    env: {},
  });
  assert.strictEqual(genRes.success, true);
  assert.strictEqual(genRes.mode, 'express');
  const writtenProd = JSON.parse(fs.readFileSync(prodOut, 'utf8'));
  assert.strictEqual(writtenProd.provider, 'express');
  assert.strictEqual(
    writtenProd.backendUrl,
    'https://unopened-blast-tackling.ngrok-free.dev/api/central'
  );
  assert.strictEqual(writtenProd.packagedBuild, true);
  assert.strictEqual('supabaseUrl' in writtenProd, false);
  console.log('   ✔ PASS prepare-central-config generates Express production config without Supabase env vars');

  // 6d. Packaged mode WITHOUT config fails closed
  Object.defineProperty(process, 'resourcesPath', {
    configurable: true,
    value: path.join(cfgTmpDir, 'empty-resources'),
  });
  const packagedEmpty = centralConfig.getClinicOperatingMode({
    isPackaged: true,
    getPath: () => path.join(cfgTmpDir, 'empty-userdata'),
    getAppPath: () => path.join(__dirname, '..'),
  });
  assert(packagedEmpty.configError && packagedEmpty.configError.length > 0);
  assert.notStrictEqual(packagedEmpty.mode, 'local');
  console.log('   ✔ PASS Packaged app without Express config fails closed');

  // 6e. Packaged mode WITH generated Express config loads cleanly as 'packaged'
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
  assert.strictEqual(packagedExpress.provider, 'express');
  assert.strictEqual(
    packagedExpress.backendUrl,
    'https://unopened-blast-tackling.ngrok-free.dev/api/central'
  );
  assert.strictEqual(packagedExpress.backendHostname, 'unopened-blast-tackling.ngrok-free.dev');
  assert.strictEqual(packagedExpress.configSource, 'packaged');
  assert.strictEqual(packagedExpress.isExplicitOverride, false);
  assert.strictEqual(packagedExpress.configError, null);
  console.log('   ✔ PASS Packaged app loads Express config from resourcesPath cleanly');

  // 6f. Legacy Supabase-only userData config does NOT break packaged Express config
  const legacySupaUserDataDir = path.join(cfgTmpDir, 'legacy-supa-userdata');
  fs.mkdirSync(legacySupaUserDataDir, { recursive: true });
  fs.writeFileSync(
    path.join(legacySupaUserDataDir, 'central-backend-config.json'),
    JSON.stringify({
      provider: 'supabase',
      supabaseUrl: 'https://old-project.supabase.co',
      supabasePublishableKey: 'sb_publishable_old_key',
    }),
    'utf8'
  );
  const upgradedMode = centralConfig.getClinicOperatingMode({
    isPackaged: true,
    getPath: () => legacySupaUserDataDir,
    getAppPath: () => path.join(__dirname, '..'),
  });
  assert.strictEqual(upgradedMode.configError, null);
  assert.strictEqual(upgradedMode.provider, 'express');
  assert.strictEqual(upgradedMode.configSource, 'packaged');
  assert.strictEqual(
    upgradedMode.backendUrl,
    'https://unopened-blast-tackling.ngrok-free.dev/api/central'
  );
  console.log('   ✔ PASS Legacy Supabase userData config cleanly defers to packaged Express config');

  // 6g. Conflicting unmarked Express userData config fails closed
  const conflictUserDataDir = path.join(cfgTmpDir, 'conflict-userdata');
  fs.mkdirSync(conflictUserDataDir, { recursive: true });
  fs.writeFileSync(
    path.join(conflictUserDataDir, 'central-backend-config.json'),
    JSON.stringify({
      provider: 'express',
      backendUrl: 'https://other-clinic-server.example.dz/api/central',
    }),
    'utf8'
  );
  const conflictMode = centralConfig.getClinicOperatingMode({
    isPackaged: true,
    getPath: () => conflictUserDataDir,
    getAppPath: () => path.join(__dirname, '..'),
  });
  assert.strictEqual(conflictMode.backendUrl, null);
  assert.strictEqual(conflictMode.configSource, 'conflict');
  assert(
    conflictMode.configError &&
      conflictMode.configError.includes('unopened-blast-tackling.ngrok-free.dev') &&
      conflictMode.configError.includes('other-clinic-server.example.dz')
  );
  console.log('   ✔ PASS Conflicting unmarked userData Express URL fails closed with clear error');

  // 6h. Explicit MediFlow writeUserCentralConfig override takes precedence safely
  const overrideUserDataDir = path.join(cfgTmpDir, 'override-userdata');
  const mockOverrideApp = {
    isPackaged: true,
    getPath: () => overrideUserDataDir,
    getAppPath: () => path.join(__dirname, '..'),
  };
  const writeOverrideRes = centralConfig.writeUserCentralConfig(mockOverrideApp, {
    backendUrl: 'https://custom-clinic-server.dz/api/central/',
  });
  assert.strictEqual(writeOverrideRes.userOverride, true);
  assert.strictEqual(writeOverrideRes.overrideAuthorizedBy, 'mediflow-dz');
  const overrideMode = centralConfig.getClinicOperatingMode(mockOverrideApp);
  assert.strictEqual(overrideMode.configError, null);
  assert.strictEqual(overrideMode.mode, 'remote');
  assert.strictEqual(overrideMode.provider, 'express');
  assert.strictEqual(overrideMode.backendUrl, 'https://custom-clinic-server.dz/api/central');
  assert.strictEqual(overrideMode.configSource, 'user_override');
  assert.strictEqual(overrideMode.isExplicitOverride, true);
  console.log('   ✔ PASS Explicit MediFlow writeUserCentralConfig override takes precedence safely');

  // 6i. Explicit --offline flag produces intentionalLocalBuild that packaged mode honors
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
  console.log('   ✔ PASS Packaged --offline build honors intentional local mode');
} finally {
  delete process.env.MEDIFLOW_CENTRAL_BACKEND_URL;
  if (origResourcesProp) {
    Object.defineProperty(process, 'resourcesPath', origResourcesProp);
  }
  fs.rmSync(cfgTmpDir, { recursive: true, force: true });
}

console.log('===============================================================');
console.log('   ALL EXPRESS CENTRAL CONFIG TESTS PASSED!                    ');
console.log('===============================================================');
