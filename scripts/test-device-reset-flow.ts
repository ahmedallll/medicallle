import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import { createClinicPublicHandler } from '../supabase/functions/clinic-public/handler.ts';
import { createClinicApiHandler } from '../supabase/functions/clinic-api/handler.ts';
import { normalizeSyncTableName, stripSensitiveUserObject } from '../supabase/functions/_shared/sanitize.ts';

const require = createRequire(import.meta.url);
const database = require('../electron/database.cjs');
const deviceReset = require('../electron/deviceReset.cjs');
const centralConfig = require('../electron/central-config.cjs');
const { SupabaseSyncClient } = require('../electron/supabaseSyncClient.cjs');

console.log('===================================================================');
console.log('   MEDIFLOW DZ — CURRENT DEVICE RESET & REACTIVATION TEST SUITE    ');
console.log('===================================================================');

const rootDir = path.resolve('.');
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-device-reset-test-'));

function createFakeJwt(payloadObj: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  return `${header}.${payload}.fakesig`;
}

function createInMemorySupabaseBackend() {
  const tables: Record<string, Array<Record<string, any>>> = {
    clinics: [],
    clinic_licenses: [],
    clinic_members: [],
    clinic_devices: [],
    clinic_pending_device_authorizations: [],
    clinic_data: [],
    clinic_setup_authorizations: [],
    clinic_deleted_records: [],
    clinic_audit_log: [],
    clinic_auth_rate_limits: [],
    clinic_member_sessions: [],
  };
  let monotonicNowMs = Date.now();
  const nextIso = () => {
    monotonicNowMs = Math.max(monotonicNowMs + 5, Date.now());
    return new Date(monotonicNowMs).toISOString();
  };
  const buildClinicUsersProjectionMock = (clinicId: string) =>
    tables.clinic_members
      .filter((m) => m.clinic_id === clinicId && !m.pending_deletion)
      .map((m) =>
        stripSensitiveUserObject({
          id: m.id,
          username: m.username,
          displayName: m.display_name,
          role: m.role,
          isActive: Boolean(m.is_active),
          mustChangePassword: Boolean(m.requires_password_change),
          createdAt: m.created_at,
        })
      );

  const authUsersById = new Map<
    string,
    { id: string; email: string; password: string; user_metadata: Record<string, any> }
  >();
  const authUsersByEmail = new Map<string, string>();
  const tokens = new Map<string, { userId: string; sessionId: string }>();
  const revokedTokens = new Set<string>();
  const storageObjects = new Map<string, Buffer>();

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
      const arr = tables[tableName] || (tables[tableName] = []);

      if (op === 'insert') {
        const items = Array.isArray(payloadData) ? payloadData : [payloadData];
        const inserted: any[] = [];
        for (const item of items) {
          const clone = structuredClone(item);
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
          const rec = authUsersById.get(userId);
          if (!rec) return { data: { user: null }, error: { message: 'User not found' } };
          if (attrs.password) rec.password = attrs.password;
          if (attrs.user_metadata) rec.user_metadata = structuredClone(attrs.user_metadata);
          return { data: { user: structuredClone(rec) }, error: null };
        },
        async deleteUser(userId: string) {
          const rec = authUsersById.get(userId);
          if (rec) authUsersByEmail.delete(rec.email);
          authUsersById.delete(userId);
          return { data: {}, error: null };
        },
        async signOut(jwtOrUserId: string, _scope?: string) {
          revokedTokens.add(jwtOrUserId);
          return { error: null };
        },
      },
      async signInWithPassword({ email, password }: any) {
        const uid = authUsersByEmail.get(email);
        const rec = uid ? authUsersById.get(uid) : null;
        if (!rec || rec.password !== password) {
          return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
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
        const cleanClinicId = String(params.p_clinic_id || '').trim();
        const cleanActorId = String(params.p_actor_member_id || '').trim();
        const cleanActorDev = String(params.p_actor_device_id || '').trim();
        const cleanTargetDev = String(params.p_target_device_id || '').trim();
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
        targetDev.member_id = null;
        let revokedSessionsCount = 0;
        for (const s of tables.clinic_member_sessions) {
          if (s.clinic_id === cleanClinicId && s.device_id === cleanTargetDev && !s.revoked_at) {
            s.revoked_at = nowIso;
            revokedSessionsCount += 1;
          }
        }
        return { data: { success: true, targetDeviceId: cleanTargetDev, revokedSessionsCount }, error: null };
      }

      if (fnName === 'create_clinic_member_tx') {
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
        const cleanUsername = String(params.p_username || '').trim().toLowerCase();
        const cleanRole = String(params.p_role || '').trim().toUpperCase();
        const cleanDisplay = String(params.p_display_name || '').trim() || cleanUsername;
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
        return { data: { success: true, user: userObj, version: dataRow?.version || 1 }, error: null };
      }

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
        cleanDb.users = (cleanDb.users || []).map(stripSensitiveUserObject);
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

      if (fnName === 'sync_clinic_data_atomic') {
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
          if (key === 'users' && params.p_role !== 'ADMIN' && row.database_data?.users) {
            merged.users = (row.database_data.users || []).map(stripSensitiveUserObject);
          } else {
            merged[key] = mergeJsonbArray(
              params.p_clinic_id,
              key,
              row.database_data?.[key],
              params.p_incoming_db?.[key],
              isStale
            );
          }
        }
        if (params.p_role === 'ADMIN' && params.p_incoming_db?.settings) {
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
      }

      if (fnName === 'delete_clinic_record_atomic') {
        const tbl = normalizeSyncTableName(params.p_table_name);
        const recId = String(params.p_record_id || '').trim();
        if (!allowedTables.has(tbl) || !recId) {
          return { data: { success: false, error: 'Paramètres invalides.' }, error: null };
        }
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
      }

      return { data: null, error: { message: `Unknown RPC ${fnName}` } };
    },
  };

  return { client: supabaseClient, tables, revokedTokens };
}

