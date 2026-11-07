/**
 * TechDesk DZ — Standalone Pure Node Shortcut Test Runner
 */

// Lightweight DOM Mocks for Node execution
if (typeof global.window === 'undefined') {
  global.window = {
    addEventListener: () => {},
    removeEventListener: () => {},
    getSelection: () => ({ toString: () => '' }),
  };
  global.document = {
    createElement: (tag) => ({
      tagName: tag.toUpperCase(),
      type: 'text',
      isContentEditable: false,
    }),
  };
  global.HTMLElement = class HTMLElement {};
  global.EventTarget = class EventTarget {};
  global.KeyboardEvent = class KeyboardEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.key = init.key || '';
      this.ctrlKey = Boolean(init.ctrlKey);
      this.altKey = Boolean(init.altKey);
      this.shiftKey = Boolean(init.shiftKey);
      this.metaKey = Boolean(init.metaKey);
      this.target = init.target || null;
      this.cancelable = Boolean(init.cancelable);
    }
    preventDefault() {
      this.defaultPrevented = true;
    }
    stopPropagation() {
      this.propagationStopped = true;
    }
  };
}

async function run() {
  console.log('⚡ Running TechDesk DZ Shortcut Registry Unit Tests...');
  const { runShortcutRegistryTests } = await import('../src/tests/shortcutRegistry.test.ts');
  const result = runShortcutRegistryTests();

  result.logs.forEach((log) => console.log(log));

  if (!result.success) {
    console.error(`❌ Unit tests failed! ${result.failed} failed assertions.`);
    process.exit(1);
  } else {
    console.log(`✅ All ${result.passed} unit tests passed successfully!`);
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('Error running shortcut unit tests:', err);
  process.exit(1);
});
