import {
  type ActorPermissionsContext,
  PATIENT_MEDICAL_FIELDS,
  type Permission,
  type UserRole,
  hasPermission,
  parsePermissionsJson,
  resolveEffectivePermissions,
} from './permissions.ts';

export const ALLOWED_SYNC_TABLES: ReadonlySet<string> = new Set([
  'patients',
  'consultations',
  'prescriptions',
  'medications',
  'appointments',
  'waitingQueue',
  'medicalDocuments',
  'medicalActs',
  'billingRecords',
  'internalMessages',
  'users',
  'patientMedicalHistories',
  'patientVitalEntries',
  'clinicalTemplates',
  'medicalAttachments',
  'labCatalogues',
  'labPanels',
]);

export function normalizeSyncTableName(tableName: string): string {
  const clean = String(tableName || '').trim().toLowerCase();
  const tableMap: Record<string, string> = {
    patients: 'patients',
    patient: 'patients',
    consultations: 'consultations',
    consultation: 'consultations',
    prescriptions: 'prescriptions',
    prescription: 'prescriptions',
    medications: 'medications',
    medication: 'medications',
    appointments: 'appointments',
    appointment: 'appointments',
    waiting_queue: 'waitingQueue',
    waitingqueue: 'waitingQueue',
    medical_documents: 'medicalDocuments',
    medicaldocuments: 'medicalDocuments',
    documents: 'medicalDocuments',
    medical_acts: 'medicalActs',
    medicalacts: 'medicalActs',
    billing_records: 'billingRecords',
    billingrecords: 'billingRecords',
    billing: 'billingRecords',
    invoices: 'billingRecords',
    internal_messages: 'internalMessages',
    internalmessages: 'internalMessages',
    messages: 'internalMessages',
    users: 'users',
    user: 'users',
    patient_medical_histories: 'patientMedicalHistories',
    patientmedicalhistories: 'patientMedicalHistories',
    patient_vital_entries: 'patientVitalEntries',
    patientvitalentries: 'patientVitalEntries',
    clinical_templates: 'clinicalTemplates',
    clinicaltemplates: 'clinicalTemplates',
    medical_attachments: 'medicalAttachments',
    medicalattachments: 'medicalAttachments',
    lab_catalogues: 'labCatalogues',
    labcatalogues: 'labCatalogues',
    lab_panels: 'labPanels',
    labpanels: 'labPanels',
  };
  return tableMap[clean] || clean;
}

export function isAllowedSyncTable(canonicalTable: string): boolean {
  return ALLOWED_SYNC_TABLES.has(String(canonicalTable || '').trim());
}

function getDeletePermissionForTable(canonicalTable: string): Permission {
  switch (canonicalTable) {
    case 'patients':
      return 'patients.delete_permanent';
    case 'appointments':
      return 'appointments.delete_permanent';
    case 'waitingQueue':
      return 'waiting_queue.delete_permanent';
    case 'consultations':
      return 'consultations.delete_permanent';
    case 'prescriptions':
      return 'prescriptions.delete_permanent';
    case 'medicalDocuments':
      return 'medical_documents.delete_permanent';
    case 'medications':
      return 'medications.delete_permanent';
    case 'billingRecords':
      return 'billing.delete_permanent';
    case 'medicalAttachments':
      return 'medical_attachments.delete';
    case 'clinicalTemplates':
      return 'clinical_templates.manage';
    case 'medicalActs':
      return 'medical_acts.manage';
    case 'internalMessages':
      return 'messages.archive';
    case 'patientMedicalHistories':
      return 'medical_history.update';
    case 'patientVitalEntries':
      return 'vitals.update';
    case 'users':
      return 'users.delete';
    default:
      return 'archive.delete_permanent';
  }
}

