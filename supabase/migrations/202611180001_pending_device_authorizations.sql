-- ============================================================================
-- MediFlow DZ — Pending Device Authorizations & Atomic Device Authorization TX
-- Eliminates duplicate Cloudflare Worker /activate calls between
-- /license/activate and /auth/login, enforces server-side pending device
-- authorization for unregistered clinic computers, and atomically consumes
-- the pending authorization + registers clinic_devices after valid employee auth.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Pending Device Authorizations Table (Server-Only / service_role)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.clinic_pending_device_authorizations (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  license_key TEXT NOT NULL,
  device_id TEXT NOT NULL,
  license_type TEXT,
  license_status TEXT,
  license_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  consumed_by_member_id TEXT,
  CONSTRAINT uq_clinic_pending_device_auth_clinic_device UNIQUE (clinic_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_clinic_pending_dev_auth_key_dev
  ON public.clinic_pending_device_authorizations (UPPER(license_key), device_id);

CREATE INDEX IF NOT EXISTS idx_clinic_pending_dev_auth_expires
  ON public.clinic_pending_device_authorizations (clinic_id, consumed_at, expires_at);

ALTER TABLE public.clinic_pending_device_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_pending_device_authorizations FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.clinic_pending_device_authorizations FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Atomic Upsert Helper for Pending Device Authorization
--    Idempotently creates or refreshes a short-lived pending authorization row
--    for (clinic_id, device_id) without duplicate rows under concurrent clicks.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.upsert_pending_device_authorization_tx(
  p_clinic_id TEXT,
  p_license_key TEXT,
  p_device_id TEXT,
  p_license_type TEXT DEFAULT NULL,
  p_license_status TEXT DEFAULT 'active',
  p_license_expires_at TIMESTAMPTZ DEFAULT NULL,
  p_ttl_seconds INTEGER DEFAULT 1800
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_clinic_id TEXT := TRIM(COALESCE(p_clinic_id, ''));
  v_clean_key TEXT := UPPER(TRIM(COALESCE(p_license_key, '')));
  v_clean_dev TEXT := TRIM(COALESCE(p_device_id, ''));
  v_ttl INTEGER := GREATEST(60, LEAST(COALESCE(p_ttl_seconds, 1800), 86400));
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_expires_at TIMESTAMPTZ := v_now + make_interval(secs => v_ttl);
  v_dev_status TEXT;
  v_row public.clinic_pending_device_authorizations%ROWTYPE;
BEGIN
  IF v_clean_clinic_id = '' OR v_clean_key = '' OR v_clean_dev = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'errorCode', 'INVALID_PARAMS',
      'error', 'Identifiants de clinique, licence ou appareil manquants.'
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.clinics
    WHERE id = v_clean_clinic_id
      AND UPPER(license_key) = v_clean_key
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'errorCode', 'CLINIC_NOT_FOUND',
      'error', 'Clinique introuvable pour cette licence.'
    );
  END IF;

  SELECT status
  INTO v_dev_status
  FROM public.clinic_devices
  WHERE clinic_id = v_clean_clinic_id
    AND device_id = v_clean_dev;

  IF v_dev_status = 'revoked' THEN
    RETURN jsonb_build_object(
      'success', false,
      'isRevoked', true,
      'errorCode', 'DEVICE_REVOKED',
      'error', 'Cet appareil a été révoqué par l''administrateur de la clinique.'
    );
  END IF;

  INSERT INTO public.clinic_pending_device_authorizations (
    id,
    clinic_id,
    license_key,
    device_id,
    license_type,
    license_status,
    license_expires_at,
    created_at,
    expires_at,
    consumed_at,
    consumed_by_member_id
  ) VALUES (
    'pda-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(8), 'hex'),
    v_clean_clinic_id,
    v_clean_key,
    v_clean_dev,
    NULLIF(TRIM(COALESCE(p_license_type, '')), ''),
    COALESCE(NULLIF(TRIM(COALESCE(p_license_status, '')), ''), 'active'),
    p_license_expires_at,
    v_now,
    v_expires_at,
    NULL,
    NULL
  )
  ON CONFLICT (clinic_id, device_id) DO UPDATE SET
    license_key = EXCLUDED.license_key,
    license_type = EXCLUDED.license_type,
    license_status = EXCLUDED.license_status,
    license_expires_at = EXCLUDED.license_expires_at,
    expires_at = EXCLUDED.expires_at,
    created_at = CASE
      WHEN public.clinic_pending_device_authorizations.consumed_at IS NULL
           AND public.clinic_pending_device_authorizations.expires_at > v_now
      THEN public.clinic_pending_device_authorizations.created_at
      ELSE v_now
    END,
    consumed_at = NULL,
    consumed_by_member_id = NULL
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'success', true,
    'authorization', to_jsonb(v_row)
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Atomic Device Authorization Transaction
--    Called strictly AFTER valid employee authentication & session binding.
--    - For unregistered devices: locks & verifies unconsumed unexpired pending
--      authorization in clinic_pending_device_authorizations and consumes it.
--    - For already-active devices: preserves registered_at on re-login / employee
--      switch without needing a new pending authorization.
--    - Refuses revoked devices inside the locked transaction.
--    - Atomically upserts clinic_devices & writes clinic_audit_log.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.authorize_clinic_device_tx(
  p_clinic_id TEXT,
  p_license_key TEXT,
  p_device_id TEXT,
  p_member_id TEXT,
  p_username TEXT,
  p_display_name TEXT,
  p_device_name TEXT DEFAULT 'Poste Médical',
  p_verified_now BOOLEAN DEFAULT TRUE,
  p_device_row_id TEXT DEFAULT NULL,
  p_audit_details TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_clinic_id TEXT := TRIM(COALESCE(p_clinic_id, ''));
  v_clean_key TEXT := UPPER(TRIM(COALESCE(p_license_key, '')));
  v_clean_dev TEXT := TRIM(COALESCE(p_device_id, ''));
  v_clean_member_id TEXT := TRIM(COALESCE(p_member_id, ''));
  v_clean_dev_name TEXT := COALESCE(NULLIF(TRIM(COALESCE(p_device_name, '')), ''), 'Poste Médical');
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_dev_row public.clinic_devices%ROWTYPE;
  v_upserted_dev public.clinic_devices%ROWTYPE;
  v_pending public.clinic_pending_device_authorizations%ROWTYPE;
  v_consumed_pending_id TEXT := NULL;
  v_target_dev_row_id TEXT;
BEGIN
  IF v_clean_clinic_id = '' OR v_clean_key = '' OR v_clean_dev = '' OR v_clean_member_id = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'errorCode', 'INVALID_PARAMS',
      'error', 'Paramètres requis manquants pour autoriser cet appareil.'
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.clinics
    WHERE id = v_clean_clinic_id
      AND UPPER(license_key) = v_clean_key
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'errorCode', 'CLINIC_NOT_FOUND',
      'error', 'Aucune clinique associée à cette clé de licence.'
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.clinic_members
    WHERE id = v_clean_member_id
      AND clinic_id = v_clean_clinic_id
      AND is_active = true
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'errorCode', 'MEMBER_INACTIVE',
      'error', 'Ce compte utilisateur est désactivé ou introuvable.'
    );
  END IF;

  SELECT *
  INTO v_dev_row
  FROM public.clinic_devices
  WHERE clinic_id = v_clean_clinic_id
    AND device_id = v_clean_dev
  FOR UPDATE;

  IF FOUND AND v_dev_row.status = 'revoked' THEN
    RETURN jsonb_build_object(
      'success', false,
      'isRevoked', true,
      'errorCode', 'DEVICE_REVOKED',
      'error', 'Cet appareil a été révoqué par l''administrateur de la clinique.'
    );
  END IF;

  IF NOT FOUND OR v_dev_row.status <> 'active' THEN
    SELECT *
    INTO v_pending
    FROM public.clinic_pending_device_authorizations
    WHERE clinic_id = v_clean_clinic_id
      AND device_id = v_clean_dev
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'errorCode', 'PENDING_AUTH_MISSING',
        'error', 'Autorisation d''appareil manquante. Veuillez d''abord activer la licence sur cet ordinateur.'
      );
    END IF;

    IF UPPER(TRIM(COALESCE(v_pending.license_key, ''))) <> v_clean_key THEN
      RETURN jsonb_build_object(
        'success', false,
        'errorCode', 'PENDING_AUTH_LICENSE_MISMATCH',
        'error', 'Cette autorisation d''appareil ne correspond pas à la clé de licence saisie.'
      );
    END IF;

    IF v_pending.consumed_at IS NOT NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'errorCode', 'PENDING_AUTH_CONSUMED',
        'error', 'Cette autorisation d''appareil a déjà été utilisée. Veuillez réactiver la licence.'
      );
    END IF;

    IF v_pending.expires_at <= v_now THEN
      RETURN jsonb_build_object(
        'success', false,
        'errorCode', 'PENDING_AUTH_EXPIRED',
        'error', 'L''autorisation temporaire d''activation a expiré. Veuillez réactiver la licence.'
      );
    END IF;

    UPDATE public.clinic_pending_device_authorizations
    SET consumed_at = v_now,
        consumed_by_member_id = v_clean_member_id
    WHERE id = v_pending.id;

    v_consumed_pending_id := v_pending.id;
  END IF;

  v_target_dev_row_id := COALESCE(
    v_dev_row.id,
    NULLIF(TRIM(COALESCE(p_device_row_id, '')), ''),
    'dev-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex')
  );

  INSERT INTO public.clinic_devices (
    id,
    clinic_id,
    device_id,
    member_id,
    last_username,
    last_user_display_name,
    device_name,
    registered_at,
    last_activity_at,
    last_verified_at,
    status,
    created_at
  ) VALUES (
    v_target_dev_row_id,
    v_clean_clinic_id,
    v_clean_dev,
    v_clean_member_id,
    NULLIF(TRIM(COALESCE(p_username, '')), ''),
    NULLIF(TRIM(COALESCE(p_display_name, '')), ''),
    v_clean_dev_name,
    COALESCE(v_dev_row.registered_at, v_now),
    v_now,
    CASE WHEN COALESCE(p_verified_now, TRUE) THEN v_now ELSE COALESCE(v_dev_row.last_verified_at, v_now) END,
    'active',
    v_now
  )
  ON CONFLICT (clinic_id, device_id) DO UPDATE SET
    member_id = EXCLUDED.member_id,
    last_username = EXCLUDED.last_username,
    last_user_display_name = EXCLUDED.last_user_display_name,
    device_name = EXCLUDED.device_name,
    registered_at = COALESCE(public.clinic_devices.registered_at, EXCLUDED.registered_at),
    last_activity_at = v_now,
    last_verified_at = CASE
      WHEN COALESCE(p_verified_now, TRUE) THEN v_now
      ELSE COALESCE(public.clinic_devices.last_verified_at, v_now)
    END,
    status = 'active'
  RETURNING * INTO v_upserted_dev;

  INSERT INTO public.clinic_audit_log (
    id,
    clinic_id,
    event_type,
    member_id,
    device_id,
    details,
    created_at
  ) VALUES (
    'aud-' || extract(epoch from v_now)::bigint::text || '-' || encode(gen_random_bytes(4), 'hex'),
    v_clean_clinic_id,
    'DEVICE_AUTHORIZED',
    v_clean_member_id,
    v_clean_dev,
    COALESCE(
      NULLIF(TRIM(COALESCE(p_audit_details, '')), ''),
      'Poste "' || v_clean_dev_name || '" raccordé par @' || COALESCE(NULLIF(TRIM(p_username), ''), 'utilisateur')
    ),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'device', to_jsonb(v_upserted_dev),
    'consumedPendingAuthId', v_consumed_pending_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Lock Execute Privileges Strictly to service_role
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.upsert_pending_device_authorization_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, INTEGER
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_pending_device_authorization_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, INTEGER
) TO service_role;

REVOKE ALL ON FUNCTION public.authorize_clinic_device_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_clinic_device_tx(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT
) TO service_role;
