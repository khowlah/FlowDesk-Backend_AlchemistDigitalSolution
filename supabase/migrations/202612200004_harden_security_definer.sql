-- ============================================================================
-- FlowDesk Migration 0004: Harden SECURITY DEFINER Functions & RLS Helpers
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;

-- Move RLS helper functions out of the exposed public schema into private
CREATE OR REPLACE FUNCTION private.current_app_user_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, private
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

CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private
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

  v_user_id := private.current_app_user_id();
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

-- Re-point RLS policies to private helpers and enforce strict client read-only on tasks
DROP POLICY IF EXISTS users_admin_all ON public.users;
CREATE POLICY users_admin_all ON public.users
  FOR ALL
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS users_self_select ON public.users;
CREATE POLICY users_self_select ON public.users
  FOR SELECT
  USING (id = private.current_app_user_id());

DROP POLICY IF EXISTS projects_admin_all ON public.projects;
CREATE POLICY projects_admin_all ON public.projects
  FOR ALL
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS projects_client_select ON public.projects;
CREATE POLICY projects_client_select ON public.projects
  FOR SELECT
  USING (client_id = private.current_app_user_id());

DROP POLICY IF EXISTS tasks_admin_all ON public.tasks;
CREATE POLICY tasks_admin_all ON public.tasks
  FOR ALL
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS tasks_client_select ON public.tasks;
CREATE POLICY tasks_client_select ON public.tasks
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.id = tasks.project_id
        AND p.client_id = private.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS tasks_client_update_status ON public.tasks;

DROP POLICY IF EXISTS task_comments_admin_all ON public.task_comments;
CREATE POLICY task_comments_admin_all ON public.task_comments
  FOR ALL
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS task_comments_client_select ON public.task_comments;
CREATE POLICY task_comments_client_select ON public.task_comments
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.tasks t
      JOIN public.projects p ON p.id = t.project_id
      WHERE t.id = task_comments.task_id
        AND p.client_id = private.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS task_comments_client_insert ON public.task_comments;
CREATE POLICY task_comments_client_insert ON public.task_comments
  FOR INSERT
  WITH CHECK (
    author_id = private.current_app_user_id()
    AND EXISTS (
      SELECT 1
      FROM public.tasks t
      JOIN public.projects p ON p.id = t.project_id
      WHERE t.id = task_comments.task_id
        AND p.client_id = private.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS invoices_admin_all ON public.invoices;
CREATE POLICY invoices_admin_all ON public.invoices
  FOR ALL
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS invoices_client_select ON public.invoices;
CREATE POLICY invoices_client_select ON public.invoices
  FOR SELECT
  USING (client_id = private.current_app_user_id());

DROP POLICY IF EXISTS invoice_items_admin_all ON public.invoice_items;
CREATE POLICY invoice_items_admin_all ON public.invoice_items
  FOR ALL
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS invoice_items_client_select ON public.invoice_items;
CREATE POLICY invoice_items_client_select ON public.invoice_items
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = invoice_items.invoice_id
        AND i.client_id = private.current_app_user_id()
    )
  );

-- Drop legacy public RLS helpers now replaced by private schema helpers
DROP FUNCTION IF EXISTS public.is_admin();
DROP FUNCTION IF EXISTS public.current_app_user_id();

-- Revoke public/anon/authenticated execution of trigger function
REVOKE ALL ON FUNCTION public.recalculate_project_progress() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.recalculate_project_progress() FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.recalculate_project_progress() FROM authenticated;
  END IF;
END;
$$;
