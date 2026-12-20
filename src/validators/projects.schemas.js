import { z } from 'zod';
import { ALL_PROJECT_STATUSES, PROJECT_STATUSES } from '../constants/statuses.js';

const PROJECT_SORT_FIELDS = [
  'created_at',
  'updated_at',
  'due_date',
  'title',
  'progress_percentage',
  'status'
];

const dateStringSchema = z.union(
  [
    z.string().date('Must be a valid date (YYYY-MM-DD)'),
    z.string().datetime({ offset: true, message: 'Must be a valid ISO 8601 datetime' })
  ],
  {
    errorMap: () => ({ message: 'Must be a valid date (YYYY-MM-DD or ISO 8601 datetime)' })
  }
);

function validateDateOrder(data, ctx) {
  if (data.start_date && data.due_date) {
    const start = new Date(data.start_date);
    const due = new Date(data.due_date);
    if (due < start) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['due_date'],
        message: 'due_date must be greater than or equal to start_date'
      });
    }
  }
}

export const projectIdParamSchema = {
  params: z.object({
    id: z.string().uuid('Project ID must be a valid UUID')
  })
};

export const listProjectsSchema = {
  query: z.object({
    page: z.coerce.number().int().min(1, 'page must be at least 1').optional(),
    limit: z.coerce.number().int().min(1, 'limit must be at least 1').max(100, 'limit must not exceed 100').optional(),
    search: z.string().trim().max(200, 'search must not exceed 200 characters').optional(),
    status: z.enum(ALL_PROJECT_STATUSES).optional(),
    clientId: z.string().uuid('clientId must be a valid UUID').optional(),
    sortBy: z.enum(PROJECT_SORT_FIELDS).optional().default('created_at'),
    sortOrder: z.enum(['asc', 'desc']).optional().default('desc')
  })
};

export const createProjectSchema = {
  body: z
    .object({
      title: z
        .string({ required_error: 'Title is required' })
        .trim()
        .min(2, 'Title must be at least 2 characters')
        .max(200, 'Title must not exceed 200 characters'),
      description: z
        .string()
        .trim()
        .max(5000, 'Description must not exceed 5000 characters')
        .nullable()
        .optional(),
      client_id: z
        .string({ required_error: 'client_id is required' })
        .uuid('client_id must be a valid UUID'),
      status: z.enum(ALL_PROJECT_STATUSES).optional().default(PROJECT_STATUSES.PLANNING),
      start_date: dateStringSchema.nullable().optional(),
      due_date: dateStringSchema.nullable().optional()
    })
    .strict()
    .superRefine(validateDateOrder)
};

export const updateProjectSchema = {
  params: projectIdParamSchema.params,
  body: z
    .object({
      title: z
        .string()
        .trim()
        .min(2, 'Title must be at least 2 characters')
        .max(200, 'Title must not exceed 200 characters')
        .optional(),
      description: z
        .string()
        .trim()
        .max(5000, 'Description must not exceed 5000 characters')
        .nullable()
        .optional(),
      client_id: z.string().uuid('client_id must be a valid UUID').optional(),
      status: z.enum(ALL_PROJECT_STATUSES).optional(),
      start_date: dateStringSchema.nullable().optional(),
      due_date: dateStringSchema.nullable().optional()
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update'
    })
    .superRefine(validateDateOrder)
};
