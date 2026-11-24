-- ============================================================================
-- MediFlow DZ — Supabase RLS Cross-Clinic Isolation, RBAC, Device Binding &
-- Session Registry Verification SQL
-- Run against linked Postgres inside a ROLLBACK transaction to verify zero
-- cross-clinic reads/writes, blocked anonymous/direct session-table access,
-- strict server-side clinic_member_sessions + auth.sessions enforcement, and
-- device-bound RLS helper enforcement across clinic_devices.
-- ============================================================================

BEGIN;

-- Seed two isolated clinics, auth users, auth sessions, members, devices, and session rows inside rollback transaction
INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'test-admin-a@auth.mediflow.invalid', 'unused', now(), now(), now()),
  ('22222222-2222-2222-2222-222222222222', 'test-sec-a@auth.mediflow.invalid', 'unused', now(), now(), now()),
  ('33333333-3333-3333-3333-333333333333', 'test-admin-b@auth.mediflow.invalid', 'unused', now(), now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO auth.sessions (id, user_id, created_at, updated_at)
VALUES
  ('aaaaaaa1-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', clock_timestamp() - interval '10 minutes', clock_timestamp() - interval '10 minutes'),
  ('aaaaaaa2-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', clock_timestamp() - interval '10 minutes', clock_timestamp() - interval '10 minutes'),
  ('aaaaaaa3-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', clock_timestamp() - interval '10 minutes', clock_timestamp() - interval '10 minutes')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.clinics (id, license_key, clinic_name, doctor_name, owner_admin_user_id)
VALUES
  ('cln-test-a', 'MEDI-TEST-A', 'Clinique Alpha', 'Dr. Alpha', 'usr-admin-a'),
  ('cln-test-b', 'MEDI-TEST-B', 'Clinique Beta', 'Dr. Beta', 'usr-admin-b');

INSERT INTO public.clinic_members (id, clinic_id, auth_user_id, internal_auth_email, username, display_name, role, is_active, legacy_password_hash, legacy_password_salt)
VALUES
  ('usr-admin-a', 'cln-test-a', '11111111-1111-1111-1111-111111111111', 'test-admin-a@auth.mediflow.invalid', 'admin_a', 'Admin A', 'ADMIN', true, 'secret_hash_a', 'secret_salt_a'),
  ('usr-sec-a',   'cln-test-a', '22222222-2222-2222-2222-222222222222', 'test-sec-a@auth.mediflow.invalid',   'sec_a',   'Sec A',   'SECRETARY', true, NULL, NULL),
  ('usr-admin-b', 'cln-test-b', '33333333-3333-3333-3333-333333333333', 'test-admin-b@auth.mediflow.invalid', 'admin_b', 'Admin B', 'ADMIN', true, 'secret_hash_b', 'secret_salt_b');

INSERT INTO public.clinic_devices (id, clinic_id, device_id, member_id, device_name, status)
VALUES
  ('dev-row-a1', 'cln-test-a', 'DEV-TEST-A1', 'usr-admin-a', 'PC Admin A', 'active'),
  ('dev-row-a2', 'cln-test-a', 'DEV-TEST-A2', 'usr-sec-a',   'PC Sec A',   'active'),
  ('dev-row-b1', 'cln-test-b', 'DEV-TEST-B1', 'usr-admin-b', 'PC Admin B', 'active');

INSERT INTO public.clinic_member_sessions (session_id, auth_user_id, clinic_id, member_id, device_id, issued_at)
VALUES
  ('aaaaaaa1-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'cln-test-a', 'usr-admin-a', 'DEV-TEST-A1', clock_timestamp() - interval '10 minutes'),
  ('aaaaaaa2-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', 'cln-test-a', 'usr-sec-a',   'DEV-TEST-A2', clock_timestamp() - interval '10 minutes'),
  ('aaaaaaa3-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'cln-test-b', 'usr-admin-b', 'DEV-TEST-B1', clock_timestamp() - interval '10 minutes');

INSERT INTO public.clinic_data (clinic_id, database_data, version)
VALUES
  ('cln-test-a', '{"patients":[{"id":"pat-a-1","firstName":"PatientAlpha"}],"settings":{"clinicName":"Clinique Alpha"}}'::jsonb, 1),
  ('cln-test-b', '{"patients":[{"id":"pat-b-1","firstName":"PatientBeta"}],"settings":{"clinicName":"Clinique Beta"}}'::jsonb, 1);

INSERT INTO public.clinic_audit_log (id, clinic_id, event_type, member_id, details)
VALUES
  ('aud-test-a', 'cln-test-a', 'TEST_EVENT', 'usr-admin-a', 'Audit A'),
  ('aud-test-b', 'cln-test-b', 'TEST_EVENT', 'usr-admin-b', 'Audit B');

-- 1. Verify anonymous role cannot read clinics, clinic_data, or clinic_member_sessions
SET LOCAL ROLE anon;
DO $$
DECLARE v_count INTEGER;
BEGIN
  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.clinic_data;
    RAISE EXCEPTION 'SECURITY FAILURE: anon was able to query clinic_data';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- Expected
  END;

  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.clinic_member_sessions;
    RAISE EXCEPTION 'SECURITY FAILURE: anon was able to query clinic_member_sessions';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- Expected
  END;
END $$;

-- 2. Active registered device: Clinic A Admin sees ONLY Clinic A data and cannot access clinic_member_sessions
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaa1-1111-1111-1111-111111111111","role":"authenticated"}', true);

DO $$
DECLARE
  v_clinics INTEGER;
  v_data_a INTEGER;
  v_data_b INTEGER;
  v_audit_a INTEGER;
  v_audit_b INTEGER;
  v_sessions INTEGER;
BEGIN
  IF NOT public.is_active_clinic_member()
     OR NOT public.is_clinic_admin()
     OR public.current_clinic_id() <> 'cln-test-a'
     OR public.current_member_id() <> 'usr-admin-a'
     OR public.current_member_role() <> 'ADMIN' THEN
    RAISE EXCEPTION 'RLS FAILURE: Active registered device must pass all 5 RLS helpers';
  END IF;

  SELECT COUNT(*) INTO v_clinics FROM public.clinics;
  IF v_clinics <> 1 THEN
    RAISE EXCEPTION 'RLS FAILURE: Clinic A Admin expected 1 clinic row, got %', v_clinics;
  END IF;

  SELECT COUNT(*) INTO v_data_a FROM public.clinic_data WHERE clinic_id = 'cln-test-a';
  SELECT COUNT(*) INTO v_data_b FROM public.clinic_data WHERE clinic_id = 'cln-test-b';
  IF v_data_a <> 1 OR v_data_b <> 0 THEN
    RAISE EXCEPTION 'RLS FAILURE: Clinic A Admin clinic_data isolation failed (a=%, b=%)', v_data_a, v_data_b;
  END IF;

  SELECT COUNT(*) INTO v_audit_a FROM public.clinic_audit_log WHERE clinic_id = 'cln-test-a';
  SELECT COUNT(*) INTO v_audit_b FROM public.clinic_audit_log WHERE clinic_id = 'cln-test-b';
  IF v_audit_a <> 1 OR v_audit_b <> 0 THEN
    RAISE EXCEPTION 'RLS FAILURE: Clinic A Admin audit isolation failed (a=%, b=%)', v_audit_a, v_audit_b;
  END IF;

  -- Column privilege check: authenticated must NOT be able to read legacy_password_hash
  BEGIN
    PERFORM legacy_password_hash FROM public.clinic_members LIMIT 1;
    RAISE EXCEPTION 'SECURITY FAILURE: authenticated read legacy_password_hash';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- Expected
  END;

  -- Session registry table must be strictly inaccessible to ordinary authenticated users
  BEGIN
    SELECT COUNT(*) INTO v_sessions FROM public.clinic_member_sessions;
    RAISE EXCEPTION 'SECURITY FAILURE: authenticated read clinic_member_sessions directly';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- Expected
  END;
END $$;

-- 3. Verify Clinic A Secretary cannot read Admin audit logs
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaa2-1111-1111-1111-111111111111","role":"authenticated"}', true);
DO $$
DECLARE v_audit INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_audit FROM public.clinic_audit_log;
  IF v_audit <> 0 THEN
    RAISE EXCEPTION 'RBAC FAILURE: Secretary was able to read % audit log rows', v_audit;
  END IF;
END $$;

-- 4. Verify Clinic B Admin sees ONLY Clinic B data (never Clinic A)
SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaa3-1111-1111-1111-111111111111","role":"authenticated"}', true);
DO $$
DECLARE
  v_data_a INTEGER;
  v_data_b INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_data_a FROM public.clinic_data WHERE clinic_id = 'cln-test-a';
  SELECT COUNT(*) INTO v_data_b FROM public.clinic_data WHERE clinic_id = 'cln-test-b';
  IF v_data_a <> 0 OR v_data_b <> 1 THEN
    RAISE EXCEPTION 'RLS FAILURE: Clinic B Admin clinic_data isolation failed (a=%, b=%)', v_data_a, v_data_b;
  END IF;
END $$;

-- 5. Verify device validation in all 5 RLS helpers (revoked, unassigned, reassigned / employee switched)
RESET ROLE;

-- 5a. Revoked device immediately blocks Admin A even with an unrevoked active session
UPDATE public.clinic_devices
SET status = 'revoked'
WHERE clinic_id = 'cln-test-a'
  AND device_id = 'DEV-TEST-A1';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaa1-1111-1111-1111-111111111111","role":"authenticated"}', true);
DO $$
DECLARE v_data INTEGER;
BEGIN
  IF public.is_active_clinic_member()
     OR public.is_clinic_admin()
     OR public.current_clinic_id() IS NOT NULL
     OR public.current_member_id() IS NOT NULL
     OR public.current_member_role() IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Revoked device must fail all 5 RLS helpers';
  END IF;

  SELECT COUNT(*) INTO v_data FROM public.clinic_data;
  IF v_data <> 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Revoked device could still read % clinic_data rows', v_data;
  END IF;
END $$;

-- 5b. Device reassigned to another employee (employee switching) blocks the old employee's session
RESET ROLE;
UPDATE public.clinic_devices
SET status = 'active',
    member_id = 'usr-sec-a'
WHERE clinic_id = 'cln-test-a'
  AND device_id = 'DEV-TEST-A1';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaa1-1111-1111-1111-111111111111","role":"authenticated"}', true);
DO $$
DECLARE v_data INTEGER;
BEGIN
  IF public.is_active_clinic_member()
     OR public.is_clinic_admin()
     OR public.current_clinic_id() IS NOT NULL
     OR public.current_member_id() IS NOT NULL
     OR public.current_member_role() IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Old employee session bypassed RLS after device reassignment';
  END IF;

  SELECT COUNT(*) INTO v_data FROM public.clinic_data;
  IF v_data <> 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Old employee session could still read clinic_data after employee switching';
  END IF;
END $$;

-- 5c. Inactive/unassigned device (member_id IS NULL) also blocks access
RESET ROLE;
UPDATE public.clinic_devices
SET status = 'active',
    member_id = NULL
WHERE clinic_id = 'cln-test-a'
  AND device_id = 'DEV-TEST-A1';

SET LOCAL ROLE authenticated;
DO $$
DECLARE v_data INTEGER;
BEGIN
  IF public.is_active_clinic_member() OR public.current_clinic_id() IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Unassigned device (member_id IS NULL) bypassed RLS helpers';
  END IF;
  SELECT COUNT(*) INTO v_data FROM public.clinic_data;
  IF v_data <> 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Unassigned device could still read clinic_data';
  END IF;
END $$;

-- Restore DEV-TEST-A1 to Admin A for session revocation & auth.sessions registration tests
RESET ROLE;
UPDATE public.clinic_devices
SET status = 'active',
    member_id = 'usr-admin-a'
WHERE clinic_id = 'cln-test-a'
  AND device_id = 'DEV-TEST-A1';

-- 6. Verify strict auth.sessions.created_at + clinic_member_sessions + session_revoked_at enforcement
DO $$
DECLARE
  v_pre_deact_ts TIMESTAMPTZ := clock_timestamp() - interval '2 minutes';
  v_revoked_ts TIMESTAMPTZ := clock_timestamp() - interval '1 minute';
  v_fresh_ts TIMESTAMPTZ := clock_timestamp();
  v_delayed_reg JSONB;
  v_fresh_reg JSONB;
  v_stored_issued TIMESTAMPTZ;
BEGIN
  -- Simulate deactivation + reactivation while an old pre-deactivation auth.sessions row exists
  UPDATE public.clinic_member_sessions
  SET revoked_at = v_revoked_ts
  WHERE session_id = 'aaaaaaa1-1111-1111-1111-111111111111';

  INSERT INTO public.clinic_member_sessions (session_id, auth_user_id, clinic_id, member_id, device_id, issued_at, revoked_at)
  VALUES ('aaaaaaa4-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'cln-test-a', 'usr-admin-a', 'DEV-TEST-A1', v_revoked_ts, NULL);

  -- Pre-deactivation Auth session created at v_pre_deact_ts (< v_revoked_ts)
  INSERT INTO auth.sessions (id, user_id, created_at, updated_at)
  VALUES ('bbbbbbb1-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', v_pre_deact_ts, v_pre_deact_ts);

  UPDATE public.clinic_members
  SET session_revoked_at = v_revoked_ts,
      is_active = true
  WHERE id = 'usr-admin-a';

  -- Regression test (FIX 1): delayed registration of pre-deactivation auth session AFTER reactivation MUST FAIL
  v_delayed_reg := public.register_clinic_member_session_tx(
    'bbbbbbb1-1111-1111-1111-111111111111',
    '11111111-1111-1111-1111-111111111111',
    'cln-test-a',
    'usr-admin-a',
    'DEV-TEST-A1'
  );
  IF COALESCE((v_delayed_reg ->> 'success')::boolean, true) <> false
     OR (v_delayed_reg ->> 'statusCode')::integer <> 403 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Delayed registration of pre-revocation auth.sessions row should return 403, got %', v_delayed_reg;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.clinic_member_sessions WHERE session_id = 'bbbbbbb1-1111-1111-1111-111111111111'
  ) THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Rejected pre-revocation session must not be inserted into clinic_member_sessions';
  END IF;

  -- Fresh post-reactivation auth.sessions row succeeds & stores exact auth.sessions.created_at
  INSERT INTO auth.sessions (id, user_id, created_at, updated_at)
  VALUES ('bbbbbbb2-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', v_fresh_ts, v_fresh_ts);

  v_fresh_reg := public.register_clinic_member_session_tx(
    'bbbbbbb2-1111-1111-1111-111111111111',
    '11111111-1111-1111-1111-111111111111',
    'cln-test-a',
    'usr-admin-a',
    'DEV-TEST-A1'
  );
  IF COALESCE((v_fresh_reg ->> 'success')::boolean, false) <> true THEN
    RAISE EXCEPTION 'RLS FAILURE: Fresh post-reactivation session registration failed: %', v_fresh_reg;
  END IF;

  SELECT issued_at INTO v_stored_issued
  FROM public.clinic_member_sessions
  WHERE session_id = 'bbbbbbb2-1111-1111-1111-111111111111';

  IF v_stored_issued IS DISTINCT FROM v_fresh_ts THEN
    RAISE EXCEPTION 'SECURITY FAILURE: clinic_member_sessions.issued_at (%) must match exact auth.sessions.created_at (%)', v_stored_issued, v_fresh_ts;
  END IF;
END $$;

SET LOCAL ROLE authenticated;

-- 6a. JWT without session_id (even with recent iat & tampered user_metadata) must fail all 5 RLS helpers
SELECT set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '11111111-1111-1111-1111-111111111111',
    'role', 'authenticated',
    'iat', floor(extract(epoch from (clock_timestamp() + interval '60 seconds')))::bigint,
    'user_metadata', json_build_object('session_devices', json_build_object('aaaaaaa1-1111-1111-1111-111111111111', 'DEV-TEST-A1'))
  )::text,
  true
);
DO $$
BEGIN
  IF public.is_active_clinic_member()
     OR public.is_clinic_admin()
     OR public.current_clinic_id() IS NOT NULL
     OR public.current_member_id() IS NOT NULL
     OR public.current_member_role() IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Missing session_id bypassed clinic_member_sessions RLS helpers';
  END IF;
END $$;

-- 6b. Revoked old session_id (even with newer refreshed JWT iat & spoofed user_metadata) stays blocked after reactivation
SELECT set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '11111111-1111-1111-1111-111111111111',
    'session_id', 'aaaaaaa1-1111-1111-1111-111111111111',
    'role', 'authenticated',
    'iat', floor(extract(epoch from (clock_timestamp() + interval '120 seconds')))::bigint,
    'user_metadata', json_build_object('session_devices', json_build_object('aaaaaaa1-1111-1111-1111-111111111111', 'DEV-TEST-A1'))
  )::text,
  true
);
DO $$
DECLARE v_clinics INTEGER;
BEGIN
  IF public.is_active_clinic_member()
     OR public.is_clinic_admin()
     OR public.current_clinic_id() IS NOT NULL
     OR public.current_member_id() IS NOT NULL
     OR public.current_member_role() IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Revoked session_id regained RLS access via refresh/reactivation/metadata';
  END IF;

  SELECT COUNT(*) INTO v_clinics FROM public.clinics;
  IF v_clinics <> 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Revoked session_id could still read clinics via RLS';
  END IF;
