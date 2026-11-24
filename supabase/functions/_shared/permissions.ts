export type UserRole = 'ADMIN' | 'DOCTOR' | 'SECRETARY';

export const VALID_ROLES: readonly UserRole[] = ['ADMIN', 'DOCTOR', 'SECRETARY'] as const;

export const ALL_PERMISSIONS = [
  'dashboard.view',

  'patients.view',
  'patients.create',
  'patients.update_basic',
  'patients.view_medical',
  'patients.update_medical',
  'patients.archive',
  'patients.delete_permanent',

  'appointments.view',
  'appointments.create',
  'appointments.update',
  'appointments.archive',
  'appointments.delete_permanent',

  'waiting_queue.view',
  'waiting_queue.create',
  'waiting_queue.update',
  'waiting_queue.call',
  'waiting_queue.archive',
  'waiting_queue.delete_permanent',

  'consultations.view',
  'consultations.create',
  'consultations.update',
  'consultations.finalize',
  'consultations.archive',
  'consultations.delete_permanent',

  'prescriptions.view',
  'prescriptions.create',
  'prescriptions.update',
  'prescriptions.print',
  'prescriptions.archive',
  'prescriptions.delete_permanent',

  'medical_history.view',
  'medical_history.create',
  'medical_history.update',
  'vitals.view',
  'vitals.create',
  'vitals.update',

  'medical_documents.view',
  'medical_documents.create',
  'medical_documents.update',
  'medical_documents.print',
  'medical_documents.archive',
  'medical_documents.delete_permanent',

  'medical_attachments.view',
  'medical_attachments.upload',
  'medical_attachments.update',
  'medical_attachments.delete',

  'clinical_templates.view',
  'clinical_templates.manage',

  'medications.view',
  'medications.create',
  'medications.update',
  'medications.archive',
  'medications.delete_permanent',

  'medical_acts.view',
  'medical_acts.manage',

  'billing.view',
  'billing.create',
  'billing.update',
  'billing.record_payment',
  'billing.print_receipt',
  'billing.archive',
  'billing.delete_permanent',

  'reports.view_basic',
  'reports.view_medical',
  'reports.view_financial',
  'reports.export',

  'messages.view',
  'messages.send',
  'messages.archive',

  'archive.view',
  'archive.restore',
  'archive.delete_permanent',

  'ai_assistant.use',
  'ai_assistant.vision_import',

  'users.view',
  'users.create',
  'users.change_role',
  'users.manage_permissions',
  'users.toggle_active',
  'users.reset_password',
  'users.delete',

  'devices.view',
  'devices.revoke',

  'settings.view',
  'settings.update',
  'security.manage',

  'license.view',
  'license.manage',

  'backups.export',
  'backups.restore',

  'audit.view',
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];
export type PermissionMap = Partial<Record<Permission, boolean>>;

const VALID_PERMISSION_SET = new Set<string>(ALL_PERMISSIONS);

export const PATIENT_MEDICAL_FIELDS = [
  'bloodGroup',
  'allergies',
  'chronicDiseases',
  'medicalHistory',
  'surgicalHistory',
  'currentTreatments',
] as const;

function buildPermissionMap(granted: readonly Permission[] | '*'): Record<Permission, boolean> {
  const out = {} as Record<Permission, boolean>;
  const grantedSet = granted === '*' ? null : new Set<string>(granted);
  for (const perm of ALL_PERMISSIONS) {
    out[perm] = grantedSet ? grantedSet.has(perm) : true;
  }
  return out;
}

