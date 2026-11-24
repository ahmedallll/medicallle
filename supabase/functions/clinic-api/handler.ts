import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { jsonResponse, optionsResponse } from '../_shared/cors.ts';
import {
  type AuthenticatedClinicContext,
  resolveAuthenticatedContext,
} from '../_shared/authContext.ts';
import {
  VALID_ROLES,
  hasPermission,
  parsePermissionsJson,
} from '../_shared/permissions.ts';
import {
  canActorDeleteTable,
  generateInternalAuthEmail,
  isAllowedSyncTable,
  normalizeSyncTableName,
  sanitizeDatabaseForActor,
  sanitizeDatabasePayloadForSync,
  sanitizeStorageFilename,
  validateAndPrepareSyncForActor,
  validateDeletedRecordsForActor,
  validateStorageAttachmentPath,
} from '../_shared/sanitize.ts';
import { getEditionCommercialName } from '../_shared/licenseWorker.ts';
import { generateTemporaryPassword } from '../_shared/legacyScrypt.ts';

async function logUnauthorizedAttempt(
  supabaseAdmin: SupabaseClient,
  ctx: AuthenticatedClinicContext,
  action: string,
  details: string
): Promise<void> {
  try {
    await supabaseAdmin.from('clinic_audit_log').insert({
      id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      clinic_id: ctx.clinicId,
      event_type: 'UNAUTHORIZED_ACCESS_ATTEMPT',
      member_id: ctx.memberId,
      device_id: ctx.deviceId,
      details: `[${ctx.role}] @${ctx.username} -> ${action} : ${details}`.slice(0, 500),
    });
  } catch {
    // Non-fatal audit logging failure
  }
}

export interface ClinicApiHandlerDeps {
  createAdminClient: () => SupabaseClient;
  createPublicAuthClient: () => SupabaseClient;
}

function getSubPath(req: Request): string {
  const url = new URL(req.url);
  const full = url.pathname;
  const marker = '/clinic-api';
  const idx = full.indexOf(marker);
  const tail = idx !== -1 ? full.slice(idx + marker.length) : full;
  return tail.replace(/\/+$/, '') || '/';
}

const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
]);

function isAuthUserNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: number; code?: string; message?: string };
  if (e.status === 404 || e.code === 'user_not_found') return true;
  const msg = String(e.message || '');
  return /user\s*not\s*found|not\s*found|introuvable/i.test(msg);
}

async function updateMemberAuthAccountState(
  supabaseAdmin: SupabaseClient,
  authUserId: string,
  options: {
    password?: string;
    banUser?: boolean;
    unbanUser?: boolean;
  } = {}
): Promise<{ success: boolean; notFound?: boolean; error?: string }> {
  const updatePayload: {
    password?: string;
    ban_duration?: string;
  } = {};

  if (options.password) {
    updatePayload.password = options.password;
  }
  if (options.banUser) {
    updatePayload.ban_duration = '876000h';
  } else if (options.unbanUser) {
    updatePayload.ban_duration = 'none';
  }

  if (Object.keys(updatePayload).length === 0) {
    return { success: true };
  }

  const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(
    authUserId,
    updatePayload
  );

  if (updErr) {
    if (isAuthUserNotFoundError(updErr)) {
      return { success: true, notFound: true };
    }
    return {
      success: false,
      error:
        updErr.message ||
        'Impossible de mettre à jour le compte Auth de cet utilisateur.',
    };
  }

  return { success: true };
}

async function executeCanonicalUserDeletion(
  supabaseAdmin: SupabaseClient,
  ctx: AuthenticatedClinicContext,
  targetUserId: string
): Promise<Response> {
  if (ctx.clinicEdition === 'SINGLE_USER') {
    await logUnauthorizedAttempt(
      supabaseAdmin,
      ctx,
      '/users/delete',
      'EDITION_SINGLE_USER'
    );
    return jsonResponse(
      {
        success: false,
        code: 'EDITION_SINGLE_USER',
        error:
          "Cette licence MediFlow DZ SOLO (mono-utilisateur) n'autorise pas la gestion de comptes employés.",
      },
      403
    );
  }

  if (!hasPermission(ctx, 'users.delete')) {
    await logUnauthorizedAttempt(supabaseAdmin, ctx, '/users/delete', `target=${targetUserId}`);
    return jsonResponse({ success: false, error: 'Accès non autorisé.' }, 403);
  }

  const cleanTargetId = String(targetUserId || '').trim();
  if (!cleanTargetId) {
    return jsonResponse({ success: false, error: 'Identifiant utilisateur manquant.' }, 400);
  }

  const { data: beginRes, error: beginErr } = await supabaseAdmin.rpc(
    'begin_clinic_member_deletion_tx',
    {
      p_clinic_id: ctx.clinicId,
      p_actor_member_id: ctx.memberId,
      p_device_id: ctx.deviceId,
      p_target_member_id: cleanTargetId,
    }
  );

  if (beginErr) {
    return jsonResponse(
      { success: false, error: beginErr.message || 'Erreur lors de la suppression.' },
      500
    );
  }

  if (!beginRes?.success) {
    return jsonResponse(
      {
        success: false,
        error: beginRes?.error || 'Erreur lors de la suppression.',
      },
      Number(beginRes?.statusCode) || 400
    );
  }

  const authUserId = beginRes.authUserId ? String(beginRes.authUserId) : null;
  if (authUserId) {
    const sessRevoke = await updateMemberAuthAccountState(supabaseAdmin, authUserId, {
      banUser: true,
    });
    if (!sessRevoke.success && !sessRevoke.notFound) {
      const { error: recErr } = await supabaseAdmin.rpc('record_clinic_member_deletion_error_tx', {
        p_clinic_id: ctx.clinicId,
        p_actor_member_id: ctx.memberId,
        p_device_id: ctx.deviceId,
        p_target_member_id: cleanTargetId,
        p_error: sessRevoke.error || 'Échec de révocation de session Auth.',
      });
      return jsonResponse(
        {
          success: false,
          retryable: true,
          pendingDeletion: true,
          error:
            `Accès clinique révoqué, mais échec de révocation des sessions Auth (${sessRevoke.error}). Veuillez réessayer la suppression.` +
            (recErr ? ` [Journal: ${recErr.message}]` : ''),
        },
        500
      );
    }

    const { error: delAuthErr } = await supabaseAdmin.auth.admin.deleteUser(authUserId);
    if (delAuthErr) {
      let alreadyDeleted = false;
      if (isAuthUserNotFoundError(delAuthErr)) {
        const { data: verifyData, error: verifyErr } =
          await supabaseAdmin.auth.admin.getUserById(authUserId);
        if (!verifyData?.user && (!verifyErr || isAuthUserNotFoundError(verifyErr))) {
          alreadyDeleted = true;
        }
      }

      if (!alreadyDeleted) {
        const { error: recErr } = await supabaseAdmin.rpc(
          'record_clinic_member_deletion_error_tx',
          {
            p_clinic_id: ctx.clinicId,
            p_actor_member_id: ctx.memberId,
            p_device_id: ctx.deviceId,
            p_target_member_id: cleanTargetId,
            p_error: delAuthErr.message || 'Échec de suppression Supabase Auth.',
          }
        );
        return jsonResponse(
          {
            success: false,
            retryable: true,
            pendingDeletion: true,
            error:
              `Accès clinique révoqué, mais échec de suppression du compte Auth (${delAuthErr.message}). Veuillez relancer la suppression.` +
              (recErr ? ` [Journal: ${recErr.message}]` : ''),
          },
          500
        );
      }
    }
  }

  const { data: finRes, error: finErr } = await supabaseAdmin.rpc(
    'finalize_clinic_member_deletion_tx',
    {
      p_clinic_id: ctx.clinicId,
      p_actor_member_id: ctx.memberId,
      p_device_id: ctx.deviceId,
      p_target_member_id: cleanTargetId,
    }
  );

  if (finErr || !finRes?.success) {
    return jsonResponse(
      {
        success: false,
        retryable: true,
        pendingDeletion: true,
        error:
          finRes?.error ||
          finErr?.message ||
          'Compte Auth supprimé, mais erreur lors de la finalisation de suppression.',
      },
      Number(finRes?.statusCode) || 500
    );
  }

  return jsonResponse({
    success: true,
    version: beginRes.version,
    deletedRecord: { tableName: 'users', recordId: cleanTargetId },
  });
}

