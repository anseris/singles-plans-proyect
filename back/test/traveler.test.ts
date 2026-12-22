import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { api, createTestUser, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { taskNotices } from '../src/services/trip-tasks.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';

let directory = '';

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'trip-documents-'));
  process.env['TRIP_DOCUMENTS_DIR'] = directory;
  await setupTestApi();
});
after(async () => {
  await teardownTestApi();
  delete process.env['TRIP_DOCUMENTS_DIR'];
  await rm(directory, { recursive: true, force: true });
});

function upload(name: string, kind: string, content: string, type = 'application/pdf') {
  const form = new FormData();
  form.set('name', name);
  form.set('kind', kind);
  form.set('file', new Blob([content], { type }), 'archivo');
  return form;
}

test('lista común por salida, avisos y progreso privados por reserva', async () => {
  const owner = await createTestUser();
  const other = await createTestUser();
  const admin = await createTestUser({ role: 'admin' });
  const trip = await Trip.create({
    title: 'Salida de prueba', description: 'Prueba', destination: 'Destino', days: 2,
    startsAt: new Date(Date.now() + 864e5), endsAt: new Date(Date.now() + 1728e5),
    capacity: 5, price: 100, createdBy: admin._id,
  });
  const data = {
    trip: trip._id, paymentMethod: 'form', acceptedTerms: true,
    basePrice: 100, insuranceTotal: 0, busTotal: 0, totalPrice: 100,
    personalData: { fullName: 'Prueba', email: 'test@example.test', phone: '600000000',
      documentId: 'DOC-PRUEBA', birthDate: new Date('1990-01-01') },
  };
  const a = await TripBooking.create({ ...data, user: owner._id, status: 'active' });
  const b = await TripBooking.create({ ...data, user: other._id, status: 'pre_reserved' });
  const panel = '/api/trips/mine/reservations/';
  const path = '/api/admin/trips/' + trip._id + '/checklist';
  const token = tokenFor(owner);
  const staff = tokenFor(admin);
  const second = tokenFor(other);
  assert.deepEqual((await api(panel + a._id, { token })).body.checklist, []);
  assert.equal((await api(path, { token })).status, 403);
  const empty = (await api(path, { token: staff })).body;
  assert.deepEqual(empty, { revision: null, tasks: [] });
  const task = { title: 'Revisar bono', dueDate: '2099-01-01', documentKind: 'voucher' };
  const body = { ...empty, tasks: [task] };
  assert.equal((await api(path, { method: 'PUT', token, body })).status, 403);
  const save = (body: unknown) => api(path, { method: 'PUT', token: staff, body });
  assert.equal((await save({ ...body, tasks: [{ ...task, dueDate: '2099-02-31' }] })).status, 400);
  assert.equal((await save({ ...body, tasks: [{ ...task, documentId: 'DOC-PRUEBA' }] })).status, 400);
  const saved = await save(body);
  assert.equal(saved.status, 200);
  assert.equal((await save(body)).status, 409);
  const current = saved.body.tasks[0];
  const url = panel + a._id + '/tasks/' + current.id;
  const toggle = (token: string, done: boolean) => api(url, { method: 'PATCH', token, body: { done } });
  assert.equal((await toggle(second, true)).status, 404);
  assert.equal((await toggle(staff, true)).status, 404);
  const notices = async (token: string) => (await api('/api/receipts', { token })).body.filter((n: any) => n.reservationId);
  const [notice] = await notices(token);
  assert.equal(notice.reservationId, String(a._id));
  const read = '/api/receipts/' + notice.id + '/read';
  assert.equal((await api(read, { token: second, method: 'POST' })).status, 409);
  assert.equal((await api(read, { token, method: 'POST' })).status, 200);
  assert.deepEqual(await notices(token), []);
  const date = new Date('2098-12-31T23:30:00Z');
  assert.equal((await taskNotices(String(owner._id), 'UTC', date)).length, 0);
  assert.equal((await taskNotices(String(owner._id), 'Europe/Madrid', date)).length, 1);
  assert.equal((await save({ ...saved.body, tasks: [{ ...current, title: 'Revisar el bono' }] })).status, 200);
  assert.equal((await notices(token)).length, 1);
  assert.equal((await toggle(token, true)).status, 200);
  assert.equal((await toggle(token, true)).status, 200);
  assert.deepEqual(await notices(token), []);
  const mine = (await api(panel + a._id, { token })).body;
  assert.equal(mine.checklist[0].done, true);
  assert.equal(mine.trip.checklist, undefined);
  assert.equal(mine.updatedAt, a.updatedAt.toISOString());
  assert.equal((await api(panel + b._id, { token: second })).body.checklist[0].done, false);
  assert.equal((await notices(second)).length, 1);
  const detail = await api('/api/admin/bookings/' + a._id, { token: staff });
  assert.equal(detail.body.personalData.documentId, undefined);
  assert.equal(detail.body.completedTasks, undefined);
  assert.equal((await api('/api/trips/' + trip._id)).body.checklist, undefined);
  assert.equal((await toggle(token, false)).status, 200);
  assert.equal((await api(panel + a._id, { token })).body.checklist[0].done, false);
  await TripBooking.updateOne({ _id: a._id }, { status: 'cancelled' });
  assert.deepEqual(await notices(token), []);
  assert.equal((await toggle(token, true)).status, 404);
  const latest = (await api(path, { token: staff })).body;
  assert.equal((await save({ revision: latest.revision, tasks: [] })).status, 200);
  assert.deepEqual((await api(panel + b._id, { token: second })).body.checklist, []);
  assert.deepEqual(await notices(second), []);
});

