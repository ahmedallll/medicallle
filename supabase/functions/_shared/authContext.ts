import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  type Permission,
  type PermissionMap,
  type UserRole,
  parsePermissionsJson,
  resolveEffectivePermissions,
} from './permissions.ts';
import { type ProductEdition, normalizeProductEdition } from './licenseWorker.ts';

export interface AuthenticatedClinicContext {
  jwt: string;
  sessionId: string;
  authUserId: string;
  memberId: string;
  clinicId: string;
  clinicEdition: ProductEdition;
  username: string;
  displayName: string;
  role: UserRole;
  permissions: PermissionMap;
  effectivePermissions: Record<Permission, boolean>;
  isClinicOwner: boolean;
  requiresPasswordChange: boolean;
  deviceId: string;
}

export interface AuthValidationResult {
  valid: boolean;
  isRevoked?: boolean;
  mustChangePassword?: boolean;
  statusCode?: number;
  error?: string;
  context?: AuthenticatedClinicContext;
}

export function extractBearerToken(req: Request): string {
  const header = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  return header.replace(/^Bearer\s+/i, '').trim();
}

function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  try {
    const parts = String(jwt || '').split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const jsonStr = new TextDecoder().decode(bytes);
    const payload = JSON.parse(jsonStr);
    return payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function extractJwtSessionId(jwt: string): string | null {
  const payload = decodeJwtPayload(jwt);
  const sid = payload?.session_id;
  return typeof sid === 'string' && sid.trim() ? sid.trim() : null;
}

export function extractJwtIat(jwt: string): number | null {
  const payload = decodeJwtPayload(jwt);
  const rawIat = payload?.iat;
  if (typeof rawIat === 'number' && Number.isFinite(rawIat) && rawIat > 0) {
    return rawIat;
  }
  if (typeof rawIat === 'string' && rawIat.trim() && Number.isFinite(Number(rawIat))) {
    const parsed = Number(rawIat);
    return parsed > 0 ? parsed : null;
  }
  return null;
}

export async function resolveAuthenticatedContext(
  supabaseAdmin: SupabaseClient,
  req: Request,
  explicitToken?: string,
  options: { allowPendingPasswordChange?: boolean } = {}
): Promise<AuthValidationResult> {
  const jwt = (explicitToken || extractBearerToken(req)).trim();
  if (!jwt) {
    return {
      valid: false,
      statusCode: 401,
      error: "Jeton d'authentification manquant.",
    };
  }

  const deviceId = (req.headers.get('x-device-id') || '').trim();
  if (!deviceId) {
    return {
      valid: false,
      statusCode: 401,
      error: "Identifiant d'appareil requis (X-Device-Id).",
    };
  }

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(jwt);
  if (userErr || !userData?.user) {
    return {
      valid: false,
      statusCode: 401,
      error: 'Session invalide ou expirée.',
    };
  }

  const sessionId = extractJwtSessionId(jwt);
  if (!sessionId) {
    return {
      valid: false,
      statusCode: 401,
      error: 'Identifiant de session JWT (session_id) manquant ou invalide.',
    };
  }

  const jwtIatSec = extractJwtIat(jwt);
  if (jwtIatSec === null) {
    return {
      valid: false,
      statusCode: 401,
      error: 'Horodatage de session JWT (iat) manquant ou invalide.',
    };
  }

  const authUserId = userData.user.id;
  const { data: member, error: memberErr } = await supabaseAdmin
    .from('clinic_members')
    .select(
      'id, clinic_id, auth_user_id, username, display_name, role, permissions_json, data_json, is_active, pending_deletion, requires_password_change, session_revoked_at'
    )
    .eq('auth_user_id', authUserId)
    .maybeSingle();

  if (memberErr) {
    return {
      valid: false,
      statusCode: 503,
      error: 'Impossible de vérifier le profil utilisateur.',
    };
  }

  if (!member) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Aucun profil de clinique associé à ce compte.',
    };
  }

  if (member.pending_deletion) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Ce compte utilisateur est en cours de suppression.',
    };
  }

  if (!member.is_active) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Compte utilisateur désactivé.',
    };
  }

  // Verify registered, active, member-bound device in this clinic (fail closed on DB errors)
  const { data: devRow, error: devErr } = await supabaseAdmin
    .from('clinic_devices')
    .select('id, clinic_id, device_id, member_id, status')
    .eq('clinic_id', member.clinic_id)
    .eq('device_id', deviceId)
    .maybeSingle();

  if (devErr) {
    return {
      valid: false,
      statusCode: 503,
      error: "Impossible de vérifier l'autorisation de l'appareil.",
    };
  }

  if (!devRow) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Appareil non enregistré ou non autorisé pour cette clinique.',
    };
  }

  if (devRow.clinic_id !== member.clinic_id) {
    return {
      valid: false,
      statusCode: 403,
      error: "Cet appareil n'appartient pas à la clinique de l'utilisateur.",
    };
  }

  if (devRow.status === 'revoked') {
    return {
      valid: false,
      isRevoked: true,
      statusCode: 403,
      error: "Cet appareil a été révoqué par l'administrateur de la clinique.",
    };
  }

  if (devRow.status !== 'active') {
    return {
      valid: false,
      statusCode: 403,
      error: "Cet appareil n'est pas actif.",
    };
  }

  if (!devRow.member_id || devRow.member_id !== member.id) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Cet appareil est associé à un autre compte utilisateur. Veuillez vous authentifier.',
    };
  }

  // Authoritative server-side session registry check (never trusts user-editable user_metadata)
  const { data: sessionRow, error: sessionErr } = await supabaseAdmin
    .from('clinic_member_sessions')
    .select('session_id, auth_user_id, clinic_id, member_id, device_id, issued_at, revoked_at')
    .eq('session_id', sessionId)
    .maybeSingle();

  if (sessionErr) {
    return {
      valid: false,
      statusCode: 503,
      error: "Impossible de vérifier l'état de la session serveur.",
    };
  }

  if (!sessionRow) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Session serveur introuvable ou fermée. Veuillez vous reconnecter.',
    };
  }

  if (
    sessionRow.auth_user_id !== authUserId ||
    sessionRow.member_id !== member.id ||
    sessionRow.clinic_id !== member.clinic_id
  ) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Session serveur invalide pour ce compte utilisateur ou cette clinique.',
    };
  }

  if (sessionRow.device_id !== deviceId) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Cette session est liée à un autre poste ou a été fermée.',
    };
  }

  if (sessionRow.revoked_at !== null && sessionRow.revoked_at !== undefined) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Cette session a été révoquée. Veuillez vous reconnecter.',
    };
  }

  const sessionIssuedMs = Date.parse(String(sessionRow.issued_at || ''));
  if (!Number.isFinite(sessionIssuedMs)) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Horodatage de session serveur invalide. Veuillez vous reconnecter.',
    };
  }

  if (member.session_revoked_at) {
    const memberRevokedMs = Date.parse(String(member.session_revoked_at));
    if (!Number.isFinite(memberRevokedMs) || sessionIssuedMs <= memberRevokedMs) {
      return {
        valid: false,
        statusCode: 403,
        error: 'Cette session a été révoquée. Veuillez vous reconnecter.',
      };
    }
  }

  if (member.requires_password_change && !options.allowPendingPasswordChange) {
    return {
      valid: false,
      mustChangePassword: true,
      statusCode: 403,
      error: 'Changement de mot de passe temporaire obligatoire.',
    };
  }

  // Touch activity ONLY after all authorization checks pass, verifying active row updates atomically
  const activityIso = new Date().toISOString();
  const { data: updatedSessionRow, error: sessTouchErr } = await supabaseAdmin
    .from('clinic_member_sessions')
    .update({ last_activity_at: activityIso })
    .eq('session_id', sessionId)
    .is('revoked_at', null)
    .select('session_id')
    .maybeSingle();

  if (sessTouchErr) {
    return {
      valid: false,
      statusCode: 503,
      error: "Impossible de mettre à jour l'activité de la session.",
    };
  }

  if (!updatedSessionRow) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Cette session a été révoquée ou fermée. Veuillez vous reconnecter.',
    };
  }

  const { data: updatedDeviceRow, error: touchErr } = await supabaseAdmin
    .from('clinic_devices')
    .update({ last_activity_at: activityIso })
    .eq('clinic_id', member.clinic_id)
    .eq('device_id', deviceId)
    .eq('status', 'active')
    .eq('member_id', member.id)
    .select('id')
    .maybeSingle();

  if (touchErr) {
    return {
      valid: false,
      statusCode: 503,
      error: "Impossible de mettre à jour l'activité de l'appareil.",
    };
  }

  if (!updatedDeviceRow) {
    return {
      valid: false,
      statusCode: 403,
      error: "Cet appareil n'est plus actif ou a été réaffecté. Veuillez vous réauthentifier.",
    };
  }

  let isClinicOwner = false;
  let clinicEdition: ProductEdition = 'MULTI_USER';
  let ownerAdminUserId: string | null = null;
  try {
    const { data: clinicRow, error: clinicErr } = await supabaseAdmin
      .from('clinics')
      .select('owner_admin_user_id, edition')
      .eq('id', member.clinic_id)
      .maybeSingle();
    if (clinicErr) {
      return {
        valid: false,
        statusCode: 503,
        error: "Impossible de vérifier l'édition commerciale de la clinique.",
      };
    }
    if (clinicRow) {
      clinicEdition = normalizeProductEdition((clinicRow as Record<string, unknown>).edition);
      ownerAdminUserId = clinicRow.owner_admin_user_id
        ? String(clinicRow.owner_admin_user_id)
        : null;
      if (ownerAdminUserId) {
        isClinicOwner = ownerAdminUserId === member.id;
      }
    }
  } catch {
    return {
      valid: false,
      statusCode: 503,
      error: "Impossible de vérifier l'édition commerciale de la clinique.",
    };
  }

  const rawPerms =
    (member as Record<string, unknown>).permissions_json ??
    ((member as Record<string, unknown>).data_json as Record<string, unknown> | undefined)
      ?.permissions ??
    {};
  const permissions = parsePermissionsJson(rawPerms);
  const role: UserRole =
    member.role === 'ADMIN' || member.role === 'DOCTOR' || member.role === 'SECRETARY'
      ? member.role
      : 'SECRETARY';

  if (clinicEdition === 'SINGLE_USER') {
    const isAllowedSoloOwner = ownerAdminUserId
      ? member.id === ownerAdminUserId
      : role === 'ADMIN';
    if (!isAllowedSoloOwner) {
      return {
        valid: false,
        statusCode: 403,
        error:
          'Cette licence MediFlow DZ SOLO (mono-utilisateur) autorise uniquement le compte propriétaire principal.',
      };
    }
  }

  const effectivePermissions = resolveEffectivePermissions({
    role,
    permissions,
    clinicEdition,
  });

  return {
    valid: true,
    context: {
      jwt,
      sessionId,
      authUserId,
      memberId: member.id,
      clinicId: member.clinic_id,
      clinicEdition,
      username: member.username,
      displayName: member.display_name,
      role,
      permissions,
      effectivePermissions,
      isClinicOwner,
      requiresPasswordChange: Boolean(member.requires_password_change),
      deviceId,
    },
  };
}
