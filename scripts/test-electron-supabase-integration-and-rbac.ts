import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import {
  PERMISSION_KEYS as FRONTEND_KEYS,
  DEFAULT_ROLE_PERMISSIONS as FRONTEND_DEFAULTS,
  resolvePermissions as frontendResolvePermissions,
} from '../src/utils/rbac.ts';
import {
  PERMISSION_KEYS as EDGE_KEYS,
  DEFAULT_ROLE_PERMISSIONS as EDGE_DEFAULTS,
  normalizeCustomPermissions as edgeNormalizeCustom,
} from '../supabase/functions/_shared/rbac.ts';
import {
  normalizeSyncTableName,
  stripSensitiveUserObject,
  validateSyncRbac as edgeValidateSyncRbac,
} from '../supabase/functions/_shared/sanitize.ts';
import { createClinicPublicHandler } from '../supabase/functions/clinic-public/handler.ts';
import { createClinicApiHandler } from '../supabase/functions/clinic-api/handler.ts';

const require = createRequire(import.meta.url);
const centralConfig = require('../electron/central-config.cjs');
const electronRbac = require('../electron/rbac.cjs');
const database = require('../electron/database.cjs');
const localAuth = require('../electron/auth.cjs');
const { CentralBackend } = require('../electron/centralBackend.cjs');
const { SupabaseSyncClient } = require('../electron/supabaseSyncClient.cjs');
const { prepareCentralConfig } = require('./prepare-central-config.cjs');
const { prepareSupabaseConfig } = require('./prepare-supabase-config.cjs');

console.log('=========================================================================');
console.log('   MEDIFLOW DZ — ELECTRON SUPABASE INTEGRATION & 56-KEY RBAC SUITE       ');
console.log('=========================================================================');

const rootDir = path.resolve('.');
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-supa-rbac-'));

function createFakeJwt(payloadObj: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  return `${header}.${payload}.fakesig`;
}

