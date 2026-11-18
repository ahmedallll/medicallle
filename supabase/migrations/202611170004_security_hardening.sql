-- ============================================================================
-- MediFlow DZ — Stage 1 Additive Security Hardening Migration
-- Hardens atomic RPCs with member/role/device/table-allowlist validation,
-- migration authorization token locking, owner & last-admin guards,
-- explicit search_path pinning, and strict service_role execution grants.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Strict Sync Table Allowlist Helper
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.normalize_sync_table_name(p_raw TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := LOWER(TRIM(COALESCE(p_raw, '')));
BEGIN
  CASE v_clean
    WHEN 'patients', 'patient' THEN RETURN 'patients';
    WHEN 'consultations', 'consultation' THEN RETURN 'consultations';
    WHEN 'prescriptions', 'prescription' THEN RETURN 'prescriptions';
    WHEN 'medications', 'medication' THEN RETURN 'medications';
    WHEN 'appointments', 'appointment' THEN RETURN 'appointments';
    WHEN 'waiting_queue', 'waitingqueue' THEN RETURN 'waitingQueue';
    WHEN 'medical_documents', 'medicaldocuments', 'documents' THEN RETURN 'medicalDocuments';
    WHEN 'medical_acts', 'medicalacts' THEN RETURN 'medicalActs';
    WHEN 'billing_records', 'billingrecords', 'billing', 'invoices' THEN RETURN 'billingRecords';
    WHEN 'internal_messages', 'internalmessages', 'messages' THEN RETURN 'internalMessages';
    WHEN 'users', 'user' THEN RETURN 'users';
    WHEN 'patient_medical_histories', 'patientmedicalhistories' THEN RETURN 'patientMedicalHistories';
    WHEN 'patient_vital_entries', 'patientvitalentries' THEN RETURN 'patientVitalEntries';
    WHEN 'clinical_templates', 'clinicaltemplates' THEN RETURN 'clinicalTemplates';
    WHEN 'medical_attachments', 'medicalattachments' THEN RETURN 'medicalAttachments';
    WHEN 'lab_catalogues', 'labcatalogues' THEN RETURN 'labCatalogues';
    WHEN 'lab_panels', 'labpanels' THEN RETURN 'labPanels';
    ELSE RETURN v_clean;
  END CASE;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_allowed_sync_table(p_raw TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT public.normalize_sync_table_name(p_raw) = ANY (ARRAY[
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
    'users',
    'patientMedicalHistories',
    'patientVitalEntries',
    'clinicalTemplates',
    'medicalAttachments',
    'labCatalogues',
    'labPanels'
  ]::TEXT[]);
$$;

-- ----------------------------------------------------------------------------
-- 2. Harden sync_clinic_data_atomic
--    - Authoritative role & active status lookup in public.clinic_members
--    - Active member-bound device verification in public.clinic_devices
--    - Strict allowlist + RBAC + owner/last-admin guards on deleted tombstones
--    - Defense-in-depth RBAC protection on sensitive tables
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sync_clinic_data_atomic(
  p_clinic_id TEXT,
  p_member_id TEXT,
  p_role TEXT,
  p_device_id TEXT,
  p_base_version BIGINT DEFAULT NULL,
  p_strict BOOLEAN DEFAULT FALSE,
  p_incoming_db JSONB DEFAULT '{}'::jsonb,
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
  v_owner_admin_id TEXT;
  v_actor_role TEXT;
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
    'users',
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
  v_target_role TEXT;
  v_active_admin_count BIGINT;
  v_deleted_out JSONB := '[]'::jsonb;
BEGIN
  -- 1. Verify active member in this clinic & derive authoritative DB role
  SELECT *
  INTO v_member
  FROM public.clinic_members
  WHERE id = p_member_id
    AND clinic_id = p_clinic_id
    AND is_active = true;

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

  SELECT owner_admin_user_id
  INTO v_owner_admin_id
  FROM public.clinics
  WHERE id = p_clinic_id;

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

  -- 4. Validate ALL deletion tombstones BEFORE writing anything
  IF jsonb_typeof(p_deleted_records) = 'array' THEN
    FOR v_del_elem IN SELECT * FROM jsonb_array_elements(p_deleted_records)
    LOOP
      v_rec_id := NULLIF(TRIM(COALESCE(v_del_elem->>'recordId', v_del_elem->>'id', '')), '');
      v_tbl := public.normalize_sync_table_name(COALESCE(v_del_elem->>'tableName', v_del_elem->>'module', ''));

      IF v_rec_id IS NULL OR v_tbl = '' OR NOT public.is_allowed_sync_table(v_tbl) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Table ou identifiant de suppression invalide.');
      END IF;

      IF v_tbl = 'users' AND v_actor_role <> 'ADMIN' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Accès refusé : Seul l''administrateur peut supprimer des comptes utilisateurs.');
      END IF;

      IF v_actor_role = 'SECRETARY' AND v_tbl IN ('consultations', 'prescriptions', 'clinicalTemplates', 'users') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Accès refusé : Le rôle Secrétaire ne peut pas supprimer ces enregistrements.');
      END IF;

      IF v_tbl = 'users' THEN
        IF v_owner_admin_id IS NOT NULL AND v_rec_id = v_owner_admin_id THEN
          RETURN jsonb_build_object('success', false, 'error', 'Impossible de supprimer le propriétaire principal de la clinique.');
        END IF;

        SELECT role INTO v_target_role
        FROM public.clinic_members
        WHERE clinic_id = p_clinic_id AND id = v_rec_id AND is_active = true;

        IF v_target_role = 'ADMIN' THEN
          SELECT COUNT(*) INTO v_active_admin_count
          FROM public.clinic_members
          WHERE clinic_id = p_clinic_id AND role = 'ADMIN' AND is_active = true;

          IF COALESCE(v_active_admin_count, 0) <= 1 THEN
            RETURN jsonb_build_object('success', false, 'error', 'Impossible de supprimer le dernier administrateur actif de la clinique.');
          END IF;
        END IF;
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

  -- 5. Merge arrays with authoritative RBAC enforcement
  v_merged := COALESCE(v_current_db, '{}'::jsonb);

  FOREACH v_key IN ARRAY v_keys
  LOOP
    IF v_key = 'users' AND v_actor_role <> 'ADMIN' AND v_current_db ? 'users' THEN
      v_merged := jsonb_set(v_merged, ARRAY['users'], public.strip_sensitive_user_fields(v_current_db->'users'));
    ELSIF v_actor_role = 'SECRETARY' AND v_key IN ('consultations', 'prescriptions', 'clinicalTemplates') AND v_current_db ? v_key THEN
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

-- ----------------------------------------------------------------------------
-- 3. Harden delete_clinic_record_atomic
--    - Strict table allowlist
--    - Active member + DB role + active member-bound device verification
--    - Non-ADMIN cannot delete users; SECRETARY cannot delete medical records
--    - Owner & last-admin protections enforced inside PostgreSQL TX
-- ----------------------------------------------------------------------------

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

  SELECT *
  INTO v_member
  FROM public.clinic_members
  WHERE id = p_member_id
    AND clinic_id = p_clinic_id
    AND is_active = true;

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

  IF v_tbl = 'users' AND v_actor_role <> 'ADMIN' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Accès refusé : Seul l''administrateur peut supprimer des comptes utilisateurs.');
  END IF;

  IF v_actor_role = 'SECRETARY' AND v_tbl IN ('consultations', 'prescriptions', 'clinicalTemplates', 'users') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Accès refusé : Le rôle Secrétaire ne peut pas supprimer de dossiers médicaux.');
  END IF;

  IF v_tbl = 'users' THEN
    SELECT owner_admin_user_id
    INTO v_owner_admin_id
    FROM public.clinics
    WHERE id = p_clinic_id;

    IF v_owner_admin_id IS NOT NULL AND v_rec_id = v_owner_admin_id THEN
      RETURN jsonb_build_object('success', false, 'error', 'Impossible de supprimer le propriétaire principal de la clinique.');
    END IF;

    SELECT role
    INTO v_target_role
    FROM public.clinic_members
    WHERE clinic_id = p_clinic_id AND id = v_rec_id AND is_active = true;

    IF v_target_role = 'ADMIN' THEN
      SELECT COUNT(*)
      INTO v_active_admin_count
      FROM public.clinic_members
      WHERE clinic_id = p_clinic_id AND role = 'ADMIN' AND is_active = true;

      IF COALESCE(v_active_admin_count, 0) <= 1 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Impossible de supprimer le dernier administrateur actif de la clinique.');
      END IF;
    END IF;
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
-- 4. Harden migrate_existing_clinic_tx
--    - Drops unhardened 17-arg overload so no unauthenticated overload stays callable
--    - Requires valid unused unexpired 'mig-%' token bound to license & device
--    - Validates tombstones strictly against allowed sync tables
-- ----------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.migrate_existing_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT, TIMESTAMPTZ, JSONB, TEXT, TEXT, TEXT, JSONB, JSONB
);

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
SET search_path = public
AS $$
DECLARE
  v_auth_row public.clinic_setup_authorizations%ROWTYPE;
  v_clean_key TEXT := UPPER(TRIM(COALESCE(p_license_key, '')));
  v_clean_dev TEXT := TRIM(COALESCE(p_device_id, ''));
  v_clean_token TEXT := TRIM(COALESCE(p_migration_token, ''));
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_sanitized_db JSONB;
  v_member JSONB;
  v_member_id TEXT;
  v_member_username TEXT;
  v_member_role TEXT;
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

  -- Validate deleted records allowlist BEFORE inserting clinic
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
          id, clinic_id, auth_user_id, internal_auth_email, username, display_name, role,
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
    public.strip_sensitive_user_fields(COALESCE(p_database_data->'users', '[]'::jsonb))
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
    'CLINIC_MIGRATED_FROM_LOCAL',
    p_owner_admin_user_id,
    v_clean_dev,
    'Migration complète depuis SQLite locale vers Supabase pour la licence ' || v_clean_key,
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
-- 5. Lock Down Execute Privileges Strictly to service_role
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.is_allowed_sync_table(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_allowed_sync_table(TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.setup_initial_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TIMESTAMPTZ, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.setup_initial_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TIMESTAMPTZ, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB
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

REVOKE ALL ON FUNCTION public.migrate_existing_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT, TIMESTAMPTZ, JSONB, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migrate_existing_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT, TIMESTAMPTZ, JSONB, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT
) TO service_role;
