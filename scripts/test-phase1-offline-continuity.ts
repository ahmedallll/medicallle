import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import { PERMISSION_KEYS as FRONTEND_KEYS } from '../src/utils/rbac.ts';

const require = createRequire(import.meta.url);
const database = require('../electron/database.cjs');
const electronRbac = require('../electron/rbac.cjs');
const { SupabaseSyncClient } = require('../electron/supabaseSyncClient.cjs');

console.log('=========================================================================');
console.log('   MEDIFLOW DZ — PHASE 1 OFFLINE CONTINUITY REGRESSION SUITE             ');
console.log('=========================================================================');

const rootDir = path.resolve('.');
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-phase1-'));

function buildBaseDb(overrides: Record<string, any> = {}) {
  return {
    patients: [],
    consultations: [],
    prescriptions: [],
    medications: [],
    appointments: [],
    waitingQueue: [],
    medicalDocuments: [],
    medicalActs: [],
    billingRecords: [],
    internalMessages: [],
    users: [],
    patientMedicalHistories: [],
    patientVitalEntries: [],
    clinicalTemplates: [],
    medicalAttachments: [],
    labCatalogues: [],
    labPanels: [],
    settings: {
      clinicName: 'Cabinet Phase 1',
      doctorName: 'Dr. Amine',
      specialty: 'Médecine Générale',
      language: 'fr',
      currencySymbol: 'DA',
    },
    ...overrides,
  };
}

