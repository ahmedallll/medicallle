-- ============================================================================
-- MediFlow DZ — Granular RBAC Permissions, Secretary PHI Privacy Hardening,
-- Lightweight Sync State Channel, & Atomic Employee Access TX RPCs
--
-- IMPORTANT: New additive migration only. Never modifies deployed migrations.
-- Preserves existing accounts, roles (ADMIN, DOCTOR, SECRETARY), and license model.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extend public.clinic_members with Authoritative Per-User Permissions JSONB
-- ----------------------------------------------------------------------------

ALTER TABLE public.clinic_members
  ADD COLUMN IF NOT EXISTS permissions_json JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Preserve any pre-existing per-user overrides stored in data_json->permissions
UPDATE public.clinic_members
SET permissions_json = COALESCE(data_json->'permissions', '{}'::jsonb)
WHERE jsonb_typeof(data_json->'permissions') = 'object'
  AND permissions_json = '{}'::jsonb;

-- Re-affirm column-level read permissions on public.clinic_members (adding permissions_json)
REVOKE SELECT ON public.clinic_members FROM authenticated;
GRANT SELECT (
  id, clinic_id, auth_user_id, username, display_name, role, permissions_json,
  is_active, requires_password_change, password_migrated_at, data_json, created_at, updated_at
) ON public.clinic_members TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. SQL Role Default Permissions & Authoritative Permission Evaluators
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.resolve_role_default_permissions(p_role TEXT)
RETURNS TEXT[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role TEXT := UPPER(TRIM(COALESCE(p_role, '')));
BEGIN
  IF v_role = 'ADMIN' THEN
    RETURN ARRAY[
      'dashboard.view',
      'patients.view','patients.create','patients.update_basic','patients.view_medical','patients.update_medical','patients.archive','patients.delete_permanent',
      'appointments.view','appointments.create','appointments.update','appointments.archive','appointments.delete_permanent',
      'waiting_queue.view','waiting_queue.create','waiting_queue.update','waiting_queue.call','waiting_queue.archive','waiting_queue.delete_permanent',
      'consultations.view','consultations.create','consultations.update','consultations.finalize','consultations.archive','consultations.delete_permanent',
      'prescriptions.view','prescriptions.create','prescriptions.update','prescriptions.print','prescriptions.archive','prescriptions.delete_permanent',
      'medical_history.view','medical_history.create','medical_history.update',
      'vitals.view','vitals.create','vitals.update',
      'medical_documents.view','medical_documents.create','medical_documents.update','medical_documents.print','medical_documents.archive','medical_documents.delete_permanent',
      'medical_attachments.view','medical_attachments.upload','medical_attachments.update','medical_attachments.delete',
      'clinical_templates.view','clinical_templates.manage',
      'medications.view','medications.create','medications.update','medications.archive','medications.delete_permanent',
      'medical_acts.view','medical_acts.manage',
      'billing.view','billing.create','billing.update','billing.record_payment','billing.print_receipt','billing.archive','billing.delete_permanent',
      'reports.view_basic','reports.view_medical','reports.view_financial','reports.export',
      'messages.view','messages.send','messages.archive',
      'archive.view','archive.restore','archive.delete_permanent',
      'ai_assistant.use','ai_assistant.vision_import',
      'users.view','users.create','users.change_role','users.manage_permissions','users.toggle_active','users.reset_password','users.delete',
      'devices.view','devices.revoke',
      'settings.view','settings.update','security.manage',
      'license.view','license.manage',
      'backups.export','backups.restore',
      'audit.view'
    ]::TEXT[];
  ELSIF v_role = 'DOCTOR' THEN
    RETURN ARRAY[
      'dashboard.view',
      'patients.view','patients.create','patients.update_basic','patients.view_medical','patients.update_medical','patients.archive',
      'appointments.view','appointments.create','appointments.update','appointments.archive',
      'waiting_queue.view','waiting_queue.create','waiting_queue.update','waiting_queue.call','waiting_queue.archive',
      'consultations.view','consultations.create','consultations.update','consultations.finalize','consultations.archive',
      'prescriptions.view','prescriptions.create','prescriptions.update','prescriptions.print','prescriptions.archive',
      'medical_history.view','medical_history.create','medical_history.update',
      'vitals.view','vitals.create','vitals.update',
      'medical_documents.view','medical_documents.create','medical_documents.update','medical_documents.print','medical_documents.archive',
      'medical_attachments.view','medical_attachments.upload','medical_attachments.update',
      'clinical_templates.view','clinical_templates.manage',
      'medications.view','medications.create','medications.update','medications.archive',
      'medical_acts.view',
      'billing.view','billing.create','billing.update','billing.record_payment','billing.print_receipt',
      'reports.view_basic','reports.view_medical','reports.export',
      'messages.view','messages.send','messages.archive',
      'archive.view','archive.restore',
      'ai_assistant.use','ai_assistant.vision_import',
      'license.view'
    ]::TEXT[];
  ELSIF v_role = 'SECRETARY' THEN
    RETURN ARRAY[
      'dashboard.view',
      'patients.view','patients.create','patients.update_basic',
      'appointments.view','appointments.create','appointments.update','appointments.archive',
      'waiting_queue.view','waiting_queue.create','waiting_queue.update','waiting_queue.call','waiting_queue.archive',
      'medical_acts.view',
      'billing.view','billing.create','billing.update','billing.record_payment','billing.print_receipt',
      'reports.view_basic',
      'messages.view','messages.send',
      'ai_assistant.use','ai_assistant.vision_import',
      'license.view'
    ]::TEXT[];
  END IF;

  RETURN ARRAY[]::TEXT[];
END;
$$;

CREATE OR REPLACE FUNCTION public.member_has_permission(
  p_role TEXT,
  p_permissions_json JSONB,
  p_permission TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role TEXT := UPPER(TRIM(COALESCE(p_role, '')));
  v_perm TEXT := TRIM(COALESCE(p_permission, ''));
  v_override_type TEXT;
BEGIN
  IF v_perm = '' THEN
    RETURN FALSE;
  END IF;

  -- Safety locks: ADMIN always retains user-governance and settings read access
  IF v_role = 'ADMIN' AND v_perm IN ('users.view', 'users.change_role', 'users.manage_permissions', 'settings.view') THEN
    RETURN TRUE;
  END IF;

  IF p_permissions_json IS NOT NULL AND jsonb_typeof(p_permissions_json) = 'object' AND p_permissions_json ? v_perm THEN
    v_override_type := jsonb_typeof(p_permissions_json->v_perm);
    IF v_override_type = 'boolean' THEN
      RETURN (p_permissions_json->>v_perm)::BOOLEAN;
    END IF;
  END IF;

  RETURN v_perm = ANY(public.resolve_role_default_permissions(v_role));
END;
$$;

CREATE OR REPLACE FUNCTION public.current_member_has_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT public.member_has_permission(m.role, m.permissions_json, p_permission)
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
      LIMIT 1
    ),
    FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_clinic_member_clinical()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT (
    public.current_member_has_permission('patients.view_medical')
    OR public.current_member_has_permission('consultations.view')
  );
$$;

REVOKE ALL ON FUNCTION public.current_member_has_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_member_has_permission(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_clinic_member_clinical() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_clinic_member_clinical() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Lightweight Sync State Channel (Replaces Raw clinic_data in Realtime)
--    Prevents non-clinical members (SECRETARY) from reading raw clinical JSONB
--    over direct PostgREST SELECT or Supabase Realtime postgres_changes.
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.clinic_sync_state (
  clinic_id TEXT PRIMARY KEY REFERENCES public.clinics(id) ON DELETE CASCADE,
  version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_by TEXT
);

INSERT INTO public.clinic_sync_state (clinic_id, version, updated_at, updated_by)
SELECT clinic_id, version, updated_at, updated_by
FROM public.clinic_data
ON CONFLICT (clinic_id) DO UPDATE SET
  version = EXCLUDED.version,
  updated_at = EXCLUDED.updated_at,
  updated_by = EXCLUDED.updated_by;

ALTER TABLE public.clinic_sync_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_sync_state FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.clinic_sync_state FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.clinic_sync_state FROM authenticated;
GRANT SELECT ON public.clinic_sync_state TO authenticated;
GRANT ALL ON public.clinic_sync_state TO service_role;

DROP POLICY IF EXISTS clinic_sync_state_select_own_clinic ON public.clinic_sync_state;
CREATE POLICY clinic_sync_state_select_own_clinic
  ON public.clinic_sync_state
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_clinic_member()
    AND clinic_id = public.current_clinic_id()
  );

CREATE OR REPLACE FUNCTION public.sync_clinic_sync_state_from_data()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.clinic_sync_state (clinic_id, version, updated_at, updated_by)
  VALUES (NEW.clinic_id, COALESCE(NEW.version, 1), COALESCE(NEW.updated_at, timezone('utc', now())), NEW.updated_by)
  ON CONFLICT (clinic_id) DO UPDATE SET
    version = EXCLUDED.version,
    updated_at = EXCLUDED.updated_at,
    updated_by = EXCLUDED.updated_by;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_clinic_data_sync_state ON public.clinic_data;
CREATE TRIGGER trg_clinic_data_sync_state
  AFTER INSERT OR UPDATE ON public.clinic_data
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_clinic_sync_state_from_data();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime DROP TABLE public.clinic_data;
    EXCEPTION WHEN undefined_object OR others THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.clinic_sync_state;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

-- Restrict direct SELECT on clinic_data strictly to members authorized for clinical records
-- (Non-clinical employees fetch redacted clinic data exclusively through Edge Function /clinic-api/data)
DROP POLICY IF EXISTS clinic_data_select_own_clinic ON public.clinic_data;
CREATE POLICY clinic_data_select_own_clinic
  ON public.clinic_data
  FOR SELECT
  TO authenticated
  USING (
    public.is_clinic_member_clinical()
    AND clinic_id = public.current_clinic_id()
  );

-- Restrict Storage policies on clinic-attachments using granular attachment permissions
DROP POLICY IF EXISTS clinic_attachments_select_own ON storage.objects;
CREATE POLICY clinic_attachments_select_own
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'clinic-attachments'
    AND public.current_member_has_permission('medical_attachments.view')
    AND (storage.foldername(name))[1] = public.current_clinic_id()
  );

