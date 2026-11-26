/**
 * MediFlow DZ — Centralized Role-Based Access Control (RBAC) Matrix (Electron Main Process)
 * Mirrors src/utils/rbac.ts and supabase/functions/_shared/rbac.ts exactly.
 */

'use strict';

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

const VALID_KEY_SET = new Set(PERMISSION_KEYS);

function createPermissionMap(enabledKeys) {
  const enabled = new Set(enabledKeys || []);
  const map = {};
  for (const key of PERMISSION_KEYS) {
    map[key] = enabled.has(key);
  }
  return map;
}

const DEFAULT_ROLE_PERMISSIONS = {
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
};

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
  const base = resolvePermissions(actor.role, actor.customPermissions);
  if (actor.permissions && typeof actor.permissions === 'object') {
    for (const key of PERMISSION_KEYS) {
      if (typeof actor.permissions[key] === 'boolean') {
        base[key] = Boolean(actor.permissions[key]);
      }
    }
  }
  return base;
}

function hasPermission(actor, permission) {
  const map = resolveActorPermissions(actor);
  return map[permission] === true;
}

function hasAnyPermission(actor, permissions) {
  if (!Array.isArray(permissions) || permissions.length === 0) return true;
  const map = resolveActorPermissions(actor);
  return permissions.some((p) => map[p] === true);
}

function hasAllPermissions(actor, permissions) {
  if (!Array.isArray(permissions) || permissions.length === 0) return true;
  const map = resolveActorPermissions(actor);
  return permissions.every((p) => map[p] === true);
}

const MODULE_REQUIRED_PERMISSIONS = {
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
};

function canAccessModule(actor, moduleId) {
  if (!actor) return false;
  const req = MODULE_REQUIRED_PERMISSIONS[moduleId];
  if (!req || req.length === 0) return true;
  return hasAnyPermission(actor, req);
}

function canonicalValue(val) {
  if (Array.isArray(val)) {
    return val.map(canonicalValue);
  }
  if (val && typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      if (val[k] !== undefined) {
        out[k] = canonicalValue(val[k]);
      }
    }
    return out;
  }
  return val;
}

function canonicalEqual(a, b) {
  return JSON.stringify(canonicalValue(a)) === JSON.stringify(canonicalValue(b));
}

const TABLE_WRITE_PERMISSIONS = {
  patients: ['patients.create', 'patients.edit', 'patients.archive', 'patients.delete', 'archives.restore'],
  appointments: ['appointments.create', 'appointments.edit', 'appointments.delete', 'archives.restore'],
  waitingQueue: ['waiting_room.manage', 'archives.restore'],
  consultations: [
    'consultations.create',
    'consultations.edit',
    'consultations.finalize',
    'consultations.delete',
    'archives.restore',
  ],
  prescriptions: ['prescriptions.create', 'prescriptions.edit', 'prescriptions.delete', 'archives.restore'],
  medications: ['medications.manage', 'archives.restore'],
  medicalActs: ['medications.manage', 'archives.restore'],
  medicalDocuments: ['medical_documents.create', 'medical_documents.delete', 'archives.restore'],
  medicalAttachments: ['medical_documents.create', 'medical_documents.delete'],
  patientMedicalHistories: ['medical_history.edit'],
  patientVitalEntries: ['vitals.edit'],
  clinicalTemplates: ['clinical_templates.manage'],
  labCatalogues: ['clinical_templates.manage'],
  labPanels: ['clinical_templates.manage'],
  billingRecords: ['billing.create', 'billing.collect_payment', 'billing.delete', 'archives.restore'],
  internalMessages: ['messages.send', 'messages.view', 'archives.restore'],
  users: ['users.create', 'users.manage_status', 'users.manage_permissions', 'users.reset_password', 'users.delete'],
  settings: ['settings.edit', 'settings.restore'],
};

