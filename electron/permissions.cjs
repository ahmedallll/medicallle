/**
 * MediFlow DZ — Canonical RBAC Permissions, Sanitization & Sync Guard (Node CommonJS)
 * Shared across Electron Main IPC, SQLite database.cjs, auth.cjs, and Express centralBackend.cjs.
 */

'use strict';

const VALID_ROLES = ['ADMIN', 'DOCTOR', 'SECRETARY'];

const VALID_EDITIONS = ['SINGLE_USER', 'MULTI_USER'];

const EDITION_NAMES = {
  SINGLE_USER: 'MediFlow DZ SOLO',
  MULTI_USER: 'MediFlow DZ CLINIC',
};

const MULTI_USER_ONLY_PERMISSIONS = [
  'users.view',
  'users.create',
  'users.change_role',
  'users.manage_permissions',
  'users.toggle_active',
  'users.reset_password',
  'users.delete',
];

const MULTI_USER_ONLY_PERMISSION_SET = new Set(MULTI_USER_ONLY_PERMISSIONS);

function normalizeProductEdition(rawEdition) {
  const clean = String(rawEdition || '').trim().toUpperCase();
  if (clean === 'SINGLE_USER' || clean === 'SOLO') {
    return 'SINGLE_USER';
  }
  return 'MULTI_USER';
}

function getEditionCommercialName(edition) {
  return normalizeProductEdition(edition) === 'SINGLE_USER'
    ? EDITION_NAMES.SINGLE_USER
    : EDITION_NAMES.MULTI_USER;
}

const ALL_PERMISSIONS = [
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
];

const VALID_PERMISSION_SET = new Set(ALL_PERMISSIONS);

const PATIENT_MEDICAL_FIELDS = [
  'bloodGroup',
  'allergies',
  'chronicDiseases',
  'medicalHistory',
  'surgicalHistory',
  'currentTreatments',
];

function buildPermissionMap(granted) {
  const out = {};
  const grantedSet = granted === '*' ? null : new Set(granted);
  for (const perm of ALL_PERMISSIONS) {
    out[perm] = grantedSet ? grantedSet.has(perm) : true;
  }
  return out;
}

const ROLE_DEFAULT_PERMISSIONS = {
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

function isValidRole(role) {
  return typeof role === 'string' && VALID_ROLES.includes(role);
}

function parsePermissionsJson(raw) {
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
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (VALID_PERMISSION_SET.has(k) && typeof v === 'boolean') {
      out[k] = v;
    }
  }
  return out;
}

function resolveEffectivePermissions(actorOrRole, explicitOverrides, options = {}) {
  if (!actorOrRole) return buildPermissionMap([]);
  const rawRole = typeof actorOrRole === 'string' ? actorOrRole : actorOrRole.role;
  const role = isValidRole(rawRole) ? rawRole : 'SECRETARY';
  const resolved = { ...ROLE_DEFAULT_PERMISSIONS[role] };

  const overrides = parsePermissionsJson(
    explicitOverrides !== undefined
      ? explicitOverrides
      : (typeof actorOrRole === 'object' ? (actorOrRole.permissions ?? actorOrRole.permissions_json) : undefined)
  );
  for (const [k, v] of Object.entries(overrides)) {
    resolved[k] = v;
  }

  const rawEdition =
    (options && (options.clinicEdition || options.edition)) ||
    (typeof actorOrRole === 'object' ? (actorOrRole.clinicEdition || actorOrRole.edition) : null);
  const isSingleUser = rawEdition ? normalizeProductEdition(rawEdition) === 'SINGLE_USER' : false;

  if (role === 'ADMIN') {
    resolved['settings.view'] = true;
    if (!isSingleUser) {
      resolved['users.view'] = true;
      resolved['users.change_role'] = true;
      resolved['users.manage_permissions'] = true;
    }
  }

  if (isSingleUser) {
    for (const perm of MULTI_USER_ONLY_PERMISSIONS) {
      resolved[perm] = false;
    }
  }

  return resolved;
}

