import { z } from 'zod';

export const registerSchema = {
  body: z
    .object({
      full_name: z
        .string({ required_error: 'Full name is required' })
        .trim()
        .min(2, 'Full name must be at least 2 characters')
        .max(150, 'Full name must not exceed 150 characters'),
      email: z
        .string({ required_error: 'Email is required' })
        .trim()
        .toLowerCase()
        .email('Must be a valid email address')
        .max(255, 'Email must not exceed 255 characters'),
      password: z
        .string({ required_error: 'Password is required' })
        .min(8, 'Password must be at least 8 characters')
        .max(128, 'Password must not exceed 128 characters')
        .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
        .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
        .regex(/[0-9]/, 'Password must contain at least one number'),
      role: z.unknown().optional()
    })
    .strict()
};

export const loginSchema = {
  body: z
    .object({
      email: z
        .string({ required_error: 'Email is required' })
        .trim()
        .toLowerCase()
        .email('Must be a valid email address'),
      password: z
        .string({ required_error: 'Password is required' })
        .min(1, 'Password is required')
    })
    .strict()
};
