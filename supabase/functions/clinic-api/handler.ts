import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { jsonResponse, optionsResponse } from '../_shared/cors.ts';
import { resolveAuthenticatedContext } from '../_shared/authContext.ts';
import {
  canRoleDeleteTable,
  generateInternalAuthEmail,
  isAllowedSyncTable,
  normalizeSyncTableName,
  sanitizeDatabasePayloadForSync,
  sanitizeStorageFilename,
  validateDeletedRecordsForRole,
  validateStorageAttachmentPath,
  validateSyncRbac,
} from '../_shared/sanitize.ts';
import { generateTemporaryPassword } from '../_shared/legacyScrypt.ts';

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

async function checkUserDeletionAllowed(
  supabaseAdmin: SupabaseClient,
  clinicId: string,
  targetUserId: string
): Promise<{
  allowed: boolean;
  statusCode?: number;
  error?: string;
  target?: Record<string, unknown> | null;
}> {
  const { data: target } = await supabaseAdmin
    .from('clinic_members')
    .select('*')
    .eq('clinic_id', clinicId)
    .eq('id', targetUserId)
    .maybeSingle();

  const { data: clinic } = await supabaseAdmin
    .from('clinics')
    .select('owner_admin_user_id')
    .eq('id', clinicId)
    .single();

  if (clinic && clinic.owner_admin_user_id === targetUserId) {
    return {
      allowed: false,
      statusCode: 400,
      error: 'Impossible de supprimer le propriétaire principal de la clinique.',
      target,
    };
  }

  if (target && target.role === 'ADMIN') {
    const { count } = await supabaseAdmin
      .from('clinic_members')
      .select('id', { count: 'exact', head: true })
      .eq('clinic_id', clinicId)
      .eq('role', 'ADMIN')
      .eq('is_active', true);

    if ((count || 0) <= 1) {
      return {
        allowed: false,
        statusCode: 400,
        error: 'Impossible de supprimer le dernier administrateur actif de la clinique.',
        target,
      };
    }
  }

  return { allowed: true, target };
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
        return jsonResponse({
          valid: true,
          session: {
            token: ctx.jwt,
            clinicId: ctx.clinicId,
            userId: ctx.memberId,
            username: ctx.username,
            role: ctx.role,
            displayName: ctx.displayName,
            deviceId: ctx.deviceId,
          },
        });
      }

      // 2. Logout
      if (subPath === '/logout' && req.method === 'POST') {
        if (ctx.sessionId && typeof supabaseAdmin.auth.admin.getUserById === 'function') {
          try {
            const { data: userLookup } = await supabaseAdmin.auth.admin.getUserById(ctx.authUserId);
            const meta = (userLookup?.user?.user_metadata || {}) as Record<string, unknown>;
            if (meta.session_devices && typeof meta.session_devices === 'object') {
              const nextMap = { ...(meta.session_devices as Record<string, unknown>) };
              delete nextMap[ctx.sessionId];
              await supabaseAdmin.auth.admin.updateUserById(ctx.authUserId, {
                user_metadata: { ...meta, session_devices: nextMap },
              });
            }
          } catch {
            // Non-fatal cleanup
          }
        }

        await supabaseAdmin.from('clinic_audit_log').insert({
          id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: ctx.clinicId,
          event_type: 'LOGOUT',
          member_id: ctx.memberId,
          device_id: ctx.deviceId,
          details: `Déconnexion de @${ctx.username}`,
        });
        await supabaseAdmin.auth.admin.signOut(ctx.jwt).catch(() => {});
        return jsonResponse({ success: true });
      }

      // 3. Get Clinic Data
      if (subPath === '/data' && req.method === 'GET') {
        const { data: dataRow, error: dataErr } = await supabaseAdmin
          .from('clinic_data')
          .select('database_data, version, updated_at')
          .eq('clinic_id', ctx.clinicId)
          .maybeSingle();

        if (dataErr || !dataRow) {
          return jsonResponse({ success: false, error: 'Données de clinique introuvables.' }, 404);
        }

        const { data: tombstones } = await supabaseAdmin
          .from('clinic_deleted_records')
          .select('table_name, record_id, deleted_at')
          .eq('clinic_id', ctx.clinicId);

        return jsonResponse({
          success: true,
          data: dataRow.database_data,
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

        const tombstoneValidation = validateDeletedRecordsForRole(ctx.role, rawDeletedRecords);
        if (!tombstoneValidation.valid) {
          return jsonResponse(
            { success: false, error: tombstoneValidation.error },
            tombstoneValidation.statusCode || 400
          );
        }

        for (const del of tombstoneValidation.normalized) {
          if (del.tableName === 'users') {
            const guard = await checkUserDeletionAllowed(supabaseAdmin, ctx.clinicId, del.recordId);
            if (!guard.allowed) {
              return jsonResponse(
                { success: false, error: guard.error },
                guard.statusCode || 400
              );
            }
          }
        }

        const { data: curRow } = await supabaseAdmin
          .from('clinic_data')
          .select('database_data')
          .eq('clinic_id', ctx.clinicId)
          .maybeSingle();

        const candidateSanitized = sanitizeDatabasePayloadForSync(rawIncoming);
        const rbac = validateSyncRbac(
          ctx.role,
          (curRow?.database_data as Record<string, unknown>) || null,
          candidateSanitized
        );
        if (!rbac.allowed) {
          return jsonResponse({ success: false, error: rbac.error }, 403);
        }

        const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc('sync_clinic_data_atomic', {
          p_clinic_id: ctx.clinicId,
          p_member_id: ctx.memberId,
          p_role: ctx.role,
          p_device_id: ctx.deviceId,
          p_base_version: baseVersion,
          p_strict: strict,
          p_incoming_db: candidateSanitized,
          p_deleted_records: tombstoneValidation.normalized,
        });

        if (rpcErr) {
          return jsonResponse({ success: false, error: rpcErr.message }, 500);
        }

        if (rpcRes?.conflict) {
          return jsonResponse(rpcRes, 409);
        }

        if (!rpcRes?.success) {
          return jsonResponse(rpcRes, 400);
        }

        return jsonResponse(rpcRes, 200);
      }

      // 5. Delete Record Permanently (Strict Table Allowlist + Role RBAC + Atomic Purge)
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

        const roleCheck = canRoleDeleteTable(ctx.role, canonicalTable);
        if (!roleCheck.allowed) {
          return jsonResponse({ success: false, error: roleCheck.error }, 403);
        }

        let targetUserForCleanup: Record<string, unknown> | null = null;
        if (canonicalTable === 'users') {
          const guard = await checkUserDeletionAllowed(supabaseAdmin, ctx.clinicId, recordId);
          if (!guard.allowed) {
            return jsonResponse({ success: false, error: guard.error }, guard.statusCode || 400);
          }
          targetUserForCleanup = guard.target || null;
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

        if (rpcErr || !rpcRes?.success) {
          return jsonResponse(
            {
              success: false,
              error: rpcRes?.error || rpcErr?.message || 'Erreur lors de la suppression.',
            },
            400
          );
        }

        if (canonicalTable === 'users' && targetUserForCleanup) {
          await supabaseAdmin
            .from('clinic_members')
            .delete()
            .eq('clinic_id', ctx.clinicId)
            .eq('id', recordId);

          if (targetUserForCleanup.auth_user_id) {
            await supabaseAdmin.auth.admin
              .deleteUser(String(targetUserForCleanup.auth_user_id))
              .catch(() => {});
          }
        }

        return jsonResponse({
          success: true,
          version: rpcRes.version,
          deletedRecord: { tableName: canonicalTable, recordId },
        });
      }

      // 6. List Devices (ADMIN only)
      if (subPath === '/devices' && req.method === 'GET') {
        if (ctx.role !== 'ADMIN') {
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

      // 7. Revoke Device (ADMIN only)
      if (subPath === '/devices/revoke' && req.method === 'POST') {
        if (ctx.role !== 'ADMIN') {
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

        const { data: revokedDevRow } = await supabaseAdmin
          .from('clinic_devices')
          .select('member_id')
          .eq('clinic_id', ctx.clinicId)
          .eq('device_id', targetDeviceId)
          .maybeSingle();

        const nowIso = new Date().toISOString();
        await supabaseAdmin
          .from('clinic_devices')
          .update({ status: 'revoked', last_activity_at: nowIso })
          .eq('clinic_id', ctx.clinicId)
          .eq('device_id', targetDeviceId);

        if (revokedDevRow?.member_id && typeof supabaseAdmin.auth.admin.getUserById === 'function') {
          try {
            const { data: memberRow } = await supabaseAdmin
              .from('clinic_members')
              .select('auth_user_id')
              .eq('clinic_id', ctx.clinicId)
              .eq('id', revokedDevRow.member_id)
              .maybeSingle();

            if (memberRow?.auth_user_id) {
              const { data: authLookup } = await supabaseAdmin.auth.admin.getUserById(
                memberRow.auth_user_id
              );
              const meta = (authLookup?.user?.user_metadata || {}) as Record<string, unknown>;
              if (meta.session_devices && typeof meta.session_devices === 'object') {
                const nextMap: Record<string, unknown> = {};
                for (const [sid, dev] of Object.entries(
                  meta.session_devices as Record<string, unknown>
                )) {
                  if (dev !== targetDeviceId) {
                    nextMap[sid] = dev;
                  }
                }
                await supabaseAdmin.auth.admin.updateUserById(memberRow.auth_user_id, {
                  user_metadata: { ...meta, session_devices: nextMap },
                });
              }
            }
          } catch {
            // Non-fatal metadata cleanup
          }
        }

        await supabaseAdmin.from('clinic_audit_log').insert({
          id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: ctx.clinicId,
          event_type: 'DEVICE_REVOKED',
          member_id: ctx.memberId,
          device_id: ctx.deviceId,
          details: `Poste ${targetDeviceId} révoqué`,
        });

        return jsonResponse({ success: true });
      }

      // 8. Create Employee/User Account (ADMIN only)
      if (subPath === '/users/create' && req.method === 'POST') {
        if (ctx.role !== 'ADMIN') {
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

        if (!cleanUsername) {
          return jsonResponse({ success: false, error: "Nom d'utilisateur requis." }, 400);
        }
        if (!password || password.length < 10) {
          return jsonResponse(
            { success: false, error: 'Le mot de passe doit comporter au moins 10 caractères.' },
            400
          );
        }
        if (!['ADMIN', 'DOCTOR', 'SECRETARY'].includes(targetRole)) {
          return jsonResponse({ success: false, error: 'Rôle utilisateur invalide.' }, 400);
        }

        const { data: existing } = await supabaseAdmin
          .from('clinic_members')
          .select('id')
          .eq('clinic_id', ctx.clinicId)
          .ilike('username', cleanUsername)
          .maybeSingle();

        if (existing) {
          return jsonResponse(
            { success: false, error: "Ce nom d'utilisateur existe déjà dans cette clinique." },
            409
          );
        }

        const nowIso = new Date().toISOString();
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

        const userObj = {
          id: newMemberId,
          username: cleanUsername,
          displayName,
          role: targetRole,
          isActive: true,
          mustChangePassword: reqPwdChange,
          createdAt: nowIso,
        };

        const { error: memErr } = await supabaseAdmin.from('clinic_members').insert({
          id: newMemberId,
          clinic_id: ctx.clinicId,
          auth_user_id: createdAuth.user.id,
          internal_auth_email: internalEmail,
          username: cleanUsername,
          display_name: displayName,
          role: targetRole,
          is_active: true,
          requires_password_change: reqPwdChange,
          password_migrated_at: nowIso,
          data_json: userObj,
          created_at: nowIso,
          updated_at: nowIso,
        });

        if (memErr) {
          await supabaseAdmin.auth.admin.deleteUser(createdAuth.user.id).catch(() => {});
          return jsonResponse({ success: false, error: memErr.message }, 400);
        }

        const { data: dataRow } = await supabaseAdmin
          .from('clinic_data')
          .select('database_data, version')
          .eq('clinic_id', ctx.clinicId)
          .maybeSingle();

        if (dataRow?.database_data) {
          const dbData = dataRow.database_data as Record<string, unknown>;
          const users = Array.isArray(dbData.users) ? [...dbData.users] : [];
          users.push(userObj);
          await supabaseAdmin
            .from('clinic_data')
            .update({
              database_data: { ...dbData, users },
              version: (dataRow.version || 1) + 1,
              updated_at: nowIso,
              updated_by: ctx.memberId,
            })
            .eq('clinic_id', ctx.clinicId);
        }

        await supabaseAdmin.from('clinic_audit_log').insert({
          id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: ctx.clinicId,
          event_type: 'USER_CREATED',
          member_id: ctx.memberId,
          device_id: ctx.deviceId,
          details: `Utilisateur @${cleanUsername} (${targetRole}) créé`,
        });

        return jsonResponse({ success: true, user: userObj });
      }

      // 9. Toggle User Active Status (ADMIN only)
      if (subPath === '/users/toggle-active' && req.method === 'POST') {
        if (ctx.role !== 'ADMIN') {
          return jsonResponse({ success: false, error: 'Accès non autorisé.' }, 403);
        }

        const targetUserId = String(body?.userId || '').trim();
        const isActive = Boolean(body?.isActive);

        const { data: target } = await supabaseAdmin
          .from('clinic_members')
          .select('*')
          .eq('clinic_id', ctx.clinicId)
          .eq('id', targetUserId)
          .maybeSingle();

        if (!target) {
          return jsonResponse({ success: false, error: 'Utilisateur introuvable.' }, 404);
        }

        const { data: clinic } = await supabaseAdmin
          .from('clinics')
          .select('owner_admin_user_id')
          .eq('id', ctx.clinicId)
          .single();

        if (!isActive && clinic && clinic.owner_admin_user_id === targetUserId) {
          return jsonResponse(
            {
              success: false,
              error: 'Impossible de désactiver le propriétaire principal de la clinique.',
            },
            400
          );
        }

        if (!isActive && target.role === 'ADMIN') {
          const { count } = await supabaseAdmin
            .from('clinic_members')
            .select('id', { count: 'exact', head: true })
            .eq('clinic_id', ctx.clinicId)
            .eq('role', 'ADMIN')
            .eq('is_active', true);

          if ((count || 0) <= 1) {
            return jsonResponse(
              {
                success: false,
                error: 'Impossible de désactiver le dernier administrateur actif de la clinique.',
              },
              400
            );
          }
        }

        const nowIso = new Date().toISOString();
        await supabaseAdmin
          .from('clinic_members')
          .update({ is_active: isActive, updated_at: nowIso })
          .eq('id', targetUserId);

        const { data: dataRow } = await supabaseAdmin
          .from('clinic_data')
          .select('database_data, version')
          .eq('clinic_id', ctx.clinicId)
          .maybeSingle();

        if (dataRow?.database_data && Array.isArray(dataRow.database_data.users)) {
          const updatedUsers = dataRow.database_data.users.map((u: Record<string, unknown>) =>
            u && u.id === targetUserId ? { ...u, isActive } : u
          );
          await supabaseAdmin
            .from('clinic_data')
            .update({
              database_data: { ...dataRow.database_data, users: updatedUsers },
              version: (dataRow.version || 1) + 1,
              updated_at: nowIso,
              updated_by: ctx.memberId,
            })
            .eq('clinic_id', ctx.clinicId);
        }

        if (!isActive && target.auth_user_id) {
          await supabaseAdmin.auth.admin.signOut(target.auth_user_id, 'global').catch(() => {});
        }

        await supabaseAdmin.from('clinic_audit_log').insert({
          id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: ctx.clinicId,
          event_type: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
          member_id: ctx.memberId,
          device_id: ctx.deviceId,
          details: `Statut de @${target.username} modifié: ${isActive ? 'Actif' : 'Désactivé'}`,
        });

        return jsonResponse({ success: true });
      }

      // 10. Delete User Account (ADMIN only)
      if (subPath === '/users/delete' && req.method === 'POST') {
        if (ctx.role !== 'ADMIN') {
          return jsonResponse({ success: false, error: 'Accès non autorisé.' }, 403);
        }

        const targetUserId = String(body?.userId || '').trim();
        const guard = await checkUserDeletionAllowed(supabaseAdmin, ctx.clinicId, targetUserId);
        if (!guard.target) {
          return jsonResponse({ success: false, error: 'Utilisateur introuvable.' }, 404);
        }
        if (!guard.allowed) {
          return jsonResponse({ success: false, error: guard.error }, guard.statusCode || 400);
        }
        const target = guard.target;

        const { data: delRpc, error: delErr } = await supabaseAdmin.rpc(
          'delete_clinic_record_atomic',
          {
            p_clinic_id: ctx.clinicId,
            p_member_id: ctx.memberId,
            p_device_id: ctx.deviceId,
            p_table_name: 'users',
            p_record_id: targetUserId,
          }
        );

        if (delErr || !delRpc?.success) {
          return jsonResponse(
            {
              success: false,
              error: delRpc?.error || delErr?.message || 'Erreur lors de la suppression.',
            },
            400
          );
        }

        await supabaseAdmin
          .from('clinic_members')
          .delete()
          .eq('clinic_id', ctx.clinicId)
          .eq('id', targetUserId);

        if (target.auth_user_id) {
          await supabaseAdmin.auth.admin.deleteUser(String(target.auth_user_id)).catch(() => {});
        }

        await supabaseAdmin.from('clinic_audit_log').insert({
          id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: ctx.clinicId,
          event_type: 'USER_DELETED',
          member_id: ctx.memberId,
          device_id: ctx.deviceId,
          details: `Utilisateur @${target.username} supprimé`,
        });

        return jsonResponse({ success: true });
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
        if (targetUserId !== ctx.memberId && ctx.role !== 'ADMIN') {
          return jsonResponse({ success: false, error: 'Accès non autorisé.' }, 403);
        }

        const { data: target } = await supabaseAdmin
          .from('clinic_members')
          .select('*')
          .eq('clinic_id', ctx.clinicId)
          .eq('id', targetUserId)
          .maybeSingle();

        if (!target) {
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

        if (target.auth_user_id) {
          const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(
            target.auth_user_id,
            {
              password: newPassword,
            }
          );
          if (updErr) {
            return jsonResponse({ success: false, error: updErr.message }, 400);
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
          await supabaseAdmin
            .from('clinic_members')
            .update({ auth_user_id: created.user.id, internal_auth_email: email })
            .eq('id', target.id);
        }

        await supabaseAdmin
          .from('clinic_members')
          .update({
            requires_password_change: false,
            legacy_password_hash: null,
            legacy_password_salt: null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', target.id);

        await supabaseAdmin.from('clinic_audit_log').insert({
          id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: ctx.clinicId,
          event_type: 'PASSWORD_CHANGED',
          member_id: ctx.memberId,
          device_id: ctx.deviceId,
          details: `Mot de passe modifié pour @${target.username}`,
        });

        return jsonResponse({ success: true, message: 'Mot de passe mis à jour avec succès.' });
      }

      // 12. Admin Reset Employee Password (verifies Admin password explicitly)
      if (subPath === '/users/admin-reset-password' && req.method === 'POST') {
        if (ctx.role !== 'ADMIN') {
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

        const { data: adminMember } = await supabaseAdmin
          .from('clinic_members')
          .select('internal_auth_email')
          .eq('clinic_id', ctx.clinicId)
          .eq('id', ctx.memberId)
          .single();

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

        const { data: target } = await supabaseAdmin
          .from('clinic_members')
          .select('*')
          .eq('clinic_id', ctx.clinicId)
          .eq('id', employeeUserId)
          .maybeSingle();

        if (!target) {
          return jsonResponse(
            { success: false, error: 'Employé introuvable dans cette clinique.' },
            404
          );
        }

        const tempPassword = generateTemporaryPassword();
        const nowIso = new Date().toISOString();

        if (target.auth_user_id) {
          const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(
            target.auth_user_id,
            {
              password: tempPassword,
            }
          );
          if (updErr) {
            return jsonResponse({ success: false, error: updErr.message }, 500);
          }
          await supabaseAdmin.auth.admin.signOut(target.auth_user_id, 'global').catch(() => {});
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
          await supabaseAdmin
            .from('clinic_members')
            .update({ auth_user_id: created.user.id, internal_auth_email: email })
            .eq('id', target.id);
        }

        await supabaseAdmin
          .from('clinic_members')
          .update({
            requires_password_change: true,
            legacy_password_hash: null,
            legacy_password_salt: null,
            updated_at: nowIso,
          })
          .eq('id', target.id);

        await supabaseAdmin.from('clinic_audit_log').insert({
          id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: ctx.clinicId,
          event_type: 'EMPLOYEE_PASSWORD_RESET',
          member_id: ctx.memberId,
          device_id: ctx.deviceId,
          details: `Mot de passe temporaire généré pour @${target.username}`,
        });

        return jsonResponse({
          success: true,
          temporaryPassword: tempPassword,
          employeeUsername: target.username,
          message: 'Mot de passe temporaire généré avec succès.',
        });
      }

      // 13. Security Audit Logs (ADMIN only)
      if (subPath === '/audit-logs' && req.method === 'GET') {
        if (ctx.role !== 'ADMIN') {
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

      // 16. Delete Storage Object (ADMIN only + strict canonical path + verified clinic attachment record)
      if (subPath === '/attachments/delete' && req.method === 'POST') {
        if (ctx.role !== 'ADMIN') {
          return jsonResponse(
            {
              success: false,
              error:
                "Accès refusé : Seul l'administrateur de la clinique peut supprimer des pièces jointes médicales.",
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

        if (clinicDataErr || !clinicDataRow) {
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

        await supabaseAdmin.from('clinic_audit_log').insert({
          id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          clinic_id: ctx.clinicId,
          event_type: 'ATTACHMENT_DELETED',
          member_id: ctx.memberId,
          device_id: ctx.deviceId,
          details: `Pièce jointe supprimée: ${storagePath}`,
        });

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