DROP POLICY IF EXISTS clinic_attachments_insert_own ON storage.objects;
CREATE POLICY clinic_attachments_insert_own
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'clinic-attachments'
    AND public.current_member_has_permission('medical_attachments.upload')
    AND (storage.foldername(name))[1] = public.current_clinic_id()
  );

DROP POLICY IF EXISTS clinic_attachments_delete_own ON storage.objects;
CREATE POLICY clinic_attachments_delete_own
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'clinic-attachments'
    AND public.current_member_has_permission('medical_attachments.delete')
    AND (storage.foldername(name))[1] = public.current_clinic_id()
  );

-- ----------------------------------------------------------------------------
-- 4. Upgrade Canonical Users Projection to Expose permissions & isClinicOwner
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
              'permissions', COALESCE(m.permissions_json, '{}'::jsonb),
              'isClinicOwner', (c.owner_admin_user_id IS NOT NULL AND m.id = c.owner_admin_user_id),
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
        LEFT JOIN public.clinics c ON c.id = m.clinic_id
        WHERE m.clinic_id = p_clinic_id
          AND m.pending_deletion = false
      ),
      '[]'::jsonb
    )
  );
$$;

-- ----------------------------------------------------------------------------
-- 5. Upgrade Employee Creation TX with Granular Permission Overrides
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
  p_permissions_json JSONB DEFAULT '{}'::jsonb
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
  v_clean_perms JSONB := CASE
    WHEN p_permissions_json IS NOT NULL AND jsonb_typeof(p_permissions_json) = 'object'
    THEN p_permissions_json
    ELSE '{}'::jsonb
  END;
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

  IF NOT FOUND OR NOT public.member_has_permission(v_actor.role, v_actor.permissions_json, 'users.create') THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Accès non autorisé. Permission users.create requise.'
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
    RETURN jsonb_build_object('success', false, 'statusCode', 403, 'error', 'Appareil non autorisé pour cette opération.');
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
    'permissions', v_clean_perms,
    'isClinicOwner', false,
    'isActive', true,
    'mustChangePassword', v_req_pwd,
    'createdAt', v_now_iso
  );

  BEGIN
    INSERT INTO public.clinic_members (
      id, clinic_id, auth_user_id, internal_auth_email, username, display_name, role, permissions_json,
      is_active, pending_deletion, requires_password_change, password_migrated_at, data_json, created_at, updated_at
    ) VALUES (
      v_clean_new_id, p_clinic_id, p_auth_user_id, v_clean_email, v_clean_username, v_clean_display, v_clean_role, v_clean_perms,
      true, false, v_req_pwd, v_now, v_user_obj, v_now, v_now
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
-- 6. Atomic Role & Granular Permissions Update TX
--    - Protects Clinic Owner, Self-Demotion, and Last Active ADMIN
--    - Immediately revokes target member active sessions so downgraded/changed
--      permissions take effect securely without waiting for JWT expiration.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_clinic_member_access_tx(
  p_clinic_id TEXT,
  p_actor_member_id TEXT,
  p_device_id TEXT,
  p_target_member_id TEXT,
  p_role TEXT DEFAULT NULL,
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
  v_requested_role TEXT := NULLIF(UPPER(TRIM(COALESCE(p_role, ''))), '');
  v_next_role TEXT;
  v_next_perms JSONB;
  v_role_changed BOOLEAN := FALSE;
  v_perms_changed BOOLEAN := FALSE;
  v_remaining_active_admins BIGINT;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_next_users JSONB;
  v_updated_user JSONB;
  v_new_version BIGINT;
BEGIN
  IF v_clean_target_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Identifiant utilisateur manquant.');
  END IF;

  IF v_requested_role IS NOT NULL AND v_requested_role NOT IN ('ADMIN', 'DOCTOR', 'SECRETARY') THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Rôle utilisateur invalide.');
  END IF;

  IF p_permissions_json IS NOT NULL AND jsonb_typeof(p_permissions_json) <> 'object' THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 400, 'error', 'Format de permissions invalide.');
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
      'error', 'Accès non autorisé. Seul un administrateur actif peut modifier les rôles et permissions.'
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

  v_next_role := COALESCE(v_requested_role, v_target.role);
  v_role_changed := (v_next_role IS DISTINCT FROM v_target.role);

  IF v_role_changed AND NOT public.member_has_permission(v_actor.role, v_actor.permissions_json, 'users.change_role') THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 403, 'error', 'Permission users.change_role requise.');
  END IF;

  IF p_permissions_json IS NOT NULL THEN
    v_next_perms := p_permissions_json;
    v_perms_changed := (v_next_perms IS DISTINCT FROM COALESCE(v_target.permissions_json, '{}'::jsonb));
    IF v_perms_changed AND NOT public.member_has_permission(v_actor.role, v_actor.permissions_json, 'users.manage_permissions') THEN
      RETURN jsonb_build_object('success', false, 'statusCode', 403, 'error', 'Permission users.manage_permissions requise.');
    END IF;
  ELSE
    v_next_perms := COALESCE(v_target.permissions_json, '{}'::jsonb);
  END IF;

  -- Owner, self-demotion & last-active-ADMIN guards
  IF v_role_changed AND v_target.role = 'ADMIN' AND v_next_role <> 'ADMIN' THEN
    IF v_clinic.owner_admin_user_id IS NOT NULL AND v_target.id = v_clinic.owner_admin_user_id THEN
      RETURN jsonb_build_object(
        'success', false,
        'statusCode', 400,
        'error', 'Impossible de rétrograder le propriétaire principal de la clinique.'
      );
    END IF;

    IF v_target.id = v_actor.id THEN
      RETURN jsonb_build_object(
        'success', false,
        'statusCode', 400,
        'error', 'Vous ne pouvez pas rétrograder votre propre compte administrateur.'
      );
    END IF;

    SELECT COUNT(*)
    INTO v_remaining_active_admins
    FROM public.clinic_members
    WHERE clinic_id = p_clinic_id
      AND role = 'ADMIN'
      AND is_active = true
      AND pending_deletion = false
      AND id <> v_target.id;

    IF COALESCE(v_remaining_active_admins, 0) < 1 THEN
      RETURN jsonb_build_object(
        'success', false,
        'statusCode', 400,
        'error', 'Impossible de rétrograder le dernier administrateur actif de la clinique.'
      );
    END IF;
  END IF;

  -- Protect clinic owner from locking critical admin privileges off
  IF v_clinic.owner_admin_user_id IS NOT NULL AND v_target.id = v_clinic.owner_admin_user_id THEN
    v_next_role := 'ADMIN';
  END IF;

  UPDATE public.clinic_members
  SET role = v_next_role,
      permissions_json = v_next_perms,
      session_revoked_at = CASE
        WHEN (v_role_changed OR v_perms_changed) AND v_target.id <> v_actor.id THEN v_now
        ELSE session_revoked_at
      END,
      data_json = jsonb_set(
        jsonb_set(COALESCE(data_json, '{}'::jsonb), '{role}', to_jsonb(v_next_role), true),
        '{permissions}',
        v_next_perms,
        true
      ),
      updated_at = v_now
  WHERE clinic_id = p_clinic_id
    AND id = v_clean_target_id;

  IF (v_role_changed OR v_perms_changed) AND v_target.id <> v_actor.id THEN
    UPDATE public.clinic_member_sessions
    SET revoked_at = COALESCE(revoked_at, v_now)
    WHERE clinic_id = p_clinic_id
      AND member_id = v_clean_target_id
      AND revoked_at IS NULL;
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

  IF v_role_changed THEN
    INSERT INTO public.clinic_audit_log (
      id, clinic_id, event_type, member_id, device_id, details, created_at
    ) VALUES (
      'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
      p_clinic_id,
      'USER_ROLE_CHANGED',
      p_actor_member_id,
      v_clean_dev,
      'Rôle de @' || v_target.username || ' modifié: ' || v_target.role || ' -> ' || v_next_role,
      v_now
    );
  END IF;

  IF v_perms_changed THEN
    INSERT INTO public.clinic_audit_log (
      id, clinic_id, event_type, member_id, device_id, details, created_at
    ) VALUES (
      'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
      p_clinic_id,
      'USER_PERMISSIONS_CHANGED',
      p_actor_member_id,
      v_clean_dev,
      'Permissions personnalisées mises à jour pour @' || v_target.username,
      v_now
    );
  END IF;

  SELECT elem
  INTO v_updated_user
  FROM jsonb_array_elements(v_next_users) AS elem
  WHERE elem->>'id' = v_clean_target_id
  LIMIT 1;

  RETURN jsonb_build_object(
    'success', true,
    'authUserId', v_target.auth_user_id,
    'username', v_target.username,
    'previousRole', v_target.role,
    'role', v_next_role,
    'permissions', v_next_perms,
    'roleChanged', v_role_changed,
    'permissionsChanged', v_perms_changed,
    'user', v_updated_user,
    'version', v_new_version
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Upgrade sync_clinic_data_atomic & delete_clinic_record_atomic to Enforce
--    Granular Role + Override Permissions and Preserve Hidden Patient PHI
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
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.clinic_data%ROWTYPE;
  v_member public.clinic_members%ROWTYPE;
  v_device public.clinic_devices%ROWTYPE;
  v_actor_role TEXT;
  v_actor_perms JSONB;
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
  v_required_perm TEXT;
  v_can_edit_patient_medical BOOLEAN;
  v_merged_patients JSONB;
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
  v_actor_perms := COALESCE(v_member.permissions_json, '{}'::jsonb);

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

  -- Validate ALL deletion tombstones using authoritative role + override permissions
  IF jsonb_typeof(p_deleted_records) = 'array' THEN
    FOR v_del_elem IN SELECT * FROM jsonb_array_elements(p_deleted_records)
    LOOP
      v_rec_id := NULLIF(TRIM(COALESCE(v_del_elem->>'recordId', v_del_elem->>'id', '')), '');
      v_tbl := public.normalize_sync_table_name(COALESCE(v_del_elem->>'tableName', v_del_elem->>'module', ''));

      IF v_rec_id IS NULL OR v_tbl = '' OR NOT public.is_allowed_sync_table(v_tbl) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Table ou identifiant de suppression invalide.');
      END IF;

      IF v_tbl = 'users' THEN
        IF NOT public.member_has_permission(v_actor_role, v_actor_perms, 'users.delete') THEN
          RETURN jsonb_build_object('success', false, 'statusCode', 403, 'error', 'Accès refusé : Permission users.delete requise.');
        END IF;
        RETURN jsonb_build_object(
          'success', false,
          'error', 'La suppression d''un compte employé doit passer exclusivement par le cycle de vie dédié (/users/delete).'
        );
      END IF;

      v_required_perm := CASE v_tbl
        WHEN 'patients' THEN 'patients.delete_permanent'
        WHEN 'appointments' THEN 'appointments.delete_permanent'
        WHEN 'waitingQueue' THEN 'waiting_queue.delete_permanent'
        WHEN 'consultations' THEN 'consultations.delete_permanent'
        WHEN 'prescriptions' THEN 'prescriptions.delete_permanent'
        WHEN 'medicalDocuments' THEN 'medical_documents.delete_permanent'
        WHEN 'medications' THEN 'medications.delete_permanent'
        WHEN 'billingRecords' THEN 'billing.delete_permanent'
        WHEN 'medicalAttachments' THEN 'medical_attachments.delete'
        WHEN 'clinicalTemplates' THEN 'clinical_templates.manage'
        WHEN 'medicalActs' THEN 'medical_acts.manage'
        WHEN 'internalMessages' THEN 'messages.archive'
        WHEN 'patientMedicalHistories' THEN 'medical_history.update'
        WHEN 'patientVitalEntries' THEN 'vitals.update'
        ELSE 'archive.delete_permanent'
      END;

      IF NOT (
        public.member_has_permission(v_actor_role, v_actor_perms, v_required_perm)
        OR (
          public.member_has_permission(v_actor_role, v_actor_perms, 'archive.delete_permanent')
          AND v_tbl NOT IN ('consultations', 'prescriptions', 'clinicalTemplates', 'medicalAttachments')
        )
      ) THEN
        RETURN jsonb_build_object(
          'success', false,
          'statusCode', 403,
          'error', 'Accès refusé : Permission insuffisante pour supprimer définitivement des données dans ' || v_tbl || '.'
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

  -- Merge arrays with permission enforcement
  v_merged := COALESCE(v_current_db, '{}'::jsonb);

  FOREACH v_key IN ARRAY v_keys
  LOOP
    IF (v_key = 'consultations' AND NOT (
          public.member_has_permission(v_actor_role, v_actor_perms, 'consultations.create')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'consultations.update')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'consultations.finalize')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'consultations.archive')
        ))
       OR (v_key = 'prescriptions' AND NOT (
          public.member_has_permission(v_actor_role, v_actor_perms, 'prescriptions.create')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'prescriptions.update')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'prescriptions.archive')
        ))
       OR (v_key = 'clinicalTemplates' AND NOT public.member_has_permission(v_actor_role, v_actor_perms, 'clinical_templates.manage'))
       OR (v_key = 'medicalDocuments' AND NOT (
          public.member_has_permission(v_actor_role, v_actor_perms, 'medical_documents.create')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'medical_documents.update')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'medical_documents.archive')
        ))
       OR (v_key = 'medicalAttachments' AND NOT (
          public.member_has_permission(v_actor_role, v_actor_perms, 'medical_attachments.upload')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'medical_attachments.update')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'medical_attachments.delete')
        ))
       OR (v_key = 'patientMedicalHistories' AND NOT (
          public.member_has_permission(v_actor_role, v_actor_perms, 'medical_history.create')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'medical_history.update')
        ))
       OR (v_key = 'patientVitalEntries' AND NOT (
          public.member_has_permission(v_actor_role, v_actor_perms, 'vitals.create')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'vitals.update')
        ))
       OR (v_key = 'medications' AND NOT (
          public.member_has_permission(v_actor_role, v_actor_perms, 'medications.create')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'medications.update')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'medications.archive')
        ))
       OR (v_key = 'medicalActs' AND NOT public.member_has_permission(v_actor_role, v_actor_perms, 'medical_acts.manage'))
       OR (v_key IN ('labCatalogues', 'labPanels') AND NOT (
          public.member_has_permission(v_actor_role, v_actor_perms, 'clinical_templates.manage')
          OR public.member_has_permission(v_actor_role, v_actor_perms, 'consultations.update')
        ))
    THEN
      IF v_current_db ? v_key THEN
        v_merged := jsonb_set(v_merged, ARRAY[v_key], COALESCE(v_current_db->v_key, '[]'::jsonb));
      END IF;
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

  -- Preserve existing confidential patient medical fields when actor lacks patients.view_medical / patients.update_medical
  v_can_edit_patient_medical :=
    public.member_has_permission(v_actor_role, v_actor_perms, 'patients.view_medical')
    AND public.member_has_permission(v_actor_role, v_actor_perms, 'patients.update_medical');

  IF NOT v_can_edit_patient_medical AND jsonb_typeof(v_merged->'patients') = 'array' THEN
    SELECT COALESCE(
      jsonb_agg(
        CASE
          WHEN cur_pat.elem IS NOT NULL THEN
            (pat.elem - ARRAY['bloodGroup','allergies','chronicDiseases','medicalHistory','surgicalHistory','currentTreatments'])
            || jsonb_strip_nulls(jsonb_build_object(
              'bloodGroup', cur_pat.elem->'bloodGroup',
              'allergies', cur_pat.elem->'allergies',
              'chronicDiseases', cur_pat.elem->'chronicDiseases',
              'medicalHistory', cur_pat.elem->'medicalHistory',
              'surgicalHistory', cur_pat.elem->'surgicalHistory',
              'currentTreatments', cur_pat.elem->'currentTreatments'
            ))
          ELSE
            pat.elem - ARRAY['bloodGroup','allergies','chronicDiseases','medicalHistory','surgicalHistory','currentTreatments']
        END
      ),
      '[]'::jsonb
    )
    INTO v_merged_patients
    FROM jsonb_array_elements(v_merged->'patients') AS pat(elem)
    LEFT JOIN LATERAL (
      SELECT c_elem AS elem
      FROM jsonb_array_elements(COALESCE(v_current_db->'patients', '[]'::jsonb)) AS c_elem
      WHERE c_elem->>'id' = pat.elem->>'id'
      LIMIT 1
    ) AS cur_pat ON TRUE;

    v_merged := jsonb_set(v_merged, '{patients}', v_merged_patients, true);
  END IF;

  -- Authoritative canonical users projection
  v_merged := jsonb_set(v_merged, '{users}', public.build_clinic_users_projection(p_clinic_id), true);

  IF public.member_has_permission(v_actor_role, v_actor_perms, 'settings.update')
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
  v_actor_role TEXT;
  v_actor_perms JSONB;
  v_required_perm TEXT;
  v_owner_admin_id TEXT;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_new_version BIGINT;
  v_updated_db JSONB;
  v_filtered JSONB;
