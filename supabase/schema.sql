-- ============================================================================
-- FlowDesk Consolidated Database Schema (PostgreSQL / Supabase)
-- Matches migrations:
--   - 202612200001_initial_schema.sql
--   - 202612200002_triggers_and_functions.sql
--   - 202612200003_rls_and_security.sql
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. TABLES & INDEXES
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Users
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'client' CHECK (role IN ('admin', 'client')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower
  ON public.users (LOWER(email));

CREATE INDEX IF NOT EXISTS idx_users_role
  ON public.users (role);

-- ----------------------------------------------------------------------------
-- Projects
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  client_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'planning' CHECK (status IN ('planning', 'active', 'on_hold', 'completed', 'cancelled')),
  start_date DATE,
  due_date DATE,
  progress_percentage NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (progress_percentage >= 0 AND progress_percentage <= 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_projects_dates CHECK (due_date IS NULL OR start_date IS NULL OR due_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_projects_client_id
  ON public.projects (client_id);

CREATE INDEX IF NOT EXISTS idx_projects_status
  ON public.projects (status);

-- ----------------------------------------------------------------------------
-- Tasks
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'in_review', 'completed')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  assignee_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  due_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tasks_project_id
  ON public.tasks (project_id);

CREATE INDEX IF NOT EXISTS idx_tasks_project_id_status
  ON public.tasks (project_id, status);

CREATE INDEX IF NOT EXISTS idx_tasks_priority
  ON public.tasks (priority);

CREATE INDEX IF NOT EXISTS idx_tasks_assignee_id
  ON public.tasks (assignee_id);

-- ----------------------------------------------------------------------------
-- Task Comments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(trim(content)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_task_comments_task_id
  ON public.task_comments (task_id);

CREATE INDEX IF NOT EXISTS idx_task_comments_author_id
  ON public.task_comments (author_id);

CREATE INDEX IF NOT EXISTS idx_task_comments_task_id_created_at
  ON public.task_comments (task_id, created_at);

-- ----------------------------------------------------------------------------
-- Invoices
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL UNIQUE,
  client_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'paid', 'overdue')),
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (subtotal >= 0),
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (tax_amount >= 0),
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (total_amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_invoices_dates CHECK (due_date >= issue_date)
);

CREATE INDEX IF NOT EXISTS idx_invoices_client_id
  ON public.invoices (client_id);

CREATE INDEX IF NOT EXISTS idx_invoices_project_id
  ON public.invoices (project_id);

CREATE INDEX IF NOT EXISTS idx_invoices_client_id_status
  ON public.invoices (client_id, status);

CREATE INDEX IF NOT EXISTS idx_invoices_due_date
  ON public.invoices (due_date);

-- ----------------------------------------------------------------------------
-- Invoice Items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL CHECK (char_length(trim(description)) > 0),
  quantity NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
  line_total NUMERIC(12,2) NOT NULL CHECK (line_total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id
  ON public.invoice_items (invoice_id);

-- ============================================================================
-- 2. TRIGGERS & FUNCTIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_projects_updated_at ON public.projects;
CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_tasks_updated_at ON public.tasks;
CREATE TRIGGER trg_tasks_updated_at
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_invoices_updated_at ON public.invoices;
CREATE TRIGGER trg_invoices_updated_at
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.recalculate_project_progress_for_project(p_project_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_count INTEGER;
  v_completed_count INTEGER;
  v_progress NUMERIC(5,2);
BEGIN
  IF p_project_id IS NULL THEN
    RETURN;
  END IF;

  SELECT
    COUNT(*)::INTEGER,
    COUNT(*) FILTER (WHERE status = 'completed')::INTEGER
  INTO v_total_count, v_completed_count
  FROM public.tasks
  WHERE project_id = p_project_id;

  IF COALESCE(v_total_count, 0) = 0 THEN
    v_progress := 0.00;
  ELSE
    v_progress := ROUND((v_completed_count::NUMERIC / v_total_count::NUMERIC) * 100, 2);
  END IF;

  UPDATE public.projects
  SET progress_percentage = v_progress
  WHERE id = p_project_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.recalculate_project_progress()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.recalculate_project_progress_for_project(NEW.project_id);
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.recalculate_project_progress_for_project(OLD.project_id);
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.project_id IS DISTINCT FROM NEW.project_id THEN
      PERFORM public.recalculate_project_progress_for_project(OLD.project_id);
      PERFORM public.recalculate_project_progress_for_project(NEW.project_id);
    ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
      PERFORM public.recalculate_project_progress_for_project(NEW.project_id);
    END IF;
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_tasks_recalculate_project_progress ON public.tasks;
CREATE TRIGGER trg_tasks_recalculate_project_progress
  AFTER INSERT OR UPDATE OR DELETE ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.recalculate_project_progress();

CREATE OR REPLACE FUNCTION public.create_invoice_with_items(
  p_invoice_number TEXT,
  p_client_id UUID,
  p_project_id UUID DEFAULT NULL,
  p_issue_date DATE DEFAULT CURRENT_DATE,
  p_due_date DATE DEFAULT (CURRENT_DATE + INTERVAL '30 days')::DATE,
  p_status TEXT DEFAULT 'draft',
  p_tax_rate NUMERIC DEFAULT 0.10,
  p_items JSONB DEFAULT '[]'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_item JSONB;
  v_description TEXT;
  v_quantity NUMERIC(10,2);
  v_unit_price NUMERIC(12,2);
  v_line_total NUMERIC(12,2);
  v_subtotal NUMERIC(12,2) := 0.00;
  v_tax_amount NUMERIC(12,2) := 0.00;
  v_total_amount NUMERIC(12,2) := 0.00;
  v_items_json JSONB := '[]'::JSONB;
  v_inserted_item public.invoice_items%ROWTYPE;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Invoice must contain at least one line item';
  END IF;

  IF p_tax_rate IS NULL OR p_tax_rate < 0 OR p_tax_rate > 1 THEN
    RAISE EXCEPTION 'Tax rate must be between 0 and 1';
  END IF;

  IF p_due_date < p_issue_date THEN
    RAISE EXCEPTION 'Due date cannot be earlier than issue date';
  END IF;

  INSERT INTO public.invoices (
    invoice_number,
    client_id,
    project_id,
    issue_date,
    due_date,
    status,
    subtotal,
    tax_amount,
    total_amount
  )
  VALUES (
    TRIM(p_invoice_number),
    p_client_id,
    p_project_id,
    p_issue_date,
    p_due_date,
    p_status,
    0.00,
    0.00,
    0.00
  )
  RETURNING * INTO v_invoice;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_description := TRIM(COALESCE(v_item ->> 'description', ''));
    v_quantity := ROUND((v_item ->> 'quantity')::NUMERIC, 2);
    v_unit_price := ROUND((v_item ->> 'unit_price')::NUMERIC, 2);

    IF char_length(v_description) = 0 THEN
      RAISE EXCEPTION 'Item description cannot be empty';
    END IF;
    IF v_quantity <= 0 THEN
      RAISE EXCEPTION 'Item quantity must be greater than 0';
    END IF;
    IF v_unit_price < 0 THEN
      RAISE EXCEPTION 'Item unit_price cannot be negative';
    END IF;

    v_line_total := ROUND(v_quantity * v_unit_price, 2);
    v_subtotal := v_subtotal + v_line_total;

    INSERT INTO public.invoice_items (
      invoice_id,
      description,
      quantity,
      unit_price,
      line_total
    )
    VALUES (
      v_invoice.id,
      v_description,
      v_quantity,
      v_unit_price,
      v_line_total
    )
    RETURNING * INTO v_inserted_item;

    v_items_json := v_items_json || jsonb_build_array(to_jsonb(v_inserted_item));
  END LOOP;

  v_tax_amount := ROUND(v_subtotal * p_tax_rate, 2);
  v_total_amount := v_subtotal + v_tax_amount;

  UPDATE public.invoices
  SET
    subtotal = v_subtotal,
    tax_amount = v_tax_amount,
    total_amount = v_total_amount
  WHERE id = v_invoice.id
  RETURNING * INTO v_invoice;

  RETURN to_jsonb(v_invoice) || jsonb_build_object('items', v_items_json);
END;
$$;

CREATE OR REPLACE FUNCTION public.replace_invoice_items(
  p_invoice_id UUID,
  p_tax_rate NUMERIC DEFAULT 0.10,
  p_items JSONB DEFAULT '[]'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_item JSONB;
  v_description TEXT;
  v_quantity NUMERIC(10,2);
  v_unit_price NUMERIC(12,2);
  v_line_total NUMERIC(12,2);
  v_subtotal NUMERIC(12,2) := 0.00;
  v_tax_amount NUMERIC(12,2) := 0.00;
  v_total_amount NUMERIC(12,2) := 0.00;
  v_items_json JSONB := '[]'::JSONB;
  v_inserted_item public.invoice_items%ROWTYPE;
BEGIN
  SELECT * INTO v_invoice
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found: %', p_invoice_id;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Invoice must contain at least one line item';
  END IF;

  IF p_tax_rate IS NULL OR p_tax_rate < 0 OR p_tax_rate > 1 THEN
    RAISE EXCEPTION 'Tax rate must be between 0 and 1';
  END IF;

  DELETE FROM public.invoice_items
  WHERE invoice_id = p_invoice_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_description := TRIM(COALESCE(v_item ->> 'description', ''));
    v_quantity := ROUND((v_item ->> 'quantity')::NUMERIC, 2);
    v_unit_price := ROUND((v_item ->> 'unit_price')::NUMERIC, 2);

    IF char_length(v_description) = 0 THEN
      RAISE EXCEPTION 'Item description cannot be empty';
    END IF;
    IF v_quantity <= 0 THEN
      RAISE EXCEPTION 'Item quantity must be greater than 0';
    END IF;
    IF v_unit_price < 0 THEN
      RAISE EXCEPTION 'Item unit_price cannot be negative';
    END IF;

    v_line_total := ROUND(v_quantity * v_unit_price, 2);
    v_subtotal := v_subtotal + v_line_total;

    INSERT INTO public.invoice_items (
      invoice_id,
      description,
      quantity,
      unit_price,
      line_total
    )
    VALUES (
      p_invoice_id,
      v_description,
      v_quantity,
      v_unit_price,
      v_line_total
    )
    RETURNING * INTO v_inserted_item;

    v_items_json := v_items_json || jsonb_build_array(to_jsonb(v_inserted_item));
  END LOOP;

  v_tax_amount := ROUND(v_subtotal * p_tax_rate, 2);
  v_total_amount := v_subtotal + v_tax_amount;

  UPDATE public.invoices
  SET
    subtotal = v_subtotal,
    tax_amount = v_tax_amount,
    total_amount = v_total_amount
  WHERE id = p_invoice_id
  RETURNING * INTO v_invoice;

  RETURN to_jsonb(v_invoice) || jsonb_build_object('items', v_items_json);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_dashboard_stats()
RETURNS JSON
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_projects INTEGER;
  v_active_projects INTEGER;
  v_completed_projects INTEGER;
  v_pending_tasks INTEGER;
  v_tasks_in_progress INTEGER;
  v_tasks_awaiting_review INTEGER;
  v_overdue_invoices INTEGER;
  v_paid_invoices INTEGER;
  v_unpaid_invoices INTEGER;
  v_total_paid_revenue NUMERIC(12,2);
  v_total_unpaid_revenue NUMERIC(12,2);
BEGIN
  SELECT
    COUNT(*)::INTEGER,
    COUNT(*) FILTER (WHERE status = 'active')::INTEGER,
    COUNT(*) FILTER (WHERE status = 'completed')::INTEGER
  INTO
    v_total_projects,
    v_active_projects,
    v_completed_projects
  FROM public.projects;

  SELECT
    COUNT(*) FILTER (WHERE status = 'todo')::INTEGER,
    COUNT(*) FILTER (WHERE status = 'in_progress')::INTEGER,
    COUNT(*) FILTER (WHERE status = 'in_review')::INTEGER
  INTO
    v_pending_tasks,
    v_tasks_in_progress,
    v_tasks_awaiting_review
  FROM public.tasks;

  SELECT
    COUNT(*) FILTER (WHERE status = 'overdue' OR (status = 'sent' AND due_date < CURRENT_DATE))::INTEGER,
    COUNT(*) FILTER (WHERE status = 'paid')::INTEGER,
    COUNT(*) FILTER (WHERE status IN ('sent', 'overdue'))::INTEGER,
    COALESCE(SUM(total_amount) FILTER (WHERE status = 'paid'), 0.00)::NUMERIC(12,2),
    COALESCE(SUM(total_amount) FILTER (WHERE status IN ('sent', 'overdue')), 0.00)::NUMERIC(12,2)
  INTO
    v_overdue_invoices,
    v_paid_invoices,
    v_unpaid_invoices,
    v_total_paid_revenue,
    v_total_unpaid_revenue
  FROM public.invoices;

  RETURN json_build_object(
    'total_projects', COALESCE(v_total_projects, 0),
    'active_projects', COALESCE(v_active_projects, 0),
    'completed_projects', COALESCE(v_completed_projects, 0),
    'pending_tasks', COALESCE(v_pending_tasks, 0),
    'tasks_in_progress', COALESCE(v_tasks_in_progress, 0),
    'tasks_awaiting_review', COALESCE(v_tasks_awaiting_review, 0),
    'overdue_invoices', COALESCE(v_overdue_invoices, 0),
    'paid_invoices', COALESCE(v_paid_invoices, 0),
    'unpaid_invoices', COALESCE(v_unpaid_invoices, 0),
    'total_paid_revenue', COALESCE(v_total_paid_revenue, 0.00),
    'total_unpaid_revenue', COALESCE(v_total_unpaid_revenue, 0.00)
  );
END;
$$;

-- ============================================================================
-- 3. ROW LEVEL SECURITY (RLS) & ACCESS HARDENING
-- ============================================================================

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

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;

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

DROP POLICY IF EXISTS users_admin_all ON public.users;
CREATE POLICY users_admin_all ON public.users
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS users_self_select ON public.users;
CREATE POLICY users_self_select ON public.users
  FOR SELECT
  USING (id = public.current_app_user_id());

DROP POLICY IF EXISTS projects_admin_all ON public.projects;
CREATE POLICY projects_admin_all ON public.projects
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS projects_client_select ON public.projects;
CREATE POLICY projects_client_select ON public.projects
  FOR SELECT
  USING (client_id = public.current_app_user_id());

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

DROP POLICY IF EXISTS invoices_admin_all ON public.invoices;
CREATE POLICY invoices_admin_all ON public.invoices
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS invoices_client_select ON public.invoices;
CREATE POLICY invoices_client_select ON public.invoices
  FOR SELECT
  USING (client_id = public.current_app_user_id());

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
    GRANT USAGE ON SCHEMA public TO service_role;
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      public.users,
      public.projects,
      public.tasks,
      public.task_comments,
      public.invoices,
      public.invoice_items
    TO service_role;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;
    GRANT EXECUTE ON FUNCTION public.get_dashboard_stats() TO service_role;
    GRANT EXECUTE ON FUNCTION public.create_invoice_with_items(TEXT, UUID, UUID, DATE, DATE, TEXT, NUMERIC, JSONB) TO service_role;
    GRANT EXECUTE ON FUNCTION public.replace_invoice_items(UUID, NUMERIC, JSONB) TO service_role;
    GRANT EXECUTE ON FUNCTION public.recalculate_project_progress_for_project(UUID) TO service_role;
  END IF;
END;
$$;