END $$;

-- 6c. Strict timestamp check: issued_at <= session_revoked_at stays blocked even if revoked_at IS NULL
SELECT set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '11111111-1111-1111-1111-111111111111',
    'session_id', 'aaaaaaa4-1111-1111-1111-111111111111',
    'role', 'authenticated',
    'iat', floor(extract(epoch from (clock_timestamp() + interval '120 seconds')))::bigint
  )::text,
  true
);
DO $$
BEGIN
  IF public.is_active_clinic_member()
     OR public.is_clinic_admin()
     OR public.current_clinic_id() IS NOT NULL
     OR public.current_member_id() IS NOT NULL
     OR public.current_member_role() IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Same-timestamp session_id (issued_at <= session_revoked_at) bypassed strict comparison';
  END IF;
END $$;

-- 6d. Fresh explicit post-reactivation session_id (issued_at > session_revoked_at) on active device restores RLS access
SELECT set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '11111111-1111-1111-1111-111111111111',
    'session_id', 'bbbbbbb2-1111-1111-1111-111111111111',
    'role', 'authenticated',
    'iat', floor(extract(epoch from clock_timestamp()))::bigint
  )::text,
  true
);
DO $$
DECLARE v_clinics INTEGER;
BEGIN
  IF NOT public.is_active_clinic_member()
     OR NOT public.is_clinic_admin()
     OR public.current_clinic_id() <> 'cln-test-a'
     OR public.current_member_id() <> 'usr-admin-a'
     OR public.current_member_role() <> 'ADMIN' THEN
    RAISE EXCEPTION 'RLS FAILURE: Fresh post-reactivation session_id should pass all 5 RLS helpers';
  END IF;

  SELECT COUNT(*) INTO v_clinics FROM public.clinics;
  IF v_clinics <> 1 THEN
    RAISE EXCEPTION 'RLS FAILURE: Fresh post-reactivation session_id expected 1 clinic row, got %', v_clinics;
  END IF;
