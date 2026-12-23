import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { Types } from 'mongoose';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { cohortReport, summarize } from '../src/controllers/cohorts.controller.js';
import { day, monday, productEvents, week } from '../src/services/product-events.js';
import { User } from '../src/models/user.model.js';
import { Event } from '../src/models/event.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';
import { TripInterest } from '../src/models/trip-interest.model.js';

before(setupTestApi);
beforeEach(resetDatabase);
after(teardownTestApi);

const now = new Date();
const start = monday(now) - 7 * week;
const at = (days: number) => new Date(start + days * day);
const path = '/api/admin/cohorts';

async function fixture() {
  const people = await Promise.all(Array.from({ length: 6 }, () => createTestUser({ createdAt: at(0) })));
  const [a, b, c, d, e, f] = people.map((u) => u._id);
  const createdBy = new Types.ObjectId();
  const event = new Types.ObjectId();
  const trip = new Types.ObjectId();
  await Event.collection.insertOne({ _id: event, createdBy, status: 'published', endsAt: at(6) });
  await Trip.collection.insertOne({ _id: trip, createdBy, publication: 'published' });
  await Enrollment.collection.insertMany([
    { user: a, event, status: 'active', checkedIn: true, createdAt: at(1) },
    { user: b, event, status: 'active', absent: true, createdAt: at(2) },
    { user: c, event, status: 'active', createdAt: at(3) },
    { user: d, event, status: 'cancelled', checkedIn: true, createdAt: at(1) },
  ]);
  await TripInterest.collection.insertMany(
    [a, b, c, d, e, f].map((user) => ({ user, trip, createdAt: at(2) })),
  );
  await TripBooking.collection.insertMany([
    { user: a, trip, status: 'pre_reserved', createdAt: at(3) },
    { user: b, trip, status: 'active', createdAt: at(1) },
    { user: c, trip, status: 'cancelled', createdAt: at(4) },
    { user: d, trip, status: 'active', createdAt: at(3), activeSince: at(7) },
    { user: e, trip, status: 'active', createdAt: at(30) },
    { user: f, trip, status: 'active' },
  ]);
  return { people, a, b, c, d, e, f, event, trip };
}

test('idempotencia, seudónimos, ventanas semiabiertas y denominadores con datos incompletos', async () => {
  const { people } = await fixture();
  const events = await productEvents(people, now);
  const json = JSON.stringify(events);
  for (const user of people) {
    assert.ok(!json.includes(user.id));
    assert.ok(!json.includes(user.email));
  }
  assert.equal(events.filter((e) => e.action === 'signup').length, 6);
  assert.ok(events.every((e) => e.cohort === start));
  const result = await cohortReport(now);
  assert.deepEqual(result, await cohortReport(now));
  const [row] = result.rows;
  assert.equal(row.accounts, 6);
  assert.equal(row.missing, 1);
  assert.deepEqual(row.d7, {
    activation: { count: 3, base: 6, percent: 50 },
    repeat: { count: 2, base: 3, percent: 66.7 },
    attendance: { count: 1, base: 2, percent: 50 },
    unrecorded: 1,
    conversion: { count: 1, base: 5, percent: 20 },
    cancelled: 2,
  });
  assert.deepEqual(summarize([...events, ...events], 7), row.d7);
  assert.equal(row.d30?.activation.count, 4);
  assert.equal(row.d30?.conversion.count, 2);
  assert.equal((await cohortReport(new Date(+at(14) - 1))).rows[0].d7, null);
  assert.ok((await cohortReport(at(14))).rows[0].d7);
  assert.equal((await cohortReport(new Date(+at(37) - 1))).rows[0].d30, null);
  assert.ok((await cohortReport(at(37))).rows[0].d30);
});

test('las bajas, la retirada del interés y las correcciones se reflejan al recalcular', async () => {
  const { a, b, event, trip } = await fixture();
  await TripInterest.deleteOne({ user: a, trip });
  await Enrollment.updateOne({ user: a, event }, { checkedIn: false });
  const corrected = (await cohortReport(now)).rows[0].d7!;
  assert.deepEqual(corrected.conversion, { count: 0, base: 4, percent: 0 });
  assert.equal(corrected.attendance.base, 1);
  assert.equal(corrected.unrecorded, 2);
  await Trip.updateOne({ _id: trip }, { operation: 'cancelled' });
  await Event.updateOne({ _id: event }, { status: 'cancelled' });
  await User.updateOne({ _id: a }, { deactivatedAt: now });
  const [row] = (await cohortReport(now)).rows;
  assert.equal(row.accounts, 5);
  assert.equal(row.d7?.activation.count, 0);
  assert.equal(row.d7?.conversion.percent, null);
  assert.equal(row.d7?.attendance.percent, null);
  await User.deleteOne({ _id: b });
  const [hidden] = (await cohortReport(now)).rows;
  assert.equal(hidden.accounts, null);
  assert.equal(hidden.d7, null);
  assert.equal(hidden.missing, null);
});

test('sin altas válidas no inventa cohortes y distingue el cambio de semana UTC', async () => {
  await User.collection.insertOne({ role: 'user', email: 'sin-fecha@test.local' });
  assert.deepEqual((await cohortReport(now)).rows, []);
  await createTestUser({ createdAt: new Date(start - 1) });
  await createTestUser({ createdAt: at(0) });
  await createTestUser({ createdAt: at(-90) });
  const { rows } = await cohortReport(now);
  assert.deepEqual(
    rows.map((row) => +row.week),
    [start, start - week],
  );
  assert.ok(rows.every((row) => row.accounts === null && row.d30 === null));
});

test('solo administración activa puede leer agregados. No admite inyectar eventos', async () => {
  const { people, event, trip } = await fixture();
  const admin = await createTestUser({ role: 'admin' });
  const token = tokenFor(admin);
  assert.equal((await api(path)).status, 401);
  assert.equal((await api(path, { token: tokenFor(people[0]) })).status, 403);
  const result = await api(path, { token });
  assert.equal(result.status, 200);
  assert.equal(result.body.rows.length, 1);
  assert.equal(result.body.rows[0].accounts, 6);
  const text = JSON.stringify(result.body);
  for (const id of [event, trip, ...people.map((p) => p._id)]) assert.ok(!text.includes(String(id)));
  assert.doesNotMatch(text, /actor|subject|email|userId|@/);
  assert.equal((await api(path, { token, method: 'POST', body: { action: 'signup' } })).status, 404);
  await User.updateOne({ _id: admin._id }, { deactivatedAt: now });
  assert.equal((await api(path, { token })).status, 403);
});
