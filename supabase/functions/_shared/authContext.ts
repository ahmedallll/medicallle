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

export function extractJwtSessionId(jwt: string): string | null {
  try {
    const parts = String(jwt || '').split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const jsonStr = new TextDecoder().decode(bytes);
    const payload = JSON.parse(jsonStr) as Record<string, unknown>;
    const sid = payload?.session_id ?? payload?.sid;
    return typeof sid === 'string' && sid.trim() ? sid.trim() : null;
  } catch {
    return null;
  }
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
      'id, clinic_id, auth_user_id, username, display_name, role, is_active, requires_password_change'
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

  // Enforce session-to-device binding when session claims/metadata track bound device
  const sessionId = extractJwtSessionId(jwt);
  const userMeta = (userData.user.user_metadata || {}) as Record<string, unknown>;
  const sessionDevices =
    userMeta.session_devices && typeof userMeta.session_devices === 'object'
      ? (userMeta.session_devices as Record<string, unknown>)
      : null;

  if (sessionId && sessionDevices) {
    const boundDeviceId = sessionDevices[sessionId];
    if (typeof boundDeviceId !== 'string' || !boundDeviceId || boundDeviceId !== deviceId) {
      return {
        valid: false,
        statusCode: 403,
        error: 'Cette session est liée à un autre poste ou a été fermée.',
      };
    }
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