END $$;

-- =========================================================================
-- 7. COMMERCIAL EDITIONS: SINGLE_USER (SOLO) vs MULTI_USER (CLINIC) RLS & Trigger
-- =========================================================================
RESET ROLE;

DO $$
DECLARE
  v_edition TEXT;
  v_trigger_blocked BOOLEAN := FALSE;
BEGIN
  -- 7a. Default edition on legacy/new clinics is MULTI_USER
  SELECT edition INTO v_edition FROM public.clinics WHERE id = 'cln-test-a';
  IF v_edition <> 'MULTI_USER' THEN
    RAISE EXCEPTION 'EDITION FAILURE: Default clinic edition should be MULTI_USER, got %', v_edition;
  END IF;

  -- 7b. Downgrade Clinic A to SINGLE_USER via controlled sync RPC
  UPDATE public.clinics SET edition = 'SINGLE_USER' WHERE id = 'cln-test-a';

  -- Existing secondary member row MUST remain preserved (non-destructive downgrade)
  IF NOT EXISTS (SELECT 1 FROM public.clinic_members WHERE id = 'usr-sec-a' AND clinic_id = 'cln-test-a') THEN
    RAISE EXCEPTION 'EDITION FAILURE: Downgrade to SINGLE_USER must preserve existing secondary member rows';
  END IF;

  -- 7c. Trigger trg_enforce_single_user_clinic_members must reject inserting a new employee in SINGLE_USER
  BEGIN
    INSERT INTO public.clinic_members (id, clinic_id, username, display_name, role, is_active)
    VALUES ('usr-blocked-solo', 'cln-test-a', 'blocked_sec', 'Blocked Sec', 'SECRETARY', true);
  EXCEPTION WHEN OTHERS THEN
    v_trigger_blocked := TRUE;
  END;

  IF NOT v_trigger_blocked THEN
    RAISE EXCEPTION 'EDITION FAILURE: trg_enforce_single_user_clinic_members did not reject extra member in SINGLE_USER';
  END IF;
