import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { usersRepository } from '../repositories/users.repository.js';

/**
 * Verifies Bearer JWT token and attaches the authenticated user to `req.user`.
 */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw ApiError.unauthorized('Missing or invalid Authorization header', 'MISSING_TOKEN');
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    throw ApiError.unauthorized('Authentication token is empty', 'MISSING_TOKEN');
  }

  let decoded;
  try {
    decoded = jwt.verify(token, env.JWT_SECRET);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      throw ApiError.unauthorized('Authentication token has expired', 'TOKEN_EXPIRED');
    }
    throw ApiError.unauthorized('Invalid authentication token', 'INVALID_TOKEN');
  }

  if (!decoded?.sub) {
    throw ApiError.unauthorized('Invalid token payload', 'INVALID_TOKEN');
  }

  const user = await usersRepository.findSafeUserById(decoded.sub);
  if (!user) {
    throw ApiError.unauthorized('User associated with this token no longer exists', 'USER_NOT_FOUND');
  }

  req.user = user;
  next();
});
