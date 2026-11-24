import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { jsonResponse, optionsResponse } from '../_shared/cors.ts';
import {
  callWorkerActivate,
  callWorkerVerify,
  evaluateDeviceOfflineGrace,
  getEditionCommercialName,
  normalizeProductEdition,
  parseExpiryTimestamp,
  type ProductEdition,
  type WorkerVerifyResponse,
} from '../_shared/licenseWorker.ts';
import { verifyLegacyScryptPassword } from '../_shared/legacyScrypt.ts';
import { checkRateLimit, clearRateLimit, recordAuthFailure } from '../_shared/rateLimit.ts';
import {
  generateInternalAuthEmail,
  sanitizeDatabaseForActor,
  sanitizeDatabasePayloadForSync,
  stripSensitiveUserObject,
  validateDeletedRecordsForRole,
} from '../_shared/sanitize.ts';
import {
  parsePermissionsJson,
  resolveEffectivePermissions,
  type UserRole,
} from '../_shared/permissions.ts';
import {
  extractJwtSessionId,
  resolveAuthenticatedContext,
} from '../_shared/authContext.ts';

export interface ClinicPublicHandlerDeps {
  createAdminClient: () => SupabaseClient;
  createPublicAuthClient: () => SupabaseClient;
  fetchImpl?: typeof fetch;
}

function getSubPath(req: Request): string {
  const url = new URL(req.url);
  const full = url.pathname;
  const marker = '/clinic-public';
  const idx = full.indexOf(marker);
  const tail = idx !== -1 ? full.slice(idx + marker.length) : full;
  return tail.replace(/\/+$/, '') || '/';
}

function generateRecoveryCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const arr = new Uint8Array(16);
  globalThis.crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < 16; i++) out += chars[arr[i] % chars.length];
  return `MFDZ-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}-${out.slice(12, 16)}`;
}

type SetupTokenFailureCode =
  | 'TOKEN_MISSING'
  | 'TOKEN_NOT_FOUND'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_ALREADY_USED'
  | 'TOKEN_DEVICE_MISMATCH'
  | 'TOKEN_LICENSE_MISMATCH'
  | 'TOKEN_DATABASE_ERROR';

type IssueTokenResult =
  | { ok: true; token: string }
  | { ok: false; status: number; code: SetupTokenFailureCode; error: string };

async function issueOrReuseAuthorizationToken(
  supabaseAdmin: SupabaseClient,
  prefix: 'sat' | 'mig',
  ttlMs: number,
  cleanKey: string,
  cleanDevId: string,
  meta: {
    edition?: ProductEdition | string | null;
    licenseType?: string | null;
    status?: string | null;
    expiresAt?: string | null;
  }
): Promise<IssueTokenResult> {
  const normalizedKey = String(cleanKey || '').trim().toUpperCase();
  const normalizedDevId = String(cleanDevId || '').trim();
  if (!normalizedKey || !normalizedDevId) {
    return {
      ok: false,
      status: 400,
      code: 'TOKEN_MISSING',
      error: "Clé de licence et identifiant d'appareil requis pour délivrer un jeton d'autorisation.",
    };
  }

  const nowMs = Date.now();
  const nextExpiresIso = new Date(nowMs + ttlMs).toISOString();

  const { data: existingRow, error: selectErr } = await supabaseAdmin
    .from('clinic_setup_authorizations')
    .select('*')
    .eq('license_key', normalizedKey)
    .eq('device_id', normalizedDevId)
    .like('token', `${prefix}-%`)
    .is('used_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (selectErr) {
    return {
      ok: false,
      status: 503,
      code: 'TOKEN_DATABASE_ERROR',
      error:
        "Erreur de base de données lors de la recherche du jeton d'autorisation. Veuillez réessayer.",
    };
  }

  const existingExpMs = existingRow ? Date.parse(String(existingRow.expires_at || '')) : NaN;
  const resolvedEdition = normalizeProductEdition(meta.edition ?? existingRow?.edition);
  if (existingRow && Number.isFinite(existingExpMs) && existingExpMs > nowMs) {
    const { data: updatedRow, error: updateErr } = await supabaseAdmin
      .from('clinic_setup_authorizations')
      .update({
        expires_at: nextExpiresIso,
        edition: resolvedEdition,
        license_type: meta.licenseType ?? existingRow.license_type,
        license_status: meta.status ?? existingRow.license_status,
        license_expires_at:
          meta.expiresAt !== undefined ? meta.expiresAt : existingRow.license_expires_at,
      })
      .eq('token', existingRow.token)
      .eq('license_key', normalizedKey)
      .eq('device_id', normalizedDevId)
      .is('used_at', null)
      .select('*')
      .maybeSingle();

    const updatedExpMs = updatedRow ? Date.parse(String(updatedRow.expires_at || '')) : NaN;
    if (
      updateErr ||
      !updatedRow ||
      updatedRow.token !== existingRow.token ||
      String(updatedRow.license_key || '').trim().toUpperCase() !== normalizedKey ||
      String(updatedRow.device_id || '').trim() !== normalizedDevId ||
      (updatedRow.used_at ?? null) !== null ||
      !Number.isFinite(updatedExpMs) ||
      updatedExpMs <= nowMs
    ) {
      return {
        ok: false,
        status: 503,
        code: 'TOKEN_DATABASE_ERROR',
        error:
          "Erreur de base de données lors du renouvellement du jeton d'autorisation. Veuillez réessayer.",
      };
    }

    return { ok: true, token: updatedRow.token };
  }

  const { error: deleteErr } = await supabaseAdmin
    .from('clinic_setup_authorizations')
    .delete()
    .eq('license_key', normalizedKey)
    .eq('device_id', normalizedDevId)
    .like('token', `${prefix}-%`)
    .is('used_at', null);

  if (deleteErr) {
    return {
      ok: false,
      status: 503,
      code: 'TOKEN_DATABASE_ERROR',
      error:
        "Erreur de base de données lors du nettoyage des anciens jetons d'autorisation. Veuillez réessayer.",
    };
  }

  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  const randHex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const token = `${prefix}-${nowMs}-${randHex}`;

  const { data: insertedRow, error: insertErr } = await supabaseAdmin
    .from('clinic_setup_authorizations')
    .insert({
      token,
      license_key: normalizedKey,
      device_id: normalizedDevId,
      edition: normalizeProductEdition(meta.edition),
      license_type: meta.licenseType ?? null,
      license_status: meta.status ?? 'active',
      license_expires_at: meta.expiresAt ?? null,
      expires_at: nextExpiresIso,
    })
    .select('*')
    .maybeSingle();

  const insertedExpMs = insertedRow ? Date.parse(String(insertedRow.expires_at || '')) : NaN;
  if (
    insertErr ||
    !insertedRow ||
    insertedRow.token !== token ||
    String(insertedRow.license_key || '').trim().toUpperCase() !== normalizedKey ||
    String(insertedRow.device_id || '').trim() !== normalizedDevId ||
    (insertedRow.used_at ?? null) !== null ||
    !Number.isFinite(insertedExpMs) ||
    insertedExpMs <= nowMs
  ) {
    return {
      ok: false,
      status: 503,
      code: 'TOKEN_DATABASE_ERROR',
      error:
        "Erreur de base de données lors de l'enregistrement du jeton d'autorisation. Veuillez réessayer.",
    };
  }

  return { ok: true, token: insertedRow.token };
}

function isWorkerRevokedOrExpiredError(workerRes: { status?: string | null; error?: string } | null): boolean {
  if (!workerRes) return false;
  const statusStr = String(workerRes.status || '').trim().toLowerCase();
  if (statusStr === 'revoked' || statusStr === 'expired' || statusStr === 'suspended') {
    return true;
  }
  const msg = String(workerRes.error || '');
  return /révoqu|revoqu|revoked|expir|suspend/i.test(msg);
}

type PendingDeviceAuthResult =
  | { ok: true; authorization: Record<string, unknown> }
  | { ok: false; status: number; isRevoked?: boolean; error: string };

async function issueOrReusePendingDeviceAuthorization(
  supabaseAdmin: SupabaseClient,
  params: {
    clinicId: string;
    licenseKey: string;
    deviceId: string;
    edition?: ProductEdition | string | null;
    licenseType?: string | null;
    licenseStatus?: string | null;
    licenseExpiresAt?: string | null;
    ttlSeconds?: number;
  }
): Promise<PendingDeviceAuthResult> {
  const cleanClinicId = String(params.clinicId || '').trim();
  const cleanKey = String(params.licenseKey || '').trim().toUpperCase();
  const cleanDevId = String(params.deviceId || '').trim();

  if (!cleanClinicId || !cleanKey || !cleanDevId) {
    return {
      ok: false,
      status: 400,
      error: "Identifiants de clinique, de licence ou d'appareil manquants.",
    };
  }

  const { data: txRes, error: txErr } = await supabaseAdmin.rpc(
    'upsert_pending_device_authorization_tx',
    {
      p_clinic_id: cleanClinicId,
      p_license_key: cleanKey,
      p_device_id: cleanDevId,
      p_license_type: params.licenseType ?? null,
      p_license_status: params.licenseStatus ?? 'active',
      p_license_expires_at: params.licenseExpiresAt ?? null,
      p_ttl_seconds: params.ttlSeconds ?? 1800,
      p_edition: normalizeProductEdition(params.edition),
    }
  );

  if (txErr || !txRes) {
    return {
      ok: false,
      status: 503,
      error:
        txErr?.message ||
        "Impossible d'enregistrer l'autorisation temporaire de cet appareil. Veuillez réessayer.",
    };
  }

  if (!txRes.success) {
    if (txRes.isRevoked) {
      return {
        ok: false,
        status: 403,
        isRevoked: true,
        error: txRes.error || "Cet appareil a été révoqué par l'administrateur de la clinique.",
      };
    }
    return {
      ok: false,
      status: 503,
      error:
        txRes.error ||
        "Impossible d'enregistrer l'autorisation temporaire de cet appareil. Veuillez réessayer.",
    };
  }

  const authRow = txRes.authorization as Record<string, unknown> | undefined;
  const authExpMs = authRow ? parseExpiryTimestamp(String(authRow.expires_at || '')) : null;
  if (
    !authRow ||
    String(authRow.clinic_id || '').trim() !== cleanClinicId ||
    String(authRow.license_key || '').trim().toUpperCase() !== cleanKey ||
    String(authRow.device_id || '').trim() !== cleanDevId ||
    (authRow.consumed_at ?? null) !== null ||
    authExpMs === null ||
    authExpMs <= Date.now()
  ) {
    return {
      ok: false,
      status: 503,
      error: "Autorisation temporaire d'appareil invalide ou non confirmée en base de données.",
    };
  }

  return { ok: true, authorization: authRow };
}

async function registerValidatedClinicSession(
  supabaseAdmin: SupabaseClient,
  params: {
    accessToken: string | undefined;
    expectedAuthUserId: string;
    clinicId: string;
    memberId: string;
    deviceId: string;
  }
): Promise<{ success: boolean; statusCode?: number; sessionId?: string; error?: string }> {
  const { accessToken, expectedAuthUserId, clinicId, memberId, deviceId } = params;
  if (!accessToken || !expectedAuthUserId || !clinicId || !memberId || !deviceId) {
    return { success: false, statusCode: 400, error: 'Paramètres de session serveur incomplets.' };
  }

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(accessToken);
  if (userErr || !userData?.user || userData.user.id !== expectedAuthUserId) {
    return {
      success: false,
      statusCode: 401,
      error: userErr?.message || 'Jeton Auth invalide lors de la création de session.',
    };
  }

  const sessionId = extractJwtSessionId(accessToken);
  if (!sessionId) {
    return {
      success: false,
      statusCode: 401,
      error: 'Identifiant de session JWT (session_id) manquant pour la session serveur.',
    };
  }

  const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc(
    'register_clinic_member_session_tx',
    {
      p_session_id: sessionId,
      p_auth_user_id: userData.user.id,
      p_clinic_id: clinicId,
      p_member_id: memberId,
      p_device_id: deviceId,
    }
  );

  if (rpcErr || !rpcRes?.success) {
    const statusCode =
      typeof rpcRes?.statusCode === 'number' && Number.isFinite(rpcRes.statusCode)
        ? rpcRes.statusCode
        : rpcErr
          ? 503
          : 500;
    return {
      success: false,
      statusCode,
      error:
        rpcRes?.error ||
        rpcErr?.message ||
        "Impossible d'enregistrer la session serveur pour cet appareil.",
    };
  }

  return { success: true, sessionId };
}

