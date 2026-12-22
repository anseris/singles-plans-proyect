import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, createTestUser, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';
import { migrateTrips } from '../src/services/trip-departures.js';
import { Waitlist } from '../src/models/waitlist.model.js';
import nodemailer from 'nodemailer';
import { resetDatabase } from './helpers.js';

const future = () => ({
  startsAt: new Date(Date.now() + 864e5),
  endsAt: new Date(Date.now() + 1728e5),
});

function personalData() {
  return {
    fullName: 'Persona de prueba',
    email: 'persona@example.test',
    phone: '600000000',
    documentId: 'DOC-PRUEBA',
    birthDate: '1990-01-01',
  };
}

before(async () => {
  await setupTestApi();
  // El arranque de producción espera estos índices antes de abrir la API.
  await Promise.all([Trip.createIndexes(), TripBooking.createIndexes()]);
});

after(async () => {
  await teardownTestApi();
});

test('migración repetible, sin inferir estados operativos ni agrupar por nombre', async () => {
  await resetDatabase();
  const owner = await createTestUser();
  const data = { ...future(), title: 'Anterior', destination: 'Destino', price: 10, capacity: 2,
    description: 'Prueba', days: 2, createdBy: owner._id };
  const result = await Trip.collection.insertMany([data, { ...data }]);
  await migrateTrips();
  await migrateTrips();
  const trips = await Trip.find().lean();
  assert.equal(trips.length, 2);
  assert.notEqual(String(trips[0].seriesId), String(trips[1].seriesId));
  for (const trip of trips) {
    assert.equal(trip.publication, 'published');
    assert.equal(trip.operation, undefined);
    assert.equal(trip.modality, undefined);
    assert.equal(trip.origin, undefined);
    assert.equal(String(trip.seriesId), String(trip._id));
  }
  assert.equal((await api('/api/trips/' + result.insertedIds[0])).status, 200);
});

test('reservas, estados, cola y cancelaciones se aíslan por salida', async t => {
  await resetDatabase();
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async () => ({}) }));
  const [admin, traveler, other, waiting] = await Promise.all([
    createTestUser({ role: 'admin' }), createTestUser(), createTestUser(), createTestUser(),
  ]);
  const token = tokenFor(admin);
  const who = tokenFor(traveler);
  const path = '/api/admin/trips';
  const now = Date.now();
  const data = (day: number) => ({
    title: 'Salida de prueba', destination: 'Destino', description: 'Prueba', price: 50 + day, capacity: 2,
    startsAt: new Date(now + day * 86400000), endsAt: new Date(now + (day + 1) * 86400000),
    origin: 'Origen', modality: 'En grupo', publication: 'published', operation: 'confirmed',
  });
  const create = (body: object) => api(path, { method: 'POST', token, body });
  const first = (await create(data(1))).body;
  const linkedTripId = first._id;
  const second = (await create({ ...data(3), linkedTripId, operation: 'waitlist' })).body;
  assert.equal(first.seriesId, second.seriesId);
  assert.equal((await create({ ...data(1), linkedTripId })).status, 409);
  assert.equal((await create({ ...data(2), operation: 'inventada' })).status, 400);
  assert.equal((await create({ ...data(2), publication: 'inventada' })).status, 400);
  const url = '/api/trips/' + first._id;
  const next = '/api/trips/' + second._id;
  for (const [index, publication] of ['draft', 'archived'].entries()) {
    const hidden = (await create({ ...data(index + 6), linkedTripId, publication })).body;
    const hiddenPath = '/api/trips/' + hidden._id;
    assert.equal((await api(hiddenPath)).status, 404);
    assert.equal((await api(hiddenPath + '/bookings', { method: 'POST', token: who })).status, 404);
    assert.equal((await api(hiddenPath + '/favorite', { method: 'POST', token: who })).status, 404);
  }
  const catalog = (await api('/api/trips')).body;
  assert.equal(catalog.length, 2);
  assert.equal(catalog[0].departureCount, 2);
  const detail = (await api(url)).body;
  assert.deepEqual(detail.departures.map((entry: { _id: string }) => entry._id), [second._id]);
  assert.equal(detail.departures[0].coordinatorContact, undefined);
  const reserve = (trip: string, user = who, paymentMethod = 'simulated_card', offerId?: string) =>
    api(trip + '/bookings', { method: 'POST', token: user,
      body: { paymentMethod, personalData: personalData(), acceptedTerms: true, offerId } });
  assert.equal((await reserve(url)).status, 201);
  assert.equal((await reserve(url, tokenFor(other), 'form')).status, 201);
  assert.equal((await reserve(next)).status, 409);
  const offer = (await api(next + '/waitlist', { method: 'POST', token: who })).body;
  assert.ok(offer.offerId);
  assert.equal((await reserve(next, who, 'simulated_card', offer.offerId)).status, 201);
  assert.equal((await api(url + '/waitlist', { method: 'POST', token: tokenFor(waiting) })).body.position, 1);
  const update = (operation: string) => api(path + '/' + first._id, { method: 'PUT', token, body: { ...data(1), operation } });
  assert.equal((await update('closed')).status, 200);
  assert.equal((await reserve(url, tokenFor(waiting))).status, 409);
  assert.equal(await TripBooking.countDocuments({ trip: first._id, status: { $ne: 'cancelled' } }), 2);
  const paid = await TripBooking.findOne({ trip: first._id, user: traveler._id });
  assert.equal((await update('cancelled')).status, 200);
  assert.equal((await update('cancelled')).status, 200);
  assert.equal((await api(url)).body.operation, 'cancelled');
  assert.equal((await reserve(url)).status, 409);
  assert.equal(await TripBooking.countDocuments({ trip: first._id, status: 'cancelled' }), 2);
  assert.equal(await Waitlist.exists({ _id: 'trips:' + first._id }), null);
  assert.deepEqual((await TripBooking.findById(paid!._id))?.paidAt, paid?.paidAt);
  const notices = (await api('/api/receipts', { token: who })).body;
  assert.equal(notices.length, 1);
  assert.match(notices[0].message, /reembolso automático/);
  const read = '/api/receipts/' + notices[0].id + '/read';
  assert.equal((await api(read, { token: tokenFor(other), method: 'POST' })).status, 409);
  assert.equal((await api(read, { token: who, method: 'POST' })).status, 200);
  await update('cancelled');
  assert.deepEqual((await api('/api/receipts', { token: who })).body, []);
  const remaining = (await api('/api/trips/mine/bookings', { token: who })).body;
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].trip, second._id);
  assert.equal(remaining[0].totalPrice, 53);
  assert.equal((await api(next + '/bookings/cancel', { method: 'POST', token: who,
    body: { updatedAt: remaining[0].updatedAt } })).status, 200);
  assert.equal(await TripBooking.countDocuments({ status: 'cancelled' }), 3);
});

