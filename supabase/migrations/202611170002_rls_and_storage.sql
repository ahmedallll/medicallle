-- ============================================================================
-- MediFlow DZ — Strict Row Level Security (RLS) & Private Storage Policies
-- Enforces complete clinic multi-tenancy isolation & RBAC across all tables
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Security Helper Functions (SECURITY DEFINER, safe search_path)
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
      AND m.role = 'ADMIN'
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. Enable RLS & Lock Down Anonymous / Direct Mutation Surface
-- ----------------------------------------------------------------------------

ALTER TABLE public.clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_setup_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_deleted_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_auth_rate_limits ENABLE ROW LEVEL SECURITY;

-- Force RLS even on table owners where applicable in queries
ALTER TABLE public.clinics FORCE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_licenses FORCE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_members FORCE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_devices FORCE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_data FORCE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_setup_authorizations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_deleted_records FORCE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_audit_log FORCE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_auth_rate_limits FORCE ROW LEVEL SECURITY;

-- Zero privileges for anonymous callers on all clinic tables
REVOKE ALL ON public.clinics FROM anon;
REVOKE ALL ON public.clinic_licenses FROM anon;
REVOKE ALL ON public.clinic_members FROM anon;
REVOKE ALL ON public.clinic_devices FROM anon;
REVOKE ALL ON public.clinic_data FROM anon;
REVOKE ALL ON public.clinic_setup_authorizations FROM anon;
REVOKE ALL ON public.clinic_deleted_records FROM anon;
REVOKE ALL ON public.clinic_audit_log FROM anon;
REVOKE ALL ON public.clinic_auth_rate_limits FROM anon;

-- Block direct writes by authenticated clients; all mutations flow through validated Edge Functions & atomic RPCs
REVOKE INSERT, UPDATE, DELETE ON public.clinics FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.clinic_licenses FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.clinic_members FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.clinic_devices FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.clinic_data FROM authenticated;
REVOKE ALL ON public.clinic_setup_authorizations FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.clinic_deleted_records FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.clinic_audit_log FROM authenticated;
REVOKE ALL ON public.clinic_auth_rate_limits FROM authenticated;

-- Protect sensitive columns on clinic_members from direct PostgREST SELECT
REVOKE SELECT ON public.clinic_members FROM authenticated;
GRANT SELECT (
  id, clinic_id, auth_user_id, username, display_name, role,
  is_active, requires_password_change, password_migrated_at, data_json, created_at, updated_at
) ON public.clinic_members TO authenticated;

-- Restrict SECURITY DEFINER helper RPCs so clients cannot call internal setup/sync TX RPCs directly
REVOKE ALL ON FUNCTION public.setup_initial_clinic_tx FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_clinic_data_atomic FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_clinic_record_atomic FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.setup_initial_clinic_tx TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_clinic_data_atomic TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_clinic_record_atomic TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Strict Per-Clinic SELECT Policies (for authenticated active clinic members)
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS clinics_select_own_clinic ON public.clinics;
CREATE POLICY clinics_select_own_clinic
  ON public.clinics
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_clinic_member()
    AND id = public.current_clinic_id()
  );

DROP POLICY IF EXISTS clinic_licenses_select_own_clinic ON public.clinic_licenses;
CREATE POLICY clinic_licenses_select_own_clinic
  ON public.clinic_licenses
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_clinic_member()
    AND clinic_id = public.current_clinic_id()
  );

DROP POLICY IF EXISTS clinic_members_select_own_clinic ON public.clinic_members;
CREATE POLICY clinic_members_select_own_clinic
  ON public.clinic_members
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_clinic_member()
    AND clinic_id = public.current_clinic_id()
  );

DROP POLICY IF EXISTS clinic_devices_select_own_clinic ON public.clinic_devices;
CREATE POLICY clinic_devices_select_own_clinic
  ON public.clinic_devices
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_clinic_member()
    AND clinic_id = public.current_clinic_id()
  );

DROP POLICY IF EXISTS clinic_data_select_own_clinic ON public.clinic_data;
CREATE POLICY clinic_data_select_own_clinic
  ON public.clinic_data
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_clinic_member()
    AND clinic_id = public.current_clinic_id()
  );

DROP POLICY IF EXISTS clinic_deleted_records_select_own_clinic ON public.clinic_deleted_records;
CREATE POLICY clinic_deleted_records_select_own_clinic
  ON public.clinic_deleted_records
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_clinic_member()
    AND clinic_id = public.current_clinic_id()
  );

DROP POLICY IF EXISTS clinic_audit_log_select_admin_only ON public.clinic_audit_log;
CREATE POLICY clinic_audit_log_select_admin_only
  ON public.clinic_audit_log
  FOR SELECT
  TO authenticated
  USING (
    public.is_clinic_admin()
    AND clinic_id = public.current_clinic_id()
  );

-- ----------------------------------------------------------------------------
-- 4. Private Storage Bucket & Clinic-Scoped Object RLS Policies
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'clinic-attachments',
  'clinic-attachments',
  false,
  26214400, -- 25 MiB
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];

DROP POLICY IF EXISTS clinic_attachments_select_own ON storage.objects;
CREATE POLICY clinic_attachments_select_own
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'clinic-attachments'
    AND public.is_active_clinic_member()
    AND (storage.foldername(name))[1] = public.current_clinic_id()
  );

DROP POLICY IF EXISTS clinic_attachments_insert_own ON storage.objects;
CREATE POLICY clinic_attachments_insert_own
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'clinic-attachments'
    AND public.is_active_clinic_member()
    AND (storage.foldername(name))[1] = public.current_clinic_id()
  );

DROP POLICY IF EXISTS clinic_attachments_delete_own ON storage.objects;
CREATE POLICY clinic_attachments_delete_own
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'clinic-attachments'
    AND public.is_clinic_admin()
    AND (storage.foldername(name))[1] = public.current_clinic_id()
  );
