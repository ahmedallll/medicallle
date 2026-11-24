/**
 * MediFlow DZ — Canonical RBAC Permission Registry & Sanitization Helpers (Frontend ESM)
 * Single source of truth for default role permissions, effective permission resolution,
 * module access checks, patient PHI field redaction, and AI scope filtering.
 */

import type { DatabaseSchema, Patient, ProductEdition, UserAccount, UserRole } from '../types';
import { normalizeProductEdition } from '../config/brand';

export const VALID_ROLES: readonly UserRole[] = ['ADMIN', 'DOCTOR', 'SECRETARY'] as const;

export const SINGLE_USER_BLOCKED_PERMISSIONS = [
  'users.view',
  'users.create',
  'users.change_role',
  'users.manage_permissions',
  'users.toggle_active',
  'users.reset_password',
  'users.delete',
] as const;

const SINGLE_USER_BLOCKED_SET = new Set<string>(SINGLE_USER_BLOCKED_PERMISSIONS);

export const ALL_PERMISSIONS = [
  // Dashboard
  'dashboard.view',

  // Patients
  'patients.view',
  'patients.create',
  'patients.update_basic',
  'patients.view_medical',
  'patients.update_medical',
  'patients.archive',
  'patients.delete_permanent',

  // Appointments
  'appointments.view',
  'appointments.create',
  'appointments.update',
  'appointments.archive',
  'appointments.delete_permanent',

  // Waiting queue & TV
  'waiting_queue.view',
  'waiting_queue.create',
  'waiting_queue.update',
  'waiting_queue.call',
  'waiting_queue.archive',
  'waiting_queue.delete_permanent',

  // Consultations
  'consultations.view',
  'consultations.create',
  'consultations.update',
  'consultations.finalize',
  'consultations.archive',
  'consultations.delete_permanent',

  // Prescriptions
  'prescriptions.view',
  'prescriptions.create',
  'prescriptions.update',
  'prescriptions.print',
  'prescriptions.archive',
  'prescriptions.delete_permanent',

  // Patient Medical History & Vitals
  'medical_history.view',
  'medical_history.create',
  'medical_history.update',
  'vitals.view',
  'vitals.create',
  'vitals.update',

  // Medical Documents
  'medical_documents.view',
  'medical_documents.create',
  'medical_documents.update',
  'medical_documents.print',
  'medical_documents.archive',
  'medical_documents.delete_permanent',

  // Medical Imaging & Attachments
  'medical_attachments.view',
  'medical_attachments.upload',
  'medical_attachments.update',
  'medical_attachments.delete',

  // Clinical Templates
  'clinical_templates.view',
  'clinical_templates.manage',

  // Medications Catalogue
  'medications.view',
  'medications.create',
  'medications.update',
  'medications.archive',
  'medications.delete_permanent',

  // Medical Acts
  'medical_acts.view',
  'medical_acts.manage',

  // Billing & Payments
  'billing.view',
  'billing.create',
  'billing.update',
  'billing.record_payment',
  'billing.print_receipt',
  'billing.archive',
  'billing.delete_permanent',

  // Statistics & Reports
  'reports.view_basic',
  'reports.view_medical',
  'reports.view_financial',
  'reports.export',

  // Internal Messages
  'messages.view',
  'messages.send',
  'messages.archive',

  // Archives
  'archive.view',
  'archive.restore',
  'archive.delete_permanent',

  // AI Assistant & Vision Import
  'ai_assistant.use',
  'ai_assistant.vision_import',

  // Administration: Users, Devices, Settings, Security, License, Backups, Audit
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

export const PATIENT_MEDICAL_FIELDS = [
  'bloodGroup',
  'allergies',
  'chronicDiseases',
  'medicalHistory',
  'surgicalHistory',
  'currentTreatments',
] as const;

export const CLINICAL_SYNC_TABLES = [
  'consultations',
  'prescriptions',
  'patientMedicalHistories',
  'patientVitalEntries',
  'medicalDocuments',
  'medicalAttachments',
  'clinicalTemplates',
] as const;

function buildPermissionMap(
  granted: readonly Permission[] | '*'
): Record<Permission, boolean> {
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

export interface PermissionActorLike {
  role?: UserRole | string | null;
  permissions?: PermissionMap | Record<string, boolean> | null;
  effectivePermissions?: Record<string, boolean> | null;
  clinicEdition?: ProductEdition | string | null;
  edition?: ProductEdition | string | null;
}

export function isValidRole(role: unknown): role is UserRole {
  return typeof role === 'string' && (VALID_ROLES as readonly string[]).includes(role);
}

export function sanitizePermissionOverrides(raw: unknown): PermissionMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const validSet = new Set<string>(ALL_PERMISSIONS);
  const out: PermissionMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (validSet.has(k) && typeof v === 'boolean') {
      out[k as Permission] = v;
    }
  }
  return out;
}