test('la habitación es opcional, valida disponibilidad y no expone preferencias ajenas', async () => {
  await resetDatabase();
  const user = await createTestUser();
  const other = await createTestUser();
  const admin = await createTestUser({ role: 'admin' });
  const trip = await Trip.create({
    title: 'Viaje con habitaciones',
    description: 'Prueba de preferencias',
    destination: 'Destino de prueba',
    days: 2,
    ...future(),
    capacity: 5,
    price: 100,
    createdBy: admin._id,
    rooming: {
      enabled: true,
      single: { supplement: 30, available: 1 },
      shared: { supplement: 0, available: 4 },
    },
  });
  const path = `/api/trips/${trip._id}/bookings`;

  const withoutSelection = await api(path, {
    method: 'POST',
    token: tokenFor(user),
    body: { paymentMethod: 'simulated_card', personalData: personalData(), acceptedTerms: true },
  });
  assert.equal(withoutSelection.status, 400);
  assert.match(withoutSelection.body.message, /habitaci/);

  const rejectedPreference = await api(path, {
    method: 'POST',
    token: tokenFor(user),
    body: {
      paymentMethod: 'simulated_card',
      personalData: personalData(),
      acceptedTerms: true,
      roomType: 'shared',
      roomPreference: 'x'.repeat(501),
    },
  });
  assert.equal(rejectedPreference.status, 400);
  assert.match(rejectedPreference.body.message, /preferencia de habitaci/);

  const booked = await api(path, {
    method: 'POST',
    token: tokenFor(user),
    body: {
      paymentMethod: 'simulated_card',
      personalData: personalData(),
      acceptedTerms: true,
      roomType: 'single',
      roomPreference: 'Prefiero silencio',
    },
  });
  assert.equal(booked.status, 201);
  assert.equal(booked.body.booking.totalPrice, 130);

  const second = await api(path, {
    method: 'POST',
    token: tokenFor(other),
    body: {
      paymentMethod: 'simulated_card',
      personalData: personalData(),
      acceptedTerms: true,
      roomType: 'single',
    },
  });
  assert.equal(second.status, 409);
  assert.match(second.body.message, /habitaci/);

  const publicTrip = await api(`/api/trips/${trip._id}`);
  assert.equal(publicTrip.body.rooming.enabled, true);
  assert.equal(publicTrip.body.rooming.single.remaining, 0);
  assert.equal(publicTrip.body.rooming.shared.remaining, 4);
  assert.equal(JSON.stringify(publicTrip.body).includes('Prefiero silencio'), false);

  const stored = await TripBooking.findOne({ trip: trip._id, user: user._id }).lean();
  assert.equal(stored?.room?.type, 'single');
  assert.equal(stored?.room?.preference, 'Prefiero silencio');
  assert.equal(stored?.roomTotal, 30);
  assert.equal(stored?.totalPrice, 130);

  const panel = await api(`/api/trips/mine/reservations/${String(stored?._id)}`, {
    token: tokenFor(user),
  });
  assert.equal(panel.status, 200);
  assert.deepEqual(panel.body.room, {
    type: 'single',
    preference: 'Prefiero silencio',
    supplement: 30,
  });
  assert.equal(panel.body.payment.roomTotal, 30);

  const foreignPanel = await api(`/api/trips/mine/reservations/${String(stored?._id)}`, {
    token: tokenFor(other),
  });
  assert.equal(foreignPanel.status, 404);
});

test('los viajes sin habitaciones configuradas rechazan preferencias', async () => {
  await resetDatabase();
  const admin = await createTestUser({ role: 'admin' });
  const user = await createTestUser();
  const trip = await Trip.create({
    title: 'Viaje sin habitaciones',
    description: 'Prueba',
    destination: 'Destino de prueba',
    days: 2,
    ...future(),
    capacity: 5,
    price: 80,
    createdBy: admin._id,
  });

  const response = await api(`/api/trips/${trip._id}/bookings`, {
    method: 'POST',
    token: tokenFor(user),
    body: {
      paymentMethod: 'simulated_card',
      personalData: personalData(),
      acceptedTerms: true,
      roomType: 'shared',
    },
  });
  assert.equal(response.status, 400);
  assert.match(response.body.message, /no admite selecci/);
});