test('el panel del viajero es privado y centraliza pagos, bonos, documentos y coordinador', async () => {
  const owner = await createTestUser();
  const other = await createTestUser();
  const admin = await createTestUser({ role: 'admin' });
  const trip = await Trip.create({
    title: 'Escapada de prueba', description: 'Prueba', destination: 'Destino', days: 2,
    startsAt: new Date(Date.now() + 864e5), endsAt: new Date(Date.now() + 1728e5),
    capacity: 5, price: 100, coordinator: true, createdBy: admin._id,
    coordinatorContact: { name: 'Coordinadora Prueba', phone: '+34 600 000 000', email: 'coordina@example.test' },
    itinerary: [{ title: 'Día 1', description: 'Llegada' }],
  });
  const booking = await TripBooking.create({
    trip: trip._id, user: owner._id, status: 'pre_reserved', paymentMethod: 'form', acceptedTerms: true,
    basePrice: 100, insuranceTotal: 0, busTotal: 0, totalPrice: 100,
    personalData: {
      fullName: 'Persona de prueba', email: 'persona@example.test', phone: '600000000',
      documentId: 'DOC-PRUEBA', birthDate: new Date('1990-01-01'),
    },
  });
  const panel = `/api/trips/mine/reservations/${booking._id}`;

  assert.equal((await api(panel)).status, 401);
  assert.equal((await api(panel, { token: tokenFor(other) })).status, 404);
  assert.equal((await api('/api/trips/mine/reservations', { token: tokenFor(other) })).body.length, 0);

  const mine = await api('/api/trips/mine/reservations', { token: tokenFor(owner) });
  assert.equal(mine.body.length, 1);
  assert.equal(mine.body[0].paid, false);

  const pdf = '%PDF-1.4 contenido de prueba';
  const adminPath = `/api/admin/bookings/${booking._id}/documents`;
  assert.equal((await api(adminPath, { method: 'POST', token: tokenFor(owner), form: upload('Bono', 'voucher', pdf) })).status, 403);
  assert.equal((await api(adminPath, { method: 'POST', token: tokenFor(admin), form: upload('Falso', 'voucher', 'no es pdf') })).status, 400);
  assert.equal((await api(adminPath, { method: 'POST', token: tokenFor(admin), form: upload('Bono', 'otro', pdf) })).status, 400);
  assert.equal((await api(adminPath, { method: 'POST', token: tokenFor(admin), form: upload('Bono', 'voucher', pdf, 'text/html') })).status, 400);
  const created = await api(adminPath, { method: 'POST', token: tokenFor(admin), form: upload('Bono de hotel', 'voucher', pdf) });
  assert.equal(created.status, 201);
  assert.equal((await readdir(directory)).length, 1);

  const view = await api(panel, { token: tokenFor(owner) });
  assert.equal(view.status, 200);
  assert.equal(view.body.payment.status, 'pending');
  assert.equal(view.body.payment.totalPrice, 100);
  assert.equal(view.body.trip.itinerary[0].title, 'Día 1');
  assert.deepEqual(view.body.coordinator, {
    name: 'Coordinadora Prueba', phone: '+34 600 000 000', email: 'coordina@example.test',
  });
  assert.equal(view.body.trip.coordinatorContact, undefined);
  assert.equal(view.body.documents.length, 1);
  assert.equal(view.body.documents[0].fileName, undefined);
  assert.equal(JSON.stringify(view.body).includes('DOC-PRUEBA'), false);

  const file = `${panel}/documents/${created.body.id}`;
  assert.equal((await api(file)).status, 401);
  assert.equal((await api(file, { token: tokenFor(other) })).status, 404);
  const download = await api(file, { token: tokenFor(owner) });
  assert.equal(download.status, 200);
  assert.equal(download.body, pdf);

  const publicTrip = await api(`/api/trips/${trip._id}`);
  assert.equal(publicTrip.body.coordinatorContact, undefined);
  assert.equal(JSON.stringify((await api('/api/trips')).body).includes('coordina@example.test'), false);

  await TripBooking.updateOne({ _id: booking._id }, { status: 'active', paidAt: new Date() });
  assert.equal((await api(panel, { token: tokenFor(owner) })).body.payment.status, 'paid');

  assert.equal((await api(`${adminPath}/${created.body.id}`, { method: 'DELETE', token: tokenFor(owner) })).status, 403);
  assert.equal((await api(`${adminPath}/${created.body.id}`, { method: 'DELETE', token: tokenFor(admin) })).status, 200);
  assert.equal((await readdir(directory)).length, 0);
  assert.equal((await api(file, { token: tokenFor(owner) })).status, 404);

  await TripBooking.updateOne({ _id: booking._id }, { status: 'cancelled' });
  assert.equal((await api(panel, { token: tokenFor(owner) })).status, 404);
});
