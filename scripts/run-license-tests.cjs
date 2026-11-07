/**
 * TechDesk DZ — Standalone Pure Node License Test Runner
 */

const fs = require('fs');

if (typeof global.window === 'undefined') {
  const store = {};
  global.localStorage = {
    getItem: (key) => store[key] || null,
    setItem: (key, val) => { store[key] = String(val); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); },
  };
  global.window = {};
}

async function run() {
  console.log('⚡ Running TechDesk DZ License Service Unit Tests...');
  const { runLicenseServiceTests } = await import('../src/tests/licenseService.test.ts');
  const result = await runLicenseServiceTests();

  result.logs.forEach((log) => console.log(log));

  if (!result.success) {
    console.error(`❌ License unit tests failed! ${result.failed} failed assertions.`);
    process.exit(1);
  } else {
    console.log(`✅ All ${result.passed} license unit tests passed successfully!`);
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('Error running license unit tests:', err);
  process.exit(1);
});
