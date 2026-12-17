import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Types } from 'mongoose';
import { api, createTestUser, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { Event } from '../src/models/event.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';

before(setupTestApi);
after(teardownTestApi);

test('agenda privada, ordenada y con bajas exportables', async () => {
  const path = '/api/events/mine/agenda';
  const user = await createTestUser();
  const token = tokenFor(user);
  const plan = {
    createdBy: user._id, title: 'Plan de prueba', description: 'Prueba', capacity: 4,
    startsAt: new Date('2032-03-28T00:30Z'), endsAt: new Date('2032-03-28T02:30Z'),
  };
  const event = await Event.create({ ...plan, type: 'event', status: 'published',
    group: new Types.ObjectId(), location: 'Prueba' });
  await Enrollment.create({ user: user._id, event: event._id });
  const trip = await Trip.create({ ...plan, startsAt: new Date('2032-03-27T12:00Z'),
    days: 2, price: 90, destination: 'Prueba' });
  await TripBooking.collection.insertOne({ user: user._id, trip: trip._id, status: 'pre_reserved',
    personalData: { email: 'test@example.test' } });
  assert.equal((await api(path)).status, 401);
  assert.deepEqual((await api(path, { token: tokenFor(await createTestUser()) })).body, []);
  const [first, second] = (await api(path, { token })).body;
  assert.equal(first.status, 'pre_reserved');
  assert.equal(first.personalData, undefined);
  assert.equal(second.startsAt, plan.startsAt.toISOString());
  await Event.updateOne({ _id: event._id }, { status: 'cancelled' });
  const cancelled = (await api(path, { token })).body[1];
  assert.equal(cancelled.uid, second.uid);
  assert.equal(cancelled.status, 'cancelled');
});
