import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { app } from '../../src/app.js';
import { resetSupabaseClient, setSupabaseClient } from '../../src/config/supabase.js';
import { ROLES } from '../../src/constants/roles.js';
import { createMockSupabase } from '../helpers/mockSupabase.js';

describe('Invoices API (/api/invoices)', () => {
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
      .send({ title: 'Project Alpha', client_id: clientA.user.id });
    projectA = resA.body.data.project;

    const resB = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Project Beta', client_id: clientB.user.id });
    projectB = resB.body.data.project;
  });

  afterEach(() => {
    resetSupabaseClient();
  });

  it('creates invoices with decimal-safe server-computed totals and unique INV-YYYY-XXXX numbers', async () => {
    const year = new Date().getUTCFullYear();

    const res1 = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientA.user.id,
        project_id: projectA.id,
        issue_date: '2026-01-01',
        due_date: '2026-02-01',
        items: [
          { description: 'Widget Pack', quantity: 3, unit_price: 19.99 },
          { description: 'Consulting Hours', quantity: 2.5, unit_price: 33.33 }
        ]
      });

    assert.equal(res1.status, 201);
    const inv1 = res1.body.data.invoice;
    assert.match(inv1.invoice_number, new RegExp(`^INV-${year}-\\d{4}$`));
    assert.equal(inv1.invoice_items.length, 2);
    // 3 * 19.99 = 59.97; 2.5 * 33.33 = 83.325 -> half-up = 83.33
    assert.equal(inv1.invoice_items[0].line_total, 59.97);
    assert.equal(inv1.invoice_items[1].line_total, 83.33);
    // subtotal = 143.30, 10% tax = 14.33, total = 157.63
    assert.equal(inv1.subtotal, 143.3);
    assert.equal(inv1.tax_amount, 14.33);
    assert.equal(inv1.total_amount, 157.63);

    // Second invoice gets next unique invoice_number
    const res2 = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientA.user.id,
        issue_date: '2026-01-01',
        due_date: '2026-02-01',
        items: [{ description: 'Addon', quantity: 3, unit_price: 19.99 }]
      });

    assert.equal(res2.status, 201);
    const inv2 = res2.body.data.invoice;
    assert.notEqual(inv2.invoice_number, inv1.invoice_number);
    assert.match(inv2.invoice_number, new RegExp(`^INV-${year}-\\d{4}$`));
    // 59.97 * 0.10 = 5.997 -> half-up = 6.00; total = 65.97
    assert.equal(inv2.subtotal, 59.97);
    assert.equal(inv2.tax_amount, 6);
    assert.equal(inv2.total_amount, 65.97);
  });

  it('rejects client-supplied totals, invoice_number, negative unit_price, zero/negative quantity, and mismatched project_id', async () => {
    const forbiddenFields = [
      { subtotal: 10 },
      { tax_amount: 1 },
      { total_amount: 11 },
      { invoice_number: 'INV-2026-9999' }
    ];

    for (const extra of forbiddenFields) {
      const res = await request(app)
        .post('/api/invoices')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({
          client_id: clientA.user.id,
          due_date: '2026-12-31',
          items: [{ description: 'Service', quantity: 1, unit_price: 100 }],
          ...extra
        });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    }

    // Client-supplied line_total inside item
    const lineTotalRes = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientA.user.id,
        due_date: '2026-12-31',
        items: [{ description: 'Service', quantity: 1, unit_price: 100, line_total: 1 }]
      });
    assert.equal(lineTotalRes.status, 400);

    // Negative unit_price
    const negPriceRes = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientA.user.id,
        due_date: '2026-12-31',
        items: [{ description: 'Service', quantity: 1, unit_price: -5 }]
      });
    assert.equal(negPriceRes.status, 400);

    // Zero or negative quantity
    for (const qty of [0, -2]) {
      const badQtyRes = await request(app)
        .post('/api/invoices')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({
          client_id: clientA.user.id,
          due_date: '2026-12-31',
          items: [{ description: 'Service', quantity: qty, unit_price: 50 }]
        });
      assert.equal(badQtyRes.status, 400);
    }

    // project_id belonging to another client
    const mismatchRes = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientA.user.id,
        project_id: projectB.id,
        due_date: '2026-12-31',
        items: [{ description: 'Service', quantity: 1, unit_price: 50 }]
      });
    assert.equal(mismatchRes.status, 400);
    assert.equal(mismatchRes.body.error.code, 'PROJECT_CLIENT_MISMATCH');
  });

  it('recalculates totals on PUT, enforces paid immutability (409), and enforces DELETE rules', async () => {
    const createRes = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientA.user.id,
        issue_date: '2026-01-01',
        due_date: '2026-02-01',
        status: 'draft',
        items: [{ description: 'Initial', quantity: 1, unit_price: 100 }]
      });
    const draftInv = createRes.body.data.invoice;
    assert.equal(draftInv.total_amount, 110);

    // PUT recalculates totals when items change
    const updateRes = await request(app)
      .put(`/api/invoices/${draftInv.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        items: [{ description: 'Updated Scope', quantity: 2, unit_price: 150 }]
      });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.invoice.subtotal, 300);
    assert.equal(updateRes.body.data.invoice.tax_amount, 30);
    assert.equal(updateRes.body.data.invoice.total_amount, 330);

    // Delete draft invoice succeeds
    const deleteDraftRes = await request(app)
      .delete(`/api/invoices/${draftInv.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(deleteDraftRes.status, 200);

    // Create another invoice, transition draft -> sent -> paid
    const create2Res = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientA.user.id,
        issue_date: '2026-01-01',
        due_date: '2026-02-01',
        status: 'sent',
        items: [{ description: 'Milestone 1', quantity: 1, unit_price: 200 }]
      });
    const paidInvId = create2Res.body.data.invoice.id;

    const markPaidRes = await request(app)
      .patch(`/api/invoices/${paidInvId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'paid' });
    assert.equal(markPaidRes.status, 200);
    assert.equal(markPaidRes.body.data.invoice.status, 'paid');

    // Editing paid invoice rejected with 409
    const editPaidRes = await request(app)
      .put(`/api/invoices/${paidInvId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ items: [{ description: 'Tampered', quantity: 1, unit_price: 1 }] });
    assert.equal(editPaidRes.status, 409);
    assert.equal(editPaidRes.body.error.code, 'INVOICE_PAID_IMMUTABLE');

    // Deleting paid invoice rejected with 409
    const deletePaidRes = await request(app)
      .delete(`/api/invoices/${paidInvId}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(deletePaidRes.status, 409);
    assert.equal(deletePaidRes.body.error.code, 'INVOICE_PAID_CANNOT_DELETE');

    // Cannot transition paid back to draft, sent, or overdue
    for (const targetStatus of ['draft', 'sent', 'overdue']) {
      const invalidTransRes = await request(app)
        .patch(`/api/invoices/${paidInvId}/status`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ status: targetStatus });
      assert.equal(invalidTransRes.status, 400);
      assert.equal(invalidTransRes.body.error.code, 'INVALID_STATUS_TRANSITION');
    }
  });

  it('automatically transitions past-due sent invoices to overdue on GET while leaving draft and paid untouched', async () => {
    // Past due sent invoice (for list check)
    const sentPast1 = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientA.user.id,
        issue_date: '2020-01-01',
        due_date: '2020-01-15',
        status: 'sent',
        items: [{ description: 'Past Due Sent 1', quantity: 1, unit_price: 100 }]
      });

    // Past due sent invoice (for getById check)
    const sentPast2 = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientA.user.id,
        issue_date: '2020-01-01',
        due_date: '2020-01-15',
        status: 'sent',
        items: [{ description: 'Past Due Sent 2', quantity: 1, unit_price: 200 }]
      });

    // Past due draft invoice
    const draftPast = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientA.user.id,
        issue_date: '2020-01-01',
        due_date: '2020-01-15',
        status: 'draft',
        items: [{ description: 'Past Due Draft', quantity: 1, unit_price: 300 }]
      });

    // Past due paid invoice
    const paidPast = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientA.user.id,
        issue_date: '2020-01-01',
        due_date: '2020-01-15',
        status: 'paid',
        items: [{ description: 'Past Due Paid', quantity: 1, unit_price: 400 }]
      });

    // GET /api/invoices/:id flips sentPast2 to overdue
    const getByIdRes = await request(app)
      .get(`/api/invoices/${sentPast2.body.data.invoice.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(getByIdRes.status, 200);
    assert.equal(getByIdRes.body.data.invoice.status, 'overdue');

    // GET /api/invoices flips sentPast1 to overdue, leaves draft & paid untouched
    const listRes = await request(app)
      .get('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`);
    assert.equal(listRes.status, 200);
    const byId = new Map(listRes.body.data.invoices.map((inv) => [inv.id, inv]));

    assert.equal(byId.get(sentPast1.body.data.invoice.id).status, 'overdue');
    assert.equal(byId.get(sentPast2.body.data.invoice.id).status, 'overdue');
    assert.equal(byId.get(draftPast.body.data.invoice.id).status, 'draft');
    assert.equal(byId.get(paidPast.body.data.invoice.id).status, 'paid');
  });

  it('enforces client ownership on read and blocks all client mutations with 403', async () => {
    const invARes = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientA.user.id,
        due_date: '2026-12-31',
        status: 'sent',
        items: [{ description: 'Alpha Fee', quantity: 1, unit_price: 100 }]
      });
    const invBRes = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        client_id: clientB.user.id,
        due_date: '2026-12-31',
        status: 'sent',
        items: [{ description: 'Beta Fee', quantity: 1, unit_price: 200 }]
      });

    const invA = invARes.body.data.invoice;
    const invB = invBRes.body.data.invoice;

    const clientAList = await request(app)
      .get('/api/invoices')
      .set('Authorization', `Bearer ${clientA.token}`);
    assert.equal(clientAList.status, 200);
    assert.equal(clientAList.body.data.invoices.length, 1);
    assert.equal(clientAList.body.data.invoices[0].id, invA.id);

    const ownGet = await request(app)
      .get(`/api/invoices/${invA.id}`)
      .set('Authorization', `Bearer ${clientA.token}`);
    assert.equal(ownGet.status, 200);

    const otherGet = await request(app)
      .get(`/api/invoices/${invB.id}`)
      .set('Authorization', `Bearer ${clientA.token}`);
    assert.equal(otherGet.status, 403);

    const createDenied = await request(app)
      .post('/api/invoices')
      .set('Authorization', `Bearer ${clientA.token}`)
      .send({
        client_id: clientA.user.id,
        due_date: '2026-12-31',
        items: [{ description: 'Self', quantity: 1, unit_price: 10 }]
      });
    assert.equal(createDenied.status, 403);

    const updateDenied = await request(app)
      .put(`/api/invoices/${invA.id}`)
      .set('Authorization', `Bearer ${clientA.token}`)
      .send({ due_date: '2027-01-01' });
    assert.equal(updateDenied.status, 403);

    const patchDenied = await request(app)
      .patch(`/api/invoices/${invA.id}/status`)
      .set('Authorization', `Bearer ${clientA.token}`)
      .send({ status: 'paid' });
    assert.equal(patchDenied.status, 403);

    const deleteDenied = await request(app)
      .delete(`/api/invoices/${invA.id}`)
      .set('Authorization', `Bearer ${clientA.token}`);
    assert.equal(deleteDenied.status, 403);
  });
});