END $$;

SET LOCAL ROLE authenticated;

-- 7d. Owner admin retains full RLS access under SINGLE_USER
SELECT set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '11111111-1111-1111-1111-111111111111',
    'session_id', 'bbbbbbb2-1111-1111-1111-111111111111',
    'role', 'authenticated',
    'iat', floor(extract(epoch from clock_timestamp()))::bigint
  )::text,
  true
);
DO $$
BEGIN
  IF NOT public.is_active_clinic_member()
     OR NOT public.is_clinic_admin()
     OR public.current_clinic_edition() <> 'SINGLE_USER' THEN
    RAISE EXCEPTION 'EDITION FAILURE: Owner admin lost RLS access under SINGLE_USER';
  END IF;
END $$;

-- 7e. Secondary member (usr-sec-a) must fail is_active_clinic_member() & RLS under SINGLE_USER
SELECT set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '11111111-1111-1111-1111-111111111112',
    'session_id', 'aaaaaaa2-1111-1111-1111-111111111111',
    'role', 'authenticated',
    'iat', floor(extract(epoch from clock_timestamp()))::bigint
  )::text,
  true
);
DO $$
DECLARE v_clinics INTEGER;
BEGIN
  IF public.is_active_clinic_member() THEN
    RAISE EXCEPTION 'EDITION FAILURE: Secondary employee retained is_active_clinic_member() access under SINGLE_USER';
  END IF;
  SELECT COUNT(*) INTO v_clinics FROM public.clinics;
  IF v_clinics <> 0 THEN
    RAISE EXCEPTION 'EDITION FAILURE: Secondary employee read % clinic rows under SINGLE_USER', v_clinics;
  END IF;
