import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, createTestUser, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { User } from '../src/models/user.model.js';

before(setupTestApi);
after(teardownTestApi);
const path = '/api/support';
const inbox = '/api/admin/support';
const body = { topic: 'events', subject: 'Prueba privada', description: 'No veo mi inscripción.' };

test('la incidencia es privada y solo el responsable activo puede resolverla una vez', async () => {
  const owner = tokenFor(await createTestUser());
  const other = await createTestUser();
  const stranger = tokenFor(other);
  const manager = tokenFor(await createTestUser({ role: 'admin' }));
  const agent = await createTestUser({ role: 'admin' });
  const admin = tokenFor(agent);
  const create = await api(path, { method: 'POST', token: owner,
    body: { ...body, owner: other._id, status: 'resolved', response: 'Falsa' } });
  assert.equal(create.status, 201);
  const id = create.body.id;
  const mine = async () => (await api(path, { token: owner })).body.items[0];
  assert.equal((await mine()).status, 'open');
  assert.equal((await mine()).response, undefined);
  assert.deepEqual((await api(path + '?id=' + id, { token: stranger })).body.items, []);
  assert.equal((await api(inbox, { token: stranger })).status, 403);
  const count = async () => (await api('/api/admin/notifications/count', { token: admin })).body.support;
  assert.equal(await count(), 1);
  const tickets = (await api(inbox + '?status=open', { token: manager })).body;
  assert.equal(tickets.items[0].revision, 0);
  assert.ok(!JSON.stringify(tickets).includes('@test.local'));
  const update = (token: string, patch: object) => api(inbox + '/' + id, { method: 'PATCH', token, body: patch });
  const assign = { action: 'assign', revision: 0, assignee: agent._id };
  assert.equal((await update(owner, assign)).status, 403);
  assert.equal((await update(manager, { ...assign, assignee: other._id })).status, 400);
  assert.equal((await update(manager, assign)).status, 200);
  assert.equal((await update(manager, assign)).status, 409);
  assert.equal(await count(), 0);
  assert.equal((await mine()).status, 'assigned');
  assert.equal((await mine()).assignee, undefined);
  const resolve = { action: 'resolve', revision: 1, response: 'Respuesta privada' };
  assert.equal((await update(manager, resolve)).status, 409);
  assert.equal((await update(admin, { ...resolve, response: ' ' })).status, 400);
  assert.equal((await update(admin, resolve)).status, 200);
  assert.equal((await update(admin, resolve)).status, 409);
  assert.equal((await mine()).response, resolve.response);
  assert.equal((await mine()).status, 'resolved');
  const receipts = async (token: string) => (await api('/api/receipts', { token })).body;
  assert.deepEqual(await receipts(stranger), []);
  const read = (token: string) => api('/api/receipts/' + id + '/read', { method: 'POST', token });
  assert.equal((await read(stranger)).status, 409);
  const alerts = await receipts(owner);
  assert.equal(alerts[0].support, true);
  assert.ok(!JSON.stringify(alerts).includes('privada'));
  assert.equal((await read(owner)).status, 200);
  assert.deepEqual(await receipts(owner), []);
  assert.equal((await mine()).response, resolve.response);
  await User.updateOne({ _id: agent._id }, { role: 'user' });
  assert.equal((await api(inbox, { token: admin })).status, 403);
});

test('rechaza visitantes, cuentas inactivas y entradas no válidas', async () => {
  const token = tokenFor(await createTestUser());
  assert.equal((await api(path)).status, 401);
  assert.equal((await api(path, { method: 'POST', body })).status, 401);
  const inactive = tokenFor(await createTestUser({ deactivatedAt: new Date() }));
  assert.equal((await api(path, { token: inactive })).status, 401);
  for (const invalid of [{ subject: ' ' }, { description: 'x'.repeat(2001) }, { topic: 'unknown' }]) {
    assert.equal((await api(path, { method: 'POST', token, body: { ...body, ...invalid } })).status, 400);
  }
  assert.equal((await api(path + '?page=0', { token })).status, 400);
});
