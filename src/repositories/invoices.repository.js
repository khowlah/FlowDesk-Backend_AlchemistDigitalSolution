import { supabase } from '../config/supabase.js';
import { INVOICE_STATUSES } from '../constants/statuses.js';

export const INVOICE_COLUMNS =
  'id, invoice_number, client_id, project_id, status, issue_date, due_date, subtotal, tax_amount, total_amount, created_at, updated_at';

export const INVOICE_ITEM_COLUMNS =
  'id, invoice_id, description, quantity, unit_price, line_total, created_at';

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

export const invoicesRepository = {
  /**
   * Synchronizes stale `sent` invoices whose `due_date` is strictly before `todayUtc`
   * to `overdue`. Never modifies `draft` or `paid` invoices.
   * @param {string} todayUtc - YYYY-MM-DD in UTC.
   * @param {{ clientId?: string, invoiceId?: string }} [scope]
   */
  async syncOverdueInvoices(todayUtc, scope = {}) {
    let query = supabase
      .from('invoices')
      .update({ status: INVOICE_STATUSES.OVERDUE })
      .eq('status', INVOICE_STATUSES.SENT)
      .lt('due_date', todayUtc);

    if (scope.clientId) {
      query = query.eq('client_id', scope.clientId);
    }

    if (scope.invoiceId) {
      query = query.eq('id', scope.invoiceId);
    }

    const { error } = await query;
    if (error) throw error;
  },

  /**
   * Lists invoices with pagination, search, filters, and sorting.
   * @param {object} options
   */
  async findAll({
    from,
    to,
    search,
    status,
    clientId,
    projectId,
    sortBy = 'created_at',
    sortOrder = 'desc'
  }) {
    let query = supabase.from('invoices').select(INVOICE_COLUMNS, { count: 'exact' });

    if (clientId) {
      query = query.eq('client_id', clientId);
    }

    if (projectId) {
      query = query.eq('project_id', projectId);
    }

    if (status) {
      query = query.eq('status', status);
    }

    if (search) {
      query = query.ilike('invoice_number', `%${escapeLikePattern(search)}%`);
    }

    const { data, count, error } = await query
      .order(sortBy, { ascending: sortOrder === 'asc' })
      .range(from, to);

    if (error) throw error;

    return {
      invoices: data || [],
      total: count ?? 0
    };
  },

  /**
   * Finds a single invoice row by ID without items.
   * @param {string} id
   */
  async findById(id) {
    const { data, error } = await supabase
      .from('invoices')
      .select(INVOICE_COLUMNS)
      .eq('id', id)
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  /**
   * Finds all line items belonging to an invoice.
   * @param {string} invoiceId
   */
  async findItemsByInvoiceId(invoiceId) {
    const { data, error } = await supabase
      .from('invoice_items')
      .select(INVOICE_ITEM_COLUMNS)
      .eq('invoice_id', invoiceId)
      .order('created_at', { ascending: true });

    if (error) throw error;
    return data || [];
  },

  /**
   * Finds an invoice by ID along with its `invoice_items`.
   * @param {string} id
   */
  async findByIdWithItems(id) {
    const invoice = await this.findById(id);
    if (!invoice) {
      return null;
    }

    const items = await this.findItemsByInvoiceId(id);
    return {
      ...invoice,
      invoice_items: items
    };
  },

  /**
   * Looks up a project's ownership summary (`id`, `client_id`) for invoice validation.
   * @param {string} projectId
   */
  async findProjectSummaryById(projectId) {
    const { data, error } = await supabase
      .from('projects')
      .select('id, client_id')
      .eq('id', projectId)
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  /**
   * Retrieves recent invoice numbers matching a given prefix (e.g., `INV-2026-`).
   * @param {string} prefix
   */
  async findRecentInvoiceNumbersByPrefix(prefix) {
    const { data, error } = await supabase
      .from('invoices')
      .select('invoice_number')
      .ilike('invoice_number', `${escapeLikePattern(prefix)}%`)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) throw error;
    return (data || []).map((row) => row.invoice_number);
  },

  /**
   * Inserts a new invoice row.
   * @param {object} invoiceData
   */
  async createInvoice(invoiceData) {
    const { data, error } = await supabase
      .from('invoices')
      .insert(invoiceData)
      .select(INVOICE_COLUMNS)
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * Inserts line items for an invoice.
   * @param {string} invoiceId
   * @param {Array<{ description: string, quantity: number, unit_price: number, line_total: number }>} items
   */
  async insertItems(invoiceId, items) {
    const rows = items.map((item) => ({
      invoice_id: invoiceId,
      description: item.description,
      quantity: item.quantity,
      unit_price: item.unit_price,
      line_total: item.line_total
    }));

    const { data, error } = await supabase
      .from('invoice_items')
      .insert(rows)
      .select(INVOICE_ITEM_COLUMNS);

    if (error) throw error;
    return data || [];
  },

  /**
   * Updates an invoice row by ID.
   * @param {string} id
   * @param {object} updates
   */
  async updateInvoice(id, updates) {
    const { data, error } = await supabase
      .from('invoices')
      .update(updates)
      .eq('id', id)
      .select(INVOICE_COLUMNS)
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * Updates only an invoice's status.
   * @param {string} id
   * @param {string} status
   */
  async updateStatus(id, status) {
    return this.updateInvoice(id, { status });
  },

  /**
   * Deletes all line items belonging to an invoice.
   * @param {string} invoiceId
   */
  async deleteItemsByInvoiceId(invoiceId) {
    const { error } = await supabase
      .from('invoice_items')
      .delete()
      .eq('invoice_id', invoiceId);

    if (error) throw error;
  },

  /**
   * Deletes an invoice row by ID.
   * @param {string} id
   */
  async deleteById(id) {
    const { error } = await supabase
      .from('invoices')
      .delete()
      .eq('id', id);

    if (error) throw error;
  }
};
