-- ============================================================================
-- MediFlow DZ — Server-Side Session Registry & Strict Session Revocation
--
-- Eliminates authorization dependence on user-editable Supabase user_metadata.
-- Introduces public.clinic_member_sessions (service_role / SECURITY DEFINER
-- accessible only) as the authoritative source of session validity and
-- session-to-device binding, enforced consistently across Edge Functions & RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Server-Side Session Registry Table (public.clinic_member_sessions)
-- ----------------------------------------------------------------------------
-- NOTE: Do NOT add ON DELETE CASCADE on member_id or auth_user_id so that
-- deleting an employee account (finalize_clinic_member_deletion_tx /
-- auth.admin.deleteUser) preserves revoked session audit history intact.

CREATE TABLE IF NOT EXISTS public.clinic_member_sessions (
  session_id TEXT PRIMARY KEY,
  auth_user_id UUID NOT NULL,
  clinic_id TEXT NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_clinic_member_sessions_clinic_member
  ON public.clinic_member_sessions (clinic_id, member_id);

CREATE INDEX IF NOT EXISTS idx_clinic_member_sessions_clinic_device
  ON public.clinic_member_sessions (clinic_id, device_id);

CREATE INDEX IF NOT EXISTS idx_clinic_member_sessions_auth_user
  ON public.clinic_member_sessions (auth_user_id);

CREATE INDEX IF NOT EXISTS idx_clinic_member_sessions_active
  ON public.clinic_member_sessions (clinic_id, member_id)
  WHERE revoked_at IS NULL;

-- Lock down table strictly to service_role & SECURITY DEFINER internals
ALTER TABLE public.clinic_member_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_member_sessions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.clinic_member_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.clinic_member_sessions TO service_role;

DROP POLICY IF EXISTS clinic_member_sessions_service_role_all ON public.clinic_member_sessions;
CREATE POLICY clinic_member_sessions_service_role_all
  ON public.clinic_member_sessions
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ----------------------------------------------------------------------------
-- 2. Harden RLS Helper Functions Using Server-Side Session Registry
--    Requires active non-pending-deletion member, exact session_id row in
--    clinic_member_sessions, unrevoked session, and strict issued_at >
--    session_revoked_at comparison (rejects <=, even across refresh tokens).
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
  WHERE m.auth_user_id = auth.uid()
    AND m.is_active = true
    AND m.pending_deletion = false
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
  WHERE m.auth_user_id = auth.uid()
    AND m.is_active = true
    AND m.pending_deletion = false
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
  WHERE m.auth_user_id = auth.uid()
    AND m.is_active = true
    AND m.pending_deletion = false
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
    WHERE m.auth_user_id = auth.uid()
      AND m.is_active = true
      AND m.pending_deletion = false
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
    WHERE m.auth_user_id = auth.uid()
      AND m.is_active = true
      AND m.pending_deletion = false
      AND m.role = 'ADMIN'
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
-- 3. Server-Side Session Registration & Revocation TX RPCs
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
  v_clinic_id TEXT := NULLIF(TRIM(COALESCE(p_clinic_id, '')), '');
  v_member_id TEXT := NULLIF(TRIM(COALESCE(p_member_id, '')), '');
  v_device_id TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_member public.clinic_members%ROWTYPE;
  v_device public.clinic_devices%ROWTYPE;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_issued_at TIMESTAMPTZ;
BEGIN
  IF v_sid IS NULL OR p_auth_user_id IS NULL OR v_clinic_id IS NULL OR v_member_id IS NULL OR v_device_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 400,
      'error', 'Paramètres de session serveur incomplets.'
    );
  END IF;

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

  -- Close any prior active session on this physical device (preserving audit history)
  UPDATE public.clinic_member_sessions
  SET revoked_at = COALESCE(revoked_at, v_now)
  WHERE clinic_id = v_clinic_id
    AND device_id = v_device_id
    AND session_id <> v_sid
    AND revoked_at IS NULL;

  -- Sub-second VM safety: an explicit fresh post-reactivation login (with a brand-new session_id)
  -- must strictly succeed even if clock_timestamp() falls within the same microsecond as session_revoked_at.
  -- Reusing any old session_id fails on PRIMARY KEY (unique_violation).
  v_issued_at := v_now;
  IF v_member.session_revoked_at IS NOT NULL AND v_issued_at <= v_member.session_revoked_at THEN
    v_issued_at := v_member.session_revoked_at + interval '1 millisecond';
  END IF;

  BEGIN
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