async function runTests() {
  try {
    const anonJwt = createFakeJwt({ role: 'anon', iss: 'supabase' });
    const backend = createInMemorySupabaseBackend();

    const workerCalls: Array<{ endpoint: string; licenseKey: string; deviceId: string }> = [];
    const activatedDevicesByLicense = new Map<string, Set<string>>();

    const mockWorkerFetch: typeof fetch = async (url: any, init: any = {}) => {
      const urlStr = String(url || '');
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
      const reqKey = String(parsedBody?.licenseKey || '').trim().toUpperCase();
      const reqDevId = String(parsedBody?.deviceId || '').trim();
      const endpoint = urlStr.split('/').pop() || '';
      workerCalls.push({ endpoint, licenseKey: reqKey, deviceId: reqDevId });

      // Never expect /devices/revoke to be called during device reset
      if (urlStr.includes('/devices/revoke')) {
        throw new Error('SECURITY VIOLATION: Commercial license worker /devices/revoke MUST NEVER be called!');
      }

      if (reqKey.includes('INVALID')) {
        return new Response(
          JSON.stringify({
            valid: false,
            error: 'Clé de licence commerciale invalide.',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      let devSet = activatedDevicesByLicense.get(reqKey);
      if (!devSet) {
        devSet = new Set<string>();
        activatedDevicesByLicense.set(reqKey, devSet);
      }
      if (urlStr.endsWith('/verify') && (!reqDevId || !devSet.has(reqDevId))) {
        return new Response(
          JSON.stringify({
            valid: false,
            error: 'Appareil non activé pour cette licence sur le serveur officiel.',
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (urlStr.endsWith('/activate') && reqDevId) {
        devSet.add(reqDevId);
      }
      return new Response(
        JSON.stringify({
          valid: true,
          licenseType: 'lifetime',
          status: 'active',
          expiresAt: null,
          maxDevices: 5,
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

    let simulateOffline = false;
    const realHandlerFetch = async (url: string, init: any = {}) => {
      if (simulateOffline) {
        throw new Error('ECONNREFUSED: Simulated network outage');
      }
      const parsed = new URL(url);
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

    // =========================================================================
    // TEST A — Initialize local desktop state on PC1 (Admin + clinic + files)
    // =========================================================================
    const userDataDir = path.join(tmpBase, 'pc1-userdata');
    const prodDbDir = path.join(userDataDir, 'prod');
    fs.mkdirSync(prodDbDir, { recursive: true });
    const dbPath = path.join(prodDbDir, 'mediflow.sqlite');
    assert.strictEqual(database.initDatabase(dbPath).success, true);

    const persistentDeviceId = 'TECHDESK-DZ-RESET-PC1-FIXED';
    const licenseFilePath = path.join(userDataDir, 'license-config.json');
    const writeLicenseFile = (licenseData: Record<string, any>) => {
      fs.writeFileSync(licenseFilePath, JSON.stringify(licenseData, null, 2), 'utf8');
    };
    const readLicenseFile = () => JSON.parse(fs.readFileSync(licenseFilePath, 'utf8'));

    // Mirror main.cjs readStoredLicenseConfig semantics
    const readEffectiveStoredLicense = () => {
      if (!fs.existsSync(licenseFilePath)) return null;
      const parsed = readLicenseFile();
      if (parsed.licenseCleared === true || !parsed.licenseKey) return null;
      return parsed;
    };

    // Write preserved system files & backups
    const backupsDir = path.join(userDataDir, 'backups');
    const migBackupsDir = path.join(userDataDir, 'pre-supabase-migration-backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    fs.mkdirSync(migBackupsDir, { recursive: true });
    fs.writeFileSync(path.join(backupsDir, 'auto-backup.json'), '{"ok":true}', 'utf8');
    fs.writeFileSync(path.join(migBackupsDir, 'pre-supa.json'), '{"ok":true}', 'utf8');
    fs.writeFileSync(path.join(userDataDir, 'central-backend-config.json'), JSON.stringify({ provider: 'supabase' }), 'utf8');
    fs.writeFileSync(path.join(userDataDir, 'usb-scanner-identity.json'), JSON.stringify({ pairedDevices: [] }), 'utf8');

    // Write clinic-specific local asset cache folders (branding/, product-images/)
    const brandingDir = path.join(userDataDir, 'branding');
    const productImgDir = path.join(userDataDir, 'product-images');
    fs.mkdirSync(brandingDir, { recursive: true });
    fs.mkdirSync(productImgDir, { recursive: true });
    fs.writeFileSync(path.join(brandingDir, 'cabinet_logo_1.png'), 'PNGDATA');
    fs.writeFileSync(path.join(productImgDir, 'img_1.png'), 'IMGDATA');

    const getOrCreateDeviceId = () => {
      if (fs.existsSync(licenseFilePath)) {
        const cfg = readLicenseFile();
        if (cfg?.deviceId) return cfg.deviceId;
      }
      return persistentDeviceId;
    };

    const clientPC1 = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: persistentDeviceId,
      fetch: realHandlerFetch,
    });

    const licenseKey = 'MFDZ-RESET-TEST-2026';
    const actRes = await clientPC1.activateLicense(licenseKey, 'Poste Principal');
    assert.strictEqual(actRes.valid, true);
    assert.strictEqual(actRes.isNewClinic, true);

    const setupRes = await clientPC1.setupInitialClinic({
      licenseKey,
      clinic: {
        clinicName: 'Cabinet El-Chifa',
        doctorName: 'Dr. Meriem',
        specialty: 'Cardiologie',
      },
      admin: {
        username: 'admin',
        password: 'AdminStrongPassword#2026',
        displayName: 'Dr. Meriem',
      },
      databaseData: {
        patients: [
          { id: 'pat-reset-1', firstName: 'Karim', lastName: 'B.', updatedAt: '2026-11-17T08:00:00Z' },
        ],
        consultations: [
          { id: 'cons-reset-1', patientId: 'pat-reset-1', date: '2026-11-17', diagnosis: 'HTA', updatedAt: '2026-11-17T08:10:00Z' },
        ],
        prescriptions: [
          {
            id: 'rx-reset-1',
            reference: 'ORD-RESET-001',
            patientId: 'pat-reset-1',
            patientName: 'Karim B.',
            date: '2026-11-17',
            type: 'STANDARD',
            medications: [],
            createdAt: '2026-11-17T08:15:00Z',
            updatedAt: '2026-11-17T08:15:00Z',
          },
        ],
      },
    });
    assert.strictEqual(setupRes.success, true, `Setup failed: ${setupRes.error}`);
    let adminToken = setupRes.sessionToken;
    const clinicId = setupRes.clinic.id;

    // Create Secretary and Doctor accounts in Supabase
    const secCreate = await clientPC1.createUser(
      adminToken,
      { username: 'secretaire', displayName: 'Nadia Secrétaire', role: 'SECRETARY' },
      'SecPassword#2026'
    );
    assert.strictEqual(secCreate.success, true);

    const docCreate = await clientPC1.createUser(
      adminToken,
      { username: 'drsalim', displayName: 'Dr. Salim', role: 'DOCTOR' },
      'DocPassword#2026'
    );
    assert.strictEqual(docCreate.success, true);

    writeLicenseFile({
      deviceId: persistentDeviceId,
      licenseKey,
      licenseType: 'lifetime',
      status: 'active',
      activatedAt: new Date().toISOString(),
      licenseCleared: false,
    });

    const modeInfo = { isRemote: true, provider: 'supabase', mode: 'supabase' };
    let activeClientSessionToken: string | null = adminToken;

    const resetDeps = () => ({
      modeInfo,
      database,
      client: clientPC1,
      userDataDir,
      getOrCreateDeviceId,
      getLicenseFilePath: () => licenseFilePath,
      getActiveClientSessionToken: () => activeClientSessionToken,
      onClearActiveToken: () => {
        activeClientSessionToken = null;
      },
      isArabic: () => false,
    });

    console.log('   ✔ PASS [Test A] Initialized clinic, license, SQLite data, local branding & preserved archives');

    // =========================================================================
    // TEST B — Non-Admin rejection (DOCTOR / SECRETARY + UI gate inspection)
    // =========================================================================
    // Log in temporarily as Secretary and Doctor to get valid tokens bound to same deviceId
    const secLoginTmp = await clientPC1.authorizeDevice({
      licenseKey,
      username: 'secretaire',
      password: 'SecPassword#2026',
      deviceName: 'Poste Principal',
    });
    assert.strictEqual(secLoginTmp.success, true);

    const secResetRes = await deviceReset.performCurrentDeviceReset(resetDeps(), {
      token: secLoginTmp.token,
      confirmation: 'RESET',
    });
    assert.strictEqual(secResetRes.success, false);
    assert.strictEqual(secResetRes.statusCode, 403);
    assert.strictEqual(secResetRes.isForbidden, true);

    const docLoginTmp = await clientPC1.authorizeDevice({
      licenseKey,
      username: 'drsalim',
      password: 'DocPassword#2026',
      deviceName: 'Poste Principal',
    });
    assert.strictEqual(docLoginTmp.success, true);

    const docResetRes = await deviceReset.performCurrentDeviceReset(resetDeps(), {
      token: docLoginTmp.token,
      confirmation: 'RESET',
    });
    assert.strictEqual(docResetRes.success, false);
    assert.strictEqual(docResetRes.statusCode, 403);
    assert.strictEqual(docResetRes.isForbidden, true);

    // Ensure local SQLite & license & branding are completely untouched
    assert.strictEqual(database.getDatabase().data.patients.length, 1);
    assert(fs.existsSync(path.join(brandingDir, 'cabinet_logo_1.png')));
    assert.strictEqual(readEffectiveStoredLicense()?.licenseKey, licenseKey);

    // Verify UI gate in AboutLicenseView.tsx
    const aboutViewSrc = fs.readFileSync(
      path.join(rootDir, 'src/components/about/AboutLicenseView.tsx'),
      'utf8'
    );
    assert(aboutViewSrc.includes("const isAdmin = role === 'ADMIN';"), 'AboutLicenseView must derive isAdmin');
    assert(aboutViewSrc.includes('{isAdmin && ('), 'Danger Zone must only render when isAdmin');

    // Re-login Admin on PC1 so activeClientSessionToken belongs to ADMIN
    const adminRelogin = await clientPC1.authorizeDevice({
      licenseKey,
      username: 'admin',
      password: 'AdminStrongPassword#2026',
      deviceName: 'Poste Principal',
    });
    assert.strictEqual(adminRelogin.success, true);
    adminToken = adminRelogin.token;
    activeClientSessionToken = adminToken;
    console.log('   ✔ PASS [Test B] Non-Admin (DOCTOR & SECRETARY) rejected with 403 & UI gated on role === ADMIN');

    // =========================================================================
    // TEST C — Wrong confirmation string rejection
    // =========================================================================
    for (const badConfirm of ['', 'reset', 'DELETE', 'Reset', null]) {
      const badRes = await deviceReset.performCurrentDeviceReset(resetDeps(), {
        token: adminToken,
        confirmation: badConfirm,
      });
      assert.strictEqual(badRes.success, false);
      assert.strictEqual(badRes.statusCode, 400);
    }
    assert.strictEqual(database.getDatabase().data.patients.length, 1);
    assert.strictEqual(readEffectiveStoredLicense()?.licenseKey, licenseKey);
    console.log('   ✔ PASS [Test C] Missing or mismatched confirmation rejected without mutating data');

    // =========================================================================
    // TEST D — Unsynced / offline failure protection (fail-safe abort)
    // =========================================================================
    // Add a new local patient that is NOT yet pushed to Supabase
    const localDbBeforeOffline = database.getDatabase().data;
    localDbBeforeOffline.patients.push({
      id: 'pat-unsynced-local',
      firstName: 'Samira',
      lastName: 'Z.',
      updatedAt: '2026-11-17T09:30:00Z',
    });
    database.saveDatabase(localDbBeforeOffline);
    database.enqueuePendingSync({
      action: 'sync_up',
      payload: localDbBeforeOffline,
      baseVersion: clientPC1.getCentralSyncVersion(),
      lastError: 'Offline earlier',
    });

    simulateOffline = true;
    const offlineResetRes = await deviceReset.performCurrentDeviceReset(resetDeps(), {
      token: adminToken,
      confirmation: 'RESET',
    });
    simulateOffline = false;

    assert.strictEqual(offlineResetRes.success, false);
    assert.strictEqual(offlineResetRes.isSyncError, true);
    assert.strictEqual(
      database.getDatabase().data.patients.length,
      2,
      'Local SQLite MUST remain intact when cloud sync fails'
    );
    assert(database.getPendingSyncQueue().length >= 1, 'Pending sync queue must remain intact');
    assert.strictEqual(readEffectiveStoredLicense()?.licenseKey, licenseKey);
    assert(fs.existsSync(path.join(brandingDir, 'cabinet_logo_1.png')));
    console.log('   ✔ PASS [Test D] Offline / failed sync aborts safely without wiping local SQLite or license');

    // =========================================================================
    // TEST E — Valid Admin RESET (syncs unsynced patient, wipes local clinic state, preserves deviceId & backups)
    // =========================================================================
    const workerCallsBeforeReset = workerCalls.length;
    const resetRes = await deviceReset.performCurrentDeviceReset(resetDeps(), {
      token: adminToken,
      confirmation: 'RESET',
    });
    assert.strictEqual(resetRes.success, true, `Reset failed: ${resetRes.error}`);
    assert.strictEqual(resetRes.deviceId, persistentDeviceId);
    assert.strictEqual(activeClientSessionToken, null);
    assert.strictEqual(clientPC1.currentSession, null);

    // Worker /devices/revoke was NEVER called
    assert.strictEqual(
      workerCalls.slice(workerCallsBeforeReset).some((c) => c.endpoint === 'revoke'),
      false,
      'Reset must never call Cloudflare /devices/revoke'
    );

    // Local SQLite is empty & healthy
    const postResetDb = database.getDatabase().data;
    assert.strictEqual(postResetDb.patients.length, 0);
    assert.strictEqual(postResetDb.consultations.length, 0);
    assert.strictEqual(postResetDb.prescriptions.length, 0);
    assert.strictEqual(postResetDb.users.length, 0);
    assert.strictEqual(database.getPendingSyncQueue().length, 0);
    const dbInst = database.getDbInstance();
    assert.strictEqual(dbInst.prepare('SELECT COUNT(*) as c FROM clinics').get().c, 0);
    assert.strictEqual(dbInst.prepare('SELECT COUNT(*) as c FROM user_credentials').get().c, 0);
    assert.strictEqual(dbInst.prepare('SELECT COUNT(*) as c FROM devices').get().c, 0);
    assert(dbInst.prepare('SELECT COUNT(*) as c FROM medicine_catalogue').get().c > 0, 'National medicine catalogue should be restored on clean SQLite');
    assert.strictEqual(dbInst.pragma('integrity_check')[0].integrity_check, 'ok');

    // Local clinic assets removed
    assert.strictEqual(fs.existsSync(brandingDir), false, 'branding/ cache must be deleted');
    assert.strictEqual(fs.existsSync(productImgDir), false, 'product-images/ cache must be deleted');

    // Preserved local files (backups, scanner identity, central-backend-config)
    assert(fs.existsSync(path.join(backupsDir, 'auto-backup.json')), 'backups/ must be preserved');
    assert(fs.existsSync(path.join(migBackupsDir, 'pre-supa.json')), 'pre-supabase-migration-backups/ must be preserved');
    assert(fs.existsSync(path.join(userDataDir, 'central-backend-config.json')), 'central-backend-config.json must be preserved');
    assert(fs.existsSync(path.join(userDataDir, 'usb-scanner-identity.json')), 'usb-scanner-identity.json must be preserved');

    // license-config.json has cleared flag, no licenseKey, EXACT SAME deviceId
    const postResetLicRaw = readLicenseFile();
    assert.strictEqual(postResetLicRaw.deviceId, persistentDeviceId, 'deviceId MUST be strictly preserved');
    assert.strictEqual(postResetLicRaw.licenseCleared, true);
    assert.strictEqual(postResetLicRaw.licenseKey, undefined);
    assert.strictEqual(readEffectiveStoredLicense(), null, 'Stored license prompt check must return null');
    console.log('   ✔ PASS [Test E] Valid Admin RESET synced pending records, wiped SQLite & assets, preserved deviceId & backups');

    // =========================================================================
    // TEST F — Remote Supabase clinic integrity verification
    // =========================================================================
    assert.strictEqual(backend.tables.clinics.length, 1);
    assert.strictEqual(backend.tables.clinics[0].id, clinicId);
    assert.strictEqual(backend.tables.clinic_licenses.length, 1);
    assert.strictEqual(backend.tables.clinic_members.length, 3);
    assert.strictEqual(backend.tables.clinic_devices.filter((d) => d.clinic_id === clinicId).length, 1);
    assert.strictEqual(backend.tables.clinic_devices[0].status, 'active');

    const cloudPatients = backend.tables.clinic_data[0].database_data.patients.map((p: any) => p.id).sort();
    assert.deepStrictEqual(
      cloudPatients,
      ['pat-reset-1', 'pat-unsynced-local'],
      'Unsynced patient from Test D must have been flushed to Supabase BEFORE local SQLite wipe!'
    );
    assert.strictEqual(backend.tables.clinic_data[0].database_data.consultations.length, 1);
    assert.strictEqual(backend.tables.clinic_data[0].database_data.prescriptions.length, 1);
    console.log('   ✔ PASS [Test F] Supabase clinic, licenses, members, devices & flushed patient records intact');

    // =========================================================================
    // TEST G — Post-Reset Reactivation & Role Change (Secretary logs in on reset PC1)
    // =========================================================================
    // App restarts cleanly after reset -> no stored license -> license activation screen required
    assert.strictEqual(readEffectiveStoredLicense(), null);

    // Re-enter the same clinic license with preserved deviceId
    const reactivateRes = await clientPC1.activateLicense(licenseKey, 'Poste Accueil');
    assert.strictEqual(reactivateRes.valid, true);
    assert.strictEqual(reactivateRes.isExistingClinic, true);
    assert.strictEqual(reactivateRes.isNewClinic, false);
    assert.strictEqual(reactivateRes.requiresClinicSetup, false);
    assert.strictEqual(reactivateRes.requiresEmployeeLogin, true);
    assert.strictEqual(reactivateRes.clinic?.id, clinicId);

    // Authenticate as Secretary (switching this machine from Admin to Secretary!)
    const secJoinRes = await clientPC1.authorizeDevice({
      licenseKey,
      username: 'secretaire',
      password: 'SecPassword#2026',
      deviceName: 'Poste Accueil',
    });
    assert.strictEqual(secJoinRes.success, true, `Secretary join failed: ${secJoinRes.error}`);
    assert.strictEqual(secJoinRes.user?.role, 'SECRETARY');

    // Same device slot reused (no duplicate clinic_devices row!)
    const clinicDevicesAfterRejoin = backend.tables.clinic_devices.filter((d) => d.clinic_id === clinicId);
    assert.strictEqual(clinicDevicesAfterRejoin.length, 1, 'Preserved deviceId must reuse the same device slot');
    assert.strictEqual(clinicDevicesAfterRejoin[0].device_id, persistentDeviceId);
    assert.strictEqual(clinicDevicesAfterRejoin[0].last_username, 'secretaire');

    // Fresh SQLite now contains full cloud clinic data again
    const restoredPatients = database.getDatabase().data.patients.map((p: any) => p.id).sort();
    assert.deepStrictEqual(restoredPatients, ['pat-reset-1', 'pat-unsynced-local']);
    console.log('   ✔ PASS [Test G] Reset computer re-activated license, logged in as Secretary & restored clinic data cleanly');

    // =========================================================================
    // TEST H — Normal Logout Regression Check (must NOT wipe SQLite or license)
    // =========================================================================
    writeLicenseFile({
      deviceId: persistentDeviceId,
      licenseKey,
      licenseType: 'lifetime',
      status: 'active',
      activatedAt: new Date().toISOString(),
      licenseCleared: false,
    });
    const logoutRes = await clientPC1.logout(secJoinRes.token);
    assert.strictEqual(logoutRes.success, true);
    assert.strictEqual(database.getDatabase().data.patients.length, 2, 'Normal logout MUST NOT wipe SQLite');
    assert.strictEqual(readEffectiveStoredLicense()?.licenseKey, licenseKey, 'Normal logout MUST NOT clear license');
    console.log('   ✔ PASS [Test H] Normal logout regression check: SQLite & license remain intact');

    // Sanity-check i18n keys for Danger Zone exist
    const translationsSrc = fs.readFileSync(path.join(rootDir, 'src/i18n/translations.ts'), 'utf8');
    assert(translationsSrc.includes("'license.dangerZoneTitle'"));
    assert(translationsSrc.includes("'license.dangerZoneBtn'"));
    assert(translationsSrc.includes("'license.resetConfirmBtn'"));

    // Sanity-check StartupSplashScreen UI contains pre-login reset danger zone & modal
    const splashSrc = fs.readFileSync(
      path.join(rootDir, 'src/components/common/StartupSplashScreen.tsx'),
      'utf8'
    );
    assert(
      splashSrc.includes('Réinitialiser cet appareil'),
      'StartupSplashScreen must include Réinitialiser cet appareil action'
    );
    assert(
      splashSrc.includes('Réinitialiser les données locales de cet appareil'),
      'StartupSplashScreen must include the required modal title'
    );
    assert(
      splashSrc.includes(
        'Cette opération va supprimer le profil de clinique actuellement enregistré sur cet ordinateur et vous permettre de rejoindre une autre clinique avec une licence valide.'
      ),
      'StartupSplashScreen must include the exact required modal explanation message'
    );

    // =========================================================================
    // TEST I — PC2 Starts With Local Clinic A & Encounters Conflict Joining Clinic B
    // =========================================================================
    const pc2UserDataDir = path.join(tmpBase, 'pc2-userdata');
    const pc2ProdDbDir = path.join(pc2UserDataDir, 'prod');
    fs.mkdirSync(pc2ProdDbDir, { recursive: true });
    const pc2DbPath = path.join(pc2ProdDbDir, 'mediflow-pc2.sqlite');
    assert.strictEqual(database.initDatabase(pc2DbPath).success, true);

    const pc2DeviceId = 'TECHDESK-DZ-PC2-CONFLICT-FIXED';
    const pc2LicenseFilePath = path.join(pc2UserDataDir, 'license-config.json');
    const writePc2LicenseFile = (licenseData: Record<string, any>) => {
      fs.writeFileSync(pc2LicenseFilePath, JSON.stringify(licenseData, null, 2), 'utf8');
    };
    const readPc2LicenseFile = () => JSON.parse(fs.readFileSync(pc2LicenseFilePath, 'utf8'));
    const readPc2EffectiveStoredLicense = () => {
      if (!fs.existsSync(pc2LicenseFilePath)) return null;
      const parsed = readPc2LicenseFile();
      if (parsed.licenseCleared === true || !parsed.licenseKey) return null;
      return parsed;
    };
    const getOrCreatePc2DeviceId = () => {
      if (fs.existsSync(pc2LicenseFilePath)) {
        const cfg = readPc2LicenseFile();
        if (cfg?.deviceId) return cfg.deviceId;
      }
      return pc2DeviceId;
    };

    // Write PC2 system config files (Supabase config + scanner identity)
    const pc2CentralConfigPath = path.join(pc2UserDataDir, 'central-backend-config.json');
    fs.writeFileSync(
      pc2CentralConfigPath,
      JSON.stringify({
        provider: 'supabase',
        supabaseUrl: 'https://clinic-test.supabase.co',
        supabasePublishableKey: anonJwt,
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(pc2UserDataDir, 'usb-scanner-identity.json'),
      JSON.stringify({ pairedDevices: ['SCANNER-PC2'] }),
      'utf8'
    );

    // Seed PC2 with previous local clinic A ("jfdnvn")
    const clinicALicenseKey = 'MFDZ-OLD-CLINIC-A-1111';
    writePc2LicenseFile({
      deviceId: pc2DeviceId,
      licenseKey: clinicALicenseKey,
      licenseType: 'annual',
      status: 'active',
      activatedAt: '2026-01-10T10:00:00Z',
      licenseCleared: false,
    });

    database.saveClinicRecord({
      id: 'clinic-local-a-id',
      licenseKey: clinicALicenseKey,
      clinicName: 'jfdnvn',
      doctorName: 'Dr. Ancien',
      ownerAdminId: 'usr-old-a',
      createdAt: '2026-01-10T10:00:00Z',
      updatedAt: '2026-01-10T10:00:00Z',
    });
    database.upsertClinicDevice({
      id: 'dev-local-a-1',
      clinicId: 'clinic-local-a-id',
      deviceId: pc2DeviceId,
      userId: 'usr-old-a',
      deviceName: 'PC2 Poste Secondaire',
      registeredAt: '2026-01-10T10:00:00Z',
      lastActivityAt: '2026-01-10T10:00:00Z',
      status: 'active',
    });

    const clinicADbData = database.getDatabase().data;
    clinicADbData.settings.clinicName = 'jfdnvn';
    clinicADbData.settings.doctorName = 'Dr. Ancien';
    clinicADbData.patients = [
      {
        id: 'pat-local-clinic-a-1',
        firstName: 'Yacine',
        lastName: 'AncienCabinet',
        updatedAt: '2026-02-01T09:00:00Z',
      },
    ];
    database.saveDatabase(clinicADbData);
    database.enqueuePendingSync({
      action: 'sync_up',
      payload: { note: 'pending_from_clinic_a' },
      baseVersion: 3,
      lastError: 'Pending from old clinic A',
    });

    // Write local branding & product-images for clinic A
    const pc2BrandingDir = path.join(pc2UserDataDir, 'branding');
    const pc2ProductImgDir = path.join(pc2UserDataDir, 'product-images');
    fs.mkdirSync(pc2BrandingDir, { recursive: true });
    fs.mkdirSync(pc2ProductImgDir, { recursive: true });
    fs.writeFileSync(path.join(pc2BrandingDir, 'logo_clinic_a.png'), 'CLINIC_A_LOGO_BYTES');
    fs.writeFileSync(path.join(pc2ProductImgDir, 'med_clinic_a.png'), 'CLINIC_A_IMG_BYTES');

    const clientPC2 = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: pc2DeviceId,
      fetch: realHandlerFetch,
    });

    // Attempt to activate Clinic B license on PC2 -> must block with isDifferentClinicConflict
    const pc2ConflictActivate = await clientPC2.activateLicense(licenseKey, 'PC2 Poste Secrétaire');
    assert.strictEqual(pc2ConflictActivate.success, false);
    assert.strictEqual(pc2ConflictActivate.valid, false);
    assert.strictEqual(pc2ConflictActivate.isDifferentClinicConflict, true);
    assert(
      String(pc2ConflictActivate.error).includes('déjà associée à une autre clinique (jfdnvn)'),
      `Expected conflict message mentioning jfdnvn, got: ${pc2ConflictActivate.error}`
    );

    // Attempt to authorize employee of Clinic B on PC2 -> must also block with isDifferentClinicConflict
    const pc2ConflictAuth = await clientPC2.authorizeDevice({
      licenseKey,
      username: 'secretaire',
      password: 'SecPassword#2026',
      deviceName: 'PC2 Poste Secrétaire',
    });
    assert.strictEqual(pc2ConflictAuth.success, false);
    assert.strictEqual(pc2ConflictAuth.isDifferentClinicConflict, true);
    assert(String(pc2ConflictAuth.error).includes('jfdnvn'));
    console.log('   ✔ PASS [Test I] PC2 local clinic A ("jfdnvn") conflict accurately detected before login');

    // =========================================================================
    // TEST J — Failure Scenarios for Pre-Login Local Reset (`performLocalClinicReset`)
    // =========================================================================
    let pc2ActiveToken: string | null = 'stale-local-token';
    const pc2LocalResetDeps = (overrides: Record<string, any> = {}) => ({
      database,
      client: clientPC2,
      userDataDir: pc2UserDataDir,
      getOrCreateDeviceId: getOrCreatePc2DeviceId,
      getLicenseFilePath: () => pc2LicenseFilePath,
      isTrustedWindow: true,
      onClearActiveToken: () => {
        pc2ActiveToken = null;
      },
      isArabic: () => false,
      ...overrides,
    });

    // J1: Untrusted sender window rejected
    const untrustedRes = await deviceReset.performLocalClinicReset(
      pc2LocalResetDeps({ isTrustedWindow: false }),
      { confirmation: 'RESET' }
    );
    assert.strictEqual(untrustedRes.success, false);
    assert.strictEqual(untrustedRes.statusCode, 403);
    assert.strictEqual(untrustedRes.isUntrustedSender, true);

    // J2: Wrong confirmation text rejected
    for (const wrongText of ['', 'reset', 'Reset', 'DELETE', null]) {
      const wrongRes = await deviceReset.performLocalClinicReset(pc2LocalResetDeps(), {
        confirmation: wrongText,
      });
      assert.strictEqual(wrongRes.success, false);
      assert.strictEqual(wrongRes.statusCode, 400);
    }

    // J3: Backup creation failure -> reset MUST abort without touching local DB, assets, or license
    const backupFailRes = await deviceReset.performLocalClinicReset(pc2LocalResetDeps(), {
      confirmation: 'RESET',
      simulateBackupFailure: true,
    });
    assert.strictEqual(backupFailRes.success, false);
    assert.strictEqual(backupFailRes.isBackupError, true);
    assert.strictEqual(database.getDatabase().data.patients.length, 1);
    assert.strictEqual(database.getDatabase().data.patients[0].id, 'pat-local-clinic-a-1');
    assert.strictEqual(readPc2EffectiveStoredLicense()?.licenseKey, clinicALicenseKey);
    assert(fs.existsSync(path.join(pc2BrandingDir, 'logo_clinic_a.png')));

    // J4: SQLite cannot close safely -> reset MUST abort without deleting SQLite file
    const activeDbInstance = database.getDbInstance();
    const originalClose = activeDbInstance.close.bind(activeDbInstance);
    activeDbInstance.close = () => {
      throw new Error('SQLITE_BUSY: unable to close due to unfinalized statements');
    };
    const sqliteCloseFailRes = await deviceReset.performLocalClinicReset(pc2LocalResetDeps(), {
      confirmation: 'RESET',
    });
    activeDbInstance.close = originalClose;

    assert.strictEqual(sqliteCloseFailRes.success, false);
    assert.strictEqual(sqliteCloseFailRes.isSqliteCloseError, true);
    assert(fs.existsSync(pc2DbPath), 'SQLite file must NOT be deleted when close() fails');
    assert.strictEqual(database.getDatabase().data.patients.length, 1);
    assert.strictEqual(readPc2EffectiveStoredLicense()?.licenseKey, clinicALicenseKey);
    console.log(
      '   ✔ PASS [Test J] Failure scenarios (untrusted window, wrong confirmation, backup failure, SQLite close error) safely abort'
    );

    // =========================================================================
    // TEST K — Execute Pre-Login Local Clinic Reset on PC2 (`performLocalClinicReset`)
    // =========================================================================
    const remotePatientCountBeforePc2Reset =
      backend.tables.clinic_data[0].database_data.patients.length;
    const workerCallsBeforePc2Reset = workerCalls.length;

    const pc2ResetRes = await deviceReset.performLocalClinicReset(pc2LocalResetDeps(), {
      confirmation: 'RESET',
    });
    assert.strictEqual(pc2ResetRes.success, true, `PC2 local reset failed: ${pc2ResetRes.error}`);
    assert.strictEqual(pc2ResetRes.deviceId, pc2DeviceId, 'PC2 deviceId must be preserved');
    assert.strictEqual(pc2ActiveToken, null, 'Active token must be cleared');

    // Verify automatic backup files (.sqlite + .json + assets) exist and are non-empty
    assert(pc2ResetRes.sqliteBackupPath && fs.existsSync(pc2ResetRes.sqliteBackupPath));
    assert(fs.statSync(pc2ResetRes.sqliteBackupPath).size > 0);
    assert(pc2ResetRes.jsonBackupPath && fs.existsSync(pc2ResetRes.jsonBackupPath));
    assert(fs.statSync(pc2ResetRes.jsonBackupPath).size > 0);
    assert(
      pc2ResetRes.assetsBackupDir &&
        fs.existsSync(path.join(pc2ResetRes.assetsBackupDir, 'branding', 'logo_clinic_a.png'))
    );

    const parsedBackupJson = JSON.parse(fs.readFileSync(pc2ResetRes.jsonBackupPath, 'utf8'));
    assert.strictEqual(parsedBackupJson.patients.length, 1);
    assert.strictEqual(parsedBackupJson.patients[0].id, 'pat-local-clinic-a-1');
    assert.strictEqual(parsedBackupJson._localResetBackupMeta.clinics[0].clinic_name, 'jfdnvn');
    assert.strictEqual(parsedBackupJson._localResetBackupMeta.pendingSyncQueue.length, 1);

    // Verify NO remote uploads or revocations happened during local reset
    assert.strictEqual(
      workerCalls.slice(workerCallsBeforePc2Reset).length,
      0,
      'Pre-login local reset must NEVER call remote Worker or upload Clinic A data to Clinic B'
    );
    assert.strictEqual(
      backend.tables.clinic_data[0].database_data.patients.length,
      remotePatientCountBeforePc2Reset
    );

    // Verify PC2 active SQLite database is now clean and unbound
    const pc2DbAfterReset = database.getDatabase().data;
    assert.strictEqual(pc2DbAfterReset.patients.length, 0);
    assert.strictEqual(database.getPendingSyncQueue().length, 0);
    const pc2DbInst = database.getDbInstance();
    assert.strictEqual(pc2DbInst.prepare('SELECT COUNT(*) as c FROM clinics').get().c, 0);
    assert.strictEqual(pc2DbInst.prepare('SELECT COUNT(*) as c FROM devices').get().c, 0);
    assert.strictEqual(pc2DbInst.pragma('integrity_check')[0].integrity_check, 'ok');

    // Verify local branding/product-images cleared while central-backend-config.json & deviceId preserved
    assert.strictEqual(fs.existsSync(pc2BrandingDir), false);
    assert.strictEqual(fs.existsSync(pc2ProductImgDir), false);
    assert(fs.existsSync(pc2CentralConfigPath), 'Supabase central-backend-config.json must be preserved');
    assert.strictEqual(readPc2LicenseFile().deviceId, pc2DeviceId);
    assert.strictEqual(readPc2EffectiveStoredLicense(), null);

    // Verify repeated reset is completely safe and preserves previous backups
    const repeatedResetRes = await deviceReset.performLocalClinicReset(pc2LocalResetDeps(), {
      confirmation: 'RESET',
    });
    assert.strictEqual(repeatedResetRes.success, true);
    assert.strictEqual(repeatedResetRes.deviceId, pc2DeviceId);
    assert(
      fs.existsSync(pc2ResetRes.sqliteBackupPath),
      'Previous Clinic A SQLite backup must NEVER be deleted by a subsequent reset'
    );
    assert(
      fs.existsSync(pc2ResetRes.jsonBackupPath),
      'Previous Clinic A JSON backup must NEVER be deleted by a subsequent reset'
    );

    // Verify invalid license after reset is rejected cleanly without harming existing clinic data
    const invalidLicAfterReset = await clientPC2.activateLicense(
      'MFDZ-INVALID-KEY-0000',
      'PC2 Poste Secrétaire'
    );
    assert.strictEqual(invalidLicAfterReset.valid, false);
    assert.strictEqual(backend.tables.clinics.length, 1);
    assert.strictEqual(backend.tables.clinic_data[0].database_data.patients.length, 2);
    console.log(
      '   ✔ PASS [Test K] Pre-login local reset backed up Clinic A, cleared local profile & license, preserved deviceId & survived repeated reset + invalid key'
    );

    // =========================================================================
    // TEST L — PC2 Joins Existing Clinic B & Secretary Logs In Cleanly
    // =========================================================================
    const pc2ActivateClinicB = await clientPC2.activateLicense(licenseKey, 'PC2 Poste Secrétaire');
    assert.strictEqual(pc2ActivateClinicB.valid, true, `PC2 activation failed: ${pc2ActivateClinicB.error}`);
    assert.strictEqual(pc2ActivateClinicB.isExistingClinic, true);
    assert.strictEqual(pc2ActivateClinicB.requiresEmployeeLogin, true);
    assert.strictEqual(pc2ActivateClinicB.requiresClinicSetup, false);
    assert.strictEqual(pc2ActivateClinicB.clinic?.id, clinicId);
    assert.strictEqual(pc2ActivateClinicB.clinic?.clinicName, 'Cabinet El-Chifa');

    // Secretary logs in on PC2
    const pc2SecAuth = await clientPC2.authorizeDevice({
      licenseKey,
      username: 'secretaire',
      password: 'SecPassword#2026',
      deviceName: 'PC2 Poste Secrétaire',
    });
    assert.strictEqual(pc2SecAuth.success, true, `PC2 Secretary login failed: ${pc2SecAuth.error}`);
    assert.strictEqual(pc2SecAuth.user?.role, 'SECRETARY');
    assert.strictEqual(pc2SecAuth.clinic?.id, clinicId);

    // Verify PC2 downloaded Clinic B's canonical database and bound to Clinic B
    const pc2SyncedPatients = database
      .getDatabase()
      .data.patients.map((p: any) => p.id)
      .sort();
    assert.deepStrictEqual(pc2SyncedPatients, ['pat-reset-1', 'pat-unsynced-local']);
    const pc2BoundClinicAfterJoin = clientPC2.getLocalBoundClinic();
    assert.strictEqual(pc2BoundClinicAfterJoin?.clinicName, 'Cabinet El-Chifa');
    assert.strictEqual(pc2BoundClinicAfterJoin?.licenseKey, licenseKey);

    // Verify Supabase has still 1 clinic and 2 distinct active devices (PC1 and PC2), no duplicates
    assert.strictEqual(backend.tables.clinics.length, 1, 'Must never create a duplicate clinic');
    const activeDevicesForClinicB = backend.tables.clinic_devices.filter(
      (d) => d.clinic_id === clinicId
    );
    assert.strictEqual(
      activeDevicesForClinicB.length,
      2,
      'Clinic B must have exactly 2 registered devices (PC1 and PC2)'
    );
    const pc2RemoteDevice = activeDevicesForClinicB.find((d) => d.device_id === pc2DeviceId);
    assert(pc2RemoteDevice, 'PC2 deviceId must be registered in clinic_devices');
    assert.strictEqual(pc2RemoteDevice.last_username, 'secretaire');
    assert.strictEqual(pc2RemoteDevice.status, 'active');

    // Re-login on PC2 with the same Secretary account reuses the exact same PC2 device slot
    const pc2SecRelogin = await clientPC2.authorizeDevice({
      licenseKey,
      username: 'secretaire',
      password: 'SecPassword#2026',
      deviceName: 'PC2 Poste Secrétaire',
    });
    assert.strictEqual(pc2SecRelogin.success, true);
    assert.strictEqual(
      backend.tables.clinic_devices.filter((d) => d.clinic_id === clinicId).length,
      2,
      'Re-login on PC2 must not create duplicate device rows'
    );
    console.log(
      '   ✔ PASS [Test L] PC2 activated Clinic B license, logged in as Secretary, downloaded Clinic B DB & registered device cleanly'
    );

    // =========================================================================
    // TEST M — Verify Previous Local Clinic A Backup Remains Fully Recoverable
    // =========================================================================
    const recoveryUserDataDir = path.join(tmpBase, 'pc2-recovery-verify');
    fs.mkdirSync(recoveryUserDataDir, { recursive: true });
    const restoreRes = database.restoreLocalClinicResetBackup(pc2ResetRes.jsonBackupPath, {
      userDataDir: recoveryUserDataDir,
    });
    assert.strictEqual(restoreRes.success, true, `Backup restore failed: ${restoreRes.error}`);
    assert.strictEqual(restoreRes.data.patients.length, 1);
    assert.strictEqual(restoreRes.data.patients[0].id, 'pat-local-clinic-a-1');
    assert.strictEqual(restoreRes.data.settings.clinicName, 'jfdnvn');
    assert.strictEqual(clientPC2.getLocalBoundClinic()?.clinicName, 'jfdnvn');
    assert.strictEqual(database.getPendingSyncQueue().length, 1);
    assert(
      fs.existsSync(path.join(recoveryUserDataDir, 'branding', 'logo_clinic_a.png')),
      'Restored backup must recover Clinic A branding assets'
    );
    console.log(
      '   ✔ PASS [Test M] Previous local Clinic A backup (.json/.sqlite + assets + sync queue) is 100% recoverable'
    );

    console.log('===================================================================');
    console.log('   ALL DEVICE RESET & LOCAL CLINIC RECOVERY TESTS PASSED (13/13)   ');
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