function createRbacAwareInMemorySupabaseBackend() {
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
  const authSessions = new Map<string, { id: string; user_id: string; created_at: string; not_after: string | null }>();
  const storageObjects = new Map<string, Buffer>();

  let injectCreateMemberTxError = false;
  let lastClockMs = Date.now();
  function nextMonotonicIso(): string {
    const now = Date.now();
    lastClockMs = now > lastClockMs ? now : lastClockMs + 1;
    return new Date(lastClockMs).toISOString();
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

  function memberHasPermission(member: Record<string, any> | undefined, permKey: string): boolean {
    if (!member) return false;
    return electronRbac.hasPermission(
      { role: member.role, customPermissions: member.permissions_json ?? null },
      permKey
    );
  }

  function buildClinicUsersProjection(clinicId: string) {
    return tables.clinic_members
      .filter((m) => m.clinic_id === clinicId && !m.pending_deletion)
      .sort(
        (a, b) =>
          String(a.created_at || '').localeCompare(String(b.created_at || '')) ||
          String(a.id || '').localeCompare(String(b.id || ''))
      )
      .map((m) => {
        const customPermissions = edgeNormalizeCustom(m.role, m.permissions_json ?? null);
        const permissions = electronRbac.resolvePermissions(m.role, customPermissions);
        return stripSensitiveUserObject({
          ...(m.data_json || {}),
          id: m.id,
          username: m.username,
          displayName: m.display_name || m.username,
          role: m.role,
          customPermissions,
          permissions,
          isActive: m.is_active !== false,
          mustChangePassword: Boolean(m.requires_password_change),
          createdAt: m.created_at || new Date().toISOString(),
        });
      });
  }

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
      const arr = tables[tableName] || (tables[tableName] = []);
      if (op === 'insert') {
        const items = Array.isArray(payloadData) ? payloadData : [payloadData];
        const inserted: any[] = [];
        for (const item of items) {
          const clone = structuredClone(item);
          if (tableName === 'clinic_setup_authorizations' && !clone.created_at) {
            clone.created_at = new Date().toISOString();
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

  function mergeJsonbArray(clinicId: string, tableKey: string, baseArr: any[] = [], updateArr: any[] = [], isStale = false) {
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
    return Array.from(map.values());
  }

  const client: any = {
    from: (t: string) => makeQuery(t),
    auth: {
      admin: {
        async createUser({ email, password, user_metadata }: any) {
          const id = `auth-${crypto.randomUUID()}`;
          const rec = { id, email, password, user_metadata: structuredClone(user_metadata || {}) };
          authUsersById.set(id, rec);
          authUsersByEmail.set(email, id);
          return { data: { user: structuredClone(rec) }, error: null };
        },
        async getUserById(userId: string) {
          const rec = authUsersById.get(userId);
          return rec ? { data: { user: structuredClone(rec) }, error: null } : { data: { user: null }, error: { message: 'User not found' } };
        },
        async updateUserById(userId: string, attrs: any) {
          const rec = authUsersById.get(userId);
          if (!rec) return { data: { user: null }, error: { message: 'User not found' } };
          if (attrs.password) rec.password = attrs.password;
          if (attrs.ban_duration !== undefined) {
            rec.banned_until = attrs.ban_duration === 'none' ? null : new Date(Date.now() + 86400_000).toISOString();
          }
          return { data: { user: structuredClone(rec) }, error: null };
        },
        async deleteUser(userId: string) {
          const rec = authUsersById.get(userId);
          if (!rec) return { data: {}, error: { status: 404, code: 'user_not_found', message: 'User not found' } };
          authUsersByEmail.delete(rec.email);
          authUsersById.delete(userId);
          return { data: {}, error: null };
        },
        async signOut() {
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
        authSessions.set(sessionId, { id: sessionId, user_id: rec.id, created_at: createdAt, not_after: null });
        const accessToken = createFakeJwt({ sub: rec.id, role: 'authenticated', session_id: sessionId, iat: nowSec, exp: nowSec + 3600 });
        const refreshToken = `ref-${sessionId}`;
        tokens.set(accessToken, { userId: rec.id, sessionId });
        refreshTokens.set(refreshToken, { userId: rec.id, sessionId });
        return {
          data: {
            user: structuredClone(rec),
            session: { access_token: accessToken, refresh_token: refreshToken, expires_at: nowSec + 3600 },
          },
          error: null,
        };
      },
      async getUser(jwt: string) {
        const tokInfo = tokens.get(jwt);
        if (!tokInfo) return { data: { user: null }, error: { message: 'Invalid JWT' } };
        const rec = authUsersById.get(tokInfo.userId);
        if (!rec || (rec.banned_until && Date.parse(rec.banned_until) > Date.now())) {
          return { data: { user: null }, error: { message: 'User missing or banned' } };
        }
        return { data: { user: structuredClone(rec) }, error: null };
      },
    },
    storage: {
      from(_bucket: string) {
        return {
          async createSignedUploadUrl(storagePath: string) {
            return {
              data: { signedUrl: `https://clinic-test.supabase.co/storage-put/${encodeURIComponent(storagePath)}`, token: 'upload-tok' },
              error: null,
            };
          },
          async createSignedUrl(storagePath: string) {
            if (!storageObjects.has(storagePath)) return { data: null, error: { message: 'Object not found' } };
            return {
              data: { signedUrl: `https://clinic-test.supabase.co/storage/v1/object/sign/clinic-attachments/${encodeURIComponent(storagePath)}?token=signed` },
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
      const nowIso = nextMonotonicIso();

      if (fnName === 'setup_initial_clinic_tx') {
        const cleanKey = String(params.p_license_key || '').trim().toUpperCase();
        const authRow = tables.clinic_setup_authorizations.find(
          (a) => a.token === params.p_setup_token && a.license_key === cleanKey && (a.used_at ?? null) === null
        );
        if (!authRow) return { data: { success: false, error: 'Setup token invalide.' }, error: null };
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
          permissions_json: null,
          is_active: true,
          requires_password_change: false,
          data_json: { id: params.p_admin_id, username: params.p_admin_username, displayName: params.p_admin_display_name, role: 'ADMIN', isActive: true },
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
        cleanDb.users = buildClinicUsersProjection(params.p_clinic_id);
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
        const expiresIso = new Date(Date.now() + 1800_000).toISOString();
        const idx = tables.clinic_pending_device_authorizations.findIndex((p) => p.clinic_id === cleanClinicId && p.device_id === cleanDev);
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
        const cleanClinicId = String(params.p_clinic_id || '').trim();
        const cleanDev = String(params.p_device_id || '').trim();
        const cleanMemberId = String(params.p_member_id || '').trim();
        const devIdx = tables.clinic_devices.findIndex((d) => d.clinic_id === cleanClinicId && d.device_id === cleanDev);
        const existingDev = devIdx !== -1 ? tables.clinic_devices[devIdx] : null;
        if (!existingDev || existingDev.status !== 'active') {
          const pending = tables.clinic_pending_device_authorizations.find((p) => p.clinic_id === cleanClinicId && p.device_id === cleanDev);
          if (!pending || pending.consumed_at) return { data: { success: false, errorCode: 'PENDING_AUTH_MISSING', error: 'Autorisation manquante.' }, error: null };
          pending.consumed_at = nowIso;
          pending.consumed_by_member_id = cleanMemberId;
        }
        const upsertedDev = {
          id: existingDev?.id || params.p_device_row_id || `dev-${crypto.randomUUID().slice(0, 6)}`,
          clinic_id: cleanClinicId,
          device_id: cleanDev,
          member_id: cleanMemberId,
          last_username: params.p_username,
          last_user_display_name: params.p_display_name,
          device_name: params.p_device_name || 'Poste',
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
        const cleanSid = String(params.p_session_id || '').trim();
        tables.clinic_member_sessions.push({
          session_id: cleanSid,
          auth_user_id: params.p_auth_user_id,
          clinic_id: params.p_clinic_id,
          member_id: params.p_member_id,
          device_id: params.p_device_id,
          issued_at: nowIso,
          revoked_at: null,
          created_at: nowIso,
          last_activity_at: nowIso,
        });
        return { data: { success: true, sessionId: cleanSid, issuedAt: nowIso }, error: null };
      }

      if (fnName === 'create_clinic_member_tx') {
        if (injectCreateMemberTxError) {
          return { data: null, error: { message: 'Simulated create_clinic_member_tx DB failure' } };
        }
        const actor = tables.clinic_members.find((m) => m.clinic_id === params.p_clinic_id && m.id === params.p_actor_member_id && m.is_active && !m.pending_deletion);
        if (!memberHasPermission(actor, 'users.create')) {
          return { data: { success: false, statusCode: 403, error: 'Accès non autorisé.' }, error: null };
        }
        const cleanUsername = String(params.p_username || '').trim().toLowerCase();
        const cleanRole = String(params.p_role || '').trim().toUpperCase();
        const cleanDisplay = String(params.p_display_name || '').trim() || cleanUsername;
        const customPermissions = edgeNormalizeCustom(cleanRole, params.p_permissions_json ?? null);
        const permissions = electronRbac.resolvePermissions(cleanRole, customPermissions);
        const userObj = {
          id: params.p_new_member_id,
          username: cleanUsername,
          displayName: cleanDisplay,
          role: cleanRole,
          customPermissions,
          permissions,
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
          display_name: cleanDisplay,
          role: cleanRole,
          permissions_json: customPermissions,
          is_active: true,
          pending_deletion: false,
          requires_password_change: Boolean(params.p_requires_password_change),
          data_json: userObj,
          created_at: nowIso,
          updated_at: nowIso,
        });
        const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id);
        dataRow!.database_data = { ...dataRow!.database_data, users: buildClinicUsersProjection(params.p_clinic_id) };
        dataRow!.version += 1;
        return { data: { success: true, user: userObj, version: dataRow!.version }, error: null };
      }

      if (fnName === 'update_clinic_member_access_tx') {
        const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id);
        const actor = tables.clinic_members.find((m) => m.clinic_id === params.p_clinic_id && m.id === params.p_actor_member_id && m.is_active && !m.pending_deletion);
        if (!memberHasPermission(actor, 'users.manage_permissions')) {
          return { data: { success: false, statusCode: 403, error: 'Accès non autorisé.' }, error: null };
        }
        const target = tables.clinic_members.find((m) => m.clinic_id === params.p_clinic_id && m.id === params.p_target_member_id && !m.pending_deletion);
        if (!target) return { data: { success: false, statusCode: 404, error: 'Utilisateur introuvable.' }, error: null };
        const nextRole = String(params.p_role || '').trim().toUpperCase();
        if (clinic && clinic.owner_admin_user_id === target.id && nextRole !== 'ADMIN') {
          return { data: { success: false, statusCode: 400, error: 'Impossible de rétrograder le propriétaire principal.' }, error: null };
        }
        if (target.role === 'ADMIN' && nextRole !== 'ADMIN') {
          const remaining = tables.clinic_members.filter((m) => m.clinic_id === params.p_clinic_id && m.role === 'ADMIN' && m.is_active && !m.pending_deletion && m.id !== target.id).length;
          if (remaining < 1) {
            return { data: { success: false, statusCode: 400, error: 'Impossible de rétrograder le dernier administrateur actif.' }, error: null };
          }
        }
        const customPermissions = edgeNormalizeCustom(nextRole, params.p_permissions_json ?? null);
        const permissions = electronRbac.resolvePermissions(nextRole, customPermissions);
        target.role = nextRole;
        target.permissions_json = customPermissions;
        target.updated_at = nowIso;
        target.data_json = { ...(target.data_json || {}), role: nextRole, customPermissions, permissions };

        const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id);
        dataRow!.database_data = { ...dataRow!.database_data, users: buildClinicUsersProjection(params.p_clinic_id) };
        dataRow!.version += 1;
        tables.clinic_audit_log.push({
          id: `aud-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: params.p_clinic_id,
          event_type: 'USER_ACCESS_UPDATED',
          member_id: actor!.id,
          device_id: params.p_device_id,
          details: `Droits de @${target.username} mis à jour (${nextRole})`,
          created_at: nowIso,
        });
        return { data: { success: true, user: structuredClone(target.data_json), version: dataRow!.version }, error: null };
      }

      if (fnName === 'toggle_clinic_member_active_tx') {
        const actor = tables.clinic_members.find((m) => m.clinic_id === params.p_clinic_id && m.id === params.p_actor_member_id && m.is_active && !m.pending_deletion);
        if (!memberHasPermission(actor, 'users.manage_status')) {
          return { data: { success: false, statusCode: 403, error: 'Accès non autorisé.' }, error: null };
        }
        const target = tables.clinic_members.find((m) => m.clinic_id === params.p_clinic_id && m.id === params.p_target_member_id);
        if (!target) return { data: { success: false, statusCode: 404, error: 'Utilisateur introuvable.' }, error: null };
        const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id);
        if (!params.p_is_active && clinic?.owner_admin_user_id === target.id) {
          return { data: { success: false, statusCode: 400, error: 'Propriétaire principal protégé.' }, error: null };
        }
        const prev = target.is_active;
        target.is_active = Boolean(params.p_is_active);
        const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id);
        dataRow!.database_data = { ...dataRow!.database_data, users: buildClinicUsersProjection(params.p_clinic_id) };
        dataRow!.version += 1;
        return { data: { success: true, authUserId: target.auth_user_id, previousIsActive: prev, version: dataRow!.version }, error: null };
      }

      if (fnName === 'sync_clinic_data_atomic') {
        const member = tables.clinic_members.find((m) => m.clinic_id === params.p_clinic_id && m.id === params.p_member_id && m.is_active && !m.pending_deletion);
        if (!member) return { data: { success: false, error: 'Membre introuvable.' }, error: null };
        const row = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id)!;
        const merged = structuredClone(row.database_data || {});
        for (const key of allowedTables) {
          if (key === 'users') continue;
          merged[key] = mergeJsonbArray(params.p_clinic_id, key, row.database_data?.[key], params.p_incoming_db?.[key], false);
        }
        merged.users = buildClinicUsersProjection(params.p_clinic_id);
        if ((memberHasPermission(member, 'settings.edit') || memberHasPermission(member, 'settings.restore')) && params.p_incoming_db?.settings) {
          merged.settings = { ...(row.database_data?.settings || {}), ...params.p_incoming_db.settings };
        }
        row.database_data = merged;
        row.version += 1;
        return { data: { success: true, version: row.version, data: merged, deletedRecords: [] }, error: null };
      }

      if (fnName === 'delete_clinic_record_atomic') {
        const tbl = normalizeSyncTableName(params.p_table_name);
        const recId = String(params.p_record_id || '').trim();
        const row = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id)!;
        tables.clinic_deleted_records.push({ clinic_id: params.p_clinic_id, table_name: tbl, record_id: recId, deleted_at: nowIso });
        if (Array.isArray(row.database_data?.[tbl])) {
          row.database_data[tbl] = row.database_data[tbl].filter((i: any) => i?.id !== recId);
        }
        row.version += 1;
        return { data: { success: true, version: row.version }, error: null };
      }

      return { data: null, error: { message: `Unknown RPC: ${fnName}` } };
    },
  };

  return {
    client,
    tables,
    storageObjects,
    setInjectCreateMemberTxError: (v: boolean) => {
      injectCreateMemberTxError = v;
    },
  };
}

async function runTests() {
  try {
    // =========================================================================
    // [1] 56-Key RBAC Matrix Parity (Frontend TS, Electron CJS, Edge TS, SQL)
    // =========================================================================
    assert.strictEqual(FRONTEND_KEYS.length, 56, 'Must define exactly 56 canonical permission keys');
    assert.deepStrictEqual([...FRONTEND_KEYS], [...electronRbac.PERMISSION_KEYS], 'electron/rbac.cjs keys must match src/utils/rbac.ts');
    assert.deepStrictEqual([...FRONTEND_KEYS], [...EDGE_KEYS], 'supabase/functions/_shared/rbac.ts keys must match src/utils/rbac.ts');

    for (const role of ['ADMIN', 'DOCTOR', 'SECRETARY'] as const) {
      assert.deepStrictEqual(FRONTEND_DEFAULTS[role], electronRbac.DEFAULT_ROLE_PERMISSIONS[role], `${role} defaults mismatch in electron/rbac.cjs`);
      assert.deepStrictEqual(FRONTEND_DEFAULTS[role], EDGE_DEFAULTS[role], `${role} defaults mismatch in _shared/rbac.ts`);
    }

    const migrationSql = fs.readFileSync(
      path.join(rootDir, 'supabase/migrations/202611240001_rbac_permissions_and_audit.sql'),
      'utf8'
    );
    for (const key of FRONTEND_KEYS) {
      assert(migrationSql.includes(`'${key}'`), `Migration 202611240001 must define permission key ${key}`);
    }
    assert(migrationSql.includes('update_clinic_member_access_tx'), 'Migration must define update_clinic_member_access_tx');
    assert(migrationSql.includes('resolve_member_permissions_jsonb'), 'Migration must define resolve_member_permissions_jsonb');
    assert(migrationSql.includes('default_role_permissions_jsonb'), 'Migration must define default_role_permissions_jsonb');
    console.log('   ✔ PASS [1/6] 56-key RBAC parity verified across React, Electron CJS, Edge Functions & PostgreSQL migration');

    // =========================================================================
    // [2] Packaged / Env / User-Override Supabase Config & Main Process Routing
    // =========================================================================
    const mainSrc = fs.readFileSync(path.join(rootDir, 'electron/main.cjs'), 'utf8');
    const syncClientSrc = fs.readFileSync(path.join(rootDir, 'electron/supabaseSyncClient.cjs'), 'utf8');
    const cfgSrc = fs.readFileSync(path.join(rootDir, 'electron/central-config.cjs'), 'utf8');
    for (const [label, src] of [
      ['electron/main.cjs', mainSrc],
      ['electron/supabaseSyncClient.cjs', syncClientSrc],
      ['electron/central-config.cjs', cfgSrc],
    ]) {
      assert(!/SUPABASE_SERVICE_ROLE_KEY|sb_secret_[A-Za-z0-9_-]{8,}/.test(src), `${label} must never contain service_role secrets`);
    }

    // Verify dynamic client selection & remote token recognition in electron/main.cjs
    assert(mainSrc.includes("desiredProvider === 'supabase'") && mainSrc.includes('new SupabaseSyncClient('), 'getAppSyncClient() must instantiate SupabaseSyncClient for supabase provider');
    assert(mainSrc.includes('new ClinicSyncClient('), 'getAppSyncClient() must preserve Express ClinicSyncClient');
    assert(mainSrc.includes("s.startsWith('sess_cen_') || s.split('.').length === 3"), 'isRemoteToken() must accept both Express sess_cen_ tokens and 3-part Supabase JWTs');

    // Verify packaged Supabase config generation + resolution
    const cfgDir = path.join(tmpBase, 'cfg');
    fs.mkdirSync(cfgDir, { recursive: true });
    const anonJwt = createFakeJwt({ role: 'anon', iss: 'supabase' });
    const serviceRoleJwt = createFakeJwt({ role: 'service_role', iss: 'supabase' });
    const packagedCfgPath = path.join(cfgDir, 'central-backend-config.json');

    assert.throws(
      () => prepareSupabaseConfig({ outPath: packagedCfgPath, env: { MEDIFLOW_SUPABASE_URL: 'https://demo.supabase.co', MEDIFLOW_SUPABASE_PUBLISHABLE_KEY: serviceRoleJwt } }),
      /secrète|service_role/i
    );
    const prepSupa = prepareCentralConfig({
      outPath: packagedCfgPath,
      env: { MEDIFLOW_SUPABASE_URL: 'https://clinic-prod.supabase.co/', MEDIFLOW_SUPABASE_PUBLISHABLE_KEY: anonJwt },
    });
    assert.strictEqual(prepSupa.success, true);
    assert.strictEqual(prepSupa.mode, 'supabase');

    const origRes = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
    Object.defineProperty(process, 'resourcesPath', { configurable: true, value: cfgDir });
    try {
      const modeRes = centralConfig.getClinicOperatingMode({
        isPackaged: true,
        getPath: () => path.join(tmpBase, 'empty-userdata'),
        getAppPath: () => rootDir,
      });
      assert.strictEqual(modeRes.mode, 'remote');
      assert.strictEqual(modeRes.provider, 'supabase');
      assert.strictEqual(modeRes.supabaseUrl, 'https://clinic-prod.supabase.co');
      assert.strictEqual(modeRes.configSource, 'packaged');
      assert.strictEqual(modeRes.configError, null);
    } finally {
      if (origRes) Object.defineProperty(process, 'resourcesPath', origRes);
    }

    // Fail-closed UsersView check (no synthetic usr- fallback)
    const usersViewSrc = fs.readFileSync(path.join(rootDir, 'src/components/users/UsersView.tsx'), 'utf8');
    assert(!/usr-\$\{Date\.now\(\)\}/.test(usersViewSrc), 'UsersView must never create synthetic local user on remote creation failure');
    console.log('   ✔ PASS [2/6] Packaged Supabase config, secret rejection, main.cjs routing & fail-closed UsersView verified');

    // =========================================================================
    // [3] PC1 -> Supabase -> PC2 Cross-Device Employee Creation, Login & Sync
    // =========================================================================
    const backend = createRbacAwareInMemorySupabaseBackend();
    const mockWorkerFetch: typeof fetch = async (url: any, init: any = {}) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (String(url).includes('/activate') || String(url).includes('/verify')) {
        return new Response(
          JSON.stringify({ valid: true, licenseType: 'lifetime', status: 'active', licenseKey: body.licenseKey }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected worker URL: ${url}`);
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
      const req = new Request(url, { method: init.method || 'GET', headers: init.headers || {}, body: init.body });
      const res = parsed.pathname.includes('/functions/v1/clinic-public')
        ? await clinicPublicHandler(req)
        : await clinicApiHandler(req);
      const text = await res.text();
      return { ok: res.ok, status: res.status, text: async () => text };
    };

    const pc1DbDir = path.join(tmpBase, 'pc1-db');
    fs.mkdirSync(pc1DbDir, { recursive: true });
    database.initDatabase(path.join(pc1DbDir, 'mediflow.db'));

    const clientPC1 = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-PC1-ADMIN',
      fetch: realHandlerFetch,
    });

    const act1 = await clientPC1.activateLicense('MFDZ-RBAC-TEST-0001', 'PC1 Admin');
    assert.strictEqual(act1.valid, true);
    assert.strictEqual(act1.isNewClinic, true);

    const pc1InitialDb = database.getDatabase().data;
    const setupRes = await clientPC1.setupInitialClinic({
      licenseKey: 'MFDZ-RBAC-TEST-0001',
      clinic: { clinicName: 'Cabinet El-Shifa', doctorName: 'Dr. Meriem', specialty: 'Médecine Interne' },
      admin: { username: 'admin', password: 'AdminStrongPassword#2026', displayName: 'Dr. Meriem' },
      databaseData: {
        ...pc1InitialDb,
        patients: [{ id: 'pat-101', firstName: 'Nadia', lastName: 'B.', updatedAt: '2026-11-24T08:00:00Z' }],
      },
    });
    assert.strictEqual(setupRes.success, true);
    const adminToken = setupRes.sessionToken;
    const clinicId = setupRes.clinic.id;
    const adminUserId = setupRes.user.id;

    // Create DOCTOR & SECRETARY on PC1
    const docCreate = await clientPC1.createUser(
      adminToken,
      { username: 'dr.ahmed', displayName: 'Dr. Ahmed', role: 'DOCTOR' },
      'DoctorStrongPass#2026'
    );
    assert.strictEqual(docCreate.success, true);
    const docUserId = docCreate.user.id;

    const secCreate = await clientPC1.createUser(
      adminToken,
      { username: 'salma.sec', displayName: 'Salma Sec', role: 'SECRETARY' },
      'SecretaryStrongPass#2026'
    );
    assert.strictEqual(secCreate.success, true);
    const secUserId = secCreate.user.id;

    // Fail-closed remote creation rollback verification: simulated DB failure rejects & does NOT pollute local SQLite
    const usersBeforeFail = database.getDatabase().data.users.length;
    backend.setInjectCreateMemberTxError(true);
    await assert.rejects(
      () =>
        clientPC1.createUser(
          adminToken,
          { username: 'ghost.user', displayName: 'Ghost', role: 'SECRETARY' },
          'GhostStrongPass#2026'
        ),
      /500|Simulated create_clinic_member_tx DB failure/
    );
    backend.setInjectCreateMemberTxError(false);
    assert.strictEqual(database.getDatabase().data.users.length, usersBeforeFail, 'Failed remote user creation must NOT add synthetic user to SQLite');

    // PC2 joins with fresh SQLite DB, activates same license, logs in as PC1-created DOCTOR, and hydrates SQLite
    const pc2DbDir = path.join(tmpBase, 'pc2-db');
    fs.mkdirSync(pc2DbDir, { recursive: true });
    database.initDatabase(path.join(pc2DbDir, 'mediflow.db'));

    const clientPC2 = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-PC2-DOC',
      fetch: realHandlerFetch,
    });
    const act2 = await clientPC2.activateLicense('MFDZ-RBAC-TEST-0001', 'PC2 Docteur');
    assert.strictEqual(act2.valid, true);
    assert.strictEqual(act2.isExistingClinic, true);

    const loginDocPc2 = await clientPC2.authorizeDevice({
      licenseKey: 'MFDZ-RBAC-TEST-0001',
      username: 'dr.ahmed',
      password: 'DoctorStrongPass#2026',
      deviceName: 'PC2 Docteur',
    });
    assert.strictEqual(loginDocPc2.success, true, `PC2 login as PC1-created employee must succeed: ${loginDocPc2.error}`);
    const docToken = loginDocPc2.token;

    const pc2SyncDown = await clientPC2.syncDown(docToken);
    assert.strictEqual(pc2SyncDown.success, true);
    const pc2LocalDb = database.getDatabase().data;
    assert(pc2LocalDb.patients.some((p: any) => p.id === 'pat-101'), 'PC2 SQLite must hydrate clinic patients from Supabase');
    assert(pc2LocalDb.users.some((u: any) => u.username === 'dr.ahmed'), 'PC2 SQLite must hydrate clinic employees from Supabase');
    console.log('   ✔ PASS [3/6] PC1 creation -> Supabase -> PC2 login & SQLite hydration + fail-closed rollback verified');

    // =========================================================================
    // [4] Private Storage clinic-attachments & Edge Function Live RBAC
    // =========================================================================
    // PC3 logs in as SECRETARY
    const clientPC3 = new SupabaseSyncClient({
      supabaseUrl: 'https://clinic-test.supabase.co',
      supabasePublishableKey: anonJwt,
      localDatabase: database,
      deviceId: 'DEV-PC3-SEC',
      fetch: realHandlerFetch,
    });
    await clientPC3.activateLicense('MFDZ-RBAC-TEST-0001', 'PC3 Sec');
    const loginSecPc3 = await clientPC3.authorizeDevice({
      licenseKey: 'MFDZ-RBAC-TEST-0001',
      username: 'salma.sec',
      password: 'SecretaryStrongPass#2026',
      deviceName: 'PC3 Sec',
    });
    assert.strictEqual(loginSecPc3.success, true);
    const secToken = loginSecPc3.token;

    // 4a. Default SECRETARY blocked from prescriptions write & storage upload
    await clientPC3.syncDown(secToken);
    const dbSecDeny = database.getDatabase().data;
    dbSecDeny.prescriptions = [
      ...(dbSecDeny.prescriptions || []),
      {
        id: 'rx-sec-1',
        reference: 'ORD-TEST-001',
        patientId: 'pat-101',
        patientName: 'Nadia B.',
        date: '2026-11-24',
        type: 'STANDARD',
        items: [],
        createdAt: '2026-11-24T08:05:00Z',
        updatedAt: '2026-11-24T08:05:00Z',
      },
    ];
    assert.strictEqual(database.saveDatabase(dbSecDeny).success, true);
    const secDeniedRx = await clientPC3.syncUp(secToken);
    assert.strictEqual(secDeniedRx.success, false, 'Default SECRETARY must be denied prescriptions write in Supabase');
    await clientPC3.syncDown(secToken);

    const secDeniedUpload = await clientPC3.uploadMedicalAttachment({
      token: secToken,
      patientId: 'pat-101',
      attachmentId: 'att-sec-1',
      fileName: 'lab.pdf',
      mimeType: 'application/pdf',
      dataUrl: 'data:application/pdf;base64,' + Buffer.from('PDF-TEST').toString('base64'),
    });
    assert.strictEqual(secDeniedUpload.success, false, 'Default SECRETARY must be denied private attachment upload');

    // 4b. DOCTOR uploads & downloads private storage attachment cleanly
    const docUpload = await clientPC2.uploadMedicalAttachment({
      token: docToken,
      patientId: 'pat-101',
      attachmentId: 'att-doc-1',
      fileName: 'radio_thorax.png',
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,' + Buffer.from('PNGDATA').toString('base64'),
    });
    assert.strictEqual(docUpload.success, true, `Doctor attachment upload failed: ${docUpload.error}`);
    assert.strictEqual(docUpload.storageBucket, 'clinic-attachments');
    assert(backend.storageObjects.has(docUpload.storagePath), 'Uploaded file must reside in clinic-attachments storage');

    const docDlUrl = await clientPC2.getMedicalAttachmentUrl({ token: docToken, storagePath: docUpload.storagePath });
    assert.strictEqual(docDlUrl.success, true);
    assert(docDlUrl.signedUrl.includes('clinic-attachments'), 'Signed download URL must reference clinic-attachments');

    // 4c. Admin grants SECRETARY custom permissions (prescriptions.create + medical_documents.create) -> LIVE enforcement
    const grantSec = await clientPC1.updateUserAccess(adminToken, {
      userId: secUserId,
      role: 'SECRETARY',
      customPermissions: { 'prescriptions.create': true, 'prescriptions.view': true, 'medical_documents.create': true },
    });
    assert.strictEqual(grantSec.success, true);
    assert.strictEqual(grantSec.user.permissions['prescriptions.create'], true);

    await clientPC3.syncDown(secToken);
    const dbSecAllow = database.getDatabase().data;
    dbSecAllow.prescriptions = [
      ...(dbSecAllow.prescriptions || []),
      {
        id: 'rx-sec-1',
        reference: 'ORD-TEST-001',
        patientId: 'pat-101',
        patientName: 'Nadia B.',
        date: '2026-11-24',
        type: 'STANDARD',
        items: [],
        createdAt: '2026-11-24T08:06:00Z',
        updatedAt: '2026-11-24T08:06:00Z',
      },
    ];
    assert.strictEqual(database.saveDatabase(dbSecAllow).success, true);
    const secAllowedRx = await clientPC3.syncUp(secToken);
    assert.strictEqual(secAllowedRx.success, true, `SECRETARY granted prescriptions.create must succeed live: ${secAllowedRx.error}`);

    const secAllowedUpload = await clientPC3.uploadMedicalAttachment({
      token: secToken,
      patientId: 'pat-101',
      attachmentId: 'att-sec-2',
      fileName: 'bilan.pdf',
      mimeType: 'application/pdf',
      dataUrl: 'data:application/pdf;base64,' + Buffer.from('PDF2').toString('base64'),
    });
    assert.strictEqual(secAllowedUpload.success, true, `SECRETARY granted medical_documents.create must succeed live: ${secAllowedUpload.error}`);

    // 4d. Revoke prescriptions.create live -> SECRETARY blocked immediately
    const revokeSec = await clientPC1.updateUserAccess(adminToken, {
      userId: secUserId,
      role: 'SECRETARY',
      customPermissions: null,
    });
    assert.strictEqual(revokeSec.success, true);

    await clientPC3.syncDown(secToken);
    const dbSecRevoked = database.getDatabase().data;
    dbSecRevoked.prescriptions = [
      ...(dbSecRevoked.prescriptions || []),
      {
        id: 'rx-sec-2',
        reference: 'ORD-TEST-002',
        patientId: 'pat-101',
        patientName: 'Nadia B.',
        date: '2026-11-24',
        type: 'STANDARD',
        items: [],
        createdAt: '2026-11-24T08:07:00Z',
        updatedAt: '2026-11-24T08:07:00Z',
      },
    ];
    assert.strictEqual(database.saveDatabase(dbSecRevoked).success, true);
    const secRevokedAgain = await clientPC3.syncUp(secToken);
    assert.strictEqual(secRevokedAgain.success, false, 'Revoked permission must block SECRETARY immediately');

    // 4e. DOCTOR denied /records/delete (consultations.delete is false) & owner demotion blocked
    const docDeniedDel = await clientPC2.deleteRecord(docToken, 'consultations', 'con-nonexistent');
    assert.strictEqual(docDeniedDel.success, false, 'Doctor without consultations.delete must be denied deletion');

    const demoteOwner = await clientPC1.updateUserAccess(adminToken, {
      userId: adminUserId,
      role: 'DOCTOR',
      customPermissions: null,
    });
    assert.strictEqual(demoteOwner.success, false, 'Owner admin cannot be demoted');

    const docAuditDenied = await clientPC2.getAuditLogs(docToken, 10);
    assert.strictEqual(docAuditDenied.success, false, 'Doctor without audit_logs.view must be denied /audit-logs');
    const adminAuditOk = await clientPC1.getAuditLogs(adminToken, 10);
    assert.strictEqual(adminAuditOk.success, true);
    assert(adminAuditOk.logs.some((l: any) => l.event_type === 'USER_ACCESS_UPDATED'), 'Audit log must record USER_ACCESS_UPDATED');

    // Spoofed frontend role in sync payload cannot escalate privileges
    assert.strictEqual(
      edgeValidateSyncRbac(
        {
          role: 'SECRETARY',
          customPermissions: null,
          permissions: frontendResolvePermissions('SECRETARY', null),
        },
        { settings: { clinicName: 'A' } },
        { settings: { clinicName: 'HACKED' } }
      ).allowed,
      false
    );
    console.log('   ✔ PASS [4/6] Private Storage attachments, live Supabase RBAC grant/revoke, audit logs & owner protection verified');

    // =========================================================================
    // [5] Local SQLite RBAC (electron/auth.cjs) Verification
    // =========================================================================
    const localDbDir = path.join(tmpBase, 'local-sqlite-rbac');
    fs.mkdirSync(localDbDir, { recursive: true });
    database.initDatabase(path.join(localDbDir, 'local.db'));

    const initLocal = localAuth.setupInitialCabinetAndAdmin({
      licenseKey: 'MFDZ-LOCAL-RBAC-01',
      clinic: { clinicName: 'Cabinet Local', doctorName: 'Dr. Local', specialty: 'Généraliste' },
      admin: { username: 'localadmin', password: 'LocalAdminPass#2026', fullName: 'Dr. Local' },
      deviceId: 'DEV-LOCAL-RBAC-1',
    });
    assert.strictEqual(initLocal.success, true);
    const localAdminTok = initLocal.sessionToken;

    const createLocalSec = localAuth.createUserAccount(
      localAdminTok,
      {
        username: 'sec.local',
        displayName: 'Sec Local',
        role: 'SECRETARY',
        customPermissions: { 'prescriptions.view': true },
      },
      'LocalSecPass#2026'
    );
    assert.strictEqual(createLocalSec.success, true);
    assert.strictEqual(createLocalSec.user.permissions['prescriptions.view'], true);
    assert.strictEqual(createLocalSec.user.permissions['prescriptions.create'], false);

    const loginLocalSec = localAuth.loginUser('sec.local', 'LocalSecPass#2026');
    assert.strictEqual(loginLocalSec.success, true);
    assert.strictEqual(loginLocalSec.user.permissions['prescriptions.view'], true);

    // Secretary cannot create or update permissions of other accounts in SQLite
    const secTryCreate = localAuth.createUserAccount(
      loginLocalSec.token,
      { username: 'rogue', displayName: 'Rogue', role: 'ADMIN' },
      'RoguePass#2026'
    );
    assert.strictEqual(secTryCreate.success, false);

    // Admin updates sec.local access live -> validateSession reflects immediately
    const updLocalAccess = localAuth.updateUserAccess(localAdminTok, {
      userId: createLocalSec.user.id,
      role: 'SECRETARY',
      customPermissions: { 'billing.delete': true, 'prescriptions.view': false },
    });
    assert.strictEqual(updLocalAccess.success, true);
    const valSecAfter = localAuth.validateSession(loginLocalSec.token);
    assert.strictEqual(valSecAfter.valid, true);
    assert.strictEqual(valSecAfter.session.permissions['billing.delete'], true);
    assert.strictEqual(valSecAfter.session.permissions['prescriptions.view'], false);

    // Owner admin demotion/deactivation rejected in SQLite
    const localDemoteOwner = localAuth.updateUserAccess(localAdminTok, {
      userId: initLocal.user.id,
      role: 'SECRETARY',
      customPermissions: null,
    });
    assert.strictEqual(localDemoteOwner.success, false);
    console.log('   ✔ PASS [5/6] Offline SQLite RBAC (electron/auth.cjs) create, live updateUserAccess & owner protection verified');

    // =========================================================================
    // [6] Express CentralBackend RBAC Verification
    // =========================================================================
    const centralBackend = new CentralBackend(':memory:');
    const expAct1 = await centralBackend.activateLicense({
      licenseKey: 'TEST-EXP-RBAC-0001',
      deviceId: 'DEV-EXP-PC1',
    });
    assert.strictEqual(expAct1.valid, true, expAct1.error);
    assert.ok(expAct1.setupAuthorizationToken, 'setupAuthorizationToken must be issued for PC1');

    const setupExp = centralBackend.setupInitialClinic({
      licenseKey: 'TEST-EXP-RBAC-0001',
      clinic: { clinicName: 'Cabinet Express', doctorName: 'Dr. Exp', specialty: 'Cardiologie' },
      admin: { username: 'expadmin', password: 'ExpAdminPass#2026', displayName: 'Dr. Exp' },
      deviceId: 'DEV-EXP-PC1',
      deviceName: 'Exp PC1',
      setupAuthorizationToken: expAct1.setupAuthorizationToken,
    });
    assert.strictEqual(setupExp.success, true, setupExp.error);
    const expAdminTok = setupExp.sessionToken;

    const expCreateSec = centralBackend.createUserAccount(
      expAdminTok,
      { username: 'expsec', displayName: 'Exp Sec', role: 'SECRETARY' },
      'ExpSecPass#2026'
    );
    assert.strictEqual(expCreateSec.success, true, expCreateSec.error);

    const expAct2 = await centralBackend.activateLicense({
      licenseKey: 'TEST-EXP-RBAC-0001',
      deviceId: 'DEV-EXP-PC2',
    });
    assert.strictEqual(expAct2.valid, true, expAct2.error);
    const expSecAuth = centralBackend.authorizeDevice({
      licenseKey: 'TEST-EXP-RBAC-0001',
      username: 'expsec',
      password: 'ExpSecPass#2026',
      deviceId: 'DEV-EXP-PC2',
      deviceName: 'Exp PC2',
    });
    assert.strictEqual(expSecAuth.success, true, expSecAuth.error);
    const expSecTok = expSecAuth.token || expSecAuth.sessionToken;
    assert.ok(expSecTok, 'expSecTok must be present');

    // Secretary blocked from syncing consultations changes on Express CentralBackend
    const expSecSyncDenied = centralBackend.syncClinicData(expSecTok, {
      consultations: [{ id: 'con-exp-1', patientId: 'pat-1' }],
    });
    assert.strictEqual(expSecSyncDenied.success, false, 'Secretary should be blocked from syncing consultations');
    assert.strictEqual(expSecSyncDenied.statusCode, 403, `Expected 403, got: ${JSON.stringify(expSecSyncDenied)}`);

    // Grant consultations.create to expsec -> sync allowed
    const expGrant = centralBackend.updateUserAccess(expAdminTok, {
      userId: expCreateSec.user.id,
      role: 'SECRETARY',
      customPermissions: { 'consultations.create': true, 'consultations.view': true },
    });
    assert.strictEqual(expGrant.success, true, expGrant.error);
    const expSecSyncAllowed = centralBackend.syncClinicData(expSecTok, {
      consultations: [{ id: 'con-exp-1', patientId: 'pat-1' }],
    });
    assert.strictEqual(expSecSyncAllowed.success, true, expSecSyncAllowed.error);
    console.log('   ✔ PASS [6/6] Express CentralBackend RBAC enforcement & live updateUserAccess verified');

    console.log('=========================================================================');
    console.log('   ALL ELECTRON SUPABASE INTEGRATION & 56-KEY RBAC TESTS PASSED!         ');
    console.log('=========================================================================');
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('❌ FAIL:', err);
  process.exit(1);
});
