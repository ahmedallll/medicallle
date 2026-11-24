/**
 * MediFlow DZ — Unit Tests for Keyboard Shortcut Registry & Dispatch Engine
 * Verifies MediFlow DZ shortcut mappings, modal isolation, input safety,
 * clipboard copy protection, customization validation, conflict detection,
 * browser-reserved key rejection, and role-based access control.
 */

import {
  shortcutRegistry,
  ShortcutDefinition,
  AUTHORITATIVE_SHORTCUTS,
  isActionAllowedForRole,
  isActionAllowedForActor,
} from '../services/shortcutRegistry';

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

  logs.push('--- Starting MediFlow DZ Shortcut Registry Tests ---');

  // Test 1: Authoritative MediFlow shortcuts presence
  const authCount = AUTHORITATIVE_SHORTCUTS.length;
  assert(authCount >= 18, `Authoritative MediFlow shortcuts defined (found ${authCount})`);

  const hasCommandPalette = AUTHORITATIVE_SHORTCUTS.some((s) => s.id === 'general.command_palette' && s.defaultKey === 'Ctrl+K');
  assert(hasCommandPalette, 'Authoritative default has Ctrl+K for Command Palette');

  const hasHelpF1 = AUTHORITATIVE_SHORTCUTS.some((s) => s.id === 'general.help' && s.defaultKey === 'F1');
  assert(hasHelpF1, 'Authoritative default has F1 for Help');

  const hasSearchF2 = AUTHORITATIVE_SHORTCUTS.some((s) => s.id === 'general.search_patients' && s.defaultKey === 'F2');
  assert(hasSearchF2, 'Authoritative default has F2 for Patient Search');

  const hasPatientsNav = AUTHORITATIVE_SHORTCUTS.some((s) => s.id === 'nav.patients' && s.defaultKey === 'Ctrl+Alt+P');
  assert(hasPatientsNav, 'Authoritative default has Ctrl+Alt+P for Patients module');

  const hasConsultationsNav = AUTHORITATIVE_SHORTCUTS.some((s) => s.id === 'nav.consultations' && s.defaultKey === 'Ctrl+Alt+C');
  assert(hasConsultationsNav, 'Authoritative default has Ctrl+Alt+C for Consultations module');

  // Test 2: Register and unregister shortcut cleanly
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
  assert(!foundAfterUnregister, 'Shortcut successfully unregistered without memory leak');

  // Test 3: Context Stack Priority (Modal isolation > Page context > Global)
  let executedContext = '';
  const unregGlobal = shortcutRegistry.register({
    id: 'test-global-f2',
    key: 'F2',
    label: 'Global Search',
    category: 'general',
    action: () => {
      executedContext = 'global';
    },
    context: 'global',
  });

  const unregPatients = shortcutRegistry.register({
    id: 'test-patients-f2',
    key: 'F2',
    label: 'Patients Page Action',
    category: 'actions',
    action: () => {
      executedContext = 'patients';
    },
    context: 'patients',
  });

  const unregModal = shortcutRegistry.register({
    id: 'test-modal-f2',
    key: 'F2',
    label: 'Modal Specific Action',
    category: 'general',
    action: () => {
      executedContext = 'modal';
    },
    context: 'modal',
  });

  // When context stack is ['global']
  shortcutRegistry.removeContext('patients');
  shortcutRegistry.removeContext('modal');

  const f2Event = new KeyboardEvent('keydown', { key: 'F2', cancelable: true });
  shortcutRegistry.handleKeyDown(f2Event);
  assert(executedContext === 'global', 'Global context executes when no modal or page context is active');

  // When page context 'patients' is active
  shortcutRegistry.setContext('patients');
  shortcutRegistry.handleKeyDown(f2Event);
  assert(executedContext === 'patients', 'Patients page context overrides global context for F2');

  // When modal context is active: Modal Isolation Rule
  shortcutRegistry.setContext('modal');
  shortcutRegistry.handleKeyDown(f2Event);
  assert(executedContext === 'modal', 'Modal context overrides both page and global context');

  // When an unhandled key is pressed while modal is active: global shortcuts MUST NOT execute!
  let globalCtrlKExecuted = false;
  const unregGlobalCtrlK = shortcutRegistry.register({
    id: 'test-global-k',
    key: 'Ctrl+K',
    label: 'Global Command Palette',
    category: 'general',
    action: () => {
      globalCtrlKExecuted = true;
    },
    context: 'global',
  });

  const ctrlKEvent = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true });
  shortcutRegistry.handleKeyDown(ctrlKEvent);
  assert(!globalCtrlKExecuted, 'Modal isolation strictly blocks background global shortcuts');

  // Clean up
  shortcutRegistry.removeContext('modal');
  shortcutRegistry.removeContext('patients');
  unregGlobal();
  unregPatients();
  unregModal();
  unregGlobalCtrlK();

  // Test 4: Input Element Safety (Typing protection)
  let inputShortcutExecuted = false;
  const unregInputTest = shortcutRegistry.register({
    id: 'test-input-nav',
    key: 'Ctrl+Alt+P',
    label: 'Open Patients',
    category: 'navigation',
    action: () => {
      inputShortcutExecuted = true;
    },
    context: 'global',
    allowInInput: false,
  });

  const mockInput = document.createElement('input');
  mockInput.type = 'text';

  const typingNavEvent = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, altKey: true, cancelable: true });
  Object.defineProperty(typingNavEvent, 'target', { value: mockInput, enumerable: true });

  shortcutRegistry.handleKeyDown(typingNavEvent);
  assert(!inputShortcutExecuted, 'Navigation shortcut ignored when focused in text input (saisie protégée)');

  // Escape key in modal IS allowed in input
  let escapeExecuted = false;
  const unregEscape = shortcutRegistry.register({
    id: 'test-modal-escape',
    key: 'Escape',
    label: 'Close Modal',
    category: 'general',
    action: () => {
      escapeExecuted = true;
    },
    context: 'modal',
    allowInInput: true,
  });

  shortcutRegistry.setContext('modal');
  const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
  Object.defineProperty(escapeEvent, 'target', { value: mockInput, enumerable: true });

  shortcutRegistry.handleKeyDown(escapeEvent);
  assert(escapeExecuted, 'Escape key triggers modal dismiss even when focus is in an input field');

  shortcutRegistry.removeContext('modal');
  unregInputTest();
  unregEscape();

  // Test 5: Clipboard Copy Protection (Ctrl+C / Cmd+C)
  let ctrlCExecuted = false;
  const unregCtrlC = shortcutRegistry.register({
    id: 'test-ctrl-c',
    key: 'Ctrl+C',
    label: 'Custom Action',
    category: 'actions',
    action: () => {
      ctrlCExecuted = true;
    },
    context: 'global',
  });

  const originalGetSelection = window.getSelection;
  window.getSelection = () =>
    ({
      toString: () => 'Dossier Patient Dr. Benali',
    } as any);

  const ctrlCEvent = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true });
  shortcutRegistry.handleKeyDown(ctrlCEvent);

  assert(!ctrlCExecuted, 'Native clipboard copy is preserved when text selection is active');

  window.getSelection = originalGetSelection;
  unregCtrlC();

  // Test 6: Customization Engine & Conflict Prevention
  shortcutRegistry.resetToDefaults();

  // 6a: Reject empty key
  const emptyValidation = shortcutRegistry.validateCustomKey('nav.patients', '');
  assert(!emptyValidation.valid, 'Empty shortcut combination is rejected');

  // 6b: Reject browser-reserved keys (Ctrl+W, Ctrl+R, Ctrl+N)
  const reservedValidation = shortcutRegistry.validateCustomKey('nav.patients', 'Ctrl+W');
  assert(!reservedValidation.valid, 'Browser-reserved shortcut Ctrl+W is rejected to prevent tab closure');

  const reservedReloadValidation = shortcutRegistry.validateCustomKey('nav.patients', 'Ctrl+R');
  assert(!reservedReloadValidation.valid, 'Browser-reserved shortcut Ctrl+R is rejected to prevent page reload');

  const reservedWindowValidation = shortcutRegistry.validateCustomKey('nav.patients', 'Ctrl+N');
  assert(!reservedWindowValidation.valid, 'Browser-reserved shortcut Ctrl+N is rejected');

  // 6c: Reject collision with existing enabled shortcut (e.g. attempting to set nav.patients to Ctrl+Alt+D which belongs to nav.dashboard)
  const collisionValidation = shortcutRegistry.validateCustomKey('nav.patients', 'Ctrl+Alt+D');
  assert(!collisionValidation.valid, 'Duplicate key combination collision is rejected with reason');

  // 6d: Accept valid non-conflicting key
  const validCustom = shortcutRegistry.validateCustomKey('nav.patients', 'Ctrl+Alt+F9');
  assert(validCustom.valid, 'Valid non-conflicting shortcut Ctrl+Alt+F9 is accepted');

  // 6e: Apply and verify effective key
  const setRes = shortcutRegistry.setCustomShortcut('nav.patients', 'Ctrl+Alt+F9');
  assert(setRes.success, 'Custom shortcut applied successfully');
  assert(shortcutRegistry.getEffectiveKey('nav.patients') === 'Ctrl+Alt+F9', 'Effective key reflects customized binding');

  // 6f: Restore default for single item
  shortcutRegistry.resetToDefaults();
  assert(shortcutRegistry.getEffectiveKey('nav.patients') === 'Ctrl+Alt+P', 'Default shortcut restored after resetToDefaults()');

  // 6g: Disable / Enable toggle
  shortcutRegistry.toggleShortcutDisabled('nav.patients');
  assert(shortcutRegistry.isShortcutDisabled('nav.patients'), 'Shortcut successfully disabled');
  shortcutRegistry.toggleShortcutDisabled('nav.patients');
  assert(!shortcutRegistry.isShortcutDisabled('nav.patients'), 'Shortcut successfully re-enabled');

  // Test 7: Role-Based Authorization
  assert(isActionAllowedForRole('nav.dashboard', 'SECRETARY'), 'Secretary can access dashboard');
  assert(isActionAllowedForRole('nav.patients', 'SECRETARY'), 'Secretary can access patients');
  assert(isActionAllowedForRole('nav.billing', 'SECRETARY'), 'Secretary can access billing');
  assert(!isActionAllowedForRole('action.new_prescription', 'SECRETARY'), 'Secretary is blocked from prescribing medications');
  assert(!isActionAllowedForRole('nav.users', 'SECRETARY'), 'Secretary is blocked from user management');
  assert(!isActionAllowedForRole('nav.users', 'DOCTOR'), 'Doctor without Admin rights is blocked from user management');
  assert(isActionAllowedForRole('action.new_prescription', 'DOCTOR'), 'Doctor is authorized to prescribe medications');
  assert(isActionAllowedForRole('nav.users', 'ADMIN'), 'Admin has full access to user management');

  // Test 8: Granular Actor-Based RBAC with Custom Permission Overrides
  assert(
    !isActionAllowedForActor('nav.prescriptions', { role: 'SECRETARY' }),
    'Plain secretary is blocked from prescriptions navigation'
  );
  assert(
    isActionAllowedForActor('nav.prescriptions', {
      role: 'SECRETARY',
      customPermissions: { 'prescriptions.view': true },
    }),
    'Secretary granted prescriptions.view can access nav.prescriptions'
  );
  assert(
    isActionAllowedForActor('action.new_prescription', {
      role: 'SECRETARY',
      customPermissions: { 'prescriptions.create': true, 'prescriptions.view': true },
    }),
    'Secretary granted prescriptions.create can use action.new_prescription'
  );
  assert(
    !isActionAllowedForActor('nav.consultations', {
      role: 'DOCTOR',
      customPermissions: { 'consultations.view': false, 'consultations.create': false },
    }),
    'Doctor with consultations revoked is denied nav.consultations'
  );
  assert(
    !isActionAllowedForActor('action.new_consultation', {
      role: 'DOCTOR',
      customPermissions: { 'consultations.create': false },
    }),
    'Doctor with consultations.create revoked is denied action.new_consultation'
  );
  assert(
    isActionAllowedForActor('nav.users', {
      role: 'DOCTOR',
      customPermissions: { 'users.view': true },
    }),
    'Doctor granted users.view can access nav.users'
  );
  assert(
    !isActionAllowedForActor('action.new_patient', {
      role: 'DOCTOR',
      customPermissions: { 'patients.create': false },
    }),
    'Doctor with patients.create revoked is denied action.new_patient'
  );

  logs.push(`--- Test Summary: ${passed} Passed, ${failed} Failed ---`);
  return { success: failed === 0, passed, failed, logs };
}