export function canActorDeleteTable(
  actor: ActorPermissionsContext | UserRole,
  canonicalTable: string
): { allowed: boolean; error?: string } {
  if (!isAllowedSyncTable(canonicalTable)) {
    return {
      allowed: false,
      error: 'Table de synchronisation invalide ou non autorisée.',
    };
  }

  if (canonicalTable === 'users') {
    if (!hasPermission(actor, 'users.delete')) {
      return {
        allowed: false,
        error: "Accès refusé : Permission users.delete requise pour supprimer des comptes utilisateurs.",
      };
    }
    return { allowed: true };
  }

  const requiredPerm = getDeletePermissionForTable(canonicalTable);
  const canGenericArchivePurge =
    hasPermission(actor, 'archive.delete_permanent') &&
    canonicalTable !== 'consultations' &&
    canonicalTable !== 'prescriptions' &&
    canonicalTable !== 'clinicalTemplates' &&
    canonicalTable !== 'medicalAttachments';

  if (!hasPermission(actor, requiredPerm) && !canGenericArchivePurge) {
    return {
      allowed: false,
      error: `Accès refusé : Permission ${requiredPerm} requise pour supprimer définitivement dans ${canonicalTable}.`,
    };
  }

  return { allowed: true };
}

export function canRoleDeleteTable(
  role: UserRole,
  canonicalTable: string
): { allowed: boolean; error?: string } {
  return canActorDeleteTable(role, canonicalTable);
}

export interface NormalizedDeletedRecord {
  tableName: string;
  recordId: string;
  deletedAt?: string;
}

export function validateDeletedRecordsForActor(
  actor: ActorPermissionsContext | UserRole,
  rawDeletedRecords: unknown
): {
  valid: boolean;
  statusCode?: number;
  error?: string;
  normalized: NormalizedDeletedRecord[];
} {
  if (rawDeletedRecords === undefined || rawDeletedRecords === null) {
    return { valid: true, normalized: [] };
  }
  if (!Array.isArray(rawDeletedRecords)) {
    return {
      valid: false,
      statusCode: 400,
      error: 'Format de deletedRecords invalide.',
      normalized: [],
    };
  }

  const normalized: NormalizedDeletedRecord[] = [];
  for (const item of rawDeletedRecords) {
    if (!item || typeof item !== 'object') {
      return {
        valid: false,
        statusCode: 400,
        error: 'Entrée de suppression invalide dans deletedRecords.',
        normalized: [],
      };
    }

    const entry = item as Record<string, unknown>;
    const rawTable = String(entry.tableName || entry.module || '').trim();
    const recordId = String(entry.recordId || entry.id || '').trim();
    if (!rawTable || !recordId) {
      return {
        valid: false,
        statusCode: 400,
        error: "Table et identifiant d'enregistrement requis dans deletedRecords.",
        normalized: [],
      };
    }

    const canonicalTable = normalizeSyncTableName(rawTable);
    if (!isAllowedSyncTable(canonicalTable)) {
      return {
        valid: false,
        statusCode: 400,
        error: `Table de suppression non autorisée : ${rawTable}.`,
        normalized: [],
      };
    }

    const permCheck = canActorDeleteTable(actor, canonicalTable);
    if (!permCheck.allowed) {
      return {
        valid: false,
        statusCode: 403,
        error: permCheck.error,
        normalized: [],
      };
    }

    normalized.push({
      tableName: canonicalTable,
      recordId,
      ...(typeof entry.deletedAt === 'string' && entry.deletedAt.trim()
        ? { deletedAt: entry.deletedAt.trim() }
        : {}),
    });
  }

  return { valid: true, normalized };
}

export function validateDeletedRecordsForRole(
  role: UserRole,
  rawDeletedRecords: unknown
) {
  return validateDeletedRecordsForActor(role, rawDeletedRecords);
}

