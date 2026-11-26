-- ============================================================================
-- MediFlow DZ — Server-Side Session Registry & RLS Session Validation
--
-- SECURITY DESIGN:
--   1. Eliminates reliance on user-mutable Supabase Auth user_metadata for
--      session-to-device binding or session revocation.
--   2. Establishes public.clinic_member_sessions as the authoritative
--      server-side session registry (service_role + SECURITY DEFINER only).
--   3. Enforces active, unrevoked, non-stale server-side session membership
--      across all 5 RLS helper functions.
--   4. Uses clock_timestamp() for monotonic revocation / issuance ordering
--      even when rapid operations execute inside the same second/transaction.
--
-- IMPORTANT: New migration only. Never modifies previously applied migrations.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Create public.clinic_member_sessions Table & Lock Down Direct Access
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.clinic_member_sessions (
  session_id TEXT PRIMARY KEY,
  auth_user_id UUID NOT NULL,
  clinic_id TEXT NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES public.clinic_members(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_clinic_member_sessions_auth_user
  ON public.clinic_member_sessions (auth_user_id);

CREATE INDEX IF NOT EXISTS idx_clinic_member_sessions_member_clinic
  ON public.clinic_member_sessions (member_id, clinic_id);

CREATE INDEX IF NOT EXISTS idx_clinic_member_sessions_clinic_device
  ON public.clinic_member_sessions (clinic_id, device_id);

CREATE INDEX IF NOT EXISTS idx_clinic_member_sessions_revoked_at
  ON public.clinic_member_sessions (revoked_at);

ALTER TABLE public.clinic_member_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_member_sessions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.clinic_member_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.clinic_member_sessions TO service_role;

-- ----------------------------------------------------------------------------
-- 2. Server-Side Session Registry TX RPCs (service_role only)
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
SET search_path = public
AS $$
DECLARE
  v_clean_sid TEXT := NULLIF(TRIM(COALESCE(p_session_id, '')), '');
  v_clean_clinic_id TEXT := NULLIF(TRIM(COALESCE(p_clinic_id, '')), '');
  v_clean_member_id TEXT := NULLIF(TRIM(COALESCE(p_member_id, '')), '');
  v_clean_device_id TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_member public.clinic_members%ROWTYPE;
  v_device public.clinic_devices%ROWTYPE;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_issued_at TIMESTAMPTZ;
BEGIN
  IF v_clean_sid IS NULL
     OR p_auth_user_id IS NULL
     OR v_clean_clinic_id IS NULL
     OR v_clean_member_id IS NULL
     OR v_clean_device_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 400,
      'error', 'Paramètres de session serveur invalides ou incomplets.'
    );
  END IF;

  SELECT *
  INTO v_member
  FROM public.clinic_members
  WHERE id = v_clean_member_id
    AND clinic_id = v_clean_clinic_id
    AND auth_user_id = p_auth_user_id
    AND is_active = true
    AND pending_deletion = false
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Profil employé inactif, introuvable ou non autorisé pour cette session.'
    );
  END IF;

  SELECT *
  INTO v_device
  FROM public.clinic_devices
  WHERE clinic_id = v_clean_clinic_id
    AND device_id = v_clean_device_id;

  IF FOUND THEN
    IF v_device.status = 'revoked' THEN
      RETURN jsonb_build_object(
        'success', false,
        'statusCode', 403,
        'error', 'Cet appareil a été révoqué par l''administrateur de la clinique.'
      );
    END IF;
    IF v_device.status <> 'active' THEN
      RETURN jsonb_build_object(
        'success', false,
        'statusCode', 403,
        'error', 'Appareil non actif pour enregistrer la session.'
      );
    END IF;
  ELSE
    PERFORM 1
    FROM public.clinic_pending_device_authorizations p
    WHERE p.clinic_id = v_clean_clinic_id
      AND p.device_id = v_clean_device_id
      AND p.consumed_at IS NULL
      AND p.expires_at > v_now;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'statusCode', 403,
        'error', 'Appareil non enregistré ou autorisation temporaire manquante pour enregistrer la session.'
      );
    END IF;
  END IF;

  v_issued_at := GREATEST(
    v_now,
    COALESCE(v_member.session_revoked_at + interval '1 millisecond', v_now)
  );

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
    v_clean_sid,
    p_auth_user_id,
    v_clean_clinic_id,
    v_clean_member_id,
    v_clean_device_id,
    v_issued_at,
    NULL,
    v_now,
    v_now
  )
  ON CONFLICT (session_id) DO UPDATE SET
    auth_user_id = EXCLUDED.auth_user_id,
    clinic_id = EXCLUDED.clinic_id,
    member_id = EXCLUDED.member_id,
    device_id = EXCLUDED.device_id,
    issued_at = EXCLUDED.issued_at,
    revoked_at = NULL,
    last_activity_at = v_now;

  RETURN jsonb_build_object(
    'success', true,
    'sessionId', v_clean_sid,
    'issuedAt', v_issued_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_clinic_member_session_by_id_tx(
  p_session_id TEXT,
  p_clinic_id TEXT DEFAULT NULL,
  p_member_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_sid TEXT := NULLIF(TRIM(COALESCE(p_session_id, '')), '');
  v_clean_clinic TEXT := NULLIF(TRIM(COALESCE(p_clinic_id, '')), '');
  v_clean_member TEXT := NULLIF(TRIM(COALESCE(p_member_id, '')), '');
  v_now TIMESTAMPTZ := clock_timestamp();
  v_revoked_count INTEGER := 0;
BEGIN
  IF v_clean_sid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Identifiant de session manquant.');
  END IF;

  UPDATE public.clinic_member_sessions
  SET revoked_at = COALESCE(revoked_at, v_now)
  WHERE session_id = v_clean_sid
    AND (v_clean_clinic IS NULL OR clinic_id = v_clean_clinic)
    AND (v_clean_member IS NULL OR member_id = v_clean_member);

  GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

  RETURN jsonb_build_object(
    'success', true,
    'revokedCount', v_revoked_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_clinic_member_sessions_for_member_tx(
  p_clinic_id TEXT,
  p_member_id TEXT,
  p_preserve_session_id TEXT DEFAULT NULL,
  p_update_member_revoked_at BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_clinic TEXT := NULLIF(TRIM(COALESCE(p_clinic_id, '')), '');
  v_clean_member TEXT := NULLIF(TRIM(COALESCE(p_member_id, '')), '');
  v_preserve_sid TEXT := NULLIF(TRIM(COALESCE(p_preserve_session_id, '')), '');
  v_now TIMESTAMPTZ := clock_timestamp();
  v_revoked_count INTEGER := 0;
BEGIN
  IF v_clean_clinic IS NULL OR v_clean_member IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Identifiants de clinique ou employé manquants.');
  END IF;

  UPDATE public.clinic_member_sessions
  SET revoked_at = COALESCE(revoked_at, v_now)
  WHERE clinic_id = v_clean_clinic
    AND member_id = v_clean_member
    AND (v_preserve_sid IS NULL OR session_id <> v_preserve_sid);

  GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

  IF COALESCE(p_update_member_revoked_at, TRUE) THEN
    UPDATE public.clinic_members
    SET session_revoked_at = v_now,
        updated_at = v_now
    WHERE clinic_id = v_clean_clinic
      AND id = v_clean_member;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'revokedCount', v_revoked_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_clinic_device_and_sessions_tx(
  p_clinic_id TEXT,
  p_actor_member_id TEXT,
  p_actor_device_id TEXT,
  p_target_device_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clinic public.clinics%ROWTYPE;
  v_actor public.clinic_members%ROWTYPE;
  v_actor_device public.clinic_devices%ROWTYPE;
  v_target_device public.clinic_devices%ROWTYPE;
  v_clean_actor_dev TEXT := NULLIF(TRIM(COALESCE(p_actor_device_id, '')), '');
  v_clean_target_dev TEXT := NULLIF(TRIM(COALESCE(p_target_device_id, '')), '');
  v_now TIMESTAMPTZ := clock_timestamp();
  v_revoked_count INTEGER := 0;
BEGIN
  IF v_clean_target_dev IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Identifiant d''appareil manquant.');
  END IF;

  SELECT *
  INTO v_clinic
  FROM public.clinics
  WHERE id = p_clinic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Clinique introuvable.');
  END IF;

  SELECT *
  INTO v_actor
  FROM public.clinic_members
  WHERE id = p_actor_member_id
    AND clinic_id = p_clinic_id
    AND is_active = true
    AND pending_deletion = false
  FOR UPDATE;

  IF NOT FOUND OR v_actor.role <> 'ADMIN' THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Accès non autorisé. Seul l''administrateur peut révoquer un appareil.'
    );
  END IF;

  IF v_clean_actor_dev IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 401, 'error', 'Identifiant d''appareil requis.');
  END IF;

  SELECT *
  INTO v_actor_device
  FROM public.clinic_devices
  WHERE clinic_id = p_clinic_id
    AND device_id = v_clean_actor_dev;

  IF NOT FOUND OR v_actor_device.status <> 'active' OR v_actor_device.member_id IS DISTINCT FROM v_actor.id THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 403, 'error', 'Appareil non autorisé.');
  END IF;

  SELECT *
  INTO v_target_device
  FROM public.clinic_devices
  WHERE clinic_id = p_clinic_id
    AND device_id = v_clean_target_dev
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Appareil introuvable.');
  END IF;

  UPDATE public.clinic_devices
  SET status = 'revoked',
      last_activity_at = v_now
  WHERE clinic_id = p_clinic_id
    AND device_id = v_clean_target_dev;

  UPDATE public.clinic_member_sessions
  SET revoked_at = COALESCE(revoked_at, v_now)
  WHERE clinic_id = p_clinic_id
    AND device_id = v_clean_target_dev
    AND revoked_at IS NULL;

  GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

  INSERT INTO public.clinic_audit_log (
    id, clinic_id, event_type, member_id, device_id, details, created_at
  ) VALUES (
    'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    'DEVICE_REVOKED',
    p_actor_member_id,
    v_clean_actor_dev,
    'Poste ' || v_clean_target_dev || ' révoqué',
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'revokedSessions', v_revoked_count
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Update Employee Lifecycle TX RPCs to Revoke clinic_member_sessions Rows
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
SET search_path = public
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
      session_revoked_at = CASE WHEN v_next_active = false THEN v_now ELSE COALESCE(session_revoked_at, v_now) END,
      data_json = jsonb_set(COALESCE(data_json, '{}'::jsonb), '{isActive}', to_jsonb(v_next_active), true),
      updated_at = v_now
  WHERE clinic_id = p_clinic_id
    AND id = v_clean_target_id;

  -- Revoke existing server-side sessions in clinic_member_sessions (on deactivation, and ensure prior sessions remain revoked on reactivation)
  UPDATE public.clinic_member_sessions
  SET revoked_at = COALESCE(revoked_at, v_now)
  WHERE clinic_id = p_clinic_id
    AND member_id = v_clean_target_id;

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
SET search_path = public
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
    AND member_id = v_clean_target_id;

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

-- Replace 10-arg overload cleanly with 11-arg overload adding p_preserve_session_id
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
SET search_path = public
AS $$
DECLARE
  v_clinic public.clinics%ROWTYPE;
  v_target public.clinic_members%ROWTYPE;
  v_data_row public.clinic_data%ROWTYPE;
  v_preserve_sid TEXT := NULLIF(TRIM(COALESCE(p_preserve_session_id, '')), '');
  v_now TIMESTAMPTZ := clock_timestamp();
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

  IF COALESCE(p_mark_sessions_revoked, FALSE) OR v_preserve_sid IS NOT NULL THEN
    UPDATE public.clinic_member_sessions
    SET revoked_at = COALESCE(revoked_at, v_now)
    WHERE clinic_id = p_clinic_id
      AND member_id = p_target_member_id
      AND (v_preserve_sid IS NULL OR session_id <> v_preserve_sid);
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
-- 4. Lock All Session & Lifecycle TX RPC Execution Strictly to service_role
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.register_clinic_member_session_tx(
  TEXT, UUID, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_clinic_member_session_tx(
  TEXT, UUID, TEXT, TEXT, TEXT
) TO service_role;

REVOKE ALL ON FUNCTION public.revoke_clinic_member_session_by_id_tx(
  TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_clinic_member_session_by_id_tx(
  TEXT, TEXT, TEXT
) TO service_role;

REVOKE ALL ON FUNCTION public.revoke_clinic_member_sessions_for_member_tx(
  TEXT, TEXT, TEXT, BOOLEAN
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_clinic_member_sessions_for_member_tx(
  TEXT, TEXT, TEXT, BOOLEAN
) TO service_role;

REVOKE ALL ON FUNCTION public.revoke_clinic_device_and_sessions_tx(
  TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_clinic_device_and_sessions_tx(
  TEXT, TEXT, TEXT, TEXT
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

-- ----------------------------------------------------------------------------
-- 5. Harden All 5 RLS Helper Functions to Enforce Server-Side Session Registry
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.current_clinic_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.clinic_id
  FROM public.clinic_members m
  WHERE m.auth_user_id = auth.uid()
    AND m.is_active = true
    AND m.pending_deletion = false
    AND EXISTS (
      SELECT 1
      FROM public.clinic_member_sessions s
      WHERE s.session_id = NULLIF(TRIM(COALESCE(auth.jwt() ->> 'session_id', auth.jwt() ->> 'sid', '')), '')
        AND s.auth_user_id = auth.uid()
        AND s.member_id = m.id
        AND s.clinic_id = m.clinic_id
        AND s.revoked_at IS NULL
        AND (
          m.session_revoked_at IS NULL
          OR (
            s.issued_at > m.session_revoked_at
            AND COALESCE(auth.jwt() ->> 'iat', '') ~ '^[0-9]+(\.[0-9]+)?$'
            AND to_timestamp((auth.jwt() ->> 'iat')::double precision) >= date_trunc('second', m.session_revoked_at)
          )
        )
    )
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_member_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id
  FROM public.clinic_members m
  WHERE m.auth_user_id = auth.uid()
    AND m.is_active = true
    AND m.pending_deletion = false
    AND EXISTS (
      SELECT 1
      FROM public.clinic_member_sessions s
      WHERE s.session_id = NULLIF(TRIM(COALESCE(auth.jwt() ->> 'session_id', auth.jwt() ->> 'sid', '')), '')
        AND s.auth_user_id = auth.uid()
        AND s.member_id = m.id
        AND s.clinic_id = m.clinic_id
        AND s.revoked_at IS NULL
        AND (
          m.session_revoked_at IS NULL
          OR (
            s.issued_at > m.session_revoked_at
            AND COALESCE(auth.jwt() ->> 'iat', '') ~ '^[0-9]+(\.[0-9]+)?$'
            AND to_timestamp((auth.jwt() ->> 'iat')::double precision) >= date_trunc('second', m.session_revoked_at)
          )
        )
    )
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_member_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.role
  FROM public.clinic_members m
  WHERE m.auth_user_id = auth.uid()
    AND m.is_active = true
    AND m.pending_deletion = false
    AND EXISTS (
      SELECT 1
      FROM public.clinic_member_sessions s
      WHERE s.session_id = NULLIF(TRIM(COALESCE(auth.jwt() ->> 'session_id', auth.jwt() ->> 'sid', '')), '')
        AND s.auth_user_id = auth.uid()
        AND s.member_id = m.id
        AND s.clinic_id = m.clinic_id
        AND s.revoked_at IS NULL
        AND (
          m.session_revoked_at IS NULL
          OR (
            s.issued_at > m.session_revoked_at
            AND COALESCE(auth.jwt() ->> 'iat', '') ~ '^[0-9]+(\.[0-9]+)?$'
            AND to_timestamp((auth.jwt() ->> 'iat')::double precision) >= date_trunc('second', m.session_revoked_at)
          )
        )
    )
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_clinic_member()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.clinic_members m
    WHERE m.auth_user_id = auth.uid()
      AND m.is_active = true
      AND m.pending_deletion = false
      AND EXISTS (
        SELECT 1
        FROM public.clinic_member_sessions s
        WHERE s.session_id = NULLIF(TRIM(COALESCE(auth.jwt() ->> 'session_id', auth.jwt() ->> 'sid', '')), '')
          AND s.auth_user_id = auth.uid()
          AND s.member_id = m.id
          AND s.clinic_id = m.clinic_id
          AND s.revoked_at IS NULL
          AND (
            m.session_revoked_at IS NULL
            OR (
              s.issued_at > m.session_revoked_at
              AND COALESCE(auth.jwt() ->> 'iat', '') ~ '^[0-9]+(\.[0-9]+)?$'
              AND to_timestamp((auth.jwt() ->> 'iat')::double precision) >= date_trunc('second', m.session_revoked_at)
            )
          )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_clinic_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.clinic_members m
    WHERE m.auth_user_id = auth.uid()
      AND m.is_active = true
      AND m.pending_deletion = false
      AND m.role = 'ADMIN'
      AND EXISTS (
        SELECT 1
        FROM public.clinic_member_sessions s
        WHERE s.session_id = NULLIF(TRIM(COALESCE(auth.jwt() ->> 'session_id', auth.jwt() ->> 'sid', '')), '')
          AND s.auth_user_id = auth.uid()
          AND s.member_id = m.id
          AND s.clinic_id = m.clinic_id
          AND s.revoked_at IS NULL
          AND (
            m.session_revoked_at IS NULL
            OR (
              s.issued_at > m.session_revoked_at
              AND COALESCE(auth.jwt() ->> 'iat', '') ~ '^[0-9]+(\.[0-9]+)?$'
              AND to_timestamp((auth.jwt() ->> 'iat')::double precision) >= date_trunc('second', m.session_revoked_at)
            )
          )
      )
  );
$$;
