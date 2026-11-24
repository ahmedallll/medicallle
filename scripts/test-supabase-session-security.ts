import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  extractJwtIat,
  extractJwtSessionId,
  resolveAuthenticatedContext,
} from '../supabase/functions/_shared/authContext.ts';
import { createClinicPublicHandler } from '../supabase/functions/clinic-public/handler.ts';
import { createClinicApiHandler } from '../supabase/functions/clinic-api/handler.ts';
import { normalizeSyncTableName, stripSensitiveUserObject } from '../supabase/functions/_shared/sanitize.ts';

console.log('===================================================================');
console.log('   MEDIFLOW DZ — SUPABASE SERVER-SIDE SESSION REGISTRY SECURITY    ');
console.log('===================================================================');

const rootDir = path.resolve('.');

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
    clinic_member_sessions: [],
    clinic_pending_device_authorizations: [],
    clinic_data: [],
    clinic_setup_authorizations: [],
    clinic_deleted_records: [],
    clinic_audit_log: [],
    clinic_auth_rate_limits: [],
  };

  const authUsersById = new Map<
    string,
    { id: string; email: string; password: string; banned_until?: string | null; user_metadata: Record<string, any> }
  >();
  const authUsersByEmail = new Map<string, string>();
  const tokens = new Map<string, { userId: string; sessionId: string }>();
  const refreshTokens = new Map<string, { userId: string; sessionId: string }>();
  const authSessions = new Map<
    string,
    { id: string; user_id: string; created_at: string; not_after: string | null }
  >();
  const revokedTokens = new Set<string>();

  let lastClockMs = Date.now();
  function nextMonotonicMs(): number {
    const now = Date.now();
    lastClockMs = now > lastClockMs ? now : lastClockMs + 1;
    return lastClockMs;
  }
  function nextMonotonicIso(): string {
    return new Date(nextMonotonicMs()).toISOString();
  }

  let injectMemberLookupError = false;
  let injectDeviceLookupError = false;
  let injectDeviceUpsertError = false;
  let injectSessionLookupError = false;
  let injectSessionTouchError = false;
  let injectDeviceTouchError = false;
  let onBeforeSessionActivityUpdate: (() => void) | null = null;
  let onBeforeDeviceActivityUpdate: (() => void) | null = null;
  let injectSessionRegisterError = false;
  let injectAuthSessionLookupError = false;
  let injectClinicDataSelectError = false;
  let injectUpdateUserMetaError = false;
  let injectLogoutRevokeError = false;
  let injectAuthDeleteUserError = false;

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

    const applyFilters = (rows: Array<Record<string, any>>) => rows.filter((r) => filters.every((fn) => fn(r)));

    const execute = async (): Promise<any> => {
      if (tableName === 'clinic_members' && op === 'select' && injectMemberLookupError) {
        return { data: null, error: { message: 'Simulated clinic_members DB failure' } };
      }
      if (tableName === 'clinic_devices' && op === 'select' && injectDeviceLookupError) {
        return { data: null, error: { message: 'Simulated clinic_devices DB failure' } };
      }
      if (tableName === 'clinic_devices' && op === 'upsert' && injectDeviceUpsertError) {
        return { data: null, error: { message: 'Simulated clinic_devices upsert failure' } };
      }
      if (tableName === 'clinic_member_sessions' && op === 'select' && injectSessionLookupError) {
        return { data: null, error: { message: 'Simulated clinic_member_sessions DB failure' } };
      }
      if (tableName === 'clinic_member_sessions' && op === 'update') {
        if (onBeforeSessionActivityUpdate) {
          const cb = onBeforeSessionActivityUpdate;
          onBeforeSessionActivityUpdate = null;
          cb();
        }
        if (injectSessionTouchError) {
          return { data: null, error: { message: 'Simulated clinic_member_sessions touch failure' } };
        }
      }
      if (tableName === 'clinic_devices' && op === 'update') {
        if (onBeforeDeviceActivityUpdate) {
          const cb = onBeforeDeviceActivityUpdate;
          onBeforeDeviceActivityUpdate = null;
          cb();
        }
        if (injectDeviceTouchError) {
          return { data: null, error: { message: 'Simulated clinic_devices touch failure' } };
        }
      }
      if (tableName === 'clinic_data' && op === 'select' && injectClinicDataSelectError) {
        return { data: null, error: { message: 'Simulated clinic_data load failure' } };
      }

      const arr = tables[tableName] || (tables[tableName] = []);

      if (op === 'insert') {
        const items = Array.isArray(payloadData) ? payloadData : [payloadData];
        const inserted: any[] = [];
        for (const item of items) {
          const clone = structuredClone(item);
          if (!clone.created_at) clone.created_at = nextMonotonicIso();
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
              ? arr.findIndex((r) => r.clinic_id === item.clinic_id && r.device_id === item.device_id)
              : tableName === 'clinic_auth_rate_limits'
              ? arr.findIndex((r) => r.bucket_key === item.bucket_key)
              : arr.findIndex((r) => r.id && r.id === item.id);
          if (idx !== -1) arr[idx] = { ...arr[idx], ...structuredClone(item) };
          else arr.push(structuredClone(item));
        }
        return { data: items, error: null };
      }

      if (op === 'update') {
        const matched = applyFilters(arr);
        for (const r of matched) Object.assign(r, structuredClone(payloadData));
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
      if (limitNum !== null) matched = matched.slice(0, limitNum);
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
      neq(col: string, val: any) {
        filters.push((r) => r[col] !== val);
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
            return { data: { user: null }, error: { message: 'Simulated updateUserById failure' } };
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
          revokedTokens.add(jwt);
          return { error: null };
        },
      },
      async signInWithPassword({ email, password }: any) {
        const uid = authUsersByEmail.get(email);
        const rec = uid ? authUsersById.get(uid) : null;
        if (!rec || rec.password !== password) {
          return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
        }
        if (rec.banned_until && Date.parse(rec.banned_until) > Date.now()) {
          return { data: { user: null, session: null }, error: { message: 'User is banned' } };
        }
        const sessionId = crypto.randomUUID();
        const createdAt = nextMonotonicIso();
        const nowSec = Math.floor(Date.now() / 1000);
        authSessions.set(sessionId, {
          id: sessionId,
          user_id: rec.id,
          created_at: createdAt,
          not_after: null,
        });
        const accessToken = createFakeJwt({
          sub: rec.id,
          role: 'authenticated',
          session_id: sessionId,
          iat: nowSec,
          exp: nowSec + 3600,
        });
        const refreshToken = `ref-${sessionId}-${crypto.randomUUID().slice(0, 8)}`;
        tokens.set(accessToken, { userId: rec.id, sessionId });
        refreshTokens.set(refreshToken, { userId: rec.id, sessionId });
        return {
          data: {
            user: structuredClone(rec),
            session: {
              access_token: accessToken,
              refresh_token: refreshToken,
              expires_at: nowSec + 3600,
            },
          },
          error: null,
        };
      },
      async refreshSession({ refresh_token }: { refresh_token: string }) {
        const refInfo = refreshTokens.get(String(refresh_token || ''));
        if (!refInfo) return { data: { user: null, session: null }, error: { message: 'Invalid refresh token' } };
        const rec = authUsersById.get(refInfo.userId);
        if (!rec) return { data: { user: null, session: null }, error: { message: 'User missing' } };
        if (rec.banned_until && Date.parse(rec.banned_until) > Date.now()) {
          return { data: { user: null, session: null }, error: { message: 'User is banned' } };
        }
        // GoTrue refresh mints a NEW JWT with newer iat, SAME session_id, zero clinic_member_sessions writes
        const nowSec = Math.floor(Date.now() / 1000) + 120;
        const accessToken = createFakeJwt({
          sub: rec.id,
          role: 'authenticated',
          session_id: refInfo.sessionId,
          iat: nowSec,
          exp: nowSec + 3600,
        });
        tokens.set(accessToken, { userId: rec.id, sessionId: refInfo.sessionId });
        return {
          data: {
            user: structuredClone(rec),
            session: {
              access_token: accessToken,
              refresh_token,
              expires_at: nowSec + 3600,
            },
          },
          error: null,
        };
      },
      async getUser(jwt: string) {
        if (revokedTokens.has(jwt)) return { data: { user: null }, error: { message: 'Session revoked' } };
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
    async rpc(fnName: string, params: Record<string, any>) {
      const nowIso = nextMonotonicIso();
      const buildClinicUsersProjectionMock = (clinicId: string) =>
        tables.clinic_members
          .filter((m) => m.clinic_id === clinicId && !m.pending_deletion)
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
        const authRow = tables.clinic_setup_authorizations.find(
          (a) => a.token === params.p_setup_token && a.license_key === cleanKey && (a.used_at ?? null) === null
        );
        if (!authRow) return { data: { success: false, error: 'Setup token invalide.' }, error: null };
        authRow.used_at = nowIso;
        const setupEdition =
          String(params.p_edition || authRow.edition || '').trim().toUpperCase() === 'SINGLE_USER'
            ? 'SINGLE_USER'
            : 'MULTI_USER';
        tables.clinics.push({
          id: params.p_clinic_id,
          license_key: cleanKey,
          clinic_name: params.p_clinic_name,
          doctor_name: params.p_doctor_name,
          specialty: params.p_specialty,
          edition: setupEdition,
          settings_json: {
            ...(params.p_settings_json && typeof params.p_settings_json === 'object' ? structuredClone(params.p_settings_json) : {}),
            edition: setupEdition,
          },
          owner_admin_user_id: params.p_admin_id,
          created_at: nowIso,
          updated_at: nowIso,
        });
        tables.clinic_licenses.push({
          id: params.p_license_id,
          clinic_id: params.p_clinic_id,
          license_key: cleanKey,
          edition: setupEdition,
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
          pending_deletion: false,
          requires_password_change: false,
          data_json: { id: params.p_admin_id, username: params.p_admin_username, role: 'ADMIN', isActive: true },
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
        cleanDb.settings = { ...(cleanDb.settings || {}), edition: setupEdition };
        tables.clinic_data.push({
          clinic_id: params.p_clinic_id,
          database_data: cleanDb,
          version: 1,
          updated_at: nowIso,
          updated_by: params.p_admin_id,
        });
        return { data: { success: true, edition: setupEdition, version: 1, databaseData: cleanDb }, error: null };
      }

      if (fnName === 'sync_clinic_edition_from_worker_tx') {
        const cleanKey = String(params.p_license_key || '').trim().toUpperCase();
        const clinic = tables.clinics.find(
          (c) => c.id === params.p_clinic_id && String(c.license_key || '').toUpperCase() === cleanKey
        );
        if (!clinic) {
          return { data: { success: false, statusCode: 404, error: 'Clinique introuvable.' }, error: null };
        }
        const prevEdition =
          String(clinic.edition || '').trim().toUpperCase() === 'SINGLE_USER' ? 'SINGLE_USER' : 'MULTI_USER';
        const nextEdition =
          String(params.p_edition || '').trim().toUpperCase() === 'SINGLE_USER' ? 'SINGLE_USER' : 'MULTI_USER';
        const changed = prevEdition !== nextEdition;
        clinic.edition = nextEdition;
        clinic.settings_json = { ...(clinic.settings_json || {}), edition: nextEdition };
        clinic.updated_at = nowIso;
        for (const lic of tables.clinic_licenses) {
          if (lic.clinic_id === params.p_clinic_id && String(lic.license_key || '').toUpperCase() === cleanKey) {
            lic.edition = nextEdition;
            if (params.p_license_type) lic.license_type = params.p_license_type;
            if (params.p_license_status) lic.status = params.p_license_status;
            if (params.p_license_expires_at !== undefined || params.p_license_type === 'lifetime') {
              lic.expires_at = params.p_license_expires_at ?? null;
            }
            lic.last_verified_at = nowIso;
          }
        }
        const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id);
        let newVersion = dataRow?.version || 1;
        if (dataRow) {
          dataRow.database_data = {
            ...(dataRow.database_data || {}),
            settings: {
              ...((dataRow.database_data && dataRow.database_data.settings) || {}),
              edition: nextEdition,
            },
          };
          if (changed) {
            newVersion += 1;
            dataRow.version = newVersion;
          }
          dataRow.updated_at = nowIso;
        }
        if (changed && nextEdition === 'SINGLE_USER') {
          for (const s of tables.clinic_member_sessions) {
            if (s.clinic_id === params.p_clinic_id && s.revoked_at == null && s.member_id !== clinic.owner_admin_user_id) {
              s.revoked_at = nowIso;
            }
          }
        }
        return {
          data: {
            success: true,
            changed,
            previousEdition: prevEdition,
            edition: nextEdition,
            version: newVersion,
          },
          error: null,
        };
      }

      if (fnName === 'upsert_pending_device_authorization_tx') {
        const cleanClinicId = String(params.p_clinic_id || '').trim();
        const cleanKey = String(params.p_license_key || '').trim().toUpperCase();
        const cleanDev = String(params.p_device_id || '').trim();
        const devRow = tables.clinic_devices.find((d) => d.clinic_id === cleanClinicId && d.device_id === cleanDev);
        if (devRow && devRow.status === 'revoked') {
          return { data: { success: false, isRevoked: true, error: 'Appareil révoqué.' }, error: null };
        }
        const expiresIso = new Date(Date.now() + (Number(params.p_ttl_seconds) || 1800) * 1000).toISOString();
        const idx = tables.clinic_pending_device_authorizations.findIndex(
          (p) => p.clinic_id === cleanClinicId && p.device_id === cleanDev
        );
        const row = {
          id: `pda-${crypto.randomUUID().slice(0, 8)}`,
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
        if (idx !== -1) tables.clinic_pending_device_authorizations[idx] = row;
        else tables.clinic_pending_device_authorizations.push(row);
        return { data: { success: true, authorization: structuredClone(row) }, error: null };
      }

      if (fnName === 'authorize_clinic_device_tx') {
        if (injectDeviceUpsertError) return { data: null, error: { message: 'Simulated device TX fail' } };
        const cleanClinicId = String(params.p_clinic_id || '').trim();
        const cleanKey = String(params.p_license_key || '').trim().toUpperCase();
        const cleanDev = String(params.p_device_id || '').trim();
        const cleanMemberId = String(params.p_member_id || '').trim();
        const devIdx = tables.clinic_devices.findIndex((d) => d.clinic_id === cleanClinicId && d.device_id === cleanDev);
        const existingDev = devIdx !== -1 ? tables.clinic_devices[devIdx] : null;
        if (existingDev && existingDev.status === 'revoked') {
          return { data: { success: false, isRevoked: true, error: 'Appareil révoqué.' }, error: null };
        }
        if (!existingDev || existingDev.status !== 'active') {
          const pending = tables.clinic_pending_device_authorizations.find(
            (p) => p.clinic_id === cleanClinicId && p.device_id === cleanDev && p.consumed_at == null
          );
          if (!pending) return { data: { success: false, errorCode: 'PENDING_AUTH_MISSING', error: 'Missing' }, error: null };
          pending.consumed_at = nowIso;
          pending.consumed_by_member_id = cleanMemberId;
        }
        const upsertedDev = {
          id: existingDev?.id || params.p_device_row_id,
          clinic_id: cleanClinicId,
          device_id: cleanDev,
          member_id: cleanMemberId,
          last_username: params.p_username,
          last_user_display_name: params.p_display_name,
          device_name: params.p_device_name,
          registered_at: existingDev?.registered_at || nowIso,
          last_activity_at: nowIso,
          last_verified_at: nowIso,
          status: 'active',
          created_at: existingDev?.created_at || nowIso,
        };
        if (devIdx !== -1) tables.clinic_devices[devIdx] = upsertedDev;
        else tables.clinic_devices.push(upsertedDev);
        return { data: { success: true, device: structuredClone(upsertedDev) }, error: null };
      }

      if (fnName === 'register_clinic_member_session_tx') {
        if (injectSessionRegisterError) {
          return { data: null, error: { message: 'Simulated register_clinic_member_session_tx failure' } };
        }
        const cleanSid = String(params.p_session_id || '').trim();
        const cleanAuthId = String(params.p_auth_user_id || '').trim();
        const cleanClinicId = String(params.p_clinic_id || '').trim();
        const cleanMemberId = String(params.p_member_id || '').trim();
        const cleanDeviceId = String(params.p_device_id || '').trim();
        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (!uuidRegex.test(cleanSid)) {
          return { data: { success: false, statusCode: 403, error: 'Identifiant de session Auth invalide.' }, error: null };
        }
        return withClinicLock(cleanClinicId, async () => {
          const member = tables.clinic_members.find((m) => m.clinic_id === cleanClinicId && m.id === cleanMemberId);
          if (!member || !member.is_active || member.pending_deletion || member.auth_user_id !== cleanAuthId) {
            return { data: { success: false, statusCode: 403, error: 'Invalid member' }, error: null };
          }
          const clinicRow = tables.clinics.find((c) => c.id === cleanClinicId);
          if (clinicRow && String(clinicRow.edition || '').trim().toUpperCase() === 'SINGLE_USER') {
            const isOwner = clinicRow.owner_admin_user_id
              ? member.id === clinicRow.owner_admin_user_id
              : member.role === 'ADMIN';
            if (!isOwner) {
              return { data: { success: false, statusCode: 403, error: 'Edition SINGLE_USER owner only' }, error: null };
            }
          }
          const dev = tables.clinic_devices.find((d) => d.clinic_id === cleanClinicId && d.device_id === cleanDeviceId);
          if (!dev || dev.status !== 'active' || dev.member_id !== member.id) {
            return { data: { success: false, statusCode: 403, error: 'Device not bound to member' }, error: null };
          }
          if (injectAuthSessionLookupError) {
            return { data: { success: false, statusCode: 503, error: 'Impossible de vérifier auth.sessions' }, error: null };
          }
          const authSess = authSessions.get(cleanSid);
          if (!authSess || authSess.user_id !== cleanAuthId) {
            return { data: { success: false, statusCode: 403, error: 'Auth session missing or user mismatch' }, error: null };
          }
          if (authSess.not_after && Date.parse(authSess.not_after) <= Date.parse(nowIso)) {
            return { data: { success: false, statusCode: 403, error: 'Auth session expired' }, error: null };
          }
          if (member.session_revoked_at && Date.parse(authSess.created_at) <= Date.parse(String(member.session_revoked_at))) {
            return { data: { success: false, statusCode: 403, error: 'Auth session created before/at session_revoked_at' }, error: null };
          }
          if (tables.clinic_member_sessions.some((s) => s.session_id === cleanSid)) {
            return { data: { success: false, statusCode: 409, error: 'Duplicate session_id' }, error: null };
          }
          for (const s of tables.clinic_member_sessions) {
            if (s.clinic_id === cleanClinicId && s.device_id === cleanDeviceId && s.session_id !== cleanSid && s.revoked_at == null) {
              s.revoked_at = nowIso;
            }
          }
          const issuedAt = authSess.created_at;
          tables.clinic_member_sessions.push({
            session_id: cleanSid,
            auth_user_id: cleanAuthId,
            clinic_id: cleanClinicId,
            member_id: cleanMemberId,
            device_id: cleanDeviceId,
            issued_at: issuedAt,
            revoked_at: null,
            created_at: nowIso,
            last_activity_at: nowIso,
          });
          return { data: { success: true, sessionId: cleanSid, issuedAt }, error: null };
        });
      }

      if (fnName === 'revoke_clinic_member_session_tx') {
        const row = tables.clinic_member_sessions.find(
          (s) =>
            s.session_id === params.p_session_id &&
            s.auth_user_id === params.p_auth_user_id &&
            s.clinic_id === params.p_clinic_id &&
            s.member_id === params.p_member_id &&
            s.device_id === params.p_device_id
        );
        if (!row) return { data: { success: false, statusCode: 404, error: 'Session not found' }, error: null };
        row.revoked_at = row.revoked_at || nowIso;
        return { data: { success: true, revokedAt: nowIso }, error: null };
      }

      if (fnName === 'revoke_clinic_device_sessions_tx') {
        let count = 0;
        for (const s of tables.clinic_member_sessions) {
          if (s.clinic_id === params.p_clinic_id && s.device_id === params.p_device_id && s.revoked_at == null) {
            s.revoked_at = nowIso;
            count++;
          }
        }
        return { data: { success: true, revokedCount: count }, error: null };
      }

      if (fnName === 'create_clinic_member_tx') {
        const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id);
        if (clinic && String(clinic.edition || '').trim().toUpperCase() === 'SINGLE_USER') {
          return { data: { success: false, statusCode: 403, code: 'EDITION_SINGLE_USER', error: 'Edition SOLO' }, error: null };
        }
        const cleanUsername = String(params.p_username || '').trim().toLowerCase();
        const cleanRole = String(params.p_role || '').trim().toUpperCase();
        const userObj = {
          id: params.p_new_member_id,
          username: cleanUsername,
          displayName: params.p_display_name || cleanUsername,
          role: cleanRole,
          isActive: true,
          mustChangePassword: Boolean(params.p_requires_password_change),
          createdAt: nowIso,
        };
        tables.clinic_members.push({
          id: params.p_new_member_id,
          clinic_id: params.p_clinic_id,
          auth_user_id: params.p_auth_user_id,
          internal_auth_email: params.p_internal_auth_email,
          username: cleanUsername,
          display_name: userObj.displayName,
          role: cleanRole,
          is_active: true,
          pending_deletion: false,
          requires_password_change: Boolean(params.p_requires_password_change),
          data_json: userObj,
          created_at: nowIso,
          updated_at: nowIso,
        });
        const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id)!;
        dataRow.database_data.users = buildClinicUsersProjectionMock(params.p_clinic_id);
        dataRow.version++;
        return { data: { success: true, user: userObj, version: dataRow.version }, error: null };
      }

      if (fnName === 'toggle_clinic_member_active_tx') {
        return withClinicLock(params.p_clinic_id, async () => {
          const target = tables.clinic_members.find(
            (m) => m.clinic_id === params.p_clinic_id && m.id === params.p_target_member_id
          );
          if (!target) return { data: { success: false, statusCode: 404, error: 'Not found' }, error: null };
          const previousIsActive = Boolean(target.is_active);
          const nextActive = Boolean(params.p_is_active);
          target.is_active = nextActive;
          if (!nextActive) {
            target.session_revoked_at = nowIso;
            for (const d of tables.clinic_devices) {
              if (d.clinic_id === params.p_clinic_id && d.member_id === target.id) d.member_id = null;
            }
          } else if (!previousIsActive) {
            const prevRevMs = target.session_revoked_at ? Date.parse(String(target.session_revoked_at)) : 0;
            target.session_revoked_at = new Date(Math.max(Number.isFinite(prevRevMs) ? prevRevMs : 0, Date.parse(nowIso))).toISOString();
          }
          if (!nextActive || !previousIsActive) {
            for (const s of tables.clinic_member_sessions) {
              if (s.clinic_id === params.p_clinic_id && s.member_id === target.id && s.revoked_at == null) {
                s.revoked_at = nowIso;
              }
            }
          }
          target.data_json = { ...(target.data_json || {}), isActive: nextActive };
          const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id)!;
          dataRow.version++;
          return {
            data: {
              success: true,
              authUserId: target.auth_user_id,
              username: target.username,
              role: target.role,
              previousIsActive,
              isActive: nextActive,
              version: dataRow.version,
            },
            error: null,
          };
        });
      }

      if (fnName === 'begin_clinic_member_deletion_tx') {
        const target = tables.clinic_members.find(
          (m) => m.clinic_id === params.p_clinic_id && m.id === params.p_target_member_id
        )!;
        target.is_active = false;
        target.pending_deletion = true;
        target.session_revoked_at = target.session_revoked_at || nowIso;
        for (const s of tables.clinic_member_sessions) {
          if (s.clinic_id === params.p_clinic_id && s.member_id === target.id && s.revoked_at == null) {
            s.revoked_at = nowIso;
          }
        }
        for (const d of tables.clinic_devices) {
          if (d.clinic_id === params.p_clinic_id && d.member_id === target.id) d.member_id = null;
        }
        const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id)!;
        dataRow.version++;
        return { data: { success: true, authUserId: target.auth_user_id, version: dataRow.version }, error: null };
      }

      if (fnName === 'finalize_clinic_member_deletion_tx') {
        const idx = tables.clinic_members.findIndex(
          (m) => m.clinic_id === params.p_clinic_id && m.id === params.p_target_member_id
        );
        const [removed] = tables.clinic_members.splice(idx, 1);
        return { data: { success: true, username: removed?.username }, error: null };
      }

      if (fnName === 'update_clinic_member_password_state_tx') {
        const target = tables.clinic_members.find(
          (m) => m.clinic_id === params.p_clinic_id && m.id === params.p_target_member_id
        )!;
        target.requires_password_change = Boolean(params.p_requires_password_change);
        if (params.p_mark_sessions_revoked) {
          target.session_revoked_at = nowIso;
          for (const s of tables.clinic_member_sessions) {
            if (s.clinic_id === params.p_clinic_id && s.member_id === target.id && s.revoked_at == null) {
              s.revoked_at = nowIso;
            }
          }
        } else if (params.p_preserve_session_id) {
          for (const s of tables.clinic_member_sessions) {
            if (
              s.clinic_id === params.p_clinic_id &&
              s.member_id === target.id &&
              s.session_id !== params.p_preserve_session_id &&
              s.revoked_at == null
            ) {
              s.revoked_at = nowIso;
            }
          }
        }
        const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id)!;
        dataRow.version++;
        return { data: { success: true, version: dataRow.version }, error: null };
      }

      if (fnName === 'sync_clinic_data_atomic') {
        const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id);
        const authEdition =
          clinic && String(clinic.edition || '').trim().toUpperCase() === 'SINGLE_USER' ? 'SINGLE_USER' : 'MULTI_USER';
        const row = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id)!;
        const merged = structuredClone(row.database_data || {});
        for (const key of allowedTables) {
          if (key === 'users') continue;
          merged[key] = mergeJsonbArray(params.p_clinic_id, key, row.database_data?.[key], params.p_incoming_db?.[key]);
        }
        merged.users = buildClinicUsersProjectionMock(params.p_clinic_id);
        merged.settings = { ...(row.database_data?.settings || {}), edition: authEdition };
        row.database_data = merged;
        row.version = (row.version || 1) + 1;
        return { data: { success: true, edition: authEdition, version: row.version, data: merged, deletedRecords: [] }, error: null };
      }

      return { data: null, error: { message: `Unknown RPC ${fnName}` } };
    },
  };

  return {
    client: supabaseClient,
    tables,
    tokens,
    refreshTokens,
    authSessions,
    revokedTokens,
    authUsersById,
    nextMonotonicIso,
    setInjectMemberLookupError: (v: boolean) => { injectMemberLookupError = v; },
    setInjectDeviceLookupError: (v: boolean) => { injectDeviceLookupError = v; },
    setInjectDeviceUpsertError: (v: boolean) => { injectDeviceUpsertError = v; },
    setInjectSessionLookupError: (v: boolean) => { injectSessionLookupError = v; },
    setInjectSessionTouchError: (v: boolean) => { injectSessionTouchError = v; },
    setInjectDeviceTouchError: (v: boolean) => { injectDeviceTouchError = v; },
    setOnBeforeSessionActivityUpdate: (cb: (() => void) | null) => { onBeforeSessionActivityUpdate = cb; },
    setOnBeforeDeviceActivityUpdate: (cb: (() => void) | null) => { onBeforeDeviceActivityUpdate = cb; },
    setInjectSessionRegisterError: (v: boolean) => { injectSessionRegisterError = v; },
    setInjectAuthSessionLookupError: (v: boolean) => { injectAuthSessionLookupError = v; },
    setInjectClinicDataSelectError: (v: boolean) => { injectClinicDataSelectError = v; },
    setInjectUpdateUserMetaError: (v: boolean) => { injectUpdateUserMetaError = v; },
    setInjectLogoutRevokeError: (v: boolean) => { injectLogoutRevokeError = v; },
    setInjectAuthDeleteUserError: (v: boolean) => { injectAuthDeleteUserError = v; },
  };
}