function createPhase1MockHarness() {
  let networkOnline = true;
  let version = 1;
  const callLog: string[] = [];
  const deletedRecords: Array<{ table_name: string; record_id: string }> = [];
  let rejectDeleteWith403 = false;
  const revokedTokens = new Set<string>();

  const serverUsers = [
    { id: 'mem-doc', username: 'dr.amine', displayName: 'Dr. Amine', role: 'DOCTOR', isActive: true, customPermissions: null },
    { id: 'mem-admin', username: 'admin', displayName: 'Admin Clinic', role: 'ADMIN', isActive: true, customPermissions: null },
    { id: 'mem-sec', username: 'salma', displayName: 'Salma Sec', role: 'SECRETARY', isActive: true, customPermissions: null },
  ];

  let serverDb: any = buildBaseDb({
    users: serverUsers,
    patients: [
      {
        id: 'pat-initial',
        reference: 'PAT-2026-0001',
        firstName: 'Karim',
        lastName: 'Ziani',
        birthDate: '1985-04-10',
        gender: 'M',
        phone: '0551000001',
        createdAt: '2026-11-20T08:00:00.000Z',
        updatedAt: '2026-11-20T08:00:00.000Z',
      },
      {
        id: 'pat-to-delete-remotely',
        reference: 'PAT-2026-0002',
        firstName: 'Delete',
        lastName: 'Me',
        birthDate: '1990-01-01',
        gender: 'F',
        phone: '0551000002',
        createdAt: '2026-11-20T08:00:00.000Z',
        updatedAt: '2026-11-20T08:00:00.000Z',
      },
    ],
  });

  const sessions = new Map<string, { user: any }>([
    ['tok.doc.1', { user: serverUsers[0] }],
    ['tok.admin.2', { user: serverUsers[1] }],
    ['tok.sec.3', { user: serverUsers[2] }],
  ]);

  const fetchImpl = async (url: string, init: any = {}) => {
    const parsed = new URL(url);
    const pathname = parsed.pathname;
    const subRoute = pathname
      .replace(/^\/functions\/v1\/clinic-(public|api)/, '')
      .replace(/^\/+/, '/');
    callLog.push(`${init.method || 'GET'} ${subRoute}`);

    if (!networkOnline) {
      throw new TypeError('fetch failed');
    }

    const headers = new Headers(init.headers || {});
    const authHeader = headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const body = init.body ? JSON.parse(String(init.body)) : {};

    if (subRoute === '/health') {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ status: 'ok', success: true }),
      };
    }

    if (subRoute === '/validate-session') {
      const checkTok = token || body.token || '';
      if (revokedTokens.has(checkTok)) {
        return {
          ok: false,
          status: 403,
          text: async () =>
            JSON.stringify({ valid: false, isRevoked: true, error: 'Poste révoqué par administrateur.' }),
        };
      }
      const sess = sessions.get(checkTok);
      if (!sess) {
        return {
          ok: false,
          status: 401,
          text: async () => JSON.stringify({ valid: false, error: 'Session expirée.' }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            valid: true,
            user: sess.user,
            clinic: { id: 'clinic-1', clinicName: 'Cabinet Phase 1', licenseKey: 'MFDZ-PHASE1-TEST' },
          }),
      };
    }

    if (subRoute === '/data' && (init.method || 'GET') === 'GET') {
      if (revokedTokens.has(token)) {
        return {
          ok: false,
          status: 403,
          text: async () => JSON.stringify({ success: false, isRevoked: true, error: 'Poste révoqué.' }),
        };
      }
      if (!sessions.has(token)) {
        return {
          ok: false,
          status: 401,
          text: async () => JSON.stringify({ success: false, error: 'Session invalide.' }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            success: true,
            version,
            data: structuredClone(serverDb),
            deletedRecords: structuredClone(deletedRecords),
          }),
      };
    }

    if (subRoute === '/data/sync' && init.method === 'POST') {
      if (revokedTokens.has(token)) {
        return {
          ok: false,
          status: 403,
          text: async () => JSON.stringify({ success: false, isRevoked: true, error: 'Poste révoqué.' }),
        };
      }
      const sess = sessions.get(token);
      if (!sess) {
        return {
          ok: false,
          status: 401,
          text: async () => JSON.stringify({ success: false, error: 'Session invalide.' }),
        };
      }
      if (Number.isInteger(body.baseVersion) && body.baseVersion < version) {
        return {
          ok: false,
          status: 409,
          text: async () => JSON.stringify({ success: false, conflict: true, currentVersion: version }),
        };
      }

      const incoming = body.databaseData || {};
      const collections = [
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
        'patientMedicalHistories',
        'patientVitalEntries',
        'clinicalTemplates',
        'medicalAttachments',
        'labCatalogues',
        'labPanels',
      ];
      for (const col of collections) {
        const deletedSet = new Set(
          deletedRecords.filter((d) => d.table_name === col).map((d) => d.record_id)
        );
        const byId = new Map<string, any>();
        for (const r of serverDb[col] || []) {
          if (r?.id && !deletedSet.has(r.id)) byId.set(r.id, r);
        }
        for (const r of incoming[col] || []) {
          if (!r?.id || deletedSet.has(r.id)) continue;
          const prev = byId.get(r.id);
          if (!prev) {
            byId.set(r.id, r);
          } else {
            const prevTs = new Date(prev.updatedAt || prev.createdAt || 0).getTime() || 0;
            const nextTs = new Date(r.updatedAt || r.createdAt || 0).getTime() || 0;
            if (nextTs >= prevTs) byId.set(r.id, r);
          }
        }
        serverDb[col] = Array.from(byId.values());
      }
      version += 1;
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            success: true,
            version,
            data: structuredClone(serverDb),
            deletedRecords: structuredClone(deletedRecords),
          }),
      };
    }

    if (subRoute === '/records/delete' && init.method === 'POST') {
      const sess = sessions.get(token);
      if (!sess) {
        return {
          ok: false,
          status: 401,
          text: async () => JSON.stringify({ success: false, error: 'Session invalide.' }),
        };
      }
      if (rejectDeleteWith403 || !electronRbac.canActorDeleteTable(sess.user, body.tableName)) {
        return {
          ok: false,
          status: 403,
          text: async () =>
            JSON.stringify({ success: false, error: 'Permission insuffisante pour supprimer définitivement.' }),
        };
      }
      deletedRecords.push({ table_name: body.tableName, record_id: body.recordId });
      if (Array.isArray(serverDb[body.tableName])) {
        serverDb[body.tableName] = serverDb[body.tableName].filter((r: any) => r?.id !== body.recordId);
      }
      version += 1;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ success: true, version }),
      };
    }

    throw new Error(`Unhandled mock endpoint: ${subRoute}`);
  };

  return {
    fetchImpl,
    setOnline: (v: boolean) => {
      networkOnline = v;
    },
    setRejectDeleteWith403: (v: boolean) => {
      rejectDeleteWith403 = v;
    },
    revokeToken: (tok: string) => {
      revokedTokens.add(tok);
    },
    unrevokeToken: (tok: string) => {
      revokedTokens.delete(tok);
    },
    addRemotePatient: (pat: any) => {
      serverDb.patients.push(pat);
      version += 1;
    },
    addRemoteTombstone: (tableName: string, recordId: string) => {
      deletedRecords.push({ table_name: tableName, record_id: recordId });
      serverDb[tableName] = (serverDb[tableName] || []).filter((r: any) => r?.id !== recordId);
      version += 1;
    },
    getServerDb: () => serverDb,
    getVersion: () => version,
    getCallLog: () => [...callLog],
    clearCallLog: () => {
      callLog.length = 0;
    },
  };
}