export function resolveEffectivePermissions(
  actorOrRole: PermissionActorLike | UserRole | null | undefined,
  explicitOverrides?: PermissionMap | Record<string, boolean> | null,
  options?: { clinicEdition?: ProductEdition | string | null }
): Record<Permission, boolean> {
  if (!actorOrRole) {
    return buildPermissionMap([]);
  }
  const role: UserRole =
    typeof actorOrRole === 'string'
      ? isValidRole(actorOrRole)
        ? actorOrRole
        : 'SECRETARY'
      : isValidRole(actorOrRole.role)
      ? actorOrRole.role
      : 'SECRETARY';

  // Start from role defaults
  const resolved = { ...ROLE_DEFAULT_PERMISSIONS[role] };

  // ADMIN retains full governance unless explicitly overridden, wait: for ADMIN all base perms are true,
  // but ensure ADMIN always retains admin governance safety (never lock out ADMIN from users.manage_permissions).
  const overrides = sanitizePermissionOverrides(
    explicitOverrides ??
      (typeof actorOrRole === 'object' ? actorOrRole.permissions : undefined)
  );

  for (const [key, val] of Object.entries(overrides)) {
    if (typeof val === 'boolean') {
      resolved[key as Permission] = val;
    }
  }

  // If server returned precomputed effectivePermissions for ADMIN/others, still honor overrides
  if (role === 'ADMIN') {
    resolved['users.view'] = true;
    resolved['users.change_role'] = true;
    resolved['users.manage_permissions'] = true;
    resolved['settings.view'] = true;
  }

  const edition = normalizeProductEdition(
    options?.clinicEdition ??
      (typeof actorOrRole === 'object' ? actorOrRole.clinicEdition ?? actorOrRole.edition : undefined)
  );
  if (edition === 'SINGLE_USER') {
    for (const blocked of SINGLE_USER_BLOCKED_PERMISSIONS) {
      resolved[blocked] = false;
    }
  }

  return resolved;
}

export function hasPermission(
  actor: PermissionActorLike | UserRole | null | undefined,
  permission: Permission
): boolean {
  if (!actor) return false;
  if (
    typeof actor === 'object' &&
    normalizeProductEdition(actor.clinicEdition ?? actor.edition) === 'SINGLE_USER' &&
    SINGLE_USER_BLOCKED_SET.has(permission)
  ) {
    return false;
  }
  if (typeof actor === 'object' && actor.effectivePermissions && typeof actor.effectivePermissions[permission] === 'boolean') {
    return Boolean(actor.effectivePermissions[permission]);
  }
  const map = resolveEffectivePermissions(actor);
  return Boolean(map[permission]);
}

export function hasAnyPermission(
  actor: PermissionActorLike | UserRole | null | undefined,
  permissions: readonly Permission[]
): boolean {
  return permissions.some((p) => hasPermission(actor, p));
}

export function hasAllPermissions(
  actor: PermissionActorLike | UserRole | null | undefined,
  permissions: readonly Permission[]
): boolean {
  return permissions.every((p) => hasPermission(actor, p));
}

