import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ROLES } from '../constants/roles.js';
import { usersRepository } from '../repositories/users.repository.js';
import { ApiError } from '../utils/ApiError.js';

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role
    },
    env.JWT_SECRET,
    {
      expiresIn: env.JWT_EXPIRES_IN
    }
  );
}

function sanitizeUser(user) {
  if (!user) return null;
  const { password_hash: _removed, ...safeUser } = user;
  return safeUser;
}

export const authService = {
  /**
   * Registers a new public user. Public registration ALWAYS assigns the `client` role
   * and rejects explicit attempts to register with privileged roles.
   */
  async register(payload) {
    if (payload.role !== undefined) {
      throw ApiError.forbidden(
        'Public registration cannot specify user roles. All public accounts are created as clients.',
        'ROLE_ESCALATION_FORBIDDEN'
      );
    }

    const normalizedEmail = payload.email.trim().toLowerCase();
    const existing = await usersRepository.findByEmailWithPassword(normalizedEmail);
    if (existing) {
      throw ApiError.conflict('An account with this email already exists', 'EMAIL_ALREADY_EXISTS');
    }

    const passwordHash = await bcrypt.hash(payload.password, env.BCRYPT_SALT_ROUNDS);

    const createdUser = await usersRepository.create({
      full_name: payload.full_name,
      email: normalizedEmail,
      password_hash: passwordHash,
      role: ROLES.CLIENT
    });

    const user = sanitizeUser(createdUser);
    const token = signToken(user);

    return { user, token };
  },

  /**
   * Authenticates an existing user with email and password.
   */
  async login({ email, password }) {
    const normalizedEmail = email.trim().toLowerCase();
    const userWithPassword = await usersRepository.findByEmailWithPassword(normalizedEmail);

    if (!userWithPassword) {
      throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const isPasswordValid = await bcrypt.compare(password, userWithPassword.password_hash);
    if (!isPasswordValid) {
      throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const user = sanitizeUser(userWithPassword);
    const token = signToken(user);

    return { user, token };
  },

  /**
   * Returns the authenticated user's profile.
   */
  async getProfile(userId) {
    const user = await usersRepository.findSafeUserById(userId);
    if (!user) {
      throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    }
    return sanitizeUser(user);
  }
};