CREATE OR REPLACE FUNCTION public.revoke_clinic_member_session_tx(
  p_clinic_id TEXT,
  p_session_id TEXT,
  p_auth_user_id UUID,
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
  v_clinic_id TEXT := NULLIF(TRIM(COALESCE(p_clinic_id, '')), '');
  v_member_id TEXT := NULLIF(TRIM(COALESCE(p_member_id, '')), '');
  v_device_id TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_now TIMESTAMPTZ := clock_timestamp();
  v_updated INTEGER := 0;
BEGIN
  IF v_sid IS NULL OR p_auth_user_id IS NULL OR v_clinic_id IS NULL OR v_member_id IS NULL OR v_device_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Paramètres de session incomplets.');
  END IF;

  UPDATE public.clinic_member_sessions
  SET revoked_at = COALESCE(revoked_at, v_now)
  WHERE session_id = v_sid
    AND auth_user_id = p_auth_user_id
    AND clinic_id = v_clinic_id
    AND member_id = v_member_id
    AND device_id = v_device_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated < 1 THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Session serveur introuvable.');
  END IF;

  RETURN jsonb_build_object('success', true, 'revokedAt', v_now);
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_clinic_device_sessions_tx(
  p_clinic_id TEXT,
  p_device_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clinic_id TEXT := NULLIF(TRIM(COALESCE(p_clinic_id, '')), '');
  v_device_id TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_now TIMESTAMPTZ := clock_timestamp();
  v_updated INTEGER := 0;
BEGIN
  IF v_clinic_id IS NULL OR v_device_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Paramètres appareil incomplets.');
  END IF;

  UPDATE public.clinic_member_sessions
  SET revoked_at = COALESCE(revoked_at, v_now)
  WHERE clinic_id = v_clinic_id
    AND device_id = v_device_id
    AND revoked_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN jsonb_build_object('success', true, 'revokedCount', v_updated);
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Update Lifecycle TX RPCs to Transactionally Revoke clinic_member_sessions
--    and Use clock_timestamp() (Preserving Audit Rows Across Finalize Deletion)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.toggle_clinic_member_active_tx(
  p_clinic_id TEXT,
  p_actor_member_id TEXT,
  p_device_id TEXT,
  p_target_member_id TEXT,
  p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clinic public.clinics%ROWTYPE;
  v_actor public.clinic_members%ROWTYPE;
  v_target public.clinic_members%ROWTYPE;
  v_device public.clinic_devices%ROWTYPE;
  v_data_row public.clinic_data%ROWTYPE;
  v_clean_dev TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_clean_target_id TEXT := NULLIF(TRIM(COALESCE(p_target_member_id, '')), '');
  v_next_active BOOLEAN := COALESCE(p_is_active, FALSE);
  v_remaining_active_admins BIGINT;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_next_users JSONB;
  v_new_version BIGINT;
BEGIN
  IF v_clean_target_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Identifiant utilisateur manquant.');
  END IF;

  SELECT *
  INTO v_clinic
  FROM public.clinics
  WHERE id = p_clinic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Clinique introuvable.');
  END IF;

  PERFORM 1
  FROM public.clinic_members
  WHERE clinic_id = p_clinic_id
  ORDER BY id
  FOR UPDATE;

  SELECT *
  INTO v_actor
  FROM public.clinic_members
  WHERE id = p_actor_member_id
    AND clinic_id = p_clinic_id
    AND is_active = true
    AND pending_deletion = false;

  IF NOT FOUND OR v_actor.role <> 'ADMIN' THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Accès non autorisé. Seul un administrateur actif peut modifier ce statut.'
    );
  END IF;

  IF v_clean_dev IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 401, 'error', 'Identifiant d''appareil requis.');
  END IF;

  SELECT *
  INTO v_device
  FROM public.clinic_devices
  WHERE clinic_id = p_clinic_id
    AND device_id = v_clean_dev;

  IF NOT FOUND OR v_device.status <> 'active' OR v_device.member_id IS DISTINCT FROM v_actor.id THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 403, 'error', 'Appareil non autorisé.');
  END IF;

  SELECT *
  INTO v_target
  FROM public.clinic_members
  WHERE clinic_id = p_clinic_id
    AND id = v_clean_target_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Utilisateur introuvable.');
  END IF;

  IF v_target.pending_deletion = true THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 409,
      'error', 'Ce compte est marqué pour suppression. Veuillez relancer la suppression complète.'
    );
  END IF;

  IF v_next_active = false THEN
    IF v_clinic.owner_admin_user_id IS NOT NULL AND v_clean_target_id = v_clinic.owner_admin_user_id THEN
      RETURN jsonb_build_object(
        'success', false,
        'statusCode', 400,
        'error', 'Impossible de désactiver le propriétaire principal de la clinique.'
      );
    END IF;

    IF v_target.role = 'ADMIN' THEN
      SELECT COUNT(*)
      INTO v_remaining_active_admins
      FROM public.clinic_members
      WHERE clinic_id = p_clinic_id
        AND role = 'ADMIN'
        AND is_active = true
        AND pending_deletion = false
        AND id <> v_clean_target_id;

      IF COALESCE(v_remaining_active_admins, 0) < 1 THEN
        RETURN jsonb_build_object(
          'success', false,
          'statusCode', 400,
          'error', 'Impossible de désactiver le dernier administrateur actif de la clinique.'
        );
      END IF;
    END IF;
  END IF;

  UPDATE public.clinic_members
  SET is_active = v_next_active,
      session_revoked_at = CASE
        WHEN v_next_active = false THEN v_now
        WHEN v_target.is_active = false THEN GREATEST(COALESCE(session_revoked_at, v_now), v_now)
        ELSE session_revoked_at
      END,
      data_json = jsonb_set(COALESCE(data_json, '{}'::jsonb), '{isActive}', to_jsonb(v_next_active), true),
      updated_at = v_now
  WHERE clinic_id = p_clinic_id
    AND id = v_clean_target_id;

  IF v_next_active = false OR v_target.is_active = false THEN
    UPDATE public.clinic_member_sessions
    SET revoked_at = COALESCE(revoked_at, v_now)
    WHERE clinic_id = p_clinic_id
      AND member_id = v_clean_target_id
      AND revoked_at IS NULL;
  END IF;

  IF v_next_active = false THEN
    UPDATE public.clinic_devices
    SET member_id = NULL
    WHERE clinic_id = p_clinic_id
      AND member_id = v_clean_target_id;

    IF v_target.auth_user_id IS NOT NULL THEN
      BEGIN
        DELETE FROM auth.sessions WHERE user_id = v_target.auth_user_id;
      EXCEPTION WHEN insufficient_privilege OR undefined_table THEN
        NULL;
      END;
    END IF;
  END IF;

  SELECT *
  INTO v_data_row
  FROM public.clinic_data
  WHERE clinic_id = p_clinic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Données de clinique introuvables pour %', p_clinic_id;
  END IF;

  v_next_users := public.build_clinic_users_projection(p_clinic_id);
  v_new_version := COALESCE(v_data_row.version, 1) + 1;

  UPDATE public.clinic_data
  SET database_data = jsonb_set(COALESCE(database_data, '{}'::jsonb), '{users}', v_next_users, true),
      version = v_new_version,
      updated_at = v_now,
      updated_by = p_actor_member_id
  WHERE clinic_id = p_clinic_id;

  INSERT INTO public.clinic_audit_log (
    id, clinic_id, event_type, member_id, device_id, details, created_at
  ) VALUES (
    'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    CASE WHEN v_next_active THEN 'USER_ACTIVATED' ELSE 'USER_DEACTIVATED' END,
    p_actor_member_id,
    v_clean_dev,
    'Statut de @' || v_target.username || ' modifié: ' || CASE WHEN v_next_active THEN 'Actif' ELSE 'Désactivé' END,
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'authUserId', v_target.auth_user_id,
    'username', v_target.username,
    'role', v_target.role,
    'previousIsActive', v_target.is_active,
    'isActive', v_next_active,
    'version', v_new_version
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.begin_clinic_member_deletion_tx(
  p_clinic_id TEXT,
  p_actor_member_id TEXT,
  p_device_id TEXT,
  p_target_member_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clinic public.clinics%ROWTYPE;
  v_actor public.clinic_members%ROWTYPE;
  v_target public.clinic_members%ROWTYPE;
  v_device public.clinic_devices%ROWTYPE;
  v_data_row public.clinic_data%ROWTYPE;
  v_clean_dev TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_clean_target_id TEXT := NULLIF(TRIM(COALESCE(p_target_member_id, '')), '');
  v_remaining_active_admins BIGINT;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_next_users JSONB;
  v_new_version BIGINT;
  v_already_pending BOOLEAN := FALSE;
BEGIN
  IF v_clean_target_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Identifiant utilisateur manquant.');
  END IF;

  SELECT *
  INTO v_clinic
  FROM public.clinics
  WHERE id = p_clinic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Clinique introuvable.');
  END IF;

  PERFORM 1
  FROM public.clinic_members
  WHERE clinic_id = p_clinic_id
  ORDER BY id
  FOR UPDATE;

  SELECT *
  INTO v_actor
  FROM public.clinic_members
  WHERE id = p_actor_member_id
    AND clinic_id = p_clinic_id
    AND is_active = true
    AND pending_deletion = false;

  IF NOT FOUND OR v_actor.role <> 'ADMIN' THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Accès non autorisé. Seul un administrateur actif peut supprimer des utilisateurs.'
    );
  END IF;

  IF v_clean_dev IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 401, 'error', 'Identifiant d''appareil requis.');
  END IF;

  SELECT *
  INTO v_device
  FROM public.clinic_devices
  WHERE clinic_id = p_clinic_id
    AND device_id = v_clean_dev;

  IF NOT FOUND OR v_device.status <> 'active' OR v_device.member_id IS DISTINCT FROM v_actor.id THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 403, 'error', 'Appareil non autorisé.');
  END IF;

  SELECT *
  INTO v_target
  FROM public.clinic_members
  WHERE clinic_id = p_clinic_id
    AND id = v_clean_target_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Utilisateur introuvable.');
  END IF;

  IF v_clinic.owner_admin_user_id IS NOT NULL AND v_clean_target_id = v_clinic.owner_admin_user_id THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 400,
      'error', 'Impossible de supprimer le propriétaire principal de la clinique.'
    );
  END IF;

  IF v_target.role = 'ADMIN' THEN
    SELECT COUNT(*)
    INTO v_remaining_active_admins
    FROM public.clinic_members
    WHERE clinic_id = p_clinic_id
      AND role = 'ADMIN'
      AND is_active = true
      AND pending_deletion = false
      AND id <> v_clean_target_id;

    IF COALESCE(v_remaining_active_admins, 0) < 1 THEN
      RETURN jsonb_build_object(
        'success', false,
        'statusCode', 400,
        'error', 'Impossible de supprimer le dernier administrateur actif de la clinique.'
      );
    END IF;
  END IF;

  v_already_pending := COALESCE(v_target.pending_deletion, FALSE);

  UPDATE public.clinic_members
  SET is_active = false,
      pending_deletion = true,
      deletion_requested_at = COALESCE(deletion_requested_at, v_now),
      deletion_requested_by = COALESCE(deletion_requested_by, p_actor_member_id),
      deletion_last_error = NULL,
      session_revoked_at = COALESCE(session_revoked_at, v_now),
      data_json = jsonb_set(COALESCE(data_json, '{}'::jsonb), '{isActive}', 'false'::jsonb, true),
      updated_at = v_now
  WHERE clinic_id = p_clinic_id
    AND id = v_clean_target_id;

  UPDATE public.clinic_member_sessions
  SET revoked_at = COALESCE(revoked_at, v_now)
  WHERE clinic_id = p_clinic_id
    AND member_id = v_clean_target_id
    AND revoked_at IS NULL;

  UPDATE public.clinic_devices
  SET member_id = NULL
  WHERE clinic_id = p_clinic_id
    AND member_id = v_clean_target_id;

  IF v_target.auth_user_id IS NOT NULL THEN
    BEGIN
      DELETE FROM auth.sessions WHERE user_id = v_target.auth_user_id;
    EXCEPTION WHEN insufficient_privilege OR undefined_table THEN
      NULL;
    END;
  END IF;

  SELECT *
  INTO v_data_row
  FROM public.clinic_data
  WHERE clinic_id = p_clinic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Données de clinique introuvables pour %', p_clinic_id;
  END IF;

  INSERT INTO public.clinic_deleted_records (id, clinic_id, table_name, record_id, deleted_at, deleted_by)
  VALUES (
    'tomb-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    'users',
    v_clean_target_id,
    v_now,
    p_actor_member_id
  )
  ON CONFLICT (clinic_id, table_name, record_id) DO UPDATE SET
    deleted_at = EXCLUDED.deleted_at,
    deleted_by = EXCLUDED.deleted_by;

  v_next_users := public.build_clinic_users_projection(p_clinic_id);
  v_new_version := COALESCE(v_data_row.version, 1) + 1;

  UPDATE public.clinic_data
  SET database_data = jsonb_set(COALESCE(database_data, '{}'::jsonb), '{users}', v_next_users, true),
      version = v_new_version,
      updated_at = v_now,
      updated_by = p_actor_member_id
  WHERE clinic_id = p_clinic_id;

  INSERT INTO public.clinic_audit_log (
    id, clinic_id, event_type, member_id, device_id, details, created_at
  ) VALUES (
    'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    'USER_DELETION_INITIATED',
    p_actor_member_id,
    v_clean_dev,
    'Suppression engagée pour @' || v_target.username || CASE WHEN v_already_pending THEN ' (nouvelle tentative)' ELSE '' END,
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'authUserId', v_target.auth_user_id,
    'username', v_target.username,
    'alreadyPending', v_already_pending,
    'version', v_new_version
  );
