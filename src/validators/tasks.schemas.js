import { z } from 'zod';
import {
  ALL_TASK_PRIORITIES,
  ALL_TASK_STATUSES,
  TASK_PRIORITIES,
  TASK_STATUSES
} from '../constants/statuses.js';

const TASK_SORT_FIELDS = [
  'created_at',
  'updated_at',
  'due_date',
  'priority',
  'status',
  'title'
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

export const taskIdParamSchema = {
  params: z.object({
    id: z.string().uuid('Task ID must be a valid UUID')
  })
};

export const listProjectTasksSchema = {
  params: z.object({
    id: z.string().uuid('Project ID must be a valid UUID')
  }),
  query: z.object({
    page: z.coerce.number().int().min(1, 'page must be at least 1').optional(),
    limit: z.coerce.number().int().min(1, 'limit must be at least 1').max(100, 'limit must not exceed 100').optional(),
    search: z.string().trim().max(200, 'search must not exceed 200 characters').optional(),
    status: z.enum(ALL_TASK_STATUSES).optional(),
    priority: z.enum(ALL_TASK_PRIORITIES).optional(),
    assigneeId: z.string().uuid('assigneeId must be a valid UUID').optional(),
    sortBy: z.enum(TASK_SORT_FIELDS).optional().default('created_at'),
    sortOrder: z.enum(['asc', 'desc']).optional().default('desc')
  })
};

export const createTaskSchema = {
  params: z.object({
    id: z.string().uuid('Project ID must be a valid UUID')
  }),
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
      status: z.enum(ALL_TASK_STATUSES).optional().default(TASK_STATUSES.TODO),
      priority: z.enum(ALL_TASK_PRIORITIES).optional().default(TASK_PRIORITIES.MEDIUM),
      assignee_id: z.string().uuid('assignee_id must be a valid UUID').nullable().optional(),
      due_date: dateStringSchema.nullable().optional()
    })
    .strict()
};

export const updateTaskSchema = {
  params: taskIdParamSchema.params,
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
      status: z.enum(ALL_TASK_STATUSES).optional(),
      priority: z.enum(ALL_TASK_PRIORITIES).optional(),
      assignee_id: z.string().uuid('assignee_id must be a valid UUID').nullable().optional(),
      due_date: dateStringSchema.nullable().optional()
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update'
    })
};

export const updateTaskStatusSchema = {
  params: taskIdParamSchema.params,
  body: z
    .object({
      status: z.enum(ALL_TASK_STATUSES, { required_error: 'Status is required' })
    })
    .strict()
};

export const listTaskCommentsSchema = {
  params: taskIdParamSchema.params,
  query: z.object({
    page: z.coerce.number().int().min(1, 'page must be at least 1').optional(),
    limit: z.coerce.number().int().min(1, 'limit must be at least 1').max(100, 'limit must not exceed 100').optional()
  })
};

export const createTaskCommentSchema = {
  params: taskIdParamSchema.params,
  body: z
    .object({
      content: z
        .string({ required_error: 'Comment content is required' })
        .trim()
        .min(1, 'Comment content cannot be empty')
        .max(5000, 'Comment content must not exceed 5000 characters')
    })
    .strict()
};
