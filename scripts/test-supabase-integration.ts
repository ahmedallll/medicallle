import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import {
  getSupabaseAdminEnv,
  getSupabaseEnv,
  getSupabasePublicEnv,
} from '../supabase/functions/_shared/supabaseEnv.ts';
import { createClinicPublicHandler } from '../supabase/functions/clinic-public/handler.ts';
import { createClinicApiHandler } from '../supabase/functions/clinic-api/handler.ts';
import { normalizeSyncTableName, stripSensitiveUserObject } from '../supabase/functions/_shared/sanitize.ts';

const require = createRequire(import.meta.url);
const centralConfig = require('../electron/central-config.cjs');
const database = require('../electron/database.cjs');
const {
  SupabaseSyncClient,
  createElectronSupabaseClient,
  WebSocketTransport,
} = require('../electron/supabaseSyncClient.cjs');

console.log('===================================================================');
console.log('   MEDIFLOW DZ — SUPABASE SECURITY HARDENING & INTEGRATION SUITE   ');
console.log('===================================================================');

const rootDir = path.resolve('.');
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-supabase-test-'));

function createFakeJwt(payloadObj: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  return `${header}.${payload}.fakesig`;
}

// Stateful In-Memory Supabase Backend (executes REAL Edge Function Handlers!)
function createInMemorySupabaseBackend() {
  const tables: Record<string, Array<Record<string, any>>> = {
    clinics: [],
    clinic_licenses: [],
    clinic_members: [],
    clinic_devices: [],
    clinic_member_sessions: [],
    clinic_pending_device_authorizations: [],
    clinic_data: [],
    clinic_setup_authorizations: [],
    clinic_deleted_records: [],
    clinic_audit_log: [],
    clinic_auth_rate_limits: [],
  };

  let monotonicNowMs = Date.now();
  const nextIso = () => {
    monotonicNowMs = Math.max(Date.now(), monotonicNowMs + 2);
    return new Date(monotonicNowMs).toISOString();
  };

  const authUsersById = new Map<
    string,
    { id: string; email: string; password: string; banned_until?: string | null; user_metadata: Record<string, any> }
  >();
  const authUsersByEmail = new Map<string, string>();
  const tokens = new Map<string, { userId: string; sessionId: string }>();
  const revokedTokens = new Set<string>();
  const storageObjects = new Map<string, Buffer>();

  let injectDeviceLookupError = false;
  let injectDeviceUpsertError = false;
  let injectClinicDataSelectError = false;
  let injectUpdateUserMetaError = false;
  let injectSetupAuthSelectError = false;
  let injectSetupAuthUpdateError = false;
  let injectSetupAuthDeleteError = false;
  let injectSetupAuthInsertError = false;
  let injectAuthDeleteUserError = false;
  let injectCreateMemberTxError = false;
  let injectLogoutRevokeError = false;
  let injectRegisterSessionTxError = false;
  let injectSessionRevokeTxError = false;
  let injectAuthSignInOutage = false;

  const clinicLocks = new Map<string, Promise<void>>();
  async function withClinicLock<T>(clinicId: string, work: () => Promise<T>): Promise<T> {
    const key = String(clinicId || '__global__');
    const prev = clinicLocks.get(key) || Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((res) => {
      release = res;
    });
    clinicLocks.set(key, prev.then(() => next));
    await prev;
    try {
      return await work();
    } finally {
      release();
    }
  }

  const allowedTables = new Set([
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

  function makeQuery(tableName: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
    let payloadData: any = null;
    let selectOpts: any = {};
    const filters: Array<(row: Record<string, any>) => boolean> = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitNum: number | null = null;

    const applyFilters = (rows: Array<Record<string, any>>) =>
      rows.filter((r) => filters.every((fn) => fn(r)));

    const execute = async (): Promise<any> => {
      if (tableName === 'clinic_devices' && op === 'select' && injectDeviceLookupError) {
        return { data: null, error: { message: 'Simulated clinic_devices DB failure' } };
      }
      if (tableName === 'clinic_devices' && op === 'upsert' && injectDeviceUpsertError) {
        return { data: null, error: { message: 'Simulated clinic_devices upsert failure' } };
      }
      if (tableName === 'clinic_data' && op === 'select' && injectClinicDataSelectError) {
        return { data: null, error: { message: 'Simulated clinic_data load failure' } };
      }
      if (tableName === 'clinic_setup_authorizations' && op === 'select' && injectSetupAuthSelectError) {
        return { data: null, error: { message: 'Simulated clinic_setup_authorizations select failure' } };
      }
      if (tableName === 'clinic_setup_authorizations' && op === 'update' && injectSetupAuthUpdateError) {
        return { data: null, error: { message: 'Simulated clinic_setup_authorizations update failure' } };
      }
      if (tableName === 'clinic_setup_authorizations' && op === 'delete' && injectSetupAuthDeleteError) {
        return { data: null, error: { message: 'Simulated clinic_setup_authorizations delete failure' } };
      }
      if (tableName === 'clinic_setup_authorizations' && op === 'insert' && injectSetupAuthInsertError) {
        return { data: null, error: { message: 'Simulated clinic_setup_authorizations insert failure' } };
      }

      const arr = tables[tableName] || (tables[tableName] = []);

      if (op === 'insert') {
        const items = Array.isArray(payloadData) ? payloadData : [payloadData];
        const inserted: any[] = [];
        for (const item of items) {
          const clone = structuredClone(item);
          if (tableName === 'clinic_setup_authorizations' && !clone.created_at) {
            clone.created_at = new Date().toISOString();
          }
          if (tableName === 'clinic_members') {
            clone.pending_deletion = Boolean(clone.pending_deletion);
            if (clone.pending_deletion && clone.is_active !== false) {
              return {
                data: null,
                error: { message: 'violates check constraint chk_clinic_members_pending_deletion_inactive' },
              };
            }
            const lowerUser = String(clone.username || '').trim().toLowerCase();
            if (
              arr.some(
                (m) =>
                  m.clinic_id === clone.clinic_id &&
                  String(m.username || '').trim().toLowerCase() === lowerUser
              )
            ) {
              return {
                data: null,
                error: {
                  code: '23505',
                  message: 'duplicate key value violates unique constraint uq_clinic_members_clinic_lower_username',
                },
              };
            }
          }
          arr.push(clone);
          inserted.push(clone);
        }
        return { data: inserted.length === 1 ? inserted[0] : inserted, error: null };
      }

      if (op === 'upsert') {
        const items = Array.isArray(payloadData) ? payloadData : [payloadData];
        for (const item of items) {
          const idx =
            tableName === 'clinic_devices'
              ? arr.findIndex(
                  (r) => r.clinic_id === item.clinic_id && r.device_id === item.device_id
                )
              : tableName === 'clinic_auth_rate_limits'
              ? arr.findIndex((r) => r.bucket_key === item.bucket_key)
              : arr.findIndex((r) => r.id && r.id === item.id);
          if (idx !== -1) {
            arr[idx] = { ...arr[idx], ...structuredClone(item) };
          } else {
            arr.push(structuredClone(item));
          }
        }
        return { data: items, error: null };
      }

      if (op === 'update') {
        const matched = applyFilters(arr);
        for (const r of matched) {
          Object.assign(r, structuredClone(payloadData));
        }
        return { data: matched, error: null };
      }

      if (op === 'delete') {
        const remaining: Array<Record<string, any>> = [];
        const removed: Array<Record<string, any>> = [];
        for (const r of arr) {
          if (filters.every((fn) => fn(r))) removed.push(r);
          else remaining.push(r);
        }
        tables[tableName] = remaining;
        return { data: removed, error: null };
      }

      // select
      let matched = applyFilters(arr).map((r) => structuredClone(r));
      if (orderCol) {
        matched.sort((a, b) => {
          const av = a[orderCol!] ?? '';
          const bv = b[orderCol!] ?? '';
          return orderAsc ? (av > bv ? 1 : av < bv ? -1 : 0) : av < bv ? 1 : av > bv ? -1 : 0;
        });
      }
      if (limitNum !== null) {
        matched = matched.slice(0, limitNum);
      }
      if (selectOpts?.count === 'exact' && selectOpts?.head) {
        return { data: null, count: matched.length, error: null };
      }
      return { data: matched, error: null };
    };

    const builder: any = {
      select(_cols?: string, opts?: any) {
        selectOpts = opts || {};
        return builder;
      },
      insert(data: any) {
        op = 'insert';
        payloadData = data;
        return builder;
      },
      update(data: any) {
        op = 'update';
        payloadData = data;
        return builder;
      },
      upsert(data: any) {
        op = 'upsert';
        payloadData = data;
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      ilike(col: string, val: string) {
        const target = String(val || '').toLowerCase();
        filters.push((r) => String(r[col] || '').toLowerCase() === target);
        return builder;
      },
      like(col: string, pattern: string) {
        const prefix = pattern.endsWith('%') ? pattern.slice(0, -1) : pattern;
        filters.push((r) => String(r[col] || '').startsWith(prefix));
        return builder;
      },
      is(col: string, val: any) {
        filters.push((r) => (r[col] ?? null) === val);
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return builder;
      },
      limit(n: number) {
        limitNum = n;
        return builder;
      },
      async maybeSingle() {
        const res = await execute();
        if (res.error) return { data: null, error: res.error };
        const rows = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
        return { data: rows[0] ?? null, error: null };
      },
      async single() {
        const res = await execute();
        if (res.error) return { data: null, error: res.error };
        const rows = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
        if (!rows[0]) return { data: null, error: { message: 'Row not found' } };
        return { data: rows[0], error: null };
      },
      then(onFulfilled: any, onRejected: any) {
        return execute().then(onFulfilled, onRejected);
      },
    };

    return builder;
  }

  function mergeJsonbArray(
    clinicId: string,
    tableKey: string,
    baseArr: any[] = [],
    updateArr: any[] = [],
    isStale = false
  ) {
    const deletedSet = new Set(
      tables.clinic_deleted_records
        .filter((d) => d.clinic_id === clinicId && normalizeSyncTableName(d.table_name) === tableKey)
        .map((d) => d.record_id)
    );
    const map = new Map<string, any>();
    for (const item of Array.isArray(baseArr) ? baseArr : []) {
      if (item?.id && !deletedSet.has(item.id)) map.set(item.id, structuredClone(item));
    }
    for (const item of Array.isArray(updateArr) ? updateArr : []) {
      if (!item?.id || deletedSet.has(item.id)) continue;
      const existing = map.get(item.id);
      if (!existing) {
        map.set(item.id, structuredClone(item));
      } else {
        const uTs = item.updatedAt || item.createdAt || '';
        const bTs = existing.updatedAt || existing.createdAt || '';
        if (isStale) {
          if (uTs && bTs && uTs > bTs) map.set(item.id, structuredClone(item));
        } else if (!bTs || uTs >= bTs) {
          map.set(item.id, structuredClone(item));
        }
      }
    }
    let out = Array.from(map.values());
    if (tableKey === 'users') out = out.map(stripSensitiveUserObject);
    return out;
  }

  const supabaseClient: any = {
    from: (table: string) => makeQuery(table),
    auth: {
      admin: {
        async createUser({ email, password, user_metadata }: any) {
          const id = `auth-${crypto.randomUUID()}`;
          const rec = {
            id,
            email,
            password,
            user_metadata: structuredClone(user_metadata || {}),
          };
          authUsersById.set(id, rec);
          authUsersByEmail.set(email, id);
          return { data: { user: structuredClone(rec) }, error: null };
        },
        async getUserById(userId: string) {
          const rec = authUsersById.get(userId);
          if (!rec) return { data: { user: null }, error: { message: 'User not found' } };
          return { data: { user: structuredClone(rec) }, error: null };
        },
        async updateUserById(userId: string, attrs: any) {
          if (injectUpdateUserMetaError) {
            return { data: { user: null }, error: { message: 'Simulated updateUserById metadata failure' } };
          }
          const rec = authUsersById.get(userId);
          if (!rec) return { data: { user: null }, error: { message: 'User not found' } };
          if (attrs.password) rec.password = attrs.password;
          if (attrs.user_metadata) rec.user_metadata = structuredClone(attrs.user_metadata);
          if (attrs.ban_duration !== undefined) {
            if (attrs.ban_duration === 'none' || attrs.ban_duration === '0s') {
              rec.banned_until = null;
            } else {
              const hours = Number.parseInt(String(attrs.ban_duration), 10) || 24;
              rec.banned_until = new Date(Date.now() + hours * 3600 * 1000).toISOString();
            }
          }
          return { data: { user: structuredClone(rec) }, error: null };
        },
        async deleteUser(userId: string) {
          if (injectAuthDeleteUserError) {
            return { data: {}, error: { status: 500, message: 'Simulated Auth deleteUser failure' } };
          }
          const rec = authUsersById.get(userId);
          if (!rec) {
            return { data: {}, error: { status: 404, code: 'user_not_found', message: 'User not found' } };
          }
          authUsersByEmail.delete(rec.email);
          authUsersById.delete(userId);
          return { data: {}, error: null };
        },
        async signOut(jwt: string, _scope?: string) {
          if (injectLogoutRevokeError) {
            return { error: { message: 'Simulated Auth signOut failure' } };
          }
          if (typeof jwt !== 'string' || jwt.split('.').length !== 3) {
            return { error: { message: 'signOut requires a valid JWT, never a user UUID' } };
          }
          revokedTokens.add(jwt);
          return { error: null };
        },
      },
      async signInWithPassword({ email, password }: any) {
        if (injectAuthSignInOutage) {
          return {
            data: { user: null, session: null },
            error: { message: 'upstream service temporarily unavailable', status: 503 },
          };
        }
        const uid = authUsersByEmail.get(email);
        const rec = uid ? authUsersById.get(uid) : null;
        if (!rec || rec.password !== password) {
          return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
        }
        if (rec.banned_until && Date.parse(rec.banned_until) > Date.now()) {
          return { data: { user: null, session: null }, error: { message: 'User is banned' } };
        }
        const sessionId = `sid-${crypto.randomUUID()}`;
        nextIso();
        const nowSec = Math.floor(monotonicNowMs / 1000);
        const accessToken = createFakeJwt({
          sub: rec.id,
          role: 'authenticated',
          session_id: sessionId,
          iat: nowSec,
          exp: nowSec + 3600,
        });
        tokens.set(accessToken, { userId: rec.id, sessionId });
        return {
          data: {
            user: structuredClone(rec),
            session: {
              access_token: accessToken,
              refresh_token: `ref-${sessionId}`,
              expires_at: nowSec + 3600,
            },
          },
          error: null,
        };
      },
      async getUser(jwt: string) {
        if (revokedTokens.has(jwt)) {
          return { data: { user: null }, error: { message: 'Session revoked' } };
        }
        const tokInfo = tokens.get(jwt);
        if (!tokInfo) return { data: { user: null }, error: { message: 'Invalid JWT' } };
        const rec = authUsersById.get(tokInfo.userId);
        if (!rec) return { data: { user: null }, error: { message: 'User missing' } };
        if (rec.banned_until && Date.parse(rec.banned_until) > Date.now()) {
          return { data: { user: null }, error: { message: 'User is banned' } };
        }
        return { data: { user: structuredClone(rec) }, error: null };
      },
    },
    storage: {
      from(_bucket: string) {
        return {
          async createSignedUploadUrl(storagePath: string) {
            return {
              data: {
                signedUrl: `https://clinic-test.supabase.co/storage-put/${encodeURIComponent(storagePath)}`,
                token: 'upload-tok',
              },
              error: null,
            };
          },
          async createSignedUrl(storagePath: string) {
            if (!storageObjects.has(storagePath)) {
              return { data: null, error: { message: 'Object not found' } };
            }
            return {
              data: {
                signedUrl: `https://clinic-test.supabase.co/storage/v1/object/sign/clinic-attachments/${encodeURIComponent(storagePath)}?token=signed123`,
              },
              error: null,
            };
          },
          async remove(paths: string[]) {
            for (const p of paths) storageObjects.delete(p);
            return { data: paths, error: null };
          },
        };
      },
    },
    async rpc(fnName: string, params: Record<string, any>) {
      const nowIso = nextIso();

      if (fnName === 'register_clinic_member_session_tx') {
        if (injectRegisterSessionTxError) {
          return { data: null, error: { message: 'Simulated register_clinic_member_session_tx failure' } };
        }
        const cleanSid = String(params.p_session_id || '').trim();
        const cleanAuthId = String(params.p_auth_user_id || '').trim();
        const cleanClinicId = String(params.p_clinic_id || '').trim();
        const cleanMemberId = String(params.p_member_id || '').trim();
        const cleanDevId = String(params.p_device_id || '').trim();
        if (!cleanSid || !cleanAuthId || !cleanClinicId || !cleanMemberId || !cleanDevId) {
          return { data: { success: false, statusCode: 400, error: 'Paramètres de session incomplets.' }, error: null };
        }
        const member = tables.clinic_members.find(
          (m) =>
            m.id === cleanMemberId &&
            m.clinic_id === cleanClinicId &&
            m.auth_user_id === cleanAuthId &&
            m.is_active === true &&
            !m.pending_deletion
        );
        if (!member) {
          return { data: { success: false, statusCode: 403, error: 'Compte utilisateur inactif ou introuvable.' }, error: null };
        }
        const devRow = tables.clinic_devices.find(
          (d) => d.clinic_id === cleanClinicId && d.device_id === cleanDevId
        );
        if (devRow) {
          if (devRow.status === 'revoked') {
            return { data: { success: false, statusCode: 403, error: "Cet appareil a été révoqué par l'administrateur de la clinique." }, error: null };
          }
          if (devRow.status !== 'active') {
            return { data: { success: false, statusCode: 403, error: 'Appareil non actif pour enregistrer la session.' }, error: null };
          }
        } else {
          const pendingRow = tables.clinic_pending_device_authorizations.find(
            (p) =>
              p.clinic_id === cleanClinicId &&
              p.device_id === cleanDevId &&
              (p.consumed_at ?? null) === null &&
              Date.parse(p.expires_at) > Date.now()
          );
          if (!pendingRow) {
            return { data: { success: false, statusCode: 403, error: 'Appareil non enregistré ou autorisation temporaire manquante pour enregistrer la session.' }, error: null };
          }
        }
        const existingIdx = tables.clinic_member_sessions.findIndex((s) => s.session_id === cleanSid);
        const sessionRec = {
          session_id: cleanSid,
          auth_user_id: cleanAuthId,
          clinic_id: cleanClinicId,
          member_id: cleanMemberId,
          device_id: cleanDevId,
          issued_at: nowIso,
          revoked_at: null,
          created_at: existingIdx !== -1 ? tables.clinic_member_sessions[existingIdx].created_at : nowIso,
          last_activity_at: nowIso,
        };
        if (existingIdx !== -1) {
          tables.clinic_member_sessions[existingIdx] = sessionRec;
        } else {
          tables.clinic_member_sessions.push(sessionRec);
        }
        return { data: { success: true, sessionId: cleanSid, issuedAt: nowIso }, error: null };
      }

      if (fnName === 'revoke_clinic_member_session_by_id_tx') {
        if (injectSessionRevokeTxError) {
          return { data: null, error: { message: 'Simulated revoke_clinic_member_session_by_id_tx failure' } };
        }
        const cleanSid = String(params.p_session_id || '').trim();
        const cleanClinicId = params.p_clinic_id ? String(params.p_clinic_id).trim() : null;
        const cleanMemberId = params.p_member_id ? String(params.p_member_id).trim() : null;
        if (!cleanSid) {
          return { data: { success: false, statusCode: 400, error: 'Identifiant de session manquant.' }, error: null };
        }
        let revokedCount = 0;
        for (const s of tables.clinic_member_sessions) {
          if (
            s.session_id === cleanSid &&
            (!cleanClinicId || s.clinic_id === cleanClinicId) &&
            (!cleanMemberId || s.member_id === cleanMemberId)
          ) {
            if (!s.revoked_at) s.revoked_at = nowIso;
            revokedCount += 1;
          }
        }
        return { data: { success: true, revokedCount }, error: null };
      }

      if (fnName === 'revoke_clinic_member_sessions_for_member_tx') {
        const cleanClinicId = String(params.p_clinic_id || '').trim();
        const cleanMemberId = String(params.p_member_id || '').trim();
        const preserveSid = params.p_preserve_session_id ? String(params.p_preserve_session_id).trim() : null;
        let revokedCount = 0;
        for (const s of tables.clinic_member_sessions) {
          if (
            s.clinic_id === cleanClinicId &&
            s.member_id === cleanMemberId &&
            (!preserveSid || s.session_id !== preserveSid)
          ) {
            if (!s.revoked_at) s.revoked_at = nowIso;
            revokedCount += 1;
          }
        }
        if (params.p_update_member_revoked_at !== false) {
          const member = tables.clinic_members.find((m) => m.clinic_id === cleanClinicId && m.id === cleanMemberId);
          if (member) {
            member.session_revoked_at = nowIso;
            member.updated_at = nowIso;
          }
        }
        return { data: { success: true, revokedCount }, error: null };
      }

      if (fnName === 'revoke_clinic_device_and_sessions_tx') {
        return withClinicLock(params.p_clinic_id, async () => {
          const cleanClinicId = String(params.p_clinic_id || '').trim();
          const cleanActorId = String(params.p_actor_member_id || '').trim();
          const cleanActorDev = String(params.p_actor_device_id || '').trim();
          const cleanTargetDev = String(params.p_target_device_id || '').trim();
          if (!cleanTargetDev) {
            return { data: { success: false, statusCode: 400, error: "Identifiant d'appareil manquant." }, error: null };
          }
          const actor = tables.clinic_members.find(
            (m) => m.clinic_id === cleanClinicId && m.id === cleanActorId && m.is_active === true && !m.pending_deletion
          );
          if (!actor || actor.role !== 'ADMIN') {
            return { data: { success: false, statusCode: 403, error: 'Accès non autorisé.' }, error: null };
          }
          const actorDev = tables.clinic_devices.find(
            (d) => d.clinic_id === cleanClinicId && d.device_id === cleanActorDev
          );
          if (!actorDev || actorDev.status !== 'active' || actorDev.member_id !== actor.id) {
            return { data: { success: false, statusCode: 403, error: 'Appareil non autorisé.' }, error: null };
          }
          const targetDev = tables.clinic_devices.find(
            (d) => d.clinic_id === cleanClinicId && d.device_id === cleanTargetDev
          );
          if (!targetDev) {
            return { data: { success: false, statusCode: 404, error: 'Appareil introuvable.' }, error: null };
          }
          targetDev.status = 'revoked';
          targetDev.last_activity_at = nowIso;
          let revokedSessions = 0;
          for (const s of tables.clinic_member_sessions) {
            if (s.clinic_id === cleanClinicId && s.device_id === cleanTargetDev && !s.revoked_at) {
              s.revoked_at = nowIso;
              revokedSessions += 1;
            }
          }
          tables.clinic_audit_log.push({
            id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
            clinic_id: cleanClinicId,
            event_type: 'DEVICE_REVOKED',
            member_id: cleanActorId,
            device_id: cleanActorDev,
            details: `Poste ${cleanTargetDev} révoqué`,
            created_at: nowIso,
          });
          return { data: { success: true, revokedSessions }, error: null };
        });
      }

      const buildClinicUsersProjectionMock = (clinicId: string) =>
        tables.clinic_members
          .filter((m) => m.clinic_id === clinicId && !m.pending_deletion)
          .sort(
            (a, b) =>
              String(a.created_at || '').localeCompare(String(b.created_at || '')) ||
              String(a.id || '').localeCompare(String(b.id || ''))
          )
          .map((m) =>
            stripSensitiveUserObject({
              ...(m.data_json || {}),
              id: m.id,
              username: m.username,
              displayName: m.display_name || m.username,
              role: m.role,
              isActive: m.is_active !== false,
              mustChangePassword: Boolean(m.requires_password_change),
              createdAt: m.created_at || nowIso,
            })
          );

      if (fnName === 'setup_initial_clinic_tx') {
        const cleanKey = String(params.p_license_key || '').trim().toUpperCase();
        if (tables.clinics.some((c) => String(c.license_key).toUpperCase() === cleanKey)) {
          return { data: { success: false, error: 'Clinique déjà existante.' }, error: null };
        }
        const authRow = tables.clinic_setup_authorizations.find(
          (a) =>
            a.token === params.p_setup_token &&
            a.license_key === cleanKey &&
            (a.used_at ?? null) === null
        );
        if (!authRow || Date.parse(authRow.expires_at) < Date.now()) {
          return { data: { success: false, error: 'Setup token invalide ou expiré.' }, error: null };
        }
        if (authRow.device_id !== params.p_device_id) {
          return { data: { success: false, error: 'Setup token appartient à un autre appareil.' }, error: null };
        }
        authRow.used_at = nowIso;

        tables.clinics.push({
          id: params.p_clinic_id,
          license_key: cleanKey,
          clinic_name: params.p_clinic_name,
          doctor_name: params.p_doctor_name,
          specialty: params.p_specialty,
          settings_json: structuredClone(params.p_settings_json),
          owner_admin_user_id: params.p_admin_id,
          created_at: nowIso,
          updated_at: nowIso,
        });
        tables.clinic_licenses.push({
          id: params.p_license_id,
          clinic_id: params.p_clinic_id,
          license_key: cleanKey,
          license_type: params.p_license_type,
          status: params.p_license_status,
          activated_at: nowIso,
          expires_at: params.p_license_expires_at,
          last_verified_at: nowIso,
          created_at: nowIso,
        });
        tables.clinic_members.push({
          id: params.p_admin_id,
          clinic_id: params.p_clinic_id,
          auth_user_id: params.p_admin_auth_user_id,
          internal_auth_email: params.p_admin_internal_email,
          username: params.p_admin_username,
          display_name: params.p_admin_display_name,
          role: 'ADMIN',
          is_active: true,
          requires_password_change: false,
          data_json: {
            id: params.p_admin_id,
            username: params.p_admin_username,
            displayName: params.p_admin_display_name,
            role: 'ADMIN',
            isActive: true,
          },
          created_at: nowIso,
          updated_at: nowIso,
        });
        tables.clinic_devices.push({
          id: params.p_device_row_id,
          clinic_id: params.p_clinic_id,
          device_id: params.p_device_id,
          member_id: params.p_admin_id,
          last_username: params.p_admin_username,
          last_user_display_name: params.p_admin_display_name,
          device_name: params.p_device_name,
          registered_at: nowIso,
          last_activity_at: nowIso,
          last_verified_at: nowIso,
          status: 'active',
          created_at: nowIso,
        });
        const cleanDb = structuredClone(params.p_initial_db || {});
        cleanDb.users = buildClinicUsersProjectionMock(params.p_clinic_id);
        tables.clinic_data.push({
          clinic_id: params.p_clinic_id,
          database_data: cleanDb,
          version: 1,
          updated_at: nowIso,
          updated_by: params.p_admin_id,
        });
        return { data: { success: true, version: 1, databaseData: cleanDb }, error: null };
      }

      if (fnName === 'upsert_pending_device_authorization_tx') {
        const cleanClinicId = String(params.p_clinic_id || '').trim();
        const cleanKey = String(params.p_license_key || '').trim().toUpperCase();
        const cleanDev = String(params.p_device_id || '').trim();
        const ttl = Math.max(60, Math.min(Number(params.p_ttl_seconds) || 1800, 86400));
        if (!cleanClinicId || !cleanKey || !cleanDev) {
          return { data: { success: false, errorCode: 'INVALID_PARAMS', error: 'Paramètres manquants.' }, error: null };
        }
        const clinic = tables.clinics.find(
          (c) => c.id === cleanClinicId && String(c.license_key || '').toUpperCase() === cleanKey
        );
        if (!clinic) {
          return { data: { success: false, errorCode: 'CLINIC_NOT_FOUND', error: 'Clinique introuvable.' }, error: null };
        }
        const devRow = tables.clinic_devices.find(
          (d) => d.clinic_id === cleanClinicId && d.device_id === cleanDev
        );
        if (devRow && devRow.status === 'revoked') {
          return {
            data: {
              success: false,
              isRevoked: true,
              errorCode: 'DEVICE_REVOKED',
              error: "Cet appareil a été révoqué par l'administrateur de la clinique.",
            },
            error: null,
          };
        }
        const nowMs = Date.now();
        const expiresIso = new Date(nowMs + ttl * 1000).toISOString();
        const existingIdx = tables.clinic_pending_device_authorizations.findIndex(
          (p) => p.clinic_id === cleanClinicId && p.device_id === cleanDev
        );
        let row: Record<string, any>;
        if (existingIdx !== -1) {
          const prev = tables.clinic_pending_device_authorizations[existingIdx];
          const prevExpMs = Date.parse(prev.expires_at || '');
          const keepCreatedAt =
            (prev.consumed_at ?? null) === null && Number.isFinite(prevExpMs) && prevExpMs > nowMs
              ? prev.created_at
              : nowIso;
          row = {
            ...prev,
            license_key: cleanKey,
            license_type: params.p_license_type ?? null,
            license_status: params.p_license_status || 'active',
            license_expires_at: params.p_license_expires_at ?? null,
            created_at: keepCreatedAt,
            expires_at: expiresIso,
            consumed_at: null,
            consumed_by_member_id: null,
          };
          tables.clinic_pending_device_authorizations[existingIdx] = row;
        } else {
          row = {
            id: `pda-${nowMs}-${crypto.randomUUID().slice(0, 8)}`,
            clinic_id: cleanClinicId,
            license_key: cleanKey,
            device_id: cleanDev,
            license_type: params.p_license_type ?? null,
            license_status: params.p_license_status || 'active',
            license_expires_at: params.p_license_expires_at ?? null,
            created_at: nowIso,
            expires_at: expiresIso,
            consumed_at: null,
            consumed_by_member_id: null,
          };
          tables.clinic_pending_device_authorizations.push(row);
        }
        return { data: { success: true, authorization: structuredClone(row) }, error: null };
      }

      if (fnName === 'authorize_clinic_device_tx') {
        if (injectDeviceUpsertError) {
          return { data: null, error: { message: 'Simulated atomic authorize_clinic_device_tx failure' } };
        }
        const cleanClinicId = String(params.p_clinic_id || '').trim();
        const cleanKey = String(params.p_license_key || '').trim().toUpperCase();
        const cleanDev = String(params.p_device_id || '').trim();
        const cleanMemberId = String(params.p_member_id || '').trim();
        const cleanDevName = String(params.p_device_name || 'Poste Médical').trim() || 'Poste Médical';

        const clinic = tables.clinics.find(
          (c) => c.id === cleanClinicId && String(c.license_key || '').toUpperCase() === cleanKey
        );
        if (!clinic) {
          return { data: { success: false, errorCode: 'CLINIC_NOT_FOUND', error: 'Clinique introuvable.' }, error: null };
        }
        const member = tables.clinic_members.find(
          (m) => m.id === cleanMemberId && m.clinic_id === cleanClinicId && m.is_active === true
        );
        if (!member) {
          return { data: { success: false, errorCode: 'MEMBER_INACTIVE', error: 'Compte inactif ou introuvable.' }, error: null };
        }

        const devIdx = tables.clinic_devices.findIndex(
          (d) => d.clinic_id === cleanClinicId && d.device_id === cleanDev
        );
        const existingDev = devIdx !== -1 ? tables.clinic_devices[devIdx] : null;
        if (existingDev && existingDev.status === 'revoked') {
          return {
            data: {
              success: false,
              isRevoked: true,
              errorCode: 'DEVICE_REVOKED',
              error: "Cet appareil a été révoqué par l'administrateur de la clinique.",
            },
            error: null,
          };
        }

        let consumedPendingId: string | null = null;
        if (!existingDev || existingDev.status !== 'active') {
          const pending = tables.clinic_pending_device_authorizations.find(
            (p) => p.clinic_id === cleanClinicId && p.device_id === cleanDev
          );
          if (!pending) {
            return {
              data: {
                success: false,
                errorCode: 'PENDING_AUTH_MISSING',
                error: "Autorisation d'appareil manquante.",
              },
              error: null,
            };
          }
          if (String(pending.license_key || '').toUpperCase() !== cleanKey) {
            return {
              data: {
                success: false,
                errorCode: 'PENDING_AUTH_LICENSE_MISMATCH',
                error: 'Licence incompatible.',
              },
              error: null,
            };
          }
          if (pending.consumed_at != null) {
            return {
              data: {
                success: false,
                errorCode: 'PENDING_AUTH_CONSUMED',
                error: 'Autorisation déjà utilisée.',
              },
              error: null,
            };
          }
          if (Date.parse(pending.expires_at) <= Date.now()) {
            return {
              data: {
                success: false,
                errorCode: 'PENDING_AUTH_EXPIRED',
                error: 'Autorisation expirée.',
              },
              error: null,
            };
          }
          pending.consumed_at = nowIso;
          pending.consumed_by_member_id = cleanMemberId;
          consumedPendingId = pending.id;
        }

        const upsertedDev = {
          id: existingDev?.id || params.p_device_row_id || `dev-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
          clinic_id: cleanClinicId,
          device_id: cleanDev,
          member_id: cleanMemberId,
          last_username: params.p_username,
          last_user_display_name: params.p_display_name,
          device_name: cleanDevName,
          registered_at: existingDev?.registered_at || nowIso,
          last_activity_at: nowIso,
          last_verified_at: params.p_verified_now !== false ? nowIso : existingDev?.last_verified_at || nowIso,
          status: 'active',
          created_at: existingDev?.created_at || nowIso,
        };
        if (devIdx !== -1) {
          tables.clinic_devices[devIdx] = upsertedDev;
        } else {
          tables.clinic_devices.push(upsertedDev);
        }

        tables.clinic_audit_log.push({
          id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: cleanClinicId,
          event_type: 'DEVICE_AUTHORIZED',
          member_id: cleanMemberId,
          device_id: cleanDev,
          details: params.p_audit_details || `Poste "${cleanDevName}" raccordé`,
          created_at: nowIso,
        });

        return {
          data: {
            success: true,
            device: structuredClone(upsertedDev),
            consumedPendingAuthId: consumedPendingId,
          },
          error: null,
        };
      }

      if (fnName === 'migrate_existing_clinic_tx') {
        const cleanKey = String(params.p_license_key || '').trim().toUpperCase();
        const cleanToken = String(params.p_migration_token || '').trim();
        if (!cleanToken.startsWith('mig-')) {
          return { data: { success: false, error: 'Jeton de migration manquant.' }, error: null };
        }
        if (tables.clinics.some((c) => String(c.license_key).toUpperCase() === cleanKey)) {
          return { data: { success: false, conflict: true, error: 'Clinique déjà existante.' }, error: null };
        }
        const authRow = tables.clinic_setup_authorizations.find(
          (a) =>
            a.token === cleanToken &&
            a.license_key === cleanKey &&
            a.device_id === params.p_device_id &&
            (a.used_at ?? null) === null &&
            Date.parse(a.expires_at) >= Date.now()
        );
        if (!authRow) {
          return { data: { success: false, error: 'Jeton de migration invalide ou expiré.' }, error: null };
        }
        authRow.used_at = nowIso;

        tables.clinics.push({
          id: params.p_clinic_id,
          license_key: cleanKey,
          clinic_name: params.p_clinic_name,
          doctor_name: params.p_doctor_name,
          specialty: params.p_specialty,
          settings_json: structuredClone(params.p_settings_json),
          owner_admin_user_id: params.p_owner_admin_user_id,
          created_at: nowIso,
          updated_at: nowIso,
        });
        tables.clinic_licenses.push({
          id: params.p_license_id,
          clinic_id: params.p_clinic_id,
          license_key: cleanKey,
          license_type: params.p_license_type,
          status: params.p_license_status,
          activated_at: nowIso,
          expires_at: params.p_license_expires_at,
          last_verified_at: nowIso,
          created_at: nowIso,
        });
        for (const m of params.p_members || []) {
          tables.clinic_members.push({
            id: m.id,
            clinic_id: params.p_clinic_id,
            auth_user_id: m.authUserId || null,
            internal_auth_email: m.internalAuthEmail || null,
            username: m.username,
            display_name: m.displayName || m.username,
            role: m.role,
            is_active: m.isActive !== false,
            requires_password_change: Boolean(m.requiresPasswordChange),
            legacy_password_hash: m.legacyPasswordHash || null,
            legacy_password_salt: m.legacyPasswordSalt || null,
            data_json: {
              id: m.id,
              username: m.username,
              displayName: m.displayName || m.username,
              role: m.role,
              isActive: m.isActive !== false,
            },
            created_at: m.createdAt || nowIso,
            updated_at: nowIso,
          });
        }
        tables.clinic_devices.push({
          id: params.p_device_row_id,
          clinic_id: params.p_clinic_id,
          device_id: params.p_device_id,
          member_id: params.p_owner_admin_user_id,
          device_name: params.p_device_name,
          registered_at: nowIso,
          last_activity_at: nowIso,
          last_verified_at: nowIso,
          status: 'active',
          created_at: nowIso,
        });
        const cleanDb = structuredClone(params.p_database_data || {});
        cleanDb.users = buildClinicUsersProjectionMock(params.p_clinic_id);
        tables.clinic_data.push({
          clinic_id: params.p_clinic_id,
          database_data: cleanDb,
          version: 1,
          updated_at: nowIso,
          updated_by: params.p_owner_admin_user_id,
        });
        return {
          data: { success: true, clinicId: params.p_clinic_id, version: 1, databaseData: cleanDb },
          error: null,
        };
      }

      if (fnName === 'create_clinic_member_tx') {
        if (injectCreateMemberTxError) {
          return { data: null, error: { message: 'Simulated create_clinic_member_tx DB failure' } };
        }
        return withClinicLock(params.p_clinic_id, async () => {
          await Promise.resolve();
          const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id);
          if (!clinic) {
            return { data: { success: false, statusCode: 404, error: 'Clinique introuvable.' }, error: null };
          }
          const actor = tables.clinic_members.find(
            (m) =>
              m.clinic_id === params.p_clinic_id &&
              m.id === params.p_actor_member_id &&
              m.is_active === true &&
              !m.pending_deletion
          );
          if (!actor || actor.role !== 'ADMIN') {
            return {
              data: {
                success: false,
                statusCode: 403,
                error: 'Accès non autorisé. Seul un administrateur actif peut créer des utilisateurs.',
              },
              error: null,
            };
          }
          const dev = tables.clinic_devices.find(
            (d) => d.clinic_id === params.p_clinic_id && d.device_id === params.p_device_id
          );
          if (!dev || dev.status !== 'active' || dev.member_id !== actor.id) {
            return { data: { success: false, statusCode: 403, error: 'Appareil non autorisé.' }, error: null };
          }
          const cleanUsername = String(params.p_username || '').trim().toLowerCase();
          const cleanRole = String(params.p_role || '').trim().toUpperCase();
          const cleanDisplay =
            String(params.p_display_name || '').trim() || cleanUsername;
          if (!cleanUsername || !['ADMIN', 'DOCTOR', 'SECRETARY'].includes(cleanRole)) {
            return { data: { success: false, statusCode: 400, error: 'Paramètres utilisateur invalides.' }, error: null };
          }
          if (
            tables.clinic_members.some(
              (m) =>
                m.clinic_id === params.p_clinic_id &&
                String(m.username || '').trim().toLowerCase() === cleanUsername
            )
          ) {
            return {
              data: {
                success: false,
                statusCode: 409,
                conflict: true,
                error: "Ce nom d'utilisateur existe déjà dans cette clinique.",
              },
              error: null,
            };
          }
          const reqPwd = Boolean(params.p_requires_password_change);
          const userObj = {
            id: params.p_new_member_id,
            username: cleanUsername,
            displayName: cleanDisplay,
            role: cleanRole,
            isActive: true,
            mustChangePassword: reqPwd,
            createdAt: nowIso,
          };
          tables.clinic_members.push({
            id: params.p_new_member_id,
            clinic_id: params.p_clinic_id,
            auth_user_id: params.p_auth_user_id,
            internal_auth_email: params.p_internal_auth_email,
            username: cleanUsername,
            display_name: cleanDisplay,
            role: cleanRole,
            is_active: true,
            pending_deletion: false,
            requires_password_change: reqPwd,
            password_migrated_at: nowIso,
            data_json: userObj,
            created_at: nowIso,
            updated_at: nowIso,
          });
          tables.clinic_deleted_records = tables.clinic_deleted_records.filter(
            (d) =>
              !(
                d.clinic_id === params.p_clinic_id &&
                d.table_name === 'users' &&
                d.record_id === params.p_new_member_id
              )
          );
          const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id);
          if (!dataRow) return { data: null, error: { message: 'Données de clinique introuvables.' } };
          dataRow.database_data = {
            ...dataRow.database_data,
            users: buildClinicUsersProjectionMock(params.p_clinic_id),
          };
          dataRow.version = (dataRow.version || 1) + 1;
          dataRow.updated_at = nowIso;
          dataRow.updated_by = actor.id;

          tables.clinic_audit_log.push({
            id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
            clinic_id: params.p_clinic_id,
            event_type: 'USER_CREATED',
            member_id: actor.id,
            device_id: params.p_device_id,
            details: `Utilisateur @${cleanUsername} (${cleanRole}) créé`,
            created_at: nowIso,
          });
          return { data: { success: true, user: userObj, version: dataRow.version }, error: null };
        });
      }

      if (fnName === 'toggle_clinic_member_active_tx') {
        return withClinicLock(params.p_clinic_id, async () => {
          await Promise.resolve();
          const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id);
          if (!clinic) {
            return { data: { success: false, statusCode: 404, error: 'Clinique introuvable.' }, error: null };
          }
          const actor = tables.clinic_members.find(
            (m) =>
              m.clinic_id === params.p_clinic_id &&
              m.id === params.p_actor_member_id &&
              m.is_active === true &&
              !m.pending_deletion
          );
          if (!actor || actor.role !== 'ADMIN') {
            return { data: { success: false, statusCode: 403, error: 'Accès non autorisé.' }, error: null };
          }
          const dev = tables.clinic_devices.find(
            (d) => d.clinic_id === params.p_clinic_id && d.device_id === params.p_device_id
          );
          if (!dev || dev.status !== 'active' || dev.member_id !== actor.id) {
            return { data: { success: false, statusCode: 403, error: 'Appareil non autorisé.' }, error: null };
          }
          const target = tables.clinic_members.find(
            (m) => m.clinic_id === params.p_clinic_id && m.id === params.p_target_member_id
          );
          if (!target) {
            return { data: { success: false, statusCode: 404, error: 'Utilisateur introuvable.' }, error: null };
          }
          if (target.pending_deletion) {
            return {
              data: {
                success: false,
                statusCode: 409,
                error: 'Ce compte est marqué pour suppression. Veuillez relancer la suppression complète.',
              },
              error: null,
            };
          }
          const nextActive = Boolean(params.p_is_active);
          if (!nextActive) {
            if (clinic.owner_admin_user_id && target.id === clinic.owner_admin_user_id) {
              return {
                data: {
                  success: false,
                  statusCode: 400,
                  error: 'Impossible de désactiver le propriétaire principal de la clinique.',
                },
                error: null,
              };
            }
            if (target.role === 'ADMIN') {
              const remainingAdmins = tables.clinic_members.filter(
                (m) =>
                  m.clinic_id === params.p_clinic_id &&
                  m.role === 'ADMIN' &&
                  m.is_active === true &&
                  !m.pending_deletion &&
                  m.id !== target.id
              ).length;
              if (remainingAdmins < 1) {
                return {
                  data: {
                    success: false,
                    statusCode: 400,
                    error: 'Impossible de désactiver le dernier administrateur actif de la clinique.',
                  },
                  error: null,
                };
              }
            }
          }
          const previousIsActive = Boolean(target.is_active);
          target.is_active = nextActive;
          if (!nextActive) {
            target.session_revoked_at = nowIso;
            for (const d of tables.clinic_devices) {
              if (d.clinic_id === params.p_clinic_id && d.member_id === target.id) {
                d.member_id = null;
              }
            }
          } else {
            target.session_revoked_at = target.session_revoked_at || nowIso;
          }
          for (const s of tables.clinic_member_sessions) {
            if (s.clinic_id === params.p_clinic_id && s.member_id === target.id && !s.revoked_at) {
              s.revoked_at = nowIso;
            }
          }
          target.data_json = { ...(target.data_json || {}), isActive: nextActive };
          target.updated_at = nowIso;

          const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id);
          if (dataRow?.database_data) {
            dataRow.database_data = {
              ...dataRow.database_data,
              users: buildClinicUsersProjectionMock(params.p_clinic_id),
            };
            dataRow.version = (dataRow.version || 1) + 1;
            dataRow.updated_at = nowIso;
            dataRow.updated_by = actor.id;
          }
          tables.clinic_audit_log.push({
            id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
            clinic_id: params.p_clinic_id,
            event_type: nextActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
            member_id: actor.id,
            device_id: params.p_device_id,
            details: `Statut de @${target.username} modifié: ${nextActive ? 'Actif' : 'Désactivé'}`,
            created_at: nowIso,
          });
          return {
            data: {
              success: true,
              authUserId: target.auth_user_id || null,
              username: target.username,
              role: target.role,
              previousIsActive,
              isActive: nextActive,
              version: dataRow?.version || 1,
            },
            error: null,
          };
        });
      }

      if (fnName === 'begin_clinic_member_deletion_tx') {
        return withClinicLock(params.p_clinic_id, async () => {
          await Promise.resolve();
          const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id);
          if (!clinic) {
            return { data: { success: false, statusCode: 404, error: 'Clinique introuvable.' }, error: null };
          }
          const actor = tables.clinic_members.find(
            (m) =>
              m.clinic_id === params.p_clinic_id &&
              m.id === params.p_actor_member_id &&
              m.is_active === true &&
              !m.pending_deletion
          );
          if (!actor || actor.role !== 'ADMIN') {
            return { data: { success: false, statusCode: 403, error: 'Accès non autorisé.' }, error: null };
          }
          const dev = tables.clinic_devices.find(
            (d) => d.clinic_id === params.p_clinic_id && d.device_id === params.p_device_id
          );
          if (!dev || dev.status !== 'active' || dev.member_id !== actor.id) {
            return { data: { success: false, statusCode: 403, error: 'Appareil non autorisé.' }, error: null };
          }
          const target = tables.clinic_members.find(
            (m) => m.clinic_id === params.p_clinic_id && m.id === params.p_target_member_id
          );
          if (!target) {
            return { data: { success: false, statusCode: 404, error: 'Utilisateur introuvable.' }, error: null };
          }
          if (clinic.owner_admin_user_id && target.id === clinic.owner_admin_user_id) {
            return {
              data: {
                success: false,
                statusCode: 400,
                error: 'Impossible de supprimer le propriétaire principal de la clinique.',
              },
              error: null,
            };
          }
          if (target.role === 'ADMIN') {
            const remainingAdmins = tables.clinic_members.filter(
              (m) =>
                m.clinic_id === params.p_clinic_id &&
                m.role === 'ADMIN' &&
                m.is_active === true &&
                !m.pending_deletion &&
                m.id !== target.id
            ).length;
            if (remainingAdmins < 1) {
              return {
                data: {
                  success: false,
                  statusCode: 400,
                  error: 'Impossible de supprimer le dernier administrateur actif de la clinique.',
                },
                error: null,
              };
            }
          }
          const alreadyPending = Boolean(target.pending_deletion);
          target.is_active = false;
          target.pending_deletion = true;
          target.deletion_requested_at = target.deletion_requested_at || nowIso;
          target.deletion_requested_by = target.deletion_requested_by || actor.id;
          target.deletion_last_error = null;
          target.session_revoked_at = target.session_revoked_at || nowIso;
          target.data_json = { ...(target.data_json || {}), isActive: false };
          target.updated_at = nowIso;

          for (const d of tables.clinic_devices) {
            if (d.clinic_id === params.p_clinic_id && d.member_id === target.id) {
              d.member_id = null;
            }
          }

          for (const s of tables.clinic_member_sessions) {
            if (s.clinic_id === params.p_clinic_id && s.member_id === target.id && !s.revoked_at) {
              s.revoked_at = nowIso;
            }
          }

          if (
            !tables.clinic_deleted_records.some(
              (t) => t.clinic_id === params.p_clinic_id && t.table_name === 'users' && t.record_id === target.id
            )
          ) {
            tables.clinic_deleted_records.push({
              id: `tomb-${crypto.randomUUID().slice(0, 8)}`,
              clinic_id: params.p_clinic_id,
              table_name: 'users',
              record_id: target.id,
              deleted_at: nowIso,
              deleted_by: actor.id,
            });
          }

          const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id);
          if (dataRow?.database_data) {
            dataRow.database_data = {
              ...dataRow.database_data,
              users: buildClinicUsersProjectionMock(params.p_clinic_id),
            };
            dataRow.version = (dataRow.version || 1) + 1;
            dataRow.updated_at = nowIso;
            dataRow.updated_by = actor.id;
          }

          tables.clinic_audit_log.push({
            id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
            clinic_id: params.p_clinic_id,
            event_type: 'USER_DELETION_INITIATED',
            member_id: actor.id,
            device_id: params.p_device_id,
            details: `Suppression engagée pour @${target.username}`,
            created_at: nowIso,
          });

          return {
            data: {
              success: true,
              authUserId: target.auth_user_id || null,
              username: target.username,
              alreadyPending,
              version: dataRow?.version || 1,
            },
            error: null,
          };
        });
      }

      if (fnName === 'finalize_clinic_member_deletion_tx') {
        return withClinicLock(params.p_clinic_id, async () => {
          await Promise.resolve();
          const idx = tables.clinic_members.findIndex(
            (m) => m.clinic_id === params.p_clinic_id && m.id === params.p_target_member_id
          );
          if (idx === -1) {
            return { data: { success: false, statusCode: 404, error: 'Utilisateur introuvable.' }, error: null };
          }
          const target = tables.clinic_members[idx];
          if (!target.pending_deletion) {
            return {
              data: {
                success: false,
                statusCode: 409,
                error: "Le compte n'est pas dans un état de suppression en attente.",
              },
              error: null,
            };
          }
          tables.clinic_members.splice(idx, 1);
          tables.clinic_audit_log.push({
            id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
            clinic_id: params.p_clinic_id,
            event_type: 'USER_DELETED',
            member_id: params.p_actor_member_id,
            device_id: params.p_device_id,
            details: `Utilisateur @${target.username} supprimé définitivement`,
            created_at: nowIso,
          });
          return { data: { success: true, username: target.username }, error: null };
        });
      }

      if (fnName === 'record_clinic_member_deletion_error_tx') {
        return withClinicLock(params.p_clinic_id, async () => {
          const target = tables.clinic_members.find(
            (m) =>
              m.clinic_id === params.p_clinic_id &&
              m.id === params.p_target_member_id &&
              m.pending_deletion === true
          );
          if (target) {
            target.deletion_last_error = String(params.p_error || '').slice(0, 500);
            target.updated_at = nowIso;
          }
          tables.clinic_audit_log.push({
            id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
            clinic_id: params.p_clinic_id,
            event_type: 'USER_DELETION_AUTH_FAILED',
            member_id: params.p_actor_member_id,
            device_id: params.p_device_id || null,
            details: `Échec suppression Auth pour ${params.p_target_member_id}: ${params.p_error}`,
            created_at: nowIso,
          });
          return { data: { success: true }, error: null };
        });
      }

      if (fnName === 'update_clinic_member_password_state_tx') {
        return withClinicLock(params.p_clinic_id, async () => {
          const target = tables.clinic_members.find(
            (m) => m.clinic_id === params.p_clinic_id && m.id === params.p_target_member_id
          );
          if (!target || target.pending_deletion) {
            return { data: { success: false, statusCode: 404, error: 'Utilisateur introuvable.' }, error: null };
          }
          if (params.p_auth_user_id) target.auth_user_id = params.p_auth_user_id;
          if (params.p_internal_auth_email) target.internal_auth_email = params.p_internal_auth_email;
          target.requires_password_change = Boolean(params.p_requires_password_change);
          target.legacy_password_hash = null;
          target.legacy_password_salt = null;
          target.password_migrated_at = target.password_migrated_at || nowIso;
          const preserveSid = params.p_preserve_session_id ? String(params.p_preserve_session_id).trim() : null;
          if (params.p_mark_sessions_revoked) {
            target.session_revoked_at = nowIso;
          }
          if (params.p_mark_sessions_revoked || params.p_preserve_session_id !== undefined) {
            for (const s of tables.clinic_member_sessions) {
              if (
                s.clinic_id === params.p_clinic_id &&
                s.member_id === target.id &&
                (!preserveSid || s.session_id !== preserveSid) &&
                !s.revoked_at
              ) {
                s.revoked_at = nowIso;
              }
            }
          }
          target.data_json = {
            ...(target.data_json || {}),
            mustChangePassword: target.requires_password_change,
          };
          target.updated_at = nowIso;

          const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id);
          if (dataRow?.database_data) {
            dataRow.database_data = {
              ...dataRow.database_data,
              users: buildClinicUsersProjectionMock(params.p_clinic_id),
            };
            dataRow.version = (dataRow.version || 1) + 1;
            dataRow.updated_at = nowIso;
            dataRow.updated_by = params.p_actor_member_id;
          }
          tables.clinic_audit_log.push({
            id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
            clinic_id: params.p_clinic_id,
            event_type: params.p_audit_event || 'PASSWORD_CHANGED',
            member_id: params.p_actor_member_id,
            device_id: params.p_device_id || null,
            details: params.p_audit_details || `Mot de passe mis à jour pour @${target.username}`,
            created_at: nowIso,
          });
          return { data: { success: true, version: dataRow?.version || 1 }, error: null };
        });
      }

      if (fnName === 'sync_clinic_data_atomic') {
        return withClinicLock(params.p_clinic_id, async () => {
          const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id);
          if (!clinic) return { data: { success: false, error: 'Clinique introuvable.' }, error: null };

          const member = tables.clinic_members.find(
            (m) =>
              m.clinic_id === params.p_clinic_id &&
              m.id === params.p_member_id &&
              m.is_active === true &&
              !m.pending_deletion
          );
          if (!member) {
            return { data: { success: false, error: 'Membre de clinique inactif ou introuvable.' }, error: null };
          }
          const actorRole = member.role;
          if (params.p_role && String(params.p_role).toUpperCase() !== actorRole) {
            return { data: { success: false, error: 'Incohérence de rôle utilisateur détectée.' }, error: null };
          }

          const row = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id);
          if (!row) return { data: { success: false, error: 'Données introuvables.' }, error: null };

          const curVer = row.version || 1;
          let isStale = false;
          if (params.p_base_version !== null && params.p_base_version !== undefined) {
            if (params.p_base_version < 1 || params.p_base_version > curVer) {
              return { data: { success: false, conflict: true, currentVersion: curVer }, error: null };
            }
            if (params.p_base_version < curVer) {
              if (params.p_strict) {
                return {
                  data: { success: false, conflict: true, currentVersion: curVer, data: row.database_data },
                  error: null,
                };
              }
              isStale = true;
            }
          }

          for (const d of params.p_deleted_records || []) {
            const recId = d.recordId || d.id;
            const tbl = normalizeSyncTableName(d.tableName || d.module);
            if (!allowedTables.has(tbl) || !recId) {
              return { data: { success: false, error: 'Tombstone invalide.' }, error: null };
            }
            if (tbl === 'users') {
              return {
                data: {
                  success: false,
                  statusCode: 400,
                  error:
                    'La suppression des employés doit passer exclusivement par les points de terminaison dédiés (/users/delete).',
                },
                error: null,
              };
            }
            tables.clinic_deleted_records.push({
              id: `tomb-${crypto.randomUUID().slice(0, 8)}`,
              clinic_id: params.p_clinic_id,
              table_name: tbl,
              record_id: recId,
              deleted_at: nowIso,
              deleted_by: params.p_member_id,
            });
          }

          const merged = structuredClone(row.database_data || {});
          for (const key of allowedTables) {
            if (key === 'users') continue;
            merged[key] = mergeJsonbArray(
              params.p_clinic_id,
              key,
              row.database_data?.[key],
              params.p_incoming_db?.[key],
              isStale
            );
          }
          merged.users = buildClinicUsersProjectionMock(params.p_clinic_id);
          if (actorRole === 'ADMIN' && params.p_incoming_db?.settings) {
            merged.settings = { ...(row.database_data?.settings || {}), ...params.p_incoming_db.settings };
          }
          row.database_data = merged;
          row.version = curVer + 1;
          row.updated_at = nowIso;
          row.updated_by = params.p_member_id;

          return {
            data: {
              success: true,
              version: row.version,
              data: merged,
              deletedRecords: tables.clinic_deleted_records
                .filter((d) => d.clinic_id === params.p_clinic_id)
                .map((d) => ({ tableName: d.table_name, recordId: d.record_id, deletedAt: d.deleted_at })),
            },
            error: null,
          };
        });
      }

      if (fnName === 'delete_clinic_record_atomic') {
        return withClinicLock(params.p_clinic_id, async () => {
          const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id);
          if (!clinic) return { data: { success: false, error: 'Clinique introuvable.' }, error: null };
          const tbl = normalizeSyncTableName(params.p_table_name);
          const recId = String(params.p_record_id || '').trim();
          if (!allowedTables.has(tbl) || !recId) {
            return { data: { success: false, error: 'Paramètres invalides.' }, error: null };
          }
          if (tbl === 'users') {
            return {
              data: {
                success: false,
                statusCode: 400,
                error:
                  'La suppression des employés doit passer exclusivement par les points de terminaison dédiés (/users/delete).',
              },
              error: null,
            };
          }
          const member = tables.clinic_members.find(
            (m) =>
              m.clinic_id === params.p_clinic_id &&
              m.id === params.p_member_id &&
              m.is_active === true &&
              !m.pending_deletion
          );
          if (!member) return { data: { success: false, error: 'Membre inactif.' }, error: null };
          const row = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id);
          if (!row) return { data: { success: false, error: 'Clinique introuvable.' }, error: null };
          tables.clinic_deleted_records.push({
            id: `tomb-${crypto.randomUUID().slice(0, 8)}`,
            clinic_id: params.p_clinic_id,
            table_name: tbl,
            record_id: recId,
            deleted_at: nowIso,
            deleted_by: params.p_member_id,
          });
          if (Array.isArray(row.database_data?.[tbl])) {
            row.database_data[tbl] = row.database_data[tbl].filter((item: any) => item?.id !== recId);
          }
          row.version = (row.version || 1) + 1;
          return { data: { success: true, version: row.version }, error: null };
        });
      }

      return { data: null, error: { message: `Unknown RPC ${fnName}` } };
    },
  };

  return {
    client: supabaseClient,
    tables,
    storageObjects,
    revokedTokens,
    authUsersById,
    tokens,
    setInjectDeviceLookupError: (flag: boolean) => {
      injectDeviceLookupError = flag;
    },
    setInjectDeviceUpsertError: (flag: boolean) => {
      injectDeviceUpsertError = flag;
    },
    setInjectClinicDataSelectError: (flag: boolean) => {
      injectClinicDataSelectError = flag;
    },
    setInjectUpdateUserMetaError: (flag: boolean) => {
      injectUpdateUserMetaError = flag;
    },
    setInjectSetupAuthSelectError: (flag: boolean) => {
      injectSetupAuthSelectError = flag;
    },
    setInjectSetupAuthUpdateError: (flag: boolean) => {
      injectSetupAuthUpdateError = flag;
    },
    setInjectSetupAuthDeleteError: (flag: boolean) => {
      injectSetupAuthDeleteError = flag;
    },
    setInjectSetupAuthInsertError: (flag: boolean) => {
      injectSetupAuthInsertError = flag;
    },
    setInjectAuthDeleteUserError: (flag: boolean) => {
      injectAuthDeleteUserError = flag;
    },
    setInjectCreateMemberTxError: (flag: boolean) => {
      injectCreateMemberTxError = flag;
    },
    setInjectLogoutRevokeError: (flag: boolean) => {
      injectLogoutRevokeError = flag;
    },
    setInjectRegisterSessionTxError: (flag: boolean) => {
      injectRegisterSessionTxError = flag;
    },
    setInjectSessionRevokeTxError: (flag: boolean) => {
      injectSessionRevokeTxError = flag;
    },
    setInjectAuthSignInOutage: (flag: boolean) => {
      injectAuthSignInOutage = flag;
    },
  };
}

async function runTests() {
  try {
    // =========================================================================
    // [1] Key Separation, Config Safety & Key Dictionary Env Resolution
    // =========================================================================
    delete process.env.MEDIFLOW_CENTRAL_BACKEND_URL;
    delete process.env.MEDIFLOW_SUPABASE_URL;
    delete process.env.MEDIFLOW_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.MEDIFLOW_SUPABASE_ANON_KEY;

    const defaultMode = centralConfig.getClinicOperatingMode({
      getPath: () => tmpBase,
      getAppPath: () => rootDir,
    });
    assert.strictEqual(defaultMode.mode, 'local', 'Unconfigured install must default to LOCAL MODE');
    assert.strictEqual(defaultMode.isRemote, false);

    assert.throws(
      () => centralConfig.normalizeSupabaseConfig('https://abc.supabase.co', 'sb_secret_dangerous_key'),
      /service_role|secrète|interdite/i
    );
    const serviceRoleJwt = createFakeJwt({ role: 'service_role', iss: 'supabase' });
    assert.throws(
      () => centralConfig.normalizeSupabaseConfig('https://abc.supabase.co', serviceRoleJwt),
      /service_role|secrète|interdite/i
    );
    const anonJwt = createFakeJwt({ role: 'anon', iss: 'supabase' });
    const validSupa = centralConfig.normalizeSupabaseConfig('https://clinic-test.supabase.co/', anonJwt);
    assert.strictEqual(validSupa.supabaseUrl, 'https://clinic-test.supabase.co');

    // Critical Server Key Separation Checks (_shared/supabaseEnv.ts)
    assert.throws(
      () =>
        getSupabasePublicEnv((k) =>
          k === 'SUPABASE_URL'
            ? 'https://clinic-test.supabase.co'
            : k === 'SUPABASE_SERVICE_ROLE_KEY' || k === 'SUPABASE_SECRET_KEY'
            ? 'sb_secret_only_configured'
            : undefined
        ),
      /aucun repli|clé publique/i,
      'createPublicAuthClient / getSupabasePublicEnv MUST fail closed without secret fallback'
    );
    assert.throws(
      () =>
        getSupabasePublicEnv((k) =>
          k === 'SUPABASE_URL'
            ? 'https://clinic-test.supabase.co'
            : k === 'SUPABASE_PUBLISHABLE_KEY'
            ? 'sb_secret_misplaced'
            : undefined
        ),
      /secrète/i,
      'Public env resolver must refuse secret key placed in publishable var'
    );
    // Dictionary env format support (SUPABASE_SECRET_KEYS / SUPABASE_PUBLISHABLE_KEYS)
    const dictEnv = getSupabaseEnv((k) => {
      if (k === 'SUPABASE_URL') return 'https://clinic-test.supabase.co';
      if (k === 'SUPABASE_SECRET_KEYS') return JSON.stringify({ default: 'sb_secret_dict_default' });
      if (k === 'SUPABASE_PUBLISHABLE_KEYS') return JSON.stringify({ default: 'sb_publishable_dict_default' });
      return undefined;
    });
    assert.strictEqual(dictEnv.serviceRoleKey, 'sb_secret_dict_default');
    assert.strictEqual(dictEnv.anonKey, 'sb_publishable_dict_default');
    assert.strictEqual(
      getSupabaseAdminEnv((k) =>
        k === 'SUPABASE_URL'
          ? 'https://clinic-test.supabase.co'
          : k === 'SUPABASE_SECRET_KEYS'
          ? JSON.stringify({ default: 'sb_secret_dict_default' })
          : undefined
      ).serviceRoleKey,
      'sb_secret_dict_default'
    );
    console.log('   ✔ PASS [1/9] Client config safety & strict server secret/public key separation');

    // =========================================================================
    // [2] Legacy Salted-Scrypt Parity & Static SQL / Hardening Migration Audit
    // =========================================================================
    const testPwd = 'Mediflow@2026!';
    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = crypto.scryptSync(testPwd, Buffer.from(saltHex, 'hex'), 64).toString('hex');
    const verifyDerived = crypto.scryptSync(testPwd, Buffer.from(saltHex, 'hex'), Buffer.from(hashHex, 'hex').length);
    assert(crypto.timingSafeEqual(verifyDerived, Buffer.from(hashHex, 'hex')));

    const rlsSql = fs.readFileSync(path.join(rootDir, 'supabase/migrations/202611170002_rls_and_storage.sql'), 'utf8');
    const hardeningSql = fs.readFileSync(
      path.join(rootDir, 'supabase/migrations/202611170004_security_hardening.sql'),
      'utf8'
    );
    assert(rlsSql.includes('public = false'), 'clinic-attachments bucket must remain private');
    assert(hardeningSql.includes('DROP FUNCTION IF EXISTS public.migrate_existing_clinic_tx('), 'Migration 004 must drop vulnerable 17-arg overload');
    assert(hardeningSql.includes('CREATE OR REPLACE FUNCTION public.is_allowed_sync_table('), 'Migration 004 must define table allowlist helper');
    assert(hardeningSql.includes('REVOKE ALL ON FUNCTION public.sync_clinic_data_atomic(') && hardeningSql.includes('GRANT EXECUTE ON FUNCTION public.sync_clinic_data_atomic('), 'Migration 004 must lock sync_clinic_data_atomic to service_role');
    assert(hardeningSql.includes('REVOKE ALL ON FUNCTION public.delete_clinic_record_atomic(') && hardeningSql.includes('GRANT EXECUTE ON FUNCTION public.delete_clinic_record_atomic('), 'Migration 004 must lock delete_clinic_record_atomic to service_role');
    assert(hardeningSql.includes('REVOKE ALL ON FUNCTION public.migrate_existing_clinic_tx(') && hardeningSql.includes('GRANT EXECUTE ON FUNCTION public.migrate_existing_clinic_tx('), 'Migration 004 must lock migrate_existing_clinic_tx to service_role');

    const forbiddenClientFiles = [
      'central-backend-config.json',
      'electron/main.cjs',
      'electron/preload.cjs',
      'electron/supabaseSyncClient.cjs',
      'src/components/settings/SettingsView.tsx',
    ];
    for (const rel of forbiddenClientFiles) {
      const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
      assert(!/SUPABASE_SERVICE_ROLE_KEY|sb_secret_[A-Za-z0-9_-]{8,}/.test(content), `${rel} must never embed server secrets`);
    }
    console.log('   ✔ PASS [2/9] Legacy scrypt parity, SQL hardening migration 004 & zero client secrets verified');

    // =========================================================================
    // Initialize Real Edge Function Handlers + Mock DB + Configurable Worker
    // =========================================================================
    const backend = createInMemorySupabaseBackend();

    type WorkerBehavior =
      | { mode: 'valid'; licenseType?: string; status?: string; expiresAt?: string | null; maxDevices?: number | null }
      | { mode: 'invalid'; error?: string }
      | { mode: 'expired' }
      | { mode: 'unavailable' };

    let workerBehavior: WorkerBehavior = {
      mode: 'valid',
      licenseType: 'lifetime',
      status: 'active',
      expiresAt: null,
      maxDevices: null,
    };

    const activatedDevicesByLicense = new Map<string, Set<string>>();
    const workerActivateCalls: Array<{ licenseKey: string; deviceId: string }> = [];
    const workerVerifyCalls: Array<{ licenseKey: string; deviceId: string }> = [];

    const mockWorkerFetch: typeof fetch = async (url: any, init: any = {}) => {
      const urlStr = String(url || '');
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
      const reqKey = String(parsedBody?.licenseKey || '').trim().toUpperCase();
      const reqDevId = String(parsedBody?.deviceId || '').trim();
      const isActivate = urlStr.endsWith('/activate');
      const isVerify = urlStr.endsWith('/verify');

      if (isActivate) workerActivateCalls.push({ licenseKey: reqKey, deviceId: reqDevId });
      if (isVerify) workerVerifyCalls.push({ licenseKey: reqKey, deviceId: reqDevId });

      if (workerBehavior.mode === 'unavailable') {
        throw new Error('Worker offline / network timeout');
      }
      if (workerBehavior.mode === 'invalid') {
        return new Response(
          JSON.stringify({ valid: false, error: workerBehavior.error || 'Licence révoquée ou invalide.' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (workerBehavior.mode === 'expired') {
        return new Response(
          JSON.stringify({
            valid: true,
            licenseType: 'trial',
            status: 'active',
            expiresAt: '2020-01-01T00:00:00.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      let devSet = activatedDevicesByLicense.get(reqKey);
      if (!devSet) {
        devSet = new Set<string>();
        activatedDevicesByLicense.set(reqKey, devSet);
      }

      if (isVerify) {
        // Worker /verify requires deviceId to have been previously registered via /activate (except explicit migration device tests)
        if (!devSet.has(reqDevId) && !reqKey.startsWith('MFDZ-MIG-') && !reqKey.startsWith('MFDZ-NEW-MIG-')) {
          return new Response(
            JSON.stringify({
              valid: false,
              error: 'Appareil non activé pour cette licence sur le serveur officiel.',
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }

      if (isActivate && reqDevId) {
        const limit = workerBehavior.maxDevices;
        if (typeof limit === 'number' && !devSet.has(reqDevId) && devSet.size >= limit) {
          return new Response(
            JSON.stringify({
              valid: false,
              code: 'DEVICE_LIMIT_REACHED',
              isDeviceLimitReached: true,
              maxDevices: limit,
              activeDevices: devSet.size,
              error: `Nombre maximum d'appareils atteint (${devSet.size}/${limit}).`,
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          );
        }
        devSet.add(reqDevId);
      }

      return new Response(
        JSON.stringify({
          valid: true,
          licenseType: workerBehavior.licenseType || 'lifetime',
          status: workerBehavior.status || 'active',
          expiresAt: workerBehavior.expiresAt ?? null,
          maxDevices: workerBehavior.maxDevices ?? null,
          activeDevices: devSet.size,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const clinicPublicHandler = createClinicPublicHandler({
      createAdminClient: () => backend.client,
      createPublicAuthClient: () => backend.client,
      fetchImpl: mockWorkerFetch,
    });
    const clinicApiHandler = createClinicApiHandler({
      createAdminClient: () => backend.client,
      createPublicAuthClient: () => backend.client,
    });

    const realHandlerFetch = async (url: string, init: any = {}) => {
      const parsed = new URL(url);
      if (parsed.pathname.startsWith('/storage-put/')) {
        const storagePath = decodeURIComponent(parsed.pathname.slice('/storage-put/'.length));
        backend.storageObjects.set(storagePath, Buffer.from(init.body || ''));
        return { ok: true, status: 200, text: async () => '' };
      }

      const req = new Request(url, {
        method: init.method || 'GET',
        headers: init.headers || {},
        body: init.body,
      });

      const res = parsed.pathname.includes('/functions/v1/clinic-public')
        ? await clinicPublicHandler(req)
        : await clinicApiHandler(req);

      const text = await res.text();
      return {
        ok: res.ok,
        status: res.status,
        text: async () => text,
      };
    };

    const callPublic = async (subPath: string, body: any, headers: Record<string, string> = {}) => {
      const req = new Request(`https://clinic-test.supabase.co/functions/v1/clinic-public${subPath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
      const res = await clinicPublicHandler(req);
      return { status: res.status, data: await res.json() };
    };

    const callApi = async (
      subPath: string,
      method: 'GET' | 'POST',
      body: any,
      token?: string | null,
      deviceId?: string | null
    ) => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (deviceId) headers['X-Device-Id'] = deviceId;
      const req = new Request(`https://clinic-test.supabase.co/functions/v1/clinic-api${subPath}`, {
        method,
        headers,
        ...(method !== 'GET' ? { body: JSON.stringify(body || {}) } : {}),
      });
      const res = await clinicApiHandler(req);
      return { status: res.status, data: await res.json() };
    };

    // =========================================================================
    // [3] Hardened Migration Security Tests (/migration/preview & /migration/execute)
    // =========================================================================
    // 3a. Missing deviceId on preview rejected
    const prevNoDev = await callPublic('/migration/preview', { licenseKey: 'MFDZ-MIG-SEC-01' });
    assert.strictEqual(prevNoDev.status, 400);
    assert.strictEqual(prevNoDev.data.canMigrate, false);

    // 3b. Worker unavailable MUST fail closed (never permit migration!)
    workerBehavior = { mode: 'unavailable' };
    const prevDown = await callPublic('/migration/preview', {
      licenseKey: 'MFDZ-MIG-SEC-01',
      deviceId: 'DEV-MIG-PC1',
    });
    assert.strictEqual(prevDown.status, 503);
    assert.strictEqual(prevDown.data.canMigrate, false);
    assert.strictEqual(prevDown.data.isUnavailable, true);

    // 3c. Invalid / revoked license rejected on preview
    workerBehavior = { mode: 'invalid', error: 'Licence révoquée.' };
    const prevInvalid = await callPublic('/migration/preview', {
      licenseKey: 'MFDZ-MIG-SEC-01',
      deviceId: 'DEV-MIG-PC1',
    });
    assert.strictEqual(prevInvalid.status, 403);
    assert.strictEqual(prevInvalid.data.canMigrate, false);

    // 3d. Expired license rejected on preview
    workerBehavior = { mode: 'expired' };
    const prevExp = await callPublic('/migration/preview', {
      licenseKey: 'MFDZ-MIG-SEC-01',
      deviceId: 'DEV-MIG-PC1',
    });
    assert.strictEqual(prevExp.status, 403);
    assert.strictEqual(prevExp.data.canMigrate, false);

    // 3e. Valid trial license returns migrationAuthorizationToken
    workerBehavior = {
      mode: 'valid',
      licenseType: 'trial',
      status: 'active',
      expiresAt: '2099-12-31T00:00:00.000Z',
    };
    const prevOk = await callPublic('/migration/preview', {
      licenseKey: 'MFDZ-MIG-SEC-01',
      deviceId: 'DEV-MIG-PC1',
    });
    assert.strictEqual(prevOk.status, 200);
    assert.strictEqual(prevOk.data.canMigrate, true);
    assert(String(prevOk.data.migrationAuthorizationToken || '').startsWith('mig-'));
    const validMigToken = prevOk.data.migrationAuthorizationToken;

    // 3f. /migration/execute without token rejected (403)
    const execNoTok = await callPublic('/migration/execute', {
      licenseKey: 'MFDZ-MIG-SEC-01',
      deviceId: 'DEV-MIG-PC1',
      adminUsername: 'admin',
      adminPassword: 'StrongPassword#2026',
      members: [{ id: 'usr-1', username: 'admin', role: 'ADMIN', legacyPasswordHash: hashHex, legacyPasswordSalt: saltHex }],
    });
    assert.strictEqual(execNoTok.status, 403);

    // 3g. /migration/execute with token from wrong device rejected (403)
    const execWrongDev = await callPublic('/migration/execute', {
      licenseKey: 'MFDZ-MIG-SEC-01',
      deviceId: 'DEV-OTHER-PC',
      migrationAuthorizationToken: validMigToken,
      adminUsername: 'admin',
      adminPassword: 'StrongPassword#2026',
      members: [{ id: 'usr-1', username: 'admin', role: 'ADMIN', legacyPasswordHash: hashHex, legacyPasswordSalt: saltHex }],
    });
    assert.strictEqual(execWrongDev.status, 403);

    // 3h. /migration/execute re-verifies Worker -> blocks when Worker unavailable or invalid
    workerBehavior = { mode: 'unavailable' };
    const execDown = await callPublic('/migration/execute', {
      licenseKey: 'MFDZ-MIG-SEC-01',
      deviceId: 'DEV-MIG-PC1',
      migrationAuthorizationToken: validMigToken,
      adminUsername: 'admin',
      adminPassword: 'StrongPassword#2026',
      members: [{ id: 'usr-1', username: 'admin', role: 'ADMIN', legacyPasswordHash: hashHex, legacyPasswordSalt: saltHex }],
    });
    assert.strictEqual(execDown.status, 503);

    workerBehavior = { mode: 'invalid' };
    const execInvalidLic = await callPublic('/migration/execute', {
      licenseKey: 'MFDZ-MIG-SEC-01',
      deviceId: 'DEV-MIG-PC1',
      migrationAuthorizationToken: validMigToken,
      adminUsername: 'admin',
      adminPassword: 'StrongPassword#2026',
      members: [{ id: 'usr-1', username: 'admin', role: 'ADMIN', legacyPasswordHash: hashHex, legacyPasswordSalt: saltHex }],
    });
    assert.strictEqual(execInvalidLic.status, 403);

    // 3i. /migration/execute rejects missing legacy scrypt proof (no 10-char passwordless bypass!) & wrong password
    workerBehavior = {
      mode: 'valid',
      licenseType: 'trial',
      status: 'active',
      expiresAt: '2099-12-31T00:00:00.000Z',
    };
    const execNoHash = await callPublic('/migration/execute', {
      licenseKey: 'MFDZ-MIG-SEC-01',
      deviceId: 'DEV-MIG-PC1',
      migrationAuthorizationToken: validMigToken,
      adminUsername: 'admin',
      adminPassword: 'AnyLongPassword1234',
      members: [{ id: 'usr-1', username: 'admin', role: 'ADMIN' }],
    });
    assert.strictEqual(execNoHash.status, 403);

    const migPass = 'StrongPassword#2026';
    const migSalt = crypto.randomBytes(16).toString('hex');
    const migHash = crypto.scryptSync(migPass, Buffer.from(migSalt, 'hex'), 64).toString('hex');
    const execWrongPwd = await callPublic('/migration/execute', {
      licenseKey: 'MFDZ-MIG-SEC-01',
      deviceId: 'DEV-MIG-PC1',
      migrationAuthorizationToken: validMigToken,
      adminUsername: 'admin',
      adminPassword: 'WrongPassword#9999',
      members: [{ id: 'usr-1', username: 'admin', role: 'ADMIN', legacyPasswordHash: migHash, legacyPasswordSalt: migSalt }],
    });
    assert.strictEqual(execWrongPwd.status, 401);

    // 3j. /migration/execute ignores spoofed client licenseData (Worker trial overrides client lifetime!)
    const execOk = await callPublic('/migration/execute', {
      licenseKey: 'MFDZ-MIG-SEC-01',
      deviceId: 'DEV-MIG-PC1',
      migrationAuthorizationToken: validMigToken,
      adminUsername: 'admin',
      adminPassword: migPass,
      licenseData: { licenseType: 'lifetime', status: 'active', expiresAt: null },
      clinic: { clinicName: 'Cabinet Sécurisé', doctorName: 'Dr. Amine' },
      members: [{ id: 'usr-admin-mig-sec', username: 'admin', role: 'ADMIN', legacyPasswordHash: migHash, legacyPasswordSalt: migSalt }],
      databaseData: { patients: [] },
    });
    assert.strictEqual(execOk.status, 200);
    assert.strictEqual(execOk.data.licenseData.licenseType, 'trial', 'License type must derive strictly from Worker');
    assert.strictEqual(execOk.data.licenseData.expiresAt, '2099-12-31T00:00:00.000Z');

    // Reusing single-use token or migrating duplicate clinic rejected
    const execReuse = await callPublic('/migration/execute', {
      licenseKey: 'MFDZ-MIG-SEC-01',
      deviceId: 'DEV-MIG-PC1',
      migrationAuthorizationToken: validMigToken,
      adminUsername: 'admin',
      adminPassword: migPass,
      members: [{ id: 'usr-admin-mig-sec', username: 'admin', role: 'ADMIN', legacyPasswordHash: migHash, legacyPasswordSalt: migSalt }],
    });
    assert.strictEqual(execReuse.status, 409);
    console.log('   ✔ PASS [3/9] Migration preview/execute Worker-enforcement, token binding, scrypt & anti-spoof verified');

    // =========================================================================
    // [4] TESTS 1-3: PC1 Setup + Employees + PC2 Same-License Existing Clinic Check
    // =========================================================================
    workerBehavior = { mode: 'valid', licenseType: 'lifetime', status: 'active', expiresAt: null, maxDevices: null };

    // Unique Device ID enforcement: no static 'DEV-LOCAL-01' fallback
    const savedUserDataDir = process.env.USER_DATA_DIR;
    delete process.env.USER_DATA_DIR;
    assert.throws(
      () =>
        new SupabaseSyncClient({
          supabaseUrl: 'https://clinic-test.supabase.co',
          supabasePublishableKey: anonJwt,
          localDatabase: database,
        }),
      /Identifiant d'appareil unique/i,
      'SupabaseSyncClient must fail closed when neither deviceId nor USER_DATA_DIR exists (never fall back to DEV-LOCAL-01)'
    );
    const devAutoDirA = path.join(tmpBase, 'auto-dev-a');
    const devAutoDirB = path.join(tmpBase, 'auto-dev-b');
    fs.mkdirSync(devAutoDirA, { recursive: true });
    fs.mkdirSync(devAutoDirB, { recursive: true });
    const autoClientA = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      appInstance: { getPath: () => devAutoDirA },
    });
    const autoClientB = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      appInstance: { getPath: () => devAutoDirB },
    });
    assert.notStrictEqual(autoClientA.deviceId, 'DEV-LOCAL-01');
    assert.notStrictEqual(autoClientB.deviceId, 'DEV-LOCAL-01');
    assert.notStrictEqual(autoClientA.deviceId, autoClientB.deviceId);
    if (savedUserDataDir !== undefined) process.env.USER_DATA_DIR = savedUserDataDir;

    const dbDir1 = path.join(tmpBase, 'pc1');
    fs.mkdirSync(dbDir1, { recursive: true });
    assert.strictEqual(database.initDatabase(path.join(dbDir1, 'mediflow.db')).success, true);

    const clientPC1 = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-PC1-ADMIN',
      fetch: realHandlerFetch,
    });

    // TEST 1: First computer activation -> new clinic setup
    const act1 = await clientPC1.activateLicense('MFDZ-SUPA-TEST-0001', 'PC-Admin');
    assert.strictEqual(act1.valid, true);
    assert.strictEqual(act1.isNewClinic, true);
    assert.strictEqual(act1.isExistingClinic, false);
    assert.strictEqual(act1.requiresClinicSetup, true);
    assert.strictEqual(act1.requiresEmployeeLogin, false);
    assert.strictEqual(act1.isDeviceRegistered, false);

    const setupRes = await clientPC1.setupInitialClinic({
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      clinic: {
        clinicName: 'Cabinet Atlas',
        doctorName: 'Dr. Karim',
        specialty: 'Médecine Générale',
      },
      admin: {
        username: 'admin',
        password: 'AdminStrongPassword#2026',
        displayName: 'Dr. Karim',
      },
      databaseData: { patients: [{ id: 'pat-1', firstName: 'Ali', lastName: 'B.', updatedAt: '2026-11-17T10:00:00Z' }] },
    });
    assert.strictEqual(setupRes.success, true, `setupRes failed: ${setupRes.error}`);
    const adminToken = setupRes.sessionToken;
    const clinicId = setupRes.clinic.id;
    assert.strictEqual(backend.tables.clinics.filter((c) => c.license_key === 'MFDZ-SUPA-TEST-0001').length, 1);
    assert.strictEqual(backend.tables.clinic_devices.filter((d) => d.clinic_id === clinicId).length, 1);

    // TEST 2: Admin creates Secretary & Doctor
    const createSec = await clientPC1.createUser(
      adminToken,
      { username: 'amina', displayName: 'Amina Sec', role: 'SECRETARY' },
      'SecPassword#2026'
    );
    assert.strictEqual(createSec.success, true);

    const createDoc = await clientPC1.createUser(
      adminToken,
      { username: 'drkaci', displayName: 'Dr. Kaci', role: 'DOCTOR' },
      'DocPassword#2026'
    );
    assert.strictEqual(createDoc.success, true);

    const createDoc2 = await clientPC1.createUser(
      adminToken,
      { username: 'drsalim', displayName: 'Dr. Salim', role: 'DOCTOR' },
      'SalimPassword#2026'
    );
    assert.strictEqual(createDoc2.success, true);

    // TEST 3: Second computer (PC2) enters SAME license -> MUST hit Worker /activate (not /verify),
    // return exact existing-clinic contract, and NOT create new clinic or register PC2 in clinic_devices yet
    const actCallsBeforePc2 = workerActivateCalls.length;
    const verifyCallsBeforePc2 = workerVerifyCalls.length;
    const devicesBeforePc2Act = backend.tables.clinic_devices.filter((d) => d.clinic_id === clinicId).length;

    const clientPC2 = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-PC2-SEC',
      fetch: realHandlerFetch,
    });
    const act2 = await clientPC2.activateLicense('MFDZ-SUPA-TEST-0001', 'PC-Secretariat');
    assert.strictEqual(act2.valid, true, `PC2 activation must succeed for same license: ${act2.error}`);
    assert.strictEqual(workerActivateCalls.length, actCallsBeforePc2 + 1, 'PC2 first-time /license/activate MUST call Worker /activate once');
    assert.strictEqual(workerVerifyCalls.length, verifyCallsBeforePc2 + 1, 'PC2 first-time /license/activate verifies first then activates once');
    assert.strictEqual(workerActivateCalls[workerActivateCalls.length - 1].deviceId, 'DEV-PC2-SEC');
    assert.strictEqual(act2.isExistingClinic, true);
    assert.strictEqual(act2.isNewClinic, false);
    assert.strictEqual(act2.requiresClinicSetup, false);
    assert.strictEqual(act2.requiresEmployeeLogin, true);
    assert.strictEqual(act2.isDeviceRegistered, false);
    assert.strictEqual(act2.clinic?.id, clinicId);
    assert.strictEqual(act2.clinic?.clinicName, 'Cabinet Atlas');
    assert.strictEqual(act2.clinic?.licenseKey, 'MFDZ-SUPA-TEST-0001');
    assert.strictEqual(backend.tables.clinics.filter((c) => c.license_key === 'MFDZ-SUPA-TEST-0001').length, 1);
    assert.strictEqual(
      backend.tables.clinic_devices.filter((d) => d.clinic_id === clinicId).length,
      devicesBeforePc2Act,
      'PC2 device MUST NOT be registered in clinic_devices before employee login'
    );
    assert.strictEqual(
      backend.tables.clinic_pending_device_authorizations.filter(
        (p) => p.clinic_id === clinicId && p.device_id === 'DEV-PC2-SEC' && p.consumed_at === null
      ).length,
      1,
      'PC2 /license/activate MUST persist exactly 1 unconsumed pending device authorization'
    );
    console.log('   ✔ PASS [4/9] Unique deviceId, PC1 setup, employee creation & PC2 /activate existing-clinic contract verified');

    // =========================================================================
    // [5] TESTS 4-7: Fail-Closed Login Rollback, PC2/PC3 Join, Restart & Employee Switch
    // =========================================================================
    // TEST 4a: Wrong credentials fail & do NOT register PC2
    const wrongCreds = await callPublic('/auth/login', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'amina',
      password: 'WrongPassword#000',
      deviceId: 'DEV-PC2-SEC',
      deviceName: 'PC-Secretariat',
    });
    assert.strictEqual(wrongCreds.status, 401);
    assert.strictEqual(wrongCreds.data.success, false);
    assert.strictEqual(wrongCreds.data.token, undefined);
    assert.strictEqual(wrongCreds.data.databaseData, undefined);
    assert.strictEqual(backend.tables.clinic_devices.some((d) => d.device_id === 'DEV-PC2-SEC'), false);

    // TEST 4b: Simulated registerClinicMemberSession TX failure MUST fail closed and sign out the JWT
    const revokedBeforeBindFail = backend.revokedTokens.size;
    backend.setInjectRegisterSessionTxError(true);
    const failMetaLogin = await callPublic('/auth/login', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'amina',
      password: 'SecPassword#2026',
      deviceId: 'DEV-PC2-SEC',
      deviceName: 'PC-Secretariat',
    });
    backend.setInjectRegisterSessionTxError(false);
    assert.strictEqual(failMetaLogin.status, 500);
    assert.strictEqual(failMetaLogin.data.success, false);
    assert.strictEqual(failMetaLogin.data.token, undefined);
    assert.strictEqual(failMetaLogin.data.databaseData, undefined);
    assert.strictEqual(backend.revokedTokens.size, revokedBeforeBindFail + 1, 'JWT must be signed out when server session registration fails');

    // TEST 4c: Simulated clinic_devices upsert failure MUST fail closed and sign out the JWT
    const revokedBeforeUpsertFail = backend.revokedTokens.size;
    backend.setInjectDeviceUpsertError(true);
    const failUpsertLogin = await callPublic('/auth/login', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'amina',
      password: 'SecPassword#2026',
      deviceId: 'DEV-PC2-SEC',
      deviceName: 'PC-Secretariat',
    });
    backend.setInjectDeviceUpsertError(false);
    assert.strictEqual(failUpsertLogin.status, 500);
    assert.strictEqual(failUpsertLogin.data.success, false);
    assert.strictEqual(failUpsertLogin.data.token, undefined);
    assert.strictEqual(backend.revokedTokens.size, revokedBeforeUpsertFail + 1, 'JWT must be signed out when clinic_devices upsert fails');
    assert.strictEqual(backend.tables.clinic_devices.some((d) => d.device_id === 'DEV-PC2-SEC'), false);

    // TEST 4d: Simulated clinic_data read failure MUST fail closed and sign out the JWT
    const revokedBeforeDataFail = backend.revokedTokens.size;
    backend.setInjectClinicDataSelectError(true);
    const failDataLogin = await callPublic('/auth/login', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'amina',
      password: 'SecPassword#2026',
      deviceId: 'DEV-PC2-SEC',
      deviceName: 'PC-Secretariat',
    });
    backend.setInjectClinicDataSelectError(false);
    assert.strictEqual(failDataLogin.status, 500);
    assert.strictEqual(failDataLogin.data.success, false);
    assert.strictEqual(failDataLogin.data.token, undefined);
    assert.strictEqual(backend.revokedTokens.size, revokedBeforeDataFail + 1, 'JWT must be signed out when clinic_data load fails');
    assert.strictEqual(backend.tables.clinic_devices.some((d) => d.device_id === 'DEV-PC2-SEC'), false, 'Failed clinic_data load MUST NOT register device');

    // TEST 5: PC2 authenticates with Secretary credentials -> MUST verify pending auth + Worker /verify ONLY (0 /activate calls!)
    // and atomically consume pending auth + register DEV-PC2-SEC (total: 2 devices, 1 clinic)
    const actCallsBeforePc2Login = workerActivateCalls.length;
    const verifyCallsBeforePc2Login = workerVerifyCalls.length;
    const auth2 = await clientPC2.authorizeDevice({
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'amina',
      password: 'SecPassword#2026',
      deviceName: 'PC-Secretariat',
    });
    assert.strictEqual(auth2.success, true, `PC2 login failed: ${auth2.error}`);
    assert.strictEqual(workerActivateCalls.length, actCallsBeforePc2Login, 'PC2 login MUST NOT call Worker /activate a second time');
    assert.strictEqual(workerVerifyCalls.length, verifyCallsBeforePc2Login + 1, 'PC2 login MUST call Worker /verify once');
    const secToken = auth2.token;
    assert.strictEqual(backend.tables.clinics.filter((c) => c.license_key === 'MFDZ-SUPA-TEST-0001').length, 1);
    assert.strictEqual(backend.tables.clinic_devices.filter((d) => d.clinic_id === clinicId).length, 2);
    const consumedPc2Pending = backend.tables.clinic_pending_device_authorizations.find(
      (p) => p.clinic_id === clinicId && p.device_id === 'DEV-PC2-SEC'
    );
    assert(consumedPc2Pending && consumedPc2Pending.consumed_at !== null, 'Pending auth must be atomically consumed on PC2 login');

    // TEST 6: PC3 Doctor joins using SAME license -> 1 activate + login (/verify only) -> total: 3 devices, 1 clinic
    const clientPC3 = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-PC3-DOC',
      fetch: realHandlerFetch,
    });
    const actCallsBeforePc3 = workerActivateCalls.length;
    const act3 = await clientPC3.activateLicense('MFDZ-SUPA-TEST-0001', 'PC-Docteur');
    assert.strictEqual(act3.valid, true);
    assert.strictEqual(act3.isExistingClinic, true);
    assert.strictEqual(act3.requiresEmployeeLogin, true);
    assert.strictEqual(act3.requiresClinicSetup, false);
    assert.strictEqual(act3.isDeviceRegistered, false);
    assert.strictEqual(workerActivateCalls.length, actCallsBeforePc3 + 1);

    const auth3 = await clientPC3.authorizeDevice({
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'drkaci',
      password: 'DocPassword#2026',
      deviceName: 'PC-Docteur',
    });
    assert.strictEqual(auth3.success, true);
    assert.strictEqual(workerActivateCalls.length, actCallsBeforePc3 + 1, 'PC3 login MUST NOT call Worker /activate a second time');
    const docToken = auth3.token;
    assert.strictEqual(backend.tables.clinics.filter((c) => c.license_key === 'MFDZ-SUPA-TEST-0001').length, 1);
    assert.strictEqual(backend.tables.clinic_devices.filter((d) => d.clinic_id === clinicId).length, 3);

    // TEST 7: App restart & repeat login & employee switch on PC2 -> /verify used, registered_at preserved, no duplicate clinic_devices
    const pc2DevBeforeRestart = backend.tables.clinic_devices.find((d) => d.device_id === 'DEV-PC2-SEC');
    assert(pc2DevBeforeRestart);
    const originalRegisteredAt = pc2DevBeforeRestart.registered_at;

    const verifyCallsBeforeRestart = workerVerifyCalls.length;
    const actCallsBeforeRestart = workerActivateCalls.length;
    const ver2 = await clientPC2.verifyLicense('MFDZ-SUPA-TEST-0001', Date.now());
    assert.strictEqual(ver2.valid, true);
    assert.strictEqual(ver2.isExistingClinic, true);
    assert.strictEqual(ver2.isDeviceRegistered, true);
    assert.strictEqual(ver2.requiresClinicSetup, false);
    assert.strictEqual(workerVerifyCalls.length, verifyCallsBeforeRestart + 1, 'Restart verification on active PC2 MUST call Worker /verify');
    assert.strictEqual(workerActivateCalls.length, actCallsBeforeRestart);

    // Same-device employee switch on PC2 (drsalim logs in on DEV-PC2-SEC)
    const switchAuth2 = await clientPC2.authorizeDevice({
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'drsalim',
      password: 'SalimPassword#2026',
      deviceName: 'PC-Secretariat',
    });
    assert.strictEqual(switchAuth2.success, true);
    assert.strictEqual(backend.tables.clinic_devices.filter((d) => d.device_id === 'DEV-PC2-SEC').length, 1, 'Must NOT duplicate clinic_devices row on employee switch');
    const pc2DevAfterSwitch = backend.tables.clinic_devices.find((d) => d.device_id === 'DEV-PC2-SEC');
    assert.strictEqual(pc2DevAfterSwitch?.registered_at, originalRegisteredAt, 'registered_at must be preserved across repeat logins/employee switches');
    assert.strictEqual(pc2DevAfterSwitch?.last_username, 'drsalim');

    // Switch back to amina on PC2 for subsequent RBAC checks
    const reloginSec2 = await clientPC2.authorizeDevice({
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'amina',
      password: 'SecPassword#2026',
      deviceName: 'PC-Secretariat',
    });
    assert.strictEqual(reloginSec2.success, true);
    const freshSecToken = reloginSec2.token;
    console.log('   ✔ PASS [5/9] Fail-closed login rollbacks, PC2/PC3 join, restart /verify & same-PC employee switch verified');

    // =========================================================================
    // [6] TEST 9 (Part A): OCC 2-PC Patient Sync Merge
    // =========================================================================
    const preSyncVersion = clientPC1.getCentralSyncVersion();
    const db1 = database.getDatabase().data;
    db1.patients.push({ id: 'pat-2', firstName: 'Sara', lastName: 'M.', updatedAt: '2026-11-17T10:05:00Z' });
    database.saveDatabase(db1);
    const sync1 = await clientPC1.syncUpReliable(adminToken);
    assert.strictEqual(sync1.success, true);
    assert.strictEqual(sync1.version, preSyncVersion + 1);

    clientPC2.centralVersion = 1;
    const staleLocal = database.getDatabase().data;
    staleLocal.patients = staleLocal.patients.filter((p: any) => p.id !== 'pat-2');
    staleLocal.patients.push({ id: 'pat-3', firstName: 'Yacine', lastName: 'K.', updatedAt: '2026-11-17T10:06:00Z' });
    database.saveDatabase(staleLocal);
    const sync2 = await clientPC2.syncUpReliable(freshSecToken);
    assert.strictEqual(sync2.success, true);
    assert.strictEqual(sync2.version, preSyncVersion + 2);
    assert.deepStrictEqual(
      (sync2.data?.patients || []).map((p: any) => p.id).sort(),
      ['pat-1', 'pat-2', 'pat-3']
    );
    console.log('   ✔ PASS [6/9] Multi-PC patient synchronization & OCC conflict auto-merge verified');

    // =========================================================================
    // [7] TEST 8: Comprehensive Licensing, Device Limit, Session Binding & Revocation Security
    // =========================================================================
    // 8a. Worker rejects invalid/revoked license on activate & existing clinic login
    workerBehavior = { mode: 'invalid', error: 'Clé de licence révoquée.' };
    const invalidAct = await clientPC1.activateLicense('MFDZ-BAD-LICENSE-000', 'PC-Bad');
    assert.strictEqual(invalidAct.valid, false);
    const revokedLicLogin = await callPublic('/auth/login', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'drkaci',
      password: 'DocPassword#2026',
      deviceId: 'DEV-PC3-DOC',
    });
    assert.strictEqual(revokedLicLogin.status, 403);

    // 8b. Expired license rejected
    workerBehavior = { mode: 'expired' };
    const expiredAct = await clientPC1.activateLicense('MFDZ-EXP-TEST-0001', 'PC-Exp');
    assert.strictEqual(expiredAct.valid, false);

    // 8c. Device limit reached rejected cleanly when 4th computer attempts activation (maxDevices = 3)
    workerBehavior = { mode: 'valid', licenseType: 'lifetime', status: 'active', expiresAt: null, maxDevices: 3 };
    const clientPC4 = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-PC4-OVER-LIMIT',
      fetch: realHandlerFetch,
    });
    const overLimitAct = await clientPC4.activateLicense('MFDZ-SUPA-TEST-0001', 'PC-4');
    assert.strictEqual(overLimitAct.valid, false);
    assert.strictEqual(overLimitAct.isDeviceLimitReached, true);
    assert.strictEqual(overLimitAct.maxDevices, 3);
    assert.strictEqual(overLimitAct.activeDevices, 3);

    const overLimitLogin = await callPublic('/auth/login', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'drkaci',
      password: 'DocPassword#2026',
      deviceId: 'DEV-PC4-OVER-LIMIT',
    });
    assert.strictEqual(overLimitLogin.status, 403);
    assert.strictEqual(overLimitLogin.data.errorCode, 'PENDING_AUTH_MISSING', 'Unactivated device without pending auth must be rejected at /auth/login');

    // Restore normal multi-device Worker state
    workerBehavior = { mode: 'valid', licenseType: 'lifetime', status: 'active', expiresAt: null, maxDevices: null };

    const devRowPc1Before = backend.tables.clinic_devices.find((d) => d.device_id === 'DEV-PC1-ADMIN');
    assert(devRowPc1Before, 'DEV-PC1-ADMIN device row must exist');
    const prevActivityTs = devRowPc1Before.last_activity_at;

    // Missing X-Device-Id rejected
    const noDevRes = await callApi('/data', 'GET', null, adminToken, null);
    assert.strictEqual(noDevRes.status, 401);

    // Unknown / unregistered deviceId rejected
    const unknownDevRes = await callApi('/data', 'GET', null, adminToken, 'DEV-UNREGISTERED-HACKER');
    assert.strictEqual(unknownDevRes.status, 403);

    // User B cannot use User A's JWT with User B's active deviceId
    const crossUserRes = await callApi('/data', 'GET', null, adminToken, 'DEV-PC2-SEC');
    assert.strictEqual(crossUserRes.status, 403);
    assert.strictEqual(devRowPc1Before.last_activity_at, prevActivityTs, 'Rejected request must not update activity timestamp');

    // Same user logged in on second PC cannot replay PC1's session token on PC1B (session_devices binding)
    const directPc1bNoPending = await callPublic('/auth/login', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'admin',
      password: 'AdminStrongPassword#2026',
      deviceId: 'DEV-PC1B-ADMIN',
      deviceName: 'Admin Laptop',
    });
    assert.strictEqual(directPc1bNoPending.status, 403, 'Direct /auth/login without /license/activate pending auth MUST be rejected');
    const actPc1b = await callPublic('/license/activate', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      deviceId: 'DEV-PC1B-ADMIN',
      deviceName: 'Admin Laptop',
    });
    assert.strictEqual(actPc1b.status, 200);
    assert.strictEqual(actPc1b.data.valid, true);
    const loginAdminPc1b = await callPublic('/auth/login', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'admin',
      password: 'AdminStrongPassword#2026',
      deviceId: 'DEV-PC1B-ADMIN',
      deviceName: 'Admin Laptop',
    });
    assert.strictEqual(loginAdminPc1b.status, 200);
    const replaySidRes = await callApi('/data', 'GET', null, adminToken, 'DEV-PC1B-ADMIN');
    assert.strictEqual(replaySidRes.status, 403, 'JWT bound to DEV-PC1-ADMIN session_id must fail on DEV-PC1B-ADMIN');
    const reLoginPc1 = await callPublic('/auth/login', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'admin',
      password: 'AdminStrongPassword#2026',
      deviceId: 'DEV-PC1-ADMIN',
      deviceName: 'PC-Admin',
    });
    const freshAdminToken = reLoginPc1.data.token;

    // Fail-closed on DB error looking up clinic_devices
    backend.setInjectDeviceLookupError(true);
    const dbErrRes = await callApi('/data', 'GET', null, freshAdminToken, 'DEV-PC1-ADMIN');
    backend.setInjectDeviceLookupError(false);
    assert.strictEqual(dbErrRes.status, 503);

    // Revoked device rejected immediately on /clinic-api/*, /license/activate, /license/verify & /auth/login
    const revRes = await clientPC1.revokeDevice(freshAdminToken, 'DEV-PC2-SEC');
    assert.strictEqual(revRes.success, true);
    const revokedUse = await callApi('/data', 'GET', null, freshSecToken, 'DEV-PC2-SEC');
    assert.strictEqual(revokedUse.status, 403);
    assert.strictEqual(revokedUse.data.isRevoked, true);
    const revokedAct = await clientPC2.activateLicense('MFDZ-SUPA-TEST-0001', 'PC-Secretariat');
    assert.strictEqual(revokedAct.valid, false);
    assert.strictEqual(revokedAct.isRevoked, true);
    const revokedLogin = await callPublic('/auth/login', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'amina',
      password: 'SecPassword#2026',
      deviceId: 'DEV-PC2-SEC',
    });
    assert.strictEqual(revokedLogin.status, 403);
    assert.strictEqual(revokedLogin.data.isRevoked, true);

    // Authorize Secretary on a fresh non-revoked PC2B so we can continue RBAC tests
    const actSec2b = await callPublic('/license/activate', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      deviceId: 'DEV-PC2B-SEC',
      deviceName: 'PC-Sec-Backup',
    });
    assert.strictEqual(actSec2b.status, 200);
    assert.strictEqual(actSec2b.data.valid, true);
    const authSec2b = await callPublic('/auth/login', {
      licenseKey: 'MFDZ-SUPA-TEST-0001',
      username: 'amina',
      password: 'SecPassword#2026',
      deviceId: 'DEV-PC2B-SEC',
      deviceName: 'PC-Sec-Backup',
    });
    assert.strictEqual(authSec2b.status, 200);
    const secToken2b = authSec2b.data.token;
    console.log('   ✔ PASS [7/9] License expiry/revocation, device limit, session binding & device revocation verified');

    // =========================================================================
    // [8] RBAC Enforcement on /records/delete, /data/sync (Arrays + Tombstones) & /attachments/*
    // =========================================================================
    const delUnknown = await callApi('/records/delete', 'POST', { tableName: 'evil_table', recordId: '1' }, freshAdminToken, 'DEV-PC1-ADMIN');
    assert.strictEqual(delUnknown.status, 400);

    const docDelUser = await callApi('/records/delete', 'POST', { tableName: 'users', recordId: createSec.user.id }, docToken, 'DEV-PC3-DOC');
    assert.strictEqual(docDelUser.status, 403);

    const docTombUser = await callApi(
      '/data/sync',
      'POST',
      { databaseData: {}, deletedRecords: [{ tableName: 'users', recordId: createSec.user.id }] },
      docToken,
      'DEV-PC3-DOC'
    );
    assert.strictEqual(docTombUser.status, 403);

    for (const restrictedTbl of ['users', 'prescriptions', 'consultations', 'clinicalTemplates']) {
      const rDel = await callApi('/records/delete', 'POST', { tableName: restrictedTbl, recordId: 'rec-1' }, secToken2b, 'DEV-PC2B-SEC');
      assert.strictEqual(rDel.status, 403, `Secretary must not delete ${restrictedTbl} via /records/delete`);

      const rTomb = await callApi(
        '/data/sync',
        'POST',
        { databaseData: {}, deletedRecords: [{ tableName: restrictedTbl, recordId: 'rec-1' }] },
        secToken2b,
        'DEV-PC2B-SEC'
      );
      assert.strictEqual(rTomb.status, 403, `Secretary must not delete ${restrictedTbl} via /data/sync deletedRecords`);
    }

    const badTomb = await callApi(
      '/data/sync',
      'POST',
      { databaseData: {}, deletedRecords: [{ tableName: 'clinics', recordId: clinicId }] },
      freshAdminToken,
      'DEV-PC1-ADMIN'
    );
    assert.strictEqual(badTomb.status, 400);

    const secWriteRx = await callApi(
      '/data/sync',
      'POST',
      { databaseData: { prescriptions: [{ id: 'rx-bad', reference: 'ORD-BAD' }] } },
      secToken2b,
      'DEV-PC2B-SEC'
    );
    assert.strictEqual(secWriteRx.status, 403);

    const ownerId = setupRes.user.id;
    const delOwnerRec = await callApi('/records/delete', 'POST', { tableName: 'users', recordId: ownerId }, freshAdminToken, 'DEV-PC1-ADMIN');
    assert.strictEqual(delOwnerRec.status, 400);

    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const upRes = await clientPC1.uploadMedicalAttachment({
      token: freshAdminToken,
      patientId: 'pat-1',
      attachmentId: 'att-99',
      fileName: 'thorax.png',
      mimeType: 'image/png',
      dataUrl: tinyPngDataUrl,
    });
    assert.strictEqual(upRes.success, true);
    assert(backend.storageObjects.has(upRes.storagePath));

    const curClinicDb = (await callApi('/data', 'GET', null, freshAdminToken, 'DEV-PC1-ADMIN')).data.data;
    curClinicDb.medicalAttachments = [
      {
        id: 'att-99',
        patientId: 'pat-1',
        storagePath: upRes.storagePath,
        storageBucket: 'clinic-attachments',
        updatedAt: new Date().toISOString(),
      },
    ];
    const syncAttRes = await callApi('/data/sync', 'POST', { databaseData: curClinicDb }, freshAdminToken, 'DEV-PC1-ADMIN');
    assert.strictEqual(syncAttRes.status, 200);

    const docDelAtt = await callApi('/attachments/delete', 'POST', { storagePath: upRes.storagePath }, docToken, 'DEV-PC3-DOC');
    assert.strictEqual(docDelAtt.status, 403);
    const secDelAtt = await callApi('/attachments/delete', 'POST', { storagePath: upRes.storagePath }, secToken2b, 'DEV-PC2B-SEC');
    assert.strictEqual(secDelAtt.status, 403);

    const adminDelFake = await callApi(
      '/attachments/delete',
      'POST',
      { storagePath: `${clinicId}/pat-1/fake-id/ghost.png` },
      freshAdminToken,
      'DEV-PC1-ADMIN'
    );
    assert.strictEqual(adminDelFake.status, 404);
    const adminDelTrav = await callApi(
      '/attachments/delete',
      'POST',
      { storagePath: `${clinicId}/../other/att/x.png` },
      freshAdminToken,
      'DEV-PC1-ADMIN'
    );
    assert.strictEqual(adminDelTrav.status, 403);

    const adminDelReal = await callApi(
      '/attachments/delete',
      'POST',
      { storagePath: upRes.storagePath },
      freshAdminToken,
      'DEV-PC1-ADMIN'
    );
    assert.strictEqual(adminDelReal.status, 200);
    assert(!backend.storageObjects.has(upRes.storagePath), 'Deleted attachment must be removed from storage');
    console.log('   ✔ PASS [8/9] Strict RBAC, allowlists, owner/last-admin guards & attachment deletion verified');

    // =========================================================================
    // [9] End-to-End Local-to-Supabase Migration via Electron SupabaseSyncClient
    // =========================================================================
    const migAppDir = path.join(tmpBase, 'mig-app');
    fs.mkdirSync(migAppDir, { recursive: true });
    const migAppMock = { getPath: () => migAppDir };

    const dbInst = database.getDbInstance();
    const e2eSalt = crypto.randomBytes(16).toString('hex');
    const e2ePass = 'StrongPassword#2026';
    const e2eHash = crypto.scryptSync(e2ePass, Buffer.from(e2eSalt, 'hex'), 64).toString('hex');
    dbInst.prepare('DELETE FROM clinics').run();
    dbInst.prepare('DELETE FROM user_credentials').run();
    const migNowIso = new Date().toISOString();
    dbInst
      .prepare(
        'INSERT INTO user_credentials (user_id, username, password_hash, salt, must_change_password, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)'
      )
      .run('usr-admin-e2e', 'admin', e2eHash, e2eSalt, migNowIso, migNowIso);

    const migDb = {
      ...database.getDatabase().data,
      prescriptions: [],
      patients: [{ id: 'pat-local-preserve-1', firstName: 'Nadia', lastName: 'T.', updatedAt: '2026-11-17T09:00:00Z' }],
      users: [{ id: 'usr-admin-e2e', username: 'admin', displayName: 'Dr. Benali', role: 'ADMIN', isActive: true }],
      medicalAttachments: [
        {
          id: 'att-local-1',
          patientId: 'pat-local-preserve-1',
          fileName: 'radio.png',
          originalName: 'radio.png',
          fileType: 'image/png',
          fileSize: 68,
          dataUrl: tinyPngDataUrl,
          examinationDate: '2026-11-17',
          modality: 'RADIOGRAPHIE',
          anatomicalRegion: 'Thorax',
          createdAt: '2026-11-17T09:00:00Z',
        },
      ],
    };
    database.saveDatabase(migDb);

    const clientMig = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-MIG-01',
      fetch: realHandlerFetch,
    });

    const prevConflict = await clientMig.previewLocalClinicMigration({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      licenseKey: 'MFDZ-SUPA-TEST-0001',
    });
    assert.strictEqual(prevConflict.conflict, true);
    assert.strictEqual(prevConflict.canMigrate, false);

    const migRes = await clientMig.migrateLocalClinicToSupabase({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      appInstance: migAppMock,
      licenseKey: 'MFDZ-NEW-MIG-9999',
      adminUsername: 'admin',
      adminPassword: e2ePass,
    });
    assert.strictEqual(migRes.success, true, `Migration failed: ${migRes.error}`);
    assert(migRes.backupPath && fs.existsSync(migRes.backupPath), 'Pre-migration safety backup must exist');
    assert.strictEqual(migRes.uploadedAttachmentsCount, 1);
    assert(migRes.configPath && fs.existsSync(migRes.configPath));

    const migratedClinic = backend.tables.clinics.find((c) => c.license_key === 'MFDZ-NEW-MIG-9999');
    assert(migratedClinic);
    const migratedDataRow = backend.tables.clinic_data.find((d) => d.clinic_id === migratedClinic.id);
    assert(migratedDataRow, 'Migrated clinic_data row must exist');
    assert.strictEqual(migratedDataRow.database_data.patients[0].id, 'pat-local-preserve-1');
    assert(!migratedDataRow.database_data.medicalAttachments[0].dataUrl);
    assert(migratedDataRow.database_data.medicalAttachments[0].storagePath);
    console.log('   ✔ PASS [9/10] End-to-end SupabaseSyncClient local-to-cloud migration verified');

    // =========================================================================
    // [10] Electron Node.js < 22 WebSocket Transport ('ws') & Realtime Resilience
    // =========================================================================
    // 10.1 Verify 'ws' is installed as a production dependency in package.json and loadable
    const pkgJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    assert(
      pkgJson.dependencies && typeof pkgJson.dependencies.ws === 'string',
      'ws must be listed in production dependencies in package.json for packaged Electron builds'
    );
    const loadedWs = require('ws');
    assert.strictEqual(typeof loadedWs, 'function', 'Packaged Electron environment must be able to require("ws")');
    assert.strictEqual(WebSocketTransport, loadedWs, 'SupabaseSyncClient must use ws as WebSocketTransport');

    // 10.2 Simulate Electron 34 (Node.js 20.x) where globalThis.WebSocket is undefined
    // Verify BOTH initialization paths (constructor + migrateLocalClinicToSupabase) attach ws transport
    // and never throw "Node.js detected but native WebSocket not found".
    const savedGlobalWebSocket = (globalThis as any).WebSocket;
    try {
      delete (globalThis as any).WebSocket;
      assert.strictEqual(typeof (globalThis as any).WebSocket, 'undefined');

      // Path A: Shared helper + constructor initialization without native WebSocket
      const directSdk = createElectronSupabaseClient('https://clinic-test.supabase.co', anonJwt, realHandlerFetch);
      assert(directSdk, 'createElectronSupabaseClient must succeed when globalThis.WebSocket is undefined');
      assert.strictEqual(
        (directSdk as any).realtime?.transport,
        WebSocketTransport,
        'createElectronSupabaseClient must configure realtime.transport = WebSocketTransport'
      );

      const clientNode20 = new SupabaseSyncClient({
        supabaseUrl: 'https://clinic-test.supabase.co',
        supabasePublishableKey: anonJwt,
        localDatabase: database,
        deviceId: 'DEV-NODE20-PC',
        fetch: realHandlerFetch,
      });
      assert(clientNode20._sdk, 'Constructor must initialize _sdk when globalThis.WebSocket is undefined');
      assert.strictEqual(
        clientNode20._sdk.realtime?.transport,
        WebSocketTransport,
        'Constructor _sdk must include ws WebSocketTransport'
      );

      // Path B: Lazy initialization inside migrateLocalClinicToSupabase when client started without URL/key
      const clientLazyMig = new SupabaseSyncClient({
        supabaseUrl: '',
        supabasePublishableKey: '',
        localDatabase: database,
        deviceId: 'DEV-NODE20-MIG',
        fetch: realHandlerFetch,
      });
      assert.strictEqual(clientLazyMig._sdk, null);

      dbInst.prepare('DELETE FROM clinics').run();
      dbInst.prepare('DELETE FROM user_credentials').run();
      dbInst
        .prepare(
          'INSERT INTO user_credentials (user_id, username, password_hash, salt, must_change_password, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)'
        )
        .run('usr-admin-n20', 'admin_n20', e2eHash, e2eSalt, migNowIso, migNowIso);
      database.saveDatabase({
        ...database.getDatabase().data,
        users: [{ id: 'usr-admin-n20', username: 'admin_n20', displayName: 'Dr. Node20', role: 'ADMIN', isActive: true }],
        medicalAttachments: [],
      });

      const lazyMigRes = await clientLazyMig.migrateLocalClinicToSupabase({
        supabaseUrl: 'https://clinic-test.supabase.co',
        supabasePublishableKey: anonJwt,
        appInstance: migAppMock,
        licenseKey: 'MFDZ-NEW-MIG-NODE20',
        adminUsername: 'admin_n20',
        adminPassword: e2ePass,
      });
      assert.strictEqual(lazyMigRes.success, true, `Node 20 migration failed: ${lazyMigRes.error}`);
      assert(clientLazyMig._sdk, 'Migration path must initialize _sdk');
      assert.strictEqual(
        clientLazyMig._sdk.realtime?.transport,
        WebSocketTransport,
        'Migration _sdk initialization must include ws WebSocketTransport'
      );

      // 10.3 - 10.6 License activation, existing clinic recognition, device registration & employee login under Node 20
      // Reset local SQLite clinics & users tables so clientNode20 acts as a fresh computer joining MFDZ-SUPA-TEST-0001
      dbInst.prepare('DELETE FROM clinics').run();
      dbInst.prepare('DELETE FROM users').run();
      const mainClinicDataRow = backend.tables.clinic_data.find((d) => d.clinic_id === clinicId);
      if (mainClinicDataRow && mainClinicDataRow.database_data) {
        mainClinicDataRow.database_data.medicalAttachments = [];
      }

      const actNode20 = await clientNode20.activateLicense('MFDZ-SUPA-TEST-0001', 'Poste Electron 34');
      assert.strictEqual(actNode20.valid, true, 'License activation must succeed under Node 20 without native WebSocket');
      assert.strictEqual(actNode20.isExistingClinic, true, 'Existing clinic recognition must succeed under Node 20');
      assert.strictEqual(actNode20.clinic.id, clinicId);

      const infoNode20 = await clientNode20.getClinicInfo('MFDZ-SUPA-TEST-0001');
      assert.strictEqual(infoNode20.success, true);
      assert.strictEqual(infoNode20.clinic.id, clinicId);

      const authDevNode20 = await clientNode20.authorizeDevice({
        licenseKey: 'MFDZ-SUPA-TEST-0001',
        deviceName: 'Poste Electron 34',
        username: 'amina',
        password: 'SecPassword#2026',
      });
      assert.strictEqual(authDevNode20.success, true, 'Device registration & employee login must succeed under Node 20');
      assert(authDevNode20.token, 'Employee login must return session token under Node 20');

      const valSessNode20 = await clientNode20.validateSession(authDevNode20.token);
      assert.strictEqual(valSessNode20.valid, true, 'Supabase authentication session validation must succeed under Node 20');
    } finally {
      (globalThis as any).WebSocket = savedGlobalWebSocket;
    }

    // 10.7 - 10.10 Real WebSocket ('ws') Realtime connection, error isolation, and automatic reconnection
    const WebSocketServer = loadedWs.WebSocketServer || loadedWs.Server;
    let simulateChannelErrorOnce = false;
    const activeSockets = new Set<any>();

    const wss = new WebSocketServer({ port: 0 });
    const wsPort = (wss.address() as any).port;

    wss.on('connection', (socket: any) => {
      activeSockets.add(socket);
      socket.on('close', () => activeSockets.delete(socket));
      socket.on('message', (raw: any) => {
        try {
          const parsed = JSON.parse(String(raw));
          const isV2Array = Array.isArray(parsed);
          const joinRef = isV2Array ? parsed[0] : parsed.join_ref || parsed.ref;
          const ref = isV2Array ? parsed[1] : parsed.ref;
          const topic = isV2Array ? parsed[2] : parsed.topic;
          const event = isV2Array ? parsed[3] : parsed.event;

          const sendFrame = (replyJoinRef: any, replyRef: any, replyTopic: string, replyEvent: string, replyPayload: any) => {
            if (isV2Array) {
              socket.send(JSON.stringify([replyJoinRef, replyRef, replyTopic, replyEvent, replyPayload]));
            } else {
              socket.send(
                JSON.stringify({
                  join_ref: replyJoinRef,
                  ref: replyRef,
                  topic: replyTopic,
                  event: replyEvent,
                  payload: replyPayload,
                })
              );
            }
          };

          const joinPayload = isV2Array ? parsed[4] : parsed.payload;

          if (event === 'phx_join') {
            if (simulateChannelErrorOnce) {
              simulateChannelErrorOnce = false;
              sendFrame(joinRef, ref, topic, 'phx_reply', {
                status: 'error',
                response: { reason: 'simulated_realtime_join_error' },
              });
              return;
            }
            socket.__joinedTopic = topic;
            socket.__joinRef = joinRef;
            socket.__isV2Array = isV2Array;
            const clientBindings = Array.isArray(joinPayload?.config?.postgres_changes)
              ? joinPayload.config.postgres_changes
              : [];
            sendFrame(joinRef, ref, topic, 'phx_reply', {
              status: 'ok',
              response: {
                postgres_changes: clientBindings.map((b: any, idx: number) => ({
                  ...b,
                  id: 101 + idx,
                })),
              },
            });
          } else if (event === 'heartbeat') {
            sendFrame(null, ref, 'phoenix', 'phx_reply', { status: 'ok', response: {} });
          } else if (event === 'access_token') {
            sendFrame(joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} });
          } else if (event === 'phx_leave') {
            sendFrame(joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} });
          }
        } catch {}
      });
    });

    const observedStatuses: string[] = [];
    const remoteEvents: any[] = [];

    const waitForStatus = (target: string, timeoutMs = 4000) =>
      new Promise<void>((resolve, reject) => {
        const start = Date.now();
        const check = () => {
          if (observedStatuses.includes(target)) {
            resolve();
            return;
          }
          if (Date.now() - start > timeoutMs) {
            reject(new Error(`Timed out waiting for Realtime status ${target} (seen: ${observedStatuses.join(', ')})`));
            return;
          }
          setTimeout(check, 25);
        };
        check();
      });

    const rtHttpFetch = async (url: string, init: any = {}) => {
      const rewritten = url.replace(`http://127.0.0.1:${wsPort}`, 'https://clinic-test.supabase.co');
      return realHandlerFetch(rewritten, init);
    };

    const clientRt = new SupabaseSyncClient({
      supabaseUrl: `http://127.0.0.1:${wsPort}`,
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-NODE20-PC',
      fetch: rtHttpFetch,
      enableRealtimeWithCustomFetch: true,
      realtimeReconnectDelayMs: 80,
      onRealtimeStatusChange: (evt: any) => {
        observedStatuses.push(evt.status);
      },
      onRemoteChange: (evt: any) => {
        remoteEvents.push(evt);
      },
    });

    try {
      // 10.8 First trigger a CHANNEL_ERROR on join and verify license activation / verification & HTTP sync do NOT fail
      simulateChannelErrorOnce = true;
      const loginRt = await clientRt.authorizeDevice({
        licenseKey: 'MFDZ-SUPA-TEST-0001',
        username: 'amina',
        password: 'SecPassword#2026',
        deviceName: 'Poste Electron 34',
      });
      assert.strictEqual(loginRt.success, true, 'Employee login must succeed even when Realtime emits CHANNEL_ERROR');

      await waitForStatus('CHANNEL_ERROR', 4000);

      // Verify license remains valid despite CHANNEL_ERROR
      const verifyDuringError = await clientRt.verifyLicense('MFDZ-SUPA-TEST-0001');
      assert.strictEqual(verifyDuringError.valid, true, 'Realtime CHANNEL_ERROR must NEVER invalidate the commercial license');

      // 10.7 & 10.10 Wait for automatic Realtime retry to transition to SUBSCRIBED over the 'ws' transport
      await waitForStatus('SUBSCRIBED', 4000);
      assert.strictEqual(clientRt.realtimeStatus, 'SUBSCRIBED');

      // Broadcast a postgres_changes event from server and verify onRemoteChange receives it
      for (const sock of activeSockets) {
        const topic = sock.__joinedTopic || `realtime:clinic-sync:${clinicId}`;
        const joinRef = sock.__joinRef || null;
        const pgPayload = {
          data: {
            table: 'clinic_data',
            schema: 'public',
            type: 'UPDATE',
            record: { clinic_id: clinicId, version: 999 },
            columns: [
              { name: 'clinic_id', type: 'uuid' },
              { name: 'version', type: 'int4' },
            ],
          },
          ids: [101],
        };
        if (sock.__isV2Array) {
          sock.send(JSON.stringify([joinRef, null, topic, 'postgres_changes', pgPayload]));
        } else {
          sock.send(JSON.stringify({ topic, event: 'postgres_changes', payload: pgPayload }));
        }
      }

      await new Promise((r) => setTimeout(r, 80));
      assert(
        remoteEvents.some((e) => e.type === 'clinic_data' && e.version === 999),
        'Realtime postgres_changes over ws transport must trigger onRemoteChange'
      );

      // 10.9 & 10.10 Simulate temporary WebSocket disconnect; verify HTTP sync & multi-device sync still work and Realtime reconnects
      observedStatuses.length = 0;
      for (const sock of activeSockets) {
        sock.close();
      }

      // While Realtime is reconnecting, normal HTTP synchronization must work without error
      const syncDownWhileDisconnected = await clientRt.syncDown(loginRt.token);
      assert.strictEqual(
        syncDownWhileDisconnected.success,
        true,
        'HTTP syncDown must continue working when Realtime temporarily disconnects'
      );
      const curLocal = database.getDatabase().data;
      database.saveDatabase({
        ...curLocal,
        patients: [
          ...(curLocal.patients || []),
          { id: 'pat-rt-offline-1', firstName: 'Karim', lastName: 'B.', updatedAt: new Date().toISOString() },
        ],
      });
      const syncUpWhileDisconnected = await clientRt.syncUpReliable(loginRt.token, []);
      assert.strictEqual(
        syncUpWhileDisconnected.success,
        true,
        'HTTP syncUpReliable must continue working when Realtime temporarily disconnects'
      );

      // And Realtime must automatically reconnect back to SUBSCRIBED
      await waitForStatus('SUBSCRIBED', 4000);
      assert.strictEqual(clientRt.realtimeStatus, 'SUBSCRIBED');
    } finally {
      await clientRt.stopRealtimeSync();
      for (const sock of activeSockets) {
        try {
          sock.terminate();
        } catch {}
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    }

    console.log('   ✔ PASS [10/11] Electron Node < 22 ws WebSocketTransport, error isolation & auto-reconnect verified');

    // =========================================================================
    // [11] Initial Clinic Setup Authorization Token Lifecycle, Validation & Pre-Setup Refresh
    // =========================================================================
    const { executeSetupCabinet } = require('../electron/setupCabinetCoordinator.cjs');

    const freshLicenseKey = 'MFDZ-SETUP-TOK-0011';
    const freshDeviceId = 'DEV-SETUP-PC-01';
    const otherDeviceId = 'DEV-OTHER-PC-99';

    const callPublicEndpoint = async (endpoint: string, bodyObj: Record<string, any>) =>
      callPublic(endpoint, bodyObj, {
        'X-Device-Id': String(bodyObj.deviceId || freshDeviceId),
      });

    // Ensure clean workerBehavior before starting section 11
    workerBehavior = { mode: 'valid', licenseType: 'multi-device', status: 'active', expiresAt: '2028-12-31T23:59:59Z', maxDevices: 5 };

    // 11.2 Simulated DB INSERT failure during token creation returns error instead of an unpersisted token
    backend.setInjectSetupAuthInsertError(true);
    const actInsertFail = await callPublicEndpoint('/license/activate', {
      licenseKey: freshLicenseKey,
      deviceId: freshDeviceId,
      deviceName: 'Poste Test Setup',
    });
    backend.setInjectSetupAuthInsertError(false);
    assert.strictEqual(actInsertFail.status, 503, 'DB insert failure during token creation must return HTTP 503');
    assert.strictEqual(actInsertFail.data.success, false, 'DB insert failure must set success: false');
    assert(!actInsertFail.data.setupAuthorizationToken, 'Unpersisted setup token must NEVER be returned on DB insert failure');
    assert.strictEqual(
      backend.tables.clinic_setup_authorizations.filter((r) => r.license_key === freshLicenseKey).length,
      0,
      'No orphaned row when insert fails'
    );

    // 11.1 Initial license activation issues and confirms persistence of sat- token
    const actOk = await callPublicEndpoint('/license/activate', {
      licenseKey: freshLicenseKey,
      deviceId: freshDeviceId,
      deviceName: 'Poste Test Setup',
    });
    assert.strictEqual(actOk.status, 200);
    assert.strictEqual(actOk.data.valid, true);
    const issuedSatToken = actOk.data.setupAuthorizationToken;
    assert(typeof issuedSatToken === 'string' && issuedSatToken.startsWith('sat-'), 'Initial activation must issue sat- token');
    const persistedRow1 = backend.tables.clinic_setup_authorizations.find(
      (r) => r.token === issuedSatToken && r.license_key === freshLicenseKey && r.device_id === freshDeviceId
    );
    assert(Boolean(persistedRow1) && persistedRow1?.used_at == null, 'Issued sat- token must be persisted in clinic_setup_authorizations');

    // 11.3 Repeated activation/verification reuses valid unused token, updates expiration, and verifies persistence
    const prevExpiryMs = Date.parse(persistedRow1!.expires_at);
    // Slightly age existing expires_at (still unexpired) so refresh unmistakably extends it
    persistedRow1!.expires_at = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const agedExpiryMs = Date.parse(persistedRow1!.expires_at);
    const verifyReuse = await callPublicEndpoint('/license/verify', {
      licenseKey: freshLicenseKey,
      deviceId: freshDeviceId,
    });
    assert.strictEqual(verifyReuse.status, 200);
    assert.strictEqual(verifyReuse.data.valid, true);
    assert.strictEqual(verifyReuse.data.setupAuthorizationToken, issuedSatToken, 'Valid unused sat- token must be reused on repeated verify');
    assert(Date.parse(persistedRow1!.expires_at) > agedExpiryMs && Date.parse(persistedRow1!.expires_at) >= prevExpiryMs, 'Reused sat- token expiration must be extended and persisted');

    // 11.4 Simulated DB UPDATE failure during token refresh fails safely instead of silently returning stale/unverified token
    backend.setInjectSetupAuthUpdateError(true);
    const verifyUpdateFail = await callPublicEndpoint('/license/verify', {
      licenseKey: freshLicenseKey,
      deviceId: freshDeviceId,
    });
    backend.setInjectSetupAuthUpdateError(false);
    assert.strictEqual(verifyUpdateFail.status, 503, 'DB update failure during token refresh must return HTTP 503');
    assert.strictEqual(verifyUpdateFail.data.valid, false);
    assert(!verifyUpdateFail.data.setupAuthorizationToken, 'Failed token update must NEVER silently return token');

    // 11.5 Expired unused token (>30 min old) is cleaned up and replaced by a newly inserted valid token
    persistedRow1!.expires_at = new Date(Date.now() - 35 * 60 * 1000).toISOString();
    // Simulate DB delete error first to ensure delete errors abort cleanly
    backend.setInjectSetupAuthDeleteError(true);
    const verifyDeleteFail = await callPublicEndpoint('/license/verify', {
      licenseKey: freshLicenseKey,
      deviceId: freshDeviceId,
    });
    backend.setInjectSetupAuthDeleteError(false);
    assert.strictEqual(verifyDeleteFail.status, 503, 'DB delete failure for expired tokens must abort cleanly with 503');
    assert(!verifyDeleteFail.data.setupAuthorizationToken, 'Delete failure must not return token');

    const verifyReplaced = await callPublicEndpoint('/license/verify', {
      licenseKey: freshLicenseKey,
      deviceId: freshDeviceId,
    });
    assert.strictEqual(verifyReplaced.status, 200);
    assert.strictEqual(verifyReplaced.data.valid, true);
    const replacedSatToken = verifyReplaced.data.setupAuthorizationToken;
    assert(
      typeof replacedSatToken === 'string' && replacedSatToken.startsWith('sat-') && replacedSatToken !== issuedSatToken,
      'Expired unused token must be cleaned up and replaced by a newly inserted sat- token'
    );
    assert.strictEqual(
      backend.tables.clinic_setup_authorizations.filter((r) => r.token === issuedSatToken).length,
      0,
      'Expired unused token row must have been deleted'
    );

    // Offline grace preservation check: when Worker unavailable + valid pendingRow, returns token without extending expires_at;
    // when Worker unavailable + expired pendingRow, returns unavailable error explaining user must reconnect.
    const replacedRow = backend.tables.clinic_setup_authorizations.find((r) => r.token === replacedSatToken)!;
    const beforeOfflineExp = replacedRow.expires_at;
    const prevBehavior = workerBehavior;
    workerBehavior = { mode: 'unavailable' };
    const verifyOfflineValid = await callPublicEndpoint('/license/verify', {
      licenseKey: freshLicenseKey,
      deviceId: freshDeviceId,
    });
    assert.strictEqual(verifyOfflineValid.status, 200);
    assert.strictEqual(verifyOfflineValid.data.valid, true);
    assert.strictEqual(verifyOfflineValid.data.isOfflineGrace, true);
    assert.strictEqual(verifyOfflineValid.data.setupAuthorizationToken, replacedSatToken);
    assert.strictEqual(replacedRow.expires_at, beforeOfflineExp, 'Offline verify MUST NOT extend token expiration');

    // Now expire it while Worker is unavailable -> must reject clearly
    replacedRow.expires_at = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const verifyOfflineExpired = await callPublicEndpoint('/license/verify', {
      licenseKey: freshLicenseKey,
      deviceId: freshDeviceId,
    });
    assert.strictEqual(verifyOfflineExpired.data.valid, false, 'Expired token while Worker unavailable must reject');
    assert.strictEqual(verifyOfflineExpired.data.isUnavailable, true);
    workerBehavior = prevBehavior;

    // 11.7-11.10 /clinic/setup validation failure modes
    const baseSetupBody = {
      licenseKey: freshLicenseKey,
      deviceId: freshDeviceId,
      deviceName: 'Poste Setup Principal',
      clinic: {
        clinicName: 'Clinique El Fadjr',
        doctorName: 'Dr. Nadia Khelifi',
        specialty: 'Pédiatrie',
      },
      admin: {
        username: 'admin_nadia',
        fullName: 'Dr. Nadia Khelifi',
        password: 'StrongPassword#2026',
      },
    };

    // 11.9 Missing or malformed token rejected (TOKEN_MISSING)
    const missingTokRes = await callPublicEndpoint('/clinic/setup', { ...baseSetupBody });
    assert.strictEqual(missingTokRes.status, 403);
    assert.strictEqual(missingTokRes.data.success, false);
    assert.strictEqual(missingTokRes.data.errorCode, 'TOKEN_MISSING');

    const malformedTokRes = await callPublicEndpoint('/clinic/setup', {
      ...baseSetupBody,
      setupAuthorizationToken: 'bad-token-123',
    });
    assert.strictEqual(malformedTokRes.status, 403);
    assert.strictEqual(malformedTokRes.data.errorCode, 'TOKEN_MISSING');

    // Make replacedRow active again for mismatch & DB error tests
    replacedRow.expires_at = new Date(Date.now() + 20 * 60 * 1000).toISOString();

    // 11.10 Database query failure during /clinic/setup returns 503 server error (NOT "expired")
    backend.setInjectSetupAuthSelectError(true);
    const dbErrSetupRes = await callPublicEndpoint('/clinic/setup', {
      ...baseSetupBody,
      setupAuthorizationToken: replacedSatToken,
    });
    backend.setInjectSetupAuthSelectError(false);
    assert.strictEqual(dbErrSetupRes.status, 503, 'DB failure during /clinic/setup validation must return 503');
    assert.strictEqual(dbErrSetupRes.data.errorCode, 'TOKEN_DATABASE_ERROR');
    assert(!/expir/i.test(String(dbErrSetupRes.data.error || '')), 'DB error message must NEVER claim token expired');

    // Nonexistent token -> TOKEN_NOT_FOUND
    const notFoundTokRes = await callPublicEndpoint('/clinic/setup', {
      ...baseSetupBody,
      setupAuthorizationToken: 'sat-0000000000000-00000000000000000000000000000000',
    });
    assert.strictEqual(notFoundTokRes.status, 403);
    assert.strictEqual(notFoundTokRes.data.errorCode, 'TOKEN_NOT_FOUND');

    // 11.7 Mismatched Device ID rejected (TOKEN_DEVICE_MISMATCH)
    const wrongDevRes = await callPublicEndpoint('/clinic/setup', {
      ...baseSetupBody,
      deviceId: otherDeviceId,
      setupAuthorizationToken: replacedSatToken,
    });
    assert.strictEqual(wrongDevRes.status, 403);
    assert.strictEqual(wrongDevRes.data.errorCode, 'TOKEN_DEVICE_MISMATCH');

    // 11.8 Mismatched License Key rejected (TOKEN_LICENSE_MISMATCH)
    const wrongLicRes = await callPublicEndpoint('/clinic/setup', {
      ...baseSetupBody,
      licenseKey: 'MFDZ-WRONG-KEY-9999',
      clinic: { ...baseSetupBody.clinic, licenseKey: 'MFDZ-WRONG-KEY-9999' },
      setupAuthorizationToken: replacedSatToken,
    });
    assert.strictEqual(wrongLicRes.status, 403);
    assert.strictEqual(wrongLicRes.data.errorCode, 'TOKEN_LICENSE_MISMATCH');

    // 11.11 & 11.12 Simulate token expired (>30 min) before user clicks "Enregistrer",
    // then run Electron setupCabinetCoordinator (`auth:setup-cabinet` logic) -> auto-refreshes token & creates clinic!
    const setupTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-setup-coord-'));
    const setupDbFile = path.join(setupTmpDir, 'setup-coord.db');
    const setupDatabase = require('../electron/database.cjs');
    const setupAuth = require('../electron/auth.cjs');
    process.env.MEDIFLOW_TEST_DB_PATH = setupDbFile;
    setupDatabase.initDatabase(setupDbFile);

    let storedLicenseState: any = {
      licenseKey: freshLicenseKey,
      licenseType: 'multi-device',
      status: 'active',
      activatedAt: new Date().toISOString(),
      expiresAt: '2028-12-31T23:59:59Z',
      lastVerifiedAt: Date.now() - 45 * 60 * 1000,
      pendingSetupToken: replacedSatToken,
    };

    const setupClient = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: setupDatabase,
      deviceId: freshDeviceId,
      fetch: realHandlerFetch,
    });

    // Expire server token > 30 minutes ago to simulate slow onboarding in FirstRunSetupWizard
    replacedRow.expires_at = new Date(Date.now() - 40 * 60 * 1000).toISOString();

    const coordResult = await executeSetupCabinet(
      {
        ...baseSetupBody,
        setupAuthorizationToken: replacedSatToken, // stale token from wizard state!
      },
      {
        modeInfo: { isRemote: true, provider: 'supabase', configError: null },
        getAppSyncClient: () => setupClient,
        database: setupDatabase,
        auth: setupAuth,
        readStoredLicenseConfig: () => storedLicenseState,
        saveLicenseConfig: (next: any) => {
          storedLicenseState = { ...next };
          return storedLicenseState;
        },
        getOrCreateDeviceId: () => freshDeviceId,
        formatCentralServerError: (e: any) => `Serveur central indisponible: ${e?.message || e}`,
        onSessionToken: () => {},
      }
    );

    assert.strictEqual(coordResult.success, true, `Coordinator must refresh expired token and succeed: ${coordResult.error || ''}`);
    assert(!storedLicenseState.pendingSetupToken, 'pendingSetupToken cleared after successful setup');
    const createdClinics = backend.tables.clinics.filter((c) => c.license_key === freshLicenseKey);
    assert.strictEqual(createdClinics.length, 1, 'Exactly 1 clinic created after token refresh');
    const createdAdmins = backend.tables.clinic_members.filter(
      (m) => m.clinic_id === createdClinics[0].id && m.role === 'ADMIN'
    );
    assert.strictEqual(createdAdmins.length, 1, 'Exactly 1 ADMIN user created');

    const refreshedConsumedToken = backend.tables.clinic_setup_authorizations.find(
      (r) => r.license_key === freshLicenseKey
    );
    assert(
      Boolean(refreshedConsumedToken) &&
        refreshedConsumedToken!.token !== replacedSatToken &&
        refreshedConsumedToken!.used_at !== null,
      'Refreshed token was newly generated and marked used_at after setup'
    );

    // 11.6 Used token reuse in /clinic/setup must be rejected (TOKEN_ALREADY_USED)
    const reuseUsedRes = await callPublicEndpoint('/clinic/setup', {
      ...baseSetupBody,
      setupAuthorizationToken: refreshedConsumedToken!.token,
    });
    assert.strictEqual(reuseUsedRes.status, 403);
    assert.strictEqual(reuseUsedRes.data.errorCode, 'TOKEN_ALREADY_USED');

    // 11.13 & 11.14 Existing clinic setup attempt via coordinator is rejected cleanly + no duplicate clinic or admin
    const existingSetupRetry = await executeSetupCabinet(
      {
        ...baseSetupBody,
        setupAuthorizationToken: refreshedConsumedToken!.token,
      },
      {
        modeInfo: { isRemote: true, provider: 'supabase', configError: null },
        getAppSyncClient: () => setupClient,
        database: setupDatabase,
        auth: setupAuth,
        readStoredLicenseConfig: () => storedLicenseState,
        saveLicenseConfig: (next: any) => {
          storedLicenseState = { ...next };
          return storedLicenseState;
        },
        getOrCreateDeviceId: () => freshDeviceId,
        formatCentralServerError: (e: any) => `Serveur central indisponible: ${e?.message || e}`,
        onSessionToken: () => {},
      }
    );
    assert.strictEqual(existingSetupRetry.success, false, 'Existing clinic setup via coordinator must be rejected');
    assert.strictEqual(existingSetupRetry.isExistingClinic, true, 'Existing clinic retry must indicate isExistingClinic');
    assert.strictEqual(
      backend.tables.clinics.filter((c) => c.license_key === freshLicenseKey).length,
      1,
      'No duplicate clinic created on rejected setup retry'
    );
    assert.strictEqual(
      backend.tables.clinic_members.filter((m) => m.clinic_id === createdClinics[0].id && m.role === 'ADMIN').length,
      1,
      'No duplicate admin created on rejected setup retry'
    );

    // Ensure coordinator also refuses to fall back to stale token when verification fails cleanly
    const blockedRetryWhenUnavailable = await (async () => {
      workerBehavior = { mode: 'unavailable' };
      try {
        return await executeSetupCabinet(
          {
            licenseKey: 'MFDZ-UNVERIFIED-NEW-1',
            deviceId: freshDeviceId,
            clinic: { clinicName: 'Clinique Bloquée', doctorName: 'Dr. Test', specialty: 'Générale' },
            admin: { username: 'admin_x', fullName: 'Admin X', password: 'StrongPassword#2026' },
            setupAuthorizationToken: 'sat-stale-should-never-be-used',
          },
          {
            modeInfo: { isRemote: true, provider: 'supabase', configError: null },
            getAppSyncClient: () => setupClient,
            database: setupDatabase,
            auth: setupAuth,
            readStoredLicenseConfig: () => ({ licenseKey: 'MFDZ-UNVERIFIED-NEW-1', pendingSetupToken: 'sat-stale-should-never-be-used' }),
            saveLicenseConfig: () => {},
            getOrCreateDeviceId: () => freshDeviceId,
            formatCentralServerError: (e: any) => `Serveur central indisponible: ${e?.message || e}`,
            onSessionToken: () => {},
          }
        );
      } finally {
        workerBehavior = prevBehavior;
      }
    })();
    assert.strictEqual(
      blockedRetryWhenUnavailable.success,
      false,
      'Coordinator must reject setup when verifyLicense fails/unavailable without falling back to stale token'
    );
    assert.strictEqual(
      backend.tables.clinics.filter((c) => c.license_key === 'MFDZ-UNVERIFIED-NEW-1').length,
      0,
      'No clinic created when verification service is unavailable without offline grace'
    );

    try {
      setupDatabase.closeDatabase?.();
    } catch {}
    try {
      fs.rmSync(setupTmpDir, { recursive: true, force: true });
    } catch {}

    console.log('   ✔ PASS [11/12] Setup authorization token persistence, validation & pre-setup refresh verified');

    // =========================================================================
    // [12] Multi-Device PC2 & PC3 Activation Idempotency, Pending Auth Enforcement & Atomic TX
    // =========================================================================
    const mdevSql = fs.readFileSync(
      path.join(rootDir, 'supabase/migrations/202611180001_pending_device_authorizations.sql'),
      'utf8'
    );
    assert(mdevSql.includes('clinic_pending_device_authorizations'));
    assert(mdevSql.includes('ENABLE ROW LEVEL SECURITY'));
    assert(mdevSql.includes('FORCE ROW LEVEL SECURITY'));
    assert(mdevSql.includes('REVOKE ALL ON TABLE public.clinic_pending_device_authorizations FROM PUBLIC, anon, authenticated'));
    assert(mdevSql.includes('upsert_pending_device_authorization_tx'));
    assert(mdevSql.includes('authorize_clinic_device_tx'));
    assert(mdevSql.includes('REVOKE ALL ON FUNCTION public.authorize_clinic_device_tx'));
    assert(mdevSql.includes('GRANT EXECUTE ON FUNCTION public.authorize_clinic_device_tx'));

    const multiLicKey = 'MFDZ-MULTIPC-2026-01';
    workerBehavior = { mode: 'valid', licenseType: 'multi-device', status: 'active', expiresAt: '2099-12-31T23:59:59Z', maxDevices: 3 };

    const mDbDir1 = path.join(tmpBase, 'mdev-pc1');
    const mDbDir2 = path.join(tmpBase, 'mdev-pc2');
    const mDbDir3 = path.join(tmpBase, 'mdev-pc3');
    fs.mkdirSync(mDbDir1, { recursive: true });
    fs.mkdirSync(mDbDir2, { recursive: true });
    fs.mkdirSync(mDbDir3, { recursive: true });

    // PC1 Setup
    assert.strictEqual(database.initDatabase(path.join(mDbDir1, 'mediflow.db')).success, true);
    const mClient1 = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-MDEV-PC1',
      fetch: realHandlerFetch,
    });
    const mAct1 = await mClient1.activateLicense(multiLicKey, 'MDev-PC1');
    assert.strictEqual(mAct1.valid, true);
    const mSetup1 = await mClient1.setupInitialClinic({
      licenseKey: multiLicKey,
      clinic: { clinicName: 'Clinique El-Amel', doctorName: 'Dr. Benali', specialty: 'Cardiologie' },
      admin: { username: 'admin', password: 'AdminMDev#Password1', displayName: 'Dr. Benali' },
      databaseData: { patients: [{ id: 'pat-mdev-1', firstName: 'Samir', lastName: 'H.', updatedAt: '2026-11-18T08:00:00Z' }] },
    });
    assert.strictEqual(mSetup1.success, true);
    const mClinicId = mSetup1.clinic.id;
    const mAdminTok = mSetup1.sessionToken;

    const mSecCreate = await mClient1.createUser(
      mAdminTok,
      { username: 'sec_amel', displayName: 'Leila Sec', role: 'SECRETARY' },
      'SecMDev#Password1'
    );
    assert.strictEqual(mSecCreate.success, true);
    const mDocCreate = await mClient1.createUser(
      mAdminTok,
      { username: 'doc_amel', displayName: 'Dr. Meziane', role: 'DOCTOR' },
      'DocMDev#Password1'
    );
    assert.strictEqual(mDocCreate.success, true);

    // Prepare isolated local SQLite on PC2
    assert.strictEqual(database.initDatabase(path.join(mDbDir2, 'mediflow.db')).success, true);
    const mClient2 = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-MDEV-PC2',
      fetch: realHandlerFetch,
    });

    // 12.1 Direct /auth/login before /license/activate MUST be rejected cleanly without Worker /activate or device creation
    const actBeforeDirect = workerActivateCalls.length;
    const directLoginNoAct = await callPublic('/auth/login', {
      licenseKey: multiLicKey,
      username: 'sec_amel',
      password: 'SecMDev#Password1',
      deviceId: 'DEV-MDEV-PC2',
      deviceName: 'MDev-PC2',
    });
    assert.strictEqual(directLoginNoAct.status, 403);
    assert.strictEqual(directLoginNoAct.data.errorCode, 'PENDING_AUTH_MISSING');
    assert.strictEqual(workerActivateCalls.length, actBeforeDirect, 'Direct /auth/login must NEVER call Worker /activate');
    assert.strictEqual(backend.tables.clinic_devices.filter((d) => d.clinic_id === mClinicId).length, 1);

    // 12.2 PC2 enters license -> Worker /activate called ONCE, creates 1 pending auth row, no clinic_devices row
    const mActCount0 = workerActivateCalls.length;
    const mVerCount0 = workerVerifyCalls.length;
    const mPc2Act1 = await mClient2.activateLicense(multiLicKey, 'MDev-PC2');
    assert.strictEqual(mPc2Act1.valid, true);
    assert.strictEqual(mPc2Act1.isExistingClinic, true);
    assert.strictEqual(mPc2Act1.requiresEmployeeLogin, true);
    assert.strictEqual(mPc2Act1.isDeviceRegistered, false);
    assert.strictEqual(workerActivateCalls.length, mActCount0 + 1, 'PC2 activation must call Worker /activate exactly once');
    assert.strictEqual(workerVerifyCalls.length, mVerCount0 + 1);
    assert.strictEqual(
      backend.tables.clinic_pending_device_authorizations.filter((p) => p.clinic_id === mClinicId && p.device_id === 'DEV-MDEV-PC2').length,
      1
    );
    assert.strictEqual(backend.tables.clinic_devices.filter((d) => d.clinic_id === mClinicId).length, 1);
    assert.strictEqual(backend.tables.clinics.filter((c) => c.license_key === multiLicKey).length, 1);

    // 12.3 Repeated click AND concurrent activation attempts on PC2 -> 0 additional Worker /activate calls, still 1 pending row
    const [mPc2Repeat1, mPc2Repeat2] = await Promise.all([
      mClient2.activateLicense(multiLicKey, 'MDev-PC2'),
      mClient2.activateLicense(multiLicKey, 'MDev-PC2'),
    ]);
    assert.strictEqual(mPc2Repeat1.valid, true);
    assert.strictEqual(mPc2Repeat2.valid, true);
    assert.strictEqual(workerActivateCalls.length, mActCount0 + 1, 'Repeated/concurrent activations MUST NOT call Worker /activate again');
    assert.strictEqual(workerVerifyCalls.length, mVerCount0 + 3, 'Repeated activations must verify via Worker /verify');
    assert.strictEqual(
      backend.tables.clinic_pending_device_authorizations.filter((p) => p.clinic_id === mClinicId && p.device_id === 'DEV-MDEV-PC2').length,
      1,
      'Concurrent activations must maintain exactly 1 unique pending auth row'
    );

    // 12.4 PC2 restarts BEFORE employee login -> verifyLicense uses /verify only, preserves requiresEmployeeLogin: true
    const mPc2RestartBeforeLogin = await mClient2.verifyLicense(multiLicKey);
    assert.strictEqual(mPc2RestartBeforeLogin.valid, true);
    assert.strictEqual(mPc2RestartBeforeLogin.isExistingClinic, true);
    assert.strictEqual(mPc2RestartBeforeLogin.requiresEmployeeLogin, true);
    assert.strictEqual(mPc2RestartBeforeLogin.isDeviceRegistered, false);
    assert.strictEqual(workerActivateCalls.length, mActCount0 + 1, 'PC2 pre-login restart verifyLicense must NOT call Worker /activate');

    // 12.5 Wrong employee password fails (401), does NOT register device, and does NOT consume pending authorization
    const mPc2WrongPwd = await mClient2.authorizeDevice({
      licenseKey: multiLicKey,
      username: 'sec_amel',
      password: 'WrongPassword#999',
      deviceName: 'MDev-PC2',
    });
    assert.strictEqual(mPc2WrongPwd.success, false);
    assert.strictEqual(workerActivateCalls.length, mActCount0 + 1);
    assert.strictEqual(backend.tables.clinic_devices.some((d) => d.clinic_id === mClinicId && d.device_id === 'DEV-MDEV-PC2'), false);
    const mPc2PendingAfterWrong = backend.tables.clinic_pending_device_authorizations.find(
      (p) => p.clinic_id === mClinicId && p.device_id === 'DEV-MDEV-PC2'
    );
    assert(mPc2PendingAfterWrong && mPc2PendingAfterWrong.consumed_at === null, 'Failed password retry must NOT consume pending auth');

    // 12.6 Cross-device pending auth rejection: another device cannot reuse PC2 pending auth
    const crossDevLogin = await callPublic('/auth/login', {
      licenseKey: multiLicKey,
      username: 'sec_amel',
      password: 'SecMDev#Password1',
      deviceId: 'DEV-MDEV-STOLEN',
      deviceName: 'Attacker-PC',
    });
    assert.strictEqual(crossDevLogin.status, 403);
    assert.strictEqual(crossDevLogin.data.errorCode, 'PENDING_AUTH_MISSING');

    // 12.7 Expired pending authorization is rejected at /auth/login (403 PENDING_AUTH_EXPIRED), then cleanly refreshed without extra /activate
    mPc2PendingAfterWrong!.expires_at = new Date(Date.now() - 60 * 1000).toISOString();
    const expiredPendingLogin = await callPublic('/auth/login', {
      licenseKey: multiLicKey,
      username: 'sec_amel',
      password: 'SecMDev#Password1',
      deviceId: 'DEV-MDEV-PC2',
      deviceName: 'MDev-PC2',
    });
    assert.strictEqual(expiredPendingLogin.status, 403);
    assert.strictEqual(expiredPendingLogin.data.errorCode, 'PENDING_AUTH_EXPIRED');

    // Re-activating after expiration sees Worker already activated DEV-MDEV-PC2 on /verify -> 0 additional Worker /activate calls!
    const mPc2RefreshAfterExpiry = await mClient2.activateLicense(multiLicKey, 'MDev-PC2');
    assert.strictEqual(mPc2RefreshAfterExpiry.valid, true);
    assert.strictEqual(workerActivateCalls.length, mActCount0 + 1, 'Refreshing expired pending auth when Worker already knows deviceId must NOT call /activate');

    // 12.8 Valid Secretary login on PC2 succeeds with Worker /verify ONLY, atomically consumes pending auth & registers PC2
    const actBeforeSecOk = workerActivateCalls.length;
    const verBeforeSecOk = workerVerifyCalls.length;
    const mPc2LoginOk = await mClient2.authorizeDevice({
      licenseKey: multiLicKey,
      username: 'sec_amel',
      password: 'SecMDev#Password1',
      deviceName: 'MDev-PC2',
    });
    assert.strictEqual(mPc2LoginOk.success, true, `PC2 valid login failed: ${mPc2LoginOk.error}`);
    assert.strictEqual(workerActivateCalls.length, actBeforeSecOk, 'PC2 /auth/login MUST NOT call Worker /activate');
    assert.strictEqual(workerVerifyCalls.length, verBeforeSecOk + 1, 'PC2 /auth/login MUST call Worker /verify once');
    assert.strictEqual(backend.tables.clinic_devices.filter((d) => d.clinic_id === mClinicId).length, 2);
    assert.strictEqual(database.getDatabase().data.patients.length, 1);
    assert.strictEqual(database.getDatabase().data.patients[0].id, 'pat-mdev-1');
    const consumedM2 = backend.tables.clinic_pending_device_authorizations.find(
      (p) => p.clinic_id === mClinicId && p.device_id === 'DEV-MDEV-PC2'
    );
    assert(consumedM2 && consumedM2.consumed_at !== null && consumedM2.consumed_by_member_id === mSecCreate.user.id);

    // 12.9 PC2 restarts AFTER login -> verifyLicense reports isDeviceRegistered: true, requiresEmployeeLogin: false
    const mPc2RestartAfterLogin = await mClient2.verifyLicense(multiLicKey, Date.now());
    assert.strictEqual(mPc2RestartAfterLogin.valid, true);
    assert.strictEqual(mPc2RestartAfterLogin.isDeviceRegistered, true);
    assert.strictEqual(mPc2RestartAfterLogin.requiresEmployeeLogin, false);
    assert.strictEqual(workerActivateCalls.length, actBeforeSecOk);

    // 12.10 PC3 Doctor joins same clinic cleanly (1 /activate during activate, 0 /activate during login), shares PC1+PC2 data
    assert.strictEqual(database.initDatabase(path.join(mDbDir3, 'mediflow.db')).success, true);
    const mClient3 = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-MDEV-PC3',
      fetch: realHandlerFetch,
    });
    const mPc3Act = await mClient3.activateLicense(multiLicKey, 'MDev-PC3');
    assert.strictEqual(mPc3Act.valid, true);
    assert.strictEqual(mPc3Act.isExistingClinic, true);
    assert.strictEqual(mPc3Act.requiresEmployeeLogin, true);
    assert.strictEqual(workerActivateCalls.length, actBeforeSecOk + 1, 'PC3 initial activation calls /activate once');

    const mPc3Login = await mClient3.authorizeDevice({
      licenseKey: multiLicKey,
      username: 'doc_amel',
      password: 'DocMDev#Password1',
      deviceName: 'MDev-PC3',
    });
    assert.strictEqual(mPc3Login.success, true);
    assert.strictEqual(workerActivateCalls.length, actBeforeSecOk + 1, 'PC3 /auth/login must NOT call /activate a second time');
    assert.strictEqual(backend.tables.clinic_devices.filter((d) => d.clinic_id === mClinicId).length, 3);
    assert.strictEqual(backend.tables.clinics.filter((c) => c.license_key === multiLicKey).length, 1);
    assert.strictEqual(database.getDatabase().data.patients[0].id, 'pat-mdev-1');

    // 12.11 Device limit reached (4th PC when maxDevices=3) & device revocation preservation
    const mPc4Over = await callPublic('/license/activate', {
      licenseKey: multiLicKey,
      deviceId: 'DEV-MDEV-PC4-LIMIT',
      deviceName: 'PC-4',
    });
    assert.strictEqual(mPc4Over.data.valid, false);
    assert.strictEqual(mPc4Over.data.isDeviceLimitReached, true);
    assert.strictEqual(mPc4Over.data.maxDevices, 3);
    assert.strictEqual(mPc4Over.data.activeDevices, 3);

    // 12.12 Already-activated-on-Worker recovery: if Worker /verify returns valid for DEV-MDEV-PREACT (e.g. crash before DB persist),
    // /license/activate skips /activate and issues pending auth directly
    workerBehavior = { mode: 'valid', licenseType: 'multi-device', status: 'active', expiresAt: '2099-12-31T23:59:59Z', maxDevices: 5 };
    activatedDevicesByLicense.get(multiLicKey)?.add('DEV-MDEV-PREACT');
    const actBeforePreact = workerActivateCalls.length;
    const preActRes = await callPublic('/license/activate', {
      licenseKey: multiLicKey,
      deviceId: 'DEV-MDEV-PREACT',
      deviceName: 'PC-Recovery',
    });
    assert.strictEqual(preActRes.status, 200);
    assert.strictEqual(preActRes.data.valid, true);
    assert.strictEqual(preActRes.data.requiresEmployeeLogin, true);
    assert.strictEqual(workerActivateCalls.length, actBeforePreact, 'Worker already-activated /verify result must skip /activate');

    const revM2 = await mClient1.revokeDevice(mAdminTok, 'DEV-MDEV-PC2');
    assert.strictEqual(revM2.success, true);
    const revM2Act = await mClient2.activateLicense(multiLicKey, 'MDev-PC2');
    assert.strictEqual(revM2Act.valid, false);
    assert.strictEqual(revM2Act.isRevoked, true);

    console.log('   ✔ PASS [12/13] Multi-device PC2/PC3 activation idempotency, pending auth enforcement & atomic consumption verified');

    // =========================================================================
    // [13] Canonical Employee Lifecycle, Concurrency Locks, Session Revocation
    //      & Retryable Auth Deletion Guarantees
    // =========================================================================
    const lifecycleSql = fs.readFileSync(
      path.join(rootDir, 'supabase/migrations/202611230001_canonical_employee_lifecycle.sql'),
      'utf8'
    );
    assert(lifecycleSql.includes('uq_clinic_members_clinic_lower_username'));
    assert(lifecycleSql.includes('chk_clinic_members_pending_deletion_inactive'));
    assert(lifecycleSql.includes('CREATE OR REPLACE FUNCTION public.create_clinic_member_tx'));
    assert(lifecycleSql.includes('CREATE OR REPLACE FUNCTION public.toggle_clinic_member_active_tx'));
    assert(lifecycleSql.includes('CREATE OR REPLACE FUNCTION public.begin_clinic_member_deletion_tx'));
    assert(lifecycleSql.includes('CREATE OR REPLACE FUNCTION public.finalize_clinic_member_deletion_tx'));
    assert(lifecycleSql.includes('CREATE OR REPLACE FUNCTION public.record_clinic_member_deletion_error_tx'));
    assert(lifecycleSql.includes('CREATE OR REPLACE FUNCTION public.update_clinic_member_password_state_tx'));
    assert(lifecycleSql.includes('m.pending_deletion = false'));
    assert(lifecycleSql.includes('FOR UPDATE'));
    assert(
      lifecycleSql.includes('REVOKE ALL ON FUNCTION public.create_clinic_member_tx') &&
        lifecycleSql.includes('GRANT EXECUTE ON FUNCTION public.create_clinic_member_tx')
    );
    assert(
      lifecycleSql.includes('REVOKE ALL ON FUNCTION public.toggle_clinic_member_active_tx') &&
        lifecycleSql.includes('GRANT EXECUTE ON FUNCTION public.toggle_clinic_member_active_tx')
    );
    assert(
      lifecycleSql.includes('REVOKE ALL ON FUNCTION public.begin_clinic_member_deletion_tx') &&
        lifecycleSql.includes('GRANT EXECUTE ON FUNCTION public.begin_clinic_member_deletion_tx')
    );
    assert(
      lifecycleSql.includes('REVOKE ALL ON FUNCTION public.finalize_clinic_member_deletion_tx') &&
        lifecycleSql.includes('GRANT EXECUTE ON FUNCTION public.finalize_clinic_member_deletion_tx')
    );
    assert(
      lifecycleSql.includes('REVOKE ALL ON FUNCTION public.record_clinic_member_deletion_error_tx') &&
        lifecycleSql.includes('GRANT EXECUTE ON FUNCTION public.record_clinic_member_deletion_error_tx')
    );
    assert(
      lifecycleSql.includes('REVOKE ALL ON FUNCTION public.update_clinic_member_password_state_tx') &&
        lifecycleSql.includes('GRANT EXECUTE ON FUNCTION public.update_clinic_member_password_state_tx')
    );
    assert(lifecycleSql.includes('CREATE OR REPLACE FUNCTION public.build_clinic_users_projection'));
    assert(lifecycleSql.includes('CREATE OR REPLACE FUNCTION public.current_clinic_id') && lifecycleSql.includes('session_revoked_at'));
    assert(lifecycleSql.includes('CREATE OR REPLACE FUNCTION public.current_member_id') && lifecycleSql.includes('to_timestamp'));
    assert(lifecycleSql.includes('CREATE OR REPLACE FUNCTION public.current_member_role'));
    assert(lifecycleSql.includes('CREATE OR REPLACE FUNCTION public.is_active_clinic_member'));
    assert(lifecycleSql.includes('CREATE OR REPLACE FUNCTION public.is_clinic_admin'));
    assert(lifecycleSql.includes("'-' || '{authUserId,auth_user_id") || lifecycleSql.includes("'authUserId'"));
    assert(lifecycleSql.includes("'internal_auth_email'") && lifecycleSql.includes("'legacy_password_hash'"));
    assert(lifecycleSql.includes("v_tbl = 'users'") && lifecycleSql.includes('v_merged, \'{users}\''));

    const lcLicKey = 'MFDZ-LIFECYCLE-2026';
    workerBehavior = {
      mode: 'valid',
      licenseType: 'multi-device',
      status: 'active',
      expiresAt: '2099-12-31T23:59:59Z',
      maxDevices: 10,
    };
    const lcDbDir1 = path.join(tmpBase, 'lc-pc1');
    fs.mkdirSync(lcDbDir1, { recursive: true });
    assert.strictEqual(database.initDatabase(path.join(lcDbDir1, 'mediflow.db')).success, true);

    const lcAdminClient = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-LC-PC1',
      fetch: realHandlerFetch,
    });
    const lcAct1 = await lcAdminClient.activateLicense(lcLicKey, 'LC-Admin-PC');
    assert.strictEqual(lcAct1.valid, true);
    const lcSetup = await lcAdminClient.setupInitialClinic({
      licenseKey: lcLicKey,
      clinic: { clinicName: 'Clinique El-Chifa', doctorName: 'Dr. Mansour', specialty: 'Pédiatrie' },
      admin: { username: 'owner_admin', password: 'OwnerStrongPassword#1', displayName: 'Dr. Mansour' },
      databaseData: {
        settings: { clinicName: 'Clinique El-Chifa', customFlag: 'keep-me' },
        patients: [{ id: 'pat-lc-1', firstName: 'Rania', lastName: 'B.', updatedAt: '2026-11-23T08:00:00Z' }],
        consultations: [{ id: 'con-lc-1', patientId: 'pat-lc-1', updatedAt: '2026-11-23T08:00:00Z' }],
      },
    });
    assert.strictEqual(lcSetup.success, true);
    const lcClinicId = lcSetup.clinic.id;
    const lcAdminTok = lcSetup.sessionToken;
    const lcOwnerId = lcSetup.user.id;

    // 13.1 Create employee via canonical clinic_members + atomic RPC preserving unrelated clinic_data
    const aliRes = await callApi(
      '/users/create',
      'POST',
      {
        user: { username: 'Ali', displayName: 'Ali Secrétaire', role: 'SECRETARY' },
        password: 'AliStrongPassword#1',
      },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    assert.strictEqual(aliRes.status, 200);
    assert.strictEqual(aliRes.data.success, true);
    assert.strictEqual(aliRes.data.user.username, 'ali');
    const aliId = aliRes.data.user.id;

    const lcDataAfterCreate = backend.tables.clinic_data.find((d) => d.clinic_id === lcClinicId)!;
    assert.strictEqual(lcDataAfterCreate.database_data.settings.customFlag, 'keep-me', 'Unrelated settings preserved');
    assert.strictEqual(lcDataAfterCreate.database_data.patients.length, 1, 'Unrelated patients preserved');
    assert.strictEqual(lcDataAfterCreate.database_data.consultations.length, 1, 'Unrelated consultations preserved');

    // 13.2 Case-insensitive duplicate username rejected cleanly + zero orphaned Auth users
    const authCountBeforeDup = backend.authUsersById.size;
    const dupCaseRes = await callApi(
      '/users/create',
      'POST',
      {
        user: { username: 'aLi', displayName: 'Fake Ali', role: 'DOCTOR' },
        password: 'DupStrongPassword#1',
      },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    assert.strictEqual(dupCaseRes.status, 409);
    assert.strictEqual(dupCaseRes.data.success, false);
    assert.strictEqual(backend.authUsersById.size, authCountBeforeDup, 'Duplicate check must leave 0 orphan Auth users');

    // 13.3 Failed create_clinic_member_tx rolls back Auth user AND reports cleanup failure loudly
    backend.setInjectCreateMemberTxError(true);
    const txFailCleanRes = await callApi(
      '/users/create',
      'POST',
      {
        user: { username: 'temp_rollback', displayName: 'Temp Rollback', role: 'DOCTOR' },
        password: 'TempStrongPassword#1',
      },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    assert.strictEqual(txFailCleanRes.status, 500);
    assert.strictEqual(txFailCleanRes.data.success, false);
    assert.strictEqual(backend.authUsersById.size, authCountBeforeDup, 'TX failure must delete newly created Auth user');

    backend.setInjectAuthDeleteUserError(true);
    const txFailCleanupErrRes = await callApi(
      '/users/create',
      'POST',
      {
        user: { username: 'temp_cleanup_fail', displayName: 'Temp Fail', role: 'DOCTOR' },
        password: 'TempStrongPassword#1',
      },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    backend.setInjectAuthDeleteUserError(false);
    backend.setInjectCreateMemberTxError(false);
    assert.strictEqual(txFailCleanupErrRes.status, 500);
    assert.strictEqual(txFailCleanupErrRes.data.authCleanupFailed, true, 'Cleanup error must be reported, never swallowed');
    // Clean up leaked auth user from simulated cleanup failure
    for (const [aid, aRec] of backend.authUsersById.entries()) {
      if (aRec.user_metadata?.username === 'temp_cleanup_fail') {
        await backend.client.auth.admin.deleteUser(aid);
      }
    }

    // Authorize Ali on DEV-LC-PC2
    const aliAct = await callPublic('/license/activate', {
      licenseKey: lcLicKey,
      deviceId: 'DEV-LC-PC2',
      deviceName: 'PC-Ali',
    });
    assert.strictEqual(aliAct.status, 200);
    const aliLogin1 = await callPublic('/auth/login', {
      licenseKey: lcLicKey,
      username: 'ali',
      password: 'AliStrongPassword#1',
      deviceId: 'DEV-LC-PC2',
      deviceName: 'PC-Ali',
    });
    assert.strictEqual(aliLogin1.status, 200);
    const aliOldToken = aliLogin1.data.token;

    // 13.4 Stale/tampered clinic_data.users projection CANNOT escalate permissions
    const projBeforeTamper = structuredClone(lcDataAfterCreate.database_data.users);
    lcDataAfterCreate.database_data.users = lcDataAfterCreate.database_data.users.map((u: any) =>
      u.id === aliId ? { ...u, role: 'ADMIN', isActive: true } : u
    );
    const tamperedCreateAttempt = await callApi(
      '/users/create',
      'POST',
      { user: { username: 'hacker', displayName: 'Hacker', role: 'ADMIN' }, password: 'HackerPassword#1' },
      aliOldToken,
      'DEV-LC-PC2'
    );
    assert.strictEqual(tamperedCreateAttempt.status, 403, 'clinic_members role must override tampered clinic_data.users');
    lcDataAfterCreate.database_data.users = projBeforeTamper;

    // 13.5 Owner cannot be deleted or deactivated
    const deactOwner = await callApi('/users/toggle-active', 'POST', { userId: lcOwnerId, isActive: false }, lcAdminTok, 'DEV-LC-PC1');
    assert.strictEqual(deactOwner.status, 400);
    const delOwner = await callApi('/users/delete', 'POST', { userId: lcOwnerId }, lcAdminTok, 'DEV-LC-PC1');
    assert.strictEqual(delOwner.status, 400);

    // 13.6 Create two co-admins and test last-active-admin + concurrent Promise.all lock serialization
    const coAdmin1 = await callApi(
      '/users/create',
      'POST',
      { user: { username: 'admin2', displayName: 'Admin Deux', role: 'ADMIN' }, password: 'Admin2Password#1' },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    assert.strictEqual(coAdmin1.status, 200);
    const coAdmin1Id = coAdmin1.data.user.id;

    // Simulate an isolated 2-non-owner-admin clinic scenario by temporarily clearing owner_admin_user_id on a second clinic
    const concLicKey = 'MFDZ-CONC-2026';
    const concClinicId = 'cln-conc-1';
    const concAdmAId = 'usr-conc-a';
    const concAdmBId = 'usr-conc-b';
    const concAuthA = await backend.client.auth.admin.createUser({
      email: `${concAdmAId}@auth.mediflow.invalid`,
      password: 'ConcStrongPassword#1',
      user_metadata: { clinic_id: concClinicId, member_id: concAdmAId },
    });
    const concAuthB = await backend.client.auth.admin.createUser({
      email: `${concAdmBId}@auth.mediflow.invalid`,
      password: 'ConcStrongPassword#2',
      user_metadata: { clinic_id: concClinicId, member_id: concAdmBId },
    });
    backend.tables.clinics.push({
      id: concClinicId,
      license_key: concLicKey,
      clinic_name: 'Clinique Concurrency',
      doctor_name: 'Dr. Conc',
      specialty: 'Générale',
      owner_admin_user_id: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    backend.tables.clinic_members.push(
      {
        id: concAdmAId,
        clinic_id: concClinicId,
        auth_user_id: concAuthA.data.user.id,
        internal_auth_email: concAuthA.data.user.email,
        username: 'adm_a',
        display_name: 'Adm A',
        role: 'ADMIN',
        is_active: true,
        pending_deletion: false,
      },
      {
        id: concAdmBId,
        clinic_id: concClinicId,
        auth_user_id: concAuthB.data.user.id,
        internal_auth_email: concAuthB.data.user.email,
        username: 'adm_b',
        display_name: 'Adm B',
        role: 'ADMIN',
        is_active: true,
        pending_deletion: false,
      }
    );
    backend.tables.clinic_devices.push(
      { id: 'dev-conc-a', clinic_id: concClinicId, device_id: 'DEV-CONC-A', member_id: concAdmAId, status: 'active' },
      { id: 'dev-conc-b', clinic_id: concClinicId, device_id: 'DEV-CONC-B', member_id: concAdmBId, status: 'active' }
    );
    activatedDevicesByLicense.set(concLicKey, new Set(['DEV-CONC-A', 'DEV-CONC-B']));
    backend.tables.clinic_data.push({
      clinic_id: concClinicId,
      database_data: { users: [], patients: [] },
      version: 1,
    });
    const [concSignA, concSignB] = await Promise.all([
      backend.client.auth.signInWithPassword({ email: concAuthA.data.user.email, password: 'ConcStrongPassword#1' }),
      backend.client.auth.signInWithPassword({ email: concAuthB.data.user.email, password: 'ConcStrongPassword#2' }),
    ]);
    const concTokA = concSignA.data.session.access_token;
    const concTokB = concSignB.data.session.access_token;
    const sidConcA = JSON.parse(Buffer.from(concTokA.split('.')[1], 'base64url').toString()).session_id;
    const sidConcB = JSON.parse(Buffer.from(concTokB.split('.')[1], 'base64url').toString()).session_id;
    await backend.client.rpc('register_clinic_member_session_tx', {
      p_session_id: sidConcA,
      p_auth_user_id: concAuthA.data.user.id,
      p_clinic_id: concClinicId,
      p_member_id: concAdmAId,
      p_device_id: 'DEV-CONC-A',
    });
    await backend.client.rpc('register_clinic_member_session_tx', {
      p_session_id: sidConcB,
      p_auth_user_id: concAuthB.data.user.id,
      p_clinic_id: concClinicId,
      p_member_id: concAdmBId,
      p_device_id: 'DEV-CONC-B',
    });

    const [raceRes1, raceRes2] = await Promise.all([
      callApi('/users/toggle-active', 'POST', { userId: concAdmBId, isActive: false }, concTokA, 'DEV-CONC-A'),
      callApi('/users/delete', 'POST', { userId: concAdmAId }, concTokB, 'DEV-CONC-B'),
    ]);
    assert.strictEqual(raceRes1.status, 200);
    assert.strictEqual(raceRes2.status, 403, 'Concurrent request by just-deactivated admin must be blocked inside DB TX lock');
    assert.strictEqual(
      backend.tables.clinic_members.filter(
        (m) => m.clinic_id === concClinicId && m.role === 'ADMIN' && m.is_active === true && !m.pending_deletion
      ).length,
      1,
      'Clinic must ALWAYS retain at least 1 active ADMIN after concurrent cross-admin race'
    );

    // Reactivate concAdmB, then race concTokA deleting concAdmB vs deactivating concAdmA (tests exact last-admin 400 guard under lock)
    await callApi('/users/toggle-active', 'POST', { userId: concAdmBId, isActive: true }, concTokA, 'DEV-CONC-A');
    const [lastRace1, lastRace2] = await Promise.all([
      callApi('/users/delete', 'POST', { userId: concAdmBId }, concTokA, 'DEV-CONC-A'),
      callApi('/users/toggle-active', 'POST', { userId: concAdmAId, isActive: false }, concTokA, 'DEV-CONC-A'),
    ]);
    assert.deepStrictEqual([lastRace1.status, lastRace2.status], [200, 400], 'Second concurrent removal/deactivation hits last-admin 400 guard');
    const remainingConcAdmins = backend.tables.clinic_members.filter(
      (m) => m.clinic_id === concClinicId && m.role === 'ADMIN' && m.is_active === true && !m.pending_deletion
    );
    assert.strictEqual(remainingConcAdmins.length, 1, 'Clinic must ALWAYS retain at least 1 active ADMIN after concurrent requests');

    // Also delete coAdmin1 cleanly after testing owner+coAdmin
    const delCoAdmin1 = await callApi('/users/delete', 'POST', { userId: coAdmin1Id }, lcAdminTok, 'DEV-LC-PC1');
    assert.strictEqual(delCoAdmin1.status, 200);

    // 13.7 Session revocation on deactivation, cleared device binding & non-resurrection across reactivation
    backend.setInjectUpdateUserMetaError(true);
    const deactRevokeFail = await callApi(
      '/users/toggle-active',
      'POST',
      { userId: aliId, isActive: false },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    backend.setInjectUpdateUserMetaError(false);
    assert.strictEqual(deactRevokeFail.status, 500);
    assert.strictEqual(deactRevokeFail.data.success, false);
    assert.strictEqual(deactRevokeFail.data.sessionRevocationFailed, true, 'Session revocation failure must fail loudly');

    // Reactivate -> deactivate cleanly -> verify device binding cleared, old token rejected -> reactivate -> verify old token STILL rejected!
    await callApi('/users/toggle-active', 'POST', { userId: aliId, isActive: true }, lcAdminTok, 'DEV-LC-PC1');
    const deactAliClean = await callApi('/users/toggle-active', 'POST', { userId: aliId, isActive: false }, lcAdminTok, 'DEV-LC-PC1');
    assert.strictEqual(deactAliClean.status, 200);

    const aliDeviceAfterDeact = backend.tables.clinic_devices.find(
      (d) => d.clinic_id === lcClinicId && d.device_id === 'DEV-LC-PC2'
    );
    assert.strictEqual(
      aliDeviceAfterDeact?.member_id,
      null,
      'Deactivation must clear clinic_devices.member_id binding for the deactivated employee'
    );

    const aliOldWhileDeactivated = await callApi('/data', 'GET', null, aliOldToken, 'DEV-LC-PC2');
    assert(
      [401, 403].includes(aliOldWhileDeactivated.status),
      `Old token must fail while deactivated (got ${aliOldWhileDeactivated.status})`
    );

    const reactAli = await callApi('/users/toggle-active', 'POST', { userId: aliId, isActive: true }, lcAdminTok, 'DEV-LC-PC1');
    assert.strictEqual(reactAli.status, 200);

    const aliDeviceAfterReactBeforeLogin = backend.tables.clinic_devices.find(
      (d) => d.clinic_id === lcClinicId && d.device_id === 'DEV-LC-PC2'
    );
    assert.strictEqual(
      aliDeviceAfterReactBeforeLogin?.member_id,
      null,
      'Reactivation alone must not restore device binding before a fresh login'
    );

    const aliOldAfterReactivate = await callApi('/data', 'GET', null, aliOldToken, 'DEV-LC-PC2');
    assert.strictEqual(
      aliOldAfterReactivate.status,
      403,
      'CRITICAL: Pre-deactivation JWT must NEVER work again after account reactivation'
    );

    const aliFreshLogin = await callPublic('/auth/login', {
      licenseKey: lcLicKey,
      username: 'ali',
      password: 'AliStrongPassword#1',
      deviceId: 'DEV-LC-PC2',
      deviceName: 'PC-Ali',
    });
    assert.strictEqual(aliFreshLogin.status, 200);
    const aliFreshToken = aliFreshLogin.data.token;
    assert.strictEqual((await callApi('/data', 'GET', null, aliFreshToken, 'DEV-LC-PC2')).status, 200);
    assert.strictEqual(
      backend.tables.clinic_devices.find((d) => d.clinic_id === lcClinicId && d.device_id === 'DEV-LC-PC2')?.member_id,
      aliId,
      'Fresh login after reactivation must re-bind clinic_devices.member_id'
    );

    // 13.7b Canonical employee projection & sync hardening:
    //   - Ordinary /data/sync cannot create phantom employees
    //   - Ordinary /data/sync omitting employees cannot delete real employees
    //   - Ordinary /data/sync cannot push users tombstones
    //   - /records/delete cannot delete users
    //   - Sanitization strips authUserId, auth_user_id, internal_auth_email, internalAuthEmail, legacy hashes, etc.
    const adminMemberCountBeforeSync = backend.tables.clinic_members.filter((m) => m.clinic_id === lcClinicId).length;
    const phantomSyncRes = await callApi(
      '/data/sync',
      'POST',
      {
        databaseData: {
          patients: [
            { id: 'pat-lc-2', firstName: 'Sami', lastName: 'K.', updatedAt: '2026-11-23T09:00:00Z' },
          ],
          settings: { clinicName: 'Clinique El-Chifa', customFlag: 'keep-me', extraSyncedFlag: 'synced-ok' },
          users: [
            {
              id: 'usr-phantom-1',
              username: 'phantom_admin',
              displayName: 'Phantom Admin',
              role: 'ADMIN',
              isActive: true,
              updatedAt: '2026-11-23T09:00:00Z',
            },
          ],
        },
      },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    assert.strictEqual(phantomSyncRes.status, 200);
    assert.strictEqual(
      backend.tables.clinic_members.filter((m) => m.clinic_id === lcClinicId).length,
      adminMemberCountBeforeSync,
      'Ordinary sync must NEVER create clinic_members rows from incomingDb.users'
    );
    const syncedUsersProj = phantomSyncRes.data.data.users || [];
    assert(
      !syncedUsersProj.some((u: any) => u.id === 'usr-phantom-1' || u.username === 'phantom_admin'),
      'Ordinary sync must NEVER inject phantom users into clinic_data.database_data.users'
    );
    assert(
      syncedUsersProj.some((u: any) => u.id === lcOwnerId) && syncedUsersProj.some((u: any) => u.id === aliId),
      'Omitting real employees in incomingDb.users must NEVER delete them from canonical users projection'
    );
    assert(
      (phantomSyncRes.data.data.patients || []).some((p: any) => p.id === 'pat-lc-2'),
      'Ordinary sync must still merge legitimate non-users clinic_data records'
    );
    assert.strictEqual(
      phantomSyncRes.data.data.settings?.extraSyncedFlag,
      'synced-ok',
      'Ordinary sync must still preserve and update settings cleanly'
    );

    const adminTombUser = await callApi(
      '/data/sync',
      'POST',
      {
        databaseData: {},
        deletedRecords: [{ tableName: 'users', recordId: aliId }],
      },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    assert.strictEqual(adminTombUser.status, 400, '/data/sync must reject users tombstones even for ADMIN');

    const adminRecDelUser = await callApi(
      '/records/delete',
      'POST',
      { tableName: 'users', recordId: aliId },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    assert.strictEqual(adminRecDelUser.status, 400, '/records/delete must reject users deletions even for ADMIN');

    // Sanitization check across all new sensitive field names
    const unsanitizedObj = {
      id: 'usr-san-1',
      username: 'san_user',
      role: 'DOCTOR',
      isActive: true,
      authUserId: 'auth-secret-uuid',
      auth_user_id: 'auth-secret-uuid',
      internal_auth_email: 'san@auth.mediflow.invalid',
      internalAuthEmail: 'san@auth.mediflow.invalid',
      legacy_password_hash: 'deadbeef',
      legacy_password_salt: 'cafebabe',
      passwordHash: 'deadbeef',
      session_devices: { s1: 'd1' },
      sessions_invalidated_at: '2026-11-23T00:00:00Z',
      session_revoked_at: '2026-11-23T00:00:00Z',
      pending_deletion: true,
      token: 'jwt-secret',
    };
    const sanitizedOut = stripSensitiveUserObject(unsanitizedObj);
    for (const forbiddenKey of [
      'authUserId',
      'auth_user_id',
      'internal_auth_email',
      'internalAuthEmail',
      'legacy_password_hash',
      'legacy_password_salt',
      'passwordHash',
      'session_devices',
      'sessions_invalidated_at',
      'session_revoked_at',
      'pending_deletion',
      'token',
    ]) {
      assert.strictEqual(
        Object.prototype.hasOwnProperty.call(sanitizedOut, forbiddenKey),
        false,
        `stripSensitiveUserObject must strip ${forbiddenKey}`
      );
    }
    const getDataAfterPoison = await callApi('/data', 'GET', null, lcAdminTok, 'DEV-LC-PC1');
    assert.strictEqual(getDataAfterPoison.status, 200);
    for (const projectedUser of getDataAfterPoison.data.data.users || []) {
      assert.strictEqual(projectedUser.authUserId, undefined);
      assert.strictEqual(projectedUser.auth_user_id, undefined);
      assert.strictEqual(projectedUser.internal_auth_email, undefined);
      assert.strictEqual(projectedUser.internalAuthEmail, undefined);
      assert.strictEqual(projectedUser.legacy_password_hash, undefined);
      assert.strictEqual(projectedUser.legacy_password_salt, undefined);
    }

    // 13.8 Admin password reset invalidates active employee session loudly & requires password change
    backend.setInjectUpdateUserMetaError(true);
    const resetMetaFail = await callApi(
      '/users/admin-reset-password',
      'POST',
      { userId: aliId, adminPassword: 'OwnerStrongPassword#1' },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    backend.setInjectUpdateUserMetaError(false);
    assert.strictEqual(resetMetaFail.status, 500);
    assert.strictEqual(resetMetaFail.data.sessionRevocationFailed, true);

    const resetOk = await callApi(
      '/users/admin-reset-password',
      'POST',
      { userId: aliId, adminPassword: 'OwnerStrongPassword#1' },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    assert.strictEqual(resetOk.status, 200);
    assert(resetOk.data.temporaryPassword);

    const aliAfterAdminReset = await callApi('/data', 'GET', null, aliFreshToken, 'DEV-LC-PC2');
    assert.strictEqual(aliAfterAdminReset.status, 403, 'Admin password reset must immediately invalidate existing employee JWT');

    // Cross-clinic isolation & Secretary RBAC negative check
    const crossClinicDel = await callApi('/users/delete', 'POST', { userId: concAdmAId }, lcAdminTok, 'DEV-LC-PC1');
    assert.strictEqual(crossClinicDel.status, 404, 'Admin of clinic A cannot delete member of clinic B');

    const secTryCreate = await callApi(
      '/users/create',
      'POST',
      { user: { username: 'sec_try', displayName: 'Sec', role: 'DOCTOR' }, password: 'StrongPassword#123' },
      secToken2b,
      'DEV-PC2B-SEC'
    );
    assert.strictEqual(secTryCreate.status, 403);

    // Log out test: fail loudly if signOut fails, and revoke session cleanly when it succeeds
    backend.setInjectLogoutRevokeError(true);
    const logoutFailRes = await callApi('/logout', 'POST', {}, aliFreshToken, 'DEV-LC-PC2');
    assert.strictEqual(logoutFailRes.status, 403, 'Already-invalidated token rejected before logout');
    const concLogoutFail = await callApi('/logout', 'POST', {}, concTokA, 'DEV-CONC-A');
    backend.setInjectLogoutRevokeError(false);
    assert.strictEqual(concLogoutFail.status, 500, '/logout must fail loudly when token revocation fails');
    const concReLogin = await callPublic('/auth/login', {
      licenseKey: concLicKey,
      username: 'adm_a',
      password: 'ConcStrongPassword#1',
      deviceId: 'DEV-CONC-A',
      deviceName: 'PC-Conc-A',
    });
    assert.strictEqual(concReLogin.status, 200);
    const concTokA2 = concReLogin.data.token;
    const concLogoutOk = await callApi('/logout', 'POST', {}, concTokA2, 'DEV-CONC-A');
    assert.strictEqual(concLogoutOk.status, 200);
    const loggedOutGetRes = await callApi('/data', 'GET', null, concTokA2, 'DEV-CONC-A');
    assert([401, 403].includes(loggedOutGetRes.status), `Logged-out JWT must be rejected (got ${loggedOutGetRes.status})`);

    // 13.9 Deletion Auth-failure retryable state & clean idempotent retry + /records/delete routing
    // Log Ali back in first to verify immediate session blocking on pending deletion
    const aliResetLogin = await callPublic('/auth/login', {
      licenseKey: lcLicKey,
      username: 'ali',
      password: resetOk.data.temporaryPassword,
      deviceId: 'DEV-LC-PC2',
      deviceName: 'PC-Ali',
    });
    assert.strictEqual(aliResetLogin.status, 200);
    const aliTempTok = aliResetLogin.data.token;
    const aliForcedChange = await callPublic(
      '/auth/forced-password-change',
      { newPassword: 'AliNewStrongPassword#2', temporaryToken: aliTempTok },
      { 'X-Device-Id': 'DEV-LC-PC2' }
    );
    assert.strictEqual(aliForcedChange.status, 200);
    const aliActiveTok = aliForcedChange.data.token;

    // Inject Auth deleteUser failure
    backend.setInjectAuthDeleteUserError(true);
    const partialDelRes = await callApi('/users/delete', 'POST', { userId: aliId }, lcAdminTok, 'DEV-LC-PC1');
    backend.setInjectAuthDeleteUserError(false);
    assert.strictEqual(partialDelRes.status, 500);
    assert.strictEqual(partialDelRes.data.success, false);
    assert.strictEqual(partialDelRes.data.retryable, true);
    assert.strictEqual(partialDelRes.data.pendingDeletion, true);

    const pendingMemberRow = backend.tables.clinic_members.find((m) => m.id === aliId);
    assert(pendingMemberRow, 'Pending deletion row must remain until Auth user is deleted');
    assert.strictEqual(pendingMemberRow.is_active, false);
    assert.strictEqual(pendingMemberRow.pending_deletion, true);
    assert(typeof pendingMemberRow.deletion_last_error === 'string' && pendingMemberRow.deletion_last_error.length > 0);
    assert(!lcDataAfterCreate.database_data.users.some((u: any) => u.id === aliId), 'Deleted user removed from users projection immediately');

    // Verify deleted/pending account session and login are immediately rejected
    const aliPendingGet = await callApi('/data', 'GET', null, aliActiveTok, 'DEV-LC-PC2');
    assert([401, 403].includes(aliPendingGet.status), `Pending deletion session must fail (got ${aliPendingGet.status})`);
    const loginWhilePending = await callPublic('/auth/login', {
      licenseKey: lcLicKey,
      username: 'ali',
      password: 'AliNewStrongPassword#2',
      deviceId: 'DEV-LC-PC2',
      deviceName: 'PC-Ali',
    });
    assert([401, 403].includes(loginWhilePending.status), `Pending deletion login must fail (got ${loginWhilePending.status})`);

    // Verify /records/delete (tableName: 'users') is strictly rejected, then retry deletion via /users/delete -> completes cleanly!
    const retryViaRecordsDel = await callApi(
      '/records/delete',
      'POST',
      { tableName: 'users', recordId: aliId },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    assert.strictEqual(retryViaRecordsDel.status, 400, '/records/delete must refuse generic employee deletion');

    const retryDelRes = await callApi(
      '/users/delete',
      'POST',
      { userId: aliId },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    assert.strictEqual(retryDelRes.status, 200);
    assert.strictEqual(retryDelRes.data.success, true);
    assert(!backend.tables.clinic_members.some((m) => m.id === aliId), 'clinic_members row finalized and removed on retry');
    assert(!backend.authUsersById.has(pendingMemberRow.auth_user_id), 'Supabase Auth user deleted on retry');
    assert.strictEqual(lcDataAfterCreate.database_data.settings.customFlag, 'keep-me', 'Deletion preserves clinic_data settings');
    assert.strictEqual(lcDataAfterCreate.database_data.patients.length, 2, 'Deletion preserves clinic_data patients');

    // Sync down to local SQLite and confirm deleted user is purged cleanly
    const lcSyncAfterDel = await lcAdminClient.syncDown(lcAdminTok);
    assert.strictEqual(lcSyncAfterDel.success, true);
    assert(!database.getDatabase().data.users.some((u: any) => u.id === aliId), 'Local SQLite must purge deleted user');

    console.log('   ✔ PASS [13/14] Canonical employee lifecycle, concurrency locks, session revocation & retryable deletion verified');

    // =========================================================================
    // [14] Server-Side Session Registry Immunity & PC2 Multi-PC Auth/Verify Edge Cases
    // =========================================================================
    const sessMigSql = fs.readFileSync(
      path.join(rootDir, 'supabase/migrations/202611240001_clinic_member_sessions.sql'),
      'utf8'
    );
    assert(sessMigSql.includes('CREATE TABLE IF NOT EXISTS public.clinic_member_sessions'));
    assert(sessMigSql.includes('REVOKE ALL ON TABLE public.clinic_member_sessions FROM PUBLIC, anon, authenticated'));
    assert(sessMigSql.includes('register_clinic_member_session_tx'));
    assert(sessMigSql.includes('revoke_clinic_member_session_by_id_tx'));
    assert(sessMigSql.includes('revoke_clinic_member_sessions_for_member_tx'));
    assert(sessMigSql.includes('revoke_clinic_device_and_sessions_tx'));

    // 14.1 Create employee and verify user_metadata NEVER stores authorization fields & cannot forge session/device binding
    const sec14Res = await callApi(
      '/users/create',
      'POST',
      { user: { username: 'sec_sess14', displayName: 'Sec Sess 14', role: 'SECRETARY' }, password: 'Sess14Password#1' },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    assert.strictEqual(sec14Res.status, 200);
    const sec14Id = sec14Res.data.user.id;
    const sec14Member = backend.tables.clinic_members.find((m) => m.id === sec14Id)!;
    const sec14AuthUser = backend.authUsersById.get(sec14Member.auth_user_id)!;
    assert.strictEqual(sec14AuthUser.user_metadata.session_devices, undefined);
    assert.strictEqual(sec14AuthUser.user_metadata.sessions_invalidated_at, undefined);
    assert.strictEqual(sec14AuthUser.user_metadata.bound_device_id, undefined);

    // Log sec_sess14 in on PC-SESS-A and PC-SESS-B
    await callPublic('/license/activate', { licenseKey: lcLicKey, deviceId: 'DEV-SESS-A', deviceName: 'PC-Sess-A' });
    const s14LoginA = await callPublic('/auth/login', {
      licenseKey: lcLicKey,
      username: 'sec_sess14',
      password: 'Sess14Password#1',
      deviceId: 'DEV-SESS-A',
      deviceName: 'PC-Sess-A',
    });
    assert.strictEqual(s14LoginA.status, 200);
    const tokS14A = s14LoginA.data.token;
    const sidS14A = JSON.parse(Buffer.from(tokS14A.split('.')[1], 'base64url').toString()).session_id;

    await callPublic('/license/activate', { licenseKey: lcLicKey, deviceId: 'DEV-SESS-B', deviceName: 'PC-Sess-B' });
    const s14LoginB = await callPublic('/auth/login', {
      licenseKey: lcLicKey,
      username: 'sec_sess14',
      password: 'Sess14Password#1',
      deviceId: 'DEV-SESS-B',
      deviceName: 'PC-Sess-B',
    });
    assert.strictEqual(s14LoginB.status, 200);
    const tokS14B = s14LoginB.data.token;
    const sidS14B = JSON.parse(Buffer.from(tokS14B.split('.')[1], 'base64url').toString()).session_id;

    // 14.2 Spoofing user_metadata (session_devices / sessions_invalidated_at / bound_device_id) CANNOT authorize unregistered, sessionless, or cross-device JWTs
    const nowSec14 = Math.floor(Date.now() / 1000);
    const spoofJwtNoReg = createFakeJwt({
      sub: sec14Member.auth_user_id,
      role: 'authenticated',
      session_id: 'sid-forged-unregistered',
      iat: nowSec14,
      exp: nowSec14 + 3600,
    });
    const noSidJwt = createFakeJwt({
      sub: sec14Member.auth_user_id,
      role: 'authenticated',
      iat: nowSec14,
      exp: nowSec14 + 3600,
    });
    backend.tokens.set(spoofJwtNoReg, { userId: sec14Member.auth_user_id, sessionId: 'sid-forged-unregistered' });
    backend.tokens.set(noSidJwt, { userId: sec14Member.auth_user_id, sessionId: '' });
    sec14AuthUser.user_metadata = {
      session_devices: {
        'sid-forged-unregistered': 'DEV-SESS-A',
        [sidS14A]: 'DEV-SESS-B',
      },
      sessions_invalidated_at: '1970-01-01T00:00:00.000Z',
      bound_device_id: 'DEV-SESS-A',
    };
    const forgedSidRes = await callApi('/data', 'GET', null, tokS14A, 'DEV-SESS-B');
    assert.strictEqual(forgedSidRes.status, 403, 'Forged user_metadata must NEVER allow cross-device token replay');
    const unregSidRes = await callApi('/data', 'GET', null, spoofJwtNoReg, 'DEV-SESS-A');
    assert.strictEqual(unregSidRes.status, 403, 'Forged user_metadata must NEVER authorize an unregistered session_id');
    const noSidRes = await callApi('/data', 'GET', null, noSidJwt, 'DEV-SESS-A');
    assert.strictEqual(noSidRes.status, 403, 'JWT missing session_id must be rejected even with bound_device_id in user_metadata');

    // 14.3 Self password change from PC-A preserves ONLY sidS14A and revokes sibling sidS14B in clinic_member_sessions
    const selfPwdRes = await callApi(
      '/users/change-password',
      'POST',
      { currentPassword: 'Sess14Password#1', newPassword: 'Sess14NewPassword#2' },
      tokS14A,
      'DEV-SESS-A'
    );
    assert.strictEqual(selfPwdRes.status, 200);
    assert.strictEqual(
      backend.tables.clinic_member_sessions.find((s) => s.session_id === sidS14A)?.revoked_at,
      null,
      'Current session performing self password change must remain active'
    );
    assert(
      backend.tables.clinic_member_sessions.find((s) => s.session_id === sidS14B)?.revoked_at !== null,
      'Sibling session on same employee must be revoked after self password change'
    );
    assert.strictEqual((await callApi('/data', 'GET', null, tokS14A, 'DEV-SESS-A')).status, 200);
    assert.strictEqual((await callApi('/data', 'GET', null, tokS14B, 'DEV-SESS-B')).status, 403);

    // 14.4 Device revocation revokes server sessions atomically on DEV-SESS-A
    const revSessDevA = await callApi(
      '/devices/revoke',
      'POST',
      { deviceId: 'DEV-SESS-A' },
      lcAdminTok,
      'DEV-LC-PC1'
    );
    assert.strictEqual(revSessDevA.status, 200);
    assert(
      backend.tables.clinic_member_sessions.find((s) => s.session_id === sidS14A)?.revoked_at !== null,
      '/devices/revoke must atomically revoke associated clinic_member_sessions'
    );
    assert.strictEqual((await callApi('/data', 'GET', null, tokS14A, 'DEV-SESS-A')).status, 403);

    // 14.5 Auth outage on /auth/login returns 503 isUnavailable (never misleading 401 incorrect credentials)
    await callPublic('/license/activate', { licenseKey: lcLicKey, deviceId: 'DEV-SESS-C', deviceName: 'PC-Sess-C' });
    backend.setInjectAuthSignInOutage(true);
    const authOutageRes = await callPublic('/auth/login', {
      licenseKey: lcLicKey,
      username: 'sec_sess14',
      password: 'Sess14NewPassword#2',
      deviceId: 'DEV-SESS-C',
      deviceName: 'PC-Sess-C',
    });
    backend.setInjectAuthSignInOutage(false);
    assert.strictEqual(authOutageRes.status, 503);
    assert.strictEqual(authOutageRes.data.isUnavailable, true);
    assert(!/incorrect/i.test(String(authOutageRes.data.error || '')));

    // 14.6 Banned Auth account returns 403 disabled (never 401 incorrect credentials)
    sec14AuthUser.banned_until = new Date(Date.now() + 3600 * 1000).toISOString();
    const bannedLoginRes = await callPublic('/auth/login', {
      licenseKey: lcLicKey,
      username: 'sec_sess14',
      password: 'Sess14NewPassword#2',
      deviceId: 'DEV-SESS-C',
      deviceName: 'PC-Sess-C',
    });
    sec14AuthUser.banned_until = null;
    assert.strictEqual(bannedLoginRes.status, 403);
    assert(!/incorrect/i.test(String(bannedLoginRes.data.error || '')));

    // 14.7 PC2 /license/verify while Worker unavailable & unregistered device preserves isExistingClinic: true + clinic metadata
    workerBehavior = { mode: 'unavailable' };
    const pc2VerifyUnavailable = await callPublic('/license/verify', {
      licenseKey: lcLicKey,
      deviceId: 'DEV-SESS-UNREG-PC2',
    });
    workerBehavior = { mode: 'valid', licenseType: 'multi-device', status: 'active', expiresAt: '2099-12-31T23:59:59Z', maxDevices: 10 };
    assert.strictEqual(pc2VerifyUnavailable.status, 200);
    assert.strictEqual(pc2VerifyUnavailable.data.valid, false);
    assert.strictEqual(pc2VerifyUnavailable.data.isUnavailable, true);
    assert.strictEqual(pc2VerifyUnavailable.data.isExistingClinic, true);
    assert.strictEqual(pc2VerifyUnavailable.data.isNewClinic, false);
    assert.strictEqual(pc2VerifyUnavailable.data.requiresClinicSetup, false);
    assert.strictEqual(pc2VerifyUnavailable.data.requiresEmployeeLogin, true);
    assert.strictEqual(pc2VerifyUnavailable.data.clinic?.clinicName, 'Clinique El-Chifa');

    // Also revoke failure check on /logout
    backend.setInjectSessionRevokeTxError(true);
    const s14LoginC = await callPublic('/auth/login', {
      licenseKey: lcLicKey,
      username: 'sec_sess14',
      password: 'Sess14NewPassword#2',
      deviceId: 'DEV-SESS-C',
      deviceName: 'PC-Sess-C',
    });
    assert.strictEqual(s14LoginC.status, 200);
    const tokS14C = s14LoginC.data.token;
    const sidS14C = JSON.parse(Buffer.from(tokS14C.split('.')[1], 'base64url').toString('utf8')).session_id;
    const logoutTxFail = await callApi('/logout', 'POST', {}, tokS14C, 'DEV-SESS-C');
    backend.setInjectSessionRevokeTxError(false);
    assert.strictEqual(logoutTxFail.status, 500);
    const logoutTxOk = await callApi('/logout', 'POST', {}, tokS14C, 'DEV-SESS-C');
    assert.strictEqual(logoutTxOk.status, 200);
    const s14cSessionRow = backend.tables.clinic_member_sessions.find((s) => s.session_id === sidS14C);
    assert.ok(s14cSessionRow && s14cSessionRow.revoked_at !== null, '/logout must mark clinic_member_sessions row revoked');
    const afterLogoutRes = await callApi('/data', 'GET', null, tokS14C, 'DEV-SESS-C');
    assert.ok([401, 403].includes(afterLogoutRes.status), `Expected 401 or 403 after /logout, got ${afterLogoutRes.status}`);
    // Verify dual defense-in-depth: even if Auth token check is bypassed, clinic_member_sessions blocks access with 403
    backend.revokedTokens.delete(tokS14C);
    assert.strictEqual((await callApi('/data', 'GET', null, tokS14C, 'DEV-SESS-C')).status, 403);

    console.log('   ✔ PASS [14/14] Server-side session registry, user_metadata immunity & PC2 resilience verified');

    console.log('===================================================================');
    console.log('   ALL SUPABASE MULTI-DEVICE & SECURITY TESTS PASSED (14/14)       ');
    console.log('===================================================================');
  } finally {
    try {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    } catch {}
  }
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
