import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { app } from '../../src/app.js';
import { resetSupabaseClient, setSupabaseClient } from '../../src/config/supabase.js';
import { ROLES } from '../../src/constants/roles.js';
import { createMockSupabase } from '../helpers/mockSupabase.js';

describe('Tasks & Comments API (/api/projects/:id/tasks, /api/tasks)', () => {
  let mockDb;
  let admin;
  let clientA;
  let clientB;
  let projectA;
  let projectB;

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

    const resA = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Project Alpha',
        client_id: clientA.user.id,
        status: 'active'
      });
    projectA = resA.body.data.project;

    const resB = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Project Beta',
        client_id: clientB.user.id,
        status: 'active'
      });
    projectB = resB.body.data.project;
  });

  afterEach(() => {
    resetSupabaseClient();
  });

  it('allows admin to create, list, get, update, status-patch, and delete tasks', async () => {
    const createRes = await request(app)
      .post(`/api/projects/${projectA.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Setup CI/CD',
        description: 'Configure automated pipeline',
        priority: 'high',
        assignee_id: admin.user.id,
        due_date: '2026-05-01'
      });

    assert.equal(createRes.status, 201);
    const task = createRes.body.data.task;
    assert.equal(task.project_id, projectA.id);
    assert.equal(task.status, 'todo');
    assert.equal(task.priority, 'high');

    const listRes = await request(app)
      .get(`/api/projects/${projectA.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.tasks.length, 1);

    const getRes = await request(app)
      .get(`/api/tasks/${task.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.body.data.task.id, task.id);

    const updateRes = await request(app)
      .put(`/api/tasks/${task.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Setup GitHub Actions CI/CD',
        priority: 'urgent',
        status: 'in_progress'
      });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.task.title, 'Setup GitHub Actions CI/CD');
    assert.equal(updateRes.body.data.task.priority, 'urgent');
    assert.equal(updateRes.body.data.task.status, 'in_progress');

    const patchStatusRes = await request(app)
      .patch(`/api/tasks/${task.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'completed' });
    assert.equal(patchStatusRes.status, 200);
    assert.equal(patchStatusRes.body.data.task.status, 'completed');

    const deleteRes = await request(app)
      .delete(`/api/tasks/${task.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(deleteRes.status, 200);

    const afterDeleteRes = await request(app)
      .get(`/api/tasks/${task.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(afterDeleteRes.status, 404);
  });

  it('recalculates project progress_percentage accurately across creates, status updates, and deletes', async () => {
    const getProgress = async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA.id}`)
        .set('Authorization', `Bearer ${admin.token}`);
      return res.body.data.project.progress_percentage;
    };

    // 0 tasks -> 0
    assert.equal(await getProgress(), 0);

    // Create 2 tasks (0/2 completed -> 0)
    const t1Res = await request(app)
      .post(`/api/projects/${projectA.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Task 1' });
    const t2Res = await request(app)
      .post(`/api/projects/${projectA.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Task 2' });
    const t1 = t1Res.body.data.task;
    const t2 = t2Res.body.data.task;
    assert.equal(await getProgress(), 0);

    // 1 of 2 completed -> 50
    await request(app)
      .patch(`/api/tasks/${t1.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'completed' });
    assert.equal(await getProgress(), 50);

    // Create 3rd task -> 1 of 3 completed -> 33.33
    const t3Res = await request(app)
      .post(`/api/projects/${projectA.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Task 3' });
    const t3 = t3Res.body.data.task;
    assert.equal(await getProgress(), 33.33);

    // Delete completed task t1 -> 0 of 2 completed -> 0
    await request(app)
      .delete(`/api/tasks/${t1.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(await getProgress(), 0);

    // Mark t2 completed -> 1 of 2 completed -> 50, then delete t3 -> 1 of 1 -> 100
    await request(app)
      .patch(`/api/tasks/${t2.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'completed' });
    assert.equal(await getProgress(), 50);

    await request(app)
      .delete(`/api/tasks/${t3.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(await getProgress(), 100);

    // Delete last task t2 -> 0 tasks -> 0
    await request(app)
      .delete(`/api/tasks/${t2.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(await getProgress(), 0);
  });

  it('enforces TASK_STATUS_TRANSITIONS (rejects completed -> todo)', async () => {
    const createRes = await request(app)
      .post(`/api/projects/${projectA.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Completed Task', status: 'completed' });
    const taskId = createRes.body.data.task.id;

    // completed -> todo must be rejected
    const invalidPatchRes = await request(app)
      .patch(`/api/tasks/${taskId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'todo' });
    assert.equal(invalidPatchRes.status, 400);
    assert.equal(invalidPatchRes.body.error.code, 'INVALID_STATUS_TRANSITION');

    const invalidPutRes = await request(app)
      .put(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'todo' });
    assert.equal(invalidPutRes.status, 400);
    assert.equal(invalidPutRes.body.error.code, 'INVALID_STATUS_TRANSITION');

    // completed -> in_review is allowed per TASK_STATUS_TRANSITIONS
    const validReopenRes = await request(app)
      .patch(`/api/tasks/${taskId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'in_review' });
    assert.equal(validReopenRes.status, 200);
    assert.equal(validReopenRes.body.data.task.status, 'in_review');
  });

  it('supports priority/status filtering and validates assignee_id existence', async () => {
    // Non-existent assignee_id rejected on create
    const badAssigneeRes = await request(app)
      .post(`/api/projects/${projectA.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Orphan Assignee',
        assignee_id: '00000000-0000-4000-8000-000000000999'
      });
    assert.equal(badAssigneeRes.status, 400);
    assert.equal(badAssigneeRes.body.error.code, 'ASSIGNEE_NOT_FOUND');

    await request(app)
      .post(`/api/projects/${projectA.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Low Todo', status: 'todo', priority: 'low' });
    await request(app)
      .post(`/api/projects/${projectA.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Urgent Active', status: 'in_progress', priority: 'urgent', assignee_id: admin.user.id });
    await request(app)
      .post(`/api/projects/${projectA.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'High Review', status: 'in_review', priority: 'high' });

    const priorityRes = await request(app)
      .get(`/api/projects/${projectA.id}/tasks?priority=urgent`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(priorityRes.status, 200);
    assert.equal(priorityRes.body.data.tasks.length, 1);
    assert.equal(priorityRes.body.data.tasks[0].title, 'Urgent Active');

    const statusRes = await request(app)
      .get(`/api/projects/${projectA.id}/tasks?status=in_review`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.data.tasks.length, 1);
    assert.equal(statusRes.body.data.tasks[0].title, 'High Review');
  });

  it('allows admin and owning client to read/post comments without password_hash and blocks other clients (403)', async () => {
    const taskRes = await request(app)
      .post(`/api/projects/${projectA.id}/tasks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Review Mockups' });
    const taskId = taskRes.body.data.task.id;

    // Owning client posts comment
    const clientCommentRes = await request(app)
      .post(`/api/tasks/${taskId}/comments`)
      .set('Authorization', `Bearer ${clientA.token}`)
      .send({ content: 'Looks great, please adjust header spacing.' });
    assert.equal(clientCommentRes.status, 201);
    const clientComment = clientCommentRes.body.data.comment;
    assert.equal(clientComment.author_id, clientA.user.id);
    assert.equal(clientComment.author.id, clientA.user.id);
    assert.equal(clientComment.author.email, clientA.user.email);
    assert.equal('password_hash' in clientComment.author, false);

    // Admin posts comment
    const adminCommentRes = await request(app)
      .post(`/api/tasks/${taskId}/comments`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ content: 'Updated header spacing!' });
    assert.equal(adminCommentRes.status, 201);
    assert.equal(adminCommentRes.body.data.comment.author_id, admin.user.id);
    assert.equal('password_hash' in adminCommentRes.body.data.comment.author, false);

    // Owning client reads comments
    const listClientRes = await request(app)
      .get(`/api/tasks/${taskId}/comments`)
      .set('Authorization', `Bearer ${clientA.token}`);
    assert.equal(listClientRes.status, 200);
    assert.equal(listClientRes.body.data.comments.length, 2);
    for (const c of listClientRes.body.data.comments) {
      assert.equal('password_hash' in c.author, false);
    }

    // Another client gets 403 on both GET and POST comments
    const otherGetRes = await request(app)
      .get(`/api/tasks/${taskId}/comments`)
      .set('Authorization', `Bearer ${clientB.token}`);
    assert.equal(otherGetRes.status, 403);

    const otherPostRes = await request(app)
      .post(`/api/tasks/${taskId}/comments`)
      .set('Authorization', `Bearer ${clientB.token}`)
      .send({ content: 'Intruder comment' });
    assert.equal(otherPostRes.status, 403);

    // Also client cannot mutate tasks in their own project
    const clientPatchDenied = await request(app)
      .patch(`/api/tasks/${taskId}/status`)
      .set('Authorization', `Bearer ${clientA.token}`)
      .send({ status: 'completed' });
    assert.equal(clientPatchDenied.status, 403);

    // Another client cannot view tasks in Project A
    const otherListTasksDenied = await request(app)
      .get(`/api/projects/${projectA.id}/tasks`)
      .set('Authorization', `Bearer ${clientB.token}`);
    assert.equal(otherListTasksDenied.status, 403);
  });
});
