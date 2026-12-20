import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { ROLES } from '../constants/roles.js';
import { INVOICE_STATUSES, INVOICE_STATUS_TRANSITIONS } from '../constants/statuses.js';
import { invoicesRepository } from '../repositories/invoices.repository.js';
import { usersRepository } from '../repositories/users.repository.js';
import { ApiError } from '../utils/ApiError.js';
import { calculateInvoiceTotals } from '../utils/money.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';

const MAX_INVOICE_NUMBER_RETRIES = 5;

function getTodayUtcDateString() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Ensures any stale `sent` invoice with `due_date < todayUtc` is reflected as `overdue`
 * in returned payloads. Never alters `paid` or `draft` invoices.
 */
function normalizeOverdueStatus(invoice, todayUtc) {
  if (!invoice) return invoice;
  if (invoice.status === INVOICE_STATUSES.SENT && invoice.due_date < todayUtc) {
    return {
      ...invoice,
      status: INVOICE_STATUSES.OVERDUE
    };
  }
  return invoice;
}

function parseInvoiceSequence(invoiceNumber, year) {
  const match = new RegExp(`^INV-${year}-(\\d+)$`).exec(String(invoiceNumber || ''));
  return match ? Number.parseInt(match[1], 10) : 0;
}

function formatInvoiceNumber(year, sequence) {
  return `INV-${year}-${String(sequence).padStart(4, '0')}`;
}

/**
 * Validates that `client_id` exists in `users`, and if `project_id` is provided,
 * verifies that the project exists AND belongs to `client_id`.
 */
async function validateClientAndProject(clientId, projectId) {
  const client = await usersRepository.findSafeUserById(clientId);
  if (!client) {
    throw ApiError.notFound('Client not found', 'CLIENT_NOT_FOUND');
  }

  if (projectId !== undefined && projectId !== null) {
    const project = await invoicesRepository.findProjectSummaryById(projectId);
    if (!project) {
      throw ApiError.notFound('Project not found', 'PROJECT_NOT_FOUND');
    }
    if (project.client_id !== clientId) {
      throw ApiError.badRequest(
        'Project does not belong to the specified client',
        null,
        'PROJECT_CLIENT_MISMATCH'
      );
    }
  }
}

function assertValidDateRange(issueDate, dueDate) {
  if (dueDate < issueDate) {
    throw ApiError.badRequest(
      'Due date cannot be earlier than issue date',
      null,
      'INVALID_DATE_RANGE'
    );
  }
}

function assertValidStatusTransition(currentStatus, nextStatus) {
  const allowedTargets = INVOICE_STATUS_TRANSITIONS[currentStatus] || [];
  if (!allowedTargets.includes(nextStatus)) {
    throw ApiError.badRequest(
      `Invalid invoice status transition from '${currentStatus}' to '${nextStatus}'`,
      null,
      'INVALID_STATUS_TRANSITION'
    );
  }
}

/**
 * Resolves the effective tax rate for server-side financial calculations.
 * Defaults to `env.TAX_RATE` (configured via `TAX_RATE` environment variable),
 * and may only be overridden by an explicit, Zod-validated `tax_rate` (0..1)
 * supplied by an admin on create/update.
 */
function resolveTaxRate(explicitTaxRate) {
  return explicitTaxRate !== undefined ? explicitTaxRate : env.TAX_RATE;
}