END $$;

-- =========================================================================
-- 8. GRANULAR RBAC, CLINICAL DATA ISOLATION, SYNC STATE & PHI PRESERVATION
-- =========================================================================
RESET ROLE;

-- Restore Clinic A to MULTI_USER and re-establish active device + session state for RBAC checks
UPDATE public.clinics
SET edition = 'MULTI_USER'
WHERE id = 'cln-test-a';

INSERT INTO public.clinic_members (
  id, clinic_id, auth_user_id, internal_auth_email, username, display_name, role, is_active
)
VALUES (
  'usr-doc-a', 'cln-test-a', NULL, 'test-doc-a@auth.mediflow.invalid', 'doc_a', 'Dr. A', 'DOCTOR', true
)
ON CONFLICT (id) DO NOTHING;

UPDATE public.clinic_members
SET permissions_json = '{}'::jsonb,
    session_revoked_at = NULL,
    is_active = true
WHERE clinic_id = 'cln-test-a';

UPDATE public.clinic_devices
SET status = 'active'
WHERE clinic_id = 'cln-test-a'
  AND device_id IN ('DEV-TEST-A1', 'DEV-TEST-A2');

UPDATE public.clinic_member_sessions
SET revoked_at = NULL,
    issued_at = clock_timestamp()
WHERE clinic_id = 'cln-test-a'
  AND session_id IN ('bbbbbbb2-1111-1111-1111-111111111111', 'aaaaaaa2-1111-1111-1111-111111111111');

-- Seed confidential patient PHI & clinical consultation into Clinic A
UPDATE public.clinic_data
SET database_data = jsonb_build_object(
      'patients', jsonb_build_array(
        jsonb_build_object(
          'id', 'pat-a-1',
          'firstName', 'PatientAlpha',
          'lastName', 'Benz',
          'phone', '0550000001',
          'bloodGroup', 'O+',
          'allergies', jsonb_build_array('Penicilline'),
          'medicalHistory', 'Asthme chronique'
        )
      ),
      'consultations', jsonb_build_array(
        jsonb_build_object('id', 'con-a-1', 'patientId', 'pat-a-1', 'diagnosis', 'Suivi confidentiel')
      ),
      'appointments', jsonb_build_array(
        jsonb_build_object('id', 'apt-a-1', 'patientId', 'pat-a-1', 'date', '2026-11-24')
      ),
      'billingRecords', jsonb_build_array(
        jsonb_build_object('id', 'bil-a-1', 'patientId', 'pat-a-1', 'totalAmount', 2000)
      ),
      'settings', jsonb_build_object('clinicName', 'Clinique Alpha', 'doctorName', 'Dr. Alpha')
    ),
    version = version + 1,
    updated_at = clock_timestamp()
