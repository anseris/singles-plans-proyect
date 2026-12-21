import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Types } from 'mongoose';
import { api, createTestUser, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { Event } from '../src/models/event.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';
import { TripInterest } from '../src/models/trip-interest.model.js';

before(setupTestApi);
after(teardownTestApi);

const route = '/api/events/mine/performance';
const from = '2030-01-01T00:00:00.000Z';
const until = '2030-02-01T00:00:00.000Z';
const period = route + '?from=' + from + '&until=' + until;

test('exige organizador activo y fechas válidas y devuelve ceros para un periodo vacío', async () => {
  assert.equal((await api(period)).status, 401);
  for (const account of [await createTestUser(), await createTestUser({ superusuario: true, deactivatedAt: new Date() })]) {
    assert.equal((await api(period, { token: tokenFor(account) })).status, 403);
  }
  const token = tokenFor(await createTestUser({ superusuario: true }));
  for (const path of [route, route + '?from=mal&until=' + until, route + '?from=' + until + '&until=' + from]) {
    assert.equal((await api(path, { token })).status, 400);
  }
  const empty = await api(period, { token });
  assert.equal(empty.status, 200);
  assert.ok(Object.values(empty.body.all).every(value => value === 0));
});

test('agrega solo planes propios por inicio, cruza el interés del mismo plan y deduplica personas', async () => {
  const owner = await createTestUser({ superusuario: true, role: 'admin' });
  const other = await createTestUser({ superusuario: true });
  const base = {
    createdBy: owner._id, title: 'Prueba', description: 'Prueba', capacity: 4,
    startsAt: new Date(from), endsAt: new Date('2030-01-02T10:00Z'),
  };
  const data = { ...base, group: new Types.ObjectId(), type: 'event', location: 'Prueba', status: 'published' };
  const event = await Event.create(data);
  const foreign = await Event.create({ ...data, createdBy: other._id });
  await Event.create({ ...data, startsAt: new Date(until) });
  await Event.create({ ...data, status: 'cancelled' });
  await Event.create({ ...data, status: 'draft' });
  const tripData = { ...base, destination: 'Prueba', days: 2, price: 50, capacity: 6 };
  const trip = await Trip.create(tripData);
  await Trip.create({ ...tripData, createdBy: other._id });
  const a = await createTestUser({ favoriteEvents: [event._id, foreign._id] });
  const b = await createTestUser({ favoriteEvents: [event._id] });
  const c = await createTestUser();
  for (const person of [owner, a, b]) {
    await Enrollment.create({ event: event._id, user: person._id, status: person === b ? 'cancelled' : 'active' });
  }
  for (const person of [a, b]) await TripInterest.create({ trip: trip._id, user: person._id });
  await TripBooking.collection.insertMany([
    { trip: trip._id, user: a._id, status: 'pre_reserved' },
    { trip: trip._id, user: b._id, status: 'cancelled' },
    { trip: trip._id, user: c._id, status: 'active' },
  ]);
  const { status, body } = await api(period + '&createdBy=' + other._id, { token: tokenFor(owner) });
  assert.equal(status, 200);
  assert.deepEqual(body.all, {
    plans: 2, capacity: 10, occupied: 4, registrations: 5, cancelled: 2, preReserved: 1,
    interested: 4, converted: 2, participants: 2, returning: 1,
  });
  assert.equal(body.cancelledEvents, 1);
  assert.equal(body.event.converted, 1);
  assert.equal(body.trip.returning, 0);
  assert.equal(body.trip.registrations, 3);
  assert.ok(!JSON.stringify(body).includes(String(a._id)));
});
