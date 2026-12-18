import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Event } from '../src/models/event.model.js';
import { Group } from '../src/models/group.model.js';
import { Trip } from '../src/models/trip.model.js';
import { User } from '../src/models/user.model.js';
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

  describe('Viajes favoritos', () => {
    test('protege, guarda sin duplicados y elimina favoritos por cuenta', async () => {
      const user = await createTestUser();
      const other = await createTestUser();
      const admin = await createTestUser({ role: 'admin' });
      const trip = await Trip.create({
        title: 'Viaje de prueba', description: 'Prueba', destination: 'Destino', days: 2,
        startsAt: new Date(Date.now() + 864e5), endsAt: new Date(Date.now() + 1728e5),
        capacity: 5, price: 100, coordinator: true, createdBy: admin._id,
        coordinatorContact: { name: 'Contacto', email: 'contacto@example.test' },
      });
      const token = tokenFor(user);
      const path = `/api/trips/${trip._id}/favorite`;
      assert.equal((await api('/api/trips/favorites')).status, 401);
      assert.equal((await api(path, { method: 'POST' })).status, 401);
      assert.equal((await api('/api/trips/invalido/favorite', { method: 'POST', token })).status, 404);
      assert.equal((await api(path, { method: 'POST', token })).status, 204);
      assert.equal((await api(path, { method: 'POST', token })).status, 204);
      const favorites = await api('/api/trips/favorites', { token });
      assert.equal(favorites.body.length, 1);
      assert.equal(favorites.body[0]._id, String(trip._id));
      assert.equal(favorites.body[0].bookedCount, 0);
      assert.equal(favorites.body[0].coordinatorContact, undefined);
      assert.deepEqual((await api('/api/trips/favorites', { token: tokenFor(other) })).body, []);
      assert.equal((await api(path, { method: 'DELETE', token })).status, 204);
      assert.deepEqual((await api('/api/trips/favorites', { token })).body, []);
      await api(path, { method: 'POST', token });
      assert.equal((await api(`/api/admin/trips/${trip._id}`, { method: 'DELETE', token: tokenFor(admin) })).status, 204);
      assert.deepEqual((await User.findById(user._id).select('+favoriteTrips').lean())?.favoriteTrips, []);
    });

    test('valida las solicitudes para compartir un viaje', async () => {
      assert.equal((await api('/api/trips/no-valido/share', { method: 'POST', body: { email: 'demo@example.test' } })).status, 404);
      const admin = await createTestUser({ role: 'admin' });
      const trip = await Trip.create({
        title: 'Viaje de prueba', description: 'Prueba', destination: 'Destino', days: 1,
        startsAt: new Date(Date.now() + 864e5), endsAt: new Date(Date.now() + 1728e5),
        capacity: 5, price: 100, createdBy: admin._id,
      });
      assert.equal((await api(`/api/trips/${trip._id}/share`, { method: 'POST', body: { email: 'incorrecto' } })).status, 400);
    });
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
