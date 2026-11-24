import fs from 'fs';
import path from 'path';
import os from 'os';
import { createRequire } from 'module';

import * as frontendPerms from '../src/services/permissions';
import * as supabasePerms from '../supabase/functions/_shared/permissions.ts';
import * as supabaseSanitize from '../supabase/functions/_shared/sanitize.ts';

const require = createRequire(import.meta.url);
const electronPerms = require('../electron/permissions.cjs');

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string) {
  if (condition) {
    console.log(`   \x1b[32m✔ PASS\x1b[0m ${label}`);
    passed++;
  } else {
    console.error(`   \x1b[31m✘ FAIL\x1b[0m ${label}`);
    failed++;
  }
}

async function run() {
  console.log('====================================================================');
  console.log('   MEDIFLOW DZ — RBAC & GRANULAR PERMISSIONS VERIFICATION SUITE     ');
  console.log('====================================================================');

  // --------------------------------------------------------------------------
  // 1. Cross-Layer Permission Registry Parity (Frontend <-> Electron <-> Edge)
  // --------------------------------------------------------------------------
  console.log('\n[1/5] Cross-Layer Permission Registry Parity');
  const feAll = [...frontendPerms.ALL_PERMISSIONS].sort();
  const elAll = [...electronPerms.ALL_PERMISSIONS].sort();
  const sbAll = [...supabasePerms.ALL_PERMISSIONS].sort();
  assert(
    JSON.stringify(feAll) === JSON.stringify(elAll) &&
      JSON.stringify(feAll) === JSON.stringify(sbAll),
    `ALL_PERMISSIONS identical across Frontend, Electron CJS, and Supabase Edge (${feAll.length} keys)`
  );

  for (const role of ['ADMIN', 'DOCTOR', 'SECRETARY'] as const) {
    const feMap = frontendPerms.ROLE_DEFAULT_PERMISSIONS[role];
    const elMap = electronPerms.ROLE_DEFAULT_PERMISSIONS[role];
    const sbMap = supabasePerms.ROLE_DEFAULT_PERMISSIONS[role];
    const allMatch = feAll.every((p) => feMap[p] === elMap[p] && feMap[p] === sbMap[p]);
    assert(allMatch, `ROLE_DEFAULT_PERMISSIONS[${role}] identical across all 3 runtimes`);
  }

  assert(
    JSON.stringify([...frontendPerms.SINGLE_USER_BLOCKED_PERMISSIONS].sort()) ===
      JSON.stringify([...electronPerms.MULTI_USER_ONLY_PERMISSIONS].sort()) &&
      JSON.stringify([...frontendPerms.SINGLE_USER_BLOCKED_PERMISSIONS].sort()) ===
        JSON.stringify([...supabasePerms.MULTI_USER_ONLY_PERMISSIONS].sort()),
    'SINGLE_USER / MULTI_USER_ONLY blocked permissions identical across all 3 runtimes'
  );

  assert(
    JSON.stringify([...frontendPerms.PATIENT_MEDICAL_FIELDS]) ===
      JSON.stringify([...electronPerms.PATIENT_MEDICAL_FIELDS]) &&
      JSON.stringify([...frontendPerms.PATIENT_MEDICAL_FIELDS]) ===
        JSON.stringify([...supabasePerms.PATIENT_MEDICAL_FIELDS]),
    'PATIENT_MEDICAL_FIELDS identical across all 3 runtimes'
  );

  // --------------------------------------------------------------------------
  // 2. Role Defaults, Custom Overrides, Anti-Lockout & Edition Locks
  // --------------------------------------------------------------------------
  console.log('\n[2/5] Permission Resolution, Overrides & Edition Locks');
  const docActor = { role: 'DOCTOR' as const };
  assert(
    frontendPerms.hasPermission(docActor, 'consultations.create') &&
      frontendPerms.hasPermission(docActor, 'patients.view_medical') &&
      frontendPerms.hasPermission(docActor, 'prescriptions.print') &&
      !frontendPerms.hasPermission(docActor, 'users.create') &&
      !frontendPerms.hasPermission(docActor, 'billing.delete_permanent') &&
      !frontendPerms.hasPermission(docActor, 'reports.view_financial'),
    'DOCTOR default role grants clinical care while withholding admin/purge/financial globals'
  );

  const secActor = { role: 'SECRETARY' as const };
  assert(
    frontendPerms.hasPermission(secActor, 'patients.view') &&
      frontendPerms.hasPermission(secActor, 'patients.update_basic') &&
      frontendPerms.hasPermission(secActor, 'appointments.create') &&
      frontendPerms.hasPermission(secActor, 'waiting_queue.call') &&
      frontendPerms.hasPermission(secActor, 'billing.record_payment') &&
      frontendPerms.hasPermission(secActor, 'reports.view_basic') &&
      !frontendPerms.hasPermission(secActor, 'patients.view_medical') &&
      !frontendPerms.hasPermission(secActor, 'consultations.view') &&
      !frontendPerms.hasPermission(secActor, 'prescriptions.view') &&
      !frontendPerms.hasPermission(secActor, 'medical_documents.view') &&
      !frontendPerms.hasPermission(secActor, 'reports.view_financial') &&
      !frontendPerms.hasPermission(secActor, 'archive.view') &&
      !frontendPerms.hasPermission(secActor, 'settings.view'),
    'SECRETARY default role grants reception/billing/basic stats and blocks clinical/admin/financial data'
  );

  const lockedAdmin = frontendPerms.resolveEffectivePermissions({
    role: 'ADMIN',
    permissions: {
      'users.view': false,
      'users.change_role': false,
      'users.manage_permissions': false,
      'settings.view': false,
      'billing.delete_permanent': false,
    },
    clinicEdition: 'MULTI_USER',
  });
  assert(
    lockedAdmin['users.view'] === true &&
      lockedAdmin['users.change_role'] === true &&
      lockedAdmin['users.manage_permissions'] === true &&
      lockedAdmin['settings.view'] === true &&
      lockedAdmin['billing.delete_permanent'] === false,
    'ADMIN anti-lockout preserves governance keys while allowing non-locked toggles'
  );

  const soloAdmin = frontendPerms.resolveEffectivePermissions({
    role: 'ADMIN',
    clinicEdition: 'SINGLE_USER',
  });
  assert(
    !soloAdmin['users.view'] &&
      !soloAdmin['users.create'] &&
      !soloAdmin['users.manage_permissions'] &&
      soloAdmin['settings.view'] === true,
    'SINGLE_USER edition blocks users.* permissions even for ADMIN'
  );

  const secWithMedicalGrant = {
    role: 'SECRETARY' as const,
    permissions: { 'vitals.view': true, 'vitals.create': true, 'billing.print_receipt': false },
  };
  assert(
    frontendPerms.hasPermission(secWithMedicalGrant, 'vitals.view') &&
      frontendPerms.hasPermission(secWithMedicalGrant, 'vitals.create') &&
      !frontendPerms.hasPermission(secWithMedicalGrant, 'billing.print_receipt') &&
      frontendPerms.hasCustomPermissionOverrides(secWithMedicalGrant),
    'Custom boolean overrides grant & revoke individual permissions accurately'
  );

  // --------------------------------------------------------------------------
  // 3. Frontend & Edge Shared Sanitization, AI Vision Scope & Sync Guard
  // --------------------------------------------------------------------------
  console.log('\n[3/5] Sanitization, AI Vision Categories & Supabase Sync Validation');
  const sampleDb: any = {
    patients: [
      {
        id: 'pat-1',
        reference: 'PAT-001',
        firstName: 'Yasmine',
        lastName: 'Khelifi',
        phone: '0550112233',
        bloodGroup: 'A+',
        allergies: ['Amoxicilline'],
        chronicDiseases: ['Asthme'],
        medicalHistory: 'Appendicectomie 2018',
        surgicalHistory: 'Appendicectomie',
        currentTreatments: 'Ventoline',
      },
    ],
    consultations: [{ id: 'con-1', patientId: 'pat-1', diagnosis: 'Bronchite' }],
    prescriptions: [{ id: 'rx-1', patientId: 'pat-1', medications: [] }],
    appointments: [{ id: 'apt-1', patientId: 'pat-1', date: '2026-11-24' }],
    waitingQueue: [{ id: 'wq-1', patientId: 'pat-1', status: 'waiting' }],
    medicalDocuments: [{ id: 'doc-1', patientId: 'pat-1', title: 'Certificat' }],
    medications: [{ id: 'med-1', name: 'Doliprane' }],
    medicalActs: [{ id: 'act-1', name: 'Consultation', price: 2000 }],
    billingRecords: [{ id: 'bil-1', patientId: 'pat-1', totalAmount: 2000 }],
    internalMessages: [{ id: 'msg-1', content: 'Patient arrivé' }],
    patientMedicalHistories: [{ id: 'his-1', patientId: 'pat-1', title: 'Asthme' }],
    patientVitalEntries: [{ id: 'vit-1', patientId: 'pat-1', systolic: 120 }],
    clinicalTemplates: [{ id: 'tpl-1', name: 'Modèle Grippe' }],
    medicalAttachments: [{ id: 'att-1', patientId: 'pat-1', fileName: 'radio.png' }],
    labCatalogues: [{ id: 'lab-1', name: 'NFS' }],
    labPanels: [{ id: 'pnl-1', name: 'Bilan' }],
    users: [{ id: 'usr-1', username: 'sec', role: 'SECRETARY', passwordHash: 'secret' }],
    settings: { clinicName: 'Clinique El Amal' },
  };

  const sanitizedSec = frontendPerms.sanitizeDatabaseForActor(sampleDb, secActor);
  assert(
    sanitizedSec.patients.length === 1 &&
      sanitizedSec.patients[0].phone === '0550112233' &&
      sanitizedSec.patients[0].allergies === undefined &&
      sanitizedSec.patients[0].bloodGroup === undefined &&
      sanitizedSec.patients[0].medicalHistory === undefined &&
      sanitizedSec.consultations.length === 0 &&
      sanitizedSec.prescriptions.length === 0 &&
      sanitizedSec.medicalDocuments.length === 0 &&
      (sanitizedSec.patientMedicalHistories?.length ?? 0) === 0 &&
      (sanitizedSec.patientVitalEntries?.length ?? 0) === 0 &&
      sanitizedSec.appointments.length === 1 &&
      sanitizedSec.billingRecords.length === 1,
    'Frontend sanitizeDatabaseForActor strips PHI & clinical collections for SECRETARY while keeping ops'
  );

  const edgeSanitizedSec = supabaseSanitize.sanitizeDatabaseForActor(sampleDb, secActor) as any;
  assert(
    Array.isArray(edgeSanitizedSec.patients) &&
      edgeSanitizedSec.patients[0].allergies === undefined &&
      edgeSanitizedSec.consultations.length === 0 &&
      edgeSanitizedSec.users[0].passwordHash === undefined,
    'Supabase _shared/sanitizeDatabaseForActor strips PHI, clinical collections & secret user fields'
  );

  const secVision = frontendPerms.getAllowedVisionCategoriesForActor(secActor);
  const docVision = frontendPerms.getAllowedVisionCategoriesForActor(docActor);
  assert(
    secVision.has('patients') &&
      secVision.has('appointments') &&
      secVision.has('payments') &&
      !secVision.has('consultations') &&
      !secVision.has('prescriptions') &&
      !secVision.has('vitals') &&
      docVision.has('consultations') &&
      docVision.has('prescriptions'),
    'AI Vision import categories strictly follow role permissions'
  );

  const badConsSync = supabaseSanitize.validateAndPrepareSyncForActor(secActor, sampleDb, {
    ...sampleDb,
    consultations: [...sampleDb.consultations, { id: 'con-bad', patientId: 'pat-1', diagnosis: 'Hack' }],
  });
  assert(badConsSync.allowed === false, 'Supabase sync validator rejects SECRETARY consultation mutation');

  const safeBasicPatientSync = supabaseSanitize.validateAndPrepareSyncForActor(secActor, sampleDb, {
    ...sampleDb,
    patients: [{ id: 'pat-1', reference: 'PAT-001', firstName: 'Yasmine', lastName: 'Khelifi', phone: '0770998877', allergies: [] }],
  });
  assert(
    safeBasicPatientSync.allowed === true &&
      (safeBasicPatientSync.preparedDb.patients as any)[0].phone === '0770998877' &&
      (safeBasicPatientSync.preparedDb.patients as any)[0].bloodGroup === 'A+' &&
      JSON.stringify((safeBasicPatientSync.preparedDb.patients as any)[0].allergies) === '["Amoxicilline"]',
    'Supabase sync validator allows SECRETARY basic patient update while preserving server PHI fields'
  );

  const secDelCheck = supabaseSanitize.validateDeletedRecordsForActor(secActor, [
    { tableName: 'billingRecords', recordId: 'bil-1' },
  ]);
  const adminDelCheck = supabaseSanitize.validateDeletedRecordsForActor('ADMIN', [
    { tableName: 'billingRecords', recordId: 'bil-1' },
  ]);
  assert(
    secDelCheck.valid === false && secDelCheck.statusCode === 403 && adminDelCheck.valid === true,
    'Supabase delete tombstone validator returns 403 for SECRETARY on billingRecords and allows ADMIN'
  );

  // --------------------------------------------------------------------------
  // 4. Live Electron SQLite (database.cjs + auth.cjs) RBAC Enforcement
  // --------------------------------------------------------------------------
  console.log('\n[4/5] Electron SQLite (database.cjs + auth.cjs) RBAC Enforcement');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-rbac-test-'));
  const sqlitePath = path.join(tmpDir, 'sqlite-rbac.db');
  process.env.MEDIFLOW_TEST_DB_PATH = sqlitePath;
  process.env.MEDIFLOW_IS_TEST_ENV = '1';

  const database = require('../electron/database.cjs');
  const auth = require('../electron/auth.cjs');

  database.initDatabase(sqlitePath);
  const setupRes = auth.setupInitialCabinetAndAdmin({
    clinic: { clinicName: 'Cabinet RBAC', doctorName: 'Dr. Owner', specialty: 'Généraliste' },
    admin: { username: 'admin_owner', fullName: 'Owner Admin', password: 'OwnerPassword123!' },
  });
  assert(setupRes.success === true, 'SQLite clinic + owner admin initialized');
  const ownerToken = setupRes.sessionToken;

  const createDoc = auth.createUserAccount(
    ownerToken,
    { username: 'doc_user', displayName: 'Dr. Karim', role: 'DOCTOR' },
    'DoctorPassword123!'
  );
  const createSec = auth.createUserAccount(
    ownerToken,
    { username: 'sec_user', displayName: 'Secrétaire Amira', role: 'SECRETARY' },
    'SecretaryPassword123!'
  );
  const createAdmin2 = auth.createUserAccount(
    ownerToken,
    { username: 'admin_second', displayName: 'Second Admin', role: 'ADMIN' },
    'Admin2Password123!'
  );
  assert(
    createDoc.success && createSec.success && createAdmin2.success,
    'Created DOCTOR, SECRETARY, and secondary ADMIN accounts'
  );

  // Seed clinical + patient PHI data as ADMIN
  const nowIso = new Date().toISOString();
  const adminActor = { role: 'ADMIN', userId: setupRes.user.id, clinicEdition: 'MULTI_USER' };
  const initialSave = database.saveDatabase(
    {
      ...database.getDatabase(adminActor).data,
      patients: [
        {
          id: 'pat-sqlite-1',
          reference: 'PAT-SQL-1',
          firstName: 'Sami',
          lastName: 'Brahimi',
          birthDate: '1988-04-12',
          gender: 'M',
          phone: '0551112233',
          bloodGroup: 'O-',
          allergies: ['Sulfamides'],
          medicalHistory: 'Hypertension artérielle',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      consultations: [
        {
          id: 'con-sqlite-1',
          reference: 'CONS-SQL-1',
          patientId: 'pat-sqlite-1',
          patientName: 'Sami Brahimi',
          date: nowIso,
          reason: 'Contrôle',
          diagnosis: 'HTA contrôlée',
          status: 'COMPLETED',
          fee: 2500,
          billingStatus: 'PAID',
          createdAt: nowIso,
        },
      ],
      billingRecords: [
        {
          id: 'bil-sqlite-1',
          reference: 'FAC-SQL-1',
          date: nowIso,
          patientId: 'pat-sqlite-1',
          patientName: 'Sami Brahimi',
          totalAmount: 2500,
          amountPaid: 2500,
          balanceDue: 0,
          paymentMethod: 'CASH',
          status: 'PAID',
          createdAt: nowIso,
        },
      ],
    },
    adminActor
  );
  assert(initialSave.success === true, 'Admin saved initial PHI, consultation & billing into SQLite');

  const secLogin = auth.loginUser('sec_user', 'SecretaryPassword123!');
  const docLogin = auth.loginUser('doc_user', 'DoctorPassword123!');
  assert(secLogin.success && docLogin.success, 'SECRETARY and DOCTOR logged in');

  const secToken = secLogin.sessionToken || secLogin.token;
  const docToken = docLogin.sessionToken || docLogin.token;
  const secResolved = auth.resolveActorFromSession(secToken);
  const docResolved = auth.resolveActorFromSession(docToken);

  const secDbView = database.getDatabaseForActor(secResolved.actor).data;
  const docDbView = database.getDatabaseForActor(docResolved.actor).data;
  assert(
    secDbView.consultations.length === 0 &&
      secDbView.patients[0].allergies === undefined &&
      secDbView.patients[0].bloodGroup === undefined &&
      docDbView.consultations.length === 1 &&
      docDbView.patients[0].bloodGroup === 'O-',
    'SQLite getDatabaseForActor redacts PHI/consultations for SECRETARY while returning them for DOCTOR'
  );

  // SECRETARY attempts unauthorized consultation creation -> forbidden
  const secBadSave = database.saveDatabaseForActor(
    {
      ...secDbView,
      consultations: [{ id: 'con-sec-hack', patientId: 'pat-sqlite-1', diagnosis: 'Hack' }],
    },
    secResolved.actor
  );
  assert(secBadSave.success === false && secBadSave.forbidden === true, 'SQLite saveDatabaseForActor rejects SECRETARY creating consultation');

  // SECRETARY updates basic phone -> succeeds AND preserves server PHI & consultations
  const secBasicUpdate = database.saveDatabaseForActor(
    {
      ...secDbView,
      patients: [{ ...secDbView.patients[0], phone: '0666777888', bloodGroup: 'AB+' }],
    },
    secResolved.actor
  );
  assert(
    secBasicUpdate.success === false && secBasicUpdate.forbidden === true,
    'SQLite rejects SECRETARY attempting to inject bloodGroup=AB+ on patient save'
  );

  const secCleanBasicUpdate = database.saveDatabaseForActor(
    {
      ...secDbView,
      patients: [{ ...secDbView.patients[0], phone: '0666777888' }],
    },
    secResolved.actor
  );
  const afterSecAdminView = database.getDatabase(adminActor).data;
  assert(
    secCleanBasicUpdate.success === true &&
      afterSecAdminView.patients[0].phone === '0666777888' &&
      afterSecAdminView.patients[0].bloodGroup === 'O-' &&
      JSON.stringify(afterSecAdminView.patients[0].allergies) === '["Sulfamides"]' &&
      afterSecAdminView.consultations.length === 1,
    'SQLite allows SECRETARY basic phone update while preserving server PHI & consultations'
  );

  // Access update protections & instant session revocation
  const secTryEscalate = auth.updateUserAccess(secToken, { userId: createSec.user.id, role: 'ADMIN' });
  const ownerSelfDemote = auth.updateUserAccess(ownerToken, { userId: setupRes.user.id, role: 'DOCTOR' });
  const docTryDevices = auth.getClinicDevices(docToken);
  const secTryAudit = auth.getSecurityAuditLogs(secToken, 10);
  const docTryReset = auth.adminResetEmployeePassword(docToken, createSec.user.id, 'DoctorPassword123!');
  assert(
    !secTryEscalate.success &&
      secTryEscalate.forbidden === true &&
      !ownerSelfDemote.success &&
      docTryDevices.forbidden === true &&
      secTryAudit.forbidden === true &&
      docTryReset.forbidden === true,
    'auth.cjs blocks privilege escalation, owner self-demotion, devices, audit logs & pwd reset for unauthorized actors'
  );

  // Admin grants consultations.view to sec_user -> immediately invalidates secToken
  const grantRes = auth.updateUserAccess(ownerToken, {
    userId: createSec.user.id,
    permissions: { 'consultations.view': true },
  });
  const secOldVal = auth.validateSession(secToken);
  const secReLogin = auth.loginUser('sec_user', 'SecretaryPassword123!');
  assert(
    grantRes.success === true &&
      secOldVal.valid === false &&
      secReLogin.success === true &&
      secReLogin.session?.effectivePermissions?.['consultations.view'] === true,
    'auth.updateUserAccess updates granular permissions, invalidates old session, and reflects on fresh login'
  );

  // Revoke custom override back
  auth.updateUserAccess(ownerToken, { userId: createSec.user.id, permissions: {} });

  // Last active admin protection when demoting admin_second then verifying owner still protected
  const demoteAdmin2 = auth.updateUserAccess(ownerToken, { userId: createAdmin2.user.id, role: 'DOCTOR' });
  assert(demoteAdmin2.success === true, 'Owner admin can demote secondary admin to DOCTOR');

  // --------------------------------------------------------------------------
  // 5. Live Express CentralBackend HTTP Server Multi-Device RBAC Enforcement
  // --------------------------------------------------------------------------
  console.log('\n[5/5] Express CentralBackend HTTP Server RBAC Enforcement');
  const { startCentralBackendHttpServer } = require('../electron/centralBackend.cjs');
  const centralDbPath = path.join(tmpDir, 'central-rbac.db');
  const serverInfo = await startCentralBackendHttpServer(0, centralDbPath);
  const baseUrl = serverInfo.url;

  const api = async (
    route: string,
    opts: { method?: string; token?: string; deviceId?: string; body?: unknown } = {}
  ) => {
    const res = await fetch(`${baseUrl}${route}`, {
      method: opts.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.deviceId ? { 'x-device-id': opts.deviceId } : {}),
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  try {
    const licAct = await api('/license/activate', {
      method: 'POST',
      body: { licenseKey: 'MEDI-RBAC-TEST-9999', deviceId: 'DEV-ADM-1', deviceName: 'Admin PC' },
    });
    assert(licAct.json.success === true, 'CentralBackend license activated for multi-device test');

    const cSetup = await api('/clinic/setup', {
      method: 'POST',
      body: {
        licenseKey: 'MEDI-RBAC-TEST-9999',
        deviceId: 'DEV-ADM-1',
        deviceName: 'Admin PC',
        setupAuthorizationToken: licAct.json.setupAuthorizationToken,
        clinic: { clinicName: 'Clinique Centrale RBAC', doctorName: 'Dr. Chef', specialty: 'Cardiologie' },
        admin: { username: 'chef_admin', fullName: 'Dr. Chef', password: 'ChefAdminPassword123!' },
      },
    });
    assert(cSetup.json.success === true, 'CentralBackend initial clinic setup succeeded');
    const cAdminToken = cSetup.json.sessionToken;

    const cDocCreate = await api('/users/create', {
      method: 'POST',
      token: cAdminToken,
      deviceId: 'DEV-ADM-1',
      body: { user: { username: 'medecin_1', displayName: 'Dr. Samira', role: 'DOCTOR' }, password: 'DocPassword123!' },
    });
    const cSecCreate = await api('/users/create', {
      method: 'POST',
      token: cAdminToken,
      deviceId: 'DEV-ADM-1',
      body: { user: { username: 'sec_1', displayName: 'Nadia Sec', role: 'SECRETARY' }, password: 'SecPassword123!' },
    });
    assert(cDocCreate.status === 200 && cSecCreate.status === 200, 'CentralBackend created DOCTOR & SECRETARY');

    const cDocAuth = await api('/devices/authorize', {
      method: 'POST',
      body: {
        licenseKey: 'MEDI-RBAC-TEST-9999',
        deviceId: 'DEV-DOC-1',
        deviceName: 'Poste Médecin',
        username: 'medecin_1',
        password: 'DocPassword123!',
      },
    });
    const cSecAuth = await api('/devices/authorize', {
      method: 'POST',
      body: {
        licenseKey: 'MEDI-RBAC-TEST-9999',
        deviceId: 'DEV-SEC-1',
        deviceName: 'Poste Accueil',
        username: 'sec_1',
        password: 'SecPassword123!',
      },
    });
    assert(
      cDocAuth.json.success === true && cSecAuth.json.success === true,
      'CentralBackend authorized DOCTOR & SECRETARY workstations'
    );
    const cDocToken = cDocAuth.json.token || cDocAuth.json.sessionToken;
    let cSecToken = cSecAuth.json.token || cSecAuth.json.sessionToken;

    // Seed clinical + billing data as ADMIN
    const pullAdmin = await api('/data', { token: cAdminToken, deviceId: 'DEV-ADM-1' });
    const cSyncSeed = await api('/data/sync', {
      method: 'POST',
      token: cAdminToken,
      deviceId: 'DEV-ADM-1',
      body: {
        baseVersion: pullAdmin.json.version,
        databaseData: {
          ...pullAdmin.json.data,
          patients: [
            {
              id: 'pat-c-1',
              reference: 'PAT-C-1',
              firstName: 'Amine',
              lastName: 'Ziani',
              phone: '0550445566',
              bloodGroup: 'B+',
              allergies: ['Latex'],
              medicalHistory: 'Diabète Type 2',
            },
          ],
          consultations: [{ id: 'con-c-1', patientId: 'pat-c-1', diagnosis: 'Suivi glycémique' }],
          billingRecords: [{ id: 'bil-c-1', patientId: 'pat-c-1', totalAmount: 3000 }],
          appointments: [{ id: 'apt-c-1', patientId: 'pat-c-1', date: '2026-11-24' }],
        },
      },
    });
    assert(cSyncSeed.status === 200 && cSyncSeed.json.success === true, 'CentralBackend seeded clinic data');

    // SECRETARY GET /data redacts clinical fields/tables
    const secPull = await api('/data', { token: cSecToken, deviceId: 'DEV-SEC-1' });
    assert(
      secPull.status === 200 &&
        secPull.json.data.consultations.length === 0 &&
        secPull.json.data.patients[0].allergies === undefined &&
        secPull.json.data.patients[0].bloodGroup === undefined &&
        secPull.json.data.billingRecords.length === 1,
      'CentralBackend GET /data redacts PHI/clinical data for SECRETARY while retaining billingRecords'
    );

    // SECRETARY POST /data/sync trying to inject consultation -> 403
    const secBadPush = await api('/data/sync', {
      method: 'POST',
      token: cSecToken,
      deviceId: 'DEV-SEC-1',
      body: {
        baseVersion: secPull.json.version,
        databaseData: {
          ...secPull.json.data,
          consultations: [{ id: 'con-sec-illegal', patientId: 'pat-c-1', diagnosis: 'Hack' }],
        },
      },
    });
    assert(secBadPush.status === 403, `CentralBackend rejects SECRETARY clinical write with 403 (got ${secBadPush.status})`);

    // SECRETARY POST /data/sync updating patient phone -> 200 AND preserves server PHI
    const secGoodPush = await api('/data/sync', {
      method: 'POST',
      token: cSecToken,
      deviceId: 'DEV-SEC-1',
      body: {
        baseVersion: secPull.json.version,
        databaseData: {
          ...secPull.json.data,
          patients: [{ ...secPull.json.data.patients[0], phone: '0771223344' }],
        },
      },
    });
    const adminPullAfter = await api('/data', { token: cAdminToken, deviceId: 'DEV-ADM-1' });
    assert(
      secGoodPush.status === 200 &&
        adminPullAfter.json.data.patients[0].phone === '0771223344' &&
        adminPullAfter.json.data.patients[0].bloodGroup === 'B+' &&
        JSON.stringify(adminPullAfter.json.data.patients[0].allergies) === '["Latex"]' &&
        adminPullAfter.json.data.consultations.length === 1,
      'CentralBackend allows SECRETARY basic patient update while preserving server PHI & consultations'
    );

    // HTTP 403 guards on delete, audit-logs, devices, user management
    const secDelPat = await api('/records/delete', {
      method: 'POST',
      token: cSecToken,
      deviceId: 'DEV-SEC-1',
      body: { tableName: 'patients', recordId: 'pat-c-1' },
    });
    const docDelBill = await api('/records/delete', {
      method: 'POST',
      token: cDocToken,
      deviceId: 'DEV-DOC-1',
      body: { tableName: 'billingRecords', recordId: 'bil-c-1' },
    });
    const docAudit = await api('/audit-logs', { token: cDocToken, deviceId: 'DEV-DOC-1' });
    const secDevices = await api('/devices', { token: cSecToken, deviceId: 'DEV-SEC-1' });
    const docCreateUser = await api('/users/create', {
      method: 'POST',
      token: cDocToken,
      deviceId: 'DEV-DOC-1',
      body: { user: { username: 'unauth', displayName: 'Unauth', role: 'SECRETARY' }, password: 'Password123!' },
    });
    const adminDelApt = await api('/records/delete', {
      method: 'POST',
      token: cAdminToken,
      deviceId: 'DEV-ADM-1',
      body: { tableName: 'appointments', recordId: 'apt-c-1' },
    });
    assert(
      secDelPat.status === 403 &&
        docDelBill.status === 403 &&
        docAudit.status === 403 &&
        secDevices.status === 403 &&
        docCreateUser.status === 403 &&
        adminDelApt.status === 200,
      'CentralBackend HTTP endpoints return 403 for unauthorized actions and 200 for ADMIN'
    );

    // /users/update-access updates permissions and immediately invalidates target token
    const cGrant = await api('/users/update-access', {
      method: 'POST',
      token: cAdminToken,
      deviceId: 'DEV-ADM-1',
      body: { userId: cSecCreate.json.user.id, permissions: { 'reports.view_financial': true } },
    });
    const secCheckOldSession = await api('/validate-session', {
      method: 'POST',
      token: cSecToken,
      deviceId: 'DEV-SEC-1',
      body: { token: cSecToken },
    });
    assert(
      cGrant.status === 200 &&
        cGrant.json.success === true &&
        secCheckOldSession.status === 401 &&
        secCheckOldSession.json.valid === false,
      'CentralBackend /users/update-access invalidates target remote session immediately'
    );
  } finally {
    await serverInfo.close();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }

  console.log('\n====================================================================');
  console.log(`   RBAC TEST SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('====================================================================');
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal RBAC test suite error:', err);
  process.exit(1);
});
