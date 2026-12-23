/**
 * MediFlow DZ — Centralized Role-Based Access Control (RBAC) Matrix (Electron Main Process)
 * Mirrors src/utils/rbac.ts and supabase/functions/_shared/rbac.ts exactly.
 */

const USER_ROLES = Object.freeze(['ADMIN', 'DOCTOR', 'SECRETARY']);

const PERMISSION_KEYS = Object.freeze([
  // Patients
  'patients.view',
  'patients.create',
  'patients.edit',
  'patients.archive',
  'patients.delete',
  // Appointments
  'appointments.view',
  'appointments.create',
  'appointments.edit',
  'appointments.delete',
  // Waiting Room
  'waiting_room.view',
  'waiting_room.manage',
  // Consultations
  'consultations.view',
  'consultations.create',
  'consultations.edit',
  'consultations.finalize',
  'consultations.delete',
  // Prescriptions
  'prescriptions.view',
  'prescriptions.create',
  'prescriptions.edit',
  'prescriptions.delete',
  // Medical History & Vitals
  'medical_history.view',
  'medical_history.edit',
  'vitals.view',
  'vitals.edit',
  // Medical Documents & Attachments
  'medical_documents.view',
  'medical_documents.create',
  'medical_documents.delete',
  // Clinical Templates & Lab Catalogues
  'clinical_templates.view',
  'clinical_templates.manage',
  // Medications & Medical Acts
  'medications.view',
  'medications.manage',
  // Billing
  'billing.view',
  'billing.create',
  'billing.collect_payment',
  'billing.delete',
  // Internal Messages
  'messages.view',
  'messages.send',
  // Statistics
  'statistics.view',
  // Archives
  'archives.view',
  'archives.restore',
  'archives.permanent_delete',
  // Users, Devices & Audit
  'users.view',
  'users.create',
  'users.manage_status',
  'users.manage_permissions',
  'users.reset_password',
  'users.delete',
  'devices.view',
  'devices.revoke',
  'audit_logs.view',
  // Settings, Backup & Device/License Administration
  'settings.view',
  'settings.edit',
  'settings.backup',
  'settings.restore',
  'license.manage',
  'device.reset',
]);

function createPermissionMap(enabledKeys) {
  const enabled = new Set(enabledKeys);
  const map = {};
  for (const key of PERMISSION_KEYS) {
    map[key] = enabled.has(key);
  }
  return map;
}

const DEFAULT_ROLE_PERMISSIONS = Object.freeze({
  ADMIN: createPermissionMap(PERMISSION_KEYS),
  DOCTOR: createPermissionMap([
    'patients.view',
    'patients.create',
    'patients.edit',
    'patients.archive',
    'appointments.view',
    'appointments.create',
    'appointments.edit',
    'waiting_room.view',
    'waiting_room.manage',
    'consultations.view',
    'consultations.create',
    'consultations.edit',
    'consultations.finalize',
    'prescriptions.view',
    'prescriptions.create',
    'prescriptions.edit',
    'medical_history.view',
    'medical_history.edit',
    'vitals.view',
    'vitals.edit',
    'medical_documents.view',
    'medical_documents.create',
    'clinical_templates.view',
    'clinical_templates.manage',
    'medications.view',
    'medications.manage',
    'billing.view',
    'billing.create',
    'billing.collect_payment',
    'messages.view',
    'messages.send',
    'statistics.view',
    'archives.view',
    'archives.restore',
  ]),
  SECRETARY: createPermissionMap([
    'patients.view',
    'patients.create',
    'patients.edit',
    'appointments.view',
    'appointments.create',
    'appointments.edit',
    'waiting_room.view',
    'waiting_room.manage',
    'billing.view',
    'billing.create',
    'billing.collect_payment',
    'messages.view',
    'messages.send',
  ]),
});

const VALID_KEY_SET = new Set(PERMISSION_KEYS);

function normalizeUserRole(role, fallback = 'SECRETARY') {
  const upper = String(role || '').trim().toUpperCase();
  if (upper === 'ADMIN' || upper === 'DOCTOR' || upper === 'SECRETARY') {
    return upper;
  }
  return fallback;
}

function normalizeCustomPermissions(role, rawCustom) {
  if (!rawCustom || typeof rawCustom !== 'object' || Array.isArray(rawCustom)) {
    return null;
  }
  const normalizedRole = normalizeUserRole(role);
  const defaults = DEFAULT_ROLE_PERMISSIONS[normalizedRole];
  const out = {};
  let hasDiff = false;

  for (const [k, v] of Object.entries(rawCustom)) {
    if (!VALID_KEY_SET.has(k) || typeof v !== 'boolean') continue;
    if (v !== defaults[k]) {
      out[k] = v;
      hasDiff = true;
    }
  }
  return hasDiff ? out : null;
}

function resolvePermissions(role, customPermissions) {
  const normalizedRole = normalizeUserRole(role, 'SECRETARY');
  const base = { ...DEFAULT_ROLE_PERMISSIONS[normalizedRole] };

  if (customPermissions && typeof customPermissions === 'object' && !Array.isArray(customPermissions)) {
    for (const [k, v] of Object.entries(customPermissions)) {
      if (VALID_KEY_SET.has(k) && typeof v === 'boolean') {
        base[k] = v;
      }
    }
  }
  return base;
}

function resolveActorPermissions(actor) {
  if (!actor) return createPermissionMap([]);
  if (typeof actor === 'string') {
    return resolvePermissions(actor, null);
  }
  if (actor.permissions && typeof actor.permissions === 'object') {
    const normalizedRole = normalizeUserRole(actor.role, 'SECRETARY');
    const resolved = resolvePermissions(normalizedRole, actor.customPermissions);
    for (const key of PERMISSION_KEYS) {
      if (typeof actor.permissions[key] === 'boolean') {
        resolved[key] = Boolean(actor.permissions[key]);
      }
    }
    return resolved;
  }
  return resolvePermissions(actor.role, actor.customPermissions);
}

function hasPermission(actor, permission) {
  const map = resolveActorPermissions(actor);
  return map[permission] === true;
}

function hasAnyPermission(actor, permissions) {
  const map = resolveActorPermissions(actor);
  return permissions.some((p) => map[p] === true);
}

function hasAllPermissions(actor, permissions) {
  const map = resolveActorPermissions(actor);
  return permissions.every((p) => map[p] === true);
}

const MODULE_REQUIRED_PERMISSIONS = Object.freeze({
  dashboard: [],
  patients: ['patients.view'],
  consultations: ['consultations.view'],
  prescriptions: ['prescriptions.view'],
  medications: ['medications.view'],
  appointments: ['appointments.view'],
  waiting_room: ['waiting_room.view'],
  documents: ['medical_documents.view'],
  billing: ['billing.view'],
  statistics: ['statistics.view'],
  messages: ['messages.view'],
  archives: ['archives.view'],
  settings: ['settings.view'],
  users: ['users.view', 'devices.view', 'audit_logs.view'],
  about_license: [],
});

function canAccessModule(actor, moduleId) {
  if (!actor) return false;
  const req = MODULE_REQUIRED_PERMISSIONS[moduleId];
  if (!req || req.length === 0) return true;
  return hasAnyPermission(actor, req);
}

module.exports = {
  USER_ROLES,
  PERMISSION_KEYS,
  DEFAULT_ROLE_PERMISSIONS,
  normalizeUserRole,
  normalizeCustomPermissions,
  resolvePermissions,
  resolveActorPermissions,
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
  MODULE_REQUIRED_PERMISSIONS,
  canAccessModule,
};
