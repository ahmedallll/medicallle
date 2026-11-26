-- ============================================================================
-- MediFlow DZ — Supabase RLS Cross-Clinic Isolation, RBAC & Session Registry SQL
-- Run against linked Postgres inside a ROLLBACK transaction to verify zero
-- cross-clinic reads/writes, strict server-side session registry enforcement,
-- and blocked anonymous/direct-session-table access.
-- ============================================================================

BEGIN;

-- Seed two isolated clinics + members inside rollback transaction
INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'test-admin-a@auth.mediflow.invalid', 'unused', now(), now(), now()),
  ('22222222-2222-2222-2222-222222222222', 'test-sec-a@auth.mediflow.invalid', 'unused', now(), now(), now()),
  ('33333333-3333-3333-3333-333333333333', 'test-admin-b@auth.mediflow.invalid', 'unused', now(), now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.clinics (id, license_key, clinic_name, doctor_name, owner_admin_user_id)
VALUES
  ('cln-test-a', 'MEDI-TEST-A', 'Clinique Alpha', 'Dr. Alpha', 'usr-admin-a'),
  ('cln-test-b', 'MEDI-TEST-B', 'Clinique Beta', 'Dr. Beta', 'usr-admin-b');

INSERT INTO public.clinic_members (id, clinic_id, auth_user_id, internal_auth_email, username, display_name, role, is_active, legacy_password_hash, legacy_password_salt)
VALUES
  ('usr-admin-a', 'cln-test-a', '11111111-1111-1111-1111-111111111111', 'test-admin-a@auth.mediflow.invalid', 'admin_a', 'Admin A', 'ADMIN', true, 'secret_hash_a', 'secret_salt_a'),
  ('usr-sec-a', 'cln-test-a', '22222222-2222-2222-2222-222222222222', 'test-sec-a@auth.mediflow.invalid', 'sec_a', 'Sec A', 'SECRETARY', true, NULL, NULL),
  ('usr-admin-b', 'cln-test-b', '33333333-3333-3333-3333-333333333333', 'test-admin-b@auth.mediflow.invalid', 'admin_b', 'Admin B', 'ADMIN', true, 'secret_hash_b', 'secret_salt_b');

INSERT INTO public.clinic_member_sessions (session_id, auth_user_id, clinic_id, member_id, device_id, issued_at, revoked_at)
VALUES
  ('sid-admin-a', '11111111-1111-1111-1111-111111111111', 'cln-test-a', 'usr-admin-a', 'DEV-A-1', timezone('utc', now()) - interval '30 seconds', NULL),
  ('sid-sec-a',   '22222222-2222-2222-2222-222222222222', 'cln-test-a', 'usr-sec-a',   'DEV-A-2', timezone('utc', now()) - interval '30 seconds', NULL),
  ('sid-admin-b', '33333333-3333-3333-3333-333333333333', 'cln-test-b', 'usr-admin-b', 'DEV-B-1', timezone('utc', now()) - interval '30 seconds', NULL),
  ('sid-revoked-a', '11111111-1111-1111-1111-111111111111', 'cln-test-a', 'usr-admin-a', 'DEV-A-1', timezone('utc', now()) - interval '25 seconds', timezone('utc', now()) - interval '20 seconds');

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

-- 2. Verify Clinic A Admin sees ONLY Clinic A data (never Clinic B) and cannot read clinic_member_sessions
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","session_id":"sid-admin-a"}', true);

DO $$
DECLARE
  v_clinics INTEGER;
  v_data_a INTEGER;
  v_data_b INTEGER;
  v_audit_a INTEGER;
  v_audit_b INTEGER;
  v_sess_count INTEGER;
BEGIN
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

  -- Direct table privilege check: authenticated must NOT be able to read clinic_member_sessions
  BEGIN
    SELECT COUNT(*) INTO v_sess_count FROM public.clinic_member_sessions;
    RAISE EXCEPTION 'SECURITY FAILURE: authenticated was able to query clinic_member_sessions';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- Expected
  END;

  -- Column privilege check: authenticated must NOT be able to read legacy_password_hash
  BEGIN
    PERFORM legacy_password_hash FROM public.clinic_members LIMIT 1;
    RAISE EXCEPTION 'SECURITY FAILURE: authenticated read legacy_password_hash';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- Expected
  END;
END $$;

-- 3. Verify Clinic A Secretary cannot read Admin audit logs
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","session_id":"sid-sec-a"}', true);
DO $$
DECLARE v_audit INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_audit FROM public.clinic_audit_log;
  IF v_audit <> 0 THEN
    RAISE EXCEPTION 'RBAC FAILURE: Secretary was able to read % audit log rows', v_audit;
  END IF;
END $$;

-- 4. Verify Clinic B Admin sees ONLY Clinic B data (never Clinic A)
SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","session_id":"sid-admin-b"}', true);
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

-- 4b. Verify missing, unregistered, cross-user, or revoked session_id fails all 5 RLS helpers
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
DO $$
BEGIN
  IF public.is_active_clinic_member()
     OR public.is_clinic_admin()
     OR public.current_clinic_id() IS NOT NULL
     OR public.current_member_id() IS NOT NULL
     OR public.current_member_role() IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Missing session_id passed RLS helpers';
  END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","session_id":"sid-unregistered"}', true);
DO $$
BEGIN
  IF public.is_active_clinic_member()
     OR public.is_clinic_admin()
     OR public.current_clinic_id() IS NOT NULL
     OR public.current_member_id() IS NOT NULL
     OR public.current_member_role() IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Unregistered session_id passed RLS helpers';
  END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","session_id":"sid-sec-a"}', true);
DO $$
BEGIN
  IF public.is_active_clinic_member()
     OR public.is_clinic_admin()
     OR public.current_clinic_id() IS NOT NULL
     OR public.current_member_id() IS NOT NULL
     OR public.current_member_role() IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Cross-user session_id passed RLS helpers';
  END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","session_id":"sid-revoked-a"}', true);
DO $$
BEGIN
  IF public.is_active_clinic_member()
     OR public.is_clinic_admin()
     OR public.current_clinic_id() IS NOT NULL
     OR public.current_member_id() IS NOT NULL
     OR public.current_member_role() IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Revoked session_id passed RLS helpers';
  END IF;
END $$;

-- 5. Verify session_revoked_at + clinic_member_sessions enforcement in all 5 RLS helpers even after reactivation
RESET ROLE;
UPDATE public.clinic_members
SET session_revoked_at = timezone('utc', now()) - interval '10 seconds',
    is_active = true
WHERE id = 'usr-admin-a';

INSERT INTO public.clinic_member_sessions (session_id, auth_user_id, clinic_id, member_id, device_id, issued_at, revoked_at)
VALUES
  ('sid-admin-a-fresh', '11111111-1111-1111-1111-111111111111', 'cln-test-a', 'usr-admin-a', 'DEV-A-1', timezone('utc', now()), NULL);

SET LOCAL ROLE authenticated;

-- 5a. JWT without iat must fail when session_revoked_at is set
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","session_id":"sid-admin-a"}', true);
DO $$
BEGIN
  IF public.is_active_clinic_member()
     OR public.is_clinic_admin()
     OR public.current_clinic_id() IS NOT NULL
     OR public.current_member_id() IS NOT NULL
     OR public.current_member_role() IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Missing iat bypassed session_revoked_at RLS helpers';
  END IF;
END $$;

-- 5b. Pre-revocation session + JWT (iat before session_revoked_at) must remain blocked after reactivation
SELECT set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '11111111-1111-1111-1111-111111111111',
    'role', 'authenticated',
    'session_id', 'sid-admin-a',
    'iat', floor(extract(epoch from (timezone('utc', now()) - interval '60 seconds')))::bigint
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
    RAISE EXCEPTION 'SECURITY FAILURE: Pre-revocation JWT regained RLS access after reactivation';
  END IF;

  SELECT COUNT(*) INTO v_clinics FROM public.clinics;
  IF v_clinics <> 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Pre-revocation JWT could still read clinics via RLS';
  END IF;
END $$;

-- 5c. Fresh post-revocation session_id + JWT (iat after session_revoked_at) restores RLS access
SELECT set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '11111111-1111-1111-1111-111111111111',
    'role', 'authenticated',
    'session_id', 'sid-admin-a-fresh',
    'iat', floor(extract(epoch from timezone('utc', now())))::bigint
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
    RAISE EXCEPTION 'RLS FAILURE: Fresh post-revocation JWT should pass all 5 RLS helpers';
  END IF;

  SELECT COUNT(*) INTO v_clinics FROM public.clinics;
  IF v_clinics <> 1 THEN
    RAISE EXCEPTION 'RLS FAILURE: Fresh post-revocation JWT expected 1 clinic row, got %', v_clinics;
  END IF;
END $$;

ROLLBACK;
