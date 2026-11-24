import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import Database from 'better-sqlite3';

import workerDefault, {
  createLicenseWorkerHandler,
  normalizeProductEdition,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
} from '../license-worker/src/worker.ts';
import { createClinicPublicHandler } from '../supabase/functions/clinic-public/handler.ts';
import { createClinicApiHandler } from '../supabase/functions/clinic-api/handler.ts';
import { stripSensitiveUserObject } from '../supabase/functions/_shared/sanitize.ts';
import { hasPermission } from '../supabase/functions/_shared/permissions.ts';
import {
  getEditionCommercialName,
  isSoloEdition,
} from '../src/config/brand.ts';
import {
  canAccessModule,
  hasPermission as hasFrontendPermission,
} from '../src/services/permissions.ts';

const require = createRequire(import.meta.url);
const permissionsCjs = require('../electron/permissions.cjs');
const databaseCjs = require('../electron/database.cjs');
const authCjs = require('../electron/auth.cjs');
const { startCentralBackendHttpServer } = require('../electron/centralBackend.cjs');

console.log('===========================================================================');
console.log('   MEDIFLOW DZ — COMMERCIAL EDITIONS (SOLO vs CLINIC) END-TO-END SUITE     ');
console.log('===========================================================================');

const rootDir = path.resolve('.');
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'mediflow-editions-test-'));
const ADMIN_SECRET = 'super-secret-editions-test-2026';

// =========================================================================
// SQLite-backed D1Adapter running ACTUAL license-worker SQL migrations
// =========================================================================
function createSqliteD1Adapter(): { db: Database.Database; d1: D1DatabaseLike } {
  const db = new Database(':memory:');
  const initSql = fs.readFileSync(
    path.join(rootDir, 'license-worker/migrations/0001_initial_schema.sql'),
    'utf8'
  );
  db.exec(initSql);

  const d1: D1DatabaseLike = {
    prepare(query: string): D1PreparedStatementLike {
      let boundValues: unknown[] = [];
      const stmt = db.prepare(query);
      const api: D1PreparedStatementLike = {
        bind(...values: unknown[]) {
          boundValues = values.map((v) => (v === undefined ? null : v));
          return api;
        },
        async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
          const row = stmt.get(...boundValues) as Record<string, unknown> | undefined;
          if (!row) return null;
          if (colName) return (row[colName] as T) ?? null;
          return row as T;
        },
        async all<T = Record<string, unknown>>() {
          const results = stmt.all(...boundValues) as T[];
          return { results, success: true };
        },
        async run() {
          const info = stmt.run(...boundValues);
          return { success: true, meta: { changes: info.changes } };
        },
      };
      return api;
    },
  };

  return { db, d1 };
}

function createFakeJwt(payloadObj: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  return `${header}.${payload}.fakesig`;
}

