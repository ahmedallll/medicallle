-- ============================================================================
-- MediFlow DZ — Incremental Migration 202611250001: Commercial Product Editions
-- Adds support for two commercial editions:
--   - SINGLE_USER -> MediFlow DZ SOLO
--   - MULTI_USER  -> MediFlow DZ CLINIC
--
-- Non-destructive incremental migration:
--   * Never alters or drops existing clinic, patient, consultation, employee, or device records.
--   * Defaults all existing legacy rows cleanly to 'MULTI_USER'.
--   * Enforces SINGLE_USER restrictions at both RPC and database trigger/RLS layers.
-- ============================================================================

-- 1. Helper to normalize edition text strictly to 'SINGLE_USER' or 'MULTI_USER'
CREATE OR REPLACE FUNCTION public.normalize_product_edition(p_raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN UPPER(TRIM(COALESCE(p_raw, ''))) = 'SINGLE_USER' THEN 'SINGLE_USER'
    ELSE 'MULTI_USER'
  END;
$$;

REVOKE ALL ON FUNCTION public.normalize_product_edition(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalize_product_edition(TEXT) TO authenticated, service_role;

-- 2. Add edition columns incrementally across licensing & clinic tables
ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS edition TEXT NOT NULL DEFAULT 'MULTI_USER';

ALTER TABLE public.clinic_licenses
  ADD COLUMN IF NOT EXISTS edition TEXT NOT NULL DEFAULT 'MULTI_USER';

ALTER TABLE public.clinic_setup_authorizations
  ADD COLUMN IF NOT EXISTS edition TEXT NOT NULL DEFAULT 'MULTI_USER';

ALTER TABLE public.clinic_pending_device_authorizations
  ADD COLUMN IF NOT EXISTS edition TEXT NOT NULL DEFAULT 'MULTI_USER';

UPDATE public.clinics
SET edition = 'MULTI_USER'
WHERE edition IS NULL OR UPPER(TRIM(edition)) NOT IN ('SINGLE_USER', 'MULTI_USER');

UPDATE public.clinic_licenses
SET edition = 'MULTI_USER'
WHERE edition IS NULL OR UPPER(TRIM(edition)) NOT IN ('SINGLE_USER', 'MULTI_USER');

UPDATE public.clinic_setup_authorizations
SET edition = 'MULTI_USER'
WHERE edition IS NULL OR UPPER(TRIM(edition)) NOT IN ('SINGLE_USER', 'MULTI_USER');

UPDATE public.clinic_pending_device_authorizations
SET edition = 'MULTI_USER'
WHERE edition IS NULL OR UPPER(TRIM(edition)) NOT IN ('SINGLE_USER', 'MULTI_USER');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'clinics_edition_check' AND conrelid = 'public.clinics'::regclass
  ) THEN
    ALTER TABLE public.clinics
      ADD CONSTRAINT clinics_edition_check CHECK (edition IN ('SINGLE_USER', 'MULTI_USER'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'clinic_licenses_edition_check' AND conrelid = 'public.clinic_licenses'::regclass
  ) THEN
    ALTER TABLE public.clinic_licenses
      ADD CONSTRAINT clinic_licenses_edition_check CHECK (edition IN ('SINGLE_USER', 'MULTI_USER'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'clinic_setup_auth_edition_check' AND conrelid = 'public.clinic_setup_authorizations'::regclass
  ) THEN
    ALTER TABLE public.clinic_setup_authorizations
      ADD CONSTRAINT clinic_setup_auth_edition_check CHECK (edition IN ('SINGLE_USER', 'MULTI_USER'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'clinic_pending_dev_auth_edition_check' AND conrelid = 'public.clinic_pending_device_authorizations'::regclass
  ) THEN
    ALTER TABLE public.clinic_pending_device_authorizations
      ADD CONSTRAINT clinic_pending_dev_auth_edition_check CHECK (edition IN ('SINGLE_USER', 'MULTI_USER'));
  END IF;
END $$;

-- 3. Clinic edition & owner lookup helpers for RLS + Triggers
CREATE OR REPLACE FUNCTION public.current_clinic_edition()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT c.edition
      FROM public.clinics c
      WHERE c.id = public.current_clinic_id()
      LIMIT 1
    ),
    'MULTI_USER'
  );
$$;

REVOKE ALL ON FUNCTION public.current_clinic_edition() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_clinic_edition() TO authenticated, service_role;

-- Enforce SINGLE_USER in RLS membership helpers so downgraded/non-owner tokens cannot pass RLS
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
    JOIN public.clinics c
      ON c.id = m.clinic_id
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
      AND (
        c.edition <> 'SINGLE_USER'
        OR (
          c.owner_admin_user_id IS NOT NULL AND m.id = c.owner_admin_user_id
        )
        OR (
          c.owner_admin_user_id IS NULL AND m.role = 'ADMIN'
        )
      )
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
    JOIN public.clinics c
      ON c.id = m.clinic_id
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
      AND (
        c.edition <> 'SINGLE_USER'
        OR c.owner_admin_user_id IS NULL
        OR m.id = c.owner_admin_user_id
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_clinic_member() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_clinic_member() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_clinic_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_clinic_admin() TO authenticated, service_role;

-- 4. Database Trigger blocking INSERT of additional members into a SINGLE_USER clinic
--    (Preserves existing members non-destructively on downgrade from MULTI_USER -> SINGLE_USER)
CREATE OR REPLACE FUNCTION public.enforce_single_user_clinic_members_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_edition TEXT;
  v_existing_count BIGINT;
BEGIN
  SELECT c.edition
  INTO v_edition
  FROM public.clinics c
  WHERE c.id = NEW.clinic_id;

  IF COALESCE(v_edition, 'MULTI_USER') = 'SINGLE_USER' THEN
    SELECT COUNT(*)
    INTO v_existing_count
    FROM public.clinic_members m
    WHERE m.clinic_id = NEW.clinic_id
      AND COALESCE(m.pending_deletion, FALSE) = FALSE;

    IF v_existing_count >= 1 THEN
      RAISE EXCEPTION 'EDITION_SINGLE_USER_VIOLATION: Cette licence MediFlow DZ SOLO (mono-utilisateur) n''autorise qu''un seul compte administrateur.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_single_user_clinic_members ON public.clinic_members;
CREATE TRIGGER trg_enforce_single_user_clinic_members
BEFORE INSERT ON public.clinic_members
FOR EACH ROW
EXECUTE FUNCTION public.enforce_single_user_clinic_members_insert();

-- 5. Update setup_initial_clinic_tx to store authoritative edition & embed in settings
DROP FUNCTION IF EXISTS public.setup_initial_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TIMESTAMPTZ,
  TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB
);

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
  p_initial_db JSONB,
  p_edition TEXT DEFAULT 'MULTI_USER'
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
  v_now TIMESTAMPTZ := clock_timestamp();
  v_edition TEXT;
  v_settings_json JSONB;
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

  -- Authoritative edition comes strictly from server-issued setup authorization (falling back to parameter only if setup row lacks explicit override)
  v_edition := public.normalize_product_edition(COALESCE(NULLIF(TRIM(COALESCE(v_auth_row.edition, '')), ''), p_edition));
  v_settings_json := jsonb_set(COALESCE(p_settings_json, '{}'::jsonb), '{edition}', to_jsonb(v_edition), true);

  UPDATE public.clinic_setup_authorizations
  SET used_at = v_now
  WHERE token = v_auth_row.token;

  INSERT INTO public.clinics (
    id, license_key, edition, clinic_name, doctor_name, specialty, settings_json, owner_admin_user_id, created_at, updated_at
  ) VALUES (
    p_clinic_id,
    v_clean_key,
    v_edition,
    TRIM(p_clinic_name),
    TRIM(p_doctor_name),
    COALESCE(NULLIF(TRIM(p_specialty), ''), 'Médecine Générale'),
    v_settings_json,
    p_admin_id,
    v_now,
    v_now
  );

  INSERT INTO public.clinic_licenses (
    id, clinic_id, license_key, edition, license_type, status, activated_at, expires_at, last_verified_at, created_at, updated_at
  ) VALUES (
    p_license_id,
    p_clinic_id,
    v_clean_key,
    v_edition,
    COALESCE(NULLIF(TRIM(COALESCE(v_auth_row.license_type, '')), ''), p_license_type),
    COALESCE(NULLIF(COALESCE(v_auth_row.license_status, p_license_status), ''), 'active'),
    v_now,
    COALESCE(v_auth_row.license_expires_at, p_license_expires_at),
    v_now,
    v_now,
    v_now
  );

  INSERT INTO public.clinic_members (
    id, clinic_id, auth_user_id, internal_auth_email, username, display_name, role, permissions_json,
    is_active, requires_password_change, password_migrated_at, data_json, created_at, updated_at
  ) VALUES (
    p_admin_id,
    p_clinic_id,
    p_admin_auth_user_id,
    p_admin_internal_email,
    LOWER(TRIM(p_admin_username)),
    TRIM(p_admin_display_name),
    'ADMIN',
    '{}'::jsonb,
    true,
    false,
    v_now,
    jsonb_build_object(
      'id', p_admin_id,
      'username', LOWER(TRIM(p_admin_username)),
      'displayName', TRIM(p_admin_display_name),
      'role', 'ADMIN',
      'permissions', '{}'::jsonb,
      'isClinicOwner', true,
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
    public.build_clinic_users_projection(p_clinic_id),
    true
  );
  v_sanitized_db := jsonb_set(
    v_sanitized_db,
    '{settings}',
    COALESCE(v_sanitized_db->'settings', '{}'::jsonb) || jsonb_build_object('edition', v_edition),
    true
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
    'Clinique initialisée sur Supabase avec licence ' || v_clean_key || ' (édition ' || v_edition || ')',
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'edition', v_edition,
    'version', 1,
    'databaseData', v_sanitized_db
  );
END;
$$;

REVOKE ALL ON FUNCTION public.setup_initial_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TIMESTAMPTZ,
  TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.setup_initial_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TIMESTAMPTZ,
  TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT
) TO service_role;

-- 6. Update migrate_existing_clinic_tx to persist edition and guard SINGLE_USER migrations
DROP FUNCTION IF EXISTS public.migrate_existing_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT, TIMESTAMPTZ,
  JSONB, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT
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
  p_migration_token TEXT DEFAULT NULL,
  p_edition TEXT DEFAULT 'MULTI_USER'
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
  v_edition TEXT;
  v_settings_json JSONB;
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
  v_members_count INTEGER := 0;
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

  v_edition := public.normalize_product_edition(COALESCE(NULLIF(TRIM(COALESCE(v_auth_row.edition, '')), ''), p_edition));
  v_members_count := CASE WHEN jsonb_typeof(p_members) = 'array' THEN jsonb_array_length(p_members) ELSE 0 END;

  IF v_edition = 'SINGLE_USER' AND v_members_count > 1 THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Une licence MediFlow DZ SOLO (mono-utilisateur) n''autorise qu''un seul compte administrateur lors de la migration.'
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

  v_settings_json := jsonb_set(COALESCE(p_settings_json, '{}'::jsonb), '{edition}', to_jsonb(v_edition), true);

  UPDATE public.clinic_setup_authorizations
  SET used_at = v_now
  WHERE token = v_auth_row.token;

  INSERT INTO public.clinics (
    id, license_key, edition, clinic_name, doctor_name, specialty, settings_json, owner_admin_user_id, created_at, updated_at
  ) VALUES (
    p_clinic_id,
    v_clean_key,
    v_edition,
    COALESCE(NULLIF(TRIM(p_clinic_name), ''), 'Cabinet Médical'),
    COALESCE(NULLIF(TRIM(p_doctor_name), ''), 'Médecin'),
    COALESCE(NULLIF(TRIM(p_specialty), ''), 'Médecine Générale'),
    v_settings_json,
    p_owner_admin_user_id,
    v_now,
    v_now
  );

  INSERT INTO public.clinic_licenses (
    id, clinic_id, license_key, edition, license_type, status, activated_at, expires_at, last_verified_at, created_at, updated_at
  ) VALUES (
    p_license_id,
    p_clinic_id,
    v_clean_key,
    v_edition,
    COALESCE(NULLIF(TRIM(COALESCE(v_auth_row.license_type, '')), ''), p_license_type),
    COALESCE(NULLIF(COALESCE(v_auth_row.license_status, p_license_status), ''), 'active'),
    v_now,
    COALESCE(v_auth_row.license_expires_at, p_license_expires_at),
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
          COALESCE(v_member->'permissions', '{}'::jsonb),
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
            'permissions', COALESCE(v_member->'permissions', '{}'::jsonb),
            'isClinicOwner', (v_member_id = p_owner_admin_user_id),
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
  v_sanitized_db := jsonb_set(
    v_sanitized_db,
    '{settings}',
    COALESCE(v_sanitized_db->'settings', '{}'::jsonb) || jsonb_build_object('edition', v_edition),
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
    'CLINIC_MIGRATED_FROM_LOCAL',
    p_owner_admin_user_id,
    v_clean_dev,
    'Clinique migrée depuis SQLite local vers Supabase (édition ' || v_edition || ')',
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'clinicId', p_clinic_id,
    'edition', v_edition,
    'version', 1,
    'databaseData', v_sanitized_db
  );
END;
$$;

REVOKE ALL ON FUNCTION public.migrate_existing_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT, TIMESTAMPTZ,
  JSONB, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migrate_existing_clinic_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT, TIMESTAMPTZ,
  JSONB, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT, TEXT
) TO service_role;

-- 7. Update upsert_pending_device_authorization_tx to store edition
DROP FUNCTION IF EXISTS public.upsert_pending_device_authorization_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, INTEGER
);

CREATE OR REPLACE FUNCTION public.upsert_pending_device_authorization_tx(
  p_clinic_id TEXT,
  p_license_key TEXT,
  p_device_id TEXT,
  p_license_type TEXT DEFAULT NULL,
  p_license_status TEXT DEFAULT 'active',
  p_license_expires_at TIMESTAMPTZ DEFAULT NULL,
  p_ttl_seconds INTEGER DEFAULT 1800,
  p_edition TEXT DEFAULT 'MULTI_USER'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clinic public.clinics%ROWTYPE;
  v_device public.clinic_devices%ROWTYPE;
  v_existing public.clinic_pending_device_authorizations%ROWTYPE;
  v_clean_clinic_id TEXT := TRIM(COALESCE(p_clinic_id, ''));
  v_clean_key TEXT := UPPER(TRIM(COALESCE(p_license_key, '')));
  v_clean_dev TEXT := TRIM(COALESCE(p_device_id, ''));
  v_now TIMESTAMPTZ := clock_timestamp();
  v_ttl INTEGER := GREATEST(60, LEAST(COALESCE(p_ttl_seconds, 1800), 86400));
  v_expires_at TIMESTAMPTZ := v_now + make_interval(secs => v_ttl);
  v_edition TEXT := public.normalize_product_edition(p_edition);
  v_auth_id TEXT;
  v_created_at TIMESTAMPTZ;
BEGIN
  IF v_clean_clinic_id = '' OR v_clean_key = '' OR v_clean_dev = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'errorCode', 'INVALID_PARAMS',
      'error', 'Paramètres d''autorisation en attente incomplets.'
    );
  END IF;

  SELECT *
  INTO v_clinic
  FROM public.clinics
  WHERE id = v_clean_clinic_id
    AND UPPER(license_key) = v_clean_key;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'errorCode', 'CLINIC_NOT_FOUND',
      'error', 'Clinique introuvable pour cette licence.'
    );
  END IF;

  SELECT *
  INTO v_device
  FROM public.clinic_devices
  WHERE clinic_id = v_clean_clinic_id
    AND device_id = v_clean_dev
  FOR UPDATE;

  IF FOUND AND v_device.status = 'revoked' THEN
    RETURN jsonb_build_object(
      'success', false,
      'isRevoked', true,
      'errorCode', 'DEVICE_REVOKED',
      'error', 'Cet appareil a été révoqué par l''administrateur de la clinique.'
    );
  END IF;

  SELECT *
  INTO v_existing
  FROM public.clinic_pending_device_authorizations
  WHERE clinic_id = v_clean_clinic_id
    AND device_id = v_clean_dev
  FOR UPDATE;

  IF FOUND THEN
    v_created_at := CASE
      WHEN v_existing.consumed_at IS NULL AND v_existing.expires_at > v_now
      THEN v_existing.created_at
      ELSE v_now
    END;

    UPDATE public.clinic_pending_device_authorizations
    SET license_key = v_clean_key,
        edition = v_edition,
        license_type = p_license_type,
        license_status = COALESCE(NULLIF(TRIM(COALESCE(p_license_status, '')), ''), 'active'),
        license_expires_at = p_license_expires_at,
        created_at = v_created_at,
        expires_at = v_expires_at,
        consumed_at = NULL,
        consumed_by_member_id = NULL
    WHERE id = v_existing.id
    RETURNING id INTO v_auth_id;
  ELSE
    v_auth_id := 'pda-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex');
    INSERT INTO public.clinic_pending_device_authorizations (
      id, clinic_id, license_key, device_id, edition, license_type, license_status,
      license_expires_at, created_at, expires_at, consumed_at, consumed_by_member_id
    ) VALUES (
      v_auth_id, v_clean_clinic_id, v_clean_key, v_clean_dev, v_edition,
      p_license_type, COALESCE(NULLIF(TRIM(COALESCE(p_license_status, '')), ''), 'active'),
      p_license_expires_at, v_now, v_expires_at, NULL, NULL
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'authorizationId', v_auth_id,
    'edition', v_edition,
    'expiresAt', v_expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_pending_device_authorization_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, INTEGER, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_pending_device_authorization_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, INTEGER, TEXT
) TO service_role;

