-- ============================================================================
-- MediFlow DZ — Authoritative Auth Session Timestamp & Device-Bound RLS Hardening
--
-- 1. Hardens register_clinic_member_session_tx() so it verifies the session
--    directly against Supabase auth.sessions (id + user_id), uses the real
--    server-side auth.sessions.created_at as clinic_member_sessions.issued_at,
--    never artificially advances issued_at, rejects pre-revocation sessions
--    (even if registration is delayed past reactivation), and fails closed if
--    auth.sessions cannot be verified.
-- 2. Hardens all five RLS helper functions to join public.clinic_devices and
--    require an active device bound to the authenticated member in the same
--    clinic, immediately cutting off direct PostgreSQL/PostgREST/Realtime
--    access when a device is inactive, revoked, cleared, or reassigned.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Harden All Five RLS Helper Functions With Device Validation
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.current_clinic_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT m.clinic_id
  FROM public.clinic_members m
  JOIN public.clinic_member_sessions s
    ON s.session_id = NULLIF(TRIM(COALESCE(auth.jwt() ->> 'session_id', '')), '')
   AND s.auth_user_id = m.auth_user_id
   AND s.clinic_id = m.clinic_id
   AND s.member_id = m.id
  JOIN public.clinic_devices d
    ON d.clinic_id = s.clinic_id
   AND d.device_id = s.device_id
   AND d.member_id = m.id
  WHERE m.auth_user_id = auth.uid()
    AND m.is_active = true
    AND m.pending_deletion = false
    AND d.status = 'active'
    AND s.revoked_at IS NULL
    AND (m.session_revoked_at IS NULL OR s.issued_at > m.session_revoked_at)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_member_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT m.id
  FROM public.clinic_members m
  JOIN public.clinic_member_sessions s
    ON s.session_id = NULLIF(TRIM(COALESCE(auth.jwt() ->> 'session_id', '')), '')
   AND s.auth_user_id = m.auth_user_id
   AND s.clinic_id = m.clinic_id
   AND s.member_id = m.id
  JOIN public.clinic_devices d
    ON d.clinic_id = s.clinic_id
   AND d.device_id = s.device_id
   AND d.member_id = m.id
  WHERE m.auth_user_id = auth.uid()
    AND m.is_active = true
    AND m.pending_deletion = false
    AND d.status = 'active'
    AND s.revoked_at IS NULL
    AND (m.session_revoked_at IS NULL OR s.issued_at > m.session_revoked_at)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_member_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT m.role
  FROM public.clinic_members m
  JOIN public.clinic_member_sessions s
    ON s.session_id = NULLIF(TRIM(COALESCE(auth.jwt() ->> 'session_id', '')), '')
   AND s.auth_user_id = m.auth_user_id
   AND s.clinic_id = m.clinic_id
   AND s.member_id = m.id
  JOIN public.clinic_devices d
    ON d.clinic_id = s.clinic_id
   AND d.device_id = s.device_id
   AND d.member_id = m.id
  WHERE m.auth_user_id = auth.uid()
    AND m.is_active = true
    AND m.pending_deletion = false
    AND d.status = 'active'
    AND s.revoked_at IS NULL
    AND (m.session_revoked_at IS NULL OR s.issued_at > m.session_revoked_at)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_clinic_member()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.clinic_members m
    JOIN public.clinic_member_sessions s
      ON s.session_id = NULLIF(TRIM(COALESCE(auth.jwt() ->> 'session_id', '')), '')
     AND s.auth_user_id = m.auth_user_id
     AND s.clinic_id = m.clinic_id
     AND s.member_id = m.id
    JOIN public.clinic_devices d
      ON d.clinic_id = s.clinic_id
     AND d.device_id = s.device_id
     AND d.member_id = m.id
    WHERE m.auth_user_id = auth.uid()
      AND m.is_active = true
      AND m.pending_deletion = false
      AND d.status = 'active'
      AND s.revoked_at IS NULL
      AND (m.session_revoked_at IS NULL OR s.issued_at > m.session_revoked_at)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_clinic_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.clinic_members m
    JOIN public.clinic_member_sessions s
      ON s.session_id = NULLIF(TRIM(COALESCE(auth.jwt() ->> 'session_id', '')), '')
     AND s.auth_user_id = m.auth_user_id
     AND s.clinic_id = m.clinic_id
     AND s.member_id = m.id
    JOIN public.clinic_devices d
      ON d.clinic_id = s.clinic_id
     AND d.device_id = s.device_id
     AND d.member_id = m.id
    WHERE m.auth_user_id = auth.uid()
      AND m.is_active = true
      AND m.pending_deletion = false
      AND m.role = 'ADMIN'
      AND d.status = 'active'
      AND s.revoked_at IS NULL
      AND (m.session_revoked_at IS NULL OR s.issued_at > m.session_revoked_at)
  );
$$;

