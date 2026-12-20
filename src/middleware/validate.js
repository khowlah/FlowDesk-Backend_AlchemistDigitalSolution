import { ApiError } from '../utils/ApiError.js';

/**
 * Validates request body, params, and/or query against Zod schemas.
 * @param {{ body?: import('zod').ZodTypeAny, params?: import('zod').ZodTypeAny, query?: import('zod').ZodTypeAny }} schemas
 */
export function validate(schemas) {
  return (req, _res, next) => {
    try {
      const validationErrors = [];

      if (schemas.params) {
        const result = schemas.params.safeParse(req.params);
        if (!result.success) {
          validationErrors.push(...formatIssues('params', result.error.issues));
        } else {
          req.params = result.data;
        }
      }

      if (schemas.query) {
        const result = schemas.query.safeParse(req.query);
        if (!result.success) {
          validationErrors.push(...formatIssues('query', result.error.issues));
        } else {
          req.query = result.data;
        }
      }

      if (schemas.body) {
        const result = schemas.body.safeParse(req.body);
        if (!result.success) {
          validationErrors.push(...formatIssues('body', result.error.issues));
        } else {
          req.body = result.data;
        }
      }

      if (validationErrors.length > 0) {
        return next(ApiError.badRequest('Validation failed', validationErrors, 'VALIDATION_ERROR'));
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

function formatIssues(location, issues) {
  return issues.map((issue) => ({
    location,
    field: issue.path.join('.') || location,
    message: issue.message
  }));
}