-- 8. New Controlled Edition Sync RPC (when Cloudflare Worker upgrades/downgrades a license)
CREATE OR REPLACE FUNCTION public.sync_clinic_edition_from_worker_tx(
  p_clinic_id TEXT,
  p_license_key TEXT,
  p_edition TEXT,
  p_license_type TEXT DEFAULT NULL,
  p_license_status TEXT DEFAULT NULL,
  p_license_expires_at TIMESTAMPTZ DEFAULT NULL,
  p_device_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clinic public.clinics%ROWTYPE;
  v_data_row public.clinic_data%ROWTYPE;
  v_clean_key TEXT := UPPER(TRIM(COALESCE(p_license_key, '')));
  v_next_edition TEXT := public.normalize_product_edition(p_edition);
  v_prev_edition TEXT;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_next_settings JSONB;
  v_new_version BIGINT;
  v_changed BOOLEAN := FALSE;
BEGIN
  SELECT *
  INTO v_clinic
  FROM public.clinics
  WHERE id = p_clinic_id
    AND UPPER(license_key) = v_clean_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Clinique introuvable.');
  END IF;

  v_prev_edition := COALESCE(v_clinic.edition, 'MULTI_USER');
  v_changed := (v_prev_edition IS DISTINCT FROM v_next_edition);

  UPDATE public.clinics
  SET edition = v_next_edition,
      settings_json = jsonb_set(COALESCE(settings_json, '{}'::jsonb), '{edition}', to_jsonb(v_next_edition), true),
      updated_at = v_now
  WHERE id = p_clinic_id;

  UPDATE public.clinic_licenses
  SET edition = v_next_edition,
      license_type = COALESCE(NULLIF(TRIM(COALESCE(p_license_type, '')), ''), license_type),
      status = COALESCE(NULLIF(TRIM(COALESCE(p_license_status, '')), ''), status),
      expires_at = CASE WHEN p_license_expires_at IS NOT NULL OR p_license_type = 'lifetime' THEN p_license_expires_at ELSE expires_at END,
      last_verified_at = v_now,
      updated_at = v_now
  WHERE clinic_id = p_clinic_id
    AND UPPER(license_key) = v_clean_key;

  SELECT *
  INTO v_data_row
  FROM public.clinic_data
  WHERE clinic_id = p_clinic_id
  FOR UPDATE;

  IF FOUND THEN
    v_next_settings := COALESCE(v_data_row.database_data->'settings', '{}'::jsonb) || jsonb_build_object('edition', v_next_edition);
    v_new_version := CASE WHEN v_changed THEN COALESCE(v_data_row.version, 1) + 1 ELSE COALESCE(v_data_row.version, 1) END;

    UPDATE public.clinic_data
    SET database_data = jsonb_set(COALESCE(database_data, '{}'::jsonb), '{settings}', v_next_settings, true),
        version = v_new_version,
        updated_at = v_now
    WHERE clinic_id = p_clinic_id;
  ELSE
    v_new_version := 1;
  END IF;

  IF v_changed THEN
    -- If downgraded to SINGLE_USER, immediately revoke active sessions belonging to non-owner members
    IF v_next_edition = 'SINGLE_USER' THEN
      UPDATE public.clinic_member_sessions
      SET revoked_at = COALESCE(revoked_at, v_now)
      WHERE clinic_id = p_clinic_id
        AND revoked_at IS NULL
        AND member_id IS DISTINCT FROM v_clinic.owner_admin_user_id;
    END IF;

    INSERT INTO public.clinic_audit_log (
      id, clinic_id, event_type, member_id, device_id, details, created_at
    ) VALUES (
      'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
      p_clinic_id,
      'LICENSE_EDITION_CHANGED',
      NULL,
      NULLIF(TRIM(COALESCE(p_device_id, '')), ''),
      'Édition commerciale mise à jour : ' || v_prev_edition || ' -> ' || v_next_edition,
      v_now
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'changed', v_changed,
    'previousEdition', v_prev_edition,
    'edition', v_next_edition,
    'version', v_new_version
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_clinic_edition_from_worker_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_clinic_edition_from_worker_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT
) TO service_role;

-- 9. Update Session Registry TX to reject non-owner logins/sessions in SINGLE_USER edition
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
  v_clinic public.clinics%ROWTYPE;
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

  SELECT *
  INTO v_clinic
  FROM public.clinics
  WHERE id = v_clinic_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'statusCode', 404, 'error', 'Clinique introuvable.');
  END IF;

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

  IF COALESCE(v_clinic.edition, 'MULTI_USER') = 'SINGLE_USER' THEN
    IF NOT (
      (v_clinic.owner_admin_user_id IS NOT NULL AND v_member.id = v_clinic.owner_admin_user_id)
      OR (v_clinic.owner_admin_user_id IS NULL AND v_member.role = 'ADMIN')
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'statusCode', 403,
        'error', 'Cette licence MediFlow DZ SOLO (mono-utilisateur) autorise uniquement le compte propriétaire principal.'
      );
    END IF;
  END IF;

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

  IF v_member.session_revoked_at IS NOT NULL AND v_auth_created_at <= v_member.session_revoked_at THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'error', 'Cette session Auth a été créée avant la révocation du compte. Veuillez vous reconnecter.'
    );
  END IF;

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

  v_issued_at := v_auth_created_at;

  UPDATE public.clinic_member_sessions
  SET revoked_at = v_now
  WHERE clinic_id = v_clinic_id
    AND device_id = v_device_id
    AND session_id <> v_sid
    AND revoked_at IS NULL;

  INSERT INTO public.clinic_member_sessions (
    session_id, auth_user_id, clinic_id, member_id, device_id, issued_at, revoked_at, created_at, last_activity_at
  ) VALUES (
    v_sid, p_auth_user_id, v_clinic_id, v_member_id, v_device_id, v_issued_at, NULL, v_now, v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'sessionId', v_sid,
    'issuedAt', v_issued_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.register_clinic_member_session_tx(TEXT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_clinic_member_session_tx(TEXT, UUID, TEXT, TEXT, TEXT) TO service_role;

-- 10. Enforce SINGLE_USER in create_clinic_member_tx, update_clinic_member_access_tx,
--     toggle_clinic_member_active_tx, and begin_clinic_member_deletion_tx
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

  IF COALESCE(v_clinic.edition, 'MULTI_USER') = 'SINGLE_USER' THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'code', 'EDITION_SINGLE_USER',
      'error', 'Cette licence MediFlow DZ SOLO (mono-utilisateur) n''autorise pas la création de comptes employés.'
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

REVOKE ALL ON FUNCTION public.create_clinic_member_tx(
  TEXT, TEXT, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_clinic_member_tx(
  TEXT, TEXT, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, JSONB
) TO service_role;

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

  IF COALESCE(v_clinic.edition, 'MULTI_USER') = 'SINGLE_USER' THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'code', 'EDITION_SINGLE_USER',
      'error', 'La gestion des rôles et permissions des employés est désactivée sous licence MediFlow DZ SOLO.'
    );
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

REVOKE ALL ON FUNCTION public.update_clinic_member_access_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_clinic_member_access_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, JSONB
) TO service_role;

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

  IF COALESCE(v_clinic.edition, 'MULTI_USER') = 'SINGLE_USER' THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'code', 'EDITION_SINGLE_USER',
      'error', 'La gestion des comptes employés est désactivée sous licence MediFlow DZ SOLO.'
    );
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