function hasPermission(actor, permission) {
  if (!actor) return false;
  if (typeof actor === 'object') {
    const rawEdition = actor.clinicEdition || actor.edition;
    if (
      rawEdition &&
      normalizeProductEdition(rawEdition) === 'SINGLE_USER' &&
      MULTI_USER_ONLY_PERMISSION_SET.has(permission)
    ) {
      return false;
    }
    if (actor.effectivePermissions && typeof actor.effectivePermissions[permission] === 'boolean') {
      return Boolean(actor.effectivePermissions[permission]);
    }
  }
  const map = resolveEffectivePermissions(actor);
  return Boolean(map[permission]);
}

function hasAnyPermission(actor, permissions) {
  return Array.isArray(permissions) && permissions.some((p) => hasPermission(actor, p));
}

function sanitizePatientForActor(patient, actor) {
  if (!patient || typeof patient !== 'object') return patient;
  if (hasPermission(actor, 'patients.view_medical')) return patient;
  const copy = { ...patient };
  for (const f of PATIENT_MEDICAL_FIELDS) {
    delete copy[f];
  }
  return copy;
}

function hasNonEmptyMedicalFieldValue(val) {
  if (val === undefined || val === null) return false;
  if (Array.isArray(val)) return val.length > 0;
  if (typeof val === 'string') return val.trim().length > 0;
  return true;
}

/**
 * Merges incoming patient into serverPatient while enforcing patient clinical privacy:
 * - Actors with patients.update_medical can write clinical fields.
 * - Actors without patients.update_medical preserve existing serverPatient medical fields;
 *   for newly created patients, clinical fields are kept clean/empty unless omitted.
 */
function mergePatientForActor(serverPatient, incomingPatient, actor) {
  if (!incomingPatient || typeof incomingPatient !== 'object') return incomingPatient;
  if (hasPermission(actor, 'patients.update_medical')) {
    return incomingPatient;
  }

  const merged = { ...incomingPatient };
  if (serverPatient && typeof serverPatient === 'object') {
    for (const f of PATIENT_MEDICAL_FIELDS) {
      if (serverPatient[f] !== undefined) {
        merged[f] = serverPatient[f];
      } else {
        delete merged[f];
      }
    }
    // Also preserve archived flag if actor lacks patients.archive
    if (!hasPermission(actor, 'patients.archive')) {
      merged.archived = serverPatient.archived;
      merged.archivedAt = serverPatient.archivedAt;
      merged.archivedBy = serverPatient.archivedBy;
      merged.archiveReason = serverPatient.archiveReason;
    }
  } else {
    for (const f of PATIENT_MEDICAL_FIELDS) {
      delete merged[f];
    }
  }
  return merged;
}

function stripSensitiveUserFields(userObj) {
  if (!userObj || typeof userObj !== 'object') return userObj;
  const copy = { ...userObj };
  const secretKeys = [
    'password', 'passwordHash', 'password_hash', 'salt', 'passwordSalt', 'password_salt',
    'legacyPasswordHash', 'legacy_password_hash', 'legacyPasswordSalt', 'legacy_password_salt',
    'internalAuthEmail', 'internal_auth_email', 'authUserId', 'auth_user_id',
    'sessionDevices', 'session_devices', 'sessionsInvalidatedAt', 'sessions_invalidated_at',
    'boundDeviceId', 'bound_device_id', 'sessionRevokedAt', 'session_revoked_at',
    'pendingDeletion', 'pending_deletion', 'deletionRequestedAt', 'deletion_requested_at',
    'deletionRequestedBy', 'deletion_requested_by', 'deletionLastError', 'deletion_last_error',
    'recoveryCode', 'recovery_code', 'emergencyRecoveryCode',
    'token', 'accessToken', 'access_token', 'refreshToken', 'refresh_token',
    'temporaryToken', 'temporary_token', 'passwordMigratedAt', 'password_migrated_at',
  ];
  for (const k of secretKeys) delete copy[k];
  return copy;
}