export const ROLE_DEFAULT_PERMISSIONS: Record<UserRole, Record<Permission, boolean>> = {
  ADMIN: buildPermissionMap('*'),
  DOCTOR: buildPermissionMap([
    'dashboard.view',
    'patients.view',
    'patients.create',
    'patients.update_basic',
    'patients.view_medical',
    'patients.update_medical',
    'patients.archive',
    'appointments.view',
    'appointments.create',
    'appointments.update',
    'appointments.archive',
    'waiting_queue.view',
    'waiting_queue.create',
    'waiting_queue.update',
    'waiting_queue.call',
    'waiting_queue.archive',
    'consultations.view',
    'consultations.create',
    'consultations.update',
    'consultations.finalize',
    'consultations.archive',
    'prescriptions.view',
    'prescriptions.create',
    'prescriptions.update',
    'prescriptions.print',
    'prescriptions.archive',
    'medical_history.view',
    'medical_history.create',
    'medical_history.update',
    'vitals.view',
    'vitals.create',
    'vitals.update',
    'medical_documents.view',
    'medical_documents.create',
    'medical_documents.update',
    'medical_documents.print',
    'medical_documents.archive',
    'medical_attachments.view',
    'medical_attachments.upload',
    'medical_attachments.update',
    'clinical_templates.view',
    'clinical_templates.manage',
    'medications.view',
    'medications.create',
    'medications.update',
    'medications.archive',
    'medical_acts.view',
    'billing.view',
    'billing.create',
    'billing.update',
    'billing.record_payment',
    'billing.print_receipt',
    'reports.view_basic',
    'reports.view_medical',
    'reports.export',
    'messages.view',
    'messages.send',
    'messages.archive',
    'archive.view',
    'archive.restore',
    'ai_assistant.use',
    'ai_assistant.vision_import',
    'license.view',
  ]),
  SECRETARY: buildPermissionMap([
    'dashboard.view',
    'patients.view',
    'patients.create',
    'patients.update_basic',
    'appointments.view',
    'appointments.create',
    'appointments.update',
    'appointments.archive',
    'waiting_queue.view',
    'waiting_queue.create',
    'waiting_queue.update',
    'waiting_queue.call',
    'waiting_queue.archive',
    'medical_acts.view',
    'billing.view',
    'billing.create',
    'billing.update',
    'billing.record_payment',
    'billing.print_receipt',
    'reports.view_basic',
    'messages.view',
    'messages.send',
    'ai_assistant.use',
    'ai_assistant.vision_import',
    'license.view',
  ]),
};

export type EditionScope = 'SINGLE_USER' | 'MULTI_USER';

export const MULTI_USER_ONLY_PERMISSIONS: ReadonlySet<Permission> = new Set([
  'users.view',
  'users.create',
  'users.change_role',
  'users.manage_permissions',
  'users.toggle_active',
  'users.reset_password',
  'users.delete',
]);

export interface ActorPermissionsContext {
  role: UserRole;
  permissions?: PermissionMap | null;
  effectivePermissions?: Record<string, boolean> | null;
  clinicEdition?: EditionScope | null;
}

export function isValidRole(role: unknown): role is UserRole {
  return typeof role === 'string' && (VALID_ROLES as readonly string[]).includes(role);
}

export function parsePermissionsJson(raw: unknown): PermissionMap {
  if (!raw) return {};
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out: PermissionMap = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (VALID_PERMISSION_SET.has(k) && typeof v === 'boolean') {
      out[k as Permission] = v;
    }
  }
  return out;
}

export function resolveEffectivePermissions(
  roleOrActor: ActorPermissionsContext | UserRole,
  explicitOverrides?: unknown
): Record<Permission, boolean> {
  const role: UserRole =
    typeof roleOrActor === 'string'
      ? isValidRole(roleOrActor)
        ? roleOrActor
        : 'SECRETARY'
      : isValidRole(roleOrActor.role)
      ? roleOrActor.role
      : 'SECRETARY';

  const resolved = { ...ROLE_DEFAULT_PERMISSIONS[role] };
  const overrides = parsePermissionsJson(
    explicitOverrides !== undefined
      ? explicitOverrides
      : typeof roleOrActor === 'object'
      ? roleOrActor.permissions
      : undefined
  );
  for (const [k, v] of Object.entries(overrides)) {
    if (typeof v === 'boolean') {
      resolved[k as Permission] = v;
    }
  }
  if (role === 'ADMIN') {
    resolved['users.view'] = true;
    resolved['users.change_role'] = true;
    resolved['users.manage_permissions'] = true;
    resolved['settings.view'] = true;
  }
  if (typeof roleOrActor === 'object' && roleOrActor.clinicEdition === 'SINGLE_USER') {
    for (const perm of MULTI_USER_ONLY_PERMISSIONS) {
      resolved[perm] = false;
    }
  }
  return resolved;
}

export function hasPermission(
  actor: ActorPermissionsContext | UserRole | null | undefined,
  permission: Permission
): boolean {
  if (!actor) return false;
  if (
    typeof actor === 'object' &&
    actor.clinicEdition === 'SINGLE_USER' &&
    MULTI_USER_ONLY_PERMISSIONS.has(permission)
  ) {
    return false;
  }
  if (
    typeof actor === 'object' &&
    actor.effectivePermissions &&
    typeof actor.effectivePermissions[permission] === 'boolean'
  ) {
    return Boolean(actor.effectivePermissions[permission]);
  }
  return Boolean(resolveEffectivePermissions(actor)[permission]);
}
