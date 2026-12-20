-- ============================================================================
-- FlowDesk Migration 0002: Triggers, Progress Calculation & RPC Functions
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Automatic updated_at timestamp trigger function
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 2. Automatic project progress recalculation on task changes
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 3. Transactional invoice creation & item replacement RPCs
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 4. Admin Dashboard Statistics RPC
-- ----------------------------------------------------------------------------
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