async function cleanupFailedAuthSession(
  supabaseAdmin: SupabaseClient,
  accessToken: string | undefined
): Promise<void> {
  if (accessToken) {
    await supabaseAdmin.auth.admin.signOut(accessToken, 'local').catch(() => {});
  }
}

async function syncClinicEditionWithWorker(
  supabaseAdmin: SupabaseClient,
  clinic: { id: string; edition?: unknown; settings_json?: unknown },
  cleanKey: string,
  workerRes: WorkerVerifyResponse | null | undefined,
  cleanDevId: string
): Promise<ProductEdition> {
  const settingsObj = (clinic.settings_json || {}) as Record<string, unknown>;
  const currentEdition = normalizeProductEdition(clinic.edition ?? settingsObj.edition);
  if (!workerRes || workerRes.valid !== true) {
    return currentEdition;
  }

  const workerEdition = normalizeProductEdition(workerRes.edition);
  if (workerEdition !== currentEdition) {
    try {
      const { data: syncRes } = await supabaseAdmin.rpc('sync_clinic_edition_from_worker_tx', {
        p_clinic_id: clinic.id,
        p_license_key: cleanKey,
        p_edition: workerEdition,
        p_license_type: workerRes.licenseType || workerRes.type || null,
        p_license_status: workerRes.status || null,
        p_license_expires_at: workerRes.expiresAt ?? workerRes.expiryDate ?? null,
        p_device_id: cleanDevId,
      });
      if (syncRes?.success && syncRes.edition) {
        return normalizeProductEdition(syncRes.edition);
      }
    } catch {
      // Fall through and return workerEdition so runtime guard still reflects authoritative Worker state
    }
  }
  return workerEdition;
}