WHERE clinic_id = 'cln-test-a';

-- 8a. Verify resolve_role_default_permissions, custom overrides & ADMIN safety locks
DO $$
BEGIN
  IF NOT public.member_has_permission('ADMIN', '{}'::jsonb, 'users.manage_permissions')
     OR NOT public.member_has_permission('ADMIN', '{"users.view":false,"users.change_role":false,"users.manage_permissions":false,"settings.view":false}'::jsonb, 'users.manage_permissions')
     OR NOT public.member_has_permission('ADMIN', '{"users.view":false,"settings.view":false}'::jsonb, 'settings.view') THEN
    RAISE EXCEPTION 'RBAC FAILURE: ADMIN safety locks failed in member_has_permission';
  END IF;

  IF NOT public.member_has_permission('DOCTOR', '{}'::jsonb, 'consultations.create')
     OR NOT public.member_has_permission('DOCTOR', '{}'::jsonb, 'patients.view_medical')
     OR public.member_has_permission('DOCTOR', '{}'::jsonb, 'users.manage_permissions')
     OR public.member_has_permission('DOCTOR', '{}'::jsonb, 'billing.delete_permanent') THEN
    RAISE EXCEPTION 'RBAC FAILURE: DOCTOR default permissions mismatch';
  END IF;

  IF NOT public.member_has_permission('SECRETARY', '{}'::jsonb, 'patients.view')
     OR NOT public.member_has_permission('SECRETARY', '{}'::jsonb, 'billing.record_payment')
     OR public.member_has_permission('SECRETARY', '{}'::jsonb, 'patients.view_medical')
     OR public.member_has_permission('SECRETARY', '{}'::jsonb, 'consultations.view')
     OR public.member_has_permission('SECRETARY', '{}'::jsonb, 'reports.view_financial') THEN
    RAISE EXCEPTION 'RBAC FAILURE: SECRETARY default permissions mismatch';
  END IF;

  IF NOT public.member_has_permission('SECRETARY', '{"consultations.view":true}'::jsonb, 'consultations.view') THEN
    RAISE EXCEPTION 'RBAC FAILURE: SECRETARY custom boolean grant override ignored';
  END IF;

  IF public.member_has_permission('DOCTOR', '{"patients.create":false}'::jsonb, 'patients.create') THEN
    RAISE EXCEPTION 'RBAC FAILURE: DOCTOR custom boolean deny override ignored';
  END IF;
END $$;

-- 8b & 8c. Verify clinic_sync_state + strict clinic_data SELECT policy for SECRETARY vs CLINICAL members
SET LOCAL ROLE authenticated;

-- First check SECRETARY (usr-sec-a on DEV-TEST-A2): sees clinic_sync_state, BLOCKED from direct clinic_data SELECT
SELECT set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '22222222-2222-2222-2222-222222222222',
    'session_id', 'aaaaaaa2-1111-1111-1111-111111111111',
    'role', 'authenticated',
    'iat', floor(extract(epoch from clock_timestamp()))::bigint
  )::text,
  true
);
DO $$
DECLARE
  v_sync_a INTEGER;
  v_sync_b INTEGER;
  v_data_a INTEGER;
BEGIN
  IF public.is_clinic_member_clinical() THEN
    RAISE EXCEPTION 'RBAC FAILURE: Default SECRETARY should not pass is_clinic_member_clinical()';
  END IF;

  SELECT COUNT(*) INTO v_sync_a FROM public.clinic_sync_state WHERE clinic_id = 'cln-test-a';
  SELECT COUNT(*) INTO v_sync_b FROM public.clinic_sync_state WHERE clinic_id = 'cln-test-b';
  IF v_sync_a <> 1 OR v_sync_b <> 0 THEN
    RAISE EXCEPTION 'RBAC FAILURE: SECRETARY clinic_sync_state isolation failed (a=%, b=%)', v_sync_a, v_sync_b;
  END IF;

  SELECT COUNT(*) INTO v_data_a FROM public.clinic_data WHERE clinic_id = 'cln-test-a';
  IF v_data_a <> 0 THEN
    RAISE EXCEPTION 'RBAC FAILURE: Default SECRETARY was able to SELECT % rows directly from clinic_data', v_data_a;
  END IF;
END $$;

-- Now check ADMIN (usr-admin-a on DEV-TEST-A1): passes is_clinic_member_clinical() and reads clinic_data
SELECT set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '11111111-1111-1111-1111-111111111111',
    'session_id', 'bbbbbbb2-1111-1111-1111-111111111111',
    'role', 'authenticated',
    'iat', floor(extract(epoch from clock_timestamp()))::bigint
  )::text,
  true
);
DO $$
DECLARE v_data_a INTEGER;
BEGIN
  IF NOT public.is_clinic_member_clinical() THEN
    RAISE EXCEPTION 'RBAC FAILURE: ADMIN should pass is_clinic_member_clinical()';
  END IF;
  SELECT COUNT(*) INTO v_data_a FROM public.clinic_data WHERE clinic_id = 'cln-test-a';
  IF v_data_a <> 1 THEN
    RAISE EXCEPTION 'RBAC FAILURE: ADMIN expected 1 clinic_data row, got %', v_data_a;
  END IF;
