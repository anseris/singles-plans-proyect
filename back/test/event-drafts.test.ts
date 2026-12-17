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