END;
$$;

DROP FUNCTION IF EXISTS public.update_clinic_member_password_state_tx(
  TEXT, TEXT, TEXT, TEXT, BOOLEAN, UUID, TEXT, TEXT, TEXT, BOOLEAN
);

CREATE OR REPLACE FUNCTION public.update_clinic_member_password_state_tx(
  p_clinic_id TEXT,
  p_actor_member_id TEXT,
  p_device_id TEXT,
  p_target_member_id TEXT,
  p_requires_password_change BOOLEAN,
  p_auth_user_id UUID DEFAULT NULL,
  p_internal_auth_email TEXT DEFAULT NULL,
  p_audit_event TEXT DEFAULT 'PASSWORD_CHANGED',
  p_audit_details TEXT DEFAULT NULL,
  p_mark_sessions_revoked BOOLEAN DEFAULT FALSE,
  p_preserve_session_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clinic public.clinics%ROWTYPE;
  v_target public.clinic_members%ROWTYPE;
  v_data_row public.clinic_data%ROWTYPE;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_preserve_sid TEXT := NULLIF(TRIM(COALESCE(p_preserve_session_id, '')), '');
  v_next_users JSONB;
  v_new_version BIGINT;
BEGIN
  SELECT *
  INTO v_clinic
  FROM public.clinics
  WHERE id = p_clinic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Clinique introuvable.');
  END IF;

  SELECT *
  INTO v_target
  FROM public.clinic_members
  WHERE clinic_id = p_clinic_id
    AND id = p_target_member_id
  FOR UPDATE;

  IF NOT FOUND OR v_target.pending_deletion = true THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Utilisateur introuvable.');
  END IF;

  UPDATE public.clinic_members
  SET auth_user_id = COALESCE(p_auth_user_id, auth_user_id),
      internal_auth_email = COALESCE(NULLIF(TRIM(p_internal_auth_email), ''), internal_auth_email),
      requires_password_change = COALESCE(p_requires_password_change, FALSE),
      legacy_password_hash = NULL,
      legacy_password_salt = NULL,
      password_migrated_at = COALESCE(password_migrated_at, v_now),
      session_revoked_at = CASE WHEN COALESCE(p_mark_sessions_revoked, FALSE) THEN v_now ELSE session_revoked_at END,
      data_json = jsonb_set(COALESCE(data_json, '{}'::jsonb), '{mustChangePassword}', to_jsonb(COALESCE(p_requires_password_change, FALSE)), true),
      updated_at = v_now
  WHERE clinic_id = p_clinic_id
    AND id = p_target_member_id;

  IF COALESCE(p_mark_sessions_revoked, FALSE) THEN
    UPDATE public.clinic_member_sessions
    SET revoked_at = COALESCE(revoked_at, v_now)
    WHERE clinic_id = p_clinic_id
      AND member_id = p_target_member_id
      AND revoked_at IS NULL;
  ELSIF v_preserve_sid IS NOT NULL THEN
    UPDATE public.clinic_member_sessions
    SET revoked_at = COALESCE(revoked_at, v_now)
    WHERE clinic_id = p_clinic_id
      AND member_id = p_target_member_id
      AND session_id <> v_preserve_sid
      AND revoked_at IS NULL;
  END IF;

  SELECT *
  INTO v_data_row
  FROM public.clinic_data
  WHERE clinic_id = p_clinic_id
  FOR UPDATE;

  v_new_version := COALESCE(v_data_row.version, 1);
  IF FOUND THEN
    v_next_users := public.build_clinic_users_projection(p_clinic_id);
    v_new_version := v_new_version + 1;

    UPDATE public.clinic_data
    SET database_data = jsonb_set(COALESCE(database_data, '{}'::jsonb), '{users}', v_next_users, true),
        version = v_new_version,
        updated_at = v_now,
        updated_by = p_actor_member_id
    WHERE clinic_id = p_clinic_id;
  END IF;

  INSERT INTO public.clinic_audit_log (
    id, clinic_id, event_type, member_id, device_id, details, created_at
  ) VALUES (
    'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    COALESCE(NULLIF(TRIM(p_audit_event), ''), 'PASSWORD_CHANGED'),
    p_actor_member_id,
    NULLIF(TRIM(COALESCE(p_device_id, '')), ''),
    COALESCE(NULLIF(TRIM(p_audit_details), ''), 'Mot de passe mis à jour pour @' || v_target.username),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'version', v_new_version
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Lock Execute Privileges Strictly to service_role
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.register_clinic_member_session_tx(
  TEXT, UUID, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_clinic_member_session_tx(
  TEXT, UUID, TEXT, TEXT, TEXT
) TO service_role;

REVOKE ALL ON FUNCTION public.revoke_clinic_member_session_tx(
  TEXT, TEXT, UUID, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_clinic_member_session_tx(
  TEXT, TEXT, UUID, TEXT, TEXT
) TO service_role;

REVOKE ALL ON FUNCTION public.revoke_clinic_device_sessions_tx(
  TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_clinic_device_sessions_tx(
  TEXT, TEXT
) TO service_role;

REVOKE ALL ON FUNCTION public.toggle_clinic_member_active_tx(
  TEXT, TEXT, TEXT, TEXT, BOOLEAN
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_clinic_member_active_tx(
  TEXT, TEXT, TEXT, TEXT, BOOLEAN
) TO service_role;

REVOKE ALL ON FUNCTION public.begin_clinic_member_deletion_tx(
  TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_clinic_member_deletion_tx(
  TEXT, TEXT, TEXT, TEXT
) TO service_role;

REVOKE ALL ON FUNCTION public.update_clinic_member_password_state_tx(
  TEXT, TEXT, TEXT, TEXT, BOOLEAN, UUID, TEXT, TEXT, TEXT, BOOLEAN, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_clinic_member_password_state_tx(
  TEXT, TEXT, TEXT, TEXT, BOOLEAN, UUID, TEXT, TEXT, TEXT, BOOLEAN, TEXT
) TO service_role;