END $$;

-- 8d. Verify update_clinic_member_access_tx governance, audit log & session revocation
RESET ROLE;

DO $$
DECLARE
  v_sec_denied JSONB;
  v_self_denied JSONB;
  v_perm_update JSONB;
  v_role_update JSONB;
  v_sec_session_revoked TIMESTAMPTZ;
  v_audit_count INTEGER;
BEGIN
  -- Non-ADMIN actor cannot call update_clinic_member_access_tx
  v_sec_denied := public.update_clinic_member_access_tx(
    'cln-test-a', 'usr-sec-a', 'DEV-TEST-A2', 'usr-doc-a', 'ADMIN', NULL
  );
  IF COALESCE((v_sec_denied->>'success')::BOOLEAN, TRUE) OR (v_sec_denied->>'statusCode')::INTEGER <> 403 THEN
    RAISE EXCEPTION 'RBAC FAILURE: SECRETARY call to update_clinic_member_access_tx must return 403, got %', v_sec_denied;
  END IF;

  -- Owner / self-demotion must be rejected
  v_self_denied := public.update_clinic_member_access_tx(
    'cln-test-a', 'usr-admin-a', 'DEV-TEST-A1', 'usr-admin-a', 'DOCTOR', NULL
  );
  IF COALESCE((v_self_denied->>'success')::BOOLEAN, TRUE) OR (v_self_denied->>'statusCode')::INTEGER <> 400 THEN
    RAISE EXCEPTION 'RBAC FAILURE: Owner/self-demotion must return 400, got %', v_self_denied;
  END IF;

  -- Valid ADMIN permission grant to usr-sec-a revokes target session immediately and logs audit
  v_perm_update := public.update_clinic_member_access_tx(
    'cln-test-a', 'usr-admin-a', 'DEV-TEST-A1', 'usr-sec-a', NULL, '{"patients.view_medical":true}'::jsonb
  );
  IF NOT COALESCE((v_perm_update->>'success')::BOOLEAN, FALSE) THEN
    RAISE EXCEPTION 'RBAC FAILURE: Admin permission update failed: %', v_perm_update;
  END IF;

  SELECT revoked_at INTO v_sec_session_revoked
  FROM public.clinic_member_sessions
  WHERE session_id = 'aaaaaaa2-1111-1111-1111-111111111111';
  IF v_sec_session_revoked IS NULL THEN
    RAISE EXCEPTION 'RBAC FAILURE: Target member session was not immediately revoked on permission change';
  END IF;

  SELECT COUNT(*) INTO v_audit_count
  FROM public.clinic_audit_log
  WHERE clinic_id = 'cln-test-a' AND event_type = 'USER_PERMISSIONS_CHANGED';
  IF v_audit_count < 1 THEN
    RAISE EXCEPTION 'RBAC FAILURE: Missing USER_PERMISSIONS_CHANGED audit log';
  END IF;

  -- Promote usr-doc-a to ADMIN then restore to DOCTOR to test USER_ROLE_CHANGED audit
  v_role_update := public.update_clinic_member_access_tx(
    'cln-test-a', 'usr-admin-a', 'DEV-TEST-A1', 'usr-doc-a', 'ADMIN', '{}'::jsonb
  );
  IF NOT COALESCE((v_role_update->>'success')::BOOLEAN, FALSE) OR v_role_update->>'role' <> 'ADMIN' THEN
    RAISE EXCEPTION 'RBAC FAILURE: Promoting usr-doc-a to ADMIN failed: %', v_role_update;
  END IF;

  v_role_update := public.update_clinic_member_access_tx(
    'cln-test-a', 'usr-admin-a', 'DEV-TEST-A1', 'usr-doc-a', 'DOCTOR', '{}'::jsonb
  );
  IF NOT COALESCE((v_role_update->>'success')::BOOLEAN, FALSE) OR v_role_update->>'role' <> 'DOCTOR' THEN
    RAISE EXCEPTION 'RBAC FAILURE: Restoring usr-doc-a to DOCTOR failed: %', v_role_update;
  END IF;
END $$;

-- Reset usr-sec-a to default SECRETARY permissions and fresh session for 8e/8f
SELECT public.update_clinic_member_access_tx(
  'cln-test-a', 'usr-admin-a', 'DEV-TEST-A1', 'usr-sec-a', 'SECRETARY', '{}'::jsonb
);
UPDATE public.clinic_members
SET session_revoked_at = NULL
WHERE id = 'usr-sec-a';
UPDATE public.clinic_member_sessions
SET revoked_at = NULL,
    issued_at = clock_timestamp()
WHERE session_id = 'aaaaaaa2-1111-1111-1111-111111111111';