REVOKE ALL ON FUNCTION public.current_clinic_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_clinic_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.current_member_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_member_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.current_member_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_member_role() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_active_clinic_member() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_clinic_member() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_clinic_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_clinic_admin() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Trust Real auth.sessions.created_at in register_clinic_member_session_tx
--    - Verifies session_id against auth.sessions (id + user_id)
--    - Fails closed if auth.sessions cannot be queried or record is missing
--    - Rejects expired sessions or created_at <= clinic_members.session_revoked_at
--    - Stores the exact trusted auth.sessions.created_at as issued_at
--    - Never artificially advances issued_at
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.register_clinic_member_session_tx(
  p_session_id TEXT,
  p_auth_user_id UUID,
  p_clinic_id TEXT,
  p_member_id TEXT,
  p_device_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sid TEXT := NULLIF(TRIM(COALESCE(p_session_id, '')), '');
  v_auth_session_id UUID;
  v_clinic_id TEXT := NULLIF(TRIM(COALESCE(p_clinic_id, '')), '');
  v_member_id TEXT := NULLIF(TRIM(COALESCE(p_member_id, '')), '');
  v_device_id TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_member public.clinic_members%ROWTYPE;
  v_device public.clinic_devices%ROWTYPE;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_auth_created_at TIMESTAMPTZ;
  v_auth_not_after TIMESTAMPTZ;
  v_issued_at TIMESTAMPTZ;
BEGIN
  IF v_sid IS NULL OR p_auth_user_id IS NULL OR v_clinic_id IS NULL OR v_member_id IS NULL OR v_device_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 400,
      'error', 'Paramètres de session serveur incomplets.'
    );
  END IF;

  BEGIN
    v_auth_session_id := v_sid::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Identifiant de session Auth invalide.'
    );
  END;

  -- Lock member row & ensure active account matching Auth user
  SELECT *
  INTO v_member
  FROM public.clinic_members
  WHERE clinic_id = v_clinic_id
    AND id = v_member_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_member.is_active <> true
     OR v_member.pending_deletion = true
     OR v_member.auth_user_id IS DISTINCT FROM p_auth_user_id THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Compte utilisateur inactif, supprimé ou incohérent pour cette session.'
    );
  END IF;

  -- Verify device is already authorized, active, and bound to THIS member
  SELECT *
  INTO v_device
  FROM public.clinic_devices
  WHERE clinic_id = v_clinic_id
    AND device_id = v_device_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_device.status <> 'active'
     OR v_device.member_id IS DISTINCT FROM v_member.id THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Cet appareil n''est pas autorisé et lié à cet utilisateur.'
    );
  END IF;

  -- Verify session directly against real Supabase Auth session registry (fail closed on error)
  BEGIN
    SELECT s.created_at, s.not_after
    INTO v_auth_created_at, v_auth_not_after
    FROM auth.sessions s
    WHERE s.id = v_auth_session_id
      AND s.user_id = p_auth_user_id;
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 503,
      'error', 'Impossible de vérifier l''enregistrement serveur de session Auth.'
    );
  END;

  IF NOT FOUND OR v_auth_created_at IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Session Auth introuvable ou n''appartient pas à cet utilisateur.'
    );
  END IF;

  IF v_auth_not_after IS NOT NULL AND v_auth_not_after <= v_now THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Session Auth expirée. Veuillez vous reconnecter.'
    );
  END IF;

  -- Authoritative revocation cutoff: reject any auth session created before or at session_revoked_at
  IF v_member.session_revoked_at IS NOT NULL AND v_auth_created_at <= v_member.session_revoked_at THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Cette session Auth a été créée avant la révocation du compte. Veuillez vous reconnecter.'
    );
  END IF;

  -- Reject duplicate session_id BEFORE mutating any prior active session on the device
  IF EXISTS (
    SELECT 1
    FROM public.clinic_member_sessions existing_sess
    WHERE existing_sess.session_id = v_sid
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 409,
      'error', 'Cet identifiant de session est déjà enregistré et ne peut pas être réutilisé.'
    );
  END IF;

  -- Store the exact trusted Supabase Auth session creation timestamp (never advance artificially)
  v_issued_at := v_auth_created_at;

  BEGIN
    -- Close any prior active session on this physical device (preserving audit history)
    UPDATE public.clinic_member_sessions
    SET revoked_at = COALESCE(revoked_at, v_now)
    WHERE clinic_id = v_clinic_id
      AND device_id = v_device_id
      AND session_id <> v_sid
      AND revoked_at IS NULL;

    INSERT INTO public.clinic_member_sessions (
      session_id,
      auth_user_id,
      clinic_id,
      member_id,
      device_id,
      issued_at,
      revoked_at,
      created_at,
      last_activity_at
    ) VALUES (
      v_sid,
      p_auth_user_id,
      v_clinic_id,
      v_member_id,
      v_device_id,
      v_issued_at,
      NULL,
      v_now,
      v_now
    );
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 409,
      'error', 'Cet identifiant de session est déjà enregistré et ne peut pas être réutilisé.'
    );
  END;

  RETURN jsonb_build_object(
    'success', true,
    'sessionId', v_sid,
    'issuedAt', v_issued_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.register_clinic_member_session_tx(
  TEXT, UUID, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_clinic_member_session_tx(
  TEXT, UUID, TEXT, TEXT, TEXT
) TO service_role;