export function stripSensitiveUserObject(userObj: Record<string, unknown>) {
  if (!userObj || typeof userObj !== 'object') return userObj;
  const {
    password: _p,
    passwordHash: _ph,
    password_hash: _ph2,
    salt: _s,
    passwordSalt: _ps,
    password_salt: _ps2,
    legacyPasswordHash: _lph,
    legacy_password_hash: _lph2,
    legacyPasswordSalt: _lps,
    legacy_password_salt: _lps2,
    internalAuthEmail: _iae,
    internal_auth_email: _iae2,
    authUserId: _aui,
    auth_user_id: _aui2,
    sessionDevices: _sd,
    session_devices: _sd2,
    sessionsInvalidatedAt: _sia,
    sessions_invalidated_at: _sia2,
    boundDeviceId: _bdi,
    bound_device_id: _bdi2,
    sessionRevokedAt: _sra,
    session_revoked_at: _sra2,
    pendingDeletion: _pd,
    pending_deletion: _pd2,
    deletionRequestedAt: _dra,
    deletion_requested_at: _dra2,
    deletionRequestedBy: _drb,
    deletion_requested_by: _drb2,
    deletionLastError: _dle,
    deletion_last_error: _dle2,
    recoveryCode: _rc,
    recovery_code: _rc2,
    emergencyRecoveryCode: _erc,
    token: _tok,
    accessToken: _at,
    access_token: _at2,
    refreshToken: _rt,
    refresh_token: _rt2,
    temporaryToken: _tt,
    temporary_token: _tt2,
    passwordMigratedAt: _pma,
    password_migrated_at: _pma2,
    ...safe
  } = userObj;
  return safe;
}

export function sanitizePatientForActor(
  patient: Record<string, unknown>,
  actor: ActorPermissionsContext | UserRole
): Record<string, unknown> {
  if (!patient || typeof patient !== 'object') return patient;
  if (hasPermission(actor, 'patients.view_medical')) {
    return patient;
  }
  const clone = { ...patient };
  for (const field of PATIENT_MEDICAL_FIELDS) {
    delete clone[field];
  }
  return clone;
}

export function sanitizeDatabaseForActor(
  db: Record<string, unknown> | null | undefined,
  actor: ActorPermissionsContext | UserRole
): Record<string, unknown> {
  if (!db || typeof db !== 'object') return {};
  const clone: Record<string, unknown> = { ...db };

  if (Array.isArray(clone.users)) {
    clone.users = clone.users
      .filter((u): u is Record<string, unknown> => Boolean(u && typeof u === 'object'))
      .map((u) => {
        const clean = stripSensitiveUserObject(u);
        if (clean.permissions !== undefined) {
          clean.permissions = parsePermissionsJson(clean.permissions);
        }
        return clean;
      });
  }

  if (Array.isArray(clone.patients)) {
    clone.patients = hasPermission(actor, 'patients.view')
      ? clone.patients.map((p) =>
          p && typeof p === 'object' ? sanitizePatientForActor(p as Record<string, unknown>, actor) : p
        )
      : [];
  }

  if (!hasPermission(actor, 'consultations.view')) clone.consultations = [];
  if (!hasPermission(actor, 'prescriptions.view')) clone.prescriptions = [];
  if (!hasPermission(actor, 'appointments.view')) clone.appointments = [];
  if (!hasPermission(actor, 'waiting_queue.view')) clone.waitingQueue = [];
  if (!hasPermission(actor, 'medical_documents.view')) clone.medicalDocuments = [];
  if (!hasPermission(actor, 'medications.view')) clone.medications = [];
  if (!hasPermission(actor, 'medical_acts.view')) clone.medicalActs = [];
  if (!hasPermission(actor, 'billing.view')) clone.billingRecords = [];
  if (!hasPermission(actor, 'messages.view')) clone.internalMessages = [];
  if (!hasPermission(actor, 'medical_history.view')) clone.patientMedicalHistories = [];
  if (!hasPermission(actor, 'vitals.view')) clone.patientVitalEntries = [];
  if (!hasPermission(actor, 'clinical_templates.view')) clone.clinicalTemplates = [];
  if (!hasPermission(actor, 'medical_attachments.view')) clone.medicalAttachments = [];

  if (!hasPermission(actor, 'consultations.view') && !hasPermission(actor, 'clinical_templates.view')) {
    clone.labCatalogues = [];
    clone.labPanels = [];
  }

  return clone;
}

