import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { app } from '../../src/app.js';
import { resetSupabaseClient, setSupabaseClient } from '../../src/config/supabase.js';
import { ROLES } from '../../src/constants/roles.js';
import { createMockSupabase } from '../helpers/mockSupabase.js';

describe('Dashboard API (/api/dashboard/stats)', () => {
  let mockDb;
  let admin;
  let client;

  beforeEach(async () => {
    mockDb = createMockSupabase();
    setSupabaseClient(mockDb);

    admin = await mockDb.seedUser({
      full_name: 'Admin User',
      email: 'admin@flowdesk.test',
      role: ROLES.ADMIN
    });
    client = await mockDb.seedUser({
      full_name: 'Client User',
      email: 'client@flowdesk.test',
      role: ROLES.CLIENT
    });
  });

  afterEach(() => {
    resetSupabaseClient();
  });

  it('returns all 11 metrics accurately with decimal-safe revenue excluding draft invoices', async () => {
    // Seed 4 projects: 2 active, 1 completed, 1 planning
    const pActive1 = (
      await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ title: 'Active 1', client_id: client.user.id, status: 'active' })
    ).body.data.project;

    const pActive2 = (
      await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ title: 'Active 2', client_id: client.user.id, status: 'active' })
    ).body.data.project;

    await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Done 1', client_id: client.user.id, status: 'completed' });

    await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Plan 1', client_id: client.user.id, status: 'planning' });

    // Seed tasks: 2 todo, 1 in_progress, 2 in_review, 1 completed
    await request(app)
      .post(`/api/projects/${pActive1.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Todo 1', status: 'todo' });
    await request(app)
      .post(`/api/projects/${pActive1.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Todo 2', status: 'todo' });
    await request(app)
      .post(`/api/projects/${pActive1.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'In Progress 1', status: 'in_progress' });
    await request(app)
      .post(`/api/projects/${pActive2.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Review 1', status: 'in_review' });
    await request(app)
      .post(`/api/projects/${pActive2.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Review 2', status: 'in_review' });
    await request(app)
      .post(`/api/projects/${pActive2.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Completed 1', status: 'completed' });

    // Seed invoices (with 10% default tax):
    // 1. Paid: 3 * 19.99 = 59.97 + 6.00 = 65.97
    await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: client.user.id,
        project_id: pActive1.id,
        issue_date: '2026-01-01',
        due_date: '2026-02-01',
        status: 'paid',
        items: [{ description: 'Paid 1', quantity: 3, unit_price: 19.99 }]
      });

    // 2. Paid: 1 * 100 = 100.00 + 10.00 = 110.00
    await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: client.user.id,
        issue_date: '2026-01-01',
        due_date: '2026-02-01',
        status: 'paid',
        items: [{ description: 'Paid 2', quantity: 1, unit_price: 100 }]
      });

    // 3. Sent (future due_date -> unpaid, not overdue): 2.5 * 33.33 = 83.33 + 8.33 = 91.66
    await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: client.user.id,
        issue_date: '2026-01-01',
        due_date: '2099-12-31',
        status: 'sent',
        items: [{ description: 'Future Sent', quantity: 2.5, unit_price: 33.33 }]
      });

    // 4. Sent (past due_date -> effectively overdue & unpaid): 1 * 50 = 50.00 + 5.00 = 55.00
    await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: client.user.id,
        issue_date: '2020-01-01',
        due_date: '2020-01-15',
        status: 'sent',
        items: [{ description: 'Past Sent', quantity: 1, unit_price: 50 }]
      });

    // 5. Draft (must be EXCLUDED from unpaid_invoices & total_unpaid_revenue): 1 * 1000 = 1100.00
    await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: client.user.id,
        issue_date: '2020-01-01',
        due_date: '2020-01-15',
        status: 'draft',
        items: [{ description: 'Draft Excluded', quantity: 1, unit_price: 1000 }]
      });

    const res = await request(app)
      .get('/api/dashboard/stats')
      .set('Authorization', `Bearer ${admin.token}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.deepEqual(res.body.data, {
      total_projects: 4,
      active_projects: 2,
      completed_projects: 1,
      pending_tasks: 2,
      tasks_in_progress: 1,
      tasks_awaiting_review: 2,
      overdue_invoices: 1,
      paid_invoices: 2,
      unpaid_invoices: 2,
      total_paid_revenue: 175.97,
      total_unpaid_revenue: 146.66
    });
  });

  it('normalizes pre-aggregated stats when get_dashboard_stats RPC is available', async () => {
    mockDb.setRpcHandler('get_dashboard_stats', async () => ({
      data: {
        total_projects: '5',
        active_projects: '3',
        completed_projects: '1',
        pending_tasks: '4',
        tasks_in_progress: '2',
        tasks_awaiting_review: '1',
        overdue_invoices: '1',
        paid_invoices: '2',
        unpaid_invoices: '2',
        total_paid_revenue: '250.50',
        total_unpaid_revenue: '99.95'
      },
      error: null
    }));

    const res = await request(app)
      .get('/api/dashboard/stats')
      .set('Authorization', `Bearer ${admin.token}`);

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, {
      total_projects: 5,
      active_projects: 3,
      completed_projects: 1,
      pending_tasks: 4,
      tasks_in_progress: 2,
      tasks_awaiting_review: 1,
      overdue_invoices: 1,
      paid_invoices: 2,
      unpaid_invoices: 2,
      total_paid_revenue: 250.5,
      total_unpaid_revenue: 99.95
    });
  });

  it('returns 403 for client role and 401 when unauthenticated', async () => {
    const clientRes = await request(app)
      .get('/api/dashboard/stats')
      .set('Authorization', `Bearer ${client.token}`);
    assert.equal(clientRes.status, 403);
    assert.equal(clientRes.body.error.code, 'INSUFFICIENT_ROLE');

    const unauthRes = await request(app).get('/api/dashboard/stats');
    assert.equal(unauthRes.status, 401);
  });
});
