-- ============================================================================
-- MediFlow DZ — Atomic Local-to-Supabase Cloud Migration RPC
-- Preserves all clinic settings, employees, patient IDs, consultations,
-- prescriptions, and tombstones safely inside a single SERIALIZABLE-safe TX.
-- ============================================================================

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
  p_deleted_records JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_key TEXT := UPPER(TRIM(COALESCE(p_license_key, '')));
  v_clean_dev TEXT := TRIM(COALESCE(p_device_id, ''));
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
BEGIN
  IF v_clean_key = '' OR v_clean_dev = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Clé de licence ou identifiant d''appareil manquant.'
    );
  END IF;

  IF EXISTS (SELECT 1 FROM public.clinics WHERE UPPER(license_key) = v_clean_key) THEN
    RETURN jsonb_build_object(
      'success', false,
      'conflict', true,
      'error', 'Une clinique existe déjà dans Supabase pour cette licence. Migration annulée pour éviter tout écrasement.'
    );
  END IF;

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
      IF v_del_id IS NOT NULL THEN
        v_del_tbl := public.normalize_sync_table_name(COALESCE(v_del->>'tableName', v_del->>'module', 'records'));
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

REVOKE ALL ON FUNCTION public.migrate_existing_clinic_tx FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migrate_existing_clinic_tx TO service_role;
