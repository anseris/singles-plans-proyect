import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, createTestUser, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';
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
});

after(async () => {
  await teardownTestApi();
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
