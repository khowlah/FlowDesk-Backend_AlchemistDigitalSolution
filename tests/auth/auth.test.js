import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';

import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { resetSupabaseClient, setSupabaseClient } from '../../src/config/supabase.js';
import { ROLES } from '../../src/constants/roles.js';
import { createMockSupabase } from '../helpers/mockSupabase.js';

describe('Auth API (/api/auth)', () => {
  let mockDb;

  beforeEach(() => {
    mockDb = createMockSupabase();
    setSupabaseClient(mockDb);
  });

  afterEach(() => {
    resetSupabaseClient();
  });

  describe('POST /api/auth/register', () => {
    it('registers a new public user as client, hashes password with bcrypt, and omits password_hash', async () => {
      const res = await request(app).post('/api/auth/register').send({
        full_name: 'Alice Client',
        email: 'Alice@Example.com',
        password: 'Password123'
      });

      assert.equal(res.status, 201);
      assert.equal(res.body.success, true);
      assert.ok(res.body.data.token);
      assert.equal(res.body.data.user.email, 'alice@example.com');
      assert.equal(res.body.data.user.full_name, 'Alice Client');
      assert.equal(res.body.data.user.role, ROLES.CLIENT);
      assert.equal('password_hash' in res.body.data.user, false);

      assert.equal(mockDb.tables.users.length, 1);
      const storedUser = mockDb.tables.users[0];
      assert.notEqual(storedUser.password_hash, 'Password123');
      assert.match(storedUser.password_hash, /^\$2[aby]\$/);
      assert.equal(await bcrypt.compare('Password123', storedUser.password_hash), true);

      const decoded = jwt.verify(res.body.data.token, env.JWT_SECRET);
      assert.equal(decoded.sub, res.body.data.user.id);
      assert.equal(decoded.role, ROLES.CLIENT);
    });

    it('rejects duplicate email registration with 409', async () => {
      await mockDb.seedUser({
        full_name: 'Existing User',
        email: 'alice@example.com',
        password: 'Password123'
      });

      const res = await request(app).post('/api/auth/register').send({
        full_name: 'Duplicate User',
        email: 'ALICE@example.com',
        password: 'Password123'
      });

      assert.equal(res.status, 409);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.code, 'EMAIL_ALREADY_EXISTS');
    });

    it('rejects role escalation when role=admin is supplied in registration body (403)', async () => {
      const res = await request(app).post('/api/auth/register').send({
        full_name: 'Evil Admin',
        email: 'evil@example.com',
        password: 'Password123',
        role: 'admin'
      });

      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.code, 'ROLE_ESCALATION_FORBIDDEN');
      assert.equal(mockDb.tables.users.length, 0);
    });

    it('rejects registration when role=client is explicitly supplied in body (403)', async () => {
      const res = await request(app).post('/api/auth/register').send({
        full_name: 'Explicit Role',
        email: 'client-role@example.com',
        password: 'Password123',
        role: 'client'
      });

      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.code, 'ROLE_ESCALATION_FORBIDDEN');
    });

    it('rejects weak password and invalid email with 400', async () => {
      const weakPasswordRes = await request(app).post('/api/auth/register').send({
        full_name: 'Weak Pass',
        email: 'weak@example.com',
        password: 'short'
      });

      assert.equal(weakPasswordRes.status, 400);
      assert.equal(weakPasswordRes.body.success, false);
      assert.equal(weakPasswordRes.body.error.code, 'VALIDATION_ERROR');

      const invalidEmailRes = await request(app).post('/api/auth/register').send({
        full_name: 'Bad Email',
        email: 'not-an-email',
        password: 'Password123'
      });

      assert.equal(invalidEmailRes.status, 400);
      assert.equal(invalidEmailRes.body.success, false);
      assert.equal(invalidEmailRes.body.error.code, 'VALIDATION_ERROR');
    });
  });

  describe('POST /api/auth/login', () => {
    it('logs in valid user, returns JWT, and never exposes password_hash', async () => {
      await mockDb.seedUser({
        full_name: 'Bob Client',
        email: 'bob@example.com',
        password: 'Password123',
        role: ROLES.CLIENT
      });

      const res = await request(app).post('/api/auth/login').send({
        email: 'BOB@example.com',
        password: 'Password123'
      });

      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok(res.body.data.token);
      assert.equal(res.body.data.user.email, 'bob@example.com');
      assert.equal('password_hash' in res.body.data.user, false);
    });

    it('rejects wrong password and unknown email with 401', async () => {
      await mockDb.seedUser({
        email: 'bob@example.com',
        password: 'Password123'
      });

      const wrongPassRes = await request(app).post('/api/auth/login').send({
        email: 'bob@example.com',
        password: 'WrongPassword123'
      });
      assert.equal(wrongPassRes.status, 401);
      assert.equal(wrongPassRes.body.error.code, 'INVALID_CREDENTIALS');

      const unknownEmailRes = await request(app).post('/api/auth/login').send({
        email: 'unknown@example.com',
        password: 'Password123'
      });
      assert.equal(unknownEmailRes.status, 401);
      assert.equal(unknownEmailRes.body.error.code, 'INVALID_CREDENTIALS');
    });
  });

  describe('GET /api/auth/me', () => {
    it('returns authenticated user profile for valid Bearer token without password_hash', async () => {
      const { user, token } = await mockDb.seedUser({
        full_name: 'Me User',
        email: 'me@example.com',
        role: ROLES.ADMIN
      });

      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.user.id, user.id);
      assert.equal(res.body.data.user.email, 'me@example.com');
      assert.equal(res.body.data.user.role, ROLES.ADMIN);
      assert.equal('password_hash' in res.body.data.user, false);
    });

    it('rejects missing, malformed, invalid, and expired JWT tokens with 401', async () => {
      const missingRes = await request(app).get('/api/auth/me');
      assert.equal(missingRes.status, 401);

      const malformedRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Token abc123');
      assert.equal(malformedRes.status, 401);

      const invalidRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer not.a.valid.jwt');
      assert.equal(invalidRes.status, 401);
      assert.equal(invalidRes.body.error.code, 'INVALID_TOKEN');

      const expiredToken = jwt.sign(
        { sub: '00000000-0000-4000-8000-000000000001', role: ROLES.CLIENT },
        env.JWT_SECRET,
        { expiresIn: -10 }
      );
      const expiredRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`);
      assert.equal(expiredRes.status, 401);
      assert.equal(expiredRes.body.error.code, 'TOKEN_EXPIRED');
    });
  });
});