function sanitizeDatabaseForActor(db, actor) {
  if (!db || typeof db !== 'object') return {};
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

  const clone = { ...db };
  clone.patients = canViewPat
    ? (Array.isArray(db.patients) ? db.patients : []).map((p) =>
        canViewMedPat ? p : sanitizePatientForActor(p, actor)
      )
    : [];
  clone.consultations = canViewCons && Array.isArray(db.consultations) ? db.consultations : [];
  clone.prescriptions = canViewRx && Array.isArray(db.prescriptions) ? db.prescriptions : [];
  clone.medications = canViewMeds && Array.isArray(db.medications) ? db.medications : [];
  clone.appointments = canViewAppts && Array.isArray(db.appointments) ? db.appointments : [];
  clone.waitingQueue = canViewQueue && Array.isArray(db.waitingQueue) ? db.waitingQueue : [];
  clone.medicalDocuments = canViewDocs && Array.isArray(db.medicalDocuments) ? db.medicalDocuments : [];
  clone.medicalActs = canViewActs && Array.isArray(db.medicalActs) ? db.medicalActs : [];
  clone.billingRecords = canViewBilling && Array.isArray(db.billingRecords) ? db.billingRecords : [];
  clone.internalMessages = canViewMsgs && Array.isArray(db.internalMessages) ? db.internalMessages : [];
  clone.patientMedicalHistories = canViewHist && Array.isArray(db.patientMedicalHistories) ? db.patientMedicalHistories : [];
  clone.patientVitalEntries = canViewVitals && Array.isArray(db.patientVitalEntries) ? db.patientVitalEntries : [];
  clone.clinicalTemplates = canViewTpl && Array.isArray(db.clinicalTemplates) ? db.clinicalTemplates : [];
  clone.medicalAttachments = canViewAtt && Array.isArray(db.medicalAttachments) ? db.medicalAttachments : [];
  clone.labCatalogues = (canViewDocs || canViewCons) && Array.isArray(db.labCatalogues) ? db.labCatalogues : [];
  clone.labPanels = (canViewDocs || canViewCons) && Array.isArray(db.labPanels) ? db.labPanels : [];

  if (Array.isArray(db.users)) {
    clone.users = db.users
      .filter((u) => u && typeof u === 'object')
      .map(stripSensitiveUserFields);
  } else {
    clone.users = [];
  }

  return clone;
}

const SYNC_TABLE_MAP = {
  patients: 'patients', patient: 'patients',
  consultations: 'consultations', consultation: 'consultations',
  prescriptions: 'prescriptions', prescription: 'prescriptions',
  medications: 'medications', medication: 'medications',
  appointments: 'appointments', appointment: 'appointments',
  waiting_queue: 'waitingQueue', waitingqueue: 'waitingQueue',
  medical_documents: 'medicalDocuments', medicaldocuments: 'medicalDocuments', documents: 'medicalDocuments',
  medical_acts: 'medicalActs', medicalacts: 'medicalActs',
  billing_records: 'billingRecords', billingrecords: 'billingRecords', billing: 'billingRecords', invoices: 'billingRecords',
  internal_messages: 'internalMessages', internalmessages: 'internalMessages', messages: 'internalMessages',
  users: 'users', user: 'users',
  patient_medical_histories: 'patientMedicalHistories', patientmedicalhistories: 'patientMedicalHistories',
  patient_vital_entries: 'patientVitalEntries', patientvitalentries: 'patientVitalEntries',
  clinical_templates: 'clinicalTemplates', clinicaltemplates: 'clinicalTemplates',
  medical_attachments: 'medicalAttachments', medicalattachments: 'medicalAttachments',
  lab_catalogues: 'labCatalogues', labcatalogues: 'labCatalogues',
  lab_panels: 'labPanels', labpanels: 'labPanels',
};

