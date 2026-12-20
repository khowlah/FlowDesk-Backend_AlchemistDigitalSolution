import {
  INVOICE_STATUSES,
  PROJECT_STATUSES,
  TASK_STATUSES
} from '../constants/statuses.js';
import { dashboardRepository } from '../repositories/dashboard.repository.js';
import { centsToNumber, toCents } from '../utils/money.js';

/**
 * Returns today's UTC date formatted as `YYYY-MM-DD`.
 * @returns {string}
 */
function getTodayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Extracts a `YYYY-MM-DD` date string from a DB date string or Date instance.
 * @param {string|Date|null|undefined} value
 * @returns {string|null}
 */
function toDateString(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const str = String(value).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

/**
 * Resolves an invoice's effective status for reporting.
 * Invoices with stored status `sent` whose `due_date < today` are treated as
 * effectively `overdue`. Paid and draft invoices retain their stored status.
 * @param {{ status: string, due_date?: string|Date|null }} invoice
 * @param {string} today - UTC `YYYY-MM-DD` reference date.
 * @returns {string}
 */
export function getEffectiveInvoiceStatus(invoice, today = getTodayIsoDate()) {
  if (invoice.status === INVOICE_STATUSES.PAID) {
    return INVOICE_STATUSES.PAID;
  }
  if (invoice.status === INVOICE_STATUSES.OVERDUE) {
    return INVOICE_STATUSES.OVERDUE;
  }
  if (invoice.status === INVOICE_STATUSES.SENT) {
    const dueDate = toDateString(invoice.due_date);
    if (dueDate && dueDate < today) {
      return INVOICE_STATUSES.OVERDUE;
    }
    return INVOICE_STATUSES.SENT;
  }
  return invoice.status;
}

/**
 * Normalizes a pre-aggregated RPC stats payload to ensure integer counts and
 * decimal-safe monetary totals.
 * @param {Record<string, unknown>} rawStats
 */
function normalizeRpcStats(rawStats) {
  return {
    total_projects: Number(rawStats.total_projects ?? 0),
    active_projects: Number(rawStats.active_projects ?? 0),
    completed_projects: Number(rawStats.completed_projects ?? 0),
    pending_tasks: Number(rawStats.pending_tasks ?? 0),
    tasks_in_progress: Number(rawStats.tasks_in_progress ?? 0),
    tasks_awaiting_review: Number(rawStats.tasks_awaiting_review ?? 0),
    overdue_invoices: Number(rawStats.overdue_invoices ?? 0),
    paid_invoices: Number(rawStats.paid_invoices ?? 0),
    unpaid_invoices: Number(rawStats.unpaid_invoices ?? 0),
    total_paid_revenue: centsToNumber(toCents(rawStats.total_paid_revenue ?? 0)),
    total_unpaid_revenue: centsToNumber(toCents(rawStats.total_unpaid_revenue ?? 0))
  };
}

/**
 * Aggregates project, task, and invoice metrics from minimal-column rows.
 *
 * Financial reporting rule:
 * `draft` invoices are intentionally excluded from `unpaid_invoices` and
 * `total_unpaid_revenue` because drafts have not yet been issued/billed to clients,
 * whereas `sent` and `overdue` invoices represent billed unpaid receivables.
 *
 * @param {{
 *   projects: Array<{ status: string }>,
 *   tasks: Array<{ status: string }>,
 *   invoices: Array<{ status: string, total_amount: number|string, due_date?: string|Date|null }>
 * }} rows
 * @param {string} [today]
 */
export function aggregateDashboardStats({ projects, tasks, invoices }, today = getTodayIsoDate()) {
  let activeProjects = 0;
  let completedProjects = 0;

  for (const project of projects) {
    if (project.status === PROJECT_STATUSES.ACTIVE) {
      activeProjects += 1;
    } else if (project.status === PROJECT_STATUSES.COMPLETED) {
      completedProjects += 1;
    }
  }

  let pendingTasks = 0;
  let tasksInProgress = 0;
  let tasksAwaitingReview = 0;

  for (const task of tasks) {
    if (task.status === TASK_STATUSES.TODO) {
      pendingTasks += 1;
    } else if (task.status === TASK_STATUSES.IN_PROGRESS) {
      tasksInProgress += 1;
    } else if (task.status === TASK_STATUSES.IN_REVIEW) {
      tasksAwaitingReview += 1;
    }
  }

  let overdueInvoices = 0;
  let paidInvoices = 0;
  let unpaidInvoices = 0;
  let paidRevenueCents = 0;
  let unpaidRevenueCents = 0;

  for (const invoice of invoices) {
    const effectiveStatus = getEffectiveInvoiceStatus(invoice, today);
    const amountCents = toCents(invoice.total_amount ?? 0);

    if (effectiveStatus === INVOICE_STATUSES.PAID) {
      paidInvoices += 1;
      paidRevenueCents += amountCents;
    } else if (effectiveStatus === INVOICE_STATUSES.OVERDUE) {
      overdueInvoices += 1;
      unpaidInvoices += 1;
      unpaidRevenueCents += amountCents;
    } else if (effectiveStatus === INVOICE_STATUSES.SENT) {
      unpaidInvoices += 1;
      unpaidRevenueCents += amountCents;
    }
    // `draft` invoices are excluded from unpaid_invoices and total_unpaid_revenue
    // because drafts have not yet been issued/billed to clients.
  }

  return {
    total_projects: projects.length,
    active_projects: activeProjects,
    completed_projects: completedProjects,
    pending_tasks: pendingTasks,
    tasks_in_progress: tasksInProgress,
    tasks_awaiting_review: tasksAwaitingReview,
    overdue_invoices: overdueInvoices,
    paid_invoices: paidInvoices,
    unpaid_invoices: unpaidInvoices,
    total_paid_revenue: centsToNumber(paidRevenueCents),
    total_unpaid_revenue: centsToNumber(unpaidRevenueCents)
  };
}

export const dashboardService = {
  /**
   * Computes admin dashboard statistics across projects, tasks, and invoices.
   *
   * Note on `draft` invoices:
   * `draft` invoices are excluded from `unpaid_invoices` and `total_unpaid_revenue`
   * because drafts have not yet been issued/billed to clients, whereas `sent` and
   * `overdue` represent billed unpaid receivables.
   *
   * @param {{ today?: string }} [options]
   */
  async getStats({ today = getTodayIsoDate() } = {}) {
    const result = await dashboardRepository.fetchDashboardData();

    if (result.source === 'rpc') {
      return normalizeRpcStats(result.stats);
    }

    return aggregateDashboardStats(
      {
        projects: result.projects,
        tasks: result.tasks,
        invoices: result.invoices
      },
      today
    );
  }
};
