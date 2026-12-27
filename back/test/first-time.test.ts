import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Types } from 'mongoose';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { User } from '../src/models/user.model.js';
import { UserBlock } from '../src/models/user-block.model.js';
import { Event } from '../src/models/event.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';
import { activateEventSeat } from '../src/services/event-enrollment.js';

before(async () => { await setupTestApi(); });
beforeEach(resetDatabase);
after(teardownTestApi);

for (const kind of ['events', 'trips'] as const) {
  async function setup() {
    const owner = await createTestUser({ name: 'Organización' });
    const anna = await createTestUser({ name: 'Ana' });
    const luis = await createTestUser({ name: 'Luis' });
    const id = new Types.ObjectId();
    const plan = { _id: id, createdBy: owner._id, startsAt: new Date(Date.now() + 3600000),
      endsAt: new Date(Date.now() + 7200000), title: 'Excursión' };
    const people = [anna, luis];
    if (kind === 'events') {
      await Event.collection.insertOne({ ...plan, status: 'published', capacity: 10, enrolledCount: 2 });
      await Enrollment.create(people.map(person => ({ event: id, user: person._id })));
    } else {
      await Trip.collection.insertOne({ ...plan, publication: 'published', coordinator: true,
        coordinatorContact: { name: 'Nombre privado', phone: '123456789' } });
      for (const person of people) {
        await TripBooking.collection.insertOne({ trip: id, user: person._id, status: 'active',
          personalData: { fullName: 'Nombre privado' }, updatedAt: new Date(1) });
      }
    }
    const url = '/api/first-time/' + kind + '/' + id;
    const call = (person: typeof anna, body?: unknown) => api(url, {
      token: tokenFor(person), method: body ? 'PATCH' : 'GET', body,
    });
    return { call, anna, luis, owner, id, url };
  }

  test(kind + ' · guía privada, consentimiento independiente y retirada', async () => {
    const { call, anna, luis, owner, url } = await setup();
    assert.equal((await api(url)).status, 401);
    assert.equal((await call(owner)).status, 404);
    assert.equal((await call(owner, { guide: true })).status, 404);
    for (const body of [{ introduce: 'true' }, { guide: true, introduce: true },
      { introduce: true, user: anna._id }, { message: 'texto privado' }]) {
      assert.equal((await call(luis, body)).status, 400);
    }
    const initial = (await call(anna)).body;
    assert.equal(initial.guide, false);
    assert.equal(initial.introduce, false);
    assert.equal(initial.responsible, kind === 'events' ? 'Organización' : 'Coordinación del viaje');
    assert.doesNotMatch(JSON.stringify(initial), /Nombre privado|123456789/);
    if (kind === 'events') {
      await Enrollment.updateMany({}, { introductionOptIn: true });
      assert.equal((await call(luis, { introduce: true })).status, 400);
      const saved = (await call(anna, { guide: true })).body;
      assert.equal(saved.guide, true);
      assert.equal(saved.introduce, false);
      assert.deepEqual(saved.introductions, []);
      assert.equal((await call(luis)).body.guide, false);
      return;
    }
    const before = (await call(luis, { introduce: true })).body;
    assert.deepEqual(before.introductions, []);
    assert.equal((await call(anna, { guide: true })).body.introduce, false);
    assert.deepEqual((await call(luis)).body, before);
    assert.deepEqual((await call(anna)).body.introductions, []);
    const joined = (await call(anna, { introduce: true })).body;
    assert.equal(joined.guide, true);
    assert.deepEqual(joined.introductions, ['Luis']);
    assert.deepEqual((await call(luis)).body, { ...before, introductions: ['Ana'] });
    const row = await TripBooking.findOne({ user: anna._id }).lean();
    assert.ok(row);
    assert.equal('firstTimeGuide' in row, false);
    assert.equal('introductionOptIn' in row, false);
    if (kind === 'trips') assert.equal(row.updatedAt.getTime(), 1);
    assert.equal((await call(anna, { introduce: false })).body.guide, true);
    assert.deepEqual((await call(luis)).body, before);
  });

  test(kind + ' · exclusión por bloqueo, inactividad, baja y fin del plan', async () => {
    const { call, anna, luis, id } = await setup();
    if (kind === 'trips') {
      await call(anna, { introduce: true });
      await call(luis, { introduce: true });
    }
    await UserBlock.create({ blocker: anna._id, blocked: luis._id });
    assert.deepEqual((await call(anna)).body.introductions, []);
    assert.deepEqual((await call(luis)).body.introductions, []);
    await UserBlock.deleteMany({});
    await User.updateOne({ _id: anna._id }, { deactivatedAt: new Date() });
    assert.equal((await call(anna)).status, 401);
    assert.deepEqual((await call(luis)).body.introductions, []);
    await User.updateOne({ _id: anna._id }, { deactivatedAt: null });
    if (kind === 'events') {
      await Enrollment.updateOne({ user: anna._id }, { status: 'cancelled' });
    } else {
      await TripBooking.updateOne({ user: anna._id }, { status: 'pre_reserved' });
    }
    assert.equal((await call(anna, { guide: true })).status, 404);
    assert.deepEqual((await call(luis)).body.introductions, []);
    if (kind === 'events') {
      await activateEventSeat(String(id), String(anna._id));
      assert.equal((await call(anna)).body.introduce, false);
      await Event.updateOne({ _id: id }, { endsAt: new Date(0) });
    } else {
      await Trip.updateOne({ _id: id }, { endsAt: new Date(0) });
    }
    assert.equal((await call(luis)).status, 404);
    assert.equal((await call(luis, { guide: true })).status, 404);
  });
}