function normalizeSyncTableName(tableName) {
  const clean = String(tableName || '').trim().toLowerCase();
  return SYNC_TABLE_MAP[clean] || clean;
}

const ARCHIVE_MODULE_PERMISSIONS = {
  patients: 'patients.archive',
  consultations: 'consultations.archive',
  prescriptions: 'prescriptions.archive',
  appointments: 'appointments.archive',
  waiting_queue: 'waiting_queue.archive',
  waitingQueue: 'waiting_queue.archive',
  medical_documents: 'medical_documents.archive',
  medicalDocuments: 'medical_documents.archive',
  billing: 'billing.archive',
  billingRecords: 'billing.archive',
  medications: 'medications.archive',
  medical_acts: 'medical_acts.manage',
  medicalActs: 'medical_acts.manage',
  messages: 'messages.archive',
  internalMessages: 'messages.archive',
  users: 'users.delete',
};

const DELETE_PERMANENT_TABLE_PERMISSIONS = {
  patients: 'patients.delete_permanent',
  consultations: 'consultations.delete_permanent',
  prescriptions: 'prescriptions.delete_permanent',
  medications: 'medications.delete_permanent',
  appointments: 'appointments.delete_permanent',
  waitingQueue: 'waiting_queue.delete_permanent',
  medicalDocuments: 'medical_documents.delete_permanent',
  medicalActs: 'medical_acts.manage',
  billingRecords: 'billing.delete_permanent',
  internalMessages: 'messages.archive',
  patientMedicalHistories: 'medical_history.update',
  patientVitalEntries: 'vitals.update',
  clinicalTemplates: 'clinical_templates.manage',
  medicalAttachments: 'medical_attachments.delete',
  labCatalogues: 'medical_documents.delete_permanent',
  labPanels: 'medical_documents.delete_permanent',
  users: 'users.delete',
};

function canActorArchiveModule(actor, moduleName) {
  if (!actor) return false;
  if (hasPermission(actor, 'archive.delete_permanent')) {
    return true;
  }
  const perm = ARCHIVE_MODULE_PERMISSIONS[moduleName] || ARCHIVE_MODULE_PERMISSIONS[normalizeSyncTableName(moduleName)];
  return perm ? hasPermission(actor, perm) : false;
}

function canActorDeletePermanentTable(actor, rawTable) {
  if (!actor) return { allowed: false, error: 'Session utilisateur requise.' };
  const canonical = normalizeSyncTableName(rawTable);
  if (canonical === 'users') {
    if (!hasPermission(actor, 'users.delete')) {
      return { allowed: false, error: "Accès refusé : Seul l'administrateur peut supprimer des comptes utilisateurs." };
    }
    return { allowed: true };
  }
  const perm = DELETE_PERMANENT_TABLE_PERMISSIONS[canonical];
  if (!perm) {
    return { allowed: false, error: 'Table de synchronisation invalide ou non autorisée.' };
  }
  if (!hasPermission(actor, perm) && !hasPermission(actor, 'archive.delete_permanent')) {
    return {
      allowed: false,
      error: `Accès refusé : Permission "${perm}" requise pour supprimer définitivement dans ${canonical}.`,
    };
  }
  return { allowed: true };
}

function stableJson(val) {
  if (val === null || val === undefined) return JSON.stringify(val);
  if (Array.isArray(val)) return '[' + val.map(stableJson).join(',') + ']';
  if (typeof val === 'object') {
    const keys = Object.keys(val).filter((k) => val[k] !== undefined).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableJson(val[k])).join(',') + '}';
  }
  return JSON.stringify(val);
}

/**
 * Validates all mutations in candidateDb against currentDb for actor, and prepares a safe merged candidateDb
 * that preserves server-side confidential clinical collections & medical fields when actor lacks access to them.
 */