export const MODULE_ACCESS_PERMISSIONS: Record<string, readonly Permission[]> = {
  dashboard: ['dashboard.view'],
  patients: ['patients.view'],
  consultations: ['consultations.view'],
  prescriptions: ['prescriptions.view'],
  medications: ['medications.view'],
  appointments: ['appointments.view'],
  waiting_room: ['waiting_queue.view'],
  documents: ['medical_documents.view'],
  billing: ['billing.view'],
  statistics: ['reports.view_medical', 'reports.view_financial'],
  messages: ['messages.view'],
  archives: ['archive.view'],
  settings: ['settings.view'],
  users: ['users.view'],
  devices: ['devices.view'],
  about_license: ['license.view'],
};

export function canAccessModule(
  actor: PermissionActorLike | UserRole | null | undefined,
  moduleId: string
): boolean {
  if (!actor) return false;
  if (
    moduleId === 'users' &&
    typeof actor === 'object' &&
    normalizeProductEdition(actor.clinicEdition ?? actor.edition) === 'SINGLE_USER'
  ) {
    return false;
  }
  const required = MODULE_ACCESS_PERMISSIONS[moduleId];
  if (!required || required.length === 0) return false;
  return hasAnyPermission(actor, required);
}

export function getDefaultModuleForActor(
  actor: PermissionActorLike | UserRole | null | undefined
): string {
  const candidateOrder = [
    'dashboard',
    'patients',
    'appointments',
    'waiting_room',
    'billing',
    'consultations',
    'messages',
    'about_license',
  ];
  for (const mod of candidateOrder) {
    if (canAccessModule(actor, mod)) return mod;
  }
  return 'about_license';
}

export function sanitizePatientForActor(
  patient: Patient,
  actor: PermissionActorLike | UserRole | null | undefined
): Patient {
  if (hasPermission(actor, 'patients.view_medical')) {
    return patient;
  }
  const {
    bloodGroup: _bg,
    allergies: _al,
    chronicDiseases: _cd,
    medicalHistory: _mh,
    surgicalHistory: _sh,
    currentTreatments: _ct,
    ...basicPatient
  } = patient;
  return basicPatient;
}

export function sanitizeDatabaseForActor(
  db: DatabaseSchema,
  actor: PermissionActorLike | UserRole | null | undefined
): DatabaseSchema {
  if (!db) return db;
  const canViewPat = hasPermission(actor, 'patients.view');
  const canViewMedPat = hasPermission(actor, 'patients.view_medical');
  const canViewCons = hasPermission(actor, 'consultations.view');
  const canViewRx = hasPermission(actor, 'prescriptions.view');
  const canViewMeds = hasPermission(actor, 'medications.view');
  const canViewAppts = hasPermission(actor, 'appointments.view');
  const canViewQueue = hasPermission(actor, 'waiting_queue.view');
  const canViewDocs = hasPermission(actor, 'medical_documents.view');
  const canViewActs = hasPermission(actor, 'medical_acts.view');
  const canViewBilling = hasPermission(actor, 'billing.view');
  const canViewMsgs = hasPermission(actor, 'messages.view');
  const canViewHist = hasPermission(actor, 'medical_history.view');
  const canViewVitals = hasPermission(actor, 'vitals.view');
  const canViewTpl = hasPermission(actor, 'clinical_templates.view');
  const canViewAtt = hasPermission(actor, 'medical_attachments.view');

  return {
    ...db,
    patients: canViewPat
      ? (db.patients || []).map((p) => (canViewMedPat ? p : sanitizePatientForActor(p, actor)))
      : [],
    consultations: canViewCons ? db.consultations || [] : [],
    prescriptions: canViewRx ? db.prescriptions || [] : [],
    medications: canViewMeds ? db.medications || [] : [],
    appointments: canViewAppts ? db.appointments || [] : [],
    waitingQueue: canViewQueue ? db.waitingQueue || [] : [],
    medicalDocuments: canViewDocs ? db.medicalDocuments || [] : [],
    medicalActs: canViewActs ? db.medicalActs || [] : [],
    billingRecords: canViewBilling ? db.billingRecords || [] : [],
    internalMessages: canViewMsgs ? db.internalMessages || [] : [],
    patientMedicalHistories: canViewHist ? db.patientMedicalHistories || [] : [],
    patientVitalEntries: canViewVitals ? db.patientVitalEntries || [] : [],
    clinicalTemplates: canViewTpl ? db.clinicalTemplates || [] : [],
    medicalAttachments: canViewAtt ? db.medicalAttachments || [] : [],
    labCatalogues: canViewDocs || canViewCons ? db.labCatalogues || [] : [],
    labPanels: canViewDocs || canViewCons ? db.labPanels || [] : [],
  };
}