export function createClinicApiHandler(deps: ClinicApiHandlerDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') {
      return optionsResponse();
    }

    const subPath = getSubPath(req);
    const supabaseAdmin = deps.createAdminClient();
    const supabasePublic = deps.createPublicAuthClient();

    try {
      const body = req.method === 'GET' ? {} : await req.json().catch(() => ({}));
      const explicitToken =
        typeof body?.token === 'string' && body.token.trim() ? body.token.trim() : undefined;

      const auth = await resolveAuthenticatedContext(supabaseAdmin, req, explicitToken);

      if (!auth.valid || !auth.context) {
        return jsonResponse(
          {
            success: false,
            valid: false,
            isRevoked: Boolean(auth.isRevoked),
            mustChangePassword: Boolean(auth.mustChangePassword),
            error: auth.error || 'Session invalide ou expirée.',
          },
          auth.statusCode || 401
        );
      }

      const ctx = auth.context;

      // 1. Validate Session
      if (subPath === '/validate-session') {
        const editionName = getEditionCommercialName(ctx.clinicEdition);
        return jsonResponse({
          valid: true,
          edition: ctx.clinicEdition,
          editionName,
          session: {
            token: ctx.jwt,
            clinicId: ctx.clinicId,
            edition: ctx.clinicEdition,
            editionName,
            userId: ctx.memberId,
            username: ctx.username,
            role: ctx.role,
            permissions: ctx.permissions,
            effectivePermissions: ctx.effectivePermissions,
            isClinicOwner: ctx.isClinicOwner,
            displayName: ctx.displayName,
            deviceId: ctx.deviceId,
          },
        });
      }

      // 2. Logout
      if (subPath === '/logout' && req.method === 'POST') {
        const { data: revSessRes, error: revSessErr } = await supabaseAdmin.rpc(
          'revoke_clinic_member_session_tx',
          {
            p_clinic_id: ctx.clinicId,
            p_session_id: ctx.sessionId,
            p_auth_user_id: ctx.authUserId,
            p_member_id: ctx.memberId,
            p_device_id: ctx.deviceId,
          }
        );

        if (revSessErr || !revSessRes?.success) {
          return jsonResponse(
            {
              success: false,
              error:
                revSessRes?.error ||
                revSessErr?.message ||
                'Impossible de révoquer la session serveur.',
            },
            500
          );
        }

        const { error: signOutErr } = await supabaseAdmin.auth.admin.signOut(ctx.jwt, 'local');
        if (signOutErr) {
          return jsonResponse(
            {
              success: false,
              error: signOutErr.message || 'Impossible de révoquer le jeton Auth.',
            },
            500
          );
        }

        const { error: auditErr } = await supabaseAdmin.from('clinic_audit_log').insert({
          id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: ctx.clinicId,
          event_type: 'LOGOUT',
          member_id: ctx.memberId,
          device_id: ctx.deviceId,
          details: `Déconnexion de @${ctx.username}`,
        });
        if (auditErr) {
          return jsonResponse({ success: false, error: auditErr.message }, 500);
        }

        return jsonResponse({ success: true });
      }

      // 3. Get Clinic Data
      if (subPath === '/data' && req.method === 'GET') {
        const { data: dataRow, error: dataErr } = await supabaseAdmin
          .from('clinic_data')
          .select('database_data, version, updated_at')
          .eq('clinic_id', ctx.clinicId)
          .maybeSingle();

        if (dataErr) {
          return jsonResponse({ success: false, error: dataErr.message }, 503);
        }
        if (!dataRow) {
          return jsonResponse({ success: false, error: 'Données de clinique introuvables.' }, 404);
        }

        const { data: tombstones, error: tombErr } = await supabaseAdmin
          .from('clinic_deleted_records')
          .select('table_name, record_id, deleted_at')
          .eq('clinic_id', ctx.clinicId);

        if (tombErr) {
          return jsonResponse({ success: false, error: tombErr.message }, 503);
        }

        const safeDb =
          dataRow.database_data && typeof dataRow.database_data === 'object'
            ? sanitizeDatabaseForActor(dataRow.database_data as Record<string, unknown>, ctx)
            : dataRow.database_data;

        if (safeDb && typeof safeDb === 'object') {
          const safeRec = safeDb as Record<string, unknown>;
          if (!safeRec.settings || typeof safeRec.settings !== 'object') {
            safeRec.settings = {};
          }
          (safeRec.settings as Record<string, unknown>).edition = ctx.clinicEdition;
        }

        return jsonResponse({
          success: true,
          edition: ctx.clinicEdition,
          editionName: getEditionCommercialName(ctx.clinicEdition),
          data: safeDb,
          version: dataRow.version,
          updatedAt: dataRow.updated_at,
          deletedRecords: (tombstones || []).map(
            (t: { table_name: string; record_id: string; deleted_at: string }) => ({
              tableName: t.table_name,
              recordId: t.record_id,
              deletedAt: t.deleted_at,
            })
          ),
        });
      }

      // 4. Sync Clinic Data (OCC + Timestamp Merge + Validated Tombstones + RBAC)
      if (subPath === '/data/sync' && req.method === 'POST') {
        const rawIncoming = (body?.databaseData || body || {}) as Record<string, unknown>;
        if (!rawIncoming || typeof rawIncoming !== 'object') {
          return jsonResponse({ success: false, error: 'Format de base de données invalide.' }, 400);
        }

        const baseVersionRaw =
          body?.baseVersion ?? rawIncoming.baseVersion ?? rawIncoming._centralSyncBaseVersion;
        const baseVersion =
          baseVersionRaw !== undefined &&
          baseVersionRaw !== null &&
          Number.isInteger(Number(baseVersionRaw))
            ? Number(baseVersionRaw)
            : null;
        const strict = Boolean(body?.strictVersionCheck ?? rawIncoming.strictVersionCheck);
        const rawDeletedRecords =
          body?.deletedRecords !== undefined
            ? body.deletedRecords
            : rawIncoming.deletedRecords !== undefined
            ? rawIncoming.deletedRecords
            : [];

        const tombstoneValidation = validateDeletedRecordsForActor(ctx, rawDeletedRecords);
        if (!tombstoneValidation.valid) {
          if (tombstoneValidation.statusCode === 403) {
            await logUnauthorizedAttempt(
              supabaseAdmin,
              ctx,
              '/data/sync#deletedRecords',
              tombstoneValidation.error || 'Forbidden tombstone'
            );
          }
          return jsonResponse(
            { success: false, error: tombstoneValidation.error },
            tombstoneValidation.statusCode || 400
          );
        }

        if (tombstoneValidation.normalized.some((t) => t.tableName === 'users')) {
          return jsonResponse(
            {
              success: false,
              error:
                "La suppression de comptes employés doit passer exclusivement par /users/delete (cycle de vie dédié).",
            },
            400
          );
        }

        const { data: curRow, error: curErr } = await supabaseAdmin
          .from('clinic_data')
          .select('database_data')
          .eq('clinic_id', ctx.clinicId)
          .maybeSingle();

        if (curErr) {
          return jsonResponse({ success: false, error: curErr.message }, 503);
        }

        const candidateSanitized = sanitizeDatabasePayloadForSync(rawIncoming);
        const rbac = validateAndPrepareSyncForActor(
          ctx,
          (curRow?.database_data as Record<string, unknown>) || null,
          candidateSanitized
        );
        if (!rbac.allowed) {
          await logUnauthorizedAttempt(
            supabaseAdmin,
            ctx,
            '/data/sync',
            rbac.error || 'Forbidden sync write'
          );
          return jsonResponse({ success: false, error: rbac.error }, 403);
        }

        if (rbac.preparedDb.settings && typeof rbac.preparedDb.settings === 'object') {
          (rbac.preparedDb.settings as Record<string, unknown>).edition = ctx.clinicEdition;
        }

        const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc('sync_clinic_data_atomic', {
          p_clinic_id: ctx.clinicId,
          p_member_id: ctx.memberId,
          p_role: ctx.role,
          p_device_id: ctx.deviceId,
          p_base_version: baseVersion,
          p_strict: strict,
          p_incoming_db: rbac.preparedDb,
          p_deleted_records: tombstoneValidation.normalized,
        });

        if (rpcErr) {
          return jsonResponse({ success: false, error: rpcErr.message }, 500);
        }

        if (rpcRes?.conflict) {
          const safeConflict =
            rpcRes.data && typeof rpcRes.data === 'object'
              ? {
                  ...rpcRes,
                  edition: ctx.clinicEdition,
                  data: sanitizeDatabaseForActor(rpcRes.data, ctx),
                }
              : rpcRes;
          return jsonResponse(safeConflict, 409);
        }

        if (!rpcRes?.success) {
          return jsonResponse(rpcRes, Number(rpcRes?.statusCode) || 400);
        }

        const safeOut =
          rpcRes.data && typeof rpcRes.data === 'object'
            ? {
                ...rpcRes,
                edition: ctx.clinicEdition,
                editionName: getEditionCommercialName(ctx.clinicEdition),
                data: sanitizeDatabaseForActor(rpcRes.data, ctx),
              }
            : rpcRes;

        return jsonResponse(safeOut, 200);
      }

      // 5. Delete Record Permanently (Strict Table Allowlist + Permission RBAC + Atomic Purge)
      if (subPath === '/records/delete' && req.method === 'POST') {
        const canonicalTable = normalizeSyncTableName(String(body?.tableName || ''));
        const recordId = String(body?.recordId || '').trim();
        if (!canonicalTable || !recordId) {
          return jsonResponse(
            { success: false, error: "Table et identifiant d'enregistrement requis." },
            400
          );
        }

        if (!isAllowedSyncTable(canonicalTable)) {
          return jsonResponse(
            {
              success: false,
              error: `Table de synchronisation invalide ou non autorisée : ${canonicalTable}.`,
            },
            400
          );
        }

        const roleCheck = canActorDeleteTable(ctx, canonicalTable);
        if (!roleCheck.allowed) {
          await logUnauthorizedAttempt(
            supabaseAdmin,
            ctx,
            '/records/delete',
            `table=${canonicalTable}, id=${recordId}`
          );
          return jsonResponse({ success: false, error: roleCheck.error }, 403);
        }

        if (canonicalTable === 'users') {
          return jsonResponse(
            {
              success: false,
              error:
                "La suppression de comptes employés doit passer exclusivement par /users/delete (cycle de vie dédié).",
            },
            400
          );
        }

        const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc(
          'delete_clinic_record_atomic',
          {
            p_clinic_id: ctx.clinicId,
            p_member_id: ctx.memberId,
            p_device_id: ctx.deviceId,
            p_table_name: canonicalTable,
            p_record_id: recordId,
          }
        );

        if (rpcErr) {
          return jsonResponse({ success: false, error: rpcErr.message }, 500);
        }

        if (!rpcRes?.success) {
          return jsonResponse(
            {
              success: false,
              error: rpcRes?.error || 'Erreur lors de la suppression.',
            },
            Number(rpcRes?.statusCode) || 400
          );
        }

        return jsonResponse({
          success: true,
          version: rpcRes.version,
          deletedRecord: { tableName: canonicalTable, recordId },
        });
      }

      // 6. List Devices
      if (subPath === '/devices' && req.method === 'GET') {
        if (!hasPermission(ctx, 'devices.view')) {
          await logUnauthorizedAttempt(supabaseAdmin, ctx, '/devices', 'devices.view required');
          return jsonResponse({ success: false, error: 'Accès non autorisé.' }, 403);
        }

        const { data: rows, error } = await supabaseAdmin
          .from('clinic_devices')
          .select('*')
          .eq('clinic_id', ctx.clinicId)
          .order('last_activity_at', { ascending: false });

        if (error) {
          return jsonResponse({ success: false, error: error.message }, 500);
        }

        return jsonResponse({
          success: true,
          devices: (rows || []).map((r: Record<string, unknown>) => ({
            id: r.id,
            clinicId: r.clinic_id,
            deviceId: r.device_id,
            userId: r.member_id || null,
            lastUsername: r.last_username || null,
            lastUserDisplayName: r.last_user_display_name || null,
            deviceName: r.device_name,
            registeredAt: r.registered_at,
            lastActivityAt: r.last_activity_at,
            lastVerifiedAt: r.last_verified_at || null,
            status: r.status,
            createdAt: r.created_at,
          })),
        });
      }

      // 7. Revoke Device
      if (subPath === '/devices/revoke' && req.method === 'POST') {
        if (!hasPermission(ctx, 'devices.revoke')) {
          await logUnauthorizedAttempt(supabaseAdmin, ctx, '/devices/revoke', 'devices.revoke required');
          return jsonResponse(
            {
              success: false,
              error: "Accès non autorisé. Seul l'administrateur peut révoquer un appareil.",
            },
            403
          );
        }

        const targetDeviceId = String(body?.deviceId || '').trim();
        if (!targetDeviceId) {
          return jsonResponse({ success: false, error: "Identifiant d'appareil manquant." }, 400);
        }

        const nowIso = new Date().toISOString();
        const { error: revUpdErr } = await supabaseAdmin
          .from('clinic_devices')
          .update({ status: 'revoked', last_activity_at: nowIso })
          .eq('clinic_id', ctx.clinicId)
          .eq('device_id', targetDeviceId);

        if (revUpdErr) {
          return jsonResponse({ success: false, error: revUpdErr.message }, 500);
        }

        const { data: revDevSessRes, error: revDevSessErr } = await supabaseAdmin.rpc(
          'revoke_clinic_device_sessions_tx',
          {
            p_clinic_id: ctx.clinicId,
            p_device_id: targetDeviceId,
          }
        );

        if (revDevSessErr || !revDevSessRes?.success) {
          return jsonResponse(
            {
              success: false,
              error:
                revDevSessRes?.error ||
                revDevSessErr?.message ||
                "Impossible de révoquer les sessions associées à l'appareil.",
            },
            500
          );
        }

        const { error: auditErr } = await supabaseAdmin.from('clinic_audit_log').insert({
          id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: ctx.clinicId,
          event_type: 'DEVICE_REVOKED',
          member_id: ctx.memberId,
          device_id: ctx.deviceId,
          details: `Poste ${targetDeviceId} révoqué`,
        });

        if (auditErr) {
          return jsonResponse({ success: false, error: auditErr.message }, 500);
        }

        return jsonResponse({ success: true });
      }

      // 8. Create Employee/User Account (Atomic DB TX + Optional Permission Overrides)
      if (subPath === '/users/create' && req.method === 'POST') {
        if (ctx.clinicEdition === 'SINGLE_USER') {
          await logUnauthorizedAttempt(supabaseAdmin, ctx, '/users/create', 'EDITION_SINGLE_USER');
          return jsonResponse(
            {
              success: false,
              code: 'EDITION_SINGLE_USER',
              error:
                "Cette licence MediFlow DZ SOLO (mono-utilisateur) n'autorise pas la création de comptes employés.",
            },
            403
          );
        }
        if (!hasPermission(ctx, 'users.create')) {
          await logUnauthorizedAttempt(supabaseAdmin, ctx, '/users/create', 'users.create required');
          return jsonResponse(
            {
              success: false,
              error: "Accès non autorisé. Seul l'administrateur peut créer des utilisateurs.",
            },
            403
          );
        }

        const userPayload = body?.user || {};
        const password = String(body?.password || userPayload?.password || '');
        const cleanUsername = String(userPayload?.username || '').trim().toLowerCase();
        const displayName = String(
          userPayload?.displayName || userPayload?.fullName || cleanUsername
        ).trim();
        const targetRole = String(userPayload?.role || 'SECRETARY').toUpperCase();
        const customPermissions = parsePermissionsJson(userPayload?.permissions);

        if (!cleanUsername) {
          return jsonResponse({ success: false, error: "Nom d'utilisateur requis." }, 400);
        }
        if (!password || password.length < 10) {
          return jsonResponse(
            { success: false, error: 'Le mot de passe doit comporter au moins 10 caractères.' },
            400
          );
        }
        if (!(VALID_ROLES as readonly string[]).includes(targetRole)) {
          return jsonResponse({ success: false, error: 'Rôle utilisateur invalide.' }, 400);
        }

        const { data: existing, error: existingErr } = await supabaseAdmin
          .from('clinic_members')
          .select('id')
          .eq('clinic_id', ctx.clinicId)
          .ilike('username', cleanUsername)
          .maybeSingle();

        if (existingErr) {
          return jsonResponse({ success: false, error: existingErr.message }, 503);
        }

        if (existing) {
          return jsonResponse(
            { success: false, error: "Ce nom d'utilisateur existe déjà dans cette clinique." },
            409
          );
        }

        const newMemberId = `usr-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
        const internalEmail = generateInternalAuthEmail(ctx.clinicId, newMemberId);
        const reqPwdChange = Boolean(
          userPayload?.requiresPasswordChange || userPayload?.mustChangePassword
        );

        const { data: createdAuth, error: authErr } = await supabaseAdmin.auth.admin.createUser({
          email: internalEmail,
          password,
          email_confirm: true,
          user_metadata: {
            clinic_id: ctx.clinicId,
            member_id: newMemberId,
            username: cleanUsername,
            role: targetRole,
          },
        });

        if (authErr || !createdAuth?.user) {
          return jsonResponse(
            { success: false, error: authErr?.message || 'Erreur lors de la création Auth.' },
            500
          );
        }

        const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc('create_clinic_member_tx', {
          p_clinic_id: ctx.clinicId,
          p_actor_member_id: ctx.memberId,
          p_device_id: ctx.deviceId,
          p_new_member_id: newMemberId,
          p_auth_user_id: createdAuth.user.id,
          p_internal_auth_email: internalEmail,
          p_username: cleanUsername,
          p_display_name: displayName,
          p_role: targetRole,
          p_requires_password_change: reqPwdChange,
          ...(Object.keys(customPermissions).length > 0
            ? { p_permissions_json: customPermissions }
            : {}),
        });

        if (rpcErr || !rpcRes?.success) {
          const { error: cleanupErr } = await supabaseAdmin.auth.admin.deleteUser(
            createdAuth.user.id
          );
          const baseErr =
            rpcRes?.error || rpcErr?.message || "Erreur lors de la création de l'utilisateur.";
          if (cleanupErr) {
            return jsonResponse(
              {
                success: false,
                authCleanupFailed: true,
                error: `${baseErr} (Échec du nettoyage du compte Auth : ${cleanupErr.message})`,
              },
              500
            );
          }
          return jsonResponse(
            {
              success: false,
              conflict: Boolean(rpcRes?.conflict),
              error: baseErr,
            },
            Number(rpcRes?.statusCode) || (rpcErr ? 500 : 400)
          );
        }

        return jsonResponse({
          success: true,
          user: rpcRes.user,
          version: rpcRes.version,
        });
      }

      // 8b. Update Employee Role & Granular Permissions (Atomic DB TX + Session Invalidation)
      if (subPath === '/users/update-access' && req.method === 'POST') {
        if (ctx.clinicEdition === 'SINGLE_USER') {
          await logUnauthorizedAttempt(
            supabaseAdmin,
            ctx,
            '/users/update-access',
            'EDITION_SINGLE_USER'
          );
          return jsonResponse(
            {
              success: false,
              code: 'EDITION_SINGLE_USER',
              error:
                "Cette licence MediFlow DZ SOLO (mono-utilisateur) n'autorise pas la gestion des rôles ou permissions employés.",
            },
            403
          );
        }
        const targetUserId = String(body?.userId || '').trim();
        const hasRoleUpdate = body?.role !== undefined && body?.role !== null;
        const hasPermsUpdate = body?.permissions !== undefined && body?.permissions !== null;

        if (!targetUserId) {
          return jsonResponse({ success: false, error: 'Identifiant utilisateur manquant.' }, 400);
        }
        if (!hasRoleUpdate && !hasPermsUpdate) {
          return jsonResponse(
            { success: false, error: 'Aucune modification de rôle ou de permissions fournie.' },
            400
          );
        }

        if (hasRoleUpdate && !hasPermission(ctx, 'users.change_role')) {
          await logUnauthorizedAttempt(
            supabaseAdmin,
            ctx,
            '/users/update-access',
            'users.change_role required'
          );
          return jsonResponse(
            { success: false, error: "Accès non autorisé. Permission users.change_role requise." },
            403
          );
        }
        if (hasPermsUpdate && !hasPermission(ctx, 'users.manage_permissions')) {
          await logUnauthorizedAttempt(
            supabaseAdmin,
            ctx,
            '/users/update-access',
            'users.manage_permissions required'
          );
          return jsonResponse(
            {
              success: false,
              error: "Accès non autorisé. Permission users.manage_permissions requise.",
            },
            403
          );
        }

        const nextRole = hasRoleUpdate ? String(body.role || '').trim().toUpperCase() : null;
        if (nextRole && !(VALID_ROLES as readonly string[]).includes(nextRole)) {
          return jsonResponse({ success: false, error: 'Rôle utilisateur invalide.' }, 400);
        }
        const nextPermissions = hasPermsUpdate ? parsePermissionsJson(body.permissions) : null;

        const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc(
          'update_clinic_member_access_tx',
          {
            p_clinic_id: ctx.clinicId,
            p_actor_member_id: ctx.memberId,
            p_device_id: ctx.deviceId,
            p_target_member_id: targetUserId,
            p_role: nextRole,
            p_permissions_json: nextPermissions,
          }
        );

        if (rpcErr) {
          return jsonResponse({ success: false, error: rpcErr.message }, 500);
        }
        if (!rpcRes?.success) {
          return jsonResponse(
            {
              success: false,
              error: rpcRes?.error || 'Impossible de mettre à jour les droits d’accès.',
            },
            Number(rpcRes?.statusCode) || 400
          );
        }

        if (rpcRes.roleChanged && rpcRes.authUserId) {
          try {
            await supabaseAdmin.auth.admin.updateUserById(String(rpcRes.authUserId), {
              user_metadata: {
                clinic_id: ctx.clinicId,
                member_id: targetUserId,
                username: rpcRes.username,
                role: rpcRes.role,
              },
            });
          } catch {
            // Non-blocking: authoritative role lives in clinic_members
          }
        }

        return jsonResponse({
          success: true,
          user: rpcRes.user,
          role: rpcRes.role,
          permissions: rpcRes.permissions,
          version: rpcRes.version,
        });
      }

      // 9. Toggle User Active Status
      if (subPath === '/users/toggle-active' && req.method === 'POST') {
        if (ctx.clinicEdition === 'SINGLE_USER') {
          await logUnauthorizedAttempt(
            supabaseAdmin,
            ctx,
            '/users/toggle-active',
            'EDITION_SINGLE_USER'
          );
          return jsonResponse(
            {
              success: false,
              code: 'EDITION_SINGLE_USER',
              error:
                "Cette licence MediFlow DZ SOLO (mono-utilisateur) n'autorise pas la gestion des comptes employés.",
            },
            403
          );
        }
        if (!hasPermission(ctx, 'users.toggle_active')) {
          await logUnauthorizedAttempt(
            supabaseAdmin,
            ctx,
            '/users/toggle-active',
            'users.toggle_active required'
          );
          return jsonResponse({ success: false, error: 'Accès non autorisé.' }, 403);
        }

        const targetUserId = String(body?.userId || '').trim();
        const isActive = Boolean(body?.isActive);
        if (!targetUserId) {
          return jsonResponse({ success: false, error: 'Identifiant utilisateur manquant.' }, 400);
        }

        const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc(
          'toggle_clinic_member_active_tx',
          {
            p_clinic_id: ctx.clinicId,
            p_actor_member_id: ctx.memberId,
            p_device_id: ctx.deviceId,
            p_target_member_id: targetUserId,
            p_is_active: isActive,
          }
        );

        if (rpcErr) {
          return jsonResponse({ success: false, error: rpcErr.message }, 500);
        }

        if (!rpcRes?.success) {
          return jsonResponse(
            { success: false, error: rpcRes?.error || 'Impossible de modifier ce statut.' },
            Number(rpcRes?.statusCode) || 400
          );
        }

        const targetAuthUserId = rpcRes.authUserId ? String(rpcRes.authUserId) : null;
        if (!isActive && targetAuthUserId) {
          const revokeRes = await updateMemberAuthAccountState(supabaseAdmin, targetAuthUserId, {
            banUser: true,
          });
          if (!revokeRes.success && !revokeRes.notFound) {
            return jsonResponse(
              {
                success: false,
                sessionRevocationFailed: true,
                error: `Compte désactivé en base, mais échec de révocation des sessions actives (${revokeRes.error}).`,
              },
              500
            );
          }
        } else if (isActive && rpcRes.previousIsActive === false && targetAuthUserId) {
          const clearOldRes = await updateMemberAuthAccountState(supabaseAdmin, targetAuthUserId, {
            unbanUser: true,
          });
          if (!clearOldRes.success && !clearOldRes.notFound) {
            return jsonResponse(
              {
                success: false,
                sessionRevocationFailed: true,
                error: `Compte réactivé, mais échec de mise à jour du compte Auth (${clearOldRes.error}).`,
              },
              500
            );
          }
        }

        return jsonResponse({ success: true, version: rpcRes.version });
      }

      // 10. Delete User Account (Atomic Lock + Retryable Auth Cleanup)
      if (subPath === '/users/delete' && req.method === 'POST') {
        const targetUserId = String(body?.userId || '').trim();
        return executeCanonicalUserDeletion(supabaseAdmin, ctx, targetUserId);
      }

      // 11. Change Password
      if (subPath === '/users/change-password' && req.method === 'POST') {
        const targetUserId = String(body?.userId || ctx.memberId).trim();
        const effectiveCurrentPassword = body?.currentPassword || body?.oldPassword || null;
        const newPassword = String(body?.newPassword || '');

        if (!newPassword || newPassword.length < 10) {
          return jsonResponse(
            { success: false, error: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' },
            400
          );
        }
        if (ctx.clinicEdition === 'SINGLE_USER' && targetUserId !== ctx.memberId) {
          return jsonResponse(
            {
              success: false,
              code: 'EDITION_SINGLE_USER',
              error:
                "Cette licence MediFlow DZ SOLO (mono-utilisateur) n'autorise que la modification du compte propriétaire.",
            },
            403
          );
        }
        if (targetUserId !== ctx.memberId && ctx.role !== 'ADMIN') {
          return jsonResponse({ success: false, error: 'Accès non autorisé.' }, 403);
        }

        const { data: target, error: targetErr } = await supabaseAdmin
          .from('clinic_members')
          .select('*')
          .eq('clinic_id', ctx.clinicId)
          .eq('id', targetUserId)
          .maybeSingle();

        if (targetErr) {
          return jsonResponse({ success: false, error: targetErr.message }, 503);
        }

        if (!target || target.pending_deletion) {
          return jsonResponse({ success: false, error: 'Utilisateur introuvable.' }, 404);
        }

        if (targetUserId === ctx.memberId || effectiveCurrentPassword) {
          if (!effectiveCurrentPassword || !target.internal_auth_email) {
            return jsonResponse({ success: false, error: 'Mot de passe actuel incorrect.' }, 401);
          }
          const chk = await supabasePublic.auth.signInWithPassword({
            email: target.internal_auth_email,
            password: String(effectiveCurrentPassword),
          });
          if (chk.error || !chk.data?.session) {
            return jsonResponse({ success: false, error: 'Mot de passe actuel incorrect.' }, 401);
          }
        }

        let linkedAuthUserId: string | null = null;
        let linkedInternalEmail: string | null = null;

        const preserveCurrentSession =
          targetUserId === ctx.memberId && ctx.sessionId ? ctx.sessionId : null;

        if (target.auth_user_id) {
          const updRes = await updateMemberAuthAccountState(
            supabaseAdmin,
            String(target.auth_user_id),
            {
              password: newPassword,
            }
          );
          if (!updRes.success) {
            return jsonResponse(
              {
                success: false,
                error: updRes.error || 'Erreur lors de la mise à jour du mot de passe Auth.',
              },
              500
            );
          }
        } else {
          const email = generateInternalAuthEmail(ctx.clinicId, target.id);
          const { data: created, error: crErr } = await supabaseAdmin.auth.admin.createUser({
            email,
            password: newPassword,
            email_confirm: true,
            user_metadata: {
              clinic_id: ctx.clinicId,
              member_id: target.id,
              username: target.username,
              role: target.role,
            },
          });
          if (crErr || !created?.user) {
            return jsonResponse({ success: false, error: crErr?.message || 'Erreur Auth.' }, 500);
          }
          linkedAuthUserId = created.user.id;
          linkedInternalEmail = email;
        }

        const { data: pwdTxRes, error: pwdTxErr } = await supabaseAdmin.rpc(
          'update_clinic_member_password_state_tx',
          {
            p_clinic_id: ctx.clinicId,
            p_actor_member_id: ctx.memberId,
            p_device_id: ctx.deviceId,
            p_target_member_id: target.id,
            p_requires_password_change: false,
            p_auth_user_id: linkedAuthUserId,
            p_internal_auth_email: linkedInternalEmail,
            p_audit_event: 'PASSWORD_CHANGED',
            p_audit_details: `Mot de passe modifié pour @${target.username}`,
            p_mark_sessions_revoked: targetUserId !== ctx.memberId,
            p_preserve_session_id: preserveCurrentSession,
          }
        );

        if (pwdTxErr || !pwdTxRes?.success) {
          return jsonResponse(
            {
              success: false,
              error:
                pwdTxRes?.error ||
                pwdTxErr?.message ||
                'Erreur lors de la mise à jour du statut de mot de passe.',
            },
            Number(pwdTxRes?.statusCode) || 500
          );
        }

        return jsonResponse({ success: true, message: 'Mot de passe mis à jour avec succès.' });
      }

      // 12. Admin Reset Employee Password (verifies Admin password & revokes active sessions)
      if (subPath === '/users/admin-reset-password' && req.method === 'POST') {
        if (ctx.clinicEdition === 'SINGLE_USER') {
          await logUnauthorizedAttempt(
            supabaseAdmin,
            ctx,
            '/users/admin-reset-password',
            'EDITION_SINGLE_USER'
          );
          return jsonResponse(
            {
              success: false,
              code: 'EDITION_SINGLE_USER',
              error:
                "Cette licence MediFlow DZ SOLO (mono-utilisateur) n'autorise pas la gestion des mots de passe employés.",
            },
            403
          );
        }
        if (!hasPermission(ctx, 'users.reset_password')) {
          await logUnauthorizedAttempt(
            supabaseAdmin,
            ctx,
            '/users/admin-reset-password',
            'users.reset_password required'
          );
          return jsonResponse({ success: false, error: 'Accès non autorisé.' }, 403);
        }

        const employeeUserId = String(body?.employeeUserId || body?.userId || '').trim();
        const adminPassword = String(body?.adminPassword || '');
        if (!adminPassword) {
          return jsonResponse(
            {
              success: false,
              error:
                'Le mot de passe administrateur est requis pour confirmer la réinitialisation.',
            },
            400
          );
        }
        if (!employeeUserId) {
          return jsonResponse({ success: false, error: 'Identifiant employé requis.' }, 400);
        }

        const { data: adminMember, error: adminErr } = await supabaseAdmin
          .from('clinic_members')
          .select('internal_auth_email')
          .eq('clinic_id', ctx.clinicId)
          .eq('id', ctx.memberId)
          .single();

        if (adminErr) {
          return jsonResponse({ success: false, error: adminErr.message }, 503);
        }

        if (!adminMember?.internal_auth_email) {
          return jsonResponse({ success: false, error: 'Compte administrateur invalide.' }, 403);
        }

        const adminVerify = await supabasePublic.auth.signInWithPassword({
          email: adminMember.internal_auth_email,
          password: adminPassword,
        });
        if (adminVerify.error || !adminVerify.data?.session) {
          return jsonResponse(
            { success: false, error: 'Mot de passe administrateur incorrect.' },
            401
          );
        }

        const { data: target, error: targetErr } = await supabaseAdmin
          .from('clinic_members')
          .select('*')
          .eq('clinic_id', ctx.clinicId)
          .eq('id', employeeUserId)
          .maybeSingle();

        if (targetErr) {
          return jsonResponse({ success: false, error: targetErr.message }, 503);
        }

        if (!target || target.pending_deletion) {
          return jsonResponse(
            { success: false, error: 'Employé introuvable dans cette clinique.' },
            404
          );
        }

        const tempPassword = generateTemporaryPassword();
        let linkedAuthUserId: string | null = null;
        let linkedInternalEmail: string | null = null;

        if (target.auth_user_id) {
          const resetRes = await updateMemberAuthAccountState(
            supabaseAdmin,
            String(target.auth_user_id),
            {
              password: tempPassword,
            }
          );
          if (!resetRes.success) {
            return jsonResponse(
              {
                success: false,
                sessionRevocationFailed: true,
                error:
                  resetRes.error ||
                  'Impossible de réinitialiser le mot de passe et révoquer les sessions.',
              },
              500
            );
          }
        } else {
          const email = generateInternalAuthEmail(ctx.clinicId, target.id);
          const { data: created, error: crErr } = await supabaseAdmin.auth.admin.createUser({
            email,
            password: tempPassword,
            email_confirm: true,
            user_metadata: {
              clinic_id: ctx.clinicId,
              member_id: target.id,
              username: target.username,
              role: target.role,
            },
          });
          if (crErr || !created?.user) {
            return jsonResponse({ success: false, error: crErr?.message || 'Erreur Auth.' }, 500);
          }
          linkedAuthUserId = created.user.id;
          linkedInternalEmail = email;
        }

        const { data: pwdTxRes, error: pwdTxErr } = await supabaseAdmin.rpc(
          'update_clinic_member_password_state_tx',
          {
            p_clinic_id: ctx.clinicId,
            p_actor_member_id: ctx.memberId,
            p_device_id: ctx.deviceId,
            p_target_member_id: target.id,
            p_requires_password_change: true,
            p_auth_user_id: linkedAuthUserId,
            p_internal_auth_email: linkedInternalEmail,
            p_audit_event: 'EMPLOYEE_PASSWORD_RESET',
            p_audit_details: `Mot de passe temporaire généré pour @${target.username}`,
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
                'Mot de passe Auth réinitialisé, mais erreur lors de la mise à jour en base.',
            },
            Number(pwdTxRes?.statusCode) || 500
          );
        }

        return jsonResponse({
          success: true,
          temporaryPassword: tempPassword,
          employeeUsername: target.username,
          message: 'Mot de passe temporaire généré avec succès.',
        });
      }

      // 13. Security Audit Logs
      if (subPath === '/audit-logs' && req.method === 'GET') {
        if (!hasPermission(ctx, 'audit.view')) {
          await logUnauthorizedAttempt(supabaseAdmin, ctx, '/audit-logs', 'audit.view required');
          return jsonResponse({ success: false, error: 'Accès non autorisé.' }, 403);
        }
        const { data: logs, error } = await supabaseAdmin
          .from('clinic_audit_log')
          .select('*')
          .eq('clinic_id', ctx.clinicId)
          .order('created_at', { ascending: false })
          .limit(100);
        if (error) {
          return jsonResponse({ success: false, error: error.message }, 500);
        }
        return jsonResponse({ success: true, logs: logs || [] });
      }

      // 14. Private Storage Signed Upload URL (clinic-scoped path enforced)
      if (subPath === '/attachments/sign-upload' && req.method === 'POST') {
        if (!hasPermission(ctx, 'medical_attachments.upload')) {
          await logUnauthorizedAttempt(
            supabaseAdmin,
            ctx,
            '/attachments/sign-upload',
            'medical_attachments.upload required'
          );
          return jsonResponse(
            {
              success: false,
              error: "Accès refusé : Vous n'avez pas la permission d'importer des pièces jointes médicales.",
            },
            403
          );
        }
        const patientId = sanitizeStorageFilename(String(body?.patientId || 'general'));
        const attachmentId = sanitizeStorageFilename(
          String(body?.attachmentId || `att-${Date.now()}`)
        );
        const safeFilename = sanitizeStorageFilename(String(body?.fileName || 'document.bin'));
        const mimeType = String(body?.mimeType || '').toLowerCase();

        if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(mimeType)) {
          return jsonResponse(
            {
              success: false,
              error: 'Type de fichier médical non autorisé (PNG, JPEG, WEBP, PDF uniquement).',
            },
            400
          );
        }

        const storagePath = `${ctx.clinicId}/${patientId}/${attachmentId}/${safeFilename}`;
        const { data: signed, error } = await supabaseAdmin.storage
          .from('clinic-attachments')
          .createSignedUploadUrl(storagePath);

        if (error || !signed) {
          return jsonResponse(
            { success: false, error: error?.message || 'Impossible de préparer le téléversement.' },
            500
          );
        }

        return jsonResponse({
          success: true,
          bucket: 'clinic-attachments',
          storagePath,
          signedUrl: signed.signedUrl,
          token: signed.token,
        });
      }

      // 15. Private Storage Signed Download URL (strict canonical path + clinic prefix check)
      if (subPath === '/attachments/sign-download' && req.method === 'POST') {
        if (!hasPermission(ctx, 'medical_attachments.view')) {
          await logUnauthorizedAttempt(
            supabaseAdmin,
            ctx,
            '/attachments/sign-download',
            'medical_attachments.view required'
          );
          return jsonResponse(
            {
              success: false,
              error: "Accès refusé : Vous n'avez pas la permission de consulter les pièces jointes médicales.",
            },
            403
          );
        }
        const storagePath = String(body?.storagePath || '').trim();
        const pathCheck = validateStorageAttachmentPath(storagePath, ctx.clinicId);
        if (!pathCheck.valid) {
          return jsonResponse(
            { success: false, error: pathCheck.error || 'Chemin de fichier médical non autorisé.' },
            403
          );
        }

        const { data: signed, error } = await supabaseAdmin.storage
          .from('clinic-attachments')
          .createSignedUrl(storagePath, 300);

        if (error || !signed) {
          return jsonResponse(
            {
              success: false,
              error: error?.message || 'Impossible de générer le lien sécurisé.',
            },
            404
          );
        }

        return jsonResponse({
          success: true,
          signedUrl: signed.signedUrl,
          expiresIn: 300,
        });
      }

      // 16. Delete Storage Object (permission check + strict canonical path + verified clinic attachment record)
      if (subPath === '/attachments/delete' && req.method === 'POST') {
        if (!hasPermission(ctx, 'medical_attachments.delete')) {
          await logUnauthorizedAttempt(
            supabaseAdmin,
            ctx,
            '/attachments/delete',
            'medical_attachments.delete required'
          );
          return jsonResponse(
            {
              success: false,
              error:
                "Accès refusé : Vous n'avez pas l'autorisation de supprimer des pièces jointes médicales.",
            },
            403
          );
        }

        const storagePath = String(body?.storagePath || '').trim();
        const pathCheck = validateStorageAttachmentPath(storagePath, ctx.clinicId);
        if (!pathCheck.valid) {
          return jsonResponse(
            { success: false, error: pathCheck.error || 'Chemin de fichier médical non autorisé.' },
            403
          );
        }

        const { data: clinicDataRow, error: clinicDataErr } = await supabaseAdmin
          .from('clinic_data')
          .select('database_data')
          .eq('clinic_id', ctx.clinicId)
          .maybeSingle();

        if (clinicDataErr) {
          return jsonResponse({ success: false, error: clinicDataErr.message }, 503);
        }
        if (!clinicDataRow) {
          return jsonResponse({ success: false, error: 'Données de clinique introuvables.' }, 404);
        }

        const attachments = Array.isArray(clinicDataRow.database_data?.medicalAttachments)
          ? (clinicDataRow.database_data.medicalAttachments as Array<Record<string, unknown>>)
          : [];
        const ownsAttachment = attachments.some(
          (att) => att && typeof att === 'object' && att.storagePath === storagePath
        );

        if (!ownsAttachment) {
          return jsonResponse(
            {
              success: false,
              error: 'Pièce jointe médicale introuvable ou non rattachée à cette clinique.',
            },
            404
          );
        }

        const { error } = await supabaseAdmin.storage
          .from('clinic-attachments')
          .remove([storagePath]);

        if (error) {
          return jsonResponse({ success: false, error: error.message }, 500);
        }

        const { error: auditErr } = await supabaseAdmin.from('clinic_audit_log').insert({
          id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: ctx.clinicId,
          event_type: 'ATTACHMENT_DELETED',
          member_id: ctx.memberId,
          device_id: ctx.deviceId,
          details: `Pièce jointe supprimée: ${storagePath}`,
        });

        if (auditErr) {
          return jsonResponse({ success: false, error: auditErr.message }, 500);
        }

        return jsonResponse({ success: true });
      }

      return jsonResponse({ success: false, error: `Route protégée inconnue: ${subPath}` }, 404);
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