async function runTests() {
  const backend = createInMemorySupabaseBackend();
  const activatedDevices = new Map<string, Set<string>>();

  const mockWorkerFetch: typeof fetch = async (url: any, init: any = {}) => {
    const urlStr = String(url || '');
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const key = String(body?.licenseKey || '').trim().toUpperCase();
    const devId = String(body?.deviceId || '').trim();
    let set = activatedDevices.get(key);
    if (!set) {
      set = new Set<string>();
      activatedDevices.set(key, set);
    }
    if (urlStr.endsWith('/activate') && devId) set.add(devId);
    if (urlStr.endsWith('/verify') && !set.has(devId)) {
      return new Response(JSON.stringify({ valid: false, error: 'Non activé' }), { status: 403 });
    }
    return new Response(
      JSON.stringify({
        valid: true,
        edition: 'MULTI_USER',
        editionName: 'MediFlow DZ CLINIC',
        licenseType: 'multi-device',
        status: 'active',
        expiresAt: '2099-12-31T23:59:59Z',
        maxDevices: 10,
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

  // [A] Unit tests for JWT claim extractors (no sid fallback!)
  const sidOnlyJwt = createFakeJwt({ sub: 'u1', sid: 'legacy-sid', session_id: 'real-sid', iat: 1700000000 });
  const missingSessionIdJwt = createFakeJwt({ sub: 'u1', sid: 'legacy-sid-only', iat: 1700000000 });
  const missingIatJwt = createFakeJwt({ sub: 'u1', session_id: 'real-sid' });
  assert.strictEqual(extractJwtSessionId(sidOnlyJwt), 'real-sid');
  assert.strictEqual(extractJwtSessionId(missingSessionIdJwt), null, 'Must NOT accept sid fallback');
  assert.strictEqual(extractJwtIat(sidOnlyJwt), 1700000000);
  assert.strictEqual(extractJwtIat(missingIatJwt), null);
  console.log('   ✔ PASS [1/5] Strict JWT session_id & iat extraction (zero sid fallback)');

  // [B] Setup Clinic, Admin, and Employees
  const licKey = 'MFDZ-SESS-REG-2026';
  const actAdmin = await callPublic('/license/activate', { licenseKey: licKey, deviceId: 'DEV-ADM', deviceName: 'PC-Admin' });
  assert.strictEqual(actAdmin.status, 200);
  const setupRes = await callPublic('/clinic/setup', {
    licenseKey: licKey,
    deviceId: 'DEV-ADM',
    deviceName: 'PC-Admin',
    setupAuthorizationToken: actAdmin.data.setupAuthorizationToken,
    clinic: { clinicName: 'Clinique Sécurisée', doctorName: 'Dr. Hakim', specialty: 'Cardiologie' },
    admin: { username: 'admin', password: 'AdminStrongPassword#1', fullName: 'Dr. Hakim' },
  });
  assert.strictEqual(setupRes.status, 200);
  const clinicId = setupRes.data.clinic.id;
  const adminToken = setupRes.data.sessionToken;
  assert.strictEqual(backend.tables.clinic_member_sessions.length, 1, 'Setup must register admin session in clinic_member_sessions');

  const secRes = await callApi(
    '/users/create',
    'POST',
    { user: { username: 'nadia', displayName: 'Nadia Sec', role: 'SECRETARY' }, password: 'NadiaStrongPassword#1' },
    adminToken,
    'DEV-ADM'
  );
  assert.strictEqual(secRes.status, 200);
  const nadiaId = secRes.data.user.id;
  const nadiaAuthId = backend.tables.clinic_members.find((m) => m.id === nadiaId)!.auth_user_id;

  const docRes = await callApi(
    '/users/create',
    'POST',
    { user: { username: 'dr_samira', displayName: 'Dr. Samira', role: 'DOCTOR' }, password: 'SamiraStrongPassword#1' },
    adminToken,
    'DEV-ADM'
  );
  assert.strictEqual(docRes.status, 200);
  const samiraId = docRes.data.user.id;

  for (const devId of ['DEV-PC1', 'DEV-PC2', 'DEV-PC3']) {
    const a = await callPublic('/license/activate', { licenseKey: licKey, deviceId: devId, deviceName: devId });
    assert.strictEqual(a.status, 200);
  }

  // Test post-device-bind session registration fail-closed rollback
  const revCountBefore = backend.revokedTokens.size;
  const sessCountBefore = backend.tables.clinic_member_sessions.length;
  backend.setInjectSessionRegisterError(true);
  const failReg = await callPublic('/auth/login', {
    licenseKey: licKey,
    username: 'nadia',
    password: 'NadiaStrongPassword#1',
    deviceId: 'DEV-PC1',
    deviceName: 'PC-1',
  });
  backend.setInjectSessionRegisterError(false);
  assert.strictEqual(failReg.status, 503);
  assert.strictEqual(failReg.data.token, undefined);
  assert.strictEqual(backend.revokedTokens.size, revCountBefore + 1);
  assert.strictEqual(backend.tables.clinic_member_sessions.length, sessCountBefore);

  // Clean login on DEV-PC1
  const login1 = await callPublic('/auth/login', {
    licenseKey: licKey,
    username: 'nadia',
    password: 'NadiaStrongPassword#1',
    deviceId: 'DEV-PC1',
    deviceName: 'PC-1',
  });
  assert.strictEqual(login1.status, 200);
  const tok1 = login1.data.token;
  const ref1 = login1.data.refreshToken;
  const sid1 = extractJwtSessionId(tok1)!;
  assert.strictEqual((await callApi('/data', 'GET', null, tok1, 'DEV-PC1')).status, 200);
  console.log('   ✔ PASS [2/5] Clinic setup, member creation & fail-closed session registration');

  // [C] Scenarios 1, 2, 3, 4, 5, 6
  // 1) Deactivate -> old JWT rejected across protected routes (401 when Auth ban active, 403 at DB layer)
  assert.strictEqual((await callApi('/users/toggle-active', 'POST', { userId: nadiaId, isActive: false }, adminToken, 'DEV-ADM')).status, 200);
  assert([401, 403].includes((await callApi('/data', 'GET', null, tok1, 'DEV-PC1')).status));
  assert([401, 403].includes((await callApi('/data/sync', 'POST', { databaseData: {} }, tok1, 'DEV-PC1')).status));
  assert([401, 403].includes((await callApi('/validate-session', 'POST', {}, tok1, 'DEV-PC1')).status));

  // 2) Reactivate (unbans Auth user) -> old JWT STILL strictly rejected with 403 at clinic_member_sessions layer
  assert.strictEqual((await callApi('/users/toggle-active', 'POST', { userId: nadiaId, isActive: true }, adminToken, 'DEV-ADM')).status, 200);
  assert.strictEqual((await callApi('/data', 'GET', null, tok1, 'DEV-PC1')).status, 403);

  // 3) Old refresh token mints new JWT (same session_id, newer iat) after reactivation -> STILL rejected
  const refreshed = await backend.client.auth.refreshSession({ refresh_token: ref1 });
  assert.strictEqual(refreshed.error, null);
  const refTok1 = refreshed.data.session.access_token;
  assert.strictEqual(extractJwtSessionId(refTok1), sid1);
  assert.strictEqual((await callApi('/data', 'GET', null, refTok1, 'DEV-PC1')).status, 403);
  assert.strictEqual((await callApi('/data/sync', 'POST', { databaseData: {} }, refTok1, 'DEV-PC1')).status, 403);

  // 6a) Tampering user_metadata CANNOT resurrect revoked or forged sessions
  const nadiaAuth = backend.authUsersById.get(nadiaAuthId)!;
  const forgedSid = `sid-forged-${crypto.randomUUID()}`;
  const forgedJwt = createFakeJwt({ sub: nadiaAuthId, role: 'authenticated', session_id: forgedSid, iat: Math.floor(Date.now() / 1000) });
  backend.tokens.set(forgedJwt, { userId: nadiaAuthId, sessionId: forgedSid });
  nadiaAuth.user_metadata = {
    session_devices: { [sid1]: 'DEV-PC1', [forgedSid]: 'DEV-PC1' },
    sessions_invalidated_at: '1970-01-01T00:00:00Z',
    bound_device_id: 'DEV-PC1',
  };
  assert.strictEqual((await callApi('/data', 'GET', null, tok1, 'DEV-PC1')).status, 403);
  assert.strictEqual((await callApi('/data', 'GET', null, refTok1, 'DEV-PC1')).status, 403);
  assert.strictEqual((await callApi('/data', 'GET', null, forgedJwt, 'DEV-PC1')).status, 403);

  // Missing session_id JWT & missing iat JWT rejected cleanly (401)
  const noSidJwt = createFakeJwt({ sub: nadiaAuthId, role: 'authenticated', sid: sid1, iat: Math.floor(Date.now() / 1000) });
  backend.tokens.set(noSidJwt, { userId: nadiaAuthId, sessionId: sid1 });
  assert.strictEqual((await callApi('/data', 'GET', null, noSidJwt, 'DEV-PC1')).status, 401);

  // 4) Fresh explicit login after reactivation -> new session_id, succeeds while old/refreshed stay rejected
  const login2 = await callPublic('/auth/login', {
    licenseKey: licKey,
    username: 'nadia',
    password: 'NadiaStrongPassword#1',
    deviceId: 'DEV-PC1',
    deviceName: 'PC-1',
  });
  assert.strictEqual(login2.status, 200);
  const tok2 = login2.data.token;
  const sid2 = extractJwtSessionId(tok2)!;
  assert.notStrictEqual(sid2, sid1);
  assert.strictEqual((await callApi('/data', 'GET', null, tok2, 'DEV-PC1')).status, 200);
  assert.strictEqual((await callApi('/data', 'GET', null, tok1, 'DEV-PC1')).status, 403);
  assert.strictEqual((await callApi('/data', 'GET', null, refTok1, 'DEV-PC1')).status, 403);

  // 6b) Hostile future sessions_invalidated_at or wrong bound_device_id in user_metadata ignored completely
  nadiaAuth.user_metadata = { sessions_invalidated_at: '2099-01-01T00:00:00Z', bound_device_id: 'DEV-FAKE' };
  assert.strictEqual((await callApi('/data', 'GET', null, tok2, 'DEV-PC1')).status, 200);

  // 5) Same-second revocation edge case (strict > required, NO same-second exemption!)
  const nadiaMem = backend.tables.clinic_members.find((m) => m.id === nadiaId)!;
  const sess2Row = backend.tables.clinic_member_sessions.find((s) => s.session_id === sid2)!;
  nadiaMem.session_revoked_at = sess2Row.issued_at;
  assert.strictEqual((await callApi('/data', 'GET', null, tok2, 'DEV-PC1')).status, 403, 'Equal timestamp must fail');
  // Fresh explicit login succeeds even if member.session_revoked_at >= wall clock
  const login2Fresh = await callPublic('/auth/login', {
    licenseKey: licKey,
    username: 'nadia',
    password: 'NadiaStrongPassword#1',
    deviceId: 'DEV-PC1',
    deviceName: 'PC-1',
  });
  assert.strictEqual(login2Fresh.status, 200);
  const tok2Fresh = login2Fresh.data.token;
  assert.strictEqual((await callApi('/data', 'GET', null, tok2Fresh, 'DEV-PC1')).status, 200);
  assert(sess2Row.revoked_at !== null);

  // Fail-closed 503 on DB lookup & touch failures in resolveAuthenticatedContext
  backend.setInjectSessionLookupError(true);
  assert.strictEqual((await callApi('/data', 'GET', null, tok2Fresh, 'DEV-PC1')).status, 503);
  backend.setInjectSessionLookupError(false);

  backend.setInjectSessionTouchError(true);
  assert.strictEqual((await callApi('/data', 'GET', null, tok2Fresh, 'DEV-PC1')).status, 503);
  backend.setInjectSessionTouchError(false);

  backend.setInjectDeviceTouchError(true);
  assert.strictEqual((await callApi('/data', 'GET', null, tok2Fresh, 'DEV-PC1')).status, 503);
  backend.setInjectDeviceTouchError(false);

  // Concurrent revocation regression 1: session revoked between initial validation and activity update
  const sid2Fresh = extractJwtSessionId(tok2Fresh)!;
  const sess2FreshRow = backend.tables.clinic_member_sessions.find((s) => s.session_id === sid2Fresh)!;
  const prevSessActivity = sess2FreshRow.last_activity_at;
  backend.setOnBeforeSessionActivityUpdate(() => {
    sess2FreshRow.revoked_at = backend.nextMonotonicIso();
  });
  const concurrentSessRevRes = await callApi('/data', 'GET', null, tok2Fresh, 'DEV-PC1');
  assert.strictEqual(concurrentSessRevRes.status, 403, 'Session revoked before activity update must return 403');
  assert.strictEqual(
    sess2FreshRow.last_activity_at,
    prevSessActivity,
    'Revoked session must not have last_activity_at updated'
  );

  // Fresh login on DEV-PC1 for concurrent device revocation / reassignment regression tests
  const loginConcDev = await callPublic('/auth/login', {
    licenseKey: licKey,
    username: 'nadia',
    password: 'NadiaStrongPassword#1',
    deviceId: 'DEV-PC1',
    deviceName: 'PC-1',
  });
  assert.strictEqual(loginConcDev.status, 200);
  const tokConcDev = loginConcDev.data.token;
  const pc1DevRow = backend.tables.clinic_devices.find(
    (d) => d.clinic_id === clinicId && d.device_id === 'DEV-PC1'
  )!;

  // Concurrent revocation regression 2a: device reassigned between initial validation and activity update
  const prevDevActivityReassign = pc1DevRow.last_activity_at;
  backend.setOnBeforeDeviceActivityUpdate(() => {
    pc1DevRow.member_id = samiraId;
  });
  const concurrentDevReassignRes = await callApi('/data', 'GET', null, tokConcDev, 'DEV-PC1');
  assert.strictEqual(
    concurrentDevReassignRes.status,
    403,
    'Device reassigned before activity update must return 403'
  );
  assert.strictEqual(
    pc1DevRow.last_activity_at,
    prevDevActivityReassign,
    'Reassigned device must not have last_activity_at updated'
  );

  // Restore DEV-PC1 ownership to Nadia, then test concurrent device revocation between validation & touch
  pc1DevRow.member_id = nadiaId;
  const prevDevActivityRevoke = pc1DevRow.last_activity_at;
  backend.setOnBeforeDeviceActivityUpdate(() => {
    pc1DevRow.status = 'revoked';
  });
  const concurrentDevRevokeRes = await callApi('/data', 'GET', null, tokConcDev, 'DEV-PC1');
  assert.strictEqual(
    concurrentDevRevokeRes.status,
    403,
    'Device revoked before activity update must return 403'
  );
  assert.strictEqual(
    pc1DevRow.last_activity_at,
    prevDevActivityRevoke,
    'Revoked device must not have last_activity_at updated'
  );

  // Restore DEV-PC1 active status for subsequent tests
  pc1DevRow.status = 'active';

  // FIX 1 Regression Test:
  // A login session is created BEFORE deactivation, but its registration request is delayed
  // until AFTER the employee has been deactivated and reactivated. The old session MUST be rejected.
  const nadiaEmail = backend.tables.clinic_members.find((m) => m.id === nadiaId)!.internal_auth_email;
  const preDeactSignIn = await backend.client.auth.signInWithPassword({
    email: nadiaEmail,
    password: 'NadiaStrongPassword#1',
  });
  assert.strictEqual(preDeactSignIn.error, null);
  const delayedOldJwt = preDeactSignIn.data.session.access_token;
  const delayedOldSid = extractJwtSessionId(delayedOldJwt)!;
  const preDeactAuthSess = backend.authSessions.get(delayedOldSid)!;
  assert(preDeactAuthSess, 'Pre-deactivation Auth session must exist before deactivation');

  // Now admin deactivates and reactivates Nadia
  assert.strictEqual((await callApi('/users/toggle-active', 'POST', { userId: nadiaId, isActive: false }, adminToken, 'DEV-ADM')).status, 200);
  assert.strictEqual((await callApi('/users/toggle-active', 'POST', { userId: nadiaId, isActive: true }, adminToken, 'DEV-ADM')).status, 200);

  // Bind DEV-PC1 cleanly via a legitimate fresh session, then replay delayed registration of delayedOldSid
  const postReactLogin = await callPublic('/auth/login', {
    licenseKey: licKey,
    username: 'nadia',
    password: 'NadiaStrongPassword#1',
    deviceId: 'DEV-PC1',
    deviceName: 'PC-1',
  });
  assert.strictEqual(postReactLogin.status, 200);
  const postReactTok = postReactLogin.data.token;
  const postReactSid = extractJwtSessionId(postReactTok)!;

  // Verify issued_at of valid session equals real auth.sessions.created_at
  const postReactSessRow = backend.tables.clinic_member_sessions.find((s) => s.session_id === postReactSid)!;
  assert.strictEqual(
    postReactSessRow.issued_at,
    backend.authSessions.get(postReactSid)!.created_at,
    'clinic_member_sessions.issued_at must match exact auth.sessions.created_at'
  );

  // Delayed registration attempt for pre-deactivation Auth session MUST FAIL with 403 and NOT insert a row
  const delayedRegRpc = await backend.client.rpc('register_clinic_member_session_tx', {
    p_session_id: delayedOldSid,
    p_auth_user_id: nadiaAuthId,
    p_clinic_id: clinicId,
    p_member_id: nadiaId,
    p_device_id: 'DEV-PC1',
  });
  assert.strictEqual(delayedRegRpc.data.success, false);
  assert.strictEqual(delayedRegRpc.data.statusCode, 403);
  assert.strictEqual(
    backend.tables.clinic_member_sessions.some((s) => s.session_id === delayedOldSid),
    false,
    'Delayed pre-revocation session must NEVER be registered in clinic_member_sessions'
  );
  assert.strictEqual(
    (await callApi('/data', 'GET', null, delayedOldJwt, 'DEV-PC1')).status,
    403,
    'Delayed pre-deactivation JWT must stay rejected'
  );
  // Active post-reactivation session on DEV-PC1 must remain unaffected by the rejected delayed attempt
  assert.strictEqual((await callApi('/data', 'GET', null, postReactTok, 'DEV-PC1')).status, 200);

  // Fail-closed 503 if auth.sessions verification fails during registration
  const probeSignIn = await backend.client.auth.signInWithPassword({
    email: nadiaEmail,
    password: 'NadiaStrongPassword#1',
  });
  const probeSid = extractJwtSessionId(probeSignIn.data.session.access_token)!;
  backend.setInjectAuthSessionLookupError(true);
  const failClosedReg = await backend.client.rpc('register_clinic_member_session_tx', {
    p_session_id: probeSid,
    p_auth_user_id: nadiaAuthId,
    p_clinic_id: clinicId,
    p_member_id: nadiaId,
    p_device_id: 'DEV-PC1',
  });
  backend.setInjectAuthSessionLookupError(false);
  assert.strictEqual(failClosedReg.data.success, false);
  assert.strictEqual(failClosedReg.data.statusCode, 503);

  // Update tok2Fresh variable reference cleanly for section [D]
  const tok2FreshActive = postReactTok;

  console.log('   ✔ PASS [3/5] Deactivation, reactivation, refresh rejection, delayed pre-revocation rejection & metadata immunity');

  // [D] Scenarios 7, 8, 9
  // 7) Multi-computer session isolation + self password change preserving current session & revoking other device
  const loginPc2 = await callPublic('/auth/login', {
    licenseKey: licKey,
    username: 'nadia',
    password: 'NadiaStrongPassword#1',
    deviceId: 'DEV-PC2',
    deviceName: 'PC-2',
  });
  assert.strictEqual(loginPc2.status, 200);
  const tokPc2 = loginPc2.data.token;

  assert.strictEqual((await callApi('/data', 'GET', null, tok2FreshActive, 'DEV-PC2')).status, 403);
  assert.strictEqual((await callApi('/data', 'GET', null, tokPc2, 'DEV-PC1')).status, 403);
  assert.strictEqual((await callApi('/data', 'GET', null, tokPc2, 'DEV-PC2')).status, 200);

  const selfPwdChange = await callApi(
    '/users/change-password',
    'POST',
    { currentPassword: 'NadiaStrongPassword#1', newPassword: 'NadiaStrongPassword#2' },
    tokPc2,
    'DEV-PC2'
  );
  assert.strictEqual(selfPwdChange.status, 200);
  assert.strictEqual((await callApi('/data', 'GET', null, tokPc2, 'DEV-PC2')).status, 200);
  assert.strictEqual((await callApi('/data', 'GET', null, tok2FreshActive, 'DEV-PC1')).status, 403);

  // 8) Cross-employee session reuse rejected + 9) /logout, /devices/revoke, /users/admin-reset-password, /users/delete
  const samiraLogin = await callPublic('/auth/login', {
    licenseKey: licKey,
    username: 'dr_samira',
    password: 'SamiraStrongPassword#1',
    deviceId: 'DEV-PC3',
    deviceName: 'PC-3',
  });
  assert.strictEqual(samiraLogin.status, 200);
  const samiraTok = samiraLogin.data.token;
  const samiraSid = extractJwtSessionId(samiraTok)!;

  assert.strictEqual((await callApi('/data', 'GET', null, samiraTok, 'DEV-PC2')).status, 403);
  assert.strictEqual((await callApi('/data', 'GET', null, tokPc2, 'DEV-PC3')).status, 403);

  // Admin reset revokes active session immediately
  const adminResetRes = await callApi(
    '/users/admin-reset-password',
    'POST',
    { userId: nadiaId, adminPassword: 'AdminStrongPassword#1' },
    adminToken,
    'DEV-ADM'
  );
  assert.strictEqual(adminResetRes.status, 200);
  assert.strictEqual((await callApi('/data', 'GET', null, tokPc2, 'DEV-PC2')).status, 403);

  // Logout revokes session in clinic_member_sessions AND signs out in Auth
  assert.strictEqual((await callApi('/logout', 'POST', {}, samiraTok, 'DEV-PC3')).status, 200);
  assert([401, 403].includes((await callApi('/data', 'GET', null, samiraTok, 'DEV-PC3')).status));
  assert.notStrictEqual(
    backend.tables.clinic_member_sessions.find((s) => s.session_id === samiraSid)?.revoked_at,
    null
  );

  // Log Samira back in on DEV-PC3, revoke device -> session rejected & /users/create rejected
  const samiraLogin2 = await callPublic('/auth/login', {
    licenseKey: licKey,
    username: 'dr_samira',
    password: 'SamiraStrongPassword#1',
    deviceId: 'DEV-PC3',
    deviceName: 'PC-3',
  });
  assert.strictEqual(samiraLogin2.status, 200);
  const samiraTok2 = samiraLogin2.data.token;
  const samiraSid2 = extractJwtSessionId(samiraTok2)!;

  assert.strictEqual((await callApi('/devices/revoke', 'POST', { deviceId: 'DEV-PC3' }, adminToken, 'DEV-ADM')).status, 200);
  assert.strictEqual((await callApi('/data', 'GET', null, samiraTok2, 'DEV-PC3')).status, 403);
  assert.strictEqual(
    (
      await callApi(
        '/users/create',
        'POST',
        { user: { username: 'evil_create', displayName: 'Evil', role: 'ADMIN' }, password: 'EvilPassword#123' },
        samiraTok2,
        'DEV-PC3'
      )
    ).status,
    403
  );

  // Delete Samira and confirm revoked session audit rows survive deletion (never cascade deleted)
  assert.strictEqual((await callApi('/users/delete', 'POST', { userId: samiraId }, adminToken, 'DEV-ADM')).status, 200);
  assert(!backend.tables.clinic_members.some((m) => m.id === samiraId));
  const preservedSamiraRows = backend.tables.clinic_member_sessions.filter((s) => s.member_id === samiraId);
  assert.strictEqual(preservedSamiraRows.length, 2);
  assert(preservedSamiraRows.every((s) => s.revoked_at !== null));
  console.log('   ✔ PASS [4/5] Multi-device binding, cross-user rejection, logout/device/reset/delete revocation & audit retention');

  // [E] Scenario 10: Static SQL Migration, RLS Helpers, rls_isolation_test.sql & Code Audit
  const migrationSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202611230002_clinic_member_sessions_registry.sql'),
    'utf8'
  );
  assert(migrationSql.includes('CREATE TABLE IF NOT EXISTS public.clinic_member_sessions'));
  assert(migrationSql.includes('ENABLE ROW LEVEL SECURITY') && migrationSql.includes('FORCE ROW LEVEL SECURITY'));
  assert(migrationSql.includes('REVOKE ALL ON TABLE public.clinic_member_sessions FROM PUBLIC, anon, authenticated'));
  assert(migrationSql.includes('GRANT ALL ON TABLE public.clinic_member_sessions TO service_role'));
  assert(!/member_id[^;\n]*ON DELETE CASCADE|auth_user_id[^;\n]*ON DELETE CASCADE/i.test(migrationSql));
  for (const fn of ['current_clinic_id', 'current_member_id', 'current_member_role', 'is_active_clinic_member', 'is_clinic_admin']) {
    assert(migrationSql.includes(`CREATE OR REPLACE FUNCTION public.${fn}`), `Missing ${fn}`);
  }
  assert(migrationSql.includes('s.issued_at > m.session_revoked_at'));
  assert(migrationSql.includes('s.revoked_at IS NULL'));
  assert(!/user_metadata|session_devices/i.test(migrationSql.replace(/--.*\n/g, '')));

  const rlsSql = fs.readFileSync(path.join(rootDir, 'supabase/tests/rls_isolation_test.sql'), 'utf8');
  assert(rlsSql.includes('FROM public.clinic_member_sessions'));
  assert(rlsSql.includes('INSERT INTO public.clinic_devices'));
  assert(rlsSql.includes('INSERT INTO auth.sessions'));
  assert(rlsSql.includes("SET status = 'revoked'"));
  assert(rlsSql.includes("member_id = 'usr-sec-a'"));
  assert(rlsSql.includes('public.register_clinic_member_session_tx'));
  const sec6d = rlsSql.split('-- 6d.')[1] || '';
  assert(
    sec6d.includes('IF NOT public.is_active_clinic_member()'),
    'Section 6d of rls_isolation_test.sql must check IF NOT public.is_active_clinic_member()'
  );

  const hardeningSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202611230003_auth_sessions_and_device_rls_hardening.sql'),
    'utf8'
  );
  assert(hardeningSql.includes('FROM auth.sessions s'));
  assert(hardeningSql.includes('v_issued_at := v_auth_created_at;'));
  assert(!/interval\s+'1 millisecond'/i.test(hardeningSql), 'Must NEVER artificially advance issued_at');
  for (const fn of ['current_clinic_id', 'current_member_id', 'current_member_role', 'is_active_clinic_member', 'is_clinic_admin']) {
    const fnSection = hardeningSql.split(`CREATE OR REPLACE FUNCTION public.${fn}`)[1]?.split('$$;')[0] || '';
    assert(fnSection.includes('JOIN public.clinic_devices d'), `${fn} must join clinic_devices`);
    assert(fnSection.includes("d.status = 'active'"), `${fn} must check device status = active`);
    assert(fnSection.includes('d.member_id = m.id'), `${fn} must check device member_id = authenticated member`);
  }

  for (const rel of [
    'supabase/functions/_shared/authContext.ts',
    'supabase/functions/clinic-public/handler.ts',
    'supabase/functions/clinic-api/handler.ts',
  ]) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert(!/session_devices|sessions_invalidated_at|bound_device_id/.test(src), `${rel} contains legacy metadata key`);
  }

  // Verify resolveAuthenticatedContext direct invocation fails cleanly if Auth user deleted or clinic_id mismatches
  const samiraOrphanReq = new Request('https://clinic-test.supabase.co/functions/v1/clinic-api/data', {
    headers: { 'X-Device-Id': 'DEV-PC3' },
  });
  const orphanCheck = await resolveAuthenticatedContext(backend.client, samiraOrphanReq, samiraTok2);
  assert.strictEqual(orphanCheck.valid, false);
  assert([401, 403].includes(orphanCheck.statusCode!));

  // Verify direct clinic_id / member_id mismatch in clinic_member_sessions returns exact 403
  const admRow = backend.tables.clinic_member_sessions.find((s) => s.device_id === 'DEV-ADM' && s.revoked_at == null)!;
  const origAdmClinic = admRow.clinic_id;
  admRow.clinic_id = 'cln-mismatch-other';
  const admMismatchReq = new Request('https://clinic-test.supabase.co/functions/v1/clinic-api/data', {
    headers: { 'X-Device-Id': 'DEV-ADM' },
  });
  const mismatchCheck = await resolveAuthenticatedContext(backend.client, admMismatchReq, adminToken);
  admRow.clinic_id = origAdmClinic;
  assert.strictEqual(mismatchCheck.valid, false);
  assert.strictEqual(mismatchCheck.statusCode, 403);
  assert.ok(samiraSid2 && clinicId);
  console.log('   ✔ PASS [5/5] SQL migration, RLS helper logic, audit preservation & zero user_metadata dependency verified');

  console.log('===================================================================');
  console.log('   ALL SUPABASE SERVER-SIDE SESSION SECURITY TESTS PASSED (5/5)    ');
  console.log('===================================================================');
}

runTests().catch((err) => {
  console.error('SESSION SECURITY TEST FAILURE:', err);
  process.exit(1);
});
