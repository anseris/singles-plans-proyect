import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { Event } from '../src/models/event.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Group } from '../src/models/group.model.js';
import { GroupMembership } from '../src/models/group-membership.model.js';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';

before(async () => {
  await setupTestApi();
});

after(async () => {
  await teardownTestApi();
});

beforeEach(async () => {
  await resetDatabase();
});

function futureDate(hoursFromNow: number): string {
  return new Date(Date.now() + hoursFromNow * 3_600_000).toISOString();
}

async function createOwnedGroup(userId: unknown) {
  const group = await Group.create({
    name: `Grupo ${String(userId).slice(-4)}`,
    description: 'Grupo de prueba',
    city: 'Madrid',
    plan: 'standard',
    status: 'active',
    createdBy: userId,
  });
  await GroupMembership.create({ group: group._id, user: userId, role: 'owner' });
  return group;
}

function eventPayload(groupId: string, overrides: Record<string, unknown> = {}) {
  return {
    title: 'Evento de prueba',
    description: '<p>Descripción de prueba</p>',
    type: 'event',
    location: 'Madrid',
    meetingPoint: {
      name: 'Plaza Mayor',
      address: 'Plaza Mayor, Madrid',
      placeId: 'test-place',
      latitude: 40.415,
      longitude: -3.707,
    },
    interests: ['senderismo'],
    ageRange: null,
    timeOfDay: 'afternoon',
    startsAt: futureDate(24),
    endsAt: futureDate(26),
    price: 0,
    capacity: 10,
    imageUrl: '',
    groupId,
    ...overrides,
  };
}

test('una quedada conserva el origen privado y exige permiso y un evento publicado finalizado', async () => {
  const owner = await createTestUser({ superusuario: true });
  const other = await createTestUser({ superusuario: true });
  const group = await createOwnedGroup(owner._id);
  const otherGroup = await createOwnedGroup(other._id);
  const source = await Event.create({
    ...eventPayload(String(group._id)), group: group._id, createdBy: owner._id,
    status: 'published', startsAt: futureDate(-3), endsAt: futureDate(-1),
  });
  const token = tokenFor(owner);
  const create = (user = owner, target = group) => api('/api/events', {
    method: 'POST', token: tokenFor(user),
    body: eventPayload(String(target._id), { status: 'draft', reunionOf: String(source._id) }),
  });
  assert.equal((await create(other, otherGroup)).status, 403);
  const draft = await create();
  assert.equal(draft.status, 201);
  const detail = await api(`/api/events/${draft.body._id}/details`, { token });
  assert.equal(detail.body.reunionOf, String(source._id));
  assert.equal(await Enrollment.countDocuments({ event: draft.body._id }), 0);
  assert.equal((await Event.findById(draft.body._id).lean())?.reunionOf, undefined);
  await Event.updateOne({ _id: source._id }, { status: 'cancelled' });
  assert.equal((await create()).status, 403);
  await Event.updateOne({ _id: source._id }, { status: 'published', endsAt: futureDate(1) });
  assert.equal((await create()).status, 403);
});

test('la publicación invita una vez, solo con asistencia y consentimiento en ese muro', async () => {
  const owner = await createTestUser({ superusuario: true });
  const admin = tokenFor(await createTestUser({ role: 'admin' }));
  const group = await createOwnedGroup(owner._id);
  const source = await Event.create({
    ...eventPayload(String(group._id)), group: group._id, createdBy: owner._id,
    status: 'published', startsAt: futureDate(-3), endsAt: futureDate(-1),
  });
  const [yes, no, absent, withdraw] = await Promise.all(Array.from({ length: 4 }, () => createTestUser()));
  for (const user of [yes, no, absent, withdraw]) {
    await Enrollment.create({ user: user._id, event: source._id, checkedIn: user !== absent });
  }
  const preference = (user: typeof yes, enabled: boolean) =>
    api(`/api/posts/events/${source._id}/reunion-notices`, {
      method: 'PATCH', token: tokenFor(user), body: { enabled },
    });
  const wall = () => api('/api/posts?experience=event:' + source._id, { token: tokenFor(yes) });
  assert.equal((await wall()).body.plan.reunionOptIn, false);
  assert.equal((await preference(absent, true)).status, 404);
  assert.equal((await preference(yes, true)).status, 200);
  assert.equal((await wall()).body.plan.reunionOptIn, true);
  assert.equal((await preference(withdraw, true)).status, 200);
  const created = await api('/api/events', {
    method: 'POST', token: tokenFor(owner),
    body: eventPayload(String(group._id), { reunionOf: String(source._id) }),
  });
  assert.equal(created.status, 201);
  const id = created.body._id;
  const notices = async (user: typeof yes) => (await api('/api/receipts', { token: tokenFor(user) })).body
    .filter((notice: { eventId: string }) => notice.eventId === id);
  assert.deepEqual(await notices(yes), []);
  const publish = () => api('/api/admin/events/' + id, {
    method: 'PATCH', token: admin, body: { status: 'published' },
  });
  const published = await publish();
  assert.equal(published.status, 200);
  assert.equal(published.body.reunionUnreadBy, undefined);
  assert.equal((await notices(yes)).length, 1);
  assert.equal(await Enrollment.countDocuments({ event: id, user: yes._id }), 0);
  assert.equal((await preference(no, true)).status, 200);
  assert.deepEqual(await notices(no), []);
  assert.equal((await notices(withdraw)).length, 1);
  await preference(withdraw, false);
  assert.deepEqual(await notices(withdraw), []);
  assert.equal((await api('/api/receipts/' + id + '/read', { method: 'POST', token: tokenFor(yes) })).status, 200);
  await publish();
  assert.deepEqual(await notices(yes), []);
  assert.deepEqual(await notices(no), []);

  const direct = await api('/api/admin/events', {
    method: 'POST', token: admin,
    body: eventPayload(String(group._id), { reunionOf: String(source._id) }),
  });
  assert.equal(direct.status, 201);
  assert.equal(direct.body.reunionUnreadBy, undefined);
  assert.equal(direct.body.reunionOf, undefined);
  const invited = (await api('/api/receipts', { token: tokenFor(yes) })).body;
  assert.ok(invited.some((notice: { eventId: string }) => notice.eventId === direct.body._id));
  const optedOut = (await api('/api/receipts', { token: tokenFor(withdraw) })).body;
  assert.ok(!optedOut.some((notice: { eventId: string }) => notice.eventId === direct.body._id));
});

