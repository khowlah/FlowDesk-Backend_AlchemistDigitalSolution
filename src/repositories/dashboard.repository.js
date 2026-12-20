import { supabase } from '../config/supabase.js';

/**
 * Checks whether a value looks like a pre-aggregated dashboard stats payload from RPC.
 * @param {unknown} payload
 * @returns {boolean}
 */
function isRpcStatsPayload(payload) {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    !Array.isArray(payload) &&
    'total_projects' in payload &&
    'total_paid_revenue' in payload
  );
}

export const dashboardRepository = {
  /**
   * Attempts to fetch aggregated dashboard statistics via the `get_dashboard_stats`
   * PostgreSQL RPC function. Returns `null` when the RPC is unavailable (e.g., not
   * deployed or omitted on a mocked Supabase client).
   * @returns {Promise<Record<string, unknown>|null>}
   */
  async getStatsViaRpc() {
    if (typeof supabase.rpc !== 'function') {
      return null;
    }

    try {
      const { data, error } = await supabase.rpc('get_dashboard_stats');
      if (error || !data) {
        return null;
      }

      const payload = Array.isArray(data) ? data[0] : data;
      return isRpcStatsPayload(payload) ? payload : null;
    } catch {
      // Fall back to parallel minimal-column queries if RPC is unavailable
      return null;
    }
  },

  /**
   * Executes three parallel minimal-column queries across `projects`, `tasks`, and
   * `invoices` with zero N+1 queries.
   * @returns {Promise<{
   *   projects: Array<{ status: string }>,
   *   tasks: Array<{ status: string }>,
   *   invoices: Array<{ status: string, total_amount: number|string, due_date: string|null }>
   * }>}
   */
  async getRawDashboardRows() {
    const [projectsRes, tasksRes, invoicesRes] = await Promise.all([
      supabase.from('projects').select('status'),
      supabase.from('tasks').select('status'),
      supabase.from('invoices').select('status, total_amount, due_date')
    ]);

    if (projectsRes.error) throw projectsRes.error;
    if (tasksRes.error) throw tasksRes.error;
    if (invoicesRes.error) throw invoicesRes.error;

    return {
      projects: projectsRes.data ?? [],
      tasks: tasksRes.data ?? [],
      invoices: invoicesRes.data ?? []
    };
  },

  /**
   * Fetches dashboard data using the `get_dashboard_stats` RPC first when available,
   * falling back to 3 parallel minimal-column queries when RPC is unavailable.
   * @returns {Promise<
   *   | { source: 'rpc', stats: Record<string, unknown> }
   *   | { source: 'rows', projects: Array<{ status: string }>, tasks: Array<{ status: string }>, invoices: Array<{ status: string, total_amount: number|string, due_date: string|null }> }
   * >}
   */
  async fetchDashboardData() {
    const rpcStats = await this.getStatsViaRpc();
    if (rpcStats) {
      return {
        source: 'rpc',
        stats: rpcStats
      };
    }

    const rows = await this.getRawDashboardRows();
    return {
      source: 'rows',
      ...rows
    };
  }
};