export function sanitizeDatabasePayloadForSync(db: Record<string, unknown>): Record<string, unknown> {
  if (!db || typeof db !== 'object') return {};
  const clone: Record<string, unknown> = { ...db };

  if (Array.isArray(clone.users)) {
    clone.users = clone.users
      .filter((u): u is Record<string, unknown> => Boolean(u && typeof u === 'object'))
      .map(stripSensitiveUserObject);
  }

  if (Array.isArray(clone.medicalAttachments)) {
    clone.medicalAttachments = clone.medicalAttachments.map((att) => {
      if (!att || typeof att !== 'object') return att;
      const typed = att as Record<string, unknown>;
      if (typeof typed.storagePath === 'string' && typed.storagePath.trim()) {
        const { dataUrl: _d, ...rest } = typed;
        return rest;
      }
      return typed;
    });
  }

  delete clone.baseVersion;
  delete clone._centralSyncBaseVersion;
  delete clone.strictVersionCheck;
  delete clone.deletedRecords;
  return clone;
}

function stableJson(val: unknown): string {
  if (val === null || val === undefined || typeof val !== 'object') {
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    return `[${val.map((item) => stableJson(item)).join(',')}]`;
  }
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`)
    .join(',')}}`;
}

function hasArrayMutation(currentArrRaw: unknown, candidateArrRaw: unknown): boolean {
  const curArr = Array.isArray(currentArrRaw) ? (currentArrRaw as Array<Record<string, unknown>>) : [];
  const candArr = Array.isArray(candidateArrRaw) ? (candidateArrRaw as Array<Record<string, unknown>>) : [];
  const curMap = new Map<string, string>();
  for (const item of curArr) {
    if (item && typeof item === 'object' && item.id) {
      curMap.set(String(item.id), stableJson(item));
    }
  }
  for (const item of candArr) {
    if (!item || typeof item !== 'object' || !item.id) continue;
    const id = String(item.id);
    if (!curMap.has(id) || curMap.get(id) !== stableJson(item)) {
      return true;
    }
  }
  return false;
}

