import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { api, createTestUser, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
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