BEGIN
  IF v_tbl = '' OR v_rec_id = '' OR NOT public.is_allowed_sync_table(v_tbl) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Paramètres ou table de suppression invalides.');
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

  v_actor_role := v_member.role;
  v_actor_perms := COALESCE(v_member.permissions_json, '{}'::jsonb);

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

  IF v_tbl = 'users' THEN
    IF NOT public.member_has_permission(v_actor_role, v_actor_perms, 'users.delete') THEN
      RETURN jsonb_build_object('success', false, 'statusCode', 403, 'error', 'Accès refusé : Permission users.delete requise.');
    END IF;
    RETURN jsonb_build_object(
      'success', false,
      'error', 'La suppression d''un compte employé doit passer exclusivement par begin_clinic_member_deletion_tx et finalize_clinic_member_deletion_tx.'
    );
  END IF;

  v_required_perm := CASE v_tbl
    WHEN 'patients' THEN 'patients.delete_permanent'
    WHEN 'appointments' THEN 'appointments.delete_permanent'
    WHEN 'waitingQueue' THEN 'waiting_queue.delete_permanent'
    WHEN 'consultations' THEN 'consultations.delete_permanent'
    WHEN 'prescriptions' THEN 'prescriptions.delete_permanent'
    WHEN 'medicalDocuments' THEN 'medical_documents.delete_permanent'
    WHEN 'medications' THEN 'medications.delete_permanent'
    WHEN 'billingRecords' THEN 'billing.delete_permanent'
    WHEN 'medicalAttachments' THEN 'medical_attachments.delete'
    WHEN 'clinicalTemplates' THEN 'clinical_templates.manage'
    WHEN 'medicalActs' THEN 'medical_acts.manage'
    WHEN 'internalMessages' THEN 'messages.archive'
    ELSE 'archive.delete_permanent'
  END;

  IF NOT (
    public.member_has_permission(v_actor_role, v_actor_perms, v_required_perm)
    OR (
      public.member_has_permission(v_actor_role, v_actor_perms, 'archive.delete_permanent')
      AND v_tbl NOT IN ('consultations', 'prescriptions', 'clinicalTemplates', 'medicalAttachments')
    )
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Accès refusé : Permission insuffisante pour supprimer définitivement ' || v_tbl || '.'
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
-- 8. Restrict Execution Privileges Strictly to service_role
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.resolve_role_default_permissions(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_role_default_permissions(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.member_has_permission(TEXT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.member_has_permission(TEXT, JSONB, TEXT) TO authenticated, service_role;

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
