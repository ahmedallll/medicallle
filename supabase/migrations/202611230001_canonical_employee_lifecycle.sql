-- ============================================================================
-- MediFlow DZ — Canonical Employee Lifecycle, Atomic Concurrency Locks &
-- Case-Insensitive Username Uniqueness
--
-- IMPORTANT: New migration only. Never modifies previously applied migrations.
-- Preserves existing clinic & license semantics:
--   ONE COMMERCIAL LICENCE = ONE CLINIC = MULTIPLE EMPLOYEES = MULTIPLE DEVICES
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extend public.clinic_members for Retryable Auth Deletion & Session Revoke
-- ----------------------------------------------------------------------------

ALTER TABLE public.clinic_members
  ADD COLUMN IF NOT EXISTS pending_deletion BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.clinic_members
  ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ;

ALTER TABLE public.clinic_members
  ADD COLUMN IF NOT EXISTS deletion_requested_by TEXT;

ALTER TABLE public.clinic_members
  ADD COLUMN IF NOT EXISTS deletion_last_error TEXT;

ALTER TABLE public.clinic_members
  ADD COLUMN IF NOT EXISTS session_revoked_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_clinic_members_pending_deletion_inactive'
      AND conrelid = 'public.clinic_members'::regclass
  ) THEN
    ALTER TABLE public.clinic_members
      ADD CONSTRAINT chk_clinic_members_pending_deletion_inactive
      CHECK (pending_deletion = false OR is_active = false);
  END IF;
END $$;

-- Guard before creating unique functional index on (clinic_id, LOWER(username))
DO $$
DECLARE
  v_dup RECORD;
BEGIN
  SELECT clinic_id, LOWER(username) AS lower_username, COUNT(*) AS cnt
  INTO v_dup
  FROM public.clinic_members
  GROUP BY clinic_id, LOWER(username)
  HAVING COUNT(*) > 1
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION
      'Doublon d''identifiant détecté dans clinic_members (clinic_id=%, username=%, count=%). Résolvez le doublon avant d''appliquer l''index unique insensible à la casse.',
      v_dup.clinic_id, v_dup.lower_username, v_dup.cnt;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_clinic_members_clinic_lower_username
  ON public.clinic_members (clinic_id, LOWER(username));

