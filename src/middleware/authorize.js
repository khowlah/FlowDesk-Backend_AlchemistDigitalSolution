import { ApiError } from '../utils/ApiError.js';

/**
 * Role-based authorization middleware factory.
 * Must be placed after `authenticate`.
 * @param {...string} allowedRoles
 */
export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(ApiError.unauthorized('Authentication required', 'UNAUTHORIZED'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        ApiError.forbidden(
          `Access denied. Required role: ${allowedRoles.join(' or ')}`,
          'INSUFFICIENT_ROLE'
        )
      );
    }

    return next();
  };
}