async function runTests() {
  try {
    // =========================================================================
    // [1] SQLite Migration V12 Schema, Attribution & Deduplication
    // =========================================================================
    const dbPath = path.join(tmpBase, 'phase1.sqlite');
    database.initDatabase(dbPath);
    const dbInst = database.getDbInstance();
    const versionRow = dbInst.prepare('SELECT MAX(version) as v FROM schema_migrations').get();
    assert(versionRow.v >= 12, `Expected SQLite schema_version >= 12, got ${versionRow.v}`);

    const psqCols = dbInst.prepare('PRAGMA table_info(pending_sync_queue)').all().map((c: any) => c.name);
    for (const col of [
      'clinic_id',
      'actor_member_id',
      'actor_role',
      'status',
      'op_fingerprint',
      'rejected_reason',
      'updated_at',
    ]) {
      assert(psqCols.includes(col), `Migration V12 must add pending_sync_queue.${col}`);
    }

    // Deduplication by op_fingerprint
    const e1 = database.enqueuePendingSync({
      action: 'sync_up',
      payload: { marker: 1 },
      clinicId: 'clinic-1',
      actorMemberId: 'mem-doc',
      actorRole: 'DOCTOR',
    });
    const e2 = database.enqueuePendingSync({
      action: 'sync_up',
      payload: { marker: 2 },
      clinicId: 'clinic-1',
      actorMemberId: 'mem-doc',
      actorRole: 'DOCTOR',
    });
    assert.strictEqual(e1.id, e2.id, 'sync_up for same clinic+actor must deduplicate in place');
    const qAfterDedup = database.getPendingSyncQueue({ clinicId: 'clinic-1', actorMemberId: 'mem-doc' });
    assert.strictEqual(qAfterDedup.length, 1);
    assert.strictEqual(qAfterDedup[0].payload.marker, 2);
    database.removePendingSyncItem(e2.id);
    console.log('   ✔ PASS [1/9] SQLite Migration V12 schema, attribution columns & queue deduplication verified');

    // =========================================================================
    // [2] Offline Continuity + Restart Durability (Save, Archive, Restore, Delete, Attachment)
    // =========================================================================
    const harness = createPhase1MockHarness();
    const syncClient = new SupabaseSyncClient({
      supabaseUrl: 'https://phase1-test.supabase.co',
      supabasePublishableKey: 'anon-key',
      localDatabase: database,
      deviceId: 'DEV-PHASE1-PC1',
      fetch: harness.fetchImpl,
    });

    const docClinic = { id: 'clinic-1', clinicName: 'Cabinet Phase 1', licenseKey: 'MFDZ-PHASE1-TEST' };
    const docUser = { id: 'mem-doc', username: 'dr.amine', displayName: 'Dr. Amine', role: 'DOCTOR' };
    syncClient._bindSession({ token: 'tok.doc.1', user: docUser, clinic: docClinic });

    // Initial online pull
    const initPull = await syncClient.syncDown('tok.doc.1');
    assert.strictEqual(initPull.success, true);
    assert.strictEqual(database.getDatabase().data.patients.length, 2);

    // Drop internet!
    harness.setOnline(false);

    // Offline patient + consultation + attachment (inline dataUrl) mutation
    const offlineNow = new Date().toISOString();
    const localDb = database.getDatabase().data;
    localDb.patients.push({
      id: 'pat-offline-1',
      reference: 'PAT-2026-9901',
      firstName: 'Yacine',
      lastName: 'Haddad',
      birthDate: '1992-07-12',
      gender: 'M',
      phone: '0555990011',
      createdAt: offlineNow,
      updatedAt: offlineNow,
    });
    localDb.consultations.push({
      id: 'cs-offline-1',
      reference: 'CS-2026-9901',
      patientId: 'pat-offline-1',
      patientName: 'HADDAD Yacine',
      date: offlineNow,
      vitals: {},
      reason: 'Fièvre persistante',
      clinicalExamination: 'Auscultation claire',
      diagnosis: 'Virosis',
      actionPlan: 'Paracétamol',
      status: 'FINALIZED',
      fee: 2000,
      billingStatus: 'PAID',
      createdAt: offlineNow,
      updatedAt: offlineNow,
    });
    localDb.medicalAttachments.push({
      id: 'att-offline-1',
      patientId: 'pat-offline-1',
      fileName: 'radio.png',
      originalName: 'radio.png',
      fileType: 'image/png',
      fileSize: 128,
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      examinationDate: '2026-11-26',
      modality: 'RADIOGRAPHIE',
      anatomicalRegion: 'Thorax',
      createdAt: offlineNow,
      updatedAt: offlineNow,
    });

    database.saveDatabase(localDb);
    const offlineSaveRes = await syncClient.syncUpReliable('tok.doc.1');
    assert.strictEqual(offlineSaveRes.success, true);
    assert.strictEqual(offlineSaveRes.synced, false);
    assert.strictEqual(offlineSaveRes.pendingSync, true);

    // Offline Archive + Restore stamps updatedAt
    const archRes = database.archiveRecord('patients', 'pat-initial', 'mem-doc', 'Doublon test');
    assert.strictEqual(archRes.success, true);
    assert.strictEqual(archRes.data.archived, true);
    assert(typeof archRes.data.updatedAt === 'string' && archRes.data.updatedAt.length > 0, 'archiveRecord must stamp updatedAt');

    const restRes = database.restoreRecord('patients', 'pat-initial', 'mem-doc');
    assert.strictEqual(restRes.success, true);
    assert.strictEqual(restRes.data.archived, false);
    assert(typeof restRes.data.updatedAt === 'string' && restRes.data.updatedAt.length > 0, 'restoreRecord must stamp updatedAt');

    // Simulate app restart (close SQLite and reopen)
    database.getDbInstance()?.close();
    database.initDatabase(dbPath);
    const afterRestartDb = database.getDatabase().data;
    assert(afterRestartDb.patients.some((p: any) => p.id === 'pat-offline-1'), 'Offline patient must survive SQLite restart');
    assert(afterRestartDb.consultations.some((c: any) => c.id === 'cs-offline-1'), 'Offline consultation must survive SQLite restart');
    assert(afterRestartDb.medicalAttachments.some((a: any) => a.id === 'att-offline-1' && a.dataUrl), 'Offline inline attachment must survive SQLite restart');
    const pendingAfterRestart = database.getPendingSyncQueue();
    assert.strictEqual(pendingAfterRestart.length, 1);
    assert.strictEqual(pendingAfterRestart[0].actorMemberId, 'mem-doc');
    assert.strictEqual(pendingAfterRestart[0].clinicId, 'clinic-1');
    console.log('   ✔ PASS [2/9] Offline continuity (save, archive, restore, attachment) & SQLite restart durability verified');

    // =========================================================================
    // [3] Unauthenticated Write Fail-Closed & Main-Process RBAC Enforcement
    // =========================================================================
    const mainSrc = fs.readFileSync(path.join(rootDir, 'electron/main.cjs'), 'utf8');
    assert(
      !mainSrc.includes('window.dispatchEvent'),
      'electron/main.cjs must NEVER call window.dispatchEvent (main process has no DOM window)'
    );
    assert(
      mainSrc.includes("require('./rbac.cjs')"),
      'electron/main.cjs must enforce main-process RBAC via electron/rbac.cjs'
    );
    assert(
      mainSrc.includes('if (modeInfo.isRemote && hasSetupUsers && (!activeClientSessionToken || !activeSessionActor))'),
      'db:save in electron/main.cjs must fail closed when unauthenticated in Remote Mode'
    );
    assert(
      mainSrc.includes('if (modeInfo.isRemote && (!activeClientSessionToken || !activeSessionActor))') &&
        mainSrc.includes('rbac.validateSyncRbac(activeSessionActor, currentDb, payload)'),
      'db:save and archive/restore/delete handlers must require active main-process session and enforce RBAC'
    );
    assert(
      mainSrc.includes('const effectiveActor = activeSessionActor ||') &&
        mainSrc.includes('rbac.canActorDeleteTable(effectiveActor, module)'),
      'db:permanent-delete-record must resolve actor from activeSessionActor rather than trusting renderer spoofed role'
    );

    const unauthClient = new SupabaseSyncClient({
      supabaseUrl: 'https://phase1-test.supabase.co',
      supabasePublishableKey: 'anon-key',
      localDatabase: database,
      deviceId: 'DEV-UNAUTH',
      fetch: harness.fetchImpl,
    });
    const noSessionRes = await unauthClient.syncUpReliable(null);
    assert.strictEqual(noSessionRes.success, false);
    assert.strictEqual(noSessionRes.rejected, true);
    console.log('   ✔ PASS [3/9] Unauthenticated protection & main-process RBAC enforcement verified');

    // =========================================================================
    // [4] electron/rbac.cjs 56-Key Parity & Write/Archive/Restore/Delete Guards
    // =========================================================================
    assert.deepStrictEqual([...electronRbac.PERMISSION_KEYS], [...FRONTEND_KEYS], 'electron/rbac.cjs keys must match src/utils/rbac.ts');
    assert.strictEqual(electronRbac.canActorDeleteTable({ role: 'SECRETARY' }, 'patients'), false);
    assert.strictEqual(electronRbac.canActorDeleteTable({ role: 'DOCTOR' }, 'patients'), false);
    assert.strictEqual(electronRbac.canActorDeleteTable({ role: 'ADMIN' }, 'patients'), true);
    assert.strictEqual(electronRbac.canActorArchiveModule({ role: 'SECRETARY' }, 'consultations'), false);
    assert.strictEqual(electronRbac.canActorArchiveModule({ role: 'SECRETARY' }, 'patients'), false);
    assert.strictEqual(electronRbac.canActorArchiveModule({ role: 'SECRETARY' }, 'waiting_queue'), true);
    assert.strictEqual(electronRbac.canActorArchiveModule({ role: 'DOCTOR' }, 'patients'), true);
    assert.strictEqual(electronRbac.canActorRestoreModule({ role: 'DOCTOR' }), true);
    assert.strictEqual(electronRbac.canActorRestoreModule({ role: 'SECRETARY' }), false);
    assert.strictEqual(
      electronRbac.validateSyncRbac(
        { role: 'SECRETARY', permissions: electronRbac.resolvePermissions('SECRETARY', null) },
        { consultations: [{ id: 'cs-x', patientId: 'pat-1', diagnosis: 'Hack' }] },
        { consultations: [] },
        null,
        null
      ).allowed,
      false
    );
    console.log('   ✔ PASS [4/9] electron/rbac.cjs 56-key parity & collection/archive/delete authorization verified');

    // =========================================================================
    // [5] Cross-Employee Queue Isolation (Another Employee Cannot Flush or Wipe Foreign Queue)
    // =========================================================================
    harness.setOnline(true);
    const adminUser = { id: 'mem-admin', username: 'admin', displayName: 'Admin Clinic', role: 'ADMIN' };
    syncClient._bindSession({ token: 'tok.admin.2', user: adminUser, clinic: docClinic });

    const foreignAttempt = await syncClient.reconnectAndSync('tok.admin.2', {
      verifyLicenseFn: async () => ({ valid: true }),
    });
    assert.strictEqual(foreignAttempt.success, false);
    assert.strictEqual(foreignAttempt.crossEmployeeBlocked, true);
    assert.strictEqual(foreignAttempt.hasForeignPending, true);
    // Verify Doctor's offline patient AND queue item remain untouched!
    assert.strictEqual(database.getPendingSyncQueue().length, 1, 'Foreign pending item must NOT be deleted when another user logs in');
    assert(database.getDatabase().data.patients.some((p: any) => p.id === 'pat-offline-1'), 'Foreign offline patient must NOT be overwritten');
    assert(!harness.getServerDb().patients.some((p: any) => p.id === 'pat-offline-1'), 'Foreign offline patient must NOT be uploaded under Admin session');
    console.log('   ✔ PASS [5/9] Cross-employee queue isolation blocks foreign flush and preserves local offline data');

    // =========================================================================
    // [6] 6-Step Reconnect Order, Merge Preserving Remote Edits + Tombstones, & Queue Flush
    // =========================================================================
    // Simulate another computer adding a patient AND deleting pat-to-delete-remotely while PC1 was offline
    harness.addRemotePatient({
      id: 'pat-remote-concurrent',
      reference: 'PAT-2026-8801',
      firstName: 'Samir',
      lastName: 'Remote',
      birthDate: '1979-03-03',
      gender: 'M',
      phone: '0550880101',
      createdAt: '2026-11-26T00:10:00.000Z',
      updatedAt: '2026-11-26T00:10:00.000Z',
    });
    harness.addRemoteTombstone('patients', 'pat-to-delete-remotely');

    // Re-bind Doctor (the author of the queued offline edits)
    syncClient._bindSession({ token: 'tok.doc.1', user: docUser, clinic: docClinic });
    harness.clearCallLog();
    const seqTrace: string[] = [];
    const reconnectRes = await syncClient.reconnectAndSync('tok.doc.1', {
      verifyLicenseFn: async () => {
        seqTrace.push('VERIFY_LICENSE');
        return { valid: true };
      },
    });
    const log = harness.getCallLog();
    assert.strictEqual(reconnectRes.success, true, `Expected reconnectAndSync success, got: ${reconnectRes.error}`);
    assert.strictEqual(reconnectRes.pendingCount, 0);
    assert.strictEqual(reconnectRes.flushedCount, 1);

    // Check strict ordering: /health -> /validate-session -> license -> GET /data -> POST /data/sync
    const idxHealth = log.findIndex((c) => c === 'GET /health');
    const idxVal = log.findIndex((c) => c === 'POST /validate-session');
    const idxPull = log.findIndex((c) => c === 'GET /data');
    const idxPush = log.findIndex((c) => c === 'POST /data/sync');
    assert(idxHealth !== -1 && idxVal > idxHealth && idxPull > idxVal && idxPush > idxPull, `Expected 6-step order, got: ${log.join(' -> ')}`);
    assert.strictEqual(seqTrace[0], 'VERIFY_LICENSE');

    // Both offline patient + concurrent remote patient exist on both server and local DB, while tombstone is respected!
    const finalLocalPatients = database.getDatabase().data.patients;
    assert(finalLocalPatients.some((p: any) => p.id === 'pat-offline-1'), 'Offline patient synced & preserved');
    assert(finalLocalPatients.some((p: any) => p.id === 'pat-remote-concurrent'), 'Concurrent remote patient merged cleanly');
    assert(!finalLocalPatients.some((p: any) => p.id === 'pat-to-delete-remotely'), 'Remote tombstone deleted patient locally');
    assert(harness.getServerDb().patients.some((p: any) => p.id === 'pat-offline-1'), 'Offline patient present in Supabase server DB');
    assert(harness.getServerDb().consultations.some((c: any) => c.id === 'cs-offline-1'), 'Offline consultation present in Supabase server DB');
    console.log('   ✔ PASS [6/9] 6-step reconnectAndSync order, bidirectional merge & tombstone deletion verified');

    // =========================================================================
    // [7] Rejected Queue Item Preservation (403 Must Mark 'rejected', Never Drop Silently)
    // =========================================================================
    const secUser = { id: 'mem-sec', username: 'salma', displayName: 'Salma Sec', role: 'SECRETARY' };
    syncClient._bindSession({ token: 'tok.sec.3', user: secUser, clinic: docClinic });
    database.enqueuePendingSync({
      action: 'delete_record',
      tableName: 'patients',
      recordId: 'pat-initial',
      clinicId: 'clinic-1',
      actorMemberId: 'mem-sec',
      actorRole: 'SECRETARY',
    });

    harness.setRejectDeleteWith403(true);
    const rejRes = await syncClient.reconnectAndSync('tok.sec.3');
    harness.setRejectDeleteWith403(false);
    assert.strictEqual(rejRes.success, false);
    assert.strictEqual(rejRes.rejectedCount, 1);
    assert.strictEqual(rejRes.pendingCount, 0, 'Rejected item leaves pending bucket without blocking normal queue');
    assert.strictEqual(rejRes.rejectedItems.length, 1);
    assert(String(rejRes.rejectedItems[0].rejectedReason || '').includes('Permission'), 'Rejection reason must be preserved');

    const dismissed = database.dismissRejectedSyncItem(rejRes.rejectedItems[0].id);
    assert.strictEqual(dismissed?.success, true);
    assert.strictEqual(database.getPendingSyncSummary('clinic-1', 'mem-sec').rejectedCount, 0);
    console.log('   ✔ PASS [7/9] Server 403 rejection marks queue entry rejected & surfaces reason until dismissed');

    // =========================================================================
    // [8] Revocation While Offline Changes Exist Preserves Local SQLite & Queue
    // =========================================================================
    syncClient._bindSession({ token: 'tok.doc.1', user: docUser, clinic: docClinic });
    database.enqueuePendingSync({
      action: 'sync_up',
      payload: buildBaseDb({
        patients: [...database.getDatabase().data.patients, { id: 'pat-unsynced-revoked', firstName: 'Sami', lastName: 'Keep', updatedAt: new Date().toISOString() }],
      }),
      clinicId: 'clinic-1',
      actorMemberId: 'mem-doc',
      actorRole: 'DOCTOR',
    });

    harness.revokeToken('tok.doc.1');
    const revokedRes = await syncClient.reconnectAndSync('tok.doc.1');
    assert.strictEqual(revokedRes.success, false);
    assert.strictEqual(revokedRes.isRevoked, true);
    assert.strictEqual(revokedRes.status, 'revoked');
    assert.strictEqual(database.getPendingSyncQueue().length, 1, 'Revocation must NEVER discard unsynced SQLite pending queue');
    harness.unrevokeToken('tok.doc.1');
    database.removePendingSyncItem(database.getPendingSyncQueue()[0].id);
    console.log('   ✔ PASS [8/9] Session/device revocation preserves local unsynced SQLite queue');

    // =========================================================================
    // [9] Remote Lock/Unlock + Archive/Storage updatedAt + UI Sync Wiring Checks
    // =========================================================================
    const unlockBlock = mainSrc.slice(
      mainSrc.indexOf("ipcMain.handle('auth:unlock'"),
      mainSrc.indexOf("ipcMain.handle('auth:create-user'")
    );
    assert(unlockBlock.includes('client.authorizeDevice('), 'Remote auth:unlock must verify password online via authorizeDevice');
    assert(!unlockBlock.includes('passwordHash') && !unlockBlock.includes('local_credentials'), 'Phase 1 auth:unlock must NOT introduce offline password cache');

    const archiveServiceSrc = fs.readFileSync(path.join(rootDir, 'src/services/archiveService.ts'), 'utf8');
    assert(archiveServiceSrc.includes('target.updatedAt = now;') && archiveServiceSrc.includes('target.updatedAt = new Date().toISOString();'), 'archiveService.ts must stamp updatedAt on archiveRecord and restoreRecord');

    const storageSrc = fs.readFileSync(path.join(rootDir, 'src/services/storage.ts'), 'utf8');
    const authCtxSrc = fs.readFileSync(path.join(rootDir, 'src/context/AuthContext.tsx'), 'utf8');
    const topBarSrc = fs.readFileSync(path.join(rootDir, 'src/components/common/TopBar.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');

    assert(storageSrc.includes('updatedAt: now,'), 'storage.ts mutators must stamp updatedAt');
    assert(authCtxSrc.includes('token: res.token || res.session?.token || prev.token'), 'AuthContext.unlockSession must refresh Remote Mode session token');
    assert(topBarSrc.includes("t('sync.offline'") && topBarSrc.includes("t('sync.syncing'") && topBarSrc.includes("t('sync.reauthRequired'"), 'TopBar.tsx must expose discreet sync status states');
    assert(appSrc.includes('reconnectAndSync') && appSrc.includes("window.addEventListener('online'"), 'App.tsx must trigger reconnectAndSync on reconnect & manual click');

    console.log('   ✔ PASS [9/9] Remote lock/unlock, client updatedAt stamping, TopBar & App sync wiring verified');

    database.getDbInstance()?.close();
    fs.rmSync(tmpBase, { recursive: true, force: true });
    console.log('=========================================================================');
    console.log('   ALL 9 PHASE 1 OFFLINE CONTINUITY TESTS PASSED SUCCESSFULLY             ');
    console.log('=========================================================================');
  } catch (err) {
    console.error('TEST FAILURE:', err);
    try {
      database.getDbInstance()?.close();
    } catch {}
    fs.rmSync(tmpBase, { recursive: true, force: true });
    process.exit(1);
  }
}

runTests();