test('un borrador se guarda privado, sin asistentes ni publicación', async () => {
  const owner = await createTestUser({ name: 'Organizadora', superusuario: true });
  const group = await createOwnedGroup(owner._id);
  const token = tokenFor(owner);

  const created = await api('/api/events', {
    method: 'POST',
    token,
    body: eventPayload(String(group._id), { status: 'draft' }),
  });

  assert.equal(created.status, 201);
  assert.equal(created.body.status, 'draft');
  assert.equal(created.body.enrolledCount ?? 0, 0);

  const inDb = await Event.findById(created.body._id).lean();
  assert.equal(inDb?.status, 'draft');
  assert.equal(await Enrollment.countDocuments({ event: created.body._id }), 0);

  const mine = await api('/api/events/mine', { token });
  assert.equal(mine.status, 200);
  assert.ok(mine.body.created.some((event: { _id: string }) => String(event._id) === String(created.body._id)));

  const publicList = await api('/api/events?section=events');
  assert.equal(publicList.status, 200);
  assert.equal(publicList.body.some((event: { _id: string }) => String(event._id) === String(created.body._id)), false);

  const detail = await api(`/api/events/${created.body._id}/details`, { token });
  assert.equal(detail.status, 200);
  assert.equal(detail.body.status, 'draft');
  assert.equal(detail.body.isCreator, true);

  const other = await createTestUser({ name: 'Otra persona' });
  const otherDetail = await api(`/api/events/${created.body._id}/details`, { token: tokenFor(other) });
  assert.equal(otherDetail.status, 404);
});

test('publicar un borrador lo envía a aprobación e inscribe al creador', async () => {
  const owner = await createTestUser({ name: 'Organizadora', superusuario: true });
  const group = await createOwnedGroup(owner._id);
  const token = tokenFor(owner);

  const created = await api('/api/events', {
    method: 'POST',
    token,
    body: eventPayload(String(group._id), { status: 'draft' }),
  });
  assert.equal(created.status, 201);

  const published = await api(`/api/events/${created.body._id}`, {
    method: 'PATCH',
    token,
    body: eventPayload(String(group._id), { status: 'pending', title: 'Evento publicado' }),
  });

  assert.equal(published.status, 200);
  assert.equal(published.body.status, 'pending');
  assert.equal(published.body.title, 'Evento publicado');

  const inDb = await Event.findById(created.body._id).lean();
  assert.equal(inDb?.status, 'pending');
  assert.equal(inDb?.enrolledCount, 1);
  assert.equal(await Enrollment.countDocuments({ event: created.body._id, user: owner._id, status: 'active' }), 1);
});

test('un evento publicado no puede volver a borrador por la ruta comunitaria', async () => {
  const owner = await createTestUser({ name: 'Organizadora', superusuario: true });
  const group = await createOwnedGroup(owner._id);
  const token = tokenFor(owner);

  const created = await api('/api/events', {
    method: 'POST',
    token,
    body: eventPayload(String(group._id)),
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.status, 'pending');

  const attempt = await api(`/api/events/${created.body._id}`, {
    method: 'PATCH',
    token,
    body: eventPayload(String(group._id), { status: 'draft' }),
  });

  assert.equal(attempt.status, 400);
  const inDb = await Event.findById(created.body._id).lean();
  assert.equal(inDb?.status, 'pending');
});
