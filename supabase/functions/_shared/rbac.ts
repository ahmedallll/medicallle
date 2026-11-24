/**
 * MediFlow DZ — Supabase Edge Functions RBAC Enforcement Module
 * Mirrors src/utils/rbac.ts and electron/rbac.cjs exactly.
 */

export const USER_ROLES = ['ADMIN', 'DOCTOR', 'SECRETARY'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const PERMISSION_KEYS = [
  'patients.view',
  'patients.create',
  'patients.edit',
  'patients.archive',
  'patients.delete',
  'appointments.view',
  'appointments.create',
  'appointments.edit',
  'appointments.delete',
  'waiting_room.view',
  'waiting_room.manage',
  'consultations.view',
  'consultations.create',
  'consultations.edit',
  'consultations.finalize',
  'consultations.delete',
  'prescriptions.view',
  'prescriptions.create',
  'prescriptions.edit',
  'prescriptions.delete',
  'medical_history.view',
  'medical_history.edit',
  'vitals.view',
  'vitals.edit',
  'medical_documents.view',
  'medical_documents.create',
  'medical_documents.delete',
  'clinical_templates.view',
  'clinical_templates.manage',
  'medications.view',
  'medications.manage',
  'billing.view',
  'billing.create',
  'billing.collect_payment',
  'billing.delete',
  'messages.view',
  'messages.send',
  'statistics.view',
  'archives.view',
  'archives.restore',
  'archives.permanent_delete',
  'users.view',
  'users.create',
  'users.manage_status',
  'users.manage_permissions',
  'users.reset_password',
  'users.delete',
  'devices.view',
  'devices.revoke',
  'audit_logs.view',
  'settings.view',
  'settings.edit',
  'settings.backup',
  'settings.restore',
  'license.manage',
  'device.reset',
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type PermissionMap = Record<PermissionKey, boolean>;
export type CustomPermissionsOverride = Partial<Record<PermissionKey, boolean>>;

export interface RbacActor {
  role?: UserRole | string | null;
  permissions?: Partial<Record<PermissionKey, boolean>> | null;
  customPermissions?: CustomPermissionsOverride | null;
}

const VALID_KEY_SET = new Set<string>(PERMISSION_KEYS);

function createPermissionMap(enabledKeys: Iterable<PermissionKey>): PermissionMap {
  const enabled = new Set<PermissionKey>(enabledKeys);
  const map = {} as PermissionMap;
  for (const key of PERMISSION_KEYS) {
    map[key] = enabled.has(key);
  }
  return map;
}

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, PermissionMap> = {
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

export function normalizeUserRole(role: unknown, fallback: UserRole = 'SECRETARY'): UserRole {
  const upper = String(role || '').trim().toUpperCase();
  if (upper === 'ADMIN' || upper === 'DOCTOR' || upper === 'SECRETARY') {
    return upper;
  }
  return fallback;
}

export function normalizeCustomPermissions(
  role: UserRole | string,
  rawCustom: unknown
): CustomPermissionsOverride | null {
  if (!rawCustom || typeof rawCustom !== 'object' || Array.isArray(rawCustom)) {
    return null;
  }
  const normalizedRole = normalizeUserRole(role);
  const defaults = DEFAULT_ROLE_PERMISSIONS[normalizedRole];
  const out: CustomPermissionsOverride = {};
  let hasDiff = false;

  for (const [k, v] of Object.entries(rawCustom as Record<string, unknown>)) {
    if (!VALID_KEY_SET.has(k) || typeof v !== 'boolean') continue;
    const key = k as PermissionKey;
    if (v !== defaults[key]) {
      out[key] = v;
      hasDiff = true;
    }
  }
  return hasDiff ? out : null;
}

export function resolvePermissions(
  role: UserRole | string | null | undefined,
  customPermissions?: unknown
): PermissionMap {
  const normalizedRole = normalizeUserRole(role, 'SECRETARY');
  const base: PermissionMap = { ...DEFAULT_ROLE_PERMISSIONS[normalizedRole] };

  if (customPermissions && typeof customPermissions === 'object' && !Array.isArray(customPermissions)) {
    for (const [k, v] of Object.entries(customPermissions as Record<string, unknown>)) {
      if (VALID_KEY_SET.has(k) && typeof v === 'boolean') {
        base[k as PermissionKey] = v;
      }
    }
  }
  return base;
}

export function resolveActorPermissions(actor: RbacActor | UserRole | null | undefined): PermissionMap {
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

export function hasPermission(
  actor: RbacActor | UserRole | null | undefined,
  permission: PermissionKey
): boolean {
  const map = resolveActorPermissions(actor);
  return map[permission] === true;
}

export function hasAnyPermission(
  actor: RbacActor | UserRole | null | undefined,
  permissions: readonly PermissionKey[]
): boolean {
  const map = resolveActorPermissions(actor);
  return permissions.some((p) => map[p] === true);
}

function canonicalValue(val: unknown): unknown {
  if (Array.isArray(val)) {
    return val.map(canonicalValue);
  }
  if (val && typeof val === 'object') {
    const record = val as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(record).sort()) {
      if (record[k] !== undefined) {
        out[k] = canonicalValue(record[k]);
      }
    }
    return out;
  }
  return val;
}

function canonicalEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonicalValue(a)) === JSON.stringify(canonicalValue(b));
}

const TABLE_WRITE_PERMISSIONS: Record<string, readonly PermissionKey[]> = {
  patients: ['patients.create', 'patients.edit', 'patients.archive', 'patients.delete', 'archives.restore'],
  appointments: ['appointments.create', 'appointments.edit', 'appointments.delete', 'archives.restore'],
  waitingQueue: ['waiting_room.manage', 'archives.restore'],
  consultations: ['consultations.create', 'consultations.edit', 'consultations.finalize', 'consultations.delete', 'archives.restore'],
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

export function validateSyncRbac(
  actor: RbacActor | null | undefined,
  currentDb: Record<string, unknown> | null | undefined,
  candidateDb: Record<string, unknown> | null | undefined
): { allowed: boolean; table?: string; error?: string } {
  if (!actor) {
    return { allowed: false, error: 'Acteur authentifié requis pour la synchronisation.' };
  }
  const perms = resolveActorPermissions(actor);

  for (const [tableKey, requiredAny] of Object.entries(TABLE_WRITE_PERMISSIONS)) {
    const nextVal = candidateDb?.[tableKey];
    if (nextVal === undefined) continue;
    const prevVal = currentDb?.[tableKey] ?? (tableKey === 'settings' ? {} : []);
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

export function canActorDeleteTable(actor: RbacActor | null | undefined, tableName: string): boolean {
  if (!actor) return false;
  const perms = resolveActorPermissions(actor);
  const t = String(tableName || '').trim();
  if (t === 'users') {
    return perms['users.delete'] === true;
  }
  if (perms['archives.permanent_delete'] === true) {
    return true;
  }
  const tableDeleteMap: Record<string, PermissionKey> = {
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