export function validateAndPrepareSyncForActor(
  actor: ActorPermissionsContext | UserRole,
  currentDb: Record<string, unknown> | null,
  candidateDb: Record<string, unknown>
): { allowed: boolean; error?: string; preparedDb: Record<string, unknown> } {
  const prepared: Record<string, unknown> = { ...candidateDb };
  const effective = resolveEffectivePermissions(actor);

  const canWriteConsultations =
    effective['consultations.create'] ||
    effective['consultations.update'] ||
    effective['consultations.finalize'] ||
    effective['consultations.archive'];
  const canWritePrescriptions =
    effective['prescriptions.create'] ||
    effective['prescriptions.update'] ||
    effective['prescriptions.archive'];
  const canWriteTemplates = effective['clinical_templates.manage'];
  const canWriteMedDocs =
    effective['medical_documents.create'] ||
    effective['medical_documents.update'] ||
    effective['medical_documents.archive'];
  const canWriteAttachments =
    effective['medical_attachments.upload'] ||
    effective['medical_attachments.update'] ||
    effective['medical_attachments.delete'];
  const canWriteHistories =
    effective['medical_history.create'] || effective['medical_history.update'];
  const canWriteVitals = effective['vitals.create'] || effective['vitals.update'];
  const canWriteMedications =
    effective['medications.create'] ||
    effective['medications.update'] ||
    effective['medications.archive'];
  const canWriteActs = effective['medical_acts.manage'];
  const canWriteBilling =
    effective['billing.create'] ||
    effective['billing.update'] ||
    effective['billing.record_payment'] ||
    effective['billing.archive'];
  const canWriteAppointments =
    effective['appointments.create'] ||
    effective['appointments.update'] ||
    effective['appointments.archive'];
  const canWriteQueue =
    effective['waiting_queue.create'] ||
    effective['waiting_queue.update'] ||
    effective['waiting_queue.call'] ||
    effective['waiting_queue.archive'];
  const canWriteMessages = effective['messages.send'] || effective['messages.archive'];
  const canWritePatientsBasic =
    effective['patients.create'] ||
    effective['patients.update_basic'] ||
    effective['patients.archive'];
  const canWritePatientsMedical =
    effective['patients.view_medical'] && effective['patients.update_medical'];

  const cur = currentDb || {};

  // Reject unauthorized clinical/sensitive writes
  if (!canWriteConsultations && hasArrayMutation(cur.consultations, prepared.consultations)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation de créer ou modifier des consultations médicales.",
      preparedDb: prepared,
    };
  }
  if (!canWritePrescriptions && hasArrayMutation(cur.prescriptions, prepared.prescriptions)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation de créer ou modifier des ordonnances médicales.",
      preparedDb: prepared,
    };
  }
  if (!canWriteTemplates && hasArrayMutation(cur.clinicalTemplates, prepared.clinicalTemplates)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation de modifier les modèles cliniques.",
      preparedDb: prepared,
    };
  }
  if (!canWriteMedDocs && hasArrayMutation(cur.medicalDocuments, prepared.medicalDocuments)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation de créer ou modifier des documents médicaux.",
      preparedDb: prepared,
    };
  }
  if (!canWriteAttachments && hasArrayMutation(cur.medicalAttachments, prepared.medicalAttachments)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation de modifier les pièces jointes médicales.",
      preparedDb: prepared,
    };
  }
  if (!canWriteHistories && hasArrayMutation(cur.patientMedicalHistories, prepared.patientMedicalHistories)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation de modifier les antécédents médicaux.",
      preparedDb: prepared,
    };
  }
  if (!canWriteVitals && hasArrayMutation(cur.patientVitalEntries, prepared.patientVitalEntries)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation de modifier les constantes vitales.",
      preparedDb: prepared,
    };
  }
  if (!canWriteMedications && hasArrayMutation(cur.medications, prepared.medications)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation de gérer les médicaments.",
      preparedDb: prepared,
    };
  }
  if (!canWriteActs && hasArrayMutation(cur.medicalActs, prepared.medicalActs)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation de gérer le catalogue des actes.",
      preparedDb: prepared,
    };
  }
  if (!canWriteBilling && hasArrayMutation(cur.billingRecords, prepared.billingRecords)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation de modifier la facturation.",
      preparedDb: prepared,
    };
  }
  if (!canWriteAppointments && hasArrayMutation(cur.appointments, prepared.appointments)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation de modifier les rendez-vous.",
      preparedDb: prepared,
    };
  }
  if (!canWriteQueue && hasArrayMutation(cur.waitingQueue, prepared.waitingQueue)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation de modifier la salle d'attente.",
      preparedDb: prepared,
    };
  }
  if (!canWriteMessages && hasArrayMutation(cur.internalMessages, prepared.internalMessages)) {
    return {
      allowed: false,
      error: "Accès refusé : Vous n'avez pas l'autorisation d'envoyer ou archiver des messages.",
      preparedDb: prepared,
    };
  }

  // Patients array: preserve server-side confidential PHI fields if actor cannot view/edit medical data
  if (Array.isArray(prepared.patients)) {
    if (!canWritePatientsBasic && !canWritePatientsMedical && hasArrayMutation(cur.patients, prepared.patients)) {
      return {
        allowed: false,
        error: "Accès refusé : Vous n'avez pas l'autorisation de modifier les dossiers patients.",
        preparedDb: prepared,
      };
    }

    const curPatientsMap = new Map<string, Record<string, unknown>>();
    for (const p of Array.isArray(cur.patients) ? (cur.patients as Array<Record<string, unknown>>) : []) {
      if (p && typeof p === 'object' && p.id) curPatientsMap.set(String(p.id), p);
    }

    if (!canWritePatientsMedical) {
      prepared.patients = prepared.patients.map((rawPat) => {
        if (!rawPat || typeof rawPat !== 'object') return rawPat;
        const incomingPat = { ...(rawPat as Record<string, unknown>) };
        const existingPat = incomingPat.id ? curPatientsMap.get(String(incomingPat.id)) : undefined;
        for (const field of PATIENT_MEDICAL_FIELDS) {
          if (existingPat && existingPat[field] !== undefined) {
            incomingPat[field] = existingPat[field];
          } else {
            delete incomingPat[field];
          }
        }
        return incomingPat;
      });
    }
  }

  // Non-privileged actors submitting an altered users array directly via /data/sync are rejected
  const roleStr = typeof actor === 'string' ? actor : actor.role;
  if (roleStr !== 'ADMIN' && !effective['users.create'] && Array.isArray(prepared.users)) {
    const normalizeUserCompare = (u: Record<string, unknown>) => {
      const safe = stripSensitiveUserObject(u) || {};
      const perms = parsePermissionsJson(safe.permissions);
      const norm: Record<string, unknown> = {
        id: safe.id ? String(safe.id) : null,
        username: String(safe.username || '').trim().toLowerCase(),
        displayName: String(safe.displayName || safe.fullName || safe.username || '').trim(),
        role: String(safe.role || 'SECRETARY').toUpperCase(),
        isActive: safe.isActive !== false,
      };
      if (Object.keys(perms).length > 0) {
        norm.permissions = perms;
      }
      return stableJson(norm);
    };

    const curUsersMap = new Map(
      ((cur.users as Array<Record<string, unknown>>) || [])
        .filter((u) => u && typeof u === 'object' && u.id)
        .map((u) => [String(u.id), normalizeUserCompare(u)])
    );

    for (const rawUser of prepared.users as Array<Record<string, unknown>>) {
      if (!rawUser || typeof rawUser !== 'object') continue;
      const uId = String(rawUser.id || '');
      if (!uId || !curUsersMap.has(uId) || curUsersMap.get(uId) !== normalizeUserCompare(rawUser)) {
        return {
          allowed: false,
          error: "Accès refusé : Seul l'administrateur peut modifier les comptes utilisateurs.",
          preparedDb: prepared,
        };
      }
    }
  }

  return { allowed: true, preparedDb: prepared };
}

