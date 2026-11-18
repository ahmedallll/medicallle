-- ============================================================================
-- MediFlow DZ — Supabase PostgreSQL Schema & Atomic Clinic RPCs
-- Business Model:
--   ONE COMMERCIAL LICENCE = ONE CLINIC = ONE ADMIN + EMPLOYEES + COMPUTERS
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Core Clinic Tables
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.clinics (
  id TEXT PRIMARY KEY,
  license_key TEXT UNIQUE NOT NULL,
  clinic_name TEXT NOT NULL,
  doctor_name TEXT NOT NULL,
  specialty TEXT NOT NULL DEFAULT 'Médecine Générale',
  settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  owner_admin_user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_clinics_license_key
  ON public.clinics (UPPER(license_key));

CREATE TABLE IF NOT EXISTS public.clinic_licenses (
  id TEXT PRIMARY KEY,
  clinic_id TEXT UNIQUE NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  license_key TEXT UNIQUE NOT NULL,
  license_type TEXT CHECK (license_type IN ('trial', 'lifetime') OR license_type IS NULL),
  status TEXT NOT NULL DEFAULT 'active',
  activated_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ DEFAULT timezone('utc', now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_clinic_licenses_key
  ON public.clinic_licenses (UPPER(license_key));

CREATE TABLE IF NOT EXISTS public.clinic_members (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  internal_auth_email TEXT UNIQUE,
  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'DOCTOR', 'SECRETARY')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  requires_password_change BOOLEAN NOT NULL DEFAULT false,
  -- Server-only temporary migration hashes (never exposed to clients or RLS roles; cleared once migrated to Supabase Auth)
  legacy_password_hash TEXT,
  legacy_password_salt TEXT,
  password_migrated_at TIMESTAMPTZ,
  data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (clinic_id, username)
);

CREATE INDEX IF NOT EXISTS idx_clinic_members_clinic
  ON public.clinic_members (clinic_id);
CREATE INDEX IF NOT EXISTS idx_clinic_members_auth_user
  ON public.clinic_members (auth_user_id);
CREATE INDEX IF NOT EXISTS idx_clinic_members_clinic_username
  ON public.clinic_members (clinic_id, LOWER(username));

CREATE TABLE IF NOT EXISTS public.clinic_devices (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  member_id TEXT REFERENCES public.clinic_members(id) ON DELETE SET NULL,
  last_username TEXT,
  last_user_display_name TEXT,
  device_name TEXT NOT NULL DEFAULT 'Poste Médical',
  registered_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  last_verified_at TIMESTAMPTZ DEFAULT timezone('utc', now()),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (clinic_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_clinic_devices_clinic
  ON public.clinic_devices (clinic_id);
CREATE INDEX IF NOT EXISTS idx_clinic_devices_device
  ON public.clinic_devices (device_id);
CREATE INDEX IF NOT EXISTS idx_clinic_devices_status
  ON public.clinic_devices (clinic_id, status);

CREATE TABLE IF NOT EXISTS public.clinic_data (
  clinic_id TEXT PRIMARY KEY REFERENCES public.clinics(id) ON DELETE CASCADE,
  database_data JSONB NOT NULL,
  version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS public.clinic_setup_authorizations (
  token TEXT PRIMARY KEY,
  license_key TEXT NOT NULL,
  device_id TEXT NOT NULL,
  license_type TEXT,
  license_status TEXT,
  license_expires_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_setup_auth_license_device
  ON public.clinic_setup_authorizations (UPPER(license_key), device_id);

CREATE TABLE IF NOT EXISTS public.clinic_deleted_records (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  table_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  deleted_by TEXT,
  UNIQUE (clinic_id, table_name, record_id)
);

CREATE INDEX IF NOT EXISTS idx_deleted_records_clinic
  ON public.clinic_deleted_records (clinic_id, table_name);

CREATE TABLE IF NOT EXISTS public.clinic_audit_log (
  id TEXT PRIMARY KEY,
  clinic_id TEXT REFERENCES public.clinics(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  member_id TEXT,
  device_id TEXT,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_audit_log_clinic_created
  ON public.clinic_audit_log (clinic_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.clinic_auth_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  locked_until TIMESTAMPTZ
);

-- Enable Realtime change notifications for clinic_data & clinic_devices (RLS-filtered; payload never broadcasts unauthenticated PII)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.clinic_data;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.clinic_devices;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Helper Functions for Tombstone Normalization & Safe JSONB Merging
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.normalize_sync_table_name(p_raw TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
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

CREATE OR REPLACE FUNCTION public.strip_sensitive_user_fields(p_users JSONB)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT COALESCE(
    (
      SELECT jsonb_agg(
        elem - 'password' - 'passwordHash' - 'password_hash' - 'salt' - 'legacyPasswordHash' - 'legacyPasswordSalt' - 'internalAuthEmail'
      )
      FROM jsonb_array_elements(COALESCE(p_users, '[]'::jsonb)) AS elem
      WHERE jsonb_typeof(elem) = 'object' AND COALESCE(elem->>'id', '') <> ''
    ),
    '[]'::jsonb
  );
$$;

CREATE OR REPLACE FUNCTION public.merge_clinic_jsonb_array(
  p_clinic_id TEXT,
  p_table_key TEXT,
  p_base_arr JSONB,
  p_update_arr JSONB,
  p_is_stale BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_result JSONB := '[]'::jsonb;
BEGIN
  WITH
    deleted_ids AS (
      SELECT record_id
      FROM public.clinic_deleted_records
      WHERE clinic_id = p_clinic_id
        AND public.normalize_sync_table_name(table_name) = p_table_key
    ),
    base_items AS (
      SELECT
        elem->>'id' AS id,
        elem AS item,
        COALESCE(elem->>'updatedAt', elem->>'createdAt', '') AS ts,
        0 AS src_rank
      FROM jsonb_array_elements(COALESCE(p_base_arr, '[]'::jsonb)) AS elem
      WHERE jsonb_typeof(elem) = 'object'
        AND COALESCE(elem->>'id', '') <> ''
        AND NOT EXISTS (SELECT 1 FROM deleted_ids d WHERE d.record_id = elem->>'id')
    ),
    update_items AS (
      SELECT
        elem->>'id' AS id,
        elem AS item,
        COALESCE(elem->>'updatedAt', elem->>'createdAt', '') AS ts,
        1 AS src_rank
      FROM jsonb_array_elements(COALESCE(p_update_arr, '[]'::jsonb)) AS elem
      WHERE jsonb_typeof(elem) = 'object'
        AND COALESCE(elem->>'id', '') <> ''
        AND NOT EXISTS (SELECT 1 FROM deleted_ids d WHERE d.record_id = elem->>'id')
    ),
    combined AS (
      SELECT
        COALESCE(u.id, b.id) AS id,
        CASE
          WHEN u.id IS NULL THEN b.item
          WHEN b.id IS NULL THEN u.item
          WHEN p_is_stale THEN
            CASE WHEN u.ts <> '' AND b.ts <> '' AND u.ts > b.ts THEN u.item ELSE b.item END
          ELSE
            CASE WHEN b.ts = '' OR u.ts >= b.ts THEN u.item ELSE b.item END
        END AS chosen
      FROM base_items b
      FULL OUTER JOIN update_items u ON u.id = b.id
    )
  SELECT COALESCE(jsonb_agg(chosen), '[]'::jsonb)
  INTO v_result
  FROM combined;

  IF p_table_key = 'users' THEN
    v_result := public.strip_sensitive_user_fields(v_result);
  END IF;

  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Atomic RPCs (Called via Edge Functions with service_role)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.setup_initial_clinic_tx(
  p_setup_token TEXT,
  p_clinic_id TEXT,
  p_license_id TEXT,
  p_license_key TEXT,
  p_clinic_name TEXT,
  p_doctor_name TEXT,
  p_specialty TEXT,
  p_settings_json JSONB,
  p_license_type TEXT,
  p_license_status TEXT,
  p_license_expires_at TIMESTAMPTZ,
  p_admin_id TEXT,
  p_admin_auth_user_id UUID,
  p_admin_internal_email TEXT,
  p_admin_username TEXT,
  p_admin_display_name TEXT,
  p_device_row_id TEXT,
  p_device_id TEXT,
  p_device_name TEXT,
  p_initial_db JSONB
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
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_sanitized_db JSONB;
BEGIN
  IF v_clean_key = '' OR v_clean_dev = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Clé de licence ou identifiant d''appareil manquant.');
  END IF;

  IF EXISTS (SELECT 1 FROM public.clinics WHERE UPPER(license_key) = v_clean_key) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Cette licence est déjà associée à une clinique enregistrée. Utilisez la connexion du personnel.'
    );
  END IF;

  SELECT *
  INTO v_auth_row
  FROM public.clinic_setup_authorizations
  WHERE token = TRIM(COALESCE(p_setup_token, ''))
    AND UPPER(license_key) = v_clean_key
    AND used_at IS NULL
  FOR UPDATE;

  IF NOT FOUND OR v_auth_row.expires_at < v_now THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Jeton d''autorisation d''installation invalide, manquant ou expiré. Veuillez d''abord activer la licence.'
    );
  END IF;

  IF v_auth_row.device_id <> v_clean_dev THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Cette autorisation d''installation appartient à un autre appareil.'
    );
  END IF;

  UPDATE public.clinic_setup_authorizations
  SET used_at = v_now
  WHERE token = v_auth_row.token;

  INSERT INTO public.clinics (
    id, license_key, clinic_name, doctor_name, specialty, settings_json, owner_admin_user_id, created_at, updated_at
  ) VALUES (
    p_clinic_id,
    v_clean_key,
    TRIM(p_clinic_name),
    TRIM(p_doctor_name),
    COALESCE(NULLIF(TRIM(p_specialty), ''), 'Médecine Générale'),
    COALESCE(p_settings_json, '{}'::jsonb),
    p_admin_id,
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

  INSERT INTO public.clinic_members (
    id, clinic_id, auth_user_id, internal_auth_email, username, display_name, role,
    is_active, requires_password_change, password_migrated_at, data_json, created_at, updated_at
  ) VALUES (
    p_admin_id,
    p_clinic_id,
    p_admin_auth_user_id,
    p_admin_internal_email,
    LOWER(TRIM(p_admin_username)),
    TRIM(p_admin_display_name),
    'ADMIN',
    true,
    false,
    v_now,
    jsonb_build_object(
      'id', p_admin_id,
      'username', LOWER(TRIM(p_admin_username)),
      'displayName', TRIM(p_admin_display_name),
      'role', 'ADMIN',
      'isActive', true,
      'createdAt', v_now
    ),
    v_now,
    v_now
  );

  INSERT INTO public.clinic_devices (
    id, clinic_id, device_id, member_id, last_username, last_user_display_name,
    device_name, registered_at, last_activity_at, last_verified_at, status, created_at
  ) VALUES (
    p_device_row_id,
    p_clinic_id,
    v_clean_dev,
    p_admin_id,
    LOWER(TRIM(p_admin_username)),
    TRIM(p_admin_display_name),
    COALESCE(NULLIF(TRIM(p_device_name), ''), 'Poste Administrateur Principal'),
    v_now,
    v_now,
    v_now,
    'active',
    v_now
  );

  v_sanitized_db := jsonb_set(
    COALESCE(p_initial_db, '{}'::jsonb),
    '{users}',
    public.strip_sensitive_user_fields(COALESCE(p_initial_db->'users', '[]'::jsonb))
  );

  INSERT INTO public.clinic_data (clinic_id, database_data, version, updated_at, updated_by)
  VALUES (p_clinic_id, v_sanitized_db, 1, v_now, p_admin_id);

  INSERT INTO public.clinic_audit_log (id, clinic_id, event_type, member_id, device_id, details, created_at)
  VALUES (
    'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    'CLINIC_CREATED',
    p_admin_id,
    v_clean_dev,
    'Clinique initialisée sur Supabase avec licence ' || v_clean_key,
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'version', 1,
    'databaseData', v_sanitized_db
  );
END;
$$;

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
  v_deleted_out JSONB := '[]'::jsonb;
BEGIN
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

  -- Persist incoming deletion tombstones
  IF jsonb_typeof(p_deleted_records) = 'array' THEN
    FOR v_del_elem IN SELECT * FROM jsonb_array_elements(p_deleted_records)
    LOOP
      v_rec_id := NULLIF(TRIM(COALESCE(v_del_elem->>'recordId', v_del_elem->>'id', '')), '');
      IF v_rec_id IS NOT NULL THEN
        v_tbl := public.normalize_sync_table_name(COALESCE(v_del_elem->>'tableName', v_del_elem->>'module', 'records'));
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
      END IF;
    END LOOP;
  END IF;

  v_merged := COALESCE(v_current_db, '{}'::jsonb);

  FOREACH v_key IN ARRAY v_keys
  LOOP
    IF v_key = 'users' AND p_role <> 'ADMIN' AND v_current_db ? 'users' THEN
      v_merged := jsonb_set(v_merged, ARRAY['users'], public.strip_sensitive_user_fields(v_current_db->'users'));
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

  IF p_role = 'ADMIN' AND p_incoming_db ? 'settings' AND jsonb_typeof(p_incoming_db->'settings') = 'object' THEN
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

  IF NULLIF(TRIM(COALESCE(p_device_id, '')), '') IS NOT NULL THEN
    UPDATE public.clinic_devices
    SET last_activity_at = v_now
    WHERE clinic_id = p_clinic_id AND device_id = TRIM(p_device_id);
  END IF;

  INSERT INTO public.clinic_audit_log (id, clinic_id, event_type, member_id, device_id, details, created_at)
  VALUES (
    'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    p_clinic_id,
    'DATA_SYNC',
    p_member_id,
    NULLIF(TRIM(COALESCE(p_device_id, '')), ''),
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
  v_tbl TEXT := public.normalize_sync_table_name(p_table_name);
  v_rec_id TEXT := TRIM(COALESCE(p_record_id, ''));
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_new_version BIGINT;
  v_updated_db JSONB;
  v_filtered JSONB;
BEGIN
  IF v_tbl = '' OR v_rec_id = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Paramètres de suppression invalides.');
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
    NULLIF(TRIM(COALESCE(p_device_id, '')), ''),
    v_tbl || ':' || v_rec_id,
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'version', v_new_version
  );
END;
$$;
