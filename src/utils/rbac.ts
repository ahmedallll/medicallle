/**
 * MediFlow DZ — Centralized Role-Based Access Control (RBAC) Matrix
 * Mirrors electron/rbac.cjs and supabase/functions/_shared/rbac.ts exactly.
 */

import type { UserRole } from '../types';

export const USER_ROLES: readonly UserRole[] = ['ADMIN', 'DOCTOR', 'SECRETARY'] as const;

export const PERMISSION_KEYS = [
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
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type PermissionMap = Record<PermissionKey, boolean>;
export type CustomPermissionsOverride = Partial<Record<PermissionKey, boolean>>;

export interface RbacActor {
  role?: UserRole | string | null;
  permissions?: Partial<Record<PermissionKey, boolean>> | null;
  customPermissions?: CustomPermissionsOverride | null;
}

export interface PermissionDefinition {
  key: PermissionKey;
  group:
    | 'patients'
    | 'appointments'
    | 'waiting_room'
    | 'clinical'
    | 'documents'
    | 'billing'
    | 'communication'
    | 'archives'
    | 'administration';
  labelFr: string;
  labelAr: string;
}

export const PERMISSION_DEFINITIONS: readonly PermissionDefinition[] = [
  { key: 'patients.view', group: 'patients', labelFr: 'Consulter les patients', labelAr: 'عرض ملفات المرضى' },
  { key: 'patients.create', group: 'patients', labelFr: 'Créer des patients', labelAr: 'إضافة مرضى جدد' },
  { key: 'patients.edit', group: 'patients', labelFr: 'Modifier les fiches patients', labelAr: 'تعديل بيانات المرضى' },
  { key: 'patients.archive', group: 'patients', labelFr: 'Archiver des patients', labelAr: 'أرشفة المرضى' },
  { key: 'patients.delete', group: 'patients', labelFr: 'Supprimer des patients', labelAr: 'حذف المرضى' },

  { key: 'appointments.view', group: 'appointments', labelFr: 'Voir le planning RDV', labelAr: 'عرض المواعيد' },
  { key: 'appointments.create', group: 'appointments', labelFr: 'Créer des RDV', labelAr: 'إضافة مواعيد' },
  { key: 'appointments.edit', group: 'appointments', labelFr: 'Modifier le statut / RDV', labelAr: 'تعديل المواعيد' },
  { key: 'appointments.delete', group: 'appointments', labelFr: 'Supprimer des RDV', labelAr: 'حذف المواعيد' },

  { key: 'waiting_room.view', group: 'waiting_room', labelFr: "Voir la salle d'attente", labelAr: 'عرض قاعة الانتظار' },
  { key: 'waiting_room.manage', group: 'waiting_room', labelFr: "Gérer la file d'attente", labelAr: 'تسيير قائمة الانتظار' },

  { key: 'consultations.view', group: 'clinical', labelFr: 'Voir les consultations', labelAr: 'عرض الفحوصات الطبية' },
  { key: 'consultations.create', group: 'clinical', labelFr: 'Créer des consultations', labelAr: 'إضافة فحوصات طبية' },
  { key: 'consultations.edit', group: 'clinical', labelFr: 'Modifier des consultations', labelAr: 'تعديل الفحوصات' },
  { key: 'consultations.finalize', group: 'clinical', labelFr: 'Finaliser des consultations', labelAr: 'اعتماد الفحوصات' },
  { key: 'consultations.delete', group: 'clinical', labelFr: 'Supprimer des consultations', labelAr: 'حذف الفحوصات' },

  { key: 'prescriptions.view', group: 'clinical', labelFr: 'Voir les ordonnances', labelAr: 'عرض الوصفات الطبية' },
  { key: 'prescriptions.create', group: 'clinical', labelFr: 'Créer des ordonnances', labelAr: 'تحرير وصفات طبية' },
  { key: 'prescriptions.edit', group: 'clinical', labelFr: 'Modifier des ordonnances', labelAr: 'تعديل الوصفات الطبية' },
  { key: 'prescriptions.delete', group: 'clinical', labelFr: 'Supprimer des ordonnances', labelAr: 'حذف الوصفات الطبية' },

  { key: 'medical_history.view', group: 'clinical', labelFr: "Voir l'historique médical", labelAr: 'عرض السوابق الطبية' },
  { key: 'medical_history.edit', group: 'clinical', labelFr: "Modifier l'historique médical", labelAr: 'تعديل السوابق الطبية' },
  { key: 'vitals.view', group: 'clinical', labelFr: 'Voir les constantes vitales', labelAr: 'عرض المؤشرات الحيوية' },
  { key: 'vitals.edit', group: 'clinical', labelFr: 'Saisir les constantes vitales', labelAr: 'إدخال المؤشرات الحيوية' },

  { key: 'medications.view', group: 'clinical', labelFr: 'Consulter les médicaments & actes', labelAr: 'عرض الأدوية والأعمال الطبية' },
  { key: 'medications.manage', group: 'clinical', labelFr: 'Gérer les médicaments & actes', labelAr: 'إدارة الأدوية والأعمال الطبية' },
  { key: 'clinical_templates.view', group: 'clinical', labelFr: 'Voir les modèles & bilans', labelAr: 'عرض النماذج والتحاليل' },
  { key: 'clinical_templates.manage', group: 'clinical', labelFr: 'Gérer les modèles & bilans', labelAr: 'إدارة النماذج والتحاليل' },

  { key: 'medical_documents.view', group: 'documents', labelFr: 'Voir les documents & imagerie', labelAr: 'عرض الوثائق والأشعة' },
  { key: 'medical_documents.create', group: 'documents', labelFr: 'Créer / importer des documents', labelAr: 'إضافة / رفع الوثائق الطبية' },
  { key: 'medical_documents.delete', group: 'documents', labelFr: 'Supprimer des documents', labelAr: 'حذف الوثائق الطبية' },

  { key: 'billing.view', group: 'billing', labelFr: 'Voir la caisse & factures', labelAr: 'عرض الفواتير والصندوق' },
  { key: 'billing.create', group: 'billing', labelFr: 'Créer des factures', labelAr: 'إنشاء فواتير' },
  { key: 'billing.collect_payment', group: 'billing', labelFr: 'Encaisser des paiements', labelAr: 'تحصيل المدفوعات' },
  { key: 'billing.delete', group: 'billing', labelFr: 'Supprimer des factures', labelAr: 'حذف الفواتير' },

  { key: 'messages.view', group: 'communication', labelFr: 'Lire la messagerie interne', labelAr: 'قراءة الرسائل الداخلية' },
  { key: 'messages.send', group: 'communication', labelFr: 'Envoyer des messages internes', labelAr: 'إرسال رسائل داخلية' },
  { key: 'statistics.view', group: 'communication', labelFr: 'Voir les statistiques du cabinet', labelAr: 'عرض إحصائيات العيادة' },

  { key: 'archives.view', group: 'archives', labelFr: 'Consulter les archives', labelAr: 'عرض الأرشيف' },
  { key: 'archives.restore', group: 'archives', labelFr: 'Restaurer depuis les archives', labelAr: 'استرجاع من الأرشيف' },
  { key: 'archives.permanent_delete', group: 'archives', labelFr: 'Purge définitive des archives', labelAr: 'الحذف النهائي من الأرشيف' },

  { key: 'users.view', group: 'administration', labelFr: 'Voir les utilisateurs', labelAr: 'عرض المستخدمين' },
  { key: 'users.create', group: 'administration', labelFr: 'Créer des comptes employés', labelAr: 'إنشاء حسابات موظفين' },
  { key: 'users.manage_status', group: 'administration', labelFr: 'Activer / désactiver des comptes', labelAr: 'تفعيل / تعطيل الحسابات' },
  { key: 'users.manage_permissions', group: 'administration', labelFr: 'Gérer les rôles & permissions', labelAr: 'إدارة الأدوار والصلاحيات' },
  { key: 'users.reset_password', group: 'administration', labelFr: 'Réinitialiser les mots de passe', labelAr: 'إعادة تعيين كلمات المرور' },
  { key: 'users.delete', group: 'administration', labelFr: 'Supprimer des comptes', labelAr: 'حذف حسابات المستخدمين' },
  { key: 'devices.view', group: 'administration', labelFr: 'Voir les postes connectés', labelAr: 'عرض الأجهزة المتصلة' },
  { key: 'devices.revoke', group: 'administration', labelFr: 'Révoquer un poste', labelAr: 'إلغاء ترخيص جهاز' },
  { key: 'audit_logs.view', group: 'administration', labelFr: "Consulter le journal d'audit", labelAr: 'عرض سجل التدقيق الأمني' },
  { key: 'settings.view', group: 'administration', labelFr: 'Voir les paramètres du cabinet', labelAr: 'عرض إعدادات العيادة' },
  { key: 'settings.edit', group: 'administration', labelFr: 'Modifier les paramètres du cabinet', labelAr: 'تعديل إعدادات العيادة' },
  { key: 'settings.backup', group: 'administration', labelFr: 'Exporter des sauvegardes', labelAr: 'تصدير النسخ الاحتياطية' },
  { key: 'settings.restore', group: 'administration', labelFr: 'Restaurer des sauvegardes', labelAr: 'استعادة النسخ الاحتياطية' },
  { key: 'license.manage', group: 'administration', labelFr: 'Gérer la licence clinique', labelAr: 'إدارة رخصة العيادة' },
  { key: 'device.reset', group: 'administration', labelFr: "Réinitialiser l'appareil", labelAr: 'إعادة ضبط الجهاز' },
];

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

const VALID_KEY_SET = new Set<string>(PERMISSION_KEYS);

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

export function resolveActorPermissions(actor: RbacActor | UserRole | string | null | undefined): PermissionMap {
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

export function hasPermission(
  actor: RbacActor | UserRole | string | null | undefined,
  permission: PermissionKey
): boolean {
  const map = resolveActorPermissions(actor);
  return map[permission] === true;
}

export function hasAnyPermission(
  actor: RbacActor | UserRole | string | null | undefined,
  permissions: readonly PermissionKey[]
): boolean {
  const map = resolveActorPermissions(actor);
  return permissions.some((p) => map[p] === true);
}

export function hasAllPermissions(
  actor: RbacActor | UserRole | string | null | undefined,
  permissions: readonly PermissionKey[]
): boolean {
  const map = resolveActorPermissions(actor);
  return permissions.every((p) => map[p] === true);
}

export const MODULE_REQUIRED_PERMISSIONS: Record<string, readonly PermissionKey[]> = {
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

export function canAccessModule(
  actor: RbacActor | UserRole | string | null | undefined,
  moduleId: string
): boolean {
  if (!actor) return false;
  const req = MODULE_REQUIRED_PERMISSIONS[moduleId];
  if (!req || req.length === 0) return true;
  return hasAnyPermission(actor, req);
}
