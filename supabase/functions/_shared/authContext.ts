import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

export interface AuthenticatedClinicContext {
  jwt: string;
  sessionId: string | null;
  authUserId: string;
  memberId: string;
  clinicId: string;
  username: string;
  displayName: string;
  role: 'ADMIN' | 'DOCTOR' | 'SECRETARY';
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
  const sid = payload?.session_id ?? payload?.sid;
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

  const authUserId = userData.user.id;
  const { data: member, error: memberErr } = await supabaseAdmin
    .from('clinic_members')
    .select(
      'id, clinic_id, auth_user_id, username, display_name, role, is_active, pending_deletion, requires_password_change, session_revoked_at'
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

  // Enforce session revocation timestamps, session-to-device binding, and fail closed after invalidation
  const sessionId = extractJwtSessionId(jwt);
  const jwtIatSec = extractJwtIat(jwt);
  const userMeta = (userData.user.user_metadata || {}) as Record<string, unknown>;
  const sessionDevices =
    userMeta.session_devices && typeof userMeta.session_devices === 'object' && !Array.isArray(userMeta.session_devices)
      ? (userMeta.session_devices as Record<string, unknown>)
      : null;

  const memberRevokedMs = member.session_revoked_at ? Date.parse(String(member.session_revoked_at)) : NaN;
  const metaInvalidatedMs = userMeta.sessions_invalidated_at
    ? Date.parse(String(userMeta.sessions_invalidated_at))
    : NaN;
  const effectiveRevokedMs = Math.max(
    Number.isFinite(memberRevokedMs) ? memberRevokedMs : -1,
    Number.isFinite(metaInvalidatedMs) ? metaInvalidatedMs : -1
  );

  if (effectiveRevokedMs > 0) {
    if (jwtIatSec === null) {
      return {
        valid: false,
        statusCode: 403,
        error: 'Cette session a été révoquée. Veuillez vous reconnecter.',
      };
    }
    const revokedFloorSec = Math.floor(effectiveRevokedMs / 1000);
    if (jwtIatSec < revokedFloorSec) {
      return {
        valid: false,
        statusCode: 403,
        error: 'Cette session a été révoquée. Veuillez vous reconnecter.',
      };
    }
    // Same-second revocation vs login: only permit if a fresh session_id was bound post-revocation
    if (
      jwtIatSec * 1000 <= effectiveRevokedMs &&
      (!sessionDevices || !sessionId || sessionDevices[sessionId] !== deviceId)
    ) {
      return {
        valid: false,
        statusCode: 403,
        error: 'Cette session a été révoquée. Veuillez vous reconnecter.',
      };
    }
  }

  if (sessionDevices !== null) {
    const boundDeviceId = sessionId ? sessionDevices[sessionId] : undefined;
    if (!sessionId || typeof boundDeviceId !== 'string' || !boundDeviceId || boundDeviceId !== deviceId) {
      return {
        valid: false,
        statusCode: 403,
        error: 'Cette session est liée à un autre poste ou a été fermée.',
      };
    }
  } else if (userMeta.sessions_invalidated_at || member.session_revoked_at) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Cette session a été révoquée. Veuillez vous reconnecter.',
    };
  } else if (
    typeof userMeta.bound_device_id === 'string' &&
    userMeta.bound_device_id.trim() &&
    userMeta.bound_device_id.trim() !== deviceId
  ) {
    return {
      valid: false,
      statusCode: 403,
      error: 'Cette session utilisateur est associée à un autre appareil.',
    };
  }

  if (member.requires_password_change && !options.allowPendingPasswordChange) {
    return {
      valid: false,
      mustChangePassword: true,
      statusCode: 403,
      error: 'Changement de mot de passe temporaire obligatoire.',
    };
  }

  // Touch activity ONLY after all authorization checks pass
  const { error: touchErr } = await supabaseAdmin
    .from('clinic_devices')
    .update({ last_activity_at: new Date().toISOString() })
    .eq('clinic_id', member.clinic_id)
    .eq('device_id', deviceId);

  if (touchErr) {
    return {
      valid: false,
      statusCode: 503,
      error: "Impossible de mettre à jour l'activité de l'appareil.",
    };
  }

  return {
    valid: true,
    context: {
      jwt,
      sessionId,
      authUserId,
      memberId: member.id,
      clinicId: member.clinic_id,
      username: member.username,
      displayName: member.display_name,
      role: member.role,
      requiresPasswordChange: Boolean(member.requires_password_change),
      deviceId,
    },
  };
}