REVOKE ALL ON FUNCTION public.toggle_clinic_member_active_tx(
  TEXT, TEXT, TEXT, TEXT, BOOLEAN
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_clinic_member_active_tx(
  TEXT, TEXT, TEXT, TEXT, BOOLEAN
) TO service_role;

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

  IF COALESCE(v_clinic.edition, 'MULTI_USER') = 'SINGLE_USER' THEN
    RETURN jsonb_build_object(
      'success', false,
      'statusCode', 403,
      'code', 'EDITION_SINGLE_USER',
      'error', 'La suppression de comptes employés est désactivée sous licence MediFlow DZ SOLO.'
    );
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

REVOKE ALL ON FUNCTION public.begin_clinic_member_deletion_tx(
  TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_clinic_member_deletion_tx(
  TEXT, TEXT, TEXT, TEXT
) TO service_role;

-- 11. Upgrade sync_clinic_data_atomic so client settings.edition / license tampering is impossible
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
  v_clinic public.clinics%ROWTYPE;
  v_member public.clinic_members%ROWTYPE;
  v_device public.clinic_devices%ROWTYPE;
  v_actor_role TEXT;
  v_actor_perms JSONB;
  v_clean_dev TEXT := NULLIF(TRIM(COALESCE(p_device_id, '')), '');
  v_current_version BIGINT;
  v_current_db JSONB;
  v_is_stale BOOLEAN := FALSE;
  v_merged JSONB;
  v_next_settings JSONB;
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
  v_auth_edition TEXT;
BEGIN
  SELECT *
  INTO v_clinic
  FROM public.clinics
  WHERE id = p_clinic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Clinique introuvable.');
  END IF;

  v_auth_edition := public.normalize_product_edition(v_clinic.edition);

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

  IF v_auth_edition = 'SINGLE_USER' THEN
    IF NOT (
      (v_clinic.owner_admin_user_id IS NOT NULL AND v_member.id = v_clinic.owner_admin_user_id)
      OR (v_clinic.owner_admin_user_id IS NULL AND v_member.role = 'ADMIN')
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'statusCode', 403,
        'error', 'Cette licence MediFlow DZ SOLO (mono-utilisateur) n''autorise pas la synchronisation depuis un compte employé secondaire.'
      );
    END IF;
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

  IF jsonb_typeof(p_deleted_records) = 'array' THEN
    FOR v_del_elem IN SELECT * FROM jsonb_array_elements(p_deleted_records)
    LOOP
      v_rec_id := NULLIF(TRIM(COALESCE(v_del_elem->>'recordId', v_del_elem->>'id', '')), '');
      v_tbl := public.normalize_sync_table_name(COALESCE(v_del_elem->>'tableName', v_del_elem->>'module', ''));

      IF v_rec_id IS NULL OR v_tbl = '' OR NOT public.is_allowed_sync_table(v_tbl) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Table ou identifiant de suppression invalide.');
      END IF;

      IF v_tbl = 'users' THEN
        IF v_auth_edition = 'SINGLE_USER' OR NOT public.member_has_permission(v_actor_role, v_actor_perms, 'users.delete') THEN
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

  -- Authoritative canonical users projection (never trust client-submitted users array)
  v_merged := jsonb_set(v_merged, '{users}', public.build_clinic_users_projection(p_clinic_id), true);

  -- Preserve authoritative licensing & edition fields inside settings (prevent client edition tampering)
  IF public.member_has_permission(v_actor_role, v_actor_perms, 'settings.update')
     AND p_incoming_db ? 'settings'
     AND jsonb_typeof(p_incoming_db->'settings') = 'object' THEN
    v_next_settings := COALESCE(v_current_db->'settings', '{}'::jsonb)
      || ((p_incoming_db->'settings') - ARRAY['edition', 'licenseKey', 'licenseType', 'licenseStatus', 'licenseExpiresAt'])
      || jsonb_build_object('edition', v_auth_edition);
    v_merged := jsonb_set(v_merged, '{settings}', v_next_settings, true);
  ELSIF v_current_db ? 'settings' THEN
    v_next_settings := (v_current_db->'settings') || jsonb_build_object('edition', v_auth_edition);
    v_merged := jsonb_set(v_merged, '{settings}', v_next_settings, true);
  ELSE
    v_merged := jsonb_set(v_merged, '{settings}', jsonb_build_object('edition', v_auth_edition), true);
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
    'edition', v_auth_edition,
    'version', v_new_version,
    'data', v_merged,
    'deletedRecords', v_deleted_out
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_clinic_data_atomic(
  TEXT, TEXT, TEXT, TEXT, BIGINT, BOOLEAN, JSONB, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_clinic_data_atomic(
  TEXT, TEXT, TEXT, TEXT, BIGINT, BOOLEAN, JSONB, JSONB
) TO service_role;