export const invoicesService = {
  /**
   * Lists invoices with automatic overdue synchronization and RBAC scoping.
   * Admin sees all (with optional `clientId` and `projectId` filters).
   * Client sees ONLY invoices where `client_id === user.id`.
   */
  async listInvoices(query, user) {
    const todayUtc = getTodayUtcDateString();
    const isAdmin = user.role === ROLES.ADMIN;
    const scopedClientId = isAdmin ? query.clientId : user.id;

    await invoicesRepository.syncOverdueInvoices(
      todayUtc,
      isAdmin ? {} : { clientId: user.id }
    );

    const { page, limit, from, to } = parsePagination(query);

    const { invoices, total } = await invoicesRepository.findAll({
      from,
      to,
      search: query.search,
      status: query.status,
      clientId: scopedClientId,
      projectId: query.projectId,
      sortBy: query.sortBy || 'created_at',
      sortOrder: query.sortOrder || 'desc'
    });

    const normalizedInvoices = invoices.map((inv) => normalizeOverdueStatus(inv, todayUtc));
    const meta = buildPaginationMeta(page, limit, total);

    return { invoices: normalizedInvoices, meta };
  },

  /**
   * Retrieves a single invoice with its `invoice_items`.
   * Enforces ownership (`403` if client does not own the invoice) and syncs overdue status.
   */
  async getInvoiceById(id, user) {
    const invoice = await invoicesRepository.findByIdWithItems(id);
    if (!invoice) {
      throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    }

    if (user.role !== ROLES.ADMIN && invoice.client_id !== user.id) {
      throw ApiError.forbidden(
        'You do not have permission to access this invoice',
        'FORBIDDEN'
      );
    }

    const todayUtc = getTodayUtcDateString();
    if (invoice.status === INVOICE_STATUSES.SENT && invoice.due_date < todayUtc) {
      await invoicesRepository.syncOverdueInvoices(todayUtc, { invoiceId: invoice.id });
      return normalizeOverdueStatus(invoice, todayUtc);
    }

    return invoice;
  },

  /**
   * Creates a new invoice with line items.
   * All monetary totals (`line_total`, `subtotal`, `tax_amount`, `total_amount`)
   * and `invoice_number` are computed strictly server-side.
   */
  async createInvoice(payload) {
    const issueDate = payload.issue_date || getTodayUtcDateString();
    assertValidDateRange(issueDate, payload.due_date);

    await validateClientAndProject(payload.client_id, payload.project_id);

    // Tax rate defaults to env.TAX_RATE unless explicitly overridden by admin (0..1).
    const taxRate = resolveTaxRate(payload.tax_rate);
    const calculated = calculateInvoiceTotals(payload.items, taxRate);

    const year = new Date().getUTCFullYear();
    const prefix = `INV-${year}-`;
    const recentNumbers = await invoicesRepository.findRecentInvoiceNumbersByPrefix(prefix);
    const maxSeq = recentNumbers.reduce(
      (max, num) => Math.max(max, parseInvoiceSequence(num, year)),
      0
    );

    let createdInvoice = null;
    for (let attempt = 0; attempt < MAX_INVOICE_NUMBER_RETRIES; attempt += 1) {
      const candidateSeq =
        attempt < 2
          ? maxSeq + 1 + attempt
          : maxSeq + 1 + attempt + crypto.randomInt(10, 999);
      const invoiceNumber = formatInvoiceNumber(year, candidateSeq);

      try {
        createdInvoice = await invoicesRepository.createInvoice({
          invoice_number: invoiceNumber,
          client_id: payload.client_id,
          project_id: payload.project_id ?? null,
          status: payload.status || INVOICE_STATUSES.DRAFT,
          issue_date: issueDate,
          due_date: payload.due_date,
          subtotal: calculated.subtotal,
          tax_amount: calculated.tax_amount,
          total_amount: calculated.total_amount
        });
        break;
      } catch (err) {
        if (err?.code === '23505' && attempt < MAX_INVOICE_NUMBER_RETRIES - 1) {
          continue;
        }
        throw err;
      }
    }

    let insertedItems;
    try {
      insertedItems = await invoicesRepository.insertItems(createdInvoice.id, calculated.items);
    } catch (err) {
      // Roll back created invoice row if persisting invoice_items fails.
      try {
        await invoicesRepository.deleteById(createdInvoice.id);
      } catch {
        // Best-effort cleanup; surface the original insertion error.
      }
      throw err;
    }

    return {
      ...createdInvoice,
      invoice_items: insertedItems
    };
  },

  /**
   * Updates an invoice and optionally replaces its line items.
   * Rejects modifications to `paid` invoices with 409 Conflict.
   * Recalculates totals server-side whenever `items` or `tax_rate` is provided.
   */
  async updateInvoice(id, payload) {
    const existing = await invoicesRepository.findById(id);
    if (!existing) {
      throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    }

    if (existing.status === INVOICE_STATUSES.PAID) {
      throw ApiError.conflict(
        'Paid invoices cannot be modified',
        'INVOICE_PAID_IMMUTABLE'
      );
    }

    if (payload.status !== undefined && payload.status !== existing.status) {
      assertValidStatusTransition(existing.status, payload.status);
    }

    const effectiveIssueDate = payload.issue_date ?? existing.issue_date;
    const effectiveDueDate = payload.due_date ?? existing.due_date;
    assertValidDateRange(effectiveIssueDate, effectiveDueDate);

    const effectiveClientId = payload.client_id ?? existing.client_id;
    const effectiveProjectId =
      payload.project_id !== undefined ? payload.project_id : existing.project_id;

    if (payload.client_id !== undefined || payload.project_id !== undefined) {
      await validateClientAndProject(effectiveClientId, effectiveProjectId);
    }

    const shouldRecalculate =
      payload.items !== undefined || payload.tax_rate !== undefined;

    const invoiceUpdates = {};
    if (payload.client_id !== undefined) invoiceUpdates.client_id = payload.client_id;
    if (payload.project_id !== undefined) invoiceUpdates.project_id = payload.project_id;
    if (payload.issue_date !== undefined) invoiceUpdates.issue_date = payload.issue_date;
    if (payload.due_date !== undefined) invoiceUpdates.due_date = payload.due_date;
    if (payload.status !== undefined) invoiceUpdates.status = payload.status;

    let calculated = null;
    let previousItems = null;

    if (shouldRecalculate) {
      previousItems = await invoicesRepository.findItemsByInvoiceId(id);
      const sourceItems = payload.items !== undefined ? payload.items : previousItems;
      if (!sourceItems || sourceItems.length === 0) {
        throw ApiError.badRequest(
          'Invoice must contain at least one item to recalculate totals',
          null,
          'NO_INVOICE_ITEMS'
        );
      }

      // Tax rate defaults to env.TAX_RATE unless explicitly overridden by admin (0..1).
      const taxRate = resolveTaxRate(payload.tax_rate);
      calculated = calculateInvoiceTotals(sourceItems, taxRate);

      invoiceUpdates.subtotal = calculated.subtotal;
      invoiceUpdates.tax_amount = calculated.tax_amount;
      invoiceUpdates.total_amount = calculated.total_amount;
    }

    const updatedInvoice = await invoicesRepository.updateInvoice(id, invoiceUpdates);

    let items;
    if (payload.items !== undefined && calculated) {
      await invoicesRepository.deleteItemsByInvoiceId(id);
      try {
        items = await invoicesRepository.insertItems(id, calculated.items);
      } catch (err) {
        // Attempt to restore previous items if inserting replacement items fails.
        if (previousItems && previousItems.length > 0) {
          try {
            await invoicesRepository.insertItems(id, previousItems);
          } catch {
            // Best-effort rollback; surface original error.
          }
        }
        throw err;
      }
    } else {
      items = previousItems ?? (await invoicesRepository.findItemsByInvoiceId(id));
    }

    return {
      ...updatedInvoice,
      invoice_items: items
    };
  },

  /**
   * Deletes an invoice and its items ONLY if the invoice is not `paid`.
   */
  async deleteInvoice(id) {
    const existing = await invoicesRepository.findById(id);
    if (!existing) {
      throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    }

    if (existing.status === INVOICE_STATUSES.PAID) {
      throw ApiError.conflict(
        'Paid invoices cannot be deleted',
        'INVOICE_PAID_CANNOT_DELETE'
      );
    }

    await invoicesRepository.deleteItemsByInvoiceId(id);
    await invoicesRepository.deleteById(id);

    return { id: existing.id };
  },

  /**
   * Updates an invoice's status after validating against `INVOICE_STATUS_TRANSITIONS`.
   */
  async updateInvoiceStatus(id, nextStatus) {
    const existing = await invoicesRepository.findById(id);
    if (!existing) {
      throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    }

    assertValidStatusTransition(existing.status, nextStatus);

    const updatedInvoice = await invoicesRepository.updateStatus(id, nextStatus);
    const items = await invoicesRepository.findItemsByInvoiceId(id);

    return {
      ...updatedInvoice,
      invoice_items: items
    };
  }
};