-- Re-affirm column-level read restrictions so internal cleanup/hash columns remain inaccessible to clients
REVOKE SELECT ON public.clinic_members FROM authenticated;
GRANT SELECT (
  id, clinic_id, auth_user_id, username, display_name, role,
  is_active, requires_password_change, password_migrated_at, data_json, created_at, updated_at
) ON public.clinic_members TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Harden RLS Helper Functions to Reject Pending-Deletion Accounts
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
    AND (
      m.session_revoked_at IS NULL
      OR (
        COALESCE(auth.jwt() ->> 'iat', '') ~ '^[0-9]+(\.[0-9]+)?$'
        AND to_timestamp((auth.jwt() ->> 'iat')::double precision) > m.session_revoked_at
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
    AND (
      m.session_revoked_at IS NULL
      OR (
        COALESCE(auth.jwt() ->> 'iat', '') ~ '^[0-9]+(\.[0-9]+)?$'
        AND to_timestamp((auth.jwt() ->> 'iat')::double precision) > m.session_revoked_at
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
    AND (
      m.session_revoked_at IS NULL
      OR (
        COALESCE(auth.jwt() ->> 'iat', '') ~ '^[0-9]+(\.[0-9]+)?$'
        AND to_timestamp((auth.jwt() ->> 'iat')::double precision) > m.session_revoked_at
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
      AND (
        m.session_revoked_at IS NULL
        OR (
          COALESCE(auth.jwt() ->> 'iat', '') ~ '^[0-9]+(\.[0-9]+)?$'
          AND to_timestamp((auth.jwt() ->> 'iat')::double precision) > m.session_revoked_at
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
      AND (
        m.session_revoked_at IS NULL
        OR (
          COALESCE(auth.jwt() ->> 'iat', '') ~ '^[0-9]+(\.[0-9]+)?$'
          AND to_timestamp((auth.jwt() ->> 'iat')::double precision) > m.session_revoked_at
        )
      )
  );
$$;

-- ----------------------------------------------------------------------------
-- 2b. Harden strip_sensitive_user_fields & Canonical Projection Builder
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.strip_sensitive_user_fields(p_users JSONB)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT jsonb_agg(
        elem - ARRAY[
          'password',
          'passwordHash',
          'password_hash',
          'salt',
          'passwordSalt',
          'password_salt',
          'legacyPasswordHash',
          'legacy_password_hash',
          'legacyPasswordSalt',
          'legacy_password_salt',
          'internalAuthEmail',
          'internal_auth_email',
          'authUserId',
          'auth_user_id',
          'sessionDevices',
          'session_devices',
          'sessionsInvalidatedAt',
          'sessions_invalidated_at',
          'boundDeviceId',
          'bound_device_id',
          'sessionRevokedAt',
          'session_revoked_at',
          'pendingDeletion',
          'pending_deletion',
          'deletionRequestedAt',
          'deletion_requested_at',
          'deletionRequestedBy',
          'deletion_requested_by',
          'deletionLastError',
          'deletion_last_error',
          'recoveryCode',
          'recovery_code',
          'emergencyRecoveryCode',
          'token',
          'accessToken',
          'access_token',
          'refreshToken',
          'refresh_token',
          'temporaryToken',
          'temporary_token',
          'passwordMigratedAt',
          'password_migrated_at'
        ]::text[]
      )
      FROM jsonb_array_elements(COALESCE(p_users, '[]'::jsonb)) AS elem
      WHERE jsonb_typeof(elem) = 'object' AND COALESCE(elem->>'id', '') <> ''
    ),
    '[]'::jsonb
  );
$$;

CREATE OR REPLACE FUNCTION public.build_clinic_users_projection(p_clinic_id TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.strip_sensitive_user_fields(
    COALESCE(
      (
        SELECT jsonb_agg(
          (
            COALESCE(m.data_json, '{}'::jsonb) || jsonb_build_object(
              'id', m.id,
              'username', m.username,
              'displayName', m.display_name,
              'role', m.role,
              'isActive', m.is_active,
              'mustChangePassword', m.requires_password_change,
              'createdAt', COALESCE(
                NULLIF(m.data_json->>'createdAt', ''),
                to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              ),
              'updatedAt', to_char(m.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            )
          )
          ORDER BY m.created_at ASC, m.id ASC
        )
        FROM public.clinic_members m
        WHERE m.clinic_id = p_clinic_id
          AND m.pending_deletion = false
      ),
      '[]'::jsonb
    )
  );
$$;

-- ----------------------------------------------------------------------------
-- 3. Atomic Employee Creation TX
--    - Locks clinic row FOR UPDATE before checking actor & uniqueness
--    - Verifies active ADMIN actor & active member-bound device
--    - Enforces case-insensitive username uniqueness in clinic_members
--    - Updates clinic_data.database_data->users projection preserving all other fields
--    - Records audit log atomically
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_clinic_member_tx(
  p_clinic_id TEXT,
  p_actor_member_id TEXT,
  p_device_id TEXT,
  p_new_member_id TEXT,
  p_auth_user_id UUID,
  p_internal_auth_email TEXT,
  p_username TEXT,
  p_display_name TEXT,
  p_role TEXT,
  p_requires_password_change BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clinic public.clinics%ROWTYPE;
  v_actor public.clinic_members%ROWTYPE;
  v_device public.clinic_devices%ROWTYPE;
  v_data_row public.clinic_data%ROWTYPE;
  v_clean_username TEXT := LOWER(TRIM(COALESCE(p_username, '')));
  v_clean_role TEXT := UPPER(TRIM(COALESCE(p_role, '')));
  v_clean_display TEXT := COALESCE(NULLIF(TRIM(COALESCE(p_display_name, '')), ''), LOWER(TRIM(COALESCE(p_username, ''))));
  v_clean_dev TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_clean_new_id TEXT := NULLIF(TRIM(COALESCE(p_new_member_id, '')), '');
  v_clean_email TEXT := NULLIF(TRIM(COALESCE(p_internal_auth_email, '')), '');
  v_req_pwd BOOLEAN := COALESCE(p_requires_password_change, FALSE);
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_now_iso TEXT;
  v_user_obj JSONB;
  v_existing_users JSONB;
  v_next_users JSONB;
  v_new_version BIGINT;
BEGIN
  IF v_clean_new_id IS NULL OR v_clean_username = '' OR p_auth_user_id IS NULL OR v_clean_email IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 400,
      'error', 'Paramètres de création utilisateur invalides ou incomplets.'
    );
  END IF;

  IF v_clean_role NOT IN ('ADMIN', 'DOCTOR', 'SECRETARY') THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 400,
      'error', 'Rôle utilisateur invalide.'
    );
  END IF;

  -- Lock clinic row first for deterministic concurrency ordering
  SELECT *
  INTO v_clinic
  FROM public.clinics
  WHERE id = p_clinic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 404,
      'error', 'Clinique introuvable.'
    );
  END IF;

  -- Verify active non-pending-deletion ADMIN actor inside DB TX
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
      'error', 'Accès non autorisé. Seul un administrateur actif peut créer des utilisateurs.'
    );
  END IF;

  IF v_clean_dev IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 401,
      'error', 'Identifiant d''appareil requis.'
    );
  END IF;

  SELECT *
  INTO v_device
  FROM public.clinic_devices
  WHERE clinic_id = p_clinic_id
    AND device_id = v_clean_dev;

  IF NOT FOUND OR v_device.status <> 'active' OR v_device.member_id IS DISTINCT FROM v_actor.id THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Appareil non autorisé pour cette opération.'
    );
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.clinic_members
    WHERE clinic_id = p_clinic_id
      AND LOWER(username) = v_clean_username
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 409,
      'conflict', true,
      'error', 'Ce nom d''utilisateur existe déjà dans cette clinique.'
    );
  END IF;

  v_now_iso := to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_user_obj := jsonb_build_object(
    'id', v_clean_new_id,
    'username', v_clean_username,
    'displayName', v_clean_display,
    'role', v_clean_role,
    'isActive', true,
    'mustChangePassword', v_req_pwd,
    'createdAt', v_now_iso
  );

  BEGIN
    INSERT INTO public.clinic_members (
      id,
      clinic_id,
      auth_user_id,
      internal_auth_email,
      username,
      display_name,
      role,
      is_active,
      pending_deletion,
      requires_password_change,
      password_migrated_at,
      data_json,
      created_at,
      updated_at
    ) VALUES (
      v_clean_new_id,
      p_clinic_id,
      p_auth_user_id,
      v_clean_email,
      v_clean_username,
      v_clean_display,
      v_clean_role,
      true,
      false,
      v_req_pwd,
      v_now,
      v_user_obj,
      v_now,
      v_now
    );
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 409,
      'conflict', true,
      'error', 'Ce nom d''utilisateur existe déjà dans cette clinique.'
    );
  END;

  DELETE FROM public.clinic_deleted_records
  WHERE clinic_id = p_clinic_id
    AND table_name = 'users'
    AND record_id = v_clean_new_id;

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
    'USER_CREATED',
    p_actor_member_id,
    v_clean_dev,
    'Utilisateur @' || v_clean_username || ' (' || v_clean_role || ') créé',
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'user', v_user_obj,
    'version', v_new_version
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Atomic Employee Activation / Deactivation TX
--    - Locks clinic row & all clinic_members rows in deterministic order
--    - Re-checks active ADMIN actor & device inside DB TX
--    - Blocks deactivating clinic owner or last active ADMIN concurrently
--    - Updates sanitized users projection preserving all other clinic_data fields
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
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_existing_users JSONB;
  v_next_users JSONB;
  v_found_in_proj BOOLEAN := FALSE;
  v_target_proj JSONB;
  v_new_version BIGINT;