export function createClinicPublicHandler(deps: ClinicPublicHandlerDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') {
      return optionsResponse();
    }

    const subPath = getSubPath(req);
    const supabaseAdmin = deps.createAdminClient();
    const supabasePublic = deps.createPublicAuthClient();
    const workerFetch = deps.fetchImpl || globalThis.fetch;

    try {
      // 1. Health Check
      if (subPath === '/health' && req.method === 'GET') {
        return jsonResponse({ status: 'ok', provider: 'supabase', time: new Date().toISOString() });
      }

      // 2. Public Clinic Info by License Key
      if (subPath.startsWith('/clinic/info/') && req.method === 'GET') {
        const rawKey = decodeURIComponent(subPath.slice('/clinic/info/'.length));
        const cleanKey = rawKey.trim().toUpperCase();
        if (!cleanKey) {
          return jsonResponse({ success: true, clinic: null });
        }
        const { data: clinic } = await supabaseAdmin
          .from('clinics')
          .select('id, license_key, edition, clinic_name, doctor_name, specialty, created_at')
          .eq('license_key', cleanKey)
          .maybeSingle();

        const clinicEdition = clinic ? normalizeProductEdition(clinic.edition) : undefined;
        return jsonResponse({
          success: true,
          clinic: clinic
            ? {
                id: clinic.id,
                licenseKey: clinic.license_key,
                edition: clinicEdition,
                editionName: getEditionCommercialName(clinicEdition),
                clinicName: clinic.clinic_name,
                doctorName: clinic.doctor_name,
                specialty: clinic.specialty,
                createdAt: clinic.created_at,
              }
            : null,
        });
      }

      const body = req.method === 'GET' ? {} : await req.json().catch(() => ({}));

      // 3. Activate Commercial License
      if (subPath === '/license/activate' && req.method === 'POST') {
        const cleanKey = String(body?.licenseKey || '').trim().toUpperCase();
        const cleanDevId = String(body?.deviceId || req.headers.get('x-device-id') || '').trim();
        if (!cleanKey) {
          return jsonResponse({ success: false, valid: false, error: 'Clé de licence manquante.' }, 400);
        }
        if (!cleanDevId) {
          return jsonResponse(
            { success: false, valid: false, error: "Identifiant d'appareil manquant." },
            400
          );
        }

        const { data: clinic, error: clinicLookupErr } = await supabaseAdmin
          .from('clinics')
          .select('id, license_key, edition, clinic_name, doctor_name, specialty, settings_json, created_at')
          .eq('license_key', cleanKey)
          .maybeSingle();

        if (clinicLookupErr) {
          return jsonResponse(
            {
              success: false,
              valid: false,
              isUnavailable: true,
              error: 'Impossible de consulter la clinique enregistrée. Veuillez réessayer.',
            },
            503
          );
        }

        if (!clinic) {
          const { data: existingTokenRow, error: existingTokenErr } = await supabaseAdmin
            .from('clinic_setup_authorizations')
            .select('*')
            .eq('license_key', cleanKey)
            .eq('device_id', cleanDevId)
            .like('token', 'sat-%')
            .is('used_at', null)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (existingTokenErr) {
            return jsonResponse(
              {
                success: false,
                valid: false,
                isUnavailable: true,
                error:
                  "Erreur de base de données lors de la vérification des autorisations d'installation.",
              },
              503
            );
          }

          let workerRes;
          if (existingTokenRow && Date.parse(existingTokenRow.expires_at) > Date.now()) {
            workerRes = await callWorkerVerify(cleanKey, cleanDevId, workerFetch);
            if (workerRes && workerRes.valid === false && !workerRes.isUnavailable) {
              workerRes = await callWorkerActivate(cleanKey, cleanDevId, workerFetch);
            }
          } else {
            workerRes = await callWorkerActivate(cleanKey, cleanDevId, workerFetch);
          }

          if (!workerRes || workerRes.valid !== true) {
            return jsonResponse({
              success: false,
              valid: false,
              isUnavailable: Boolean(workerRes?.isUnavailable),
              isDeviceLimitReached: Boolean(workerRes?.isDeviceLimitReached),
              maxDevices: workerRes?.maxDevices ?? undefined,
              activeDevices: workerRes?.activeDevices ?? undefined,
              error:
                workerRes?.error || 'Licence invalide, non reconnue ou service de licence inaccessible.',
            });
          }

          const edition = normalizeProductEdition(workerRes.edition);
          const editionName = getEditionCommercialName(edition);
          const licenseType = workerRes.licenseType || workerRes.type || null;
          const status = workerRes.status || 'active';
          const expiresAt = workerRes.expiresAt || workerRes.expiryDate || null;
          const maxDevices =
            typeof workerRes.maxDevices === 'number' ? workerRes.maxDevices : null;

          if (expiresAt) {
            const expMs = parseExpiryTimestamp(expiresAt);
            if (expMs !== null && Date.now() > expMs) {
              return jsonResponse({ success: false, valid: false, error: 'Cette licence a expiré.' });
            }
          }

          const tokenRes = await issueOrReuseAuthorizationToken(
            supabaseAdmin,
            'sat',
            30 * 60 * 1000,
            cleanKey,
            cleanDevId,
            {
              edition,
              licenseType,
              status,
              expiresAt,
            }
          );

          if (!tokenRes.ok) {
            return jsonResponse(
              {
                success: false,
                valid: false,
                isUnavailable: true,
                error: tokenRes.error,
              },
              tokenRes.status
            );
          }

          return jsonResponse({
            success: true,
            valid: true,
            edition,
            editionName,
            maxDevices,
            isNewClinic: true,
            isExistingClinic: false,
            requiresClinicSetup: true,
            requiresEmployeeLogin: false,
            isDeviceRegistered: false,
            setupAuthorizationToken: tokenRes.token,
            licenseData: {
              licenseKey: cleanKey,
              edition,
              editionName,
              licenseType,
              status,
              maxDevices,
              activatedAt: new Date().toISOString(),
              expiresAt,
              deviceId: cleanDevId,
              lastVerifiedAt: Date.now(),
            },
          });
        }

        // Existing Clinic
        const { data: devRow, error: devLookupErr } = await supabaseAdmin
          .from('clinic_devices')
          .select('*')
          .eq('clinic_id', clinic.id)
          .eq('device_id', cleanDevId)
          .maybeSingle();

        if (devLookupErr) {
          return jsonResponse(
            {
              success: false,
              valid: false,
              isUnavailable: true,
              error: "Impossible de vérifier l'état de l'appareil dans la clinique.",
            },
            503
          );
        }

        if (devRow && devRow.status === 'revoked') {
          return jsonResponse({
            success: false,
            valid: false,
            isRevoked: true,
            error: "Cet appareil a été révoqué par l'administrateur de la clinique.",
          });
        }

        const { data: licRow } = await supabaseAdmin
          .from('clinic_licenses')
          .select('*')
          .eq('clinic_id', clinic.id)
          .maybeSingle();

        if (licRow && (licRow.status === 'revoked' || licRow.status === 'expired')) {
          return jsonResponse({
            success: false,
            valid: false,
            error: 'Cette licence a expiré ou a été révoquée.',
          });
        }

        const activeDevice = devRow && devRow.status === 'active' ? devRow : null;

        let workerRes;
        if (activeDevice) {
          // Branch A: Already registered & active device -> Worker /verify (+ offline grace fallback)
          workerRes = await callWorkerVerify(cleanKey, cleanDevId, workerFetch);
        } else {
          // Branch B: Unregistered device (PC2/PC3) joining existing clinic
          // Check for existing valid unconsumed, unexpired pending authorization to guarantee idempotency
          const { data: pendingRow, error: pendingErr } = await supabaseAdmin
            .from('clinic_pending_device_authorizations')
            .select('*')
            .eq('clinic_id', clinic.id)
            .eq('device_id', cleanDevId)
            .maybeSingle();

          if (pendingErr) {
            return jsonResponse(
              {
                success: false,
                valid: false,
                isUnavailable: true,
                error:
                  "Erreur de base de données lors de la vérification de l'autorisation de cet appareil.",
              },
              503
            );
          }

          const pendingExpMs = pendingRow ? parseExpiryTimestamp(pendingRow.expires_at) : null;
          const hasValidPendingAuth = Boolean(
            pendingRow &&
              String(pendingRow.license_key || '').trim().toUpperCase() === cleanKey &&
              String(pendingRow.device_id || '').trim() === cleanDevId &&
              pendingRow.consumed_at == null &&
              pendingExpMs !== null &&
              pendingExpMs > Date.now()
          );

          // Step 1: Verify against Worker first (reuses already-activated Worker state without consuming another seat)
          workerRes = await callWorkerVerify(cleanKey, cleanDevId, workerFetch);

          // Step 2: Only if device has NOT previously been activated and no valid pending auth exists,
          // perform the commercial Worker /activate operation ONCE (never on repeated clicks, never on Worker outage/limit/revocation).
          if (
            !hasValidPendingAuth &&
            workerRes &&
            workerRes.valid === false &&
            !workerRes.isUnavailable &&
            !workerRes.isDeviceLimitReached &&
            !isWorkerRevokedOrExpiredError(workerRes)
          ) {
            workerRes = await callWorkerActivate(cleanKey, cleanDevId, workerFetch);
          }
        }

        if (workerRes && workerRes.valid === false && !workerRes.isUnavailable) {
          return jsonResponse({
            success: false,
            valid: false,
            isDeviceLimitReached: Boolean(workerRes.isDeviceLimitReached),
            maxDevices: workerRes.maxDevices ?? undefined,
            activeDevices: workerRes.activeDevices ?? undefined,
            error: workerRes.error || 'Cette licence a expiré ou a été révoquée.',
          });
        }

        const settingsObj = (clinic.settings_json || {}) as Record<string, unknown>;
        const storedLicenseType =
          workerRes?.licenseType ||
          workerRes?.type ||
          licRow?.license_type ||
          (settingsObj.licenseType as string) ||
          null;
        const storedStatus =
          workerRes?.status || licRow?.status || (settingsObj.licenseStatus as string) || 'active';
        const storedExpiresAt =
          workerRes?.expiresAt !== undefined
            ? workerRes.expiresAt
            : workerRes?.expiryDate !== undefined
            ? workerRes.expiryDate
            : licRow?.expires_at || (settingsObj.licenseExpiresAt as string) || null;

        if (!workerRes || workerRes.valid !== true) {
          const grace = evaluateDeviceOfflineGrace(activeDevice, storedExpiresAt);
          if (!grace.allowed) {
            return jsonResponse({
              success: false,
              valid: false,
              isUnavailable: Boolean(workerRes?.isUnavailable),
              isOfflineGraceExpired: Boolean(grace.isOfflineGraceExpired),
              error:
                grace.error ||
                workerRes?.error ||
                'Impossible de vérifier la licence auprès du serveur officiel.',
            });
          }
        }

        const storedStatusLower = String(storedStatus || '').trim().toLowerCase();
        if (storedStatusLower === 'revoked' || storedStatusLower === 'expired') {
          return jsonResponse({
            success: false,
            valid: false,
            error: 'Cette licence a expiré ou a été révoquée.',
          });
        }

        if (String(storedLicenseType || '').toLowerCase() !== 'lifetime' && storedExpiresAt) {
          const expMs = parseExpiryTimestamp(storedExpiresAt);
          if (expMs !== null && Date.now() >= expMs) {
            return jsonResponse({ success: false, valid: false, error: 'Cette licence a expiré.' });
          }
        }

        const nowIso = new Date().toISOString();
        if (workerRes?.valid === true && activeDevice) {
          await supabaseAdmin
            .from('clinic_devices')
            .update({ last_verified_at: nowIso, last_activity_at: nowIso })
            .eq('clinic_id', clinic.id)
            .eq('device_id', cleanDevId);
        }

        const effectiveEdition =
          workerRes?.valid === true
            ? await syncClinicEditionWithWorker(supabaseAdmin, clinic, cleanKey, workerRes, cleanDevId)
            : normalizeProductEdition(clinic.edition ?? licRow?.edition ?? settingsObj.edition);
        const effectiveEditionName = getEditionCommercialName(effectiveEdition);
        const maxDevices =
          typeof workerRes?.maxDevices === 'number'
            ? workerRes.maxDevices
            : typeof settingsObj.maxDevices === 'number'
            ? (settingsObj.maxDevices as number)
            : null;

        // Unregistered devices (PC2/PC3) receive a persisted short-lived pending authorization
        // instead of being inserted into clinic_devices before employee credentials are verified.
        if (!activeDevice) {
          const pendingPersist = await issueOrReusePendingDeviceAuthorization(supabaseAdmin, {
            clinicId: clinic.id,
            licenseKey: cleanKey,
            deviceId: cleanDevId,
            edition: effectiveEdition,
            licenseType: storedLicenseType,
            licenseStatus: storedStatus,
            licenseExpiresAt: storedExpiresAt,
            ttlSeconds: 1800,
          });
          if (!pendingPersist.ok) {
            return jsonResponse(
              {
                success: false,
                valid: false,
                isRevoked: Boolean(pendingPersist.isRevoked),
                isUnavailable: pendingPersist.status >= 500,
                error: pendingPersist.error,
              },
              pendingPersist.status
            );
          }
        }

        return jsonResponse({
          success: true,
          valid: true,
          edition: effectiveEdition,
          editionName: effectiveEditionName,
          maxDevices,
          isOfflineGrace: Boolean(workerRes?.isUnavailable),
          isExistingClinic: true,
          isNewClinic: false,
          requiresEmployeeLogin: true,
          requiresClinicSetup: false,
          isDeviceRegistered: Boolean(activeDevice),
          clinic: {
            id: clinic.id,
            edition: effectiveEdition,
            editionName: effectiveEditionName,
            clinicName: clinic.clinic_name,
            doctorName: clinic.doctor_name,
            specialty: clinic.specialty,
            licenseKey: cleanKey,
          },
          licenseData: {
            licenseKey: cleanKey,
            edition: effectiveEdition,
            editionName: effectiveEditionName,
            licenseType: storedLicenseType,
            status: storedStatus,
            maxDevices,
            activatedAt: clinic.created_at,
            expiresAt: storedExpiresAt,
            deviceId: cleanDevId,
            lastVerifiedAt: Date.now(),
          },
        });
      }

      // 4. Verify Commercial License (startup/periodic)
      if (subPath === '/license/verify' && req.method === 'POST') {
        const cleanKey = String(body?.licenseKey || '').trim().toUpperCase();
        const cleanDevId = String(body?.deviceId || req.headers.get('x-device-id') || '').trim();
        const lastVerifiedAt = body?.lastVerifiedAt ?? null;

        if (!cleanKey) {
          return jsonResponse({
            success: false,
            valid: false,
            error: 'Aucune licence active enregistrée sur cet appareil.',
          });
        }
        if (!cleanDevId) {
          return jsonResponse({
            success: false,
            valid: false,
            error: "Identifiant d'appareil manquant.",
          });
        }

        const { data: clinic, error: clinicLookupErr } = await supabaseAdmin
          .from('clinics')
          .select('id, license_key, edition, clinic_name, doctor_name, specialty, settings_json, created_at')
          .eq('license_key', cleanKey)
          .maybeSingle();

        if (clinicLookupErr) {
          return jsonResponse(
            {
              success: false,
              valid: false,
              isUnavailable: true,
              error: 'Impossible de consulter la clinique enregistrée. Veuillez réessayer.',
            },
            503
          );
        }

        if (!clinic) {
          const { data: pendingRow, error: pendingErr } = await supabaseAdmin
            .from('clinic_setup_authorizations')
            .select('*')
            .eq('license_key', cleanKey)
            .eq('device_id', cleanDevId)
            .like('token', 'sat-%')
            .is('used_at', null)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (pendingErr) {
            return jsonResponse(
              {
                success: false,
                valid: false,
                isUnavailable: true,
                error:
                  "Erreur de base de données lors de la vérification du jeton d'autorisation. Veuillez réessayer.",
              },
              503
            );
          }

          const workerRes = await callWorkerVerify(cleanKey, cleanDevId, workerFetch);
          if (workerRes && workerRes.valid === false && !workerRes.isUnavailable) {
            return jsonResponse({
              success: false,
              valid: false,
              error: workerRes.error || 'Licence invalide, expirée ou révoquée.',
            });
          }

          if (!workerRes || workerRes.valid !== true) {
            const pendingExpMs = pendingRow ? Date.parse(String(pendingRow.expires_at || '')) : NaN;
            if (pendingRow && Number.isFinite(pendingExpMs) && pendingExpMs > Date.now()) {
              const pendingEdition = normalizeProductEdition(pendingRow.edition);
              const pendingEditionName = getEditionCommercialName(pendingEdition);
              return jsonResponse({
                success: true,
                valid: true,
                edition: pendingEdition,
                editionName: pendingEditionName,
                isOfflineGrace: true,
                isNewClinic: true,
                isExistingClinic: false,
                requiresClinicSetup: true,
                setupAuthorizationToken: pendingRow.token,
                licenseData: {
                  licenseKey: cleanKey,
                  edition: pendingEdition,
                  editionName: pendingEditionName,
                  licenseType: pendingRow.license_type || null,
                  status: pendingRow.license_status || 'active',
                  activatedAt: pendingRow.created_at,
                  expiresAt: pendingRow.license_expires_at || null,
                  deviceId: cleanDevId,
                  lastVerifiedAt: lastVerifiedAt || Date.now(),
                },
              });
            }
            if (pendingRow) {
              return jsonResponse({
                success: false,
                valid: false,
                isUnavailable: true,
                isSetupTokenExpired: true,
                error:
                  "L'autorisation temporaire d'installation a expiré et le service officiel de licence est inaccessible. Veuillez vous reconnecter au service de licences.",
              });
            }
            return jsonResponse({
              success: false,
              valid: false,
              isUnavailable: true,
              error: workerRes?.error || 'Impossible de vérifier la licence auprès du serveur officiel.',
            });
          }

          const edition = normalizeProductEdition(workerRes.edition ?? pendingRow?.edition);
          const editionName = getEditionCommercialName(edition);
          const licenseType = workerRes.licenseType || workerRes.type || pendingRow?.license_type || null;
          const status = workerRes.status || pendingRow?.license_status || 'active';
          const expiresAt =
            workerRes.expiresAt !== undefined
              ? workerRes.expiresAt
              : workerRes.expiryDate ?? pendingRow?.license_expires_at ?? null;
          const maxDevices =
            typeof workerRes.maxDevices === 'number' ? workerRes.maxDevices : null;

          const statusLower = String(status || '').trim().toLowerCase();
          if (statusLower === 'revoked' || statusLower === 'expired') {
            return jsonResponse({
              success: false,
              valid: false,
              error: 'Cette licence a expiré ou a été révoquée.',
            });
          }
          if (String(licenseType || '').toLowerCase() !== 'lifetime' && expiresAt) {
            const expMs = parseExpiryTimestamp(expiresAt);
            if (expMs !== null && Date.now() >= expMs) {
              return jsonResponse({ success: false, valid: false, error: 'Cette licence a expiré.' });
            }
          }

          const tokenRes = await issueOrReuseAuthorizationToken(
            supabaseAdmin,
            'sat',
            30 * 60 * 1000,
            cleanKey,
            cleanDevId,
            {
              edition,
              licenseType,
              status,
              expiresAt,
            }
          );

          if (!tokenRes.ok) {
            return jsonResponse(
              {
                success: false,
                valid: false,
                isUnavailable: true,
                error: tokenRes.error,
              },
              tokenRes.status
            );
          }

          return jsonResponse({
            success: true,
            valid: true,
            edition,
            editionName,
            maxDevices,
            isNewClinic: true,
            isExistingClinic: false,
            requiresClinicSetup: true,
            setupAuthorizationToken: tokenRes.token,
            licenseData: {
              licenseKey: cleanKey,
              edition,
              editionName,
              licenseType,
              status,
              maxDevices,
              activatedAt: workerRes.activatedAt || pendingRow?.created_at || new Date().toISOString(),
              expiresAt,
              deviceId: cleanDevId,
              lastVerifiedAt: Date.now(),
            },
          });
        }

        const { data: devRow, error: devLookupErr } = await supabaseAdmin
          .from('clinic_devices')
          .select('*')
          .eq('clinic_id', clinic.id)
          .eq('device_id', cleanDevId)
          .maybeSingle();

        if (devLookupErr) {
          return jsonResponse(
            {
              success: false,
              valid: false,
              isUnavailable: true,
              error: "Impossible de vérifier l'état de l'appareil dans la clinique.",
            },
            503
          );
        }

        if (devRow && devRow.status === 'revoked') {
          return jsonResponse({
            success: false,
            valid: false,
            isRevoked: true,
            error: "Cet appareil a été révoqué par l'administrateur de la clinique.",
          });
        }

        const activeDevice = devRow && devRow.status === 'active' ? devRow : null;
        const { data: licRow } = await supabaseAdmin
          .from('clinic_licenses')
          .select('*')
          .eq('clinic_id', clinic.id)
          .maybeSingle();

        if (licRow && (licRow.status === 'revoked' || licRow.status === 'expired')) {
          return jsonResponse({
            success: false,
            valid: false,
            error: 'Cette licence a expiré ou a été révoquée.',
          });
        }

        const workerRes = await callWorkerVerify(cleanKey, cleanDevId, workerFetch);
        if (workerRes && workerRes.valid === false && !workerRes.isUnavailable) {
          return jsonResponse({
            success: false,
            valid: false,
            isDeviceLimitReached: Boolean(workerRes.isDeviceLimitReached),
            maxDevices: workerRes.maxDevices ?? undefined,
            activeDevices: workerRes.activeDevices ?? undefined,
            error: workerRes.error || 'Licence invalide, expirée ou révoquée.',
          });
        }

        const settingsObj = (clinic.settings_json || {}) as Record<string, unknown>;
        const storedLicenseType =
          workerRes?.licenseType ||
          workerRes?.type ||
          licRow?.license_type ||
          (settingsObj.licenseType as string) ||
          null;
        const storedStatus =
          workerRes?.status || licRow?.status || (settingsObj.licenseStatus as string) || 'active';
        const storedExpiresAt =
          workerRes?.expiresAt !== undefined
            ? workerRes.expiresAt
            : workerRes?.expiryDate !== undefined
            ? workerRes.expiryDate
            : licRow?.expires_at || (settingsObj.licenseExpiresAt as string) || null;

        const effectiveEdition =
          workerRes?.valid === true
            ? await syncClinicEditionWithWorker(supabaseAdmin, clinic, cleanKey, workerRes, cleanDevId)
            : normalizeProductEdition(clinic.edition ?? licRow?.edition ?? settingsObj.edition);
        const effectiveEditionName = getEditionCommercialName(effectiveEdition);
        const maxDevices =
          typeof workerRes?.maxDevices === 'number'
            ? workerRes.maxDevices
            : typeof settingsObj.maxDevices === 'number'
            ? (settingsObj.maxDevices as number)
            : null;

        if (!workerRes || workerRes.valid !== true) {
          const grace = evaluateDeviceOfflineGrace(activeDevice, storedExpiresAt, lastVerifiedAt);
          if (!grace.allowed) {
            return jsonResponse({
              success: false,
              valid: false,
              isUnavailable: Boolean(workerRes?.isUnavailable),
              isOfflineGraceExpired: Boolean(grace.isOfflineGraceExpired),
              error: grace.error || workerRes?.error || 'Impossible de vérifier la licence.',
            });
          }

          return jsonResponse({
            success: true,
            valid: true,
            edition: effectiveEdition,
            editionName: effectiveEditionName,
            maxDevices,
            isOfflineGrace: true,
            isExistingClinic: true,
            isNewClinic: false,
            isDeviceRegistered: true,
            requiresEmployeeLogin: false,
            requiresClinicSetup: false,
            clinic: {
              id: clinic.id,
              edition: effectiveEdition,
              editionName: effectiveEditionName,
              clinicName: clinic.clinic_name,
              doctorName: clinic.doctor_name,
              specialty: clinic.specialty,
              licenseKey: cleanKey,
            },
            licenseData: {
              licenseKey: cleanKey,
              edition: effectiveEdition,
              editionName: effectiveEditionName,
              licenseType: storedLicenseType,
              status: storedStatus,
              maxDevices,
              activatedAt: clinic.created_at,
              expiresAt: storedExpiresAt,
              deviceId: cleanDevId,
              lastVerifiedAt: grace.lastVerifiedAt,
            },
          });
        }

        const storedStatusLower = String(storedStatus || '').trim().toLowerCase();
        if (storedStatusLower === 'revoked' || storedStatusLower === 'expired') {
          return jsonResponse({
            success: false,
            valid: false,
            error: 'Cette licence a expiré ou a été révoquée.',
          });
        }

        if (String(storedLicenseType || '').toLowerCase() !== 'lifetime' && storedExpiresAt) {
          const expMs = parseExpiryTimestamp(storedExpiresAt);
          if (expMs !== null && Date.now() >= expMs) {
            return jsonResponse({ success: false, valid: false, error: 'Cette licence a expiré.' });
          }
        }

        const nowIso = new Date().toISOString();
        if (activeDevice) {
          await supabaseAdmin
            .from('clinic_devices')
            .update({ last_verified_at: nowIso, last_activity_at: nowIso })
            .eq('clinic_id', clinic.id)
            .eq('device_id', cleanDevId);
        } else {
          // Ensure/refresh pending authorization when an activated-on-Worker PC2 restarts prior to employee login
          const pendingPersist = await issueOrReusePendingDeviceAuthorization(supabaseAdmin, {
            clinicId: clinic.id,
            licenseKey: cleanKey,
            deviceId: cleanDevId,
            edition: effectiveEdition,
            licenseType: storedLicenseType,
            licenseStatus: storedStatus,
            licenseExpiresAt: storedExpiresAt,
            ttlSeconds: 1800,
          });
          if (!pendingPersist.ok) {
            return jsonResponse(
              {
                success: false,
                valid: false,
                isRevoked: Boolean(pendingPersist.isRevoked),
                isUnavailable: pendingPersist.status >= 500,
                error: pendingPersist.error,
              },
              pendingPersist.status
            );
          }
        }

        return jsonResponse({
          success: true,
          valid: true,
          edition: effectiveEdition,
          editionName: effectiveEditionName,
          maxDevices,
          isExistingClinic: true,
          isNewClinic: false,
          isDeviceRegistered: Boolean(activeDevice),
          requiresEmployeeLogin: !activeDevice,
          requiresClinicSetup: false,
          clinic: {
            id: clinic.id,
            edition: effectiveEdition,
            editionName: effectiveEditionName,
            clinicName: clinic.clinic_name,
            doctorName: clinic.doctor_name,
            specialty: clinic.specialty,
            licenseKey: cleanKey,
          },
          licenseData: {
            licenseKey: cleanKey,
            edition: effectiveEdition,
            editionName: effectiveEditionName,
            licenseType: storedLicenseType,
            status: storedStatus,
            maxDevices,
            activatedAt: clinic.created_at,
            expiresAt: storedExpiresAt,
            deviceId: cleanDevId,
            lastVerifiedAt: Date.now(),
          },
        });
      }

      // 5. Initial Clinic & Admin Setup
      if (subPath === '/clinic/setup' && req.method === 'POST') {
        const clinic = body?.clinic || {};
        const admin = body?.admin || {};
        const cleanKey = String(body?.licenseKey || clinic?.licenseKey || '').trim().toUpperCase();
        const cleanDevId = String(body?.deviceId || req.headers.get('x-device-id') || '').trim();
        const cleanDevName = String(body?.deviceName || 'Poste Administrateur Principal').trim();
        const cleanSetupToken = String(body?.setupAuthorizationToken || '').trim();

        if (!cleanKey) {
          return jsonResponse(
            { success: false, error: 'Clé de licence requise pour enregistrer la clinique.' },
            400
          );
        }

        const clinicName = String(clinic.clinicName || clinic.clinic_name || '').trim();
        const doctorName = String(clinic.doctorName || clinic.doctor_name || '').trim();
        if (!clinicName || !doctorName) {
          return jsonResponse({ success: false, error: 'Informations de la clinique incomplètes.' }, 400);
        }
        if (!admin?.username?.trim() || !admin?.password || String(admin.password).length < 10) {
          return jsonResponse(
            { success: false, error: 'Le mot de passe administrateur doit comporter au moins 10 caractères.' },
            400
          );
        }
        if (!cleanDevId) {
          return jsonResponse({ success: false, error: "Identifiant d'appareil manquant." }, 400);
        }
        let tokenFailureCode: SetupTokenFailureCode | null = null;
        if (!cleanSetupToken || !cleanSetupToken.startsWith('sat-')) {
          tokenFailureCode = 'TOKEN_MISSING';
          return jsonResponse(
            {
              success: false,
              errorCode: tokenFailureCode,
              error:
                "Jeton d'autorisation d'installation invalide, manquant ou expiré. Veuillez d'abord activer la licence.",
            },
            403
          );
        }

        const { data: authRow, error: authLookupErr } = await supabaseAdmin
          .from('clinic_setup_authorizations')
          .select('*')
          .eq('token', cleanSetupToken)
          .maybeSingle();

        if (authLookupErr) {
          tokenFailureCode = 'TOKEN_DATABASE_ERROR';
          return jsonResponse(
            {
              success: false,
              errorCode: tokenFailureCode,
              error:
                "Erreur serveur lors de la vérification du jeton d'autorisation d'installation. Veuillez réessayer.",
            },
            503
          );
        }

        if (!authRow) {
          tokenFailureCode = 'TOKEN_NOT_FOUND';
          return jsonResponse(
            {
              success: false,
              errorCode: tokenFailureCode,
              error:
                "Jeton d'autorisation d'installation invalide ou introuvable. Veuillez d'abord activer la licence.",
            },
            403
          );
        }

        if (authRow.used_at !== null && authRow.used_at !== undefined) {
          tokenFailureCode = 'TOKEN_ALREADY_USED';
          return jsonResponse(
            {
              success: false,
              errorCode: tokenFailureCode,
              error:
                "Ce jeton d'autorisation d'installation a déjà été utilisé. Veuillez vérifier votre licence.",
            },
            403
          );
        }

        if (String(authRow.license_key || '').trim().toUpperCase() !== cleanKey) {
          tokenFailureCode = 'TOKEN_LICENSE_MISMATCH';
          return jsonResponse(
            {
              success: false,
              errorCode: tokenFailureCode,
              error:
                "Ce jeton d'autorisation d'installation ne correspond pas à la licence fournie.",
            },
            403
          );
        }

        if (String(authRow.device_id || '').trim() !== cleanDevId) {
          tokenFailureCode = 'TOKEN_DEVICE_MISMATCH';
          return jsonResponse(
            {
              success: false,
              errorCode: tokenFailureCode,
              error: "Cette autorisation d'installation appartient à un autre appareil.",
            },
            403
          );
        }

        const authExpMs = Date.parse(String(authRow.expires_at || ''));
        if (!Number.isFinite(authExpMs) || authExpMs <= Date.now()) {
          tokenFailureCode = 'TOKEN_EXPIRED';
          return jsonResponse(
            {
              success: false,
              errorCode: tokenFailureCode,
              error:
                "Le jeton d'autorisation d'installation a expiré. Veuillez actualiser ou réactiver la licence.",
            },
            403
          );
        }

        const { data: dupClinic, error: dupClinicErr } = await supabaseAdmin
          .from('clinics')
          .select('id')
          .eq('license_key', cleanKey)
          .maybeSingle();
        if (dupClinicErr) {
          return jsonResponse(
            {
              success: false,
              error: 'Impossible de vérifier les cliniques existantes. Veuillez réessayer.',
            },
            503
          );
        }
        if (dupClinic) {
          return jsonResponse(
            {
              success: false,
              error:
                'Cette licence est déjà associée à une clinique enregistrée. Utilisez la connexion du personnel.',
            },
            409
          );
        }

        const nowIso = new Date().toISOString();
        const clinicId = `cln-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
        const adminId = `usr-admin-${Date.now()}`;
        const licenseId = `lic-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
        const deviceRowId = `dev-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
        const cleanUsername = String(admin.username).trim().toLowerCase();
        const displayName = String(admin.fullName || admin.displayName || admin.username).trim();
        const internalEmail = generateInternalAuthEmail(clinicId, adminId);

        const adminUserMeta = {
          clinic_id: clinicId,
          member_id: adminId,
          username: cleanUsername,
          role: 'ADMIN',
        };

        const { data: createdAuth, error: authCreateErr } = await supabaseAdmin.auth.admin.createUser({
          email: internalEmail,
          password: admin.password,
          email_confirm: true,
          user_metadata: adminUserMeta,
        });

        if (authCreateErr || !createdAuth?.user) {
          return jsonResponse(
            {
              success: false,
              error: authCreateErr?.message || 'Impossible de créer le compte Supabase Auth.',
            },
            500
          );
        }

        const authUserId = createdAuth.user.id;

        const setupEdition = normalizeProductEdition(authRow.edition);
        const setupEditionName = getEditionCommercialName(setupEdition);

        const initialSettings = {
          clinicName,
          doctorName,
          specialty: String(clinic.specialty || 'Médecine Générale').trim(),
          orderNumber: String(clinic.orderNumber || '').trim(),
          phone: String(clinic.phone || '').trim(),
          email: String(clinic.email || '').trim(),
          address: String(clinic.address || '').trim(),
          wilaya: String(clinic.wilaya || '16 - Alger').trim(),
          prescriptionPaperSize:
            clinic.prescriptionPaperSize === 'A4' || clinic.prescriptionPaperSize === 'A5'
              ? clinic.prescriptionPaperSize
              : 'A5',
          medicalDocumentPaperSize:
            clinic.medicalDocumentPaperSize === 'A4' || clinic.medicalDocumentPaperSize === 'A5'
              ? clinic.medicalDocumentPaperSize
              : 'A4',
          ...(clinic.logo ? { logo: clinic.logo } : {}),
          edition: setupEdition,
          licenseKey: cleanKey,
          licenseType: authRow.license_type || null,
          licenseStatus: authRow.license_status || 'active',
          licenseExpiresAt: authRow.license_expires_at || null,
        };

        const incoming = body?.existingData || body?.databaseData || body?.initialDatabase || {};
        const mergedSettings = {
          ...(incoming.settings || {}),
          ...initialSettings,
          clinicName,
          doctorName,
          edition: setupEdition,
        };

        const adminPermissions = {};
        const adminEffectivePermissions = resolveEffectivePermissions({
          role: 'ADMIN',
          permissions: adminPermissions,
          clinicEdition: setupEdition,
        });

        const adminUserObj = {
          id: adminId,
          username: cleanUsername,
          displayName,
          role: 'ADMIN' as const,
          permissions: adminPermissions,
          effectivePermissions: adminEffectivePermissions,
          isClinicOwner: true,
          isActive: true,
          createdAt: nowIso,
        };

        const initialDb = sanitizeDatabasePayloadForSync({
          settings: mergedSettings,
          patients: Array.isArray(incoming.patients) ? incoming.patients : [],
          consultations: Array.isArray(incoming.consultations) ? incoming.consultations : [],
          prescriptions: Array.isArray(incoming.prescriptions) ? incoming.prescriptions : [],
          medications: Array.isArray(incoming.medications) ? incoming.medications : [],
          appointments: Array.isArray(incoming.appointments) ? incoming.appointments : [],
          waitingQueue: Array.isArray(incoming.waitingQueue) ? incoming.waitingQueue : [],
          medicalDocuments: Array.isArray(incoming.medicalDocuments) ? incoming.medicalDocuments : [],
          medicalActs: Array.isArray(incoming.medicalActs) ? incoming.medicalActs : [],
          billingRecords: Array.isArray(incoming.billingRecords) ? incoming.billingRecords : [],
          internalMessages: Array.isArray(incoming.internalMessages) ? incoming.internalMessages : [],
          users: [adminUserObj],
          patientMedicalHistories: Array.isArray(incoming.patientMedicalHistories)
            ? incoming.patientMedicalHistories
            : [],
          patientVitalEntries: Array.isArray(incoming.patientVitalEntries)
            ? incoming.patientVitalEntries
            : [],
          clinicalTemplates: Array.isArray(incoming.clinicalTemplates)
            ? incoming.clinicalTemplates
            : [],
          medicalAttachments: Array.isArray(incoming.medicalAttachments)
            ? incoming.medicalAttachments
            : [],
          labCatalogues: Array.isArray(incoming.labCatalogues) ? incoming.labCatalogues : [],
          labPanels: Array.isArray(incoming.labPanels) ? incoming.labPanels : [],
        });

        const { data: txRes, error: txErr } = await supabaseAdmin.rpc('setup_initial_clinic_tx', {
          p_setup_token: cleanSetupToken,
          p_clinic_id: clinicId,
          p_license_id: licenseId,
          p_license_key: cleanKey,
          p_clinic_name: clinicName,
          p_doctor_name: doctorName,
          p_specialty: initialSettings.specialty,
          p_settings_json: mergedSettings,
          p_license_type: authRow.license_type,
          p_license_status: authRow.license_status || 'active',
          p_license_expires_at: authRow.license_expires_at,
          p_admin_id: adminId,
          p_admin_auth_user_id: authUserId,
          p_admin_internal_email: internalEmail,
          p_admin_username: cleanUsername,
          p_admin_display_name: displayName,
          p_device_row_id: deviceRowId,
          p_device_id: cleanDevId,
          p_device_name: cleanDevName,
          p_initial_db: initialDb,
          p_edition: setupEdition,
        });

        if (txErr || !txRes?.success) {
          let cleanupErrorMsg = '';
          try {
            const { error: cleanupErr } = await supabaseAdmin.auth.admin.deleteUser(authUserId);
            if (cleanupErr) {
              cleanupErrorMsg = cleanupErr.message || 'Échec du nettoyage du compte Auth.';
            }
          } catch (cleanupEx) {
            cleanupErrorMsg =
              cleanupEx instanceof Error ? cleanupEx.message : 'Échec du nettoyage du compte Auth.';
          }
          const baseErr = txRes?.error || txErr?.message || 'Erreur lors de la création de la clinique.';
          return jsonResponse(
            {
              success: false,
              error: cleanupErrorMsg
                ? `${baseErr} (Nettoyage Auth incomplet : ${cleanupErrorMsg})`
                : baseErr,
            },
            cleanupErrorMsg ? 500 : 400
          );
        }

        const { data: signInData, error: signInErr } = await supabasePublic.auth.signInWithPassword({
          email: internalEmail,
          password: admin.password,
        });

        if (signInErr || !signInData?.session) {
          return jsonResponse(
            { success: false, error: "Clinique créée, mais échec d'ouverture de session Auth." },
            500
          );
        }

        const accessToken = signInData.session.access_token;
        const refreshToken = signInData.session.refresh_token;
        const expiresAt = signInData.session.expires_at;

        const regRes = await registerValidatedClinicSession(supabaseAdmin, {
          accessToken,
          expectedAuthUserId: authUserId,
          clinicId,
          memberId: adminId,
          deviceId: cleanDevId,
        });
        if (!regRes.success) {
          await cleanupFailedAuthSession(supabaseAdmin, accessToken);
          return jsonResponse(
            {
              success: false,
              error:
                regRes.error ||
                'Clinique créée, mais impossible d’enregistrer la session serveur pour cet appareil.',
            },
            regRes.statusCode || 500
          );
        }

        return jsonResponse({
          success: true,
          edition: setupEdition,
          editionName: setupEditionName,
          version: txRes.version || 1,
          clinic: {
            id: clinicId,
            edition: setupEdition,
            editionName: setupEditionName,
            clinicName,
            doctorName,
            specialty: initialSettings.specialty,
            licenseKey: cleanKey,
          },
          licenseData: {
            licenseKey: cleanKey,
            edition: setupEdition,
            editionName: setupEditionName,
            licenseType: authRow.license_type || null,
            status: authRow.license_status || 'active',
            activatedAt: nowIso,
            expiresAt: authRow.license_expires_at || null,
            deviceId: cleanDevId,
            lastVerifiedAt: Date.now(),
          },
          sessionToken: accessToken,
          refreshToken,
          expiresAt,
          session: {
            token: accessToken,
            refreshToken,
            expiresAt,
            clinicId,
            edition: setupEdition,
            userId: adminId,
            username: cleanUsername,
            displayName,
            role: 'ADMIN',
            permissions: adminPermissions,
            effectivePermissions: adminEffectivePermissions,
            isClinicOwner: true,
            isLocked: false,
            lastActivityAt: nowIso,
          },
          user: adminUserObj,
          databaseData: txRes.databaseData || initialDb,
          emergencyRecoveryCode: generateRecoveryCode(),
        });
      }

      // 6. Login & Device Authorization
      if ((subPath === '/auth/login' || subPath === '/devices/authorize') && req.method === 'POST') {
        const cleanKey = String(body?.licenseKey || '').trim().toUpperCase();
        const cleanUser = String(body?.username || '').trim().toLowerCase();
        const password = String(body?.password || '');
        const cleanDevId = String(body?.deviceId || req.headers.get('x-device-id') || '').trim();
        const cleanDevName = String(body?.deviceName || 'Poste Médical').trim();

        if (!cleanKey) return jsonResponse({ success: false, error: 'Clé de licence manquante.' }, 400);
        if (!cleanUser || !password) {
          return jsonResponse({ success: false, error: 'Identifiant et mot de passe requis.' }, 400);
        }
        if (!cleanDevId) {
          return jsonResponse({ success: false, error: "Identifiant d'appareil manquant." }, 400);
        }

        const bucketKey = `${cleanKey}:${cleanUser}`;
        const rl = await checkRateLimit(supabaseAdmin, bucketKey);
        if (!rl.allowed) {
          return jsonResponse(
            {
              success: false,
              error: `Trop de tentatives échouées. Réessayez dans ${rl.retryAfterSeconds || 60} secondes.`,
            },
            429
          );
        }

        const { data: clinic } = await supabaseAdmin
          .from('clinics')
          .select('id, license_key, edition, clinic_name, doctor_name, specialty, settings_json, owner_admin_user_id, created_at')
          .eq('license_key', cleanKey)
          .maybeSingle();

        if (!clinic) {
          return jsonResponse(
            { success: false, error: 'Aucune clinique associée à cette clé de licence.' },
            404
          );
        }

        const { data: licRow } = await supabaseAdmin
          .from('clinic_licenses')
          .select('*')
          .eq('clinic_id', clinic.id)
          .maybeSingle();

        if (licRow && (licRow.status === 'revoked' || licRow.status === 'expired')) {
          return jsonResponse(
            { success: false, error: 'Cette licence a expiré ou a été révoquée.' },
            403
          );
        }

        const settingsObj = (clinic.settings_json || {}) as Record<string, unknown>;
        const expiresAt = licRow?.expires_at || (settingsObj.licenseExpiresAt as string) || null;
        if (expiresAt) {
          const expMs = parseExpiryTimestamp(expiresAt);
          if (expMs !== null && Date.now() > expMs) {
            return jsonResponse({ success: false, error: 'Cette licence a expiré.' }, 403);
          }
        }

        const { data: devRow, error: devLookupErr } = await supabaseAdmin
          .from('clinic_devices')
          .select('*')
          .eq('clinic_id', clinic.id)
          .eq('device_id', cleanDevId)
          .maybeSingle();

        if (devLookupErr) {
          return jsonResponse(
            {
              success: false,
              error: "Impossible de vérifier l'état d'autorisation de cet appareil.",
            },
            503
          );
        }

        if (devRow && devRow.status === 'revoked') {
          return jsonResponse(
            {
              success: false,
              isRevoked: true,
              error: "Cet appareil a été révoqué par l'administrateur de la clinique.",
            },
            403
          );
        }

        const activeDevice = devRow && devRow.status === 'active' ? devRow : null;

        // Unregistered devices MUST hold a valid, unconsumed, unexpired pending device authorization
        // created by /license/activate (or /license/verify) before login or Worker verification.
        if (!activeDevice) {
          const { data: pendingAuthRow, error: pendingAuthErr } = await supabaseAdmin
            .from('clinic_pending_device_authorizations')
            .select('*')
            .eq('clinic_id', clinic.id)
            .eq('device_id', cleanDevId)
            .maybeSingle();

          if (pendingAuthErr) {
            return jsonResponse(
              {
                success: false,
                errorCode: 'PENDING_AUTH_DB_ERROR',
                error: "Impossible de vérifier l'autorisation temporaire d'appareil. Veuillez réessayer.",
              },
              503
            );
          }

          if (
            !pendingAuthRow ||
            String(pendingAuthRow.license_key || '').trim().toUpperCase() !== cleanKey ||
            String(pendingAuthRow.device_id || '').trim() !== cleanDevId ||
            pendingAuthRow.consumed_at != null
          ) {
            return jsonResponse(
              {
                success: false,
                errorCode: 'PENDING_AUTH_MISSING',
                requiresLicenseActivation: true,
                error:
                  "Cet appareil n'a pas d'autorisation d'activation valide en attente. Veuillez d'abord activer la licence sur cet ordinateur.",
              },
              403
            );
          }

          const pendingExpMs = parseExpiryTimestamp(pendingAuthRow.expires_at);
          if (pendingExpMs === null || Date.now() > pendingExpMs) {
            return jsonResponse(
              {
                success: false,
                errorCode: 'PENDING_AUTH_EXPIRED',
                requiresLicenseActivation: true,
                error:
                  "L'autorisation temporaire d'activation de cet appareil a expiré. Veuillez réactiver la licence.",
              },
              403
            );
          }
        }

        // Step 1: Validate commercial license against Worker strictly via /verify
        // (NEVER issue a duplicate /activate call inside /auth/login!)
        const workerRes = await callWorkerVerify(cleanKey, cleanDevId, workerFetch);

        if (workerRes && workerRes.valid === false && !workerRes.isUnavailable) {
          return jsonResponse(
            {
              success: false,
              isDeviceLimitReached: Boolean(workerRes.isDeviceLimitReached),
              maxDevices: workerRes.maxDevices ?? undefined,
              activeDevices: workerRes.activeDevices ?? undefined,
              error: workerRes.error || 'Licence invalide, expirée ou révoquée.',
            },
            403
          );
        }

        const effectiveExpiresAt =
          workerRes?.expiresAt !== undefined
            ? workerRes.expiresAt
            : workerRes?.expiryDate !== undefined
            ? workerRes.expiryDate
            : expiresAt;

        if (!workerRes || workerRes.valid !== true) {
          const grace = evaluateDeviceOfflineGrace(activeDevice, effectiveExpiresAt);
          if (!grace.allowed) {
            return jsonResponse(
              {
                success: false,
                isUnavailable: Boolean(workerRes?.isUnavailable),
                isOfflineGraceExpired: Boolean(grace.isOfflineGraceExpired),
                error:
                  grace.error ||
                  workerRes?.error ||
                  'Impossible de vérifier la licence auprès du serveur officiel.',
              },
              workerRes?.isUnavailable ? 503 : 403
            );
          }
        }

        if (effectiveExpiresAt) {
          const expMs = parseExpiryTimestamp(effectiveExpiresAt);
          if (expMs !== null && Date.now() >= expMs) {
            return jsonResponse({ success: false, error: 'Cette licence a expiré.' }, 403);
          }
        }

        const { data: member, error: memberLookupErr } = await supabaseAdmin
          .from('clinic_members')
          .select('*')
          .eq('clinic_id', clinic.id)
          .ilike('username', cleanUser)
          .maybeSingle();

        if (memberLookupErr) {
          return jsonResponse(
            {
              success: false,
              error: "Impossible de vérifier le compte employé en base de données. Veuillez réessayer.",
            },
            503
          );
        }

        if (!member) {
          await recordAuthFailure(supabaseAdmin, bucketKey);
          return jsonResponse({ success: false, error: 'Identifiant ou mot de passe incorrect.' }, 401);
        }

        if (member.pending_deletion) {
          return jsonResponse(
            { success: false, error: 'Ce compte utilisateur a été supprimé ou est en cours de suppression.' },
            403
          );
        }

        if (!member.is_active) {
          return jsonResponse({ success: false, error: 'Ce compte utilisateur est désactivé.' }, 403);
        }

        let activeSession: { access_token: string; refresh_token: string; expires_at?: number } | null = null;
        let authUserId = member.auth_user_id as string | null;
        let authUserMeta: Record<string, unknown> = {
          clinic_id: clinic.id,
          member_id: member.id,
          username: member.username,
          role: member.role,
        };

        if (member.auth_user_id && member.internal_auth_email) {
          const { data: authData, error: authErr } = await supabasePublic.auth.signInWithPassword({
            email: member.internal_auth_email,
            password,
          });
          if (!authErr && authData?.session) {
            activeSession = authData.session;
            if (authData.user?.user_metadata && typeof authData.user.user_metadata === 'object') {
              authUserMeta = authData.user.user_metadata as Record<string, unknown>;
            }
          }
        }

        // Transparent legacy salted-scrypt migration upon first Supabase login
        if (!activeSession && member.legacy_password_hash && member.legacy_password_salt) {
          const legacyCheck = verifyLegacyScryptPassword(
            password,
            member.legacy_password_salt,
            member.legacy_password_hash
          );

          if (!legacyCheck.supported) {
            return jsonResponse(
              {
                success: false,
                requiresAdminReset: true,
                error:
                  "Ce compte migré nécessite une réinitialisation du mot de passe par l'administrateur.",
              },
              403
            );
          }

          if (legacyCheck.matched) {
            const internalEmail =
              member.internal_auth_email || generateInternalAuthEmail(clinic.id, member.id);
            let targetAuthUserId = member.auth_user_id;

            if (!targetAuthUserId) {
              const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
                email: internalEmail,
                password,
                email_confirm: true,
                user_metadata: authUserMeta,
              });
              if (createErr || !created?.user) {
                return jsonResponse({ success: false, error: 'Erreur de migration du compte.' }, 500);
              }
              targetAuthUserId = created.user.id;
            } else {
              const { error: pwdUpdErr } = await supabaseAdmin.auth.admin.updateUserById(
                targetAuthUserId,
                { password }
              );
              if (pwdUpdErr) {
                return jsonResponse({ success: false, error: 'Erreur de migration du compte.' }, 500);
              }
            }

            authUserId = targetAuthUserId;

            const { error: memUpdErr } = await supabaseAdmin
              .from('clinic_members')
              .update({
                auth_user_id: targetAuthUserId,
                internal_auth_email: internalEmail,
                legacy_password_hash: null,
                legacy_password_salt: null,
                password_migrated_at: new Date().toISOString(),
              })
              .eq('clinic_id', clinic.id)
              .eq('id', member.id);

            if (memUpdErr) {
              return jsonResponse({ success: false, error: 'Erreur de mise à jour du profil migré.' }, 500);
            }

            const { data: signInData } = await supabasePublic.auth.signInWithPassword({
              email: internalEmail,
              password,
            });
            if (signInData?.session) {
              activeSession = signInData.session;
              if (signInData.user?.user_metadata && typeof signInData.user.user_metadata === 'object') {
                authUserMeta = signInData.user.user_metadata as Record<string, unknown>;
              }
            }
          }
        }

        if (!activeSession) {
          if (!member.auth_user_id && !member.legacy_password_hash) {
            return jsonResponse(
              {
                success: false,
                requiresAdminReset: true,
                error: "Ce compte doit être réinitialisé par l'administrateur de la clinique.",
              },
              403
            );
          }
          await recordAuthFailure(supabaseAdmin, bucketKey);
          return jsonResponse({ success: false, error: 'Identifiant ou mot de passe incorrect.' }, 401);
        }

        await clearRateLimit(supabaseAdmin, bucketKey);
        const nowIso = new Date().toISOString();

        const effectiveEdition =
          workerRes?.valid === true
            ? await syncClinicEditionWithWorker(supabaseAdmin, clinic, cleanKey, workerRes, cleanDevId)
            : normalizeProductEdition(clinic.edition ?? licRow?.edition ?? settingsObj.edition);
        const effectiveEditionName = getEditionCommercialName(effectiveEdition);

        if (effectiveEdition === 'SINGLE_USER') {
          const isAllowedSoloOwner = clinic.owner_admin_user_id
            ? member.id === clinic.owner_admin_user_id
            : String(member.role || '').toUpperCase() === 'ADMIN';
          if (!isAllowedSoloOwner) {
            await cleanupFailedAuthSession(supabaseAdmin, activeSession.access_token);
            return jsonResponse(
              {
                success: false,
                code: 'EDITION_SINGLE_USER',
                error:
                  'Cette licence MediFlow DZ SOLO (mono-utilisateur) autorise uniquement la connexion du compte propriétaire principal.',
              },
              403
            );
          }
        }

        // Critical Step 1: Verify Auth user ID & JWT session_id claim before committing device/session changes
        if (!authUserId) {
          await cleanupFailedAuthSession(supabaseAdmin, activeSession.access_token);
          return jsonResponse(
            { success: false, error: 'Compte Auth utilisateur invalide pour ce profil.' },
            500
          );
        }

        if (!extractJwtSessionId(activeSession.access_token)) {
          await cleanupFailedAuthSession(supabaseAdmin, activeSession.access_token);
          return jsonResponse(
            {
              success: false,
              error: 'Identifiant de session JWT (session_id) manquant lors de la connexion.',
            },
            500
          );
        }

        // Critical Step 2: Load clinic data BEFORE committing device registration & pending-auth consumption
        const { data: dataRow, error: dataErr } = await supabaseAdmin
          .from('clinic_data')
          .select('database_data, version')
          .eq('clinic_id', clinic.id)
          .maybeSingle();

        if (dataErr || !dataRow) {
          await cleanupFailedAuthSession(supabaseAdmin, activeSession.access_token);
          return jsonResponse(
            {
              success: false,
              error: dataErr?.message || 'Impossible de charger les données de la clinique.',
            },
            500
          );
        }

        // Critical Step 3: Atomically consume pending device authorization (when unregistered),
        // register/update & bind clinic_devices, and record clinic_audit_log inside one SQL transaction.
        const devRowId = devRow?.id || `dev-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
        const { data: authTxRes, error: authTxErr } = await supabaseAdmin.rpc(
          'authorize_clinic_device_tx',
          {
            p_clinic_id: clinic.id,
            p_license_key: cleanKey,
            p_device_id: cleanDevId,
            p_member_id: member.id,
            p_username: member.username,
            p_display_name: member.display_name,
            p_device_name: cleanDevName,
            p_verified_now: workerRes?.valid === true,
            p_device_row_id: devRowId,
            p_audit_details: `Poste "${cleanDevName}" raccordé par @${member.username} (${member.role})`,
          }
        );

        if (authTxErr || !authTxRes?.success) {
          await cleanupFailedAuthSession(supabaseAdmin, activeSession.access_token);
          if (authTxRes?.isRevoked) {
            return jsonResponse(
              {
                success: false,
                isRevoked: true,
                error:
                  authTxRes.error || "Cet appareil a été révoqué par l'administrateur de la clinique.",
              },
              403
            );
          }
          if (
            authTxRes?.errorCode === 'PENDING_AUTH_MISSING' ||
            authTxRes?.errorCode === 'PENDING_AUTH_EXPIRED' ||
            authTxRes?.errorCode === 'PENDING_AUTH_CONSUMED' ||
            authTxRes?.errorCode === 'PENDING_AUTH_LICENSE_MISMATCH'
          ) {
            return jsonResponse(
              {
                success: false,
                errorCode: authTxRes.errorCode,
                requiresLicenseActivation: true,
                error:
                  authTxRes.error ||
                  "Autorisation temporaire d'appareil invalide ou expirée. Veuillez réactiver la licence.",
              },
              403
            );
          }
          return jsonResponse(
            {
              success: false,
              error:
                authTxErr?.message ||
                authTxRes?.error ||
                "Impossible d'enregistrer cet appareil dans la clinique. Veuillez réessayer.",
            },
            500
          );
        }

        // Critical Step 4: Register server-side session ONLY AFTER device is authorized & bound to member
        const regRes = await registerValidatedClinicSession(supabaseAdmin, {
          accessToken: activeSession.access_token,
          expectedAuthUserId: authUserId,
          clinicId: clinic.id,
          memberId: member.id,
          deviceId: cleanDevId,
        });
        if (!regRes.success) {
          await cleanupFailedAuthSession(supabaseAdmin, activeSession.access_token);
          return jsonResponse(
            {
              success: false,
              error:
                regRes.error || "Impossible d'enregistrer la session serveur pour ce poste.",
            },
            regRes.statusCode || 500
          );
        }

        const { data: tombstones } = await supabaseAdmin
          .from('clinic_deleted_records')
          .select('table_name, record_id, deleted_at')
          .eq('clinic_id', clinic.id);

        const mustChangePassword = Boolean(member.requires_password_change);
        const memberRole: UserRole =
          member.role === 'ADMIN' || member.role === 'DOCTOR' || member.role === 'SECRETARY'
            ? member.role
            : 'SECRETARY';
        const memberPermissions = parsePermissionsJson(
          (member as Record<string, unknown>).permissions_json ??
            ((member as Record<string, unknown>).data_json as Record<string, unknown> | undefined)
              ?.permissions
        );
        const memberEffectivePermissions = resolveEffectivePermissions({
          role: memberRole,
          permissions: memberPermissions,
          clinicEdition: effectiveEdition,
        });
        const isClinicOwner = Boolean(
          (clinic as Record<string, unknown>).owner_admin_user_id &&
            (clinic as Record<string, unknown>).owner_admin_user_id === member.id
        );

        const userAccount = stripSensitiveUserObject({
          ...(member.data_json || {}),
          id: member.id,
          username: member.username,
          displayName: member.display_name,
          role: memberRole,
          permissions: memberPermissions,
          effectivePermissions: memberEffectivePermissions,
          isClinicOwner,
          isActive: true,
          mustChangePassword,
          createdAt: member.created_at,
        });

        const sessionObj = {
          token: activeSession.access_token,
          refreshToken: activeSession.refresh_token,
          expiresAt: activeSession.expires_at,
          clinicId: clinic.id,
          edition: effectiveEdition,
          userId: member.id,
          username: member.username,
          displayName: member.display_name,
          role: memberRole,
          permissions: memberPermissions,
          effectivePermissions: memberEffectivePermissions,
          isClinicOwner,
          isLocked: false,
          lastActivityAt: nowIso,
        };

        const maxDevices =
          typeof workerRes?.maxDevices === 'number'
            ? workerRes.maxDevices
            : typeof settingsObj.maxDevices === 'number'
            ? (settingsObj.maxDevices as number)
            : null;

        const licenseDataPayload = {
          licenseKey: cleanKey,
          edition: effectiveEdition,
          editionName: effectiveEditionName,
          licenseType:
            workerRes?.licenseType ||
            workerRes?.type ||
            licRow?.license_type ||
            (settingsObj.licenseType as string) ||
            null,
          status:
            workerRes?.status || licRow?.status || (settingsObj.licenseStatus as string) || 'active',
          maxDevices,
          activatedAt: clinic.created_at,
          expiresAt: effectiveExpiresAt,
          deviceId: cleanDevId,
          lastVerifiedAt: Date.now(),
        };

        const safeLoginDb =
          dataRow.database_data && typeof dataRow.database_data === 'object'
            ? sanitizeDatabaseForActor(dataRow.database_data as Record<string, unknown>, {
                role: memberRole,
                permissions: memberPermissions,
                effectivePermissions: memberEffectivePermissions,
                clinicEdition: effectiveEdition,
              })
            : null;

        if (safeLoginDb && safeLoginDb.settings && typeof safeLoginDb.settings === 'object') {
          (safeLoginDb.settings as Record<string, unknown>).edition = effectiveEdition;
        }

        return jsonResponse({
          success: true,
          edition: effectiveEdition,
          editionName: effectiveEditionName,
          maxDevices,
          mustChangePassword,
          ...(mustChangePassword
            ? {
                temporaryToken: activeSession.access_token,
                message: 'Mot de passe temporaire : changement obligatoire.',
              }
            : {}),
          token: activeSession.access_token,
          refreshToken: activeSession.refresh_token,
          expiresAt: activeSession.expires_at,
          version: dataRow.version || 1,
          session: sessionObj,
          user: userAccount,
          clinic: {
            id: clinic.id,
            edition: effectiveEdition,
            editionName: effectiveEditionName,
            clinicName: clinic.clinic_name,
            doctorName: clinic.doctor_name,
            specialty: clinic.specialty,
            licenseKey: cleanKey,
          },
          licenseData: licenseDataPayload,
          databaseData: safeLoginDb,
          deletedRecords: (tombstones || []).map(
            (t: { table_name: string; record_id: string; deleted_at: string }) => ({
              tableName: t.table_name,
              recordId: t.record_id,
              deletedAt: t.deleted_at,
            })
          ),
        });
      }

      // 7. Complete Forced Password Change (temporary password flow)
      if (
        (subPath === '/auth/forced-password-change' ||
          subPath === '/users/forced-password-change') &&
        req.method === 'POST'
      ) {
        const tempToken = String(body?.temporaryToken || body?.token || '').trim();
        const newPassword = String(body?.newPassword || '');
        if (!newPassword || newPassword.length < 10) {
          return jsonResponse(
            { success: false, error: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' },
            400
          );
        }

        const authRes = await resolveAuthenticatedContext(supabaseAdmin, req, tempToken, {
          allowPendingPasswordChange: true,
        });
        if (!authRes.valid || !authRes.context) {
          return jsonResponse(
            {
              success: false,
              isRevoked: Boolean(authRes.isRevoked),
              error: authRes.error || 'Session temporaire invalide ou expirée.',
            },
            authRes.statusCode || 401
          );
        }

        const ctx = authRes.context;
        const { data: member, error: memberFetchErr } = await supabaseAdmin
          .from('clinic_members')
          .select('*')
          .eq('clinic_id', ctx.clinicId)
          .eq('id', ctx.memberId)
          .single();

        if (memberFetchErr || !member || !member.is_active || member.pending_deletion) {
          return jsonResponse(
            { success: false, error: 'Compte utilisateur introuvable ou désactivé.' },
            memberFetchErr ? 503 : 403
          );
        }

        if (member?.internal_auth_email) {
          const sameCheck = await supabasePublic.auth.signInWithPassword({
            email: member.internal_auth_email,
            password: newPassword,
          });
          if (!sameCheck.error && sameCheck.data?.session) {
            return jsonResponse(
              {
                success: false,
                error: 'Le nouveau mot de passe doit être différent du mot de passe temporaire.',
              },
              400
            );
          }
        }

        const nowIso = new Date().toISOString();
        const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(ctx.authUserId, {
          password: newPassword,
        });
        if (updErr) {
          return jsonResponse({ success: false, error: updErr.message }, 400);
        }

        const { data: pwdTxRes, error: pwdTxErr } = await supabaseAdmin.rpc(
          'update_clinic_member_password_state_tx',
          {
            p_clinic_id: ctx.clinicId,
            p_actor_member_id: ctx.memberId,
            p_device_id: ctx.deviceId,
            p_target_member_id: ctx.memberId,
            p_requires_password_change: false,
            p_auth_user_id: null,
            p_internal_auth_email: null,
            p_audit_event: 'FORCED_PASSWORD_CHANGE_COMPLETED',
            p_audit_details: `Changement obligatoire du mot de passe effectué par @${ctx.username}`,
            p_mark_sessions_revoked: true,
            p_preserve_session_id: null,
          }
        );

        if (pwdTxErr || !pwdTxRes?.success) {
          return jsonResponse(
            {
              success: false,
              error:
                pwdTxRes?.error ||
                pwdTxErr?.message ||
                'Erreur lors de la mise à jour du profil utilisateur.',
            },
            500
          );
        }

        if (!member?.internal_auth_email) {
          return jsonResponse(
            {
              success: false,
              error: 'Adresse Auth interne manquante pour renouveler la session.',
            },
            500
          );
        }

        let finalToken = tempToken;
        let refreshToken: string | undefined;
        let expiresAt: number | undefined;

        {
          const { data: reAuth, error: reAuthErr } = await supabasePublic.auth.signInWithPassword({
            email: member.internal_auth_email,
            password: newPassword,
          });
          if (reAuthErr || !reAuth?.session) {
            return jsonResponse(
              {
                success: false,
                error:
                  reAuthErr?.message ||
                  "Mot de passe mis à jour, mais échec d'ouverture de la nouvelle session.",
              },
              500
            );
          }
          finalToken = reAuth.session.access_token;
          refreshToken = reAuth.session.refresh_token;
          expiresAt = reAuth.session.expires_at;

          const regRes = await registerValidatedClinicSession(supabaseAdmin, {
            accessToken: finalToken,
            expectedAuthUserId: ctx.authUserId,
            clinicId: ctx.clinicId,
            memberId: ctx.memberId,
            deviceId: ctx.deviceId,
          });
          if (!regRes.success) {
            await cleanupFailedAuthSession(supabaseAdmin, finalToken);
            return jsonResponse(
              {
                success: false,
                error:
                  regRes.error ||
                  "Impossible d'enregistrer la nouvelle session serveur pour ce poste.",
              },
              regRes.statusCode || 500
            );
          }
        }

        return jsonResponse({
          success: true,
          edition: ctx.clinicEdition,
          editionName: getEditionCommercialName(ctx.clinicEdition),
          token: finalToken,
          refreshToken,
          expiresAt,
          session: {
            token: finalToken,
            refreshToken,
            expiresAt,
            clinicId: ctx.clinicId,
            edition: ctx.clinicEdition,
            userId: ctx.memberId,
            username: ctx.username,
            role: ctx.role,
            permissions: ctx.permissions,
            effectivePermissions: ctx.effectivePermissions,
            isClinicOwner: ctx.isClinicOwner,
            displayName: ctx.displayName,
            deviceId: ctx.deviceId,
            isLocked: false,
            lastActivityAt: nowIso,
          },
          message: 'Votre mot de passe a été modifié avec succès.',
        });
      }

      // 8. Local-to-Supabase Migration Preview (Strictly requires valid Worker-verified license & device)
      if (subPath === '/migration/preview' && req.method === 'POST') {
        const cleanKey = String(body?.licenseKey || '').trim().toUpperCase();
        const cleanDevId = String(body?.deviceId || req.headers.get('x-device-id') || '').trim();
        if (!cleanKey || !cleanDevId) {
          return jsonResponse(
            {
              success: false,
              canMigrate: false,
              licenseValid: false,
              error: "Clé de licence et identifiant d'appareil requis pour la migration.",
            },
            400
          );
        }

        const { data: existingClinic, error: existingErr } = await supabaseAdmin
          .from('clinics')
          .select('id, clinic_name, doctor_name, created_at')
          .eq('license_key', cleanKey)
          .maybeSingle();

        if (existingErr) {
          return jsonResponse(
            {
              success: false,
              canMigrate: false,
              licenseValid: false,
              error: 'Impossible de vérifier les cliniques existantes.',
            },
            503
          );
        }

        const workerRes = await callWorkerVerify(cleanKey, cleanDevId, workerFetch);

        if (workerRes?.isUnavailable) {
          return jsonResponse(
            {
              success: false,
              canMigrate: false,
              conflict: Boolean(existingClinic),
              isUnavailable: true,
              existingClinic: existingClinic
                ? {
                    id: existingClinic.id,
                    clinicName: existingClinic.clinic_name,
                    doctorName: existingClinic.doctor_name,
                    createdAt: existingClinic.created_at,
                  }
                : null,
              licenseValid: false,
              licenseWarning:
                workerRes.error ||
                'Service officiel de licence temporairement indisponible. Migration impossible.',
              error:
                workerRes.error ||
                'Service officiel de licence temporairement indisponible. Migration impossible.',
            },
            503
          );
        }

        if (!workerRes || workerRes.valid !== true) {
          return jsonResponse(
            {
              success: false,
              canMigrate: false,
              conflict: Boolean(existingClinic),
              existingClinic: existingClinic
                ? {
                    id: existingClinic.id,
                    clinicName: existingClinic.clinic_name,
                    doctorName: existingClinic.doctor_name,
                    createdAt: existingClinic.created_at,
                  }
                : null,
              licenseValid: false,
              licenseWarning: workerRes?.error || 'Licence invalide, expirée ou révoquée.',
              error: workerRes?.error || 'Licence invalide, expirée ou révoquée.',
            },
            403
          );
        }

        const edition = normalizeProductEdition(workerRes.edition);
        const editionName = getEditionCommercialName(edition);
        const licenseType = workerRes.licenseType || workerRes.type || null;
        const licenseStatus = workerRes.status || 'active';
        const licenseExpiresAt = workerRes.expiresAt || workerRes.expiryDate || null;

        if (licenseExpiresAt) {
          const expMs = parseExpiryTimestamp(licenseExpiresAt);
          if (expMs !== null && Date.now() > expMs) {
            return jsonResponse(
              {
                success: false,
                canMigrate: false,
                conflict: Boolean(existingClinic),
                licenseValid: false,
                licenseWarning: 'Cette licence a expiré.',
                error: 'Cette licence a expiré.',
              },
              403
            );
          }
        }

        if (existingClinic) {
          return jsonResponse({
            success: true,
            canMigrate: false,
            conflict: true,
            existingClinic: {
              id: existingClinic.id,
              clinicName: existingClinic.clinic_name,
              doctorName: existingClinic.doctor_name,
              createdAt: existingClinic.created_at,
            },
            licenseValid: true,
            licenseWarning: null,
          });
        }

        const migTokenRes = await issueOrReuseAuthorizationToken(
          supabaseAdmin,
          'mig',
          15 * 60 * 1000,
          cleanKey,
          cleanDevId,
          {
            edition,
            licenseType,
            status: licenseStatus,
            expiresAt: licenseExpiresAt,
          }
        );

        if (!migTokenRes.ok) {
          return jsonResponse(
            {
              success: false,
              canMigrate: false,
              conflict: false,
              licenseValid: true,
              error: migTokenRes.error,
            },
            migTokenRes.status
          );
        }

        return jsonResponse({
          success: true,
          canMigrate: true,
          conflict: false,
          existingClinic: null,
          licenseValid: true,
          licenseWarning: null,
          edition,
          editionName,
          migrationAuthorizationToken: migTokenRes.token,
          licenseData: {
            licenseKey: cleanKey,
            edition,
            editionName,
            licenseType,
            status: licenseStatus,
            expiresAt: licenseExpiresAt,
          },
        });
      }

      // 9. Execute Atomic Local-to-Supabase Migration
      if (subPath === '/migration/execute' && req.method === 'POST') {
        const cleanKey = String(body?.licenseKey || '').trim().toUpperCase();
        const cleanDevId = String(body?.deviceId || req.headers.get('x-device-id') || '').trim();
        const cleanDevName = String(body?.deviceName || 'Poste Administrateur (Migration)').trim();
        const adminUsername = String(body?.adminUsername || '').trim().toLowerCase();
        const adminPassword = String(body?.adminPassword || '');
        const cleanMigrationToken = String(body?.migrationAuthorizationToken || '').trim();

        if (!cleanKey || !cleanDevId) {
          return jsonResponse(
            { success: false, error: 'Licence et identifiant appareil requis.' },
            400
          );
        }
        if (!adminUsername || !adminPassword) {
          return jsonResponse(
            { success: false, error: 'Identifiants administrateur requis pour sceller la migration.' },
            400
          );
        }
        if (!cleanMigrationToken || !cleanMigrationToken.startsWith('mig-')) {
          return jsonResponse(
            {
              success: false,
              error:
                "Jeton d'autorisation de migration manquant ou invalide. Veuillez prévisualiser la migration au préalable.",
            },
            403
          );
        }

        const { data: existingClinic } = await supabaseAdmin
          .from('clinics')
          .select('id, clinic_name')
          .eq('license_key', cleanKey)
          .maybeSingle();
        if (existingClinic) {
          return jsonResponse(
            {
              success: false,
              conflict: true,
              error: `La clinique "${existingClinic.clinic_name}" existe déjà dans Supabase pour cette licence. Migration annulée.`,
            },
            409
          );
        }

        // Validate single-use migration token bound to license & device
        const { data: migAuthRow, error: migLookupErr } = await supabaseAdmin
          .from('clinic_setup_authorizations')
          .select('*')
          .eq('token', cleanMigrationToken)
          .maybeSingle();

        if (migLookupErr) {
          return jsonResponse(
            {
              success: false,
              error:
                "Erreur serveur lors de la vérification du jeton d'autorisation de migration. Veuillez réessayer.",
            },
            503
          );
        }

        const migExpMs = migAuthRow ? Date.parse(String(migAuthRow.expires_at || '')) : NaN;
        if (
          !migAuthRow ||
          (migAuthRow.used_at ?? null) !== null ||
          String(migAuthRow.license_key || '').trim().toUpperCase() !== cleanKey ||
          !Number.isFinite(migExpMs) ||
          migExpMs <= Date.now()
        ) {
          return jsonResponse(
            {
              success: false,
              error:
                "Jeton d'autorisation de migration invalide, expiré ou déjà utilisé. Relancez la prévisualisation.",
            },
            403
          );
        }

        if (migAuthRow.device_id !== cleanDevId) {
          return jsonResponse(
            {
              success: false,
              error: "Ce jeton d'autorisation de migration appartient à un autre appareil.",
            },
            403
          );
        }

        // Independently re-verify license with Worker BEFORE provisioning any user/clinic
        const workerRes = await callWorkerVerify(cleanKey, cleanDevId, workerFetch);
        if (workerRes?.isUnavailable) {
          return jsonResponse(
            {
              success: false,
              isUnavailable: true,
              error:
                workerRes.error ||
                'Service officiel de licence temporairement indisponible. Migration bloquée.',
            },
            503
          );
        }
        if (!workerRes || workerRes.valid !== true) {
          return jsonResponse(
            {
              success: false,
              error:
                workerRes?.error ||
                'Licence invalide, expirée ou révoquée. Impossible de migrer vers Supabase.',
            },
            403
          );
        }

        const verifiedEdition = normalizeProductEdition(workerRes.edition ?? migAuthRow.edition);
        const verifiedEditionName = getEditionCommercialName(verifiedEdition);
        const verifiedLicenseType = workerRes.licenseType || workerRes.type || null;
        const verifiedLicenseStatus = workerRes.status || 'active';
        const verifiedLicenseExpiresAt = workerRes.expiresAt || workerRes.expiryDate || null;

        if (verifiedLicenseExpiresAt) {
          const expMs = parseExpiryTimestamp(verifiedLicenseExpiresAt);
          if (expMs !== null && Date.now() > expMs) {
            return jsonResponse(
              { success: false, error: 'Cette licence a expiré. Migration impossible.' },
              403
            );
          }
        }

        const rawMembers = Array.isArray(body?.members) ? body.members : [];
        if (verifiedEdition === 'SINGLE_USER' && rawMembers.length > 1) {
          return jsonResponse(
            {
              success: false,
              code: 'EDITION_SINGLE_USER',
              error:
                'Une licence MediFlow DZ SOLO (mono-utilisateur) n’autorise qu’un seul compte administrateur lors de la migration.',
            },
            403
          );
        }
        const adminSource = rawMembers.find(
          (m: Record<string, unknown>) =>
            String(m?.username || '').trim().toLowerCase() === adminUsername &&
            String(m?.role || '').toUpperCase() === 'ADMIN'
        );

        if (!adminSource) {
          return jsonResponse(
            { success: false, error: 'Compte administrateur introuvable dans la base locale.' },
            400
          );
        }

        const adminLegacyHash = String(adminSource.legacyPasswordHash || '').trim();
        const adminLegacySalt = String(adminSource.legacyPasswordSalt || '').trim();
        if (adminLegacyHash.length < 64 || adminLegacySalt.length < 16) {
          return jsonResponse(
            {
              success: false,
              error:
                "Preuve cryptographique locale de l'administrateur manquante ou invalide pour autoriser la migration.",
            },
            403
          );
        }

        const chk = verifyLegacyScryptPassword(adminPassword, adminLegacySalt, adminLegacyHash);
        if (!chk.supported) {
          return jsonResponse(
            {
              success: false,
              error: "Format de hachage administrateur local non supporté pour la migration.",
            },
            403
          );
        }
        if (!chk.matched) {
          return jsonResponse({ success: false, error: 'Mot de passe administrateur incorrect.' }, 401);
        }

        const rawDeletedRecords = Array.isArray(body?.deletedRecords) ? body.deletedRecords : [];
        const deletedCheck = validateDeletedRecordsForRole('ADMIN', rawDeletedRecords);
        if (!deletedCheck.valid) {
          return jsonResponse(
            { success: false, error: deletedCheck.error || 'Tombstones de migration invalides.' },
            deletedCheck.statusCode || 400
          );
        }

        const clinicObj = body?.clinic || {};
        const incomingDb = sanitizeDatabasePayloadForSync(body?.databaseData || {});

        const clinicId = `cln-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
        const licenseId = `lic-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
        const deviceRowId = `dev-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
        const adminId = String(adminSource.id || `usr-admin-${Date.now()}`);
        const adminInternalEmail = generateInternalAuthEmail(clinicId, adminId);

        const adminUserMeta = {
          clinic_id: clinicId,
          member_id: adminId,
          username: adminUsername,
          role: 'ADMIN',
        };

        const { data: createdAdminAuth, error: adminAuthErr } =
          await supabaseAdmin.auth.admin.createUser({
            email: adminInternalEmail,
            password: adminPassword,
            email_confirm: true,
            user_metadata: adminUserMeta,
          });

        if (adminAuthErr || !createdAdminAuth?.user) {
          return jsonResponse(
            {
              success: false,
              error: adminAuthErr?.message || 'Échec de création du compte Auth administrateur.',
            },
            500
          );
        }

        const adminAuthUid = createdAdminAuth.user.id;
        const adminRequiresPwdUpgrade = adminPassword.length < 10;

        const preparedMembers = rawMembers.map((m: Record<string, unknown>) => {
          const mId = String(m.id || `usr-${crypto.randomUUID().slice(0, 8)}`);
          const mUser = String(m.username || '').trim().toLowerCase();
          const isAdminSelf = mId === adminId || mUser === adminUsername;
          if (isAdminSelf) {
            return {
              id: mId,
              username: mUser,
              displayName: m.displayName || mUser,
              role: 'ADMIN',
              isActive: true,
              requiresPasswordChange: adminRequiresPwdUpgrade,
              authUserId: adminAuthUid,
              internalAuthEmail: adminInternalEmail,
              createdAt: m.createdAt,
            };
          }

          const hasValidLegacyHash =
            typeof m.legacyPasswordHash === 'string' &&
            m.legacyPasswordHash.length >= 64 &&
            typeof m.legacyPasswordSalt === 'string' &&
            m.legacyPasswordSalt.length >= 16;

          const safeRole = ['ADMIN', 'DOCTOR', 'SECRETARY'].includes(
            String(m.role || '').toUpperCase()
          )
            ? String(m.role).toUpperCase()
            : 'SECRETARY';

          return {
            id: mId,
            username: mUser,
            displayName: m.displayName || mUser,
            role: safeRole,
            isActive: m.isActive !== false,
            requiresPasswordChange: !hasValidLegacyHash || Boolean(m.requiresPasswordChange),
            legacyPasswordHash: hasValidLegacyHash ? m.legacyPasswordHash : null,
            legacyPasswordSalt: hasValidLegacyHash ? m.legacyPasswordSalt : null,
            createdAt: m.createdAt,
          };
        });

        // License metadata comes strictly from Worker, NEVER client body.licenseData
        const mergedSettings = {
          ...(incomingDb.settings && typeof incomingDb.settings === 'object' ? incomingDb.settings : {}),
          clinicName:
            clinicObj.clinicName ||
            (incomingDb.settings as Record<string, unknown>)?.clinicName ||
            'Cabinet Médical',
          doctorName:
            clinicObj.doctorName ||
            (incomingDb.settings as Record<string, unknown>)?.doctorName ||
            'Médecin',
          specialty:
            clinicObj.specialty ||
            (incomingDb.settings as Record<string, unknown>)?.specialty ||
            'Médecine Générale',
          edition: verifiedEdition,
          licenseKey: cleanKey,
          licenseType: verifiedLicenseType,
          licenseStatus: verifiedLicenseStatus,
          licenseExpiresAt: verifiedLicenseExpiresAt,
        };

        const preparedDb = {
          ...incomingDb,
          settings: mergedSettings,
        };

        const { data: txRes, error: txErr } = await supabaseAdmin.rpc('migrate_existing_clinic_tx', {
          p_clinic_id: clinicId,
          p_license_id: licenseId,
          p_license_key: cleanKey,
          p_clinic_name: mergedSettings.clinicName,
          p_doctor_name: mergedSettings.doctorName,
          p_specialty: mergedSettings.specialty,
          p_settings_json: mergedSettings,
          p_owner_admin_user_id: adminId,
          p_license_type: verifiedLicenseType,
          p_license_status: verifiedLicenseStatus,
          p_license_expires_at: verifiedLicenseExpiresAt,
          p_members: preparedMembers,
          p_device_row_id: deviceRowId,
          p_device_id: cleanDevId,
          p_device_name: cleanDevName,
          p_database_data: preparedDb,
          p_deleted_records: deletedCheck.normalized,
          p_migration_token: cleanMigrationToken,
          p_edition: verifiedEdition,
        });

        if (txErr || !txRes?.success) {
          let cleanupErrorMsg = '';
          try {
            const { error: cleanupErr } = await supabaseAdmin.auth.admin.deleteUser(adminAuthUid);
            if (cleanupErr) {
              cleanupErrorMsg = cleanupErr.message || 'Échec du nettoyage du compte Auth.';
            }
          } catch (cleanupEx) {
            cleanupErrorMsg =
              cleanupEx instanceof Error ? cleanupEx.message : 'Échec du nettoyage du compte Auth.';
          }
          const baseErr = txRes?.error || txErr?.message || 'Échec de la migration vers Supabase.';
          return jsonResponse(
            {
              success: false,
              conflict: Boolean(txRes?.conflict),
              error: cleanupErrorMsg
                ? `${baseErr} (Nettoyage Auth incomplet : ${cleanupErrorMsg})`
                : baseErr,
            },
            cleanupErrorMsg ? 500 : txRes?.conflict ? 409 : 400
          );
        }

        const { data: signInData } = await supabasePublic.auth.signInWithPassword({
          email: adminInternalEmail,
          password: adminPassword,
        });

        const token = signInData?.session?.access_token || '';
        const refreshToken = signInData?.session?.refresh_token || '';
        const expiresAt = signInData?.session?.expires_at || undefined;
        const nowIso = new Date().toISOString();

        if (!token) {
          return jsonResponse(
            {
              success: false,
              error: "Migration enregistrée, mais échec d'ouverture de session Auth administrateur.",
            },
            500
          );
        }

        const regRes = await registerValidatedClinicSession(supabaseAdmin, {
          accessToken: token,
          expectedAuthUserId: adminAuthUid,
          clinicId,
          memberId: adminId,
          deviceId: cleanDevId,
        });
        if (!regRes.success) {
          await cleanupFailedAuthSession(supabaseAdmin, token);
          return jsonResponse(
            {
              success: false,
              error:
                regRes.error ||
                "Migration enregistrée, mais impossible d'enregistrer la session serveur pour cet appareil.",
            },
            regRes.statusCode || 500
          );
        }

        return jsonResponse({
          success: true,
          clinicId,
          edition: verifiedEdition,
          editionName: verifiedEditionName,
          version: txRes.version || 1,
          token,
          refreshToken,
          expiresAt,
          mustChangePassword: adminRequiresPwdUpgrade,
          session: {
            token,
            refreshToken,
            expiresAt,
            clinicId,
            edition: verifiedEdition,
            userId: adminId,
            username: adminUsername,
            displayName: adminSource.displayName || adminUsername,
            role: 'ADMIN',
            isLocked: false,
            lastActivityAt: nowIso,
          },
          clinic: {
            id: clinicId,
            edition: verifiedEdition,
            editionName: verifiedEditionName,
            clinicName: mergedSettings.clinicName,
            doctorName: mergedSettings.doctorName,
            specialty: mergedSettings.specialty,
            licenseKey: cleanKey,
          },
          licenseData: {
            licenseKey: cleanKey,
            edition: verifiedEdition,
            editionName: verifiedEditionName,
            licenseType: verifiedLicenseType,
            status: verifiedLicenseStatus,
            expiresAt: verifiedLicenseExpiresAt,
            deviceId: cleanDevId,
          },
          databaseData: txRes.databaseData || preparedDb,
          migratedMembersCount: preparedMembers.length,
        });
      }

      return jsonResponse({ success: false, error: `Route publique inconnue: ${subPath}` }, 404);
    } catch (err) {
      return jsonResponse(
        {
          success: false,
          error: err instanceof Error ? err.message : 'Erreur interne du serveur.',
        },
        500
      );
    }
  };
}
