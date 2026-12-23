import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  api,
  createTestUser,
  setupTestApi,
  teardownTestApi,
  tokenFor,
  resetDatabase,
} from './helpers.js';
import { Circle } from '../src/models/circle.model.js';
import { Follow } from '../src/models/follow.model.js';
import { Event } from '../src/models/event.model.js';
import { User } from '../src/models/user.model.js';
import { UserBlock } from '../src/models/user-block.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';
before(async () => {
  await setupTestApi();
});
after(teardownTestApi);
beforeEach(resetDatabase);
const url = '/api/circles';
const read = async (token: string) => (await api(url, { token })).body;
async function setup() {
  const a = await createTestUser({ name: 'Ana' }),
    b = await createTestUser({ name: 'Luis', email: 'b@test.local' }),
    c = await createTestUser({ email: 'c@test.local' });
  const owner = tokenFor(a),
    guest = tokenFor(b),
    other = tokenFor(c);
  await Follow.create({ follower: b._id, followed: a._id, status: 'accepted' });
  const id = (
    await api(url, {
      token: owner,
      method: 'POST',
      body: { name: 'Senderismo' },
    })
  ).body.id;
  const act = async (
    token: string,
    action: string,
    target?: string,
    yes?: boolean,
  ) =>
    (
      await api(url + '/' + id, {
        token,
        method: 'POST',
        body: { action, target, yes },
      })
    ).status;
  assert.equal(await act(owner, 'invite', String(b._id)), 204);
  const invite = (await read(guest)).invitations[0].invite;
  return { a, b, c, owner, guest, other, id, act, invite };
}
test('Círculos privados, revocación, reenvío y caducidad', async () => {
  const { b, c, owner, guest, other, id, act, invite } = await setup();
  assert.equal((await api(url)).status, 401);
  assert.equal(await act(owner, 'invite', String(c._id)), 403);
  assert.equal(await act(other, 'accept', invite), 404);
  assert.equal(await act(guest, 'propose', 'event:123'), 403);
  assert.equal((await read(guest)).circles.length, 0);
  assert.equal(await act(owner, 'remove', invite), 204);
  assert.equal(await act(owner, 'invite', String(b._id)), 204);
  assert.equal(await act(guest, 'accept', invite), 404);
  const fresh = (await read(guest)).invitations[0].invite;
  await Circle.updateOne(
    { _id: id },
    { $set: { 'members.0.expiresAt': new Date(0) } },
  );
  assert.equal(await act(guest, 'accept', fresh), 404);
  assert.equal((await read(guest)).invitations.length, 0);
});
test('Solo se comparte la propuesta y votar no inscribe. Bloqueo y baja retiran acceso', async () => {
  const { a, b, owner, guest, other, act, invite, id } = await setup();
  const data = { createdBy: a._id, startsAt: new Date(Date.now() + 3600000) };
  const e = await Event.collection.insertOne({
    ...data,
    title: 'Paseo',
    status: 'published',
  });
  const t = await Trip.collection.insertOne({
    ...data,
    title: 'Viaje privado',
    publication: 'published',
  });
  await User.updateOne(
    { _id: a._id },
    { $set: { favoriteEvents: [e.insertedId] } },
  );
  await TripBooking.collection.insertOne({
    user: a._id,
    trip: t.insertedId,
    status: 'active',
  });
  assert.equal((await read(owner)).options.length, 2);
  const key = 'event:' + e.insertedId;
  assert.equal(await act(owner, 'propose', key), 204);
  assert.equal(await act(guest, 'accept', invite), 204);
  const view = await read(guest);
  assert.deepEqual(view.options, []);
  assert.ok(!JSON.stringify(view).includes(String(t.insertedId)));
  assert.equal(await act(guest, 'propose', 'trip:' + t.insertedId), 403);
  assert.equal(await act(guest, 'remove', invite), 403);
  const p = view.circles[0].proposals[0].id;
  assert.equal(await act(other, 'vote', p, true), 404);
  assert.equal(await act(guest, 'vote', p, true), 204);
  assert.equal(await act(guest, 'vote', p, false), 204);
  const tally = (await read(owner)).circles[0].proposals[0];
  assert.equal(tally.yes, 0);
  assert.equal(tally.no, 1);
  assert.equal(await Enrollment.countDocuments(), 0);
  assert.equal(await TripBooking.countDocuments(), 1);
  await UserBlock.create({ blocker: b._id, blocked: a._id });
  assert.deepEqual((await read(guest)).circles, []);
  assert.equal(await act(guest, 'vote', p, true), 404);
  assert.equal((await read(owner)).circles[0].proposals[0].no, 0);
  await UserBlock.deleteMany({});
  assert.equal(await act(guest, 'leave'), 204);
  assert.equal((await read(owner)).circles[0].proposals[0].no, 0);
  assert.equal(await act(guest, 'vote', p, true), 404);
  await Circle.updateOne(
    { _id: id },
    { $set: { 'proposals.0.expiresAt': new Date(0) } },
  );
  assert.equal(await act(owner, 'vote', p, true), 404);
  assert.deepEqual((await read(owner)).circles[0].proposals, []);
});
