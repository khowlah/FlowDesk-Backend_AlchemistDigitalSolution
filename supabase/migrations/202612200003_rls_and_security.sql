-- ============================================================================
-- FlowDesk Migration 0003: Row Level Security (RLS) & Access Hardening
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Safe JWT Claim Helpers (defense-in-depth for direct PostgREST access)
--    Note: Express backend connects with SUPABASE_SERVICE_ROLE_KEY, which
--    bypasses RLS while enforcing RBAC & ownership in the service layer.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_claims JSONB;
  v_sub TEXT;
BEGIN
  v_claims := NULLIF(current_setting('request.jwt.claims', true), '')::JSONB;
  IF v_claims IS NULL THEN
    RETURN NULL;
  END IF;

  v_sub := NULLIF(v_claims ->> 'sub', '');
  IF v_sub IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN v_sub::UUID;
EXCEPTION
  WHEN OTHERS THEN
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_claims JSONB;
  v_role TEXT;
  v_user_id UUID;
BEGIN
  v_claims := NULLIF(current_setting('request.jwt.claims', true), '')::JSONB;
  IF v_claims IS NOT NULL THEN
    v_role := COALESCE(v_claims ->> 'app_role', v_claims ->> 'role', '');
    IF v_role = 'admin' THEN
      RETURN TRUE;
    END IF;
  END IF;

  v_user_id := public.current_app_user_id();
  IF v_user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = v_user_id
      AND u.role = 'admin'
  );
EXCEPTION
  WHEN OTHERS THEN
    RETURN FALSE;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Enable RLS on all 6 tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;

-- Prevent direct column reads of password_hash by anon/authenticated roles
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE SELECT (password_hash) ON public.users FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE SELECT (password_hash) ON public.users FROM authenticated;
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Users Policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS users_admin_all ON public.users;
CREATE POLICY users_admin_all ON public.users
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS users_self_select ON public.users;
CREATE POLICY users_self_select ON public.users
  FOR SELECT
  USING (id = public.current_app_user_id());

-- ----------------------------------------------------------------------------
-- 4. Projects Policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS projects_admin_all ON public.projects;
CREATE POLICY projects_admin_all ON public.projects
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS projects_client_select ON public.projects;
CREATE POLICY projects_client_select ON public.projects
  FOR SELECT
  USING (client_id = public.current_app_user_id());

-- ----------------------------------------------------------------------------
-- 5. Tasks Policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS tasks_admin_all ON public.tasks;
CREATE POLICY tasks_admin_all ON public.tasks
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS tasks_client_select ON public.tasks;
CREATE POLICY tasks_client_select ON public.tasks
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.id = tasks.project_id
        AND p.client_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS tasks_client_update_status ON public.tasks;
CREATE POLICY tasks_client_update_status ON public.tasks
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.id = tasks.project_id
        AND p.client_id = public.current_app_user_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.id = tasks.project_id
        AND p.client_id = public.current_app_user_id()
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Task Comments Policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS task_comments_admin_all ON public.task_comments;
CREATE POLICY task_comments_admin_all ON public.task_comments
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS task_comments_client_select ON public.task_comments;
CREATE POLICY task_comments_client_select ON public.task_comments
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.tasks t
      JOIN public.projects p ON p.id = t.project_id
      WHERE t.id = task_comments.task_id
        AND p.client_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS task_comments_client_insert ON public.task_comments;
CREATE POLICY task_comments_client_insert ON public.task_comments
  FOR INSERT
  WITH CHECK (
    author_id = public.current_app_user_id()
    AND EXISTS (
      SELECT 1
      FROM public.tasks t
      JOIN public.projects p ON p.id = t.project_id
      WHERE t.id = task_comments.task_id
        AND p.client_id = public.current_app_user_id()
    )
  );

-- ----------------------------------------------------------------------------
-- 7. Invoices Policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS invoices_admin_all ON public.invoices;
CREATE POLICY invoices_admin_all ON public.invoices
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS invoices_client_select ON public.invoices;
CREATE POLICY invoices_client_select ON public.invoices
  FOR SELECT
  USING (client_id = public.current_app_user_id());

-- ----------------------------------------------------------------------------
-- 8. Invoice Items Policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS invoice_items_admin_all ON public.invoice_items;
CREATE POLICY invoice_items_admin_all ON public.invoice_items
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS invoice_items_client_select ON public.invoice_items;
CREATE POLICY invoice_items_client_select ON public.invoice_items
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = invoice_items.invoice_id
        AND i.client_id = public.current_app_user_id()
    )
  );

-- ----------------------------------------------------------------------------
-- 9. Restrict privileged RPC execution to backend service_role
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  REVOKE ALL ON FUNCTION public.get_dashboard_stats() FROM PUBLIC;
  REVOKE ALL ON FUNCTION public.create_invoice_with_items(TEXT, UUID, UUID, DATE, DATE, TEXT, NUMERIC, JSONB) FROM PUBLIC;
  REVOKE ALL ON FUNCTION public.replace_invoice_items(UUID, NUMERIC, JSONB) FROM PUBLIC;
  REVOKE ALL ON FUNCTION public.recalculate_project_progress_for_project(UUID) FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.get_dashboard_stats() FROM anon;
    REVOKE ALL ON FUNCTION public.create_invoice_with_items(TEXT, UUID, UUID, DATE, DATE, TEXT, NUMERIC, JSONB) FROM anon;
    REVOKE ALL ON FUNCTION public.replace_invoice_items(UUID, NUMERIC, JSONB) FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.get_dashboard_stats() FROM authenticated;
    REVOKE ALL ON FUNCTION public.create_invoice_with_items(TEXT, UUID, UUID, DATE, DATE, TEXT, NUMERIC, JSONB) FROM authenticated;
    REVOKE ALL ON FUNCTION public.replace_invoice_items(UUID, NUMERIC, JSONB) FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.get_dashboard_stats() TO service_role;
    GRANT EXECUTE ON FUNCTION public.create_invoice_with_items(TEXT, UUID, UUID, DATE, DATE, TEXT, NUMERIC, JSONB) TO service_role;
    GRANT EXECUTE ON FUNCTION public.replace_invoice_items(UUID, NUMERIC, JSONB) TO service_role;
    GRANT EXECUTE ON FUNCTION public.recalculate_project_progress_for_project(UUID) TO service_role;
  END IF;
END;
$$;