BEGIN
  IF v_clean_target_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Identifiant utilisateur manquant.');
  END IF;

  -- Lock clinic row first, then all clinic member rows in deterministic order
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

-- ----------------------------------------------------------------------------
-- 5. Atomic Employee Deletion Lifecycle RPCs
--    Step A: begin_clinic_member_deletion_tx
--      - Locks clinic + clinic_members FOR UPDATE
--      - Verifies active ADMIN actor & owner / last-admin protection
--      - Immediately revokes access (is_active=false, pending_deletion=true,
--        session_revoked_at=now, clears clinic_devices.member_id binding)
--      - Removes employee from clinic_data.database_data->users projection & writes tombstone
--    Step B (TS Handler): Invalidates sessions & calls auth.admin.deleteUser
--    Step C: finalize_clinic_member_deletion_tx (only after Auth deletion succeeds)
--      - Deletes clinic_members row & records USER_DELETED audit event
--    Step C-alt: record_clinic_member_deletion_error_tx (if Auth deletion fails)
--      - Retains inactive pending_deletion row for retry & logs failure
-- ----------------------------------------------------------------------------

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
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_existing_users JSONB;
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

  -- Revoke application access & mark cleanup pending immediately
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

  -- Transactionally remove employee from clinic_data.database_data->users projection & add tombstone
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

