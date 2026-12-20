import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { app } from '../../src/app.js';
import { resetSupabaseClient, setSupabaseClient } from '../../src/config/supabase.js';
import { ROLES } from '../../src/constants/roles.js';
import { createMockSupabase } from '../helpers/mockSupabase.js';

describe('Projects API (/api/projects)', () => {
  let mockDb;
  let admin;
  let clientA;
  let clientB;

  beforeEach(async () => {
    mockDb = createMockSupabase();
    setSupabaseClient(mockDb);

    admin = await mockDb.seedUser({
      full_name: 'Admin User',
      email: 'admin@flowdesk.test',
      role: ROLES.ADMIN
    });
    clientA = await mockDb.seedUser({
      full_name: 'Client Alpha',
      email: 'alpha@flowdesk.test',
      role: ROLES.CLIENT
    });
    clientB = await mockDb.seedUser({
      full_name: 'Client Beta',
      email: 'beta@flowdesk.test',
      role: ROLES.CLIENT
    });
  });

  afterEach(() => {
    resetSupabaseClient();
  });

  it('allows admin to create, list, get, update, and delete projects', async () => {
    const createRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Website Redesign',
        description: 'Modernize marketing site',
        client_id: clientA.user.id,
        status: 'active',
        start_date: '2026-01-01',
        due_date: '2026-02-15'
      });

    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.success, true);
    const createdProject = createRes.body.data.project;
    assert.equal(createdProject.title, 'Website Redesign');
    assert.equal(createdProject.client_id, clientA.user.id);
    assert.equal(createdProject.progress_percentage, 0);

    const listRes = await request(app)
      .get('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.projects.length, 1);
    assert.equal(listRes.body.meta.total, 1);

    const getRes = await request(app)
      .get(`/api/projects/${createdProject.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.body.data.project.id, createdProject.id);

    const updateRes = await request(app)
      .put(`/api/projects/${createdProject.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Website Redesign v2',
        status: 'on_hold'
      });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.project.title, 'Website Redesign v2');
    assert.equal(updateRes.body.data.project.status, 'on_hold');

    const deleteRes = await request(app)
      .delete(`/api/projects/${createdProject.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(deleteRes.status, 200);

    const afterDeleteRes = await request(app)
      .get(`/api/projects/${createdProject.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(afterDeleteRes.status, 404);
  });

  it('scopes list/get to client ownership and blocks client mutations with 403', async () => {
    const projARes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Alpha Portal',
        client_id: clientA.user.id,
        status: 'active'
      });
    const projBRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Beta Portal',
        client_id: clientB.user.id,
        status: 'active'
      });

    const projA = projARes.body.data.project;
    const projB = projBRes.body.data.project;

    // Client A sees only Alpha Portal
    const listClientARes = await request(app)
      .get('/api/projects')
      .set('Authorization', `Bearer ${clientA.token}`);
    assert.equal(listClientARes.status, 200);
    assert.equal(listClientARes.body.data.projects.length, 1);
    assert.equal(listClientARes.body.data.projects[0].id, projA.id);

    // Even if Client A passes clientId=clientB.id, service scopes strictly to Client A
    const spoofListRes = await request(app)
      .get(`/api/projects?clientId=${clientB.user.id}`)
      .set('Authorization', `Bearer ${clientA.token}`);
    assert.equal(spoofListRes.status, 200);
    assert.equal(spoofListRes.body.data.projects.length, 1);
    assert.equal(spoofListRes.body.data.projects[0].id, projA.id);

    // Client A can view own project
    const ownGetRes = await request(app)
      .get(`/api/projects/${projA.id}`)
      .set('Authorization', `Bearer ${clientA.token}`);
    assert.equal(ownGetRes.status, 200);

    // Client A gets 403 on Client B's project
    const otherGetRes = await request(app)
      .get(`/api/projects/${projB.id}`)
      .set('Authorization', `Bearer ${clientA.token}`);
    assert.equal(otherGetRes.status, 403);

    // Client cannot create, update, or delete projects
    const createDenied = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${clientA.token}`)
      .send({ title: 'Unauthorized', client_id: clientA.user.id });
    assert.equal(createDenied.status, 403);

    const updateDenied = await request(app)
      .put(`/api/projects/${projA.id}`)
      .set('Authorization', `Bearer ${clientA.token}`)
      .send({ title: 'Hacked Title' });
    assert.equal(updateDenied.status, 403);

    const deleteDenied = await request(app)
      .delete(`/api/projects/${projA.id}`)
      .set('Authorization', `Bearer ${clientA.token}`);
    assert.equal(deleteDenied.status, 403);
  });

  it('supports pagination, filtering (status, clientId), search, and sorting', async () => {
    const fixtures = [
      { title: 'Alpha Analytics', description: 'BI Dashboard', client_id: clientA.user.id, status: 'active', due_date: '2026-04-01' },
      { title: 'Beta Billing', description: 'Stripe integration', client_id: clientB.user.id, status: 'planning', due_date: '2026-02-01' },
      { title: 'Gamma Gateway', description: 'Payment analytics', client_id: clientA.user.id, status: 'active', due_date: '2026-03-01' },
      { title: 'Delta Design', description: 'UI Kit', client_id: clientA.user.id, status: 'completed', due_date: '2026-01-15' },
      { title: 'Epsilon Engine', description: 'Search service', client_id: clientB.user.id, status: 'active', due_date: '2026-05-01' }
    ];

    for (const item of fixtures) {
      const res = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(item);
      assert.equal(res.status, 201);
    }

    // Pagination page=2, limit=2 across 5 total projects
    const page2Res = await request(app)
      .get('/api/projects?page=2&limit=2&sortBy=title&sortOrder=asc')
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(page2Res.status, 200);
    assert.equal(page2Res.body.data.projects.length, 2);
    assert.deepEqual(page2Res.body.meta, {
      page: 2,
      limit: 2,
      total: 5,
      totalPages: 3
    });
    assert.deepEqual(
      page2Res.body.data.projects.map((p) => p.title),
      ['Delta Design', 'Epsilon Engine']
    );
  });

  it('correctly sorts alphabetically and filters by status, clientId, and search', async () => {
    const fixtures = [
      { title: 'Alpha Analytics', description: 'BI Dashboard', client_id: clientA.user.id, status: 'active', due_date: '2026-04-01' },
      { title: 'Beta Billing', description: 'Stripe integration', client_id: clientB.user.id, status: 'planning', due_date: '2026-02-01' },
      { title: 'Gamma Gateway', description: 'Payment analytics', client_id: clientA.user.id, status: 'active', due_date: '2026-03-01' },
      { title: 'Delta Design', description: 'UI Kit', client_id: clientA.user.id, status: 'completed', due_date: '2026-01-15' }
    ];

    for (const item of fixtures) {
      await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(item);
    }

    // Filter by status=active & clientId=clientA & sortBy=due_date & sortOrder=asc
    const filterRes = await request(app)
      .get(`/api/projects?status=active&clientId=${clientA.user.id}&sortBy=due_date&sortOrder=asc`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(filterRes.status, 200);
    assert.equal(filterRes.body.meta.total, 2);
    assert.deepEqual(
      filterRes.body.data.projects.map((p) => p.title),
      ['Gamma Gateway', 'Alpha Analytics']
    );

    // Search matches both title and description (case-insensitive)
    const searchRes = await request(app)
      .get('/api/projects?search=analytics&sortBy=title&sortOrder=desc')
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.meta.total, 2);
    assert.deepEqual(
      searchRes.body.data.projects.map((p) => p.title),
      ['Gamma Gateway', 'Alpha Analytics']
    );
  });

  it('rejects client-supplied progress_percentage (400) and invalid due_date < start_date (400)', async () => {
    const progressOnCreate = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Tampered Progress',
        client_id: clientA.user.id,
        progress_percentage: 99
      });
    assert.equal(progressOnCreate.status, 400);
    assert.equal(progressOnCreate.body.error.code, 'VALIDATION_ERROR');

    const badDatesOnCreate = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Backwards Dates',
        client_id: clientA.user.id,
        start_date: '2026-06-10',
        due_date: '2026-06-01'
      });
    assert.equal(badDatesOnCreate.status, 400);

    // Also test update validation against existing start_date and rejected progress_percentage
    const validProjRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Valid Project',
        client_id: clientA.user.id,
        start_date: '2026-06-10',
        due_date: '2026-06-20'
      });
    const projectId = validProjRes.body.data.project.id;

    const progressOnUpdate = await request(app)
      .put(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ progress_percentage: 100 });
    assert.equal(progressOnUpdate.status, 400);

    const badDatesOnUpdate = await request(app)
      .put(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ due_date: '2026-06-01' });
    assert.equal(badDatesOnUpdate.status, 400);
    assert.equal(badDatesOnUpdate.body.error.code, 'INVALID_DATE_RANGE');
  });
});
