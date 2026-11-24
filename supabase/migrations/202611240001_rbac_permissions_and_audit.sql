-- ============================================================================
-- MediFlow DZ — Granular Role-Based Access Control (RBAC), Custom Member
-- Permissions, and Access Audit Trail
--
-- IMPORTANT: New migration only. Never modifies previously applied migrations.
-- Preserves existing clinic & license semantics:
--   ONE COMMERCIAL LICENCE = ONE CLINIC = MULTIPLE EMPLOYEES = MULTIPLE DEVICES
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extend public.clinic_members with per-member permissions_json overrides
-- ----------------------------------------------------------------------------

ALTER TABLE public.clinic_members
  ADD COLUMN IF NOT EXISTS permissions_json JSONB DEFAULT NULL;

-- Re-affirm column-level read restrictions so authenticated users can read
-- permissions_json while internal auth/password/cleanup columns stay protected
REVOKE SELECT ON public.clinic_members FROM authenticated;
GRANT SELECT (
  id, clinic_id, auth_user_id, username, display_name, role, permissions_json,
  is_active, requires_password_change, password_migrated_at, data_json, created_at, updated_at
) ON public.clinic_members TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Canonical Role Defaults & Effective Permission Resolver Functions
--    Mirrors src/utils/rbac.ts, electron/rbac.cjs & _shared/rbac.ts exactly
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.default_role_permissions_jsonb(p_role TEXT)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role TEXT := UPPER(TRIM(COALESCE(p_role, 'SECRETARY')));
BEGIN
  IF v_role = 'ADMIN' THEN
    RETURN jsonb_build_object(
      'patients.view', true,
      'patients.create', true,
      'patients.edit', true,
      'patients.archive', true,
      'patients.delete', true,
      'appointments.view', true,
      'appointments.create', true,
      'appointments.edit', true,
      'appointments.delete', true,
      'waiting_room.view', true,
      'waiting_room.manage', true,
      'consultations.view', true,
      'consultations.create', true,
      'consultations.edit', true,
      'consultations.finalize', true,
      'consultations.delete', true,
      'prescriptions.view', true,
      'prescriptions.create', true,
      'prescriptions.edit', true,
      'prescriptions.delete', true,
      'medical_history.view', true,
      'medical_history.edit', true,
      'vitals.view', true,
      'vitals.edit', true,
      'medical_documents.view', true,
      'medical_documents.create', true,
      'medical_documents.delete', true,
      'clinical_templates.view', true,
      'clinical_templates.manage', true,
      'medications.view', true,
      'medications.manage', true,
      'billing.view', true,
      'billing.create', true,
      'billing.collect_payment', true,
      'billing.delete', true,
      'messages.view', true,
      'messages.send', true,
      'statistics.view', true,
      'archives.view', true,
      'archives.restore', true,
      'archives.permanent_delete', true,
      'users.view', true,
      'users.create', true,
      'users.manage_status', true,
      'users.manage_permissions', true,
      'users.reset_password', true,
      'users.delete', true,
      'devices.view', true,
      'devices.revoke', true,
      'audit_logs.view', true,
      'settings.view', true,
      'settings.edit', true,
      'settings.backup', true,
      'settings.restore', true,
      'license.manage', true,
      'device.reset', true
    );
  ELSIF v_role = 'DOCTOR' THEN
    RETURN jsonb_build_object(
      'patients.view', true,
      'patients.create', true,
      'patients.edit', true,
      'patients.archive', true,
      'patients.delete', false,
      'appointments.view', true,
      'appointments.create', true,
      'appointments.edit', true,
      'appointments.delete', false,
      'waiting_room.view', true,
      'waiting_room.manage', true,
      'consultations.view', true,
      'consultations.create', true,
      'consultations.edit', true,
      'consultations.finalize', true,
      'consultations.delete', false,
      'prescriptions.view', true,
      'prescriptions.create', true,
      'prescriptions.edit', true,
      'prescriptions.delete', false,
      'medical_history.view', true,
      'medical_history.edit', true,
      'vitals.view', true,
      'vitals.edit', true,
      'medical_documents.view', true,
      'medical_documents.create', true,
      'medical_documents.delete', false,
      'clinical_templates.view', true,
      'clinical_templates.manage', true,
      'medications.view', true,
      'medications.manage', true,
      'billing.view', true,
      'billing.create', true,
      'billing.collect_payment', true,
      'billing.delete', false,
      'messages.view', true,
      'messages.send', true,
      'statistics.view', true,
      'archives.view', true,
      'archives.restore', true,
      'archives.permanent_delete', false,
      'users.view', false,
      'users.create', false,
      'users.manage_status', false,
      'users.manage_permissions', false,
      'users.reset_password', false,
      'users.delete', false,
      'devices.view', false,
      'devices.revoke', false,
      'audit_logs.view', false,
      'settings.view', false,
      'settings.edit', false,
      'settings.backup', false,
      'settings.restore', false,
      'license.manage', false,
      'device.reset', false
    );
  ELSE
    -- SECRETARY (default safe least-privilege fallback)
    RETURN jsonb_build_object(
      'patients.view', true,
      'patients.create', true,
      'patients.edit', true,
      'patients.archive', false,
      'patients.delete', false,
      'appointments.view', true,
      'appointments.create', true,
      'appointments.edit', true,
      'appointments.delete', false,
      'waiting_room.view', true,
      'waiting_room.manage', true,
      'consultations.view', false,
      'consultations.create', false,
      'consultations.edit', false,
      'consultations.finalize', false,
      'consultations.delete', false,
      'prescriptions.view', false,
      'prescriptions.create', false,
      'prescriptions.edit', false,
      'prescriptions.delete', false,
      'medical_history.view', false,
      'medical_history.edit', false,
      'vitals.view', false,
      'vitals.edit', false,
      'medical_documents.view', false,
      'medical_documents.create', false,
      'medical_documents.delete', false,
      'clinical_templates.view', false,
      'clinical_templates.manage', false,
      'medications.view', false,
      'medications.manage', false,
      'billing.view', true,
      'billing.create', true,
      'billing.collect_payment', true,
      'billing.delete', false,
      'messages.view', true,
      'messages.send', true,
      'statistics.view', false,
      'archives.view', false,
      'archives.restore', false,
      'archives.permanent_delete', false,
      'users.view', false,
      'users.create', false,
      'users.manage_status', false,
      'users.manage_permissions', false,
      'users.reset_password', false,
      'users.delete', false,
      'devices.view', false,
      'devices.revoke', false,
      'audit_logs.view', false,
      'settings.view', false,
      'settings.edit', false,
      'settings.backup', false,
      'settings.restore', false,
      'license.manage', false,
      'device.reset', false
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.normalize_custom_permissions_jsonb(
  p_role TEXT,
  p_custom_json JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_defaults JSONB := public.default_role_permissions_jsonb(p_role);
  v_out JSONB := '{}'::jsonb;
  v_key TEXT;
  v_val JSONB;
BEGIN
  IF p_custom_json IS NULL OR jsonb_typeof(p_custom_json) <> 'object' THEN
    RETURN NULL;
  END IF;

  FOR v_key, v_val IN SELECT key, value FROM jsonb_each(p_custom_json)
  LOOP
    IF v_defaults ? v_key AND jsonb_typeof(v_val) = 'boolean' THEN
      IF (v_val)::boolean IS DISTINCT FROM (v_defaults -> v_key)::boolean THEN
        v_out := v_out || jsonb_build_object(v_key, v_val);
      END IF;
    END IF;
  END LOOP;

  IF v_out = '{}'::jsonb THEN
    RETURN NULL;
  END IF;
  RETURN v_out;
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_member_permissions_jsonb(
  p_role TEXT,
  p_custom_json JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_base JSONB := public.default_role_permissions_jsonb(p_role);
  v_key TEXT;
  v_val JSONB;
BEGIN
  IF p_custom_json IS NOT NULL AND jsonb_typeof(p_custom_json) = 'object' THEN
    FOR v_key, v_val IN SELECT key, value FROM jsonb_each(p_custom_json)
    LOOP
      IF v_base ? v_key AND jsonb_typeof(v_val) = 'boolean' THEN
        v_base := jsonb_set(v_base, ARRAY[v_key], v_val, true);
      END IF;
    END LOOP;
  END IF;
  RETURN v_base;
END;
$$;

CREATE OR REPLACE FUNCTION public.member_has_permission(
  p_role TEXT,
  p_custom_json JSONB,
  p_permission TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (public.resolve_member_permissions_jsonb(p_role, p_custom_json) ->> p_permission)::boolean,
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.member_has_any_permission(
  p_role TEXT,
  p_custom_json JSONB,
  p_permissions TEXT[]
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_resolved JSONB := public.resolve_member_permissions_jsonb(p_role, p_custom_json);
  v_perm TEXT;
BEGIN
  IF p_permissions IS NULL THEN
    RETURN false;
  END IF;
  FOREACH v_perm IN ARRAY p_permissions
  LOOP
    IF COALESCE((v_resolved ->> v_perm)::boolean, false) THEN
      RETURN true;
    END IF;
  END LOOP;
  RETURN false;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Update build_clinic_users_projection to include customPermissions & permissions
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.build_clinic_users_projection(p_clinic_id TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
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
              'customPermissions', m.permissions_json,
              'permissions', public.resolve_member_permissions_jsonb(m.role, m.permissions_json),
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
-- 4. Update create_clinic_member_tx to accept p_permissions_json & honor RBAC
-- ----------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.create_clinic_member_tx(
  TEXT, TEXT, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN
);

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
  p_requires_password_change BOOLEAN DEFAULT FALSE,
  p_permissions_json JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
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
  v_norm_custom JSONB;
  v_resolved_perms JSONB;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_now_iso TEXT;
  v_user_obj JSONB;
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

  SELECT *
  INTO v_actor
  FROM public.clinic_members
  WHERE id = p_actor_member_id
    AND clinic_id = p_clinic_id
    AND is_active = true
    AND pending_deletion = false
  FOR UPDATE;

  IF NOT FOUND OR NOT public.member_has_permission(v_actor.role, v_actor.permissions_json, 'users.create') THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Accès non autorisé. Permission requise : users.create.'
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

  v_norm_custom := public.normalize_custom_permissions_jsonb(v_clean_role, p_permissions_json);
  v_resolved_perms := public.resolve_member_permissions_jsonb(v_clean_role, v_norm_custom);

  v_now_iso := to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_user_obj := jsonb_build_object(
    'id', v_clean_new_id,
    'username', v_clean_username,
    'displayName', v_clean_display,
    'role', v_clean_role,
    'customPermissions', v_norm_custom,
    'permissions', v_resolved_perms,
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
      permissions_json,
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
      v_norm_custom,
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
-- 5. New RPC: Atomic Employee Role & Custom Permissions Update TX
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_clinic_member_access_tx(
  p_clinic_id TEXT,
  p_actor_member_id TEXT,
  p_device_id TEXT,
  p_target_member_id TEXT,
  p_role TEXT,
  p_permissions_json JSONB DEFAULT NULL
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
  v_clean_role TEXT := UPPER(TRIM(COALESCE(p_role, '')));
  v_norm_custom JSONB;
  v_resolved_perms JSONB;
  v_remaining_active_admins BIGINT;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_next_users JSONB;
  v_updated_user JSONB;
  v_new_version BIGINT;
BEGIN
  IF v_clean_target_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Identifiant utilisateur manquant.');
  END IF;

  IF v_clean_role NOT IN ('ADMIN', 'DOCTOR', 'SECRETARY') THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Rôle utilisateur invalide.');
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

  IF NOT FOUND OR NOT public.member_has_permission(v_actor.role, v_actor.permissions_json, 'users.manage_permissions') THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Accès non autorisé. Permission requise : users.manage_permissions.'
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

  IF NOT FOUND OR v_target.pending_deletion = true THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Utilisateur introuvable.');
  END IF;

  IF v_clinic.owner_admin_user_id IS NOT NULL AND v_clean_target_id = v_clinic.owner_admin_user_id AND v_clean_role <> 'ADMIN' THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 400,
      'error', 'Impossible de rétrograder le rôle administrateur du propriétaire principal de la clinique.'
    );
  END IF;

  IF v_target.role = 'ADMIN' AND v_target.is_active = true AND v_clean_role <> 'ADMIN' THEN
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
        'error', 'Impossible de rétrograder le dernier administrateur actif de la clinique.'
      );
    END IF;
  END IF;

  v_norm_custom := public.normalize_custom_permissions_jsonb(v_clean_role, p_permissions_json);
  v_resolved_perms := public.resolve_member_permissions_jsonb(v_clean_role, v_norm_custom);

  IF v_clinic.owner_admin_user_id IS NOT NULL AND v_clean_target_id = v_clinic.owner_admin_user_id THEN
    IF NOT COALESCE((v_resolved_perms ->> 'users.manage_permissions')::boolean, false) THEN
      RETURN jsonb_build_object(
        'success', false,
        'statusCode', 400,
        'error', 'Le propriétaire principal doit conserver la gestion des droits utilisateurs.'
      );
    END IF;
  END IF;

  v_updated_user := (COALESCE(v_target.data_json, '{}'::jsonb) || jsonb_build_object(
    'id', v_target.id,
    'username', v_target.username,
    'displayName', v_target.display_name,
    'role', v_clean_role,
    'customPermissions', v_norm_custom,
    'permissions', v_resolved_perms,
    'isActive', v_target.is_active,
    'mustChangePassword', v_target.requires_password_change,
    'updatedAt', to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ));

  UPDATE public.clinic_members
  SET role = v_clean_role,
      permissions_json = v_norm_custom,
      data_json = v_updated_user,
      updated_at = v_now
  WHERE clinic_id = p_clinic_id
    AND id = v_clean_target_id;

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
    'USER_ACCESS_UPDATED',
    p_actor_member_id,
    v_clean_dev,
    'Droits mis à jour pour @' || v_target.username || ' -> ' || v_clean_role,
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'user', public.strip_sensitive_user_fields(jsonb_build_array(v_updated_user))->0,
    'version', v_new_version
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Update toggle_clinic_member_active_tx, begin_clinic_member_deletion_tx,
--    and finalize_clinic_member_deletion_tx to honor granular permissions +
--    preserve session revocation & clock_timestamp() from 202611230002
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

  IF NOT FOUND OR NOT public.member_has_permission(v_actor.role, v_actor.permissions_json, 'users.manage_status') THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Accès non autorisé. Permission requise : users.manage_status.'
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

  IF NOT FOUND OR NOT public.member_has_permission(v_actor.role, v_actor.permissions_json, 'users.delete') THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Accès non autorisé. Permission requise : users.delete.'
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

CREATE OR REPLACE FUNCTION public.finalize_clinic_member_deletion_tx(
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
  v_clean_dev TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_clean_target_id TEXT := NULLIF(TRIM(COALESCE(p_target_member_id, '')), '');
  v_now TIMESTAMPTZ := clock_timestamp();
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

  IF NOT FOUND OR NOT public.member_has_permission(v_actor.role, v_actor.permissions_json, 'users.delete') THEN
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

-- ----------------------------------------------------------------------------
-- 7. Update sync_clinic_data_atomic & delete_clinic_record_atomic to enforce
--    resolved per-member permissions (default role + custom permissions_json)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.table_write_permissions(p_table TEXT)
RETURNS TEXT[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  CASE p_table
    WHEN 'patients' THEN RETURN ARRAY['patients.create', 'patients.edit', 'patients.archive', 'patients.delete', 'archives.restore'];
    WHEN 'appointments' THEN RETURN ARRAY['appointments.create', 'appointments.edit', 'appointments.delete', 'archives.restore'];
    WHEN 'waitingQueue' THEN RETURN ARRAY['waiting_room.manage', 'archives.restore'];
    WHEN 'consultations' THEN RETURN ARRAY['consultations.create', 'consultations.edit', 'consultations.finalize', 'consultations.delete', 'archives.restore'];
    WHEN 'prescriptions' THEN RETURN ARRAY['prescriptions.create', 'prescriptions.edit', 'prescriptions.delete', 'archives.restore'];
    WHEN 'medications' THEN RETURN ARRAY['medications.manage', 'archives.restore'];
    WHEN 'medicalActs' THEN RETURN ARRAY['medications.manage', 'archives.restore'];
    WHEN 'medicalDocuments' THEN RETURN ARRAY['medical_documents.create', 'medical_documents.delete', 'archives.restore'];
    WHEN 'medicalAttachments' THEN RETURN ARRAY['medical_documents.create', 'medical_documents.delete'];
    WHEN 'patientMedicalHistories' THEN RETURN ARRAY['medical_history.edit'];
    WHEN 'patientVitalEntries' THEN RETURN ARRAY['vitals.edit'];
    WHEN 'clinicalTemplates' THEN RETURN ARRAY['clinical_templates.manage'];
    WHEN 'labCatalogues' THEN RETURN ARRAY['clinical_templates.manage'];
    WHEN 'labPanels' THEN RETURN ARRAY['clinical_templates.manage'];
    WHEN 'billingRecords' THEN RETURN ARRAY['billing.create', 'billing.collect_payment', 'billing.delete', 'archives.restore'];
    WHEN 'internalMessages' THEN RETURN ARRAY['messages.send', 'messages.view', 'archives.restore'];
    ELSE RETURN ARRAY[]::TEXT[];
  END CASE;
END;
$$;

CREATE OR REPLACE FUNCTION public.table_delete_permissions(p_table TEXT)
RETURNS TEXT[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  CASE p_table
    WHEN 'patients' THEN RETURN ARRAY['patients.delete', 'archives.permanent_delete'];
    WHEN 'appointments' THEN RETURN ARRAY['appointments.delete', 'archives.permanent_delete'];
    WHEN 'waitingQueue' THEN RETURN ARRAY['waiting_room.manage', 'archives.permanent_delete'];
    WHEN 'consultations' THEN RETURN ARRAY['consultations.delete', 'archives.permanent_delete'];
    WHEN 'prescriptions' THEN RETURN ARRAY['prescriptions.delete', 'archives.permanent_delete'];
    WHEN 'medications' THEN RETURN ARRAY['medications.manage', 'archives.permanent_delete'];
    WHEN 'medicalActs' THEN RETURN ARRAY['medications.manage', 'archives.permanent_delete'];
    WHEN 'medicalDocuments' THEN RETURN ARRAY['medical_documents.delete', 'archives.permanent_delete'];
    WHEN 'medicalAttachments' THEN RETURN ARRAY['medical_documents.delete', 'archives.permanent_delete'];
    WHEN 'patientMedicalHistories' THEN RETURN ARRAY['medical_history.edit', 'archives.permanent_delete'];
    WHEN 'patientVitalEntries' THEN RETURN ARRAY['vitals.edit', 'archives.permanent_delete'];
    WHEN 'clinicalTemplates' THEN RETURN ARRAY['clinical_templates.manage', 'archives.permanent_delete'];
    WHEN 'labCatalogues' THEN RETURN ARRAY['clinical_templates.manage', 'archives.permanent_delete'];
    WHEN 'labPanels' THEN RETURN ARRAY['clinical_templates.manage', 'archives.permanent_delete'];
    WHEN 'billingRecords' THEN RETURN ARRAY['billing.delete', 'archives.permanent_delete'];
    WHEN 'internalMessages' THEN RETURN ARRAY['messages.send', 'archives.permanent_delete'];
    ELSE RETURN ARRAY['archives.permanent_delete'];
  END CASE;
END;
$$;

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
SET search_path = public, pg_temp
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
  v_now TIMESTAMPTZ := clock_timestamp();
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
  IF NULLIF(UPPER(TRIM(COALESCE(p_role, ''))), '') IS NOT NULL
     AND UPPER(TRIM(p_role)) <> v_actor_role THEN
    RETURN jsonb_build_object('success', false, 'error', 'Incohérence de rôle utilisateur détectée.');
  END IF;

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

      IF NOT public.member_has_any_permission(v_member.role, v_member.permissions_json, public.table_delete_permissions(v_tbl)) THEN
        RETURN jsonb_build_object(
          'success', false,
          'statusCode', 403,
          'error', CASE WHEN v_actor_role = 'SECRETARY'
            THEN 'Accès refusé (Secrétaire) : autorisation insuffisante pour supprimer ces enregistrements.'
            ELSE 'Accès refusé : autorisation insuffisante pour supprimer ces enregistrements.'
          END
        );
      END IF;
    END LOOP;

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

  v_merged := COALESCE(v_current_db, '{}'::jsonb);

  FOREACH v_key IN ARRAY v_keys
  LOOP
    IF NOT public.member_has_any_permission(v_member.role, v_member.permissions_json, public.table_write_permissions(v_key))
       AND (v_current_db ? v_key) THEN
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

  IF public.member_has_any_permission(v_member.role, v_member.permissions_json, ARRAY['settings.edit', 'settings.restore'])
     AND p_incoming_db ? 'settings'
     AND jsonb_typeof(p_incoming_db->'settings') = 'object' THEN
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
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.clinic_data%ROWTYPE;
  v_member public.clinic_members%ROWTYPE;
  v_device public.clinic_devices%ROWTYPE;
  v_tbl TEXT := public.normalize_sync_table_name(p_table_name);
  v_rec_id TEXT := TRIM(COALESCE(p_record_id, ''));
  v_clean_dev TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_owner_admin_id TEXT;
  v_now TIMESTAMPTZ := clock_timestamp();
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

  IF NOT public.member_has_any_permission(v_member.role, v_member.permissions_json, public.table_delete_permissions(v_tbl)) THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', CASE WHEN v_member.role = 'SECRETARY'
        THEN 'Accès refusé (Secrétaire) : autorisation insuffisante pour supprimer ces dossiers.'
        ELSE 'Accès refusé : autorisation insuffisante pour supprimer cet enregistrement.'
      END
    );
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
-- 8. Preserve customPermissions during migrate_existing_clinic_tx
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.migrate_existing_clinic_tx(
  p_clinic_id TEXT,
  p_license_id TEXT,
  p_license_key TEXT,
  p_clinic_name TEXT,
  p_doctor_name TEXT,
  p_specialty TEXT,
  p_settings_json JSONB,
  p_owner_admin_user_id TEXT,
  p_license_type TEXT,
  p_license_status TEXT,
  p_license_expires_at TIMESTAMPTZ,
  p_members JSONB,
  p_device_row_id TEXT,
  p_device_id TEXT,
  p_device_name TEXT,
  p_database_data JSONB,
  p_deleted_records JSONB DEFAULT '[]'::jsonb,
  p_migration_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_row public.clinic_setup_authorizations%ROWTYPE;
  v_clean_key TEXT := UPPER(TRIM(COALESCE(p_license_key, '')));
  v_clean_dev TEXT := TRIM(COALESCE(p_device_id, ''));
  v_clean_token TEXT := TRIM(COALESCE(p_migration_token, ''));
  v_now TIMESTAMPTZ := clock_timestamp();
  v_sanitized_db JSONB;
  v_member JSONB;
  v_member_id TEXT;
  v_member_username TEXT;
  v_member_role TEXT;
  v_member_custom_perms JSONB;
  v_member_resolved_perms JSONB;
  v_member_auth_uid UUID;
  v_member_email TEXT;
  v_member_active BOOLEAN;
  v_req_pwd_change BOOLEAN;
  v_del JSONB;
  v_del_tbl TEXT;
  v_del_id TEXT;
  v_owner_found BOOLEAN := FALSE;
BEGIN
  IF v_clean_key = '' OR v_clean_dev = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Clé de licence ou identifiant d''appareil manquant.'
    );
  END IF;

  IF v_clean_token = '' OR v_clean_token NOT LIKE 'mig-%' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Jeton d''autorisation de migration manquant ou invalide.'
    );
  END IF;

  IF EXISTS (SELECT 1 FROM public.clinics WHERE UPPER(license_key) = v_clean_key) THEN
    RETURN jsonb_build_object(
      'success', false,
      'conflict', true,
      'error', 'Une clinique existe déjà dans Supabase pour cette licence. Migration annulée pour éviter tout écrasement.'
    );
  END IF;

  SELECT *
  INTO v_auth_row
  FROM public.clinic_setup_authorizations
  WHERE token = v_clean_token
    AND UPPER(license_key) = v_clean_key
    AND used_at IS NULL
  FOR UPDATE;

  IF NOT FOUND OR v_auth_row.expires_at < v_now THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Jeton d''autorisation de migration invalide, expiré ou déjà utilisé.'
    );
  END IF;

  IF v_auth_row.device_id <> v_clean_dev THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Cette autorisation de migration appartient à un autre appareil.'
    );
  END IF;

  IF jsonb_typeof(p_deleted_records) = 'array' THEN
    FOR v_del IN SELECT * FROM jsonb_array_elements(p_deleted_records)
    LOOP
      v_del_id := NULLIF(TRIM(COALESCE(v_del->>'recordId', v_del->>'id', '')), '');
      v_del_tbl := public.normalize_sync_table_name(COALESCE(v_del->>'tableName', v_del->>'module', ''));
      IF v_del_id IS NULL OR v_del_tbl = '' OR NOT public.is_allowed_sync_table(v_del_tbl) THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Enregistrement supprimé invalide ou table non autorisée lors de la migration.'
        );
      END IF;
    END LOOP;
  END IF;

  UPDATE public.clinic_setup_authorizations
  SET used_at = v_now
  WHERE token = v_auth_row.token;

  INSERT INTO public.clinics (
    id, license_key, clinic_name, doctor_name, specialty, settings_json, owner_admin_user_id, created_at, updated_at
  ) VALUES (
    p_clinic_id,
    v_clean_key,
    COALESCE(NULLIF(TRIM(p_clinic_name), ''), 'Cabinet Médical'),
    COALESCE(NULLIF(TRIM(p_doctor_name), ''), 'Médecin'),
    COALESCE(NULLIF(TRIM(p_specialty), ''), 'Médecine Générale'),
    COALESCE(p_settings_json, '{}'::jsonb),
    p_owner_admin_user_id,
    v_now,
    v_now
  );

  INSERT INTO public.clinic_licenses (
    id, clinic_id, license_key, license_type, status, activated_at, expires_at, last_verified_at, created_at, updated_at
  ) VALUES (
    p_license_id,
    p_clinic_id,
    v_clean_key,
    p_license_type,
    COALESCE(NULLIF(p_license_status, ''), 'active'),
    v_now,
    p_license_expires_at,
    v_now,
    v_now,
    v_now
  );

  IF jsonb_typeof(p_members) = 'array' THEN
    FOR v_member IN SELECT * FROM jsonb_array_elements(p_members)
    LOOP
      v_member_id := NULLIF(TRIM(COALESCE(v_member->>'id', '')), '');
      v_member_username := LOWER(TRIM(COALESCE(v_member->>'username', '')));
      v_member_role := UPPER(TRIM(COALESCE(v_member->>'role', 'SECRETARY')));
      IF v_member_role NOT IN ('ADMIN', 'DOCTOR', 'SECRETARY') THEN
        v_member_role := 'SECRETARY';
      END IF;
      v_member_active := COALESCE((v_member->>'isActive')::boolean, true);
      v_req_pwd_change := COALESCE((v_member->>'requiresPasswordChange')::boolean, false);
      v_member_custom_perms := public.normalize_custom_permissions_jsonb(
        v_member_role,
        COALESCE(v_member->'customPermissions', v_member->'permissionsJson')
      );
      v_member_resolved_perms := public.resolve_member_permissions_jsonb(v_member_role, v_member_custom_perms);
      v_member_auth_uid := NULL;
      IF NULLIF(TRIM(COALESCE(v_member->>'authUserId', '')), '') IS NOT NULL THEN
        v_member_auth_uid := (v_member->>'authUserId')::uuid;
      END IF;
      v_member_email := NULLIF(TRIM(COALESCE(v_member->>'internalAuthEmail', '')), '');

      IF v_member_id IS NOT NULL AND v_member_username <> '' THEN
        IF v_member_id = p_owner_admin_user_id AND v_member_role = 'ADMIN' THEN
          v_owner_found := TRUE;
        END IF;

        INSERT INTO public.clinic_members (
          id, clinic_id, auth_user_id, internal_auth_email, username, display_name, role, permissions_json,
          is_active, requires_password_change, legacy_password_hash, legacy_password_salt,
          password_migrated_at, data_json, created_at, updated_at
        ) VALUES (
          v_member_id,
          p_clinic_id,
          v_member_auth_uid,
          v_member_email,
          v_member_username,
          COALESCE(NULLIF(TRIM(v_member->>'displayName'), ''), v_member_username),
          v_member_role,
          v_member_custom_perms,
          v_member_active,
          v_req_pwd_change,
          NULLIF(TRIM(COALESCE(v_member->>'legacyPasswordHash', '')), ''),
          NULLIF(TRIM(COALESCE(v_member->>'legacyPasswordSalt', '')), ''),
          CASE WHEN v_member_auth_uid IS NOT NULL THEN v_now ELSE NULL END,
          jsonb_build_object(
            'id', v_member_id,
            'username', v_member_username,
            'displayName', COALESCE(NULLIF(TRIM(v_member->>'displayName'), ''), v_member_username),
            'role', v_member_role,
            'customPermissions', v_member_custom_perms,
            'permissions', v_member_resolved_perms,
            'isActive', v_member_active,
            'mustChangePassword', v_req_pwd_change,
            'createdAt', COALESCE(NULLIF(v_member->>'createdAt', ''), v_now::text)
          ),
          v_now,
          v_now
        )
        ON CONFLICT (clinic_id, username) DO NOTHING;
      END IF;
    END LOOP;
  END IF;

  IF NOT v_owner_found THEN
    RAISE EXCEPTION 'Propriétaire administrateur introuvable parmi les membres migrés.';
  END IF;

  INSERT INTO public.clinic_devices (
    id, clinic_id, device_id, member_id, last_username, last_user_display_name,
    device_name, registered_at, last_activity_at, last_verified_at, status, created_at
  ) VALUES (
    p_device_row_id,
    p_clinic_id,
    v_clean_dev,
    p_owner_admin_user_id,
    NULL,
    NULL,
    COALESCE(NULLIF(TRIM(p_device_name), ''), 'Poste Administrateur (Migration)'),
    v_now,
    v_now,
    v_now,
    'active',
    v_now
  );

  v_sanitized_db := jsonb_set(
    COALESCE(p_database_data, '{}'::jsonb),
    '{users}',
    public.build_clinic_users_projection(p_clinic_id),
    true
  );

  INSERT INTO public.clinic_data (clinic_id, database_data, version, updated_at, updated_by)
  VALUES (p_clinic_id, v_sanitized_db, 1, v_now, p_owner_admin_user_id);

  IF jsonb_typeof(p_deleted_records) = 'array' THEN
    FOR v_del IN SELECT * FROM jsonb_array_elements(p_deleted_records)
    LOOP
      v_del_id := NULLIF(TRIM(COALESCE(v_del->>'recordId', v_del->>'id', '')), '');
      v_del_tbl := public.normalize_sync_table_name(COALESCE(v_del->>'tableName', v_del->>'module', ''));
      IF v_del_id IS NOT NULL AND v_del_tbl <> '' THEN
        INSERT INTO public.clinic_deleted_records (id, clinic_id, table_name, record_id, deleted_at, deleted_by)
        VALUES (
          'tomb-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
          p_clinic_id,
          v_del_tbl,
          v_del_id,
          v_now,
          p_owner_admin_user_id
        )
        ON CONFLICT (clinic_id, table_name, record_id) DO NOTHING;
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.clinic_audit_log (id, clinic_id, event_type, member_id, device_id, details, created_at)
  VALUES (
    'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    'LOCAL_MIGRATION_COMPLETED',
    p_owner_admin_user_id,
    v_clean_dev,
    'Migration initiale depuis base locale vers Supabase (' || COALESCE(jsonb_array_length(p_members), 0)::text || ' utilisateurs)',
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'clinicId', p_clinic_id,
    'version', 1,
    'databaseData', v_sanitized_db
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. Strict Execution Grants: service_role ONLY for RBAC & TX Helpers
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.create_clinic_member_tx(
  TEXT, TEXT, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_clinic_member_tx(
  TEXT, TEXT, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, JSONB
) TO service_role;

REVOKE ALL ON FUNCTION public.update_clinic_member_access_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_clinic_member_access_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, JSONB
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

REVOKE ALL ON FUNCTION public.sync_clinic_data_atomic(
  TEXT, TEXT, TEXT, TEXT, BIGINT, BOOLEAN, JSONB, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_clinic_data_atomic(
  TEXT, TEXT, TEXT, TEXT, BIGINT, BOOLEAN, JSONB, JSONB
) TO service_role;

REVOKE ALL ON FUNCTION public.delete_clinic_record_atomic(
  TEXT, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_clinic_record_atomic(
  TEXT, TEXT, TEXT, TEXT, TEXT
) TO service_role;

REVOKE ALL ON FUNCTION public.build_clinic_users_projection(
  TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.build_clinic_users_projection(
  TEXT
) TO service_role;

REVOKE ALL ON FUNCTION public.migrate_existing_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT, TIMESTAMPTZ, JSONB, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migrate_existing_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT, TIMESTAMPTZ, JSONB, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT
) TO service_role;
