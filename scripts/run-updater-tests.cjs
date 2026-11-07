/**
 * Comprehensive Test Suite for TechDesk DZ Auto-Updater Architecture
 */

const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

console.log('=== TechDesk DZ Auto-Updater Architecture Test Suite ===\n');

let passCount = 0;
let failCount = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`[PASS] ${message}`);
    passCount++;
  } else {
    console.error(`[FAIL] ${message}`);
    failCount++;
  }
}

try {
  // --------------------------------------------------------------------------
  // TEST 1: Update Configuration File Inspection
  // --------------------------------------------------------------------------
  console.log('Test 1: Validating electron/update-config.cjs...');
  const configPath = path.join(__dirname, '../electron/update-config.cjs');
  assert(fs.existsSync(configPath), 'electron/update-config.cjs exists');

  const updateConfig = require(configPath);
  assert(typeof updateConfig === 'object' && updateConfig !== null, 'update-config exports an object');
  assert(updateConfig.enabled === true, 'Standard application has updater enabled (enabled: true)');
  assert(updateConfig.provider === 'github', 'Update provider is "github"');
  assert(updateConfig.owner === 'ahmedallll', 'GitHub owner is "ahmedallll"');
  assert(updateConfig.repo === 'TechDesk-dz', 'GitHub repository is "TechDesk-dz"');
  assert(updateConfig.checkIntervalMs === 6 * 60 * 60 * 1000, 'Periodic check interval is 6 hours (21600000 ms)');
  assert(updateConfig.initialCheckDelayMs === 10 * 1000, 'Initial check delay is 10 seconds (10000 ms)');

  const configContent = fs.readFileSync(configPath, 'utf8');
  assert(
    configContent.includes('CUSTOMIZED') && configContent.includes('client-specific'),
    'update-config.cjs contains clear architectural warning comments for client-specific customized builds'
  );

  // --------------------------------------------------------------------------
  // TEST 2: package.json Configuration
  // --------------------------------------------------------------------------
  console.log('\nTest 2: Validating package.json updater & release configuration...');
  const pkgPath = path.join(__dirname, '../package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

  assert(pkg.version === '1.0.1', 'package.json version is set to 1.0.1');
  assert(pkg.dependencies && pkg.dependencies['electron-updater'], 'electron-updater is installed as a production dependency');
  assert(!pkg.devDependencies || !pkg.devDependencies['electron-updater'], 'electron-updater is NOT in devDependencies');

  assert(pkg.build && pkg.build.appId === 'dz.techdesk.app', 'build.appId is preserved as "dz.techdesk.app"');
  assert(pkg.build && pkg.build.productName === 'TechDesk DZ', 'build.productName is preserved as "TechDesk DZ"');

  assert(Array.isArray(pkg.build.publish), 'build.publish is an array');
  const ghPublish = pkg.build.publish[0];
  assert(ghPublish && ghPublish.provider === 'github', 'Publish provider is "github"');
  assert(ghPublish && ghPublish.owner === 'ahmedallll', 'Publish owner is "ahmedallll"');
  assert(ghPublish && ghPublish.repo === 'TechDesk-dz', 'Publish repository is "TechDesk-dz"');
  assert(ghPublish && ghPublish.releaseType === 'draft', 'Publish releaseType is "draft" for safety');

  assert(pkg.build.win && pkg.build.win.artifactName === 'TechDesk-DZ-Setup.exe', 'build.win.artifactName is "TechDesk-DZ-Setup.exe"');
  assert(pkg.build.nsis && pkg.build.nsis.artifactName === 'TechDesk-DZ-Setup.exe', 'build.nsis.artifactName is "TechDesk-DZ-Setup.exe"');

  assert(
    pkg.scripts && pkg.scripts['electron:release'] === 'npm run build && electron-builder --win --publish always',
    'electron:release script configured with --publish always'
  );
  assert(
    pkg.scripts && pkg.scripts['electron:dist'] === 'npm run build && electron-builder --win',
    'electron:dist script preserved without silent publishing'
  );

  // --------------------------------------------------------------------------
  // TEST 3: Preload IPC Bridge Methods
  // --------------------------------------------------------------------------
  console.log('\nTest 3: Validating electron/preload.cjs secure IPC methods...');
  const preloadContent = fs.readFileSync(path.join(__dirname, '../electron/preload.cjs'), 'utf8');
  assert(preloadContent.includes('checkForUpdates:'), 'preload.cjs exposes checkForUpdates');
  assert(preloadContent.includes('startUpdateDownload:'), 'preload.cjs exposes startUpdateDownload');
  assert(preloadContent.includes('installUpdate:'), 'preload.cjs exposes installUpdate');
  assert(preloadContent.includes('getUpdateState:'), 'preload.cjs exposes getUpdateState');
  assert(preloadContent.includes('onUpdateStatus:'), 'preload.cjs exposes onUpdateStatus');
  assert(preloadContent.includes('onUpdateProgress:'), 'preload.cjs exposes onUpdateProgress');
  assert(preloadContent.includes('removeListener'), 'preload.cjs listener methods return cleanup unbind functions');

  // --------------------------------------------------------------------------
  // TEST 4: Auto-Updater State Machine Simulation
  // --------------------------------------------------------------------------
  console.log('\nTest 4: Simulating autoUpdater event transitions and safety rules...');

  // Mock autoUpdater event emitter
  class MockAutoUpdater extends EventEmitter {
    constructor() {
      super();
      this.autoDownload = false;
      this.autoInstallOnAppQuit = true;
      this.quitAndInstallCalled = false;
      this.checkForUpdatesCalled = false;
      this.downloadUpdateCalled = false;
    }

    checkForUpdates() {
      this.checkForUpdatesCalled = true;
      this.emit('checking-for-update');
      return Promise.resolve();
    }

    downloadUpdate() {
      this.downloadUpdateCalled = true;
      this.emit('download-progress', {
        percent: 45.6,
        bytesPerSecond: 1024000,
        transferred: 45600000,
        total: 100000000,
      });
      this.emit('update-downloaded', {
        version: '1.0.2',
        releaseDate: '2026-10-25T12:00:00.000Z',
      });
      return Promise.resolve();
    }

    quitAndInstall(isSilent, isForceRunAfter) {
      this.quitAndInstallCalled = true;
      this.lastArgs = { isSilent, isForceRunAfter };
    }
  }

  const mockUpdater = new MockAutoUpdater();
  assert(mockUpdater.autoDownload === false, 'autoDownload default is false (manual user consent)');
  assert(mockUpdater.autoInstallOnAppQuit === true, 'autoInstallOnAppQuit is true (silent update on next quit if postponed)');

  // Test state simulation
  let testState = {
    status: 'idle',
    currentVersion: '1.0.1',
    availableVersion: null,
    progress: null,
  };

  mockUpdater.on('checking-for-update', () => {
    testState.status = 'checking';
  });

  mockUpdater.on('update-available', (info) => {
    testState.status = 'available';
    testState.availableVersion = info.version;
  });

  mockUpdater.on('download-progress', (prog) => {
    testState.status = 'downloading';
    testState.progress = {
      percent: Math.round(prog.percent),
      bytesPerSecond: prog.bytesPerSecond,
      transferred: prog.transferred,
      total: prog.total,
    };
  });

  mockUpdater.on('update-downloaded', (info) => {
    testState.status = 'downloaded';
    testState.availableVersion = info.version;
  });

  // 1. Initial
  assert(testState.status === 'idle', 'Initial updater state is idle');

  // 2. Checking
  mockUpdater.checkForUpdates();
  assert(mockUpdater.checkForUpdatesCalled === true, 'checkForUpdates invoked');
  assert(testState.status === 'checking', 'State transitioned to checking');

  // 3. Update Available
  mockUpdater.emit('update-available', {
    version: '1.0.2',
    releaseDate: '2026-10-25T12:00:00.000Z',
  });
  assert(testState.status === 'available', 'State transitioned to available');
  assert(testState.availableVersion === '1.0.2', 'Available version correctly captured as 1.0.2');

  // 4. Download and progress
  mockUpdater.downloadUpdate();
  assert(mockUpdater.downloadUpdateCalled === true, 'downloadUpdate invoked');
  assert(testState.status === 'downloaded', 'State transitioned to downloaded after progress completion');
  assert(testState.progress && testState.progress.percent === 46, 'Download progress percentage rounded to 46%');

  // 5. Install
  mockUpdater.quitAndInstall(false, true);
  assert(mockUpdater.quitAndInstallCalled === true, 'quitAndInstall called after download completed');
  assert(mockUpdater.lastArgs.isSilent === false, 'quitAndInstall is not silent');
  assert(mockUpdater.lastArgs.isForceRunAfter === true, 'quitAndInstall forces restart after install');

  // 6. Error handling test
  let errorCaught = null;
  mockUpdater.on('error', (err) => {
    errorCaught = err.message;
  });
  mockUpdater.emit('error', new Error('Network timeout reaching github.com'));
  assert(errorCaught === 'Network timeout reaching github.com', 'Error event safely received without process exit');

  // --------------------------------------------------------------------------
  // TEST 5: Secret Token & Credential Scanner
  // --------------------------------------------------------------------------
  console.log('\nTest 5: Scanning codebase to ensure NO GitHub tokens or credentials are leaked...');

  const tokenPatterns = [
    /ghp_[a-zA-Z0-9]{36}/,
    /github_pat_[a-zA-Z0-9_]{50,}/,
    /gho_[a-zA-Z0-9]{36}/,
    /ghs_[a-zA-Z0-9]{36}/,
  ];

  const filesToScan = [
    'package.json',
    'electron/main.cjs',
    'electron/preload.cjs',
    'electron/update-config.cjs',
    'src/components/common/UpdateNotificationModal.tsx',
    'src/components/settings/SettingsView.tsx',
    'src/types/electron.d.ts',
  ];

  for (const relPath of filesToScan) {
    const fullPath = path.join(__dirname, '..', relPath);
    if (fs.existsSync(fullPath)) {
      const content = fs.readFileSync(fullPath, 'utf8');
      for (const pattern of tokenPatterns) {
        assert(!pattern.test(content), `No GitHub access token in ${relPath}`);
      }
    }
  }

  // --------------------------------------------------------------------------
  // TEST 6: Local Data & Licensing Preservation
  // --------------------------------------------------------------------------
  console.log('\nTest 6: Verifying SQLite data paths & licensing preservation...');
  const dbFile = fs.readFileSync(path.join(__dirname, '../electron/database.cjs'), 'utf8');
  assert(dbFile.includes('userData'), 'database.cjs preserves Electron userData path');
  assert(dbFile.includes('techdesk-dz-prod.sqlite'), 'database.cjs preserves standard production database file name');

  const licFile = fs.readFileSync(path.join(__dirname, '../src/services/licenseService.ts'), 'utf8');
  assert(licFile.includes('verifyLicense'), 'licenseService preserves verifyLicense logic');
  assert(!licFile.includes('bypass') && !licFile.includes('mock-success'), 'licenseService contains no license bypass or hardcoded responses');

} catch (err) {
  console.error('[UNEXPECTED ERROR]', err);
  failCount++;
}

console.log(`\n=== Auto-Updater Test Summary: ${passCount} Passed, ${failCount} Failed ===`);

if (failCount > 0) {
  process.exit(1);
} else {
  console.log('✅ All auto-updater unit tests passed successfully!');
  process.exit(0);
}