export function getAllowedVisionCategoriesForActor(
  actor: PermissionActorLike | UserRole | null | undefined
): Set<string> {
  const allowed = new Set<string>();
  if (!hasPermission(actor, 'ai_assistant.vision_import')) return allowed;

  if (hasPermission(actor, 'patients.create') || hasPermission(actor, 'patients.update_basic')) {
    allowed.add('patients');
  }
  if (hasPermission(actor, 'appointments.create')) {
    allowed.add('appointments');
  }
  if (hasPermission(actor, 'billing.create') || hasPermission(actor, 'billing.record_payment')) {
    allowed.add('payments');
  }
  if (hasPermission(actor, 'consultations.create')) {
    allowed.add('consultations');
  }
  if (hasPermission(actor, 'prescriptions.create')) {
    allowed.add('prescriptions');
  }
  if (hasPermission(actor, 'medical_documents.create')) {
    allowed.add('documents');
  }
  if (hasPermission(actor, 'vitals.create')) {
    allowed.add('vitals');
  }
  if (hasPermission(actor, 'medical_history.create')) {
    allowed.add('histories');
  }
  if (hasPermission(actor, 'medications.create')) {
    allowed.add('medications');
    allowed.add('medicines');
  }
  if (hasPermission(actor, 'medical_acts.manage')) {
    allowed.add('acts');
  }
  return allowed;
}

export interface PermissionGroupMeta {
  id: string;
  labelFr: string;
  labelAr: string;
  permissions: Array<{
    key: Permission;
    labelFr: string;
    labelAr: string;
    sensitive?: boolean;
  }>;
}