function validateSyncRbac(actor, currentDb, candidateDb) {
  if (!actor) {
    return { allowed: false, error: 'Acteur authentifié requis pour la synchronisation.' };
  }
  const perms = resolveActorPermissions(actor);

  for (const [tableKey, requiredAny] of Object.entries(TABLE_WRITE_PERMISSIONS)) {
    const nextVal = candidateDb ? candidateDb[tableKey] : undefined;
    if (nextVal === undefined) continue;
    const prevVal = currentDb && currentDb[tableKey] !== undefined
      ? currentDb[tableKey]
      : tableKey === 'settings'
      ? {}
      : [];
    if (!canonicalEqual(prevVal, nextVal)) {
      const ok = requiredAny.some((p) => perms[p] === true);
      if (!ok) {
        const normalizedRole = normalizeUserRole(actor.role);
        const roleLabel =
          normalizedRole === 'SECRETARY'
            ? 'Secrétaire'
            : normalizedRole === 'DOCTOR'
            ? 'Médecin'
            : 'Administrateur';
        return {
          allowed: false,
          table: tableKey,
          error: `Accès refusé (${roleLabel}) : autorisation insuffisante pour modifier le module "${tableKey}".`,
        };
      }
    }
  }
  return { allowed: true };
}

function canActorDeleteTable(actor, tableName) {
  if (!actor) return false;
  const perms = resolveActorPermissions(actor);
  const t = String(tableName || '').trim();
  if (t === 'users') {
    return perms['users.delete'] === true;
  }
  if (perms['archives.permanent_delete'] === true) {
    return true;
  }
  const tableDeleteMap = {
    patients: 'patients.delete',
    appointments: 'appointments.delete',
    consultations: 'consultations.delete',
    prescriptions: 'prescriptions.delete',
    medicalDocuments: 'medical_documents.delete',
    medical_documents: 'medical_documents.delete',
    medicalAttachments: 'medical_documents.delete',
    medical_attachments: 'medical_documents.delete',
    billingRecords: 'billing.delete',
    billing_records: 'billing.delete',
    billing: 'billing.delete',
  };
  const specific = tableDeleteMap[t];
  return Boolean(specific && perms[specific] === true);
}

const ARCHIVE_MODULE_PERMISSIONS = {
  patients: ['patients.archive', 'patients.delete'],
  appointments: ['appointments.delete'],
  waiting_queue: ['waiting_room.manage'],
  waitingQueue: ['waiting_room.manage'],
  consultations: ['consultations.delete'],
  prescriptions: ['prescriptions.delete'],
  medications: ['medications.manage'],
  medical_acts: ['medications.manage'],
  medicalActs: ['medications.manage'],
  medical_documents: ['medical_documents.delete'],
  medicalDocuments: ['medical_documents.delete'],
  medical_attachments: ['medical_documents.delete'],
  medicalAttachments: ['medical_documents.delete'],
  billing: ['billing.delete'],
  billing_records: ['billing.delete'],
  billingRecords: ['billing.delete'],
  messages: ['messages.send', 'messages.view'],
  internal_messages: ['messages.send', 'messages.view'],
  internalMessages: ['messages.send', 'messages.view'],
  users: ['users.delete'],
  clinical_templates: ['clinical_templates.manage'],
  clinicalTemplates: ['clinical_templates.manage'],
  lab_catalogues: ['clinical_templates.manage'],
  labCatalogues: ['clinical_templates.manage'],
  lab_panels: ['clinical_templates.manage'],
  labPanels: ['clinical_templates.manage'],
  patient_medical_history: ['medical_history.edit'],
  patient_medical_histories: ['medical_history.edit'],
  patientMedicalHistories: ['medical_history.edit'],
  patient_vitals: ['vitals.edit'],
  patient_vital_entries: ['vitals.edit'],
  patientVitalEntries: ['vitals.edit'],
};

function canActorArchiveModule(actor, moduleName) {
  if (!actor) return false;
  const req = ARCHIVE_MODULE_PERMISSIONS[String(moduleName || '').trim()];
  if (!req || req.length === 0) return false;
  return hasAnyPermission(actor, req);
}

function canActorRestoreModule(actor) {
  if (!actor) return false;
  return hasPermission(actor, 'archives.restore');
}

module.exports = {
  USER_ROLES,
  PERMISSION_KEYS,
  DEFAULT_ROLE_PERMISSIONS,
  MODULE_REQUIRED_PERMISSIONS,
  TABLE_WRITE_PERMISSIONS,
  ARCHIVE_MODULE_PERMISSIONS,
  normalizeUserRole,
  normalizeCustomPermissions,
  resolvePermissions,
  resolveActorPermissions,
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
  canAccessModule,
  validateSyncRbac,
  canActorDeleteTable,
  canActorArchiveModule,
  canActorRestoreModule,
};
