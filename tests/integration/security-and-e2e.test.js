import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { app, createApp } from '../../src/app.js';
import { resetSupabaseClient, setSupabaseClient } from '../../src/config/supabase.js';
import { ROLES } from '../../src/constants/roles.js';
import { createMockSupabase } from '../helpers/mockSupabase.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OPENAPI_YAML_PATH = path.resolve(__dirname, '../../docs/openapi.yaml');

describe('FlowDesk End-to-End & Security Integration Tests', () => {
  let mockDb;
  let admin;

  beforeEach(async () => {
    mockDb = createMockSupabase();
    setSupabaseClient(mockDb);

    admin = await mockDb.seedUser({
      full_name: 'FlowDesk Admin',
      email: 'admin@flowdesk.test',
      password: 'AdminPassword123',
      role: ROLES.ADMIN
    });
  });

  afterEach(() => {
    resetSupabaseClient();
  });

  it('executes full end-to-end project, task, comment, invoice, and dashboard lifecycle', async () => {
    // 1. Client registers publicly and logs in
    const registerRes = await request(app).post('/api/auth/register').send({
      full_name: 'Acme Corp',
      email: 'billing@acme.test',
      password: 'ClientPassword123'
    });
    assert.equal(registerRes.status, 201);
    const clientUser = registerRes.body.data.user;
    assert.equal(clientUser.role, ROLES.CLIENT);

    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'billing@acme.test',
      password: 'ClientPassword123'
    });
    assert.equal(loginRes.status, 200);
    const clientToken = loginRes.body.data.token;

    // 2. Admin creates project + 2 tasks for client
    const projectRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Acme Mobile App',
        description: 'iOS and Android launch',
        client_id: clientUser.id,
        status: 'active',
        start_date: '2026-01-01',
        due_date: '2026-06-01'
      });
    assert.equal(projectRes.status, 201);
    const project = projectRes.body.data.project;

    const task1Res = await request(app)
      .post(`/api/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Design Wireframes', priority: 'high' });
    const task2Res = await request(app)
      .post(`/api/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Build API Integration', priority: 'urgent' });
    assert.equal(task1Res.status, 201);
    assert.equal(task2Res.status, 201);
    const task1 = task1Res.body.data.task;
    const task2 = task2Res.body.data.task;

    // 3. Client views project, lists tasks, and posts a comment
    const clientProjectRes = await request(app)
      .get(`/api/projects/${project.id}`)
      .set('Authorization', `Bearer ${clientToken}`);
    assert.equal(clientProjectRes.status, 200);
    assert.equal(clientProjectRes.body.data.project.progress_percentage, 0);

    const clientTasksRes = await request(app)
      .get(`/api/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${clientToken}`);
    assert.equal(clientTasksRes.status, 200);
    assert.equal(clientTasksRes.body.data.tasks.length, 2);

    const commentRes = await request(app)
      .post(`/api/tasks/${task1.id}/comments`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ content: 'Approved wireframes, ready for dev!' });
    assert.equal(commentRes.status, 201);
    assert.equal(commentRes.body.data.comment.author_id, clientUser.id);
    assert.equal('password_hash' in commentRes.body.data.comment.author, false);

    // 4. Admin completes both tasks -> project progress reaches 100%
    await request(app)
      .patch(`/api/tasks/${task1.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'completed' });
    await request(app)
      .patch(`/api/tasks/${task2.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'completed' });

    const progressCheckRes = await request(app)
      .get(`/api/projects/${project.id}`)
      .set('Authorization', `Bearer ${clientToken}`);
    assert.equal(progressCheckRes.status, 200);
    assert.equal(progressCheckRes.body.data.project.progress_percentage, 100);

    await request(app)
      .put(`/api/projects/${project.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'completed' });

    // 5. Admin creates invoice, sends it (past-due becomes overdue on GET), then marks paid
    const invoiceRes = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientUser.id,
        project_id: project.id,
        issue_date: '2020-01-01',
        due_date: '2020-01-31',
        status: 'draft',
        items: [{ description: 'Mobile App Milestone', quantity: 2, unit_price: 500 }]
      });
    assert.equal(invoiceRes.status, 201);
    const invoiceId = invoiceRes.body.data.invoice.id;
    assert.equal(invoiceRes.body.data.invoice.total_amount, 1100);

    const sentRes = await request(app)
      .patch(`/api/invoices/${invoiceId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'sent' });
    assert.equal(sentRes.status, 200);

    // Client checks invoice -> past-due sent auto-transitions to overdue
    const clientInvoiceRes = await request(app)
      .get(`/api/invoices/${invoiceId}`)
      .set('Authorization', `Bearer ${clientToken}`);
    assert.equal(clientInvoiceRes.status, 200);
    assert.equal(clientInvoiceRes.body.data.invoice.status, 'overdue');

    // Dashboard shows 1 overdue/unpaid invoice before payment
    const dashBeforePay = await request(app)
      .get('/api/dashboard/stats')
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(dashBeforePay.status, 200);
    assert.equal(dashBeforePay.body.data.overdue_invoices, 1);
    assert.equal(dashBeforePay.body.data.unpaid_invoices, 1);
    assert.equal(dashBeforePay.body.data.total_unpaid_revenue, 1100);
    assert.equal(dashBeforePay.body.data.total_paid_revenue, 0);

    // Admin marks invoice paid
    const paidRes = await request(app)
      .patch(`/api/invoices/${invoiceId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'paid' });
    assert.equal(paidRes.status, 200);
    assert.equal(paidRes.body.data.invoice.status, 'paid');

    // 6. Dashboard reflects final accurate stats
    const dashFinal = await request(app)
      .get('/api/dashboard/stats')
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(dashFinal.status, 200);
    assert.deepEqual(dashFinal.body.data, {
      total_projects: 1,
      active_projects: 0,
      completed_projects: 1,
      pending_tasks: 0,
      tasks_in_progress: 0,
      tasks_awaiting_review: 0,
      overdue_invoices: 0,
      paid_invoices: 1,
      unpaid_invoices: 0,
      total_paid_revenue: 1100,
      total_unpaid_revenue: 0
    });
  });

  it('safely handles SQL injection and PostgREST filter-injection strings in search params', async () => {
    const client = await mockDb.seedUser({ email: 'safe@flowdesk.test', role: ROLES.CLIENT });
    await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Normal Project',
        description: '100% secure delivery',
        client_id: client.user.id
      });

    const payloads = [
      "'; DROP TABLE users; --",
      "' OR '1'='1",
      'test,id.eq.1',
      '%',
      '\\_'
    ];

    for (const payload of payloads) {
      const projRes = await request(app)
        .get('/api/projects')
        .query({ search: payload })
        .set('Authorization', `Bearer ${admin.token}`);
      assert.equal(projRes.status, 200);
      assert.equal(Array.isArray(projRes.body.data.projects), true);

      const invRes = await request(app)
        .get('/api/invoices')
        .query({ search: payload })
        .set('Authorization', `Bearer ${admin.token}`);
      assert.equal(invRes.status, 200);
      assert.equal(Array.isArray(invRes.body.data.invoices), true);
    }

    // Users table remains intact
    assert.equal(mockDb.tables.users.length, 2);
  });

  it('rejects mass assignment payloads across auth, projects, tasks, comments, and invoices', async () => {
    const client = await mockDb.seedUser({ email: 'mass@flowdesk.test', role: ROLES.CLIENT });

    // Role escalation / mass assignment on register
    const regRoleRes = await request(app).post('/api/auth/register').send({
      full_name: 'Mass Assign',
      email: 'mass2@flowdesk.test',
      password: 'Password123',
      role: 'admin'
    });
    assert.equal(regRoleRes.status, 403);

    const regIdRes = await request(app).post('/api/auth/register').send({
      id: '00000000-0000-4000-8000-000000000001',
      full_name: 'Mass Assign ID',
      email: 'mass3@flowdesk.test',
      password: 'Password123'
    });
    assert.equal(regIdRes.status, 400);

    // Project mass assignment (id, progress_percentage)
    const projRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        id: '00000000-0000-4000-8000-000000000001',
        title: 'Mass Project',
        client_id: client.user.id,
        progress_percentage: 100
      });
    assert.equal(projRes.status, 400);

    // Create valid project & task for comment/invoice checks
    const validProj = (
      await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ title: 'Legit Project', client_id: client.user.id })
    ).body.data.project;

    const validTask = (
      await request(app)
        .post(`/api/projects/${validProj.id}/tasks`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ title: 'Legit Task' })
    ).body.data.task;

    // Comment mass assignment (author_id)
    const commentMassRes = await request(app)
      .post(`/api/tasks/${validTask.id}/comments`)
      .set('Authorization', `Bearer ${client.token}`)
      .send({
        content: 'Spoofed author',
        author_id: admin.user.id
      });
    assert.equal(commentMassRes.status, 400);

    // Invoice mass assignment (total_amount, id)
    const invoiceMassRes = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        id: '00000000-0000-4000-8000-000000000001',
        client_id: client.user.id,
        due_date: '2026-12-31',
        total_amount: 0.01,
        items: [{ description: 'Item', quantity: 1, unit_price: 500 }]
      });
    assert.equal(invoiceMassRes.status, 400);
  });

  it('sets Helmet security headers and enforces CORS policy', async () => {
    const allowedOriginRes = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:3000');

    assert.equal(allowedOriginRes.status, 200);
    assert.equal(allowedOriginRes.headers['x-content-type-options'], 'nosniff');
    assert.ok(allowedOriginRes.headers['x-frame-options']);
    assert.equal(allowedOriginRes.headers['access-control-allow-origin'], 'http://localhost:3000');

    const blockedOriginRes = await request(app)
      .get('/health')
      .set('Origin', 'https://malicious.example.com');

    assert.equal(blockedOriginRes.status, 403);
    assert.equal(blockedOriginRes.body.error.code, 'CORS_FORBIDDEN');
  });

  it('triggers 429 rate limiting when forceRateLimit is enabled', async () => {
    const rateLimitedApp = createApp({ forceRateLimit: true, rateLimitMax: 3 });

    for (let i = 0; i < 3; i += 1) {
      const okRes = await request(rateLimitedApp)
        .get('/api/projects')
        .set('Authorization', `Bearer ${admin.token}`);
      assert.equal(okRes.status, 200);
    }

    const throttledRes = await request(rateLimitedApp)
      .get('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(throttledRes.status, 429);
    assert.equal(throttledRes.body.success, false);
    assert.equal(throttledRes.body.error.code, 'RATE_LIMIT_EXCEEDED');
  });

  it('returns 200 on /health when DB is connected and 503 when DB errors', async () => {
    const healthyRes = await request(app).get('/health');
    assert.equal(healthyRes.status, 200);
    assert.equal(healthyRes.body.success, true);
    assert.equal(healthyRes.body.data.status, 'ok');
    assert.equal(healthyRes.body.data.database.status, 'connected');

    mockDb.setTableError('users', new Error('Simulated connection timeout'));
    const unhealthyRes = await request(app).get('/health');
    assert.equal(unhealthyRes.status, 503);
    assert.equal(unhealthyRes.body.success, false);
    assert.equal(unhealthyRes.body.data.status, 'degraded');
    assert.equal(unhealthyRes.body.data.database.status, 'disconnected');
  });

  it('handles /docs/openapi.json accurately based on docs/openapi.yaml availability', async () => {
    const specExists = fs.existsSync(OPENAPI_YAML_PATH);
    const res = await request(app).get('/docs/openapi.json');

    if (specExists) {
      assert.equal(res.status, 200);
      assert.ok(res.body.openapi);
      assert.ok(res.body.paths);
    } else {
      assert.equal(res.status, 404);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.code, 'NOT_FOUND');
    }
  });

  it('responds 200 on GET / and HEAD / for Render default probes and 404 on unknown routes', async () => {
    const rootGet = await request(app).get('/');
    assert.equal(rootGet.status, 200);
    assert.equal(rootGet.body.success, true);

    const rootHead = await request(app).head('/');
    assert.equal(rootHead.status, 200);

    const missing = await request(app).get('/api/does-not-exist');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, 'ROUTE_NOT_FOUND');
  });
});
