import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { SpontaneousPlan } from '../src/models/spontaneous-plan.model.js';
import { UserReport } from '../src/models/user-report.model.js';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';

before(async () => {
  await setupTestApi();
});

beforeEach(async () => {
  await resetDatabase();
});

after(async () => {
  await teardownTestApi();
});

function future(minutes: number): string {
  return new Date(Date.now() + minutes * 60 * 1000).toISOString();
}

test('plan espontáneo: crear, listar, caducar y cancelar', async () => {
  const owner = await createTestUser({ name: 'Ana' });
  const other = await createTestUser({ name: 'Luis', email: 'luis@test.local' });
  const ownerToken = tokenFor(owner);
  const otherToken = tokenFor(other);

  const created = await api('/api/spontaneous-plans', {
    method: 'POST',
    token: ownerToken,
    body: { activity: 'Café y paseo', zone: 'Malasaña', startsAt: future(30), capacity: 4 },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.activity, 'Café y paseo');
  assert.equal(created.body.zone, 'Malasaña');
  assert.equal(created.body.capacity, 4);
  assert.equal(created.body.isMine, true);
  assert.ok(created.body.expiresAt);

  const listed = await api('/api/spontaneous-plans', { token: otherToken });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.items.length, 1);
  assert.equal(listed.body.items[0]._id, created.body._id);
  assert.equal(listed.body.items[0].createdBy.name, 'Ana');
  assert.equal(listed.body.items[0].isMine, false);

  const forbidden = await api(`/api/spontaneous-plans/${created.body._id}/cancel`, {
    method: 'POST',
    token: otherToken,
  });
  assert.equal(forbidden.status, 403);

  const cancelled = await api(`/api/spontaneous-plans/${created.body._id}/cancel`, {
    method: 'POST',
    token: ownerToken,
  });
  assert.equal(cancelled.status, 200);

  const afterCancel = await api('/api/spontaneous-plans');
  assert.deepEqual(afterCancel.body.items, []);
});

test('plan espontáneo: validaciones y caducidad automática', async () => {
  const user = await createTestUser();
  const token = tokenFor(user);

  const missing = await api('/api/spontaneous-plans', {
    method: 'POST', token, body: { activity: '', zone: 'Centro', startsAt: future(10), capacity: 3 },
  });
  assert.equal(missing.status, 400);

  const past = await api('/api/spontaneous-plans', {
    method: 'POST', token, body: { activity: 'Tapeo', zone: 'Centro', startsAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(), capacity: 3 },
  });
  assert.equal(past.status, 400);

  const badCapacity = await api('/api/spontaneous-plans', {
    method: 'POST', token, body: { activity: 'Tapeo', zone: 'Centro', startsAt: future(10), capacity: 0 },
  });
  assert.equal(badCapacity.status, 400);

  const noAuth = await api('/api/spontaneous-plans', {
    method: 'POST', body: { activity: 'Tapeo', zone: 'Centro', startsAt: future(10), capacity: 3 },
  });
  assert.equal(noAuth.status, 401);

  // Caducado: no aparece en listado.
  await SpontaneousPlan.create({
    activity: 'Plan pasado',
    zone: 'Centro',
    startsAt: new Date(Date.now() - 4 * 60 * 60 * 1000),
    expiresAt: new Date(Date.now() - 60 * 60 * 1000),
    capacity: 3,
    createdBy: user._id,
    status: 'active',
  });
  const listed = await api('/api/spontaneous-plans');
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.items, []);
});

test('plan espontáneo: denunciar crea reporte y bloquea abuso', async () => {
  const owner = await createTestUser({ name: 'Creador' });
  const reporter = await createTestUser({ name: 'Reporta', email: 'reporta@test.local' });
  const ownerToken = tokenFor(owner);
  const reporterToken = tokenFor(reporter);

  const created = await api('/api/spontaneous-plans', {
    method: 'POST',
    token: ownerToken,
    body: { activity: 'Partida rápida', zone: 'Chamberí', startsAt: future(20), capacity: 6 },
  });
  assert.equal(created.status, 201);

  const own = await api(`/api/spontaneous-plans/${created.body._id}/report`, {
    method: 'POST', token: ownerToken, body: { reason: 'Motivo' },
  });
  assert.equal(own.status, 400);

  const report = await api(`/api/spontaneous-plans/${created.body._id}/report`, {
    method: 'POST', token: reporterToken, body: { reason: 'Contenido inapropiado' },
  });
  assert.equal(report.status, 201);
  const stored = await UserReport.find({ reporter: reporter._id, reported: owner._id }).lean();
  assert.equal(stored.length, 1);
  assert.match(String(stored[0]?.reason), /Plan espontáneo/);

  const missingReason = await api(`/api/spontaneous-plans/${created.body._id}/report`, {
    method: 'POST', token: reporterToken, body: { reason: '   ' },
  });
  assert.equal(missingReason.status, 400);

  const notFound = await api(`/api/spontaneous-plans/${new mongoose.Types.ObjectId().toString()}/report`, {
    method: 'POST', token: reporterToken, body: { reason: 'Motivo' },
  });
  assert.equal(notFound.status, 404);
});