export function validateSyncRbac(
  role: UserRole,
  currentDb: Record<string, unknown> | null,
  candidateDb: Record<string, unknown>
): { allowed: boolean; error?: string } {
  const res = validateAndPrepareSyncForActor(role, currentDb, candidateDb);
  return { allowed: res.allowed, ...(res.error ? { error: res.error } : {}) };
}

export function sanitizeStorageFilename(name: string): string {
  const clean = String(name || 'attachment')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.');
  return clean.slice(-120) || 'attachment';
}

export function validateStorageAttachmentPath(
  storagePath: string,
  clinicId: string
): {
  valid: boolean;
  patientId?: string;
  attachmentId?: string;
  fileName?: string;
  error?: string;
} {
  const raw = String(storagePath || '').trim();
  if (!raw || !clinicId) {
    return { valid: false, error: 'Chemin de fichier médical manquant.' };
  }
  if (
    raw.startsWith('/') ||
    raw.endsWith('/') ||
    raw.includes('..') ||
    raw.includes('\\') ||
    raw.includes('\0') ||
    /%2e/i.test(raw) ||
    /%2f/i.test(raw) ||
    /%5c/i.test(raw)
  ) {
    return { valid: false, error: 'Chemin de fichier médical non autorisé.' };
  }

  const segments = raw.split('/');
  if (segments.length !== 4) {
    return { valid: false, error: 'Structure de chemin de fichier médical invalide.' };
  }

  const [pathClinicId, patientId, attachmentId, fileName] = segments;
  if (pathClinicId !== clinicId) {
    return { valid: false, error: 'Chemin de fichier médical hors clinique non autorisé.' };
  }

  const segmentPattern = /^[a-zA-Z0-9._-]+$/;
  if (
    !patientId ||
    !attachmentId ||
    !fileName ||
    !segmentPattern.test(patientId) ||
    !segmentPattern.test(attachmentId) ||
    !segmentPattern.test(fileName)
  ) {
    return { valid: false, error: 'Segments de chemin de fichier médical invalides.' };
  }

  return {
    valid: true,
    patientId,
    attachmentId,
    fileName,
  };
}

export function generateInternalAuthEmail(clinicId: string, memberId: string): string {
  const cleanClinic = String(clinicId || 'cln').replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase();
  const cleanMember = String(memberId || crypto.randomUUID())
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .toLowerCase();
  const entropy = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${cleanClinic}.${cleanMember}.${entropy}@auth.mediflow.invalid`;
}