export const PERMISSION_GROUPS: PermissionGroupMeta[] = [
  {
    id: 'patients',
    labelFr: 'Dossiers Patients',
    labelAr: 'ملفات المرضى',
    permissions: [
      { key: 'patients.view', labelFr: 'Voir identité & coordonnées patients', labelAr: 'عرض هوية ومعلومات الاتصال' },
      { key: 'patients.create', labelFr: 'Créer un patient', labelAr: 'إضافة مريض جديد' },
      { key: 'patients.update_basic', labelFr: 'Modifier identité & contact', labelAr: 'تعديل الهوية والاتصال' },
      { key: 'patients.view_medical', labelFr: 'Voir données médicales (allergies, pathologies, antécédents)', labelAr: 'عرض البيانات الطبية السرية', sensitive: true },
      { key: 'patients.update_medical', labelFr: 'Modifier données médicales du patient', labelAr: 'تعديل البيانات الطبية للمريض', sensitive: true },
      { key: 'patients.archive', labelFr: 'Archiver un patient', labelAr: 'أرشفة مريض', sensitive: true },
    ],
  },
  {
    id: 'scheduling',
    labelFr: 'Rendez-vous & Salle d\'attente',
    labelAr: 'المواعيد وقاعة الانتظار',
    permissions: [
      { key: 'appointments.view', labelFr: 'Voir les rendez-vous', labelAr: 'عرض المواعيد' },
      { key: 'appointments.create', labelFr: 'Créer un rendez-vous', labelAr: 'إضافة موعد' },
      { key: 'appointments.update', labelFr: 'Modifier / statut rendez-vous', labelAr: 'تعديل حالة الموعد' },
      { key: 'appointments.archive', labelFr: 'Archiver un rendez-vous', labelAr: 'أرشفة موعد' },
      { key: 'waiting_queue.view', labelFr: 'Voir la salle d\'attente & écran TV', labelAr: 'عرض قاعة الانتظار والشاشة' },
      { key: 'waiting_queue.create', labelFr: 'Enregistrer arrivée patient', labelAr: 'تسجيل وصول مريض' },
      { key: 'waiting_queue.update', labelFr: 'Modifier priorité / statut attente', labelAr: 'تعديل الأولوية والحالة' },
      { key: 'waiting_queue.call', labelFr: 'Appeler patient suivant', labelAr: 'نداء المريض التالي' },
      { key: 'waiting_queue.archive', labelFr: 'Retirer de la file d\'attente', labelAr: 'سحب من قاعة الانتظار' },
    ],
  },
  {
    id: 'clinical',
    labelFr: 'Acte Médical (Consultations, Ordonnances, Documents, Imagerie)',
    labelAr: 'العمل الطبي (الاستشارات، الوصفات، الوثائق، الأشعة)',
    permissions: [
      { key: 'consultations.view', labelFr: 'Voir les consultations', labelAr: 'عرض الاستشارات', sensitive: true },
      { key: 'consultations.create', labelFr: 'Créer une consultation', labelAr: 'إنشاء استشارة', sensitive: true },
      { key: 'consultations.update', labelFr: 'Modifier brouillon / addendum consultation', labelAr: 'تعديل استشارة', sensitive: true },
      { key: 'consultations.finalize', labelFr: 'Clôturer une consultation', labelAr: 'إغلاق استشارة', sensitive: true },
      { key: 'consultations.archive', labelFr: 'Archiver une consultation', labelAr: 'أرشفة استشارة', sensitive: true },
      { key: 'prescriptions.view', labelFr: 'Voir les ordonnances', labelAr: 'عرض الوصفات الطبية', sensitive: true },
      { key: 'prescriptions.create', labelFr: 'Créer une ordonnance', labelAr: 'تحرير وصفة طبية', sensitive: true },
      { key: 'prescriptions.update', labelFr: 'Modifier une ordonnance', labelAr: 'تعديل وصفة طبية', sensitive: true },
      { key: 'prescriptions.print', labelFr: 'Imprimer une ordonnance', labelAr: 'طباعة وصفة طبية', sensitive: true },
      { key: 'prescriptions.archive', labelFr: 'Archiver une ordonnance', labelAr: 'أرشفة وصفة طبية', sensitive: true },
      { key: 'medical_history.view', labelFr: 'Voir antécédents structurés', labelAr: 'عرض السوابق المرضية', sensitive: true },
      { key: 'medical_history.create', labelFr: 'Ajouter antécédents', labelAr: 'إضافة سوابق مرضية', sensitive: true },
      { key: 'medical_history.update', labelFr: 'Modifier antécédents', labelAr: 'تعديل السوابق المرضية', sensitive: true },
      { key: 'vitals.view', labelFr: 'Voir constantes vitales', labelAr: 'عرض المؤشرات الحيوية', sensitive: true },
      { key: 'vitals.create', labelFr: 'Saisir constantes vitales', labelAr: 'إدخال المؤشرات الحيوية', sensitive: true },
      { key: 'vitals.update', labelFr: 'Modifier constantes vitales', labelAr: 'تعديل المؤشرات الحيوية', sensitive: true },
      { key: 'medical_documents.view', labelFr: 'Voir documents médicaux', labelAr: 'عرض الوثائق الطبية', sensitive: true },
      { key: 'medical_documents.create', labelFr: 'Créer certificats / bilans', labelAr: 'إنشاء شهادات وتقارير', sensitive: true },
      { key: 'medical_documents.update', labelFr: 'Modifier documents médicaux', labelAr: 'تعديل الوثائق الطبية', sensitive: true },
      { key: 'medical_documents.print', labelFr: 'Imprimer documents médicaux', labelAr: 'طباعة الوثائق الطبية', sensitive: true },
      { key: 'medical_attachments.view', labelFr: 'Consulter imagerie & pièces jointes', labelAr: 'عرض الأشعة والمرفقات', sensitive: true },
      { key: 'medical_attachments.upload', labelFr: 'Téléverser imagerie & PDF', labelAr: 'رفع ملفات الأشعة', sensitive: true },
      { key: 'medical_attachments.delete', labelFr: 'Supprimer pièces jointes médicales', labelAr: 'حذف المرفقات الطبية', sensitive: true },
      { key: 'clinical_templates.view', labelFr: 'Voir modèles cliniques', labelAr: 'عرض النماذج الطبية' },
      { key: 'clinical_templates.manage', labelFr: 'Gérer modèles cliniques', labelAr: 'إدارة النماذج الطبية' },
      { key: 'medications.view', labelFr: 'Consulter catalogue médicaments', labelAr: 'عرض قائمة الأدوية' },
      { key: 'medications.create', labelFr: 'Ajouter médicaments', labelAr: 'إضافة أدوية' },
      { key: 'medications.update', labelFr: 'Modifier / favoris médicaments', labelAr: 'تعديل الأدوية' },
      { key: 'medications.archive', labelFr: 'Archiver médicaments', labelAr: 'أرشفة الأدوية' },
    ],
  },
  {
    id: 'billing_reports',
    labelFr: 'Caisse, Facturation & Statistiques',
    labelAr: 'الفوترة، الدفع والإحصائيات',
    permissions: [
      { key: 'medical_acts.view', labelFr: 'Consulter tarifs des actes', labelAr: 'عرض تسعيرة الأعمال الطبية' },
      { key: 'medical_acts.manage', labelFr: 'Gérer tarifs des actes médicaux', labelAr: 'إدارة تسعيرة الأعمال الطبية', sensitive: true },
      { key: 'billing.view', labelFr: 'Voir factures et paiements', labelAr: 'عرض الفواتير والمدفوعات' },
      { key: 'billing.create', labelFr: 'Créer une facture', labelAr: 'إنشاء فاتورة' },
      { key: 'billing.update', labelFr: 'Modifier une facture', labelAr: 'تعديل فاتورة' },
      { key: 'billing.record_payment', labelFr: 'Encaisser un paiement / dette', labelAr: 'تسجيل دفعة مالية' },
      { key: 'billing.print_receipt', labelFr: 'Imprimer un reçu de paiement', labelAr: 'طباعة وصل الدفع' },
      { key: 'billing.archive', labelFr: 'Archiver une facture', labelAr: 'أرشفة فاتورة', sensitive: true },
      { key: 'reports.view_basic', labelFr: 'Voir indicateurs basiques accueil', labelAr: 'عرض مؤشرات الاستقبال الأساسية' },
      { key: 'reports.view_medical', labelFr: 'Voir statistiques d\'activité médicale', labelAr: 'عرض الإحصائيات الطبية', sensitive: true },
      { key: 'reports.view_financial', labelFr: 'Voir recettes financières globales', labelAr: 'عرض الإحصائيات المالية', sensitive: true },
      { key: 'reports.export', labelFr: 'Exporter les rapports', labelAr: 'تصدير التقارير', sensitive: true },
    ],
  },
  {
    id: 'collaboration_ai',
    labelFr: 'Messagerie, Archives & Assistant IA',
    labelAr: 'المراسلة، الأرشيف والمساعد الذكي',
    permissions: [
      { key: 'messages.view', labelFr: 'Lire la messagerie interne', labelAr: 'قراءة الرسائل الداخلية' },
      { key: 'messages.send', labelFr: 'Envoyer des messages internes', labelAr: 'إرسال رسائل داخلية' },
      { key: 'messages.archive', labelFr: 'Archiver des messages', labelAr: 'أرشفة الرسائل' },
      { key: 'archive.view', labelFr: 'Consulter la corbeille / archives', labelAr: 'عرض الأرشيف', sensitive: true },
      { key: 'archive.restore', labelFr: 'Restaurer un élément archivé', labelAr: 'استعادة عنصر مؤرشف', sensitive: true },
      { key: 'archive.delete_permanent', labelFr: 'Suppression définitive (purge)', labelAr: 'الحذف النهائي من الأرشيف', sensitive: true },
      { key: 'ai_assistant.use', labelFr: 'Utiliser l\'assistant (périmètre du rôle)', labelAr: 'استخدام المساعد الذكي' },
      { key: 'ai_assistant.vision_import', labelFr: 'Import intelligent par scan/photo (périmètre du rôle)', labelAr: 'الاستيراد الذكي بالصورة' },
    ],
  },
  {
    id: 'admin',
    labelFr: 'Administration, Sécurité & Paramètres',
    labelAr: 'الإدارة، الأمان والإعدادات',
    permissions: [
      { key: 'users.view', labelFr: 'Voir la liste du personnel', labelAr: 'عرض قائمة المستخدمين', sensitive: true },
      { key: 'users.create', labelFr: 'Créer un compte employé', labelAr: 'إنشاء حساب موظف', sensitive: true },
      { key: 'users.change_role', labelFr: 'Modifier le rôle d\'un employé', labelAr: 'تغيير دور الموظف', sensitive: true },
      { key: 'users.manage_permissions', labelFr: 'Personnaliser les permissions', labelAr: 'تخصيص الصلاحيات الدقيقة', sensitive: true },
      { key: 'users.toggle_active', labelFr: 'Activer / désactiver un compte', labelAr: 'تفعيل / تعطيل حساب', sensitive: true },
      { key: 'users.reset_password', labelFr: 'Réinitialiser mot de passe employé', labelAr: 'إعادة تعيين كلمة المرور', sensitive: true },
      { key: 'users.delete', labelFr: 'Supprimer un compte employé', labelAr: 'حذف حساب موظف', sensitive: true },
      { key: 'devices.view', labelFr: 'Voir les postes autorisés', labelAr: 'عرض الأجهزة المصرح لها', sensitive: true },
      { key: 'devices.revoke', labelFr: 'Révoquer un poste / session', labelAr: 'إلغاء تصريح جهاز', sensitive: true },
      { key: 'settings.view', labelFr: 'Accéder aux paramètres du cabinet', labelAr: 'عرض إعدادات العيادة', sensitive: true },
      { key: 'settings.update', labelFr: 'Modifier les paramètres du cabinet', labelAr: 'تعديل إعدادات العيادة', sensitive: true },
      { key: 'security.manage', labelFr: 'Gérer codes de secours & sécurité', labelAr: 'إدارة رموز الطوارئ والأمان', sensitive: true },
      { key: 'license.view', labelFr: 'Voir page À propos / licence', labelAr: 'عرض معلومات الترخيص' },
      { key: 'license.manage', labelFr: 'Gérer / réinitialiser la licence', labelAr: 'إدارة وإعادة ضبط الترخيص', sensitive: true },
      { key: 'backups.export', labelFr: 'Exporter une sauvegarde complète', labelAr: 'تصدير نسخة احتياطية كاملة', sensitive: true },
      { key: 'backups.restore', labelFr: 'Restaurer / purger la base', labelAr: 'استعادة / مسح قاعدة البيانات', sensitive: true },
      { key: 'audit.view', labelFr: 'Consulter le journal d\'audit sécurité', labelAr: 'عرض سجل التدقيق الأمني', sensitive: true },
    ],
  },
];

export function hasCustomPermissionOverrides(user: Pick<UserAccount, 'role' | 'permissions'> | null | undefined): boolean {
  if (!user || !user.permissions) return false;
  const defaults = ROLE_DEFAULT_PERMISSIONS[isValidRole(user.role) ? user.role : 'SECRETARY'];
  for (const [key, val] of Object.entries(user.permissions)) {
    if (typeof val === 'boolean' && defaults[key as Permission] !== val) {
      return true;
    }
  }
  return false;
}