function validateAndPrepareSyncForActor(actor, currentDb, candidateDb) {
  if (!candidateDb || typeof candidateDb !== 'object') {
    return { allowed: false, error: 'Format de base de données invalide.' };
  }

  const cur = currentDb && typeof currentDb === 'object' ? currentDb : {};
  const prepared = { ...candidateDb };

  // Helper to check immutable array collections unless actor has permission
  const checkCollection = (tableKey, createPerm, updatePerm, label) => {
    const incomingArr = Array.isArray(candidateDb[tableKey]) ? candidateDb[tableKey] : null;
    const currentArr = Array.isArray(cur[tableKey]) ? cur[tableKey] : [];

    const canCreate = createPerm ? hasPermission(actor, createPerm) : false;
    const canUpdate = updatePerm ? hasPermission(actor, updatePerm) : false;

    if (canCreate && canUpdate) return null;

    if (!incomingArr || incomingArr.length === 0) {
      // Restricted role had this table redacted on pull -> preserve server data!
      prepared[tableKey] = currentArr;
      return null;
    }

    const curMap = new Map(currentArr.filter((r) => r && r.id).map((r) => [r.id, r]));
    for (const item of incomingArr) {
      if (!item || typeof item !== 'object') continue;
      const existing = item.id ? curMap.get(item.id) : null;
      if (!existing) {
        if (!canCreate) {
          return actor?.role === 'SECRETARY'
            ? `Accès refusé : Le rôle Secrétaire n'est pas autorisé à créer dans ${label}.`
            : `Accès refusé : Vous n'êtes pas autorisé à créer dans ${label}.`;
        }
      } else if (stableJson(existing) !== stableJson(item)) {
        if (!canUpdate) {
          return actor?.role === 'SECRETARY'
            ? `Accès refusé : Le rôle Secrétaire n'est pas autorisé à modifier ${label}.`
            : `Accès refusé : Vous n'êtes pas autorisé à modifier ${label}.`;
        }
      }
    }

    // Preserve any existing items redacted from actor
    if (!canUpdate) {
      const mergedMap = new Map(currentArr.map((r) => [r.id, r]));
      if (canCreate) {
        for (const item of incomingArr) {
          if (item && item.id && !mergedMap.has(item.id)) {
            mergedMap.set(item.id, item);
          }
        }
      }
      prepared[tableKey] = Array.from(mergedMap.values());
    }

    return null;
  };

  // Consultations
  const consErr = checkCollection('consultations', 'consultations.create', 'consultations.update', 'les consultations médicales');
  if (consErr) return { allowed: false, error: consErr };

  // Prescriptions
  const rxErr = checkCollection('prescriptions', 'prescriptions.create', 'prescriptions.update', 'les ordonnances médicales');
  if (rxErr) return { allowed: false, error: rxErr };

  // Patient Medical Histories
  const histErr = checkCollection('patientMedicalHistories', 'medical_history.create', 'medical_history.update', 'les antécédents médicaux');
  if (histErr) return { allowed: false, error: histErr };

  // Patient Vital Entries
  const vitalsErr = checkCollection('patientVitalEntries', 'vitals.create', 'vitals.update', 'les constantes vitales');
  if (vitalsErr) return { allowed: false, error: vitalsErr };

  // Medical Documents
  const docsErr = checkCollection('medicalDocuments', 'medical_documents.create', 'medical_documents.update', 'les documents médicaux');
  if (docsErr) return { allowed: false, error: docsErr };

  // Medical Attachments
  const attErr = checkCollection('medicalAttachments', 'medical_attachments.upload', 'medical_attachments.update', 'les pièces jointes médicales');
  if (attErr) return { allowed: false, error: attErr };

  // Clinical Templates
  const tplErr = checkCollection('clinicalTemplates', 'clinical_templates.manage', 'clinical_templates.manage', 'les modèles cliniques');
  if (tplErr) return { allowed: false, error: tplErr };

  // Medications
  const medsErr = checkCollection('medications', 'medications.create', 'medications.update', 'le catalogue des médicaments');
  if (medsErr) return { allowed: false, error: medsErr };

  // Medical Acts
  const actsErr = checkCollection('medicalActs', 'medical_acts.manage', 'medical_acts.manage', 'les actes médicaux');
  if (actsErr) return { allowed: false, error: actsErr };

  // Appointments
  const apptsErr = checkCollection('appointments', 'appointments.create', 'appointments.update', 'les rendez-vous');
  if (apptsErr) return { allowed: false, error: apptsErr };

  // Waiting Queue
  const queueErr = checkCollection('waitingQueue', 'waiting_queue.create', 'waiting_queue.update', 'la salle d\'attente');
  if (queueErr) return { allowed: false, error: queueErr };

  // Billing Records
  const billErr = checkCollection('billingRecords', 'billing.create', 'billing.update', 'la facturation');
  if (billErr) return { allowed: false, error: billErr };

  // Internal Messages
  const msgErr = checkCollection('internalMessages', 'messages.send', 'messages.view', 'la messagerie interne');
  if (msgErr) return { allowed: false, error: msgErr };

  // Patients (Special handling: split Basic Identity vs Confidential Clinical Fields)
  if (Array.isArray(candidateDb.patients)) {
    const curPatients = Array.isArray(cur.patients) ? cur.patients : [];
    const curPatMap = new Map(curPatients.filter((p) => p && p.id).map((p) => [p.id, p]));
    const canCreatePat = hasPermission(actor, 'patients.create');
    const canUpdateBasic = hasPermission(actor, 'patients.update_basic');
    const canUpdateMed = hasPermission(actor, 'patients.update_medical');
    const canArchivePat = hasPermission(actor, 'patients.archive');

    const nextPatients = [];
    const seenIds = new Set();

    for (const incomingPat of candidateDb.patients) {
      if (!incomingPat || typeof incomingPat !== 'object' || !incomingPat.id) continue;
      seenIds.add(incomingPat.id);
      const existingPat = curPatMap.get(incomingPat.id);

      if (!existingPat) {
        if (!canCreatePat) {
          return { allowed: false, error: "Accès refusé : Vous n'êtes pas autorisé à créer un dossier patient." };
        }
        if (!canUpdateMed) {
          for (const mf of PATIENT_MEDICAL_FIELDS) {
            if (hasNonEmptyMedicalFieldValue(incomingPat[mf])) {
              return {
                allowed: false,
                error: "Accès refusé : Vous n'êtes pas autorisé à saisir des données médicales confidentielles sur le patient.",
              };
            }
          }
        }
        nextPatients.push(mergePatientForActor(null, incomingPat, actor));
      } else {
        // Check archive status transition
        if (Boolean(incomingPat.archived) !== Boolean(existingPat.archived) && !canArchivePat) {
          return { allowed: false, error: "Accès refusé : Vous n'êtes pas autorisé à archiver ou restaurer un dossier patient." };
        }

        // Check medical fields alteration when lacking patients.update_medical
        if (!canUpdateMed) {
          for (const mf of PATIENT_MEDICAL_FIELDS) {
            const incVal = incomingPat[mf];
            const srvVal = existingPat[mf];
            if (hasNonEmptyMedicalFieldValue(incVal) && stableJson(incVal) !== stableJson(srvVal)) {
              return {
                allowed: false,
                error: "Accès refusé : Vous n'êtes pas autorisé à modifier les informations médicales confidentielles du patient.",
              };
            }
          }
        }

        const merged = mergePatientForActor(existingPat, incomingPat, actor);
        if (!canUpdateBasic && stableJson(merged) !== stableJson(existingPat)) {
          return { allowed: false, error: "Accès refusé : Vous n'êtes pas autorisé à modifier les dossiers patients." };
        }
        nextPatients.push(merged);
      }
    }

    // Preserve any existing server patients missing from a partial payload if actor can't view/delete them
    for (const srvPat of curPatients) {
      if (srvPat && srvPat.id && !seenIds.has(srvPat.id)) {
        nextPatients.push(srvPat);
      }
    }
    prepared.patients = nextPatients;
  } else if (Array.isArray(cur.patients)) {
    prepared.patients = cur.patients;
  }

  // Settings
  if (candidateDb.settings && cur.settings) {
    if (stableJson(candidateDb.settings) !== stableJson(cur.settings) && !hasPermission(actor, 'settings.update')) {
      const c1 = candidateDb.settings;
      const c2 = cur.settings;
      const isFieldMutated = (k) => {
        if (c2[k] === undefined || c2[k] === null || c2[k] === '') return false;
        return String(c1[k] ?? '') !== String(c2[k] ?? '');
      };
      const coreChanged =
        isFieldMutated('clinicName') ||
        isFieldMutated('doctorName') ||
        isFieldMutated('specialty') ||
        isFieldMutated('orderNumber') ||
        isFieldMutated('phone') ||
        isFieldMutated('email') ||
        isFieldMutated('address') ||
        isFieldMutated('wilaya') ||
        (c2.workingHours !== undefined && stableJson(c1.workingHours) !== stableJson(c2.workingHours));
      if (coreChanged) {
        return {
          allowed: false,
          error: "Accès refusé : Vous n'êtes pas autorisé à modifier les paramètres du cabinet.",
        };
      }
      prepared.settings = cur.settings;
    }
  } else if (cur.settings && !candidateDb.settings) {
    prepared.settings = cur.settings;
  }

  // Users array inside DB blob
  if (Array.isArray(candidateDb.users) && Array.isArray(cur.users)) {
    const canManageUsers =
      hasPermission(actor, 'users.create') ||
      hasPermission(actor, 'users.change_role') ||
      hasPermission(actor, 'users.manage_permissions') ||
      hasPermission(actor, 'users.toggle_active') ||
      hasPermission(actor, 'users.delete');

    if (!canManageUsers) {
      const normalizeUserCompare = (u) => {
        const safe = stripSensitiveUserFields(u) || {};
        const perms = parsePermissionsJson(safe.permissions);
        const norm = {
          id: safe.id ? String(safe.id) : null,
          username: String(safe.username || '').trim().toLowerCase(),
          displayName: String(safe.displayName || safe.fullName || safe.username || '').trim(),
          role: isValidRole(safe.role) ? safe.role : 'SECRETARY',
          isActive: safe.isActive !== false,
        };
        if (Object.keys(perms).length > 0) {
          norm.permissions = perms;
        }
        return stableJson(norm);
      };
      const curUsersMap = new Map(
        cur.users
          .filter((u) => u && u.id)
          .map((u) => [String(u.id), normalizeUserCompare(u)])
      );
      for (const rawUser of candidateDb.users) {
        if (!rawUser || typeof rawUser !== 'object') continue;
        const uId = String(rawUser.id || '');
        if (!uId || !curUsersMap.has(uId) || curUsersMap.get(uId) !== normalizeUserCompare(rawUser)) {
          return {
            allowed: false,
            error: "Accès refusé : Seul l'administrateur peut modifier les comptes utilisateurs.",
          };
        }
      }
      prepared.users = cur.users;
    }
  }

  return { allowed: true, preparedDb: prepared };
}

module.exports = {
  VALID_ROLES,
  VALID_EDITIONS,
  EDITION_NAMES,
  MULTI_USER_ONLY_PERMISSIONS,
  ALL_PERMISSIONS,
  PATIENT_MEDICAL_FIELDS,
  ROLE_DEFAULT_PERMISSIONS,
  isValidRole,
  normalizeProductEdition,
  getEditionCommercialName,
  parsePermissionsJson,
  resolveEffectivePermissions,
  hasPermission,
  hasAnyPermission,
  sanitizePatientForActor,
  mergePatientForActor,
  stripSensitiveUserFields,
  sanitizeDatabaseForActor,
  normalizeSyncTableName,
  canActorArchiveModule,
  canActorDeletePermanentTable,
  validateAndPrepareSyncForActor,
};
