import {
  canActorDeleteTable,
  normalizeUserRole,
  validateSyncRbac as validateGranularSyncRbac,
  type RbacActor,
  type UserRole,
} from './rbac.ts';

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

export function canRoleDeleteTable(
  actorOrRole: RbacActor | UserRole | 'ADMIN' | 'DOCTOR' | 'SECRETARY',
  canonicalTable: string
): { allowed: boolean; error?: string } {
  if (!isAllowedSyncTable(canonicalTable)) {
    return {
      allowed: false,
      error: 'Table de synchronisation invalide ou non autorisée.',
    };
  }

  const actor: RbacActor =
    typeof actorOrRole === 'string'
      ? { role: actorOrRole }
      : actorOrRole;

  if (!canActorDeleteTable(actor, canonicalTable)) {
    const normalizedRole = normalizeUserRole(actor.role);
    if (canonicalTable === 'users') {
      return {
        allowed: false,
        error: "Accès refusé : Seul un utilisateur autorisé peut supprimer des comptes utilisateurs.",
      };
    }
    const roleLabel =
      normalizedRole === 'SECRETARY'
        ? 'Secrétaire'
        : normalizedRole === 'DOCTOR'
        ? 'Médecin'
        : 'Administrateur';
    return {
      allowed: false,
      error: `Accès refusé (${roleLabel}) : autorisation insuffisante pour supprimer ces dossiers (${canonicalTable}).`,
    };
  }

  return { allowed: true };
}

export interface NormalizedDeletedRecord {
  tableName: string;
  recordId: string;
  deletedAt?: string;
}

export function validateDeletedRecordsForRole(
  actorOrRole: RbacActor | UserRole | 'ADMIN' | 'DOCTOR' | 'SECRETARY',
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

    const roleCheck = canRoleDeleteTable(actorOrRole, canonicalTable);
    if (!roleCheck.allowed) {
      return {
        valid: false,
        statusCode: 403,
        error: roleCheck.error,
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

export function sanitizeDatabasePayloadForSync(db: Record<string, unknown>): Record<string, unknown> {
  if (!db || typeof db !== 'object') return {};
  const clone: Record<string, unknown> = { ...db };

  if (Array.isArray(clone.users)) {
    clone.users = clone.users
      .filter((u): u is Record<string, unknown> => Boolean(u && typeof u === 'object'))
      .map(stripSensitiveUserObject);
  }

  // When medical attachments are stored in Supabase Storage (`storagePath` set),
  // keep metadata lightweight by removing redundant huge inline base64 dataUrl payloads.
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

export function validateSyncRbac(
  actorOrRole: RbacActor | UserRole | 'ADMIN' | 'DOCTOR' | 'SECRETARY',
  currentDb: Record<string, unknown> | null,
  candidateDb: Record<string, unknown>
): { allowed: boolean; error?: string } {
  if (!currentDb) return { allowed: true };
  const actor: RbacActor =
    typeof actorOrRole === 'string'
      ? { role: actorOrRole }
      : actorOrRole;

  const sanitizedCandidate: Record<string, unknown> = { ...candidateDb };
  if (Array.isArray(sanitizedCandidate.users)) {
    sanitizedCandidate.users = (sanitizedCandidate.users as Array<Record<string, unknown>>)
      .filter((u) => u && typeof u === 'object')
      .map(stripSensitiveUserObject);
  }
  const sanitizedCurrent: Record<string, unknown> = { ...currentDb };
  if (Array.isArray(sanitizedCurrent.users)) {
    sanitizedCurrent.users = (sanitizedCurrent.users as Array<Record<string, unknown>>)
      .filter((u) => u && typeof u === 'object')
      .map(stripSensitiveUserObject);
  }

  const res = validateGranularSyncRbac(actor, sanitizedCurrent, sanitizedCandidate);
  if (!res.allowed) {
    return { allowed: false, error: res.error };
  }
  return { allowed: true };
}

export function sanitizeDatabaseForActor(
  db: Record<string, unknown>,
  _actor?: unknown
): Record<string, unknown> {
  return sanitizeDatabasePayloadForSync(db);
}

export function validateAndPrepareSyncForActor(
  actorOrRole: RbacActor | UserRole | 'ADMIN' | 'DOCTOR' | 'SECRETARY',
  currentDb: Record<string, unknown> | null,
  candidateDb: Record<string, unknown>
): { allowed: boolean; error?: string; preparedDb: Record<string, unknown> } {
  const res = validateSyncRbac(actorOrRole, currentDb, candidateDb);
  return {
    allowed: res.allowed,
    error: res.error,
    preparedDb: candidateDb,
  };
}

export const validateDeletedRecordsForActor = validateDeletedRecordsForRole;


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