CREATE OR REPLACE FUNCTION public.finalize_clinic_member_deletion_tx(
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
  v_clean_dev TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_clean_target_id TEXT := NULLIF(TRIM(COALESCE(p_target_member_id, '')), '');
  v_now TIMESTAMPTZ := timezone('utc', now());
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
    RETURN jsonb_build_object('success', false, 'statusCode', 403, 'error', 'Accès non autorisé.');
  END IF;

  SELECT *
  INTO v_target
  FROM public.clinic_members
  WHERE clinic_id = p_clinic_id
    AND id = v_clean_target_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Utilisateur introuvable.');
  END IF;

  IF v_target.pending_deletion <> true THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 409,
      'error', 'Le compte n''est pas dans un état de suppression en attente.'
    );
  END IF;

  IF v_clinic.owner_admin_user_id IS NOT NULL AND v_clean_target_id = v_clinic.owner_admin_user_id THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Propriétaire protégé.');
  END IF;

  DELETE FROM public.clinic_members
  WHERE clinic_id = p_clinic_id
    AND id = v_clean_target_id;

  INSERT INTO public.clinic_audit_log (
    id, clinic_id, event_type, member_id, device_id, details, created_at
  ) VALUES (
    'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    'USER_DELETED',
    p_actor_member_id,
    v_clean_dev,
    'Utilisateur @' || v_target.username || ' supprimé définitivement',
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'username', v_target.username
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_clinic_member_deletion_error_tx(
  p_clinic_id TEXT,
  p_actor_member_id TEXT,
  p_device_id TEXT,
  p_target_member_id TEXT,
  p_error TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_clean_err TEXT := LEFT(COALESCE(NULLIF(TRIM(p_error), ''), 'Erreur de suppression Supabase Auth'), 500);
BEGIN
  UPDATE public.clinic_members
  SET deletion_last_error = v_clean_err,
      updated_at = v_now
  WHERE clinic_id = p_clinic_id
    AND id = p_target_member_id
    AND pending_deletion = true;

  INSERT INTO public.clinic_audit_log (
    id, clinic_id, event_type, member_id, device_id, details, created_at
  ) VALUES (
    'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    'USER_DELETION_AUTH_FAILED',
    p_actor_member_id,
    NULLIF(TRIM(COALESCE(p_device_id, '')), ''),
    'Échec suppression Auth pour ' || COALESCE(p_target_member_id, '') || ' : ' || v_clean_err,
    v_now
  );

  RETURN jsonb_build_object('success', true);
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Atomic Password State & Projection Update TX
--    Updates requires_password_change, Auth identifiers if newly linked,
--    clinic_data.database_data->users projection, and audit log inside one TX.
-- ----------------------------------------------------------------------------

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
  p_mark_sessions_revoked BOOLEAN DEFAULT FALSE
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
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_existing_users JSONB;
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
-- 7. Harden Lock Ordering in sync_clinic_data_atomic & delete_clinic_record_atomic
--    Always lock clinics -> clinic_members (ORDER BY id) -> clinic_data FOR UPDATE
--    before checking owner/active ADMIN counts so concurrent requests serialize cleanly.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sync_clinic_data_atomic(
  p_clinic_id TEXT,
  p_member_id TEXT,
  p_role TEXT,
  p_device_id TEXT,
  p_base_version BIGINT,
  p_strict BOOLEAN,
  p_incoming_db JSONB,
  p_deleted_records JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.clinic_data%ROWTYPE;
  v_member public.clinic_members%ROWTYPE;
  v_device public.clinic_devices%ROWTYPE;
  v_actor_role TEXT;
  v_owner_admin_id TEXT;
  v_clean_dev TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_current_version BIGINT;
  v_current_db JSONB;
  v_is_stale BOOLEAN := FALSE;
  v_merged JSONB;
  v_new_version BIGINT;
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_keys TEXT[] := ARRAY[
    'patients',
    'consultations',
    'prescriptions',
    'medications',
    'appointments',
    'waitingQueue',
    'medicalDocuments',
    'medicalActs',
    'billingRecords',
    'internalMessages',
    'patientMedicalHistories',
    'patientVitalEntries',
    'clinicalTemplates',
    'medicalAttachments',
    'labCatalogues',
    'labPanels'
  ];
  v_key TEXT;
  v_del_elem JSONB;
  v_rec_id TEXT;
  v_tbl TEXT;
  v_deleted_out JSONB := '[]'::jsonb;
BEGIN
  -- 0. Acquire clinic row lock FIRST for deterministic concurrency ordering
  SELECT owner_admin_user_id
  INTO v_owner_admin_id
  FROM public.clinics
  WHERE id = p_clinic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Clinique introuvable.');
  END IF;

  -- 1. Verify active non-pending-deletion member & derive authoritative DB role
  SELECT *
  INTO v_member
  FROM public.clinic_members
  WHERE id = p_member_id
    AND clinic_id = p_clinic_id
    AND is_active = true
    AND pending_deletion = false;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Membre de clinique inactif ou introuvable.');
  END IF;

  v_actor_role := v_member.role;
  IF NULLIF(UPPER(TRIM(COALESCE(p_role, ''))), '') IS NOT NULL
     AND UPPER(TRIM(p_role)) <> v_actor_role THEN
    RETURN jsonb_build_object('success', false, 'error', 'Incohérence de rôle utilisateur détectée.');
  END IF;

  -- 2. Verify active, member-bound device
  IF v_clean_dev IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Identifiant d''appareil requis pour la synchronisation.');
  END IF;

  SELECT *
  INTO v_device
  FROM public.clinic_devices
  WHERE clinic_id = p_clinic_id
    AND device_id = v_clean_dev;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Appareil non enregistré pour cette clinique.');
  END IF;

  IF v_device.status <> 'active' THEN
    RETURN jsonb_build_object('success', false, 'isRevoked', (v_device.status = 'revoked'), 'error', 'Appareil révoqué ou inactif.');
  END IF;

  IF v_device.member_id IS DISTINCT FROM v_member.id THEN
    RETURN jsonb_build_object('success', false, 'error', 'Appareil associé à un autre utilisateur.');
  END IF;

  -- 3. Lock clinic_data row
  SELECT *
  INTO v_row
  FROM public.clinic_data
  WHERE clinic_id = p_clinic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Données de clinique introuvables.');
  END IF;

  v_current_version := COALESCE(v_row.version, 1);
  v_current_db := v_row.database_data;

  IF p_base_version IS NOT NULL THEN
    IF p_base_version < 1 OR p_base_version > v_current_version THEN
      RETURN jsonb_build_object(
        'success', false,
        'conflict', true,
        'currentVersion', v_current_version,
        'error', 'Version de synchronisation invalide ou obsolète.'
      );
    END IF;
    IF p_base_version < v_current_version THEN
      IF p_strict THEN
        RETURN jsonb_build_object(
          'success', false,
          'conflict', true,
          'currentVersion', v_current_version,
          'data', v_current_db,
          'error', 'Conflit de version détecté. Les données ont été modifiées par un autre poste.'
        );
      END IF;
      v_is_stale := TRUE;
    END IF;
  END IF;

  -- 4. Validate ALL deletion tombstones BEFORE writing anything (never allow 'users' tombstones in sync)
  IF jsonb_typeof(p_deleted_records) = 'array' THEN
    FOR v_del_elem IN SELECT * FROM jsonb_array_elements(p_deleted_records)
    LOOP
      v_rec_id := NULLIF(TRIM(COALESCE(v_del_elem->>'recordId', v_del_elem->>'id', '')), '');
      v_tbl := public.normalize_sync_table_name(COALESCE(v_del_elem->>'tableName', v_del_elem->>'module', ''));

      IF v_rec_id IS NULL OR v_tbl = '' OR NOT public.is_allowed_sync_table(v_tbl) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Table ou identifiant de suppression invalide.');
      END IF;

      IF v_tbl = 'users' THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'La suppression d''un compte employé doit passer exclusivement par le cycle de vie dédié (/users/delete).'
        );
      END IF;

      IF v_actor_role = 'SECRETARY' AND v_tbl IN ('consultations', 'prescriptions', 'clinicalTemplates') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Accès refusé : Le rôle Secrétaire ne peut pas supprimer ces enregistrements.');
      END IF;
    END LOOP;

    -- Persist validated tombstones
    FOR v_del_elem IN SELECT * FROM jsonb_array_elements(p_deleted_records)
    LOOP
      v_rec_id := NULLIF(TRIM(COALESCE(v_del_elem->>'recordId', v_del_elem->>'id', '')), '');
      v_tbl := public.normalize_sync_table_name(COALESCE(v_del_elem->>'tableName', v_del_elem->>'module', ''));
      INSERT INTO public.clinic_deleted_records (id, clinic_id, table_name, record_id, deleted_at, deleted_by)
      VALUES (
        'tomb-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
        p_clinic_id,
        v_tbl,
        v_rec_id,
        v_now,
        p_member_id
      )
      ON CONFLICT (clinic_id, table_name, record_id) DO UPDATE SET
        deleted_at = EXCLUDED.deleted_at,
        deleted_by = EXCLUDED.deleted_by;
    END LOOP;
  END IF;

  -- 5. Merge arrays with authoritative RBAC enforcement; NEVER accept incoming users array
  v_merged := COALESCE(v_current_db, '{}'::jsonb);

  FOREACH v_key IN ARRAY v_keys
  LOOP
    IF v_actor_role = 'SECRETARY' AND v_key IN ('consultations', 'prescriptions', 'clinicalTemplates') AND v_current_db ? v_key THEN
      v_merged := jsonb_set(v_merged, ARRAY[v_key], COALESCE(v_current_db->v_key, '[]'::jsonb));
    ELSE
      v_merged := jsonb_set(
        v_merged,
        ARRAY[v_key],
        public.merge_clinic_jsonb_array(
          p_clinic_id,
          v_key,
          v_current_db->v_key,
          p_incoming_db->v_key,
          v_is_stale
        )
      );
    END IF;
  END LOOP;

  -- Always derive sanitized users projection strictly from authoritative clinic_members
  v_merged := jsonb_set(v_merged, '{users}', public.build_clinic_users_projection(p_clinic_id), true);

  IF v_actor_role = 'ADMIN' AND p_incoming_db ? 'settings' AND jsonb_typeof(p_incoming_db->'settings') = 'object' THEN
    v_merged := jsonb_set(
      v_merged,
      '{settings}',
      COALESCE(v_current_db->'settings', '{}'::jsonb) || (p_incoming_db->'settings')
    );
  ELSIF v_current_db ? 'settings' THEN
    v_merged := jsonb_set(v_merged, '{settings}', v_current_db->'settings');
  END IF;

  v_new_version := v_current_version + 1;

  UPDATE public.clinic_data
  SET database_data = v_merged,
      version = v_new_version,
      updated_at = v_now,
      updated_by = p_member_id
  WHERE clinic_id = p_clinic_id;

  UPDATE public.clinic_devices
  SET last_activity_at = v_now
  WHERE clinic_id = p_clinic_id AND device_id = v_clean_dev;

  INSERT INTO public.clinic_audit_log (id, clinic_id, event_type, member_id, device_id, details, created_at)
  VALUES (
    'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    'DATA_SYNC',
    p_member_id,
    v_clean_dev,
    'Données cliniques synchronisées (v' || v_new_version::text || ')',
    v_now
  );

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'tableName', table_name,
        'recordId', record_id,
        'deletedAt', deleted_at
      )
    ),
    '[]'::jsonb
  )
  INTO v_deleted_out
  FROM public.clinic_deleted_records
  WHERE clinic_id = p_clinic_id;

  RETURN jsonb_build_object(
    'success', true,
    'version', v_new_version,
    'data', v_merged,
    'deletedRecords', v_deleted_out
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_clinic_record_atomic(
  p_clinic_id TEXT,
  p_member_id TEXT,
  p_device_id TEXT,
  p_table_name TEXT,
  p_record_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.clinic_data%ROWTYPE;
  v_member public.clinic_members%ROWTYPE;
  v_device public.clinic_devices%ROWTYPE;
  v_tbl TEXT := public.normalize_sync_table_name(p_table_name);
  v_rec_id TEXT := TRIM(COALESCE(p_record_id, ''));
  v_clean_dev TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_actor_role TEXT;
  v_owner_admin_id TEXT;
  v_target_role TEXT;
  v_active_admin_count BIGINT;
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_new_version BIGINT;
  v_updated_db JSONB;
  v_filtered JSONB;
BEGIN
  IF v_tbl = '' OR v_rec_id = '' OR NOT public.is_allowed_sync_table(v_tbl) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Paramètres ou table de suppression invalides.');
  END IF;

  IF v_tbl = 'users' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'La suppression d''un compte employé doit passer exclusivement par begin_clinic_member_deletion_tx et finalize_clinic_member_deletion_tx.'
    );
  END IF;

  -- Lock clinic row FIRST for deterministic concurrency ordering
  SELECT owner_admin_user_id
  INTO v_owner_admin_id
  FROM public.clinics
  WHERE id = p_clinic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Clinique introuvable.');
  END IF;

  SELECT *
  INTO v_member
  FROM public.clinic_members
  WHERE id = p_member_id
    AND clinic_id = p_clinic_id
    AND is_active = true
    AND pending_deletion = false;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Membre de clinique inactif ou introuvable.');
  END IF;

  v_actor_role := v_member.role;

  IF v_clean_dev IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Identifiant d''appareil requis.');
  END IF;

  SELECT *
  INTO v_device
  FROM public.clinic_devices
  WHERE clinic_id = p_clinic_id
    AND device_id = v_clean_dev;

  IF NOT FOUND OR v_device.status <> 'active' OR v_device.member_id IS DISTINCT FROM v_member.id THEN
    RETURN jsonb_build_object('success', false, 'error', 'Appareil non autorisé pour cette suppression.');
  END IF;

  IF v_actor_role = 'SECRETARY' AND v_tbl IN ('consultations', 'prescriptions', 'clinicalTemplates') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Accès refusé : Le rôle Secrétaire ne peut pas supprimer de dossiers médicaux.');
  END IF;

  SELECT *
  INTO v_row
  FROM public.clinic_data
  WHERE clinic_id = p_clinic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Clinique introuvable.');
  END IF;

  INSERT INTO public.clinic_deleted_records (id, clinic_id, table_name, record_id, deleted_at, deleted_by)
  VALUES (
    'tomb-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    v_tbl,
    v_rec_id,
    v_now,
    p_member_id
  )
  ON CONFLICT (clinic_id, table_name, record_id) DO UPDATE SET
    deleted_at = EXCLUDED.deleted_at,
    deleted_by = EXCLUDED.deleted_by;

  v_updated_db := v_row.database_data;
  IF v_updated_db ? v_tbl AND jsonb_typeof(v_updated_db->v_tbl) = 'array' THEN
    SELECT COALESCE(
      jsonb_agg(elem),
      '[]'::jsonb
    )
    INTO v_filtered
    FROM jsonb_array_elements(v_updated_db->v_tbl) AS elem
    WHERE COALESCE(elem->>'id', '') <> v_rec_id;

    v_updated_db := jsonb_set(v_updated_db, ARRAY[v_tbl], v_filtered);
  END IF;

  v_new_version := COALESCE(v_row.version, 1) + 1;

  UPDATE public.clinic_data
  SET database_data = v_updated_db,
      version = v_new_version,
      updated_at = v_now,
      updated_by = p_member_id
  WHERE clinic_id = p_clinic_id;

  INSERT INTO public.clinic_audit_log (id, clinic_id, event_type, member_id, device_id, details, created_at)
  VALUES (
    'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    'RECORD_PERMANENTLY_DELETED',
    p_member_id,
    v_clean_dev,
    v_tbl || ':' || v_rec_id,
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'version', v_new_version
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Restrict Execution of All New / Hardened TX RPCs to service_role Only
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.create_clinic_member_tx(
  TEXT, TEXT, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_clinic_member_tx(
  TEXT, TEXT, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN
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

REVOKE ALL ON FUNCTION public.finalize_clinic_member_deletion_tx(
  TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_clinic_member_deletion_tx(
  TEXT, TEXT, TEXT, TEXT
) TO service_role;

REVOKE ALL ON FUNCTION public.record_clinic_member_deletion_error_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_clinic_member_deletion_error_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT
) TO service_role;

REVOKE ALL ON FUNCTION public.update_clinic_member_password_state_tx(
  TEXT, TEXT, TEXT, TEXT, BOOLEAN, UUID, TEXT, TEXT, TEXT, BOOLEAN
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_clinic_member_password_state_tx(
  TEXT, TEXT, TEXT, TEXT, BOOLEAN, UUID, TEXT, TEXT, TEXT, BOOLEAN
) TO service_role;

REVOKE ALL ON FUNCTION public.sync_clinic_data_atomic(
  TEXT, TEXT, TEXT, TEXT, BIGINT, BOOLEAN, JSONB, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_clinic_data_atomic(
  TEXT, TEXT, TEXT, TEXT, BIGINT, BOOLEAN, JSONB, JSONB
) TO service_role;

REVOKE ALL ON FUNCTION public.build_clinic_users_projection(
  TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.build_clinic_users_projection(
  TEXT
) TO service_role;

REVOKE ALL ON FUNCTION public.delete_clinic_record_atomic(
  TEXT, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_clinic_record_atomic(
  TEXT, TEXT, TEXT, TEXT, TEXT
) TO service_role;
