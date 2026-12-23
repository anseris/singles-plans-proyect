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


test('gesti?n interna: prioridad, vencimiento, notas, reapertura auditada, filtros/m?tricas y concurrencia', async () => {
  const owner = tokenFor(await createTestUser());
  const outsider = tokenFor(await createTestUser());
  const adminA = await createTestUser({ role: 'admin', name: 'Admin A' });
  const adminB = await createTestUser({ role: 'admin', name: 'Admin B' });
  const tokenA = tokenFor(adminA);
  const tokenB = tokenFor(adminB);

  const create = await api(path, { method: 'POST', token: owner,
    body: { topic: 'payments', subject: 'Cobro duplicado', description: 'He visto un cargo duplicado.' } });
  assert.equal(create.status, 201);
  const id = create.body.id as string;

  // Usuario ajeno no puede usar la bandeja ni actualizar.
  assert.equal((await api(inbox, { token: outsider })).status, 403);
  assert.equal((await api(inbox + '/' + id, { method: 'PATCH', token: outsider, body: { action: 'assign', revision: 0, assignee: adminA._id } })).status, 403);

  // Admin A asigna.
  const assign = (token: string, revision: number, assignee: unknown) =>
    api(inbox + '/' + id, { method: 'PATCH', token, body: { action: 'assign', revision, assignee } });
  assert.equal((await assign(tokenA, 0, adminA._id)).status, 200);

  // Prioridad interna y vencimiento objetivo.
  const patch = (token: string, body: Record<string, unknown>) =>
    api(inbox + '/' + id, { method: 'PATCH', token, body });
  assert.equal((await patch(tokenA, { action: 'priority', revision: 1, priority: 'urgent' })).status, 200);
  assert.equal((await patch(tokenA, { action: 'due', revision: 2, dueAt: '2030-01-15' })).status, 200);

  // Nota de gesti?n separada (interna).
  assert.equal((await patch(tokenA, { action: 'note', revision: 3, note: 'Llamar al proveedor de pagos.' })).status, 200);

  // Filtros y m?tricas (sin datos personales).
  const filtered = await api(inbox + '?status=assigned&priority=urgent&assignee=' + adminA._id + '&due=scheduled', { token: tokenA });
  assert.equal(filtered.status, 200);
  assert.equal(filtered.body.items.some((item: any) => item._id === id), true);
  const item = filtered.body.items.find((t: any) => t._id === id);
  assert.equal(item.priority, 'urgent');
  assert.ok(String(item.dueAt).startsWith('2030-01-15'));
  assert.equal(item.managementNotes.length, 1);
  assert.equal(item.managementNotes[0].text, 'Llamar al proveedor de pagos.');
  assert.ok(filtered.body.metrics);
  assert.equal(typeof filtered.body.metrics.total, 'number');
  assert.equal(typeof filtered.body.metrics.avgResponseHours === 'number' || filtered.body.metrics.avgResponseHours === null, true);
  assert.equal(JSON.stringify(filtered.body.metrics).includes('@test.local'), false);
  assert.equal(JSON.stringify(filtered.body.metrics).includes('Admin A'), false);

  // El usuario no ve notas internas ni prioridad/gesti?n.
  const mine = (await api(path + '?id=' + id, { token: owner })).body.items[0];
  assert.equal(mine.priority, undefined);
  assert.equal(mine.dueAt, undefined);
  assert.equal(mine.managementNotes, undefined);
  assert.equal(mine.audit, undefined);

  // Dos admins simult?neos: ambos intentan resolver con la misma revisi?n.
  const resolve = (token: string, revision: number) =>
    patch(token, { action: 'resolve', revision, response: 'Hemos revisado el cobro duplicado.' });
  const [r1, r2] = await Promise.all([resolve(tokenA, 4), resolve(tokenB, 4)]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  // Reapertura auditada.
  const afterResolve = (await api(inbox + '?id=' + id, { token: tokenA })).body.items[0];
  assert.equal(afterResolve.status, 'resolved');
  assert.equal((await patch(tokenB, { action: 'reopen', revision: afterResolve.revision, reason: 'Falta adjuntar justificante.' })).status, 200);

  const reopened = (await api(inbox + '?id=' + id, { token: tokenA })).body.items[0];
  assert.equal(reopened.status, 'assigned');
  assert.equal(reopened.response, undefined);
  const reopenAudit = reopened.audit.filter((entry: any) => entry.action === 'reopened');
  assert.equal(reopenAudit.length, 1);
  assert.equal(reopenAudit[0].meta, 'Falta adjuntar justificante.');
  assert.equal(String(reopenAudit[0].by), String(adminB._id));

  // El usuario ajeno sigue sin poder reabrir ni tocar la incidencia.
  assert.equal((await patch(outsider, { action: 'reopen', revision: reopened.revision, reason: 'No' })).status, 403);
});
