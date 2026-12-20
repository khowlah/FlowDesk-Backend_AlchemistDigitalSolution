import { z } from 'zod';
import { ALL_INVOICE_STATUSES } from '../constants/statuses.js';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates that a string is a valid calendar date in YYYY-MM-DD format.
 * @param {string} value
 * @returns {boolean}
 */
function isValidIsoDate(value) {
  if (!DATE_REGEX.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const dateStringSchema = z
  .string({ required_error: 'Date is required', invalid_type_error: 'Date must be a string' })
  .trim()
  .refine(isValidIsoDate, { message: 'Date must be a valid YYYY-MM-DD calendar date' });

const finiteNumber = (fieldLabel, configure = (schema) => schema) =>
  z.preprocess(
    (val) => {
      if (typeof val === 'string' && val.trim() !== '') {
        return Number(val);
      }
      return val;
    },
    configure(
      z
        .number({
          required_error: `${fieldLabel} is required`,
          invalid_type_error: `${fieldLabel} must be a valid number`
        })
        .finite(`${fieldLabel} must be a finite number`)
    )
  );

/**
 * Line item schema.
 * `.strict()` rejects client-supplied `line_total` or unexpected fields.
 */
const invoiceItemSchema = z
  .object({
    description: z
      .string({ required_error: 'Item description is required' })
      .trim()
      .min(1, 'Item description cannot be empty')
      .max(500, 'Item description must not exceed 500 characters'),
    quantity: finiteNumber('Quantity', (s) =>
      s
        .gt(0, 'Quantity must be greater than 0')
        .max(1000000, 'Quantity exceeds maximum allowed value')
    ),
    unit_price: finiteNumber('Unit price', (s) =>
      s
        .min(0, 'Unit price cannot be negative')
        .max(100000000, 'Unit price exceeds maximum allowed value')
    )
  })
  .strict();

const invoiceIdParams = z
  .object({
    id: z.string().uuid('Invalid invoice ID format')
  })
  .strict();

export const listInvoicesSchema = {
  query: z.object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(100).optional(),
    status: z.enum(ALL_INVOICE_STATUSES).optional(),
    clientId: z.string().uuid('Invalid clientId format').optional(),
    projectId: z.string().uuid('Invalid projectId format').optional(),
    sortBy: z
      .enum(['created_at', 'issue_date', 'due_date', 'total_amount', 'invoice_number', 'status'])
      .default('created_at'),
    sortOrder: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.enum(['asc', 'desc']))
      .default('desc')
  })
};

export const getInvoiceByIdSchema = {
  params: invoiceIdParams
};

export const deleteInvoiceSchema = {
  params: invoiceIdParams
};

/**
 * Create invoice schema.
 * Uses `.strict()` so client-computed totals (`subtotal`, `tax_amount`,
 * `total_amount`, `line_total`) and `invoice_number` are rejected with 400.
 */
export const createInvoiceSchema = {
  body: z
    .object({
      client_id: z
        .string({ required_error: 'Client ID is required' })
        .uuid('Invalid client_id format'),
      project_id: z.string().uuid('Invalid project_id format').nullable().optional(),
      issue_date: dateStringSchema.optional(),
      due_date: dateStringSchema,
      status: z.enum(ALL_INVOICE_STATUSES).optional(),
      tax_rate: finiteNumber('Tax rate', (s) =>
        s.min(0, 'Tax rate must be at least 0').max(1, 'Tax rate must not exceed 1')
      ).optional(),
      items: z
        .array(invoiceItemSchema, { required_error: 'Invoice items are required' })
        .min(1, 'Invoice must contain at least one item')
        .max(200, 'Invoice cannot exceed 200 line items')
    })
    .strict()
    .refine(
      (data) => {
        if (!data.issue_date) return true;
        return data.due_date >= data.issue_date;
      },
      {
        message: 'due_date must be greater than or equal to issue_date',
        path: ['due_date']
      }
    )
};

/**
 * Update invoice schema.
 * Uses `.strict()` so client-computed totals and `invoice_number` are rejected with 400.
 */
export const updateInvoiceSchema = {
  params: invoiceIdParams,
  body: z
    .object({
      client_id: z.string().uuid('Invalid client_id format').optional(),
      project_id: z.string().uuid('Invalid project_id format').nullable().optional(),
      issue_date: dateStringSchema.optional(),
      due_date: dateStringSchema.optional(),
      status: z.enum(ALL_INVOICE_STATUSES).optional(),
      tax_rate: finiteNumber('Tax rate', (s) =>
        s.min(0, 'Tax rate must be at least 0').max(1, 'Tax rate must not exceed 1')
      ).optional(),
      items: z
        .array(invoiceItemSchema)
        .min(1, 'Invoice must contain at least one item')
        .max(200, 'Invoice cannot exceed 200 line items')
        .optional()
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update'
    })
    .refine(
      (data) => {
        if (!data.issue_date || !data.due_date) return true;
        return data.due_date >= data.issue_date;
      },
      {
        message: 'due_date must be greater than or equal to issue_date',
        path: ['due_date']
      }
    )
};

export const updateInvoiceStatusSchema = {
  params: invoiceIdParams,
  body: z
    .object({
      status: z.enum(ALL_INVOICE_STATUSES, {
        required_error: 'Status is required',
        invalid_type_error: `Status must be one of: ${ALL_INVOICE_STATUSES.join(', ')}`
      })
    })
    .strict()
};