-- 8e & 8f. Verify sync_clinic_data_atomic PHI preservation + clinical lock & delete_clinic_record_atomic
DO $$
DECLARE
  v_sync_tomb_denied JSONB;
  v_sync_sec_res JSONB;
  v_del_sec_denied JSONB;
  v_del_admin_res JSONB;
  v_base_ver BIGINT;
  v_stored_db JSONB;
  v_pat_obj JSONB;
BEGIN
  SELECT version INTO v_base_ver FROM public.clinic_data WHERE clinic_id = 'cln-test-a';

  -- SECRETARY tombstone delete on consultations must be rejected (403)
  v_sync_tomb_denied := public.sync_clinic_data_atomic(
    'cln-test-a',
    'usr-sec-a',
    'SECRETARY',
    'DEV-TEST-A2',
    v_base_ver,
    true,
    '{}'::jsonb,
    '[{"tableName":"consultations","recordId":"con-a-1"}]'::jsonb
  );
  IF COALESCE((v_sync_tomb_denied->>'success')::BOOLEAN, TRUE) OR (v_sync_tomb_denied->>'statusCode')::INTEGER <> 403 THEN
    RAISE EXCEPTION 'RBAC FAILURE: SECRETARY tombstone deletion of consultation must return 403, got %', v_sync_tomb_denied;
  END IF;

  -- SECRETARY updates patient phone, attempts to clear allergies/bloodGroup and inject a consultation:
  -- Basic phone updates cleanly, server clinical consultations remain untouched, AND hidden patient PHI is preserved!
  v_sync_sec_res := public.sync_clinic_data_atomic(
    'cln-test-a',
    'usr-sec-a',
    'SECRETARY',
    'DEV-TEST-A2',
    v_base_ver,
    false,
    jsonb_build_object(
      'patients', jsonb_build_array(
        jsonb_build_object(
          'id', 'pat-a-1',
          'firstName', 'PatientAlpha',
          'lastName', 'Benz',
          'phone', '0777888999',
          'bloodGroup', 'AB-',
          'allergies', jsonb_build_array()
        )
      ),
      'consultations', jsonb_build_array(
        jsonb_build_object('id', 'con-sec-injected', 'patientId', 'pat-a-1', 'diagnosis', 'Injected')
      )
    ),
    '[]'::jsonb
  );
  IF NOT COALESCE((v_sync_sec_res->>'success')::BOOLEAN, FALSE) THEN
    RAISE EXCEPTION 'RBAC FAILURE: Valid basic patient update by SECRETARY failed: %', v_sync_sec_res;
  END IF;

  SELECT database_data INTO v_stored_db FROM public.clinic_data WHERE clinic_id = 'cln-test-a';
  SELECT elem INTO v_pat_obj
  FROM jsonb_array_elements(v_stored_db->'patients') AS elem
  WHERE elem->>'id' = 'pat-a-1'
  LIMIT 1;

  IF v_pat_obj->>'phone' <> '0777888999' THEN
    RAISE EXCEPTION 'RBAC FAILURE: Basic patient phone update by SECRETARY did not persist';
  END IF;
  IF v_pat_obj->>'bloodGroup' <> 'O+'
     OR v_pat_obj->'allergies' <> '["Penicilline"]'::jsonb
     OR v_pat_obj->>'medicalHistory' <> 'Asthme chronique' THEN
    RAISE EXCEPTION 'RBAC FAILURE: Confidential patient PHI corrupted/overwritten by SECRETARY update: %', v_pat_obj;
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_stored_db->'consultations') AS c WHERE c->>'id' = 'con-sec-injected'
  ) OR NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_stored_db->'consultations') AS c WHERE c->>'id' = 'con-a-1'
  ) THEN
    RAISE EXCEPTION 'RBAC FAILURE: SECRETARY mutated consultations array during sync';
  END IF;

  -- SECRETARY permanent delete of billing record must return 403
  v_del_sec_denied := public.delete_clinic_record_atomic(
    'cln-test-a', 'usr-sec-a', 'DEV-TEST-A2', 'billingRecords', 'bil-a-1'
  );
  IF COALESCE((v_del_sec_denied->>'success')::BOOLEAN, TRUE) OR (v_del_sec_denied->>'statusCode')::INTEGER <> 403 THEN
    RAISE EXCEPTION 'RBAC FAILURE: SECRETARY permanent delete of billing record must return 403, got %', v_del_sec_denied;
  END IF;

  -- ADMIN permanent delete of appointment succeeds and creates tombstone
  v_del_admin_res := public.delete_clinic_record_atomic(
    'cln-test-a', 'usr-admin-a', 'DEV-TEST-A1', 'appointments', 'apt-a-1'
  );
  IF NOT COALESCE((v_del_admin_res->>'success')::BOOLEAN, FALSE) THEN
    RAISE EXCEPTION 'RBAC FAILURE: ADMIN permanent delete of appointment failed: %', v_del_admin_res;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.clinic_deleted_records
    WHERE clinic_id = 'cln-test-a' AND table_name = 'appointments' AND record_id = 'apt-a-1'
  ) THEN
    RAISE EXCEPTION 'RBAC FAILURE: Tombstone missing after ADMIN delete_clinic_record_atomic';
  END IF;
END $$;

ROLLBACK;
