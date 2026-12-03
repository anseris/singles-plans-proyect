import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Event } from '../src/models/event.model.js';
import { Group } from '../src/models/group.model.js';
import {
  api,
  createTestUser,
  resetDatabase,
  setupTestApi,
  teardownTestApi,
  tokenFor,
} from './helpers.js';

async function createEvent(status: 'published' | 'pending' = 'published') {
  const owner = await createTestUser();
  const group = await Group.create({
    name: 'Grupo de prueba',
    description: 'Grupo para probar favoritos.',
    city: 'Madrid',
    createdBy: owner._id,
  });
  return Event.create({
    title: 'Quedada de prueba',
    description: 'Evento para probar favoritos.',
    type: 'event',
    location: 'Madrid',
    startsAt: new Date('2027-01-10T18:00:00.000Z'),
    endsAt: new Date('2027-01-10T20:00:00.000Z'),
    capacity: 10,
    group: group._id,
    createdBy: owner._id,
    status,
  });
}

describe('Eventos favoritos', () => {
  before(setupTestApi);
  after(teardownTestApi);
  beforeEach(resetDatabase);

  test('requiere iniciar sesión para consultar y guardar favoritos', async () => {
    const event = await createEvent();

    assert.equal((await api('/api/events/favorites')).status, 401);
    assert.equal((await api(`/api/events/${String(event._id)}/favorite`, { method: 'POST' })).status, 401);
  });

  test('guarda y elimina favoritos de forma idempotente y aislada por cuenta', async () => {
    const user = await createTestUser();
    const anotherUser = await createTestUser();
    const event = await createEvent();
    const token = tokenFor(user);
    const anotherToken = tokenFor(anotherUser);

    assert.equal((await api(`/api/events/${String(event._id)}/favorite`, { method: 'POST', token })).status, 204);
    assert.equal((await api(`/api/events/${String(event._id)}/favorite`, { method: 'POST', token })).status, 204);

    const favorites = await api('/api/events/favorites', { token });
    assert.equal(favorites.status, 200);
    assert.equal(favorites.body.length, 1);
    assert.equal(favorites.body[0]._id, String(event._id));
    assert.equal(favorites.body[0].title, 'Quedada de prueba');
    assert.equal(favorites.body[0].group.name, 'Grupo de prueba');
    assert.equal(favorites.body[0].isEnrolled, false);

    const otherFavorites = await api('/api/events/favorites', { token: anotherToken });
    assert.equal(otherFavorites.status, 200);
    assert.deepEqual(otherFavorites.body, []);

    assert.equal((await api(`/api/events/${String(event._id)}/favorite`, { method: 'DELETE', token })).status, 204);
    assert.deepEqual((await api('/api/events/favorites', { token })).body, []);
  });

  test('no permite guardar eventos pendientes ni identificadores inválidos', async () => {
    const user = await createTestUser();
    const token = tokenFor(user);
    const pending = await createEvent('pending');

    assert.equal((await api(`/api/events/${String(pending._id)}/favorite`, { method: 'POST', token })).status, 404);
    assert.equal((await api('/api/events/not-an-id/favorite', { method: 'POST', token })).status, 404);
  });
});