// =========================================================================
// Minimal Faithful In-Memory Supabase Backend for Edition Matrix Testing
// =========================================================================
function createEditionSupabaseHarness() {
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
  const authSessions = new Map<
    string,
    { id: string; user_id: string; created_at: string; not_after: string | null }
  >();
  const revokedTokens = new Set<string>();

  let clockMs = Date.now();
  const nextIso = () => {
    const n = Date.now();
    clockMs = n > clockMs ? n : clockMs + 1;
    return new Date(clockMs).toISOString();
  };

  function makeQuery(tableName: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
    let payload: any = null;
    const filters: Array<(row: Record<string, any>) => boolean> = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitNum: number | null = null;

    const matchAll = (rows: Array<Record<string, any>>) => {
      let out = rows.filter((r) => filters.every((fn) => fn(r)));
      if (orderCol) {
        const col = orderCol;
        out = [...out].sort((a, b) => {
          const av = String(a[col] ?? '');
          const bv = String(b[col] ?? '');
          return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      if (limitNum !== null) out = out.slice(0, limitNum);
      return out;
    };

    const exec = (mode: 'many' | 'maybeSingle' | 'single') => {
      const rows = tables[tableName] || [];
      if (op === 'insert') {
        const list = (Array.isArray(payload) ? payload : [payload]).map((r) => structuredClone(r));
        rows.push(...list);
        const resData = mode === 'many' ? list : list[0] ?? null;
        return { data: structuredClone(resData), error: null };
      }
      if (op === 'upsert') {
        const list = Array.isArray(payload) ? payload : [payload];
        for (const item of list) {
          rows.push(structuredClone(item));
        }
        return { data: structuredClone(mode === 'many' ? list : list[0]), error: null };
      }
      if (op === 'update') {
        const matched = matchAll(rows);
        for (const r of matched) Object.assign(r, structuredClone(payload));
        const resData = mode === 'many' ? matched : matched[0] ?? null;
        return { data: structuredClone(resData), error: null };
      }
      if (op === 'delete') {
        const matched = matchAll(rows);
        tables[tableName] = rows.filter((r) => !matched.includes(r));
        return { data: structuredClone(matched), error: null };
      }
      const matched = matchAll(rows);
      if (mode === 'many') return { data: structuredClone(matched), error: null };
      if (mode === 'maybeSingle') return { data: structuredClone(matched[0] ?? null), error: null };
      return matched[0]
        ? { data: structuredClone(matched[0]), error: null }
        : { data: null, error: { message: 'Not found' } };
    };

    const q: any = {
      select() { return q; },
      insert(v: any) { op = 'insert'; payload = v; return q; },
      upsert(v: any) { op = 'upsert'; payload = v; return q; },
      update(v: any) { op = 'update'; payload = v; return q; },
      delete() { op = 'delete'; return q; },
      eq(col: string, val: any) { filters.push((r) => r[col] === val); return q; },
      neq(col: string, val: any) { filters.push((r) => r[col] !== val); return q; },
      ilike(col: string, pat: string) {
        const clean = String(pat || '').toLowerCase();
        filters.push((r) => String(r[col] || '').toLowerCase() === clean);
        return q;
      },
      like(col: string, pat: string) {
        const regex = new RegExp('^' + String(pat).replace(/%/g, '.*') + '$');
        filters.push((r) => regex.test(String(r[col] || '')));
        return q;
      },
      is(col: string, val: any) {
        filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
        return q;
      },
      gt(col: string, val: any) { filters.push((r) => String(r[col] ?? '') > String(val)); return q; },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return q;
      },
      limit(n: number) { limitNum = n; return q; },
      maybeSingle() { return Promise.resolve(exec('maybeSingle')); },
      single() { return Promise.resolve(exec('single')); },
      then(resolve: any, reject: any) { return Promise.resolve(exec('many')).then(resolve, reject); },
    };
    return q;
  }

  const supabaseClient: any = {
    from: (tbl: string) => makeQuery(tbl),
    auth: {
      admin: {
        async createUser({ email, password, user_metadata }: any) {
          const cleanEmail = String(email).trim().toLowerCase();
          if (authUsersByEmail.has(cleanEmail)) {
            return { data: { user: null }, error: { message: 'User already registered' } };
          }
          const id = crypto.randomUUID();
          const rec = { id, email: cleanEmail, password, banned_until: null, user_metadata: user_metadata || {} };
          authUsersById.set(id, rec);
          authUsersByEmail.set(cleanEmail, id);
          return { data: { user: structuredClone(rec) }, error: null };
        },
        async getUserById(id: string) {
          const rec = authUsersById.get(id);
          return rec ? { data: { user: structuredClone(rec) }, error: null } : { data: { user: null }, error: { message: 'not found' } };
        },
        async updateUserById(id: string, attrs: any) {
          const rec = authUsersById.get(id);
          if (!rec) return { data: { user: null }, error: { status: 404, message: 'User not found' } };
          if (attrs.password) rec.password = attrs.password;
          if (attrs.ban_duration === 'none') rec.banned_until = null;
          else if (attrs.ban_duration) rec.banned_until = new Date(Date.now() + 876000 * 3600000).toISOString();
          if (attrs.user_metadata) rec.user_metadata = structuredClone(attrs.user_metadata);
          return { data: { user: structuredClone(rec) }, error: null };
        },
        async deleteUser(id: string) {
          const rec = authUsersById.get(id);
          if (rec) {
            authUsersByEmail.delete(rec.email);
            authUsersById.delete(id);
          }
          return { data: {}, error: null };
        },
        async signOut() { return { data: {}, error: null }; },
      },
      async signInWithPassword({ email, password }: any) {
        const uid = authUsersByEmail.get(String(email).trim().toLowerCase());
        const rec = uid ? authUsersById.get(uid) : null;
        if (!rec || rec.password !== password) {
          return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
        }
        const sessionId = crypto.randomUUID();
        const nowIso = nextIso();
        authSessions.set(sessionId, { id: sessionId, user_id: rec.id, created_at: nowIso, not_after: null });
        const jwt = createFakeJwt({
          sub: rec.id,
          session_id: sessionId,
          iat: Math.floor(Date.parse(nowIso) / 1000),
          user_metadata: rec.user_metadata,
        });
        tokens.set(jwt, { userId: rec.id, sessionId });
        return {
          data: {
            user: structuredClone(rec),
            session: { access_token: jwt, refresh_token: `ref-${sessionId}`, expires_in: 3600, user: structuredClone(rec) },
          },
          error: null,
        };
      },
      async getUser(jwt: string) {
        if (!jwt || revokedTokens.has(jwt)) return { data: { user: null }, error: { message: 'Revoked' } };
        const info = tokens.get(jwt);
        const rec = info ? authUsersById.get(info.userId) : null;
        if (!rec) return { data: { user: null }, error: { message: 'Invalid' } };
        if (rec.banned_until && Date.parse(rec.banned_until) > Date.now()) {
          return { data: { user: null }, error: { message: 'Banned' } };
        }
        return { data: { user: structuredClone(rec) }, error: null };
      },
    },
    async rpc(fnName: string, params: Record<string, any>) {
      const nowIso = nextIso();
      const buildUsers = (clinicId: string) =>
        tables.clinic_members
          .filter((m) => m.clinic_id === clinicId && !m.pending_deletion)
          .map((m) =>
            stripSensitiveUserObject({
              ...(m.data_json || {}),
              id: m.id,
              username: m.username,
              displayName: m.display_name,
              role: m.role,
              isActive: m.is_active !== false,
              mustChangePassword: Boolean(m.requires_password_change),
            })
          );

      if (fnName === 'setup_initial_clinic_tx') {
        const cleanKey = String(params.p_license_key || '').trim().toUpperCase();
        const authRow = tables.clinic_setup_authorizations.find(
          (a) => a.token === params.p_setup_token && a.license_key === cleanKey && a.used_at == null
        );
        if (!authRow) return { data: { success: false, error: 'Setup token invalide' }, error: null };
        authRow.used_at = nowIso;
        const edition = normalizeProductEdition(params.p_edition ?? authRow.edition);
        tables.clinics.push({
          id: params.p_clinic_id,
          license_key: cleanKey,
          clinic_name: params.p_clinic_name,
          doctor_name: params.p_doctor_name,
          specialty: params.p_specialty,
          edition,
          settings_json: { ...(params.p_settings_json || {}), edition },
          owner_admin_user_id: params.p_admin_id,
          created_at: nowIso,
          updated_at: nowIso,
        });
        tables.clinic_licenses.push({
          id: params.p_license_id,
          clinic_id: params.p_clinic_id,
          license_key: cleanKey,
          edition,
          license_type: params.p_license_type,
          status: params.p_license_status,
          expires_at: params.p_license_expires_at,
          last_verified_at: nowIso,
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
          permissions_json: {},
          data_json: { id: params.p_admin_id, username: params.p_admin_username, role: 'ADMIN', isActive: true },
          created_at: nowIso,
        });
        tables.clinic_devices.push({
          id: params.p_device_row_id,
          clinic_id: params.p_clinic_id,
          device_id: params.p_device_id,
          member_id: params.p_admin_id,
          device_name: params.p_device_name,
          last_verified_at: nowIso,
          last_activity_at: nowIso,
          status: 'active',
        });
        const cleanDb = structuredClone(params.p_initial_db || {});
        cleanDb.users = buildUsers(params.p_clinic_id);
        cleanDb.settings = { ...(cleanDb.settings || {}), edition };
        tables.clinic_data.push({
          clinic_id: params.p_clinic_id,
          database_data: cleanDb,
          version: 1,
          updated_at: nowIso,
        });
        return { data: { success: true, edition, version: 1, databaseData: cleanDb }, error: null };
      }

      if (fnName === 'upsert_pending_device_authorization_tx') {
        const pendingEdition = normalizeProductEdition(params.p_edition);
        const row = {
          id: `pda-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: params.p_clinic_id,
          license_key: String(params.p_license_key || '').trim().toUpperCase(),
          device_id: params.p_device_id,
          edition: pendingEdition,
          license_type: params.p_license_type ?? null,
          license_status: params.p_license_status || 'active',
          license_expires_at: params.p_license_expires_at ?? null,
          created_at: nowIso,
          expires_at: new Date(Date.now() + 1800 * 1000).toISOString(),
          consumed_at: null,
        };
        tables.clinic_pending_device_authorizations = tables.clinic_pending_device_authorizations.filter(
          (p) => !(p.clinic_id === row.clinic_id && p.device_id === row.device_id)
        );
        tables.clinic_pending_device_authorizations.push(row);
        return { data: { success: true, authorization: row }, error: null };
      }

      if (fnName === 'authorize_clinic_device_tx') {
        const pending = tables.clinic_pending_device_authorizations.find(
          (p) => p.clinic_id === params.p_clinic_id && p.device_id === params.p_device_id && p.consumed_at == null
        );
        if (!pending) return { data: { success: false, errorCode: 'PENDING_AUTH_MISSING', error: 'Missing' }, error: null };
        pending.consumed_at = nowIso;
        const devIdx = tables.clinic_devices.findIndex(
          (d) => d.clinic_id === params.p_clinic_id && d.device_id === params.p_device_id
        );
        const dev = {
          id: devIdx !== -1 ? tables.clinic_devices[devIdx].id : params.p_device_row_id,
          clinic_id: params.p_clinic_id,
          device_id: params.p_device_id,
          member_id: params.p_member_id,
          device_name: params.p_device_name,
          last_username: params.p_username,
          last_user_display_name: params.p_display_name,
          last_verified_at: nowIso,
          last_activity_at: nowIso,
          status: 'active',
        };
        if (devIdx !== -1) tables.clinic_devices[devIdx] = dev;
        else tables.clinic_devices.push(dev);
        return { data: { success: true, device: dev }, error: null };
      }

      if (fnName === 'sync_clinic_edition_from_worker_tx') {
        const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id);
        if (!clinic) return { data: { success: false, statusCode: 404, error: 'Not found' }, error: null };
        const prev = normalizeProductEdition(clinic.edition);
        const next = normalizeProductEdition(params.p_edition);
        const changed = prev !== next;
        clinic.edition = next;
        clinic.settings_json = { ...(clinic.settings_json || {}), edition: next };
        for (const lic of tables.clinic_licenses) {
          if (lic.clinic_id === params.p_clinic_id) lic.edition = next;
        }
        const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id);
        if (dataRow) {
          dataRow.database_data = {
            ...(dataRow.database_data || {}),
            settings: { ...(dataRow.database_data?.settings || {}), edition: next },
          };
          if (changed) dataRow.version = (dataRow.version || 1) + 1;
        }
        if (changed && next === 'SINGLE_USER') {
          for (const s of tables.clinic_member_sessions) {
            if (s.clinic_id === params.p_clinic_id && s.revoked_at == null && s.member_id !== clinic.owner_admin_user_id) {
              s.revoked_at = nowIso;
            }
          }
        }
        return { data: { success: true, changed, previousEdition: prev, edition: next, version: dataRow?.version || 1 }, error: null };
      }

      if (fnName === 'register_clinic_member_session_tx') {
        const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id)!;
        const member = tables.clinic_members.find((m) => m.clinic_id === params.p_clinic_id && m.id === params.p_member_id)!;
        if (normalizeProductEdition(clinic.edition) === 'SINGLE_USER' && member.id !== clinic.owner_admin_user_id) {
          return { data: { success: false, statusCode: 403, error: 'EDITION_SINGLE_USER' }, error: null };
        }
        const authSess = authSessions.get(params.p_session_id)!;
        tables.clinic_member_sessions.push({
          session_id: params.p_session_id,
          auth_user_id: params.p_auth_user_id,
          clinic_id: params.p_clinic_id,
          member_id: params.p_member_id,
          device_id: params.p_device_id,
          issued_at: authSess.created_at,
          revoked_at: null,
          last_activity_at: nowIso,
        });
        return { data: { success: true, sessionId: params.p_session_id, issuedAt: authSess.created_at }, error: null };
      }

      if (fnName === 'create_clinic_member_tx') {
        const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id)!;
        if (normalizeProductEdition(clinic.edition) === 'SINGLE_USER') {
          return { data: { success: false, statusCode: 403, code: 'EDITION_SINGLE_USER', error: 'SOLO blocks employees' }, error: null };
        }
        const userObj = {
          id: params.p_new_member_id,
          username: String(params.p_username).trim().toLowerCase(),
          displayName: params.p_display_name,
          role: String(params.p_role).trim().toUpperCase(),
          isActive: true,
          mustChangePassword: Boolean(params.p_requires_password_change),
        };
        tables.clinic_members.push({
          id: userObj.id,
          clinic_id: params.p_clinic_id,
          auth_user_id: params.p_auth_user_id,
          internal_auth_email: params.p_internal_auth_email,
          username: userObj.username,
          display_name: userObj.displayName,
          role: userObj.role,
          is_active: true,
          pending_deletion: false,
          requires_password_change: userObj.mustChangePassword,
          permissions_json: params.p_permissions_json || {},
          data_json: userObj,
          created_at: nowIso,
        });
        const dataRow = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id)!;
        dataRow.database_data.users = buildUsers(params.p_clinic_id);
        dataRow.version++;
        return { data: { success: true, user: userObj, version: dataRow.version }, error: null };
      }

      if (fnName === 'sync_clinic_data_atomic') {
        const clinic = tables.clinics.find((c) => c.id === params.p_clinic_id)!;
        const authEdition = normalizeProductEdition(clinic.edition);
        if (authEdition === 'SINGLE_USER' && params.p_member_id !== clinic.owner_admin_user_id) {
          return { data: { success: false, statusCode: 403, error: 'SOLO owner only' }, error: null };
        }
        const row = tables.clinic_data.find((d) => d.clinic_id === params.p_clinic_id)!;
        const nextDb = structuredClone(row.database_data || {});
        for (const k of ['patients', 'consultations', 'prescriptions', 'appointments', 'billingRecords']) {
          if (Array.isArray(params.p_incoming_db?.[k])) nextDb[k] = structuredClone(params.p_incoming_db[k]);
        }
        const safeIncomingSettings = { ...(params.p_incoming_db?.settings || {}) };
        delete safeIncomingSettings.edition;
        delete safeIncomingSettings.licenseKey;
        delete safeIncomingSettings.licenseType;
        nextDb.settings = { ...(nextDb.settings || {}), ...safeIncomingSettings, edition: authEdition };
        nextDb.users = buildUsers(params.p_clinic_id);
        row.database_data = nextDb;
        row.version = (row.version || 1) + 1;
        return { data: { success: true, edition: authEdition, version: row.version, data: nextDb, deletedRecords: [] }, error: null };
      }

      return { data: null, error: { message: `Unknown RPC ${fnName}` } };
    },
  };

  return { tables, client: supabaseClient };
}

async function runTests() {
  let workerHttpServer: http.Server | null = null;
  let centralServerHandle: any = null;

  try {
    // =========================================================================
    // [1] Cloudflare Worker & D1 Incremental Migration (0001 -> legacy row -> 0002)
    // =========================================================================
    const { db: d1Sqlite, d1 } = createSqliteD1Adapter();

    // Simulate a legacy license existing BEFORE migration 0002
    const legacyKey = 'MFDZ-LEGACY-0001-2026';
    d1Sqlite
      .prepare(
        `INSERT INTO licenses (license_key, license_type, status, max_devices) VALUES (?, 'lifetime', 'active', 4)`
      )
      .run(legacyKey);

    const mig0002 = fs.readFileSync(
      path.join(rootDir, 'license-worker/migrations/0002_add_edition.sql'),
      'utf8'
    );
    d1Sqlite.exec(mig0002);

    const legacyAfter = d1Sqlite
      .prepare('SELECT edition FROM licenses WHERE license_key = ?')
      .get(legacyKey) as { edition: string };
    assert.strictEqual(
      legacyAfter.edition,
      'MULTI_USER',
      'D1 migration 0002 must preserve legacy licenses and default edition to MULTI_USER'
    );
    assert.strictEqual(normalizeProductEdition(null), 'MULTI_USER');
    assert.strictEqual(normalizeProductEdition(undefined), 'MULTI_USER');
    assert.strictEqual(getEditionCommercialName(undefined), 'MediFlow DZ CLINIC');
    assert.strictEqual(getEditionCommercialName('SINGLE_USER'), 'MediFlow DZ SOLO');

    const workerHandler = createLicenseWorkerHandler();
    const env = { DB: d1, LICENSE_ADMIN_SECRET: ADMIN_SECRET };

    const callWorker = async (pathStr: string, method: string, body?: any, headers: Record<string, string> = {}) => {
      const req = new Request(`https://worker.mediflow.local${pathStr}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const res = await workerHandler(req, env);
      return { status: res.status, data: (await res.json()) as any };
    };

    // Auth enforcement & strict edition validation
    const unauthCreate = await callWorker('/admin/licenses', 'POST', { edition: 'SINGLE_USER', licenseType: 'trial' });
    assert.strictEqual(unauthCreate.status, 401);

    const missingEdition = await callWorker(
      '/admin/licenses',
      'POST',
      { licenseType: 'lifetime', maxDevices: 1 },
      { Authorization: `Bearer ${ADMIN_SECRET}` }
    );
    assert.strictEqual(missingEdition.status, 400);
    assert.strictEqual(missingEdition.data.code, 'INVALID_EDITION');

    const invalidEdition = await callWorker(
      '/admin/licenses',
      'POST',
      { edition: 'ENTERPRISE', licenseType: 'lifetime', maxDevices: 1 },
      { Authorization: `Bearer ${ADMIN_SECRET}` }
    );
    assert.strictEqual(invalidEdition.status, 400);

    // Issue SINGLE_USER trial with maxDevices=2 (proving independence of edition, licenseType, maxDevices)
    const soloTrialRes = await callWorker(
      '/admin/licenses',
      'POST',
      {
        edition: 'SINGLE_USER',
        licenseType: 'trial',
        durationHours: 72,
        maxDevices: 2,
        customerName: 'Dr. Benali SOLO',
      },
      { Authorization: `Bearer ${ADMIN_SECRET}` }
    );
    assert.strictEqual(soloTrialRes.status, 201);
    assert.strictEqual(soloTrialRes.data.license.edition, 'SINGLE_USER');
    assert.strictEqual(soloTrialRes.data.license.editionName, 'MediFlow DZ SOLO');
    assert.strictEqual(soloTrialRes.data.license.licenseType, 'trial');
    assert.strictEqual(soloTrialRes.data.license.maxDevices, 2);
    assert(String(soloTrialRes.data.license.licenseKey).startsWith('MFDZ-SOLO-'));

    // Issue SINGLE_USER lifetime with maxDevices=2 for E2E backend tests
    const soloKey = 'MFDZ-SOLO-ED2E-2026';
    const soloLifetimeRes = await callWorker(
      '/admin/licenses',
      'POST',
      {
        licenseKey: soloKey,
        edition: 'SINGLE_USER',
        licenseType: 'lifetime',
        maxDevices: 2,
        customerName: 'Cabinet Dr. Khelifi',
      },
      { Authorization: `Bearer ${ADMIN_SECRET}` }
    );
    assert.strictEqual(soloLifetimeRes.status, 201);
    assert.strictEqual(soloLifetimeRes.data.license.edition, 'SINGLE_USER');
    assert.strictEqual(soloLifetimeRes.data.license.licenseType, 'lifetime');
    assert.strictEqual(soloLifetimeRes.data.license.maxDevices, 2);

    // Issue MULTI_USER trial with maxDevices=5
    const clinicTrialRes = await callWorker(
      '/admin/licenses',
      'POST',
      { edition: 'MULTI_USER', licenseType: 'trial', durationHours: 48, maxDevices: 5 },
      { Authorization: `Bearer ${ADMIN_SECRET}` }
    );
    assert.strictEqual(clinicTrialRes.status, 201);
    assert.strictEqual(clinicTrialRes.data.license.edition, 'MULTI_USER');
    assert.strictEqual(clinicTrialRes.data.license.editionName, 'MediFlow DZ CLINIC');
    assert.strictEqual(clinicTrialRes.data.license.licenseType, 'trial');
    assert.strictEqual(clinicTrialRes.data.license.maxDevices, 5);

    // Verify legacy license returns MULTI_USER on /activate & /verify
    const legAct = await callWorker('/activate', 'POST', { licenseKey: legacyKey, deviceId: 'LEGACY-DEV-1' });
    assert.strictEqual(legAct.status, 200);
    assert.strictEqual(legAct.data.edition, 'MULTI_USER');
    assert.strictEqual(legAct.data.editionName, 'MediFlow DZ CLINIC');
    const legVer = await callWorker('/verify', 'POST', { licenseKey: legacyKey, deviceId: 'LEGACY-DEV-1' });
    assert.strictEqual(legVer.status, 200);
    assert.strictEqual(legVer.data.edition, 'MULTI_USER');

    console.log('   ✔ PASS [1/4] Cloudflare Worker & D1 migration 0002 (edition/type/maxDevices independence + legacy default)');

    // =========================================================================
    // [2] Live Worker HTTP + Express CentralBackend Integration (SOLO -> Upgrade -> Downgrade)
    // =========================================================================
    workerHttpServer = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const bodyBuf = Buffer.concat(chunks);
      const fullUrl = `http://127.0.0.1${req.url || '/'}`;
      const webReq = new Request(fullUrl, {
        method: req.method || 'GET',
        headers: req.headers as any,
        body: req.method !== 'GET' && req.method !== 'HEAD' ? bodyBuf : undefined,
      });
      const webRes = await workerDefault.fetch(webReq, env);
      res.statusCode = webRes.status;
      webRes.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await webRes.arrayBuffer()));
    });

    await new Promise<void>((resolve) => workerHttpServer!.listen(0, '127.0.0.1', resolve));
    const workerPort = (workerHttpServer.address() as any).port;
    process.env.MEDIFLOW_WORKER_API = `http://127.0.0.1:${workerPort}`;
    process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY = '1';

    const centralDbPath = path.join(tmpBase, 'central-editions.db');
    centralServerHandle = await startCentralBackendHttpServer(0, centralDbPath);
    const centralUrl = centralServerHandle.url as string;

    const callCentral = async (subPath: string, method: string, body?: any, token?: string) => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${centralUrl}${subPath}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return { status: res.status, data: (await res.json()) as any };
    };

    // Activate SOLO key on PC1
    const cAct1 = await callCentral('/license/activate', 'POST', { licenseKey: soloKey, deviceId: 'SOLO-PC-1' });
    assert.strictEqual(cAct1.status, 200);
    assert.strictEqual(cAct1.data.edition, 'SINGLE_USER');
    assert.strictEqual(cAct1.data.editionName, 'MediFlow DZ SOLO');
    assert.strictEqual(cAct1.data.maxDevices, 2);
    assert(cAct1.data.setupAuthorizationToken);

    // Setup SOLO clinic
    const cSetup = await callCentral('/clinic/setup', 'POST', {
      licenseKey: soloKey,
      deviceId: 'SOLO-PC-1',
      deviceName: 'Cabinet Principal SOLO',
      setupAuthorizationToken: cAct1.data.setupAuthorizationToken,
      clinic: {
        clinicName: 'Cabinet Dr. Khelifi',
        doctorName: 'Dr. Khelifi',
        specialty: 'Médecine Générale',
        licenseKey: soloKey,
      },
      admin: {
        username: 'dr_khelifi',
        fullName: 'Dr. Khelifi',
        password: 'SoloStrongPassword#2026',
      },
    });
    assert.strictEqual(cSetup.status, 200);
    assert.strictEqual(cSetup.data.success, true);
    assert.strictEqual(cSetup.data.edition, 'SINGLE_USER');
    const ownerToken1 = cSetup.data.sessionToken as string;

    // SOLO owner cannot create employees
    const soloCreateEmp = await callCentral(
      '/users/create',
      'POST',
      { user: { username: 'sec_solo', displayName: 'Sec Solo', role: 'SECRETARY' }, password: 'SecPassword#2026' },
      ownerToken1
    );
    assert.strictEqual(soloCreateEmp.status, 403);
    assert.strictEqual(soloCreateEmp.data.code, 'EDITION_SINGLE_USER');

    // SOLO owner can sync medical records & cannot spoof edition in settings
    const soloSync = await callCentral(
      '/data/sync',
      'POST',
      {
        baseVersion: 1,
        databaseData: {
          settings: { clinicName: 'Cabinet Dr. Khelifi SOLO', edition: 'MULTI_USER' },
          patients: [{ id: 'pat-solo-1', firstName: 'Karim', lastName: 'Ziani', updatedAt: new Date().toISOString() }],
        },
      },
      ownerToken1
    );
    assert.strictEqual(soloSync.status, 200);
    assert.strictEqual(soloSync.data.data.settings.edition, 'SINGLE_USER', 'Central sync must reject spoofed edition');
    assert.strictEqual(soloSync.data.data.patients.length, 1);

    // SOLO with maxDevices=2 allows owner to link PC2 and manage devices
    const cAct2 = await callCentral('/license/activate', 'POST', { licenseKey: soloKey, deviceId: 'SOLO-PC-2' });
    assert.strictEqual(cAct2.status, 200);
    assert.strictEqual(cAct2.data.edition, 'SINGLE_USER');

    const cAuth2 = await callCentral('/devices/authorize', 'POST', {
      licenseKey: soloKey,
      deviceId: 'SOLO-PC-2',
      deviceName: 'Portable Maison',
      username: 'dr_khelifi',
      password: 'SoloStrongPassword#2026',
    });
    assert.strictEqual(cAuth2.status, 200);
    assert.strictEqual(cAuth2.data.success, true);

    // PC3 hits Worker maxDevices=2
    const cAct3Blocked = await callCentral('/license/activate', 'POST', { licenseKey: soloKey, deviceId: 'SOLO-PC-3' });
    assert.strictEqual(cAct3Blocked.data.valid, false);
    assert.strictEqual(cAct3Blocked.data.isDeviceLimitReached, true);

    // Owner manages devices on SOLO
    const devListSolo = await callCentral('/devices', 'GET', undefined, ownerToken1);
    assert.strictEqual(devListSolo.status, 200);
    assert.strictEqual(devListSolo.data.devices.length, 2);

    const revokeDev2 = await callCentral('/devices/revoke', 'POST', { deviceId: 'SOLO-PC-2' }, ownerToken1);
    assert.strictEqual(revokeDev2.status, 200);

    // UPGRADE license SINGLE_USER -> MULTI_USER on Worker (keeping same licenseKey & devices)
    const upgradeRes = await callWorker(
      `/admin/licenses/${encodeURIComponent(soloKey)}`,
      'PATCH',
      { edition: 'MULTI_USER', maxDevices: 4 },
      { Authorization: `Bearer ${ADMIN_SECRET}` }
    );
    assert.strictEqual(upgradeRes.status, 200);
    assert.strictEqual(upgradeRes.data.previousEdition, 'SINGLE_USER');
    assert.strictEqual(upgradeRes.data.license.edition, 'MULTI_USER');

    // Central verify syncs upgraded edition automatically
    const cVerUp = await callCentral('/license/verify', 'POST', { licenseKey: soloKey, deviceId: 'SOLO-PC-1' });
    assert.strictEqual(cVerUp.data.valid, true);
    assert.strictEqual(cVerUp.data.edition, 'MULTI_USER');

    // Owner can now create employees!
    const createEmpAfterUp = await callCentral(
      '/users/create',
      'POST',
      { user: { username: 'sec_amina', displayName: 'Amina Sec', role: 'SECRETARY' }, password: 'AminaPassword#2026' },
      ownerToken1
    );
    assert.strictEqual(createEmpAfterUp.status, 200);
    assert.strictEqual(createEmpAfterUp.data.success, true);

    // Employee authorizes PC3
    await callCentral('/license/activate', 'POST', { licenseKey: soloKey, deviceId: 'SOLO-PC-3' });
    const empAuth = await callCentral('/devices/authorize', 'POST', {
      licenseKey: soloKey,
      deviceId: 'SOLO-PC-3',
      deviceName: 'Poste Secrétariat',
      username: 'sec_amina',
      password: 'AminaPassword#2026',
    });
    assert.strictEqual(empAuth.status, 200);
    const empToken = empAuth.data.token as string;

    // DOWNGRADE license MULTI_USER -> SINGLE_USER on Worker
    const downgradeRes = await callWorker(
      `/admin/licenses/${encodeURIComponent(soloKey)}`,
      'PATCH',
      { edition: 'SINGLE_USER' },
      { Authorization: `Bearer ${ADMIN_SECRET}` }
    );
    assert.strictEqual(downgradeRes.status, 200);
    assert.strictEqual(downgradeRes.data.license.edition, 'SINGLE_USER');

    // Central verify syncs downgrade, revokes employee session, preserves data & user rows
    const cVerDown = await callCentral('/license/verify', 'POST', { licenseKey: soloKey, deviceId: 'SOLO-PC-1' });
    assert.strictEqual(cVerDown.data.valid, true);
    assert.strictEqual(cVerDown.data.edition, 'SINGLE_USER');

    // Employee session rejected
    const empDataAfterDown = await callCentral('/data', 'GET', undefined, empToken);
    assert.strictEqual(empDataAfterDown.status, 401);

    // Employee re-login blocked by SINGLE_USER
    const empReauth = await callCentral('/devices/authorize', 'POST', {
      licenseKey: soloKey,
      deviceId: 'SOLO-PC-3',
      deviceName: 'Poste Secrétariat',
      username: 'sec_amina',
      password: 'AminaPassword#2026',
    });
    assert.strictEqual(empReauth.status, 403);
    assert.strictEqual(empReauth.data.code, 'EDITION_SINGLE_USER');

    // Owner retains all clinical data & employee DB row preserved non-destructively
    const ownerDataAfterDown = await callCentral('/data', 'GET', undefined, ownerToken1);
    assert.strictEqual(ownerDataAfterDown.status, 200);
    assert.strictEqual(ownerDataAfterDown.data.data.patients.length, 1);
    const centralUsersCount = centralServerHandle.backend.db
      .prepare('SELECT COUNT(*) AS cnt FROM central_users WHERE username = ?')
      .get('sec_amina') as { cnt: number };
    assert.strictEqual(centralUsersCount.cnt, 1, 'Downgrade must preserve historical employee row in central_users');

    console.log('   ✔ PASS [2/4] Live Worker HTTP <-> CentralBackend SOLO / Upgrade / Non-destructive Downgrade');

    // =========================================================================
    // [3] Supabase Edge Functions (clinic-public + clinic-api) + Worker Bridge
    // =========================================================================
    const supaKey = 'MFDZ-SOLO-SUPA-2026';
    await callWorker(
      '/admin/licenses',
      'POST',
      { licenseKey: supaKey, edition: 'SINGLE_USER', licenseType: 'trial', durationHours: 120, maxDevices: 2 },
      { Authorization: `Bearer ${ADMIN_SECRET}` }
    );

    const supa = createEditionSupabaseHarness();
    const bridgeWorkerFetch: typeof fetch = async (url, init) => {
      const target = String(url || '');
      const u = new URL(target.startsWith('http') ? target : `https://worker.mediflow.local${target}`);
      const req = new Request(`https://worker.mediflow.local${u.pathname}`, {
        method: init?.method || 'POST',
        headers: init?.headers as any,
        body: init?.body,
      });
      return workerHandler(req, env);
    };

    const clinicPublic = createClinicPublicHandler({
      createAdminClient: () => supa.client,
      createPublicAuthClient: () => supa.client,
      fetchImpl: bridgeWorkerFetch,
    });
    const clinicApi = createClinicApiHandler({
      createAdminClient: () => supa.client,
      createPublicAuthClient: () => supa.client,
    });

    const callSupaPublic = async (subPath: string, body: any) => {
      const res = await clinicPublic(
        new Request(`https://supa.local/functions/v1/clinic-public${subPath}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      );
      return { status: res.status, data: (await res.json()) as any };
    };
    const callSupaApi = async (subPath: string, method: string, body: any, token: string, devId: string) => {
      const res = await clinicApi(
        new Request(`https://supa.local/functions/v1/clinic-api${subPath}`, {
          method,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Device-Id': devId },
          ...(method !== 'GET' ? { body: JSON.stringify(body) } : {}),
        })
      );
      return { status: res.status, data: (await res.json()) as any };
    };

    const sAct1 = await callSupaPublic('/license/activate', { licenseKey: supaKey, deviceId: 'SUPA-PC-1' });
    assert.strictEqual(sAct1.status, 200);
    assert.strictEqual(sAct1.data.edition, 'SINGLE_USER');
    assert.strictEqual(sAct1.data.editionName, 'MediFlow DZ SOLO');

    const sSetup = await callSupaPublic('/clinic/setup', {
      licenseKey: supaKey,
      deviceId: 'SUPA-PC-1',
      deviceName: 'Supa SOLO PC1',
      setupAuthorizationToken: sAct1.data.setupAuthorizationToken,
      clinic: { clinicName: 'Clinique Supa SOLO', doctorName: 'Dr. Mansouri', specialty: 'Cardio' },
      admin: { username: 'owner_supa', displayName: 'Dr. Mansouri', password: 'SupaOwnerPassword#2026' },
    });
    assert.strictEqual(sSetup.status, 200);
    assert.strictEqual(sSetup.data.edition, 'SINGLE_USER');
    const supaOwnerToken = sSetup.data.sessionToken as string;

    // Permission parity check across Shared TS & CJS
    assert.strictEqual(hasFrontendPermission({ role: 'ADMIN', clinicEdition: 'SINGLE_USER' }, 'users.create'), false);
    assert.strictEqual(hasFrontendPermission({ role: 'ADMIN', clinicEdition: 'SINGLE_USER' }, 'devices.view'), true);
    assert.strictEqual(hasFrontendPermission({ role: 'ADMIN', clinicEdition: 'SINGLE_USER' }, 'devices.revoke'), true);
    assert.strictEqual(canAccessModule({ role: 'ADMIN', clinicEdition: 'SINGLE_USER' }, 'users'), false);
    assert.strictEqual(canAccessModule({ role: 'ADMIN', clinicEdition: 'SINGLE_USER' }, 'devices'), true);
    assert.strictEqual(hasPermission({ role: 'ADMIN', clinicEdition: 'SINGLE_USER' }, 'users.create'), false);
    assert.strictEqual(hasPermission({ role: 'ADMIN', clinicEdition: 'SINGLE_USER' }, 'devices.revoke'), true);
    assert.strictEqual(permissionsCjs.hasPermission({ role: 'ADMIN', clinicEdition: 'SINGLE_USER' }, 'users.create'), false);
    assert.strictEqual(permissionsCjs.hasPermission({ role: 'ADMIN', clinicEdition: 'SINGLE_USER' }, 'devices.view'), true);
    assert.strictEqual(isSoloEdition('SINGLE_USER'), true);
    assert.strictEqual(isSoloEdition(undefined), false);

    // SOLO Edge endpoints block employee management
    const sCreateBlocked = await callSupaApi(
      '/users/create',
      'POST',
      { user: { username: 'sec_blocked', displayName: 'Blocked', role: 'SECRETARY' }, password: 'BlockedPassword#2026' },
      supaOwnerToken,
      'SUPA-PC-1'
    );
    assert.strictEqual(sCreateBlocked.status, 403);
    assert.strictEqual(sCreateBlocked.data.code, 'EDITION_SINGLE_USER');

    const sUpdateAccessBlocked = await callSupaApi(
      '/users/update-access',
      'POST',
      { userId: 'usr-any', role: 'DOCTOR' },
      supaOwnerToken,
      'SUPA-PC-1'
    );
    assert.strictEqual(sUpdateAccessBlocked.status, 403);
    assert.strictEqual(sUpdateAccessBlocked.data.code, 'EDITION_SINGLE_USER');

    // SOLO data sync ignores spoofed settings.edition
    const sSyncSolo = await callSupaApi(
      '/data/sync',
      'POST',
      {
        baseVersion: 1,
        databaseData: {
          settings: { clinicName: 'Clinique Supa SOLO', edition: 'MULTI_USER' },
          patients: [{ id: 'supa-pat-1', firstName: 'Yacine', lastName: 'Amrani' }],
        },
      },
      supaOwnerToken,
      'SUPA-PC-1'
    );
    assert.strictEqual(sSyncSolo.status, 200);
    assert.strictEqual(sSyncSolo.data.edition, 'SINGLE_USER');
    assert.strictEqual(sSyncSolo.data.data.settings.edition, 'SINGLE_USER');

    // SOLO with maxDevices=2 allows owner to link PC2 and manage devices
    const sAct2 = await callSupaPublic('/license/activate', { licenseKey: supaKey, deviceId: 'SUPA-PC-2' });
    assert.strictEqual(sAct2.status, 200);
    const sAuth2 = await callSupaPublic('/devices/authorize', {
      licenseKey: supaKey,
      deviceId: 'SUPA-PC-2',
      deviceName: 'Supa SOLO PC2',
      username: 'owner_supa',
      password: 'SupaOwnerPassword#2026',
    });
    assert.strictEqual(sAuth2.status, 200);
    const sDevList = await callSupaApi('/devices', 'GET', null, supaOwnerToken, 'SUPA-PC-1');
    assert.strictEqual(sDevList.status, 200);
    assert.strictEqual(sDevList.data.devices.length, 2);

    // Upgrade Worker -> MULTI_USER, verify via clinic-public, create employee & login
    await callWorker(
      `/admin/licenses/${encodeURIComponent(supaKey)}`,
      'PATCH',
      { edition: 'MULTI_USER', maxDevices: 5 },
      { Authorization: `Bearer ${ADMIN_SECRET}` }
    );
    const sVerUp = await callSupaPublic('/license/verify', { licenseKey: supaKey, deviceId: 'SUPA-PC-1' });
    assert.strictEqual(sVerUp.status, 200);
    assert.strictEqual(sVerUp.data.edition, 'MULTI_USER');

    const sCreateEmp = await callSupaApi(
      '/users/create',
      'POST',
      { user: { username: 'sec_supa', displayName: 'Sec Supa', role: 'SECRETARY' }, password: 'SupaSecPassword#2026' },
      supaOwnerToken,
      'SUPA-PC-1'
    );
    assert.strictEqual(sCreateEmp.status, 200);

    await callSupaPublic('/license/activate', { licenseKey: supaKey, deviceId: 'SUPA-PC-3' });
    const sEmpLogin = await callSupaPublic('/devices/authorize', {
      licenseKey: supaKey,
      deviceId: 'SUPA-PC-3',
      deviceName: 'Supa Sec PC3',
      username: 'sec_supa',
      password: 'SupaSecPassword#2026',
    });
    assert.strictEqual(sEmpLogin.status, 200);
    const supaEmpToken = sEmpLogin.data.sessionToken as string;

    // Downgrade Worker -> SINGLE_USER, verify via clinic-public, check revocation & data preservation
    await callWorker(
      `/admin/licenses/${encodeURIComponent(supaKey)}`,
      'PATCH',
      { edition: 'SINGLE_USER' },
      { Authorization: `Bearer ${ADMIN_SECRET}` }
    );
    const sVerDown = await callSupaPublic('/license/verify', { licenseKey: supaKey, deviceId: 'SUPA-PC-1' });
    assert.strictEqual(sVerDown.status, 200);
    assert.strictEqual(sVerDown.data.edition, 'SINGLE_USER');

    const sEmpBlockedAfterDown = await callSupaApi('/data', 'GET', null, supaEmpToken, 'SUPA-PC-3');
    assert.strictEqual(sEmpBlockedAfterDown.status, 401);

    const sEmpReloginBlocked = await callSupaPublic('/devices/authorize', {
      licenseKey: supaKey,
      deviceId: 'SUPA-PC-3',
      deviceName: 'Supa Sec PC3',
      username: 'sec_supa',
      password: 'SupaSecPassword#2026',
    });
    assert.strictEqual(sEmpReloginBlocked.status, 403);
    assert.strictEqual(sEmpReloginBlocked.data.code, 'EDITION_SINGLE_USER');

    assert.strictEqual(supa.tables.clinic_members.length, 2, 'Downgrade preserves secondary clinic_members row');
    const sOwnerDataAfterDown = await callSupaApi('/data', 'GET', null, supaOwnerToken, 'SUPA-PC-1');
    assert.strictEqual(sOwnerDataAfterDown.status, 200);
    assert.strictEqual(sOwnerDataAfterDown.data.data.patients.length, 1);

    console.log('   ✔ PASS [3/4] Supabase Edge Functions (clinic-public + clinic-api) SOLO / Upgrade / Downgrade');

    // =========================================================================
    // [4] Electron Local SQLite Migration V13 & Offline Auth/Permissions Enforcement
    // =========================================================================
    const localDbPath = path.join(tmpBase, 'local-solo-test.db');
    process.env.MEDIFLOW_TEST_DB_PATH = localDbPath;
    process.env.MEDIFLOW_IS_TEST_ENV = '1';

    const dbInit = databaseCjs.initDatabase(localDbPath);
    assert.strictEqual(dbInit.success, true);

    const localSetup = authCjs.setupInitialCabinetAndAdmin({
      clinic: {
        clinicName: 'Cabinet Local SOLO',
        doctorName: 'Dr. Local',
        specialty: 'Pédiatrie',
        licenseKey: 'MEDI-LOCAL-SOLO-1',
        edition: 'SINGLE_USER',
      },
      admin: {
        username: 'dr_local',
        fullName: 'Dr. Local',
        password: 'LocalStrongPassword#2026',
      },
      deviceId: 'LOCAL-PC-1',
      deviceName: 'PC Local SOLO',
    });
    assert.strictEqual(localSetup.success, true);
    assert.strictEqual(authCjs.getActiveClinicEdition(), 'SINGLE_USER');

    const localCreateBlocked = authCjs.createUserAccount(
      localSetup.sessionToken,
      { username: 'sec_local', displayName: 'Sec', role: 'SECRETARY' },
      'SecLocalPass#2026'
    );
    assert.strictEqual(localCreateBlocked.success, false);
    assert.strictEqual(localCreateBlocked.code, 'EDITION_SINGLE_USER');

    // Attempt to spoof settings.edition via saveDatabase -> must remain SINGLE_USER
    const localDbRead = databaseCjs.getDatabase().data;
    localDbRead.settings.edition = 'MULTI_USER';
    databaseCjs.saveDatabase(localDbRead);
    const localDbAfterSave = databaseCjs.getDatabase().data;
    assert.strictEqual(localDbAfterSave.settings.edition, 'SINGLE_USER');

    // Device listing remains available for owner in SOLO
    const localDevices = authCjs.getClinicDevices(localSetup.sessionToken);
    assert.strictEqual(localDevices.success, true);
    assert.strictEqual(localDevices.devices.length, 1);

    console.log('   ✔ PASS [4/4] Electron Local SQLite Migration V13 + auth.cjs SOLO enforcement');
    console.log('\n===========================================================================');
    console.log('   ALL COMMERCIAL EDITIONS TESTS PASSED (4/4)                               ');
    console.log('===========================================================================');
  } finally {
    try {
      if (centralServerHandle?.close) await centralServerHandle.close();
    } catch {}
    try {
      if (workerHttpServer) await new Promise((res) => workerHttpServer!.close(res));
    } catch {}
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('❌ Commercial editions test failure:', err);
  process.exit(1);
});
