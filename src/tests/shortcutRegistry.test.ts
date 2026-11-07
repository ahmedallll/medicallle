/**
 * TechDesk DZ — Unit Tests for Keyboard Shortcut Registry & Dispatch Engine
 */

import { shortcutRegistry, ShortcutDefinition } from '../services/shortcutRegistry';

export function runShortcutRegistryTests(): { success: boolean; passed: number; failed: number; logs: string[] } {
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

  logs.push('--- Starting Shortcut Registry Tests ---');

  // Test 1: Register and unregister shortcut
  let test1Executed = false;
  const test1Def: ShortcutDefinition = {
    id: 'test-f1',
    key: 'F1',
    label: 'Test F1',
    category: 'navigation',
    action: () => {
      test1Executed = true;
    },
    context: 'global',
  };

  const unregister1 = shortcutRegistry.register(test1Def);
  const registeredCount = shortcutRegistry.getAllShortcuts().length;
  assert(registeredCount > 0, 'Shortcut successfully registered in central store');

  unregister1();
  const foundAfterUnregister = shortcutRegistry.getAllShortcuts().some((s) => s.id === 'test-f1');
  assert(!foundAfterUnregister, 'Shortcut successfully unregistered');

  // Test 2: Context Stack Priority (Modal > Page > Global)
  let executedContext = '';
  const unregGlobal = shortcutRegistry.register({
    id: 'test-global-f2',
    key: 'F2',
    label: 'Global POS',
    category: 'navigation',
    action: () => {
      executedContext = 'global';
    },
    context: 'global',
  });

  const unregPurchases = shortcutRegistry.register({
    id: 'test-purchases-f2',
    key: 'F2',
    label: 'Purchases Close',
    category: 'purchases',
    action: () => {
      executedContext = 'purchases';
    },
    context: 'purchases',
  });

  const unregModal = shortcutRegistry.register({
    id: 'test-modal-f2',
    key: 'F2',
    label: 'Modal Action',
    category: 'general',
    action: () => {
      executedContext = 'modal';
    },
    context: 'modal',
  });

  // Test when context stack is ['global']
  shortcutRegistry.removeContext('purchases');
  shortcutRegistry.removeContext('modal');

  const f2Event = new KeyboardEvent('keydown', { key: 'F2', cancelable: true });
  shortcutRegistry.handleKeyDown(f2Event);
  assert(executedContext === 'global', 'Global context executed when no modal or page context active');

  // Test when context stack is ['global', 'purchases']
  shortcutRegistry.setContext('purchases');
  shortcutRegistry.handleKeyDown(f2Event);
  assert(executedContext === 'purchases', 'Purchases page context overrides global context for F2');

  // Test when context stack is ['global', 'purchases', 'modal']
  shortcutRegistry.setContext('modal');
  shortcutRegistry.handleKeyDown(f2Event);
  assert(executedContext === 'modal', 'Modal context overrides both page and global context for F2');

  // Clean up
  shortcutRegistry.removeContext('modal');
  shortcutRegistry.removeContext('purchases');
  unregGlobal();
  unregPurchases();
  unregModal();

  // Test 3: Input Element Safety
  let inputShortcutExecuted = false;
  const unregInputTest = shortcutRegistry.register({
    id: 'test-input-f1',
    key: 'F1',
    label: 'Test Input',
    category: 'navigation',
    action: () => {
      inputShortcutExecuted = true;
    },
    context: 'global',
    allowInInput: false,
  });

  // Create a mock input element
  const mockInput = document.createElement('input');
  mockInput.type = 'text';

  const inputF1Event = new KeyboardEvent('keydown', { key: 'F1', cancelable: true });
  Object.defineProperty(inputF1Event, 'target', { value: mockInput, enumerable: true });

  shortcutRegistry.handleKeyDown(inputF1Event);
  assert(!inputShortcutExecuted, 'Navigation shortcut ignored when focused in text input');

  unregInputTest();

  // Test 4: Clipboard Copy Protection (Ctrl+C)
  let ctrlCExecuted = false;
  const unregCtrlC = shortcutRegistry.register({
    id: 'test-ctrl-c',
    key: 'Ctrl+C',
    label: 'Expenses',
    category: 'navigation',
    action: () => {
      ctrlCExecuted = true;
    },
    context: 'global',
  });

  // Mock window.getSelection with text
  const originalGetSelection = window.getSelection;
  window.getSelection = () =>
    ({
      toString: () => 'Selected Text Sample',
    } as any);

  const ctrlCEvent = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true });
  shortcutRegistry.handleKeyDown(ctrlCEvent);

  assert(!ctrlCExecuted, 'Ctrl+C is NOT intercepted when text is selected (native copy preserved)');

  window.getSelection = originalGetSelection;
  unregCtrlC();

  // Test 5: Global F3 vs POS Ctrl+K / Ctrl+F3 Disambiguation Rule
  let lastExecutedAction = '';
  const unregGlobalF3 = shortcutRegistry.register({
    id: 'global-f3',
    key: 'F3',
    label: 'Produits et stock',
    category: 'navigation',
    action: () => {
      lastExecutedAction = 'nav_products';
    },
    context: 'global',
  });

  const unregPosCtrlK = shortcutRegistry.register({
    id: 'pos-k',
    key: 'Ctrl+K',
    label: 'Rechercher un produit',
    category: 'pos',
    action: () => {
      lastExecutedAction = 'pos_search';
    },
    context: 'pos',
  });

  const unregPosCtrlF3 = shortcutRegistry.register({
    id: 'pos-f3',
    key: 'Ctrl+F3',
    label: 'Imprimer ticket direct (88mm)',
    category: 'pos',
    action: () => {
      lastExecutedAction = 'pos_print_direct';
    },
    context: 'pos',
  });

  shortcutRegistry.setContext('pos');

  // Plain F3 in POS should trigger global navigation to Products
  const plainF3Event = new KeyboardEvent('keydown', { key: 'F3', cancelable: true });
  shortcutRegistry.handleKeyDown(plainF3Event);
  assert(lastExecutedAction === 'nav_products', 'Plain F3 in POS executes global navigation to Products');

  // Ctrl+K in POS should trigger POS search action
  const ctrlKEvent = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true });
  shortcutRegistry.handleKeyDown(ctrlKEvent);
  assert(lastExecutedAction === 'pos_search', 'Ctrl+K in POS executes POS product search');

  // Ctrl+F3 in POS should trigger POS direct print action
  const ctrlF3Event = new KeyboardEvent('keydown', { key: 'F3', ctrlKey: true, cancelable: true });
  shortcutRegistry.handleKeyDown(ctrlF3Event);
  assert(lastExecutedAction === 'pos_print_direct', 'Ctrl+F3 in POS executes POS direct receipt print');

  shortcutRegistry.removeContext('pos');
  unregGlobalF3();
  unregPosCtrlK();
  unregPosCtrlF3();

  logs.push(`--- Test Summary: ${passed} Passed, ${failed} Failed ---`);
  return { success: failed === 0, passed, failed, logs };
}
