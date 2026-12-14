import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Event } from '../src/models/event.model.js';
import { Group } from '../src/models/group.model.js';
import { GroupMembership } from '../src/models/group-membership.model.js';
import { Trip } from '../src/models/trip.model.js';
import { TripCategory } from '../src/models/trip-category.model.js';
import { TripInsurancePlan } from '../src/models/trip-insurance.model.js';
import {
  api,
  createTestUser,
  resetDatabase,
  setupTestApi,
  teardownTestApi,
  tokenFor,
} from './helpers.js';

async function createEvent(status: 'published' | 'pending') {
  const owner = await createTestUser();
  const group = await Group.create({
    name: 'Grupo de administración',
    description: 'Grupo de prueba.',
    city: 'Madrid',
    createdBy: owner._id,
  });
  return Event.create({
    title: 'Evento para archivar',
    description: 'Descripción de prueba.',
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

describe('Administración de viajes y archivo de eventos', () => {
  before(setupTestApi);
  after(teardownTestApi);
  beforeEach(resetDatabase);

  test('lista usuarios solo para administradores con filtros literales y paginación', async () => {
    const admin = await createTestUser({ name: 'Administración', role: 'admin' });
    const normal = await createTestUser({ name: 'Persona Normal' });
    const organizer = await createTestUser({ name: 'Organizadora', superusuario: true });
    assert.equal((await api('/api/admin/users')).status, 401);
    assert.equal((await api('/api/admin/users', { token: tokenFor(normal) })).status, 403);
    const auth = { token: tokenFor(admin) };
    const filtered = await api('/api/admin/users?type=organizer&search=organiza', auth);
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.total, 1);
    assert.equal(filtered.body.users[0].id, String(organizer._id));
    assert.equal(filtered.body.users[0].organizer, true);
    assert.equal('passwordHash' in filtered.body.users[0], false);
    assert.equal((await api('/api/admin/users?search=%2E%2A', auth)).body.total, 0);
    assert.equal((await api('/api/admin/users?type=invalid', auth)).status, 400);
    assert.equal((await api('/api/admin/users?page=0', auth)).status, 400);
  });

  test('permite consultar y abandonar solo la propia pertenencia a un grupo', async () => {
    const owner = await createTestUser();
    const member = await createTestUser();
    const other = await createTestUser();
    const group = await Group.create({ name: 'Grupo', description: 'Descripción', city: 'Madrid', createdBy: owner._id });
    await GroupMembership.create([{ group: group._id, user: member._id }, { group: group._id, user: other._id }]);
    const path = `/api/groups/${group._id}`;
    assert.equal((await api(`${path}/leave`, { method: 'POST' })).status, 401);
    assert.equal((await api(`${path}/details`, { token: tokenFor(member) })).body.isMember, true);
    assert.equal((await api(`${path}/leave`, { method: 'POST', token: tokenFor(member) })).status, 200);
    assert.equal((await api(`${path}/details`, { token: tokenFor(member) })).body.isMember, false);
    assert.equal(await GroupMembership.countDocuments({ group: group._id, user: other._id }), 1);
    assert.equal((await api(`${path}/join`, { method: 'POST', token: tokenFor(member) })).status, 200);
    assert.equal((await api(`${path}/details`, { token: tokenFor(member) })).body.isMember, true);
    assert.equal((await api('/api/groups/invalid/leave', { method: 'POST', token: tokenFor(member) })).status, 404);
  });

  test('protege los viajes y permite crear, listar y eliminar viajes sin grupo', async () => {
    const user = await createTestUser();
    const admin = await createTestUser({ role: 'admin' });
    const userToken = tokenFor(user);
    const adminToken = tokenFor(admin);

    assert.equal((await api('/api/admin/trips')).status, 401);
    assert.equal((await api('/api/admin/trips', { token: userToken })).status, 403);

    const created = await api('/api/admin/trips', {
      method: 'POST',
      token: adminToken,
      body: {
        title: 'Escapada a Lisboa',
        description: 'Tres días para conocer la ciudad.',
        category: 'Ciudades',
        destination: 'Lisboa',
        startsAt: '2027-02-01T10:00:00.000Z',
        endsAt: '2027-02-03T18:00:00.000Z',
        price: 180,
        capacity: 20,
        imageUrl: '',
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.title, 'Escapada a Lisboa');
    assert.equal(created.body.category, 'Ciudades');
    assert.equal(created.body.destination, 'Lisboa');
    assert.equal(created.body.createdBy, String(admin._id));
    assert.equal(await Trip.countDocuments(), 1);

    const listed = await api('/api/admin/trips', { token: adminToken });
    assert.equal(listed.status, 200);
    assert.equal(listed.body.length, 1);
    assert.equal(listed.body[0]._id, created.body._id);

    const updated = await api(`/api/admin/trips/${created.body._id}`, {
      method: 'PUT',
      token: adminToken,
      body: {
        title: 'Escapada a Lisboa actualizada',
        description: '<p>Una <strong>escapada</strong> renovada.</p>',
        category: 'Ciudades',
        destination: 'Lisboa',
        startsAt: '2027-02-01T10:00:00.000Z',
        endsAt: '2027-02-03T18:00:00.000Z',
        price: 195,
        capacity: 18,
        imageUrl: '',
      },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.title, 'Escapada a Lisboa actualizada');
    assert.equal(updated.body.price, 195);
    assert.equal(updated.body.createdBy, String(admin._id));

    assert.equal((await api(`/api/admin/trips/${created.body._id}`, { method: 'DELETE', token: adminToken })).status, 204);
    assert.equal(await Trip.countDocuments(), 0);
  });

  test('permite crear categorías de viaje y evita duplicados', async () => {
    const user = await createTestUser();
    const admin = await createTestUser({ role: 'admin' });
    const userToken = tokenFor(user);
    const adminToken = tokenFor(admin);

    assert.equal((await api('/api/admin/trip-categories')).status, 401);
    assert.equal((await api('/api/admin/trip-categories', { token: userToken })).status, 403);

    const created = await api('/api/admin/trip-categories', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Aventura' },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.name, 'Aventura');
    assert.equal(created.body.key, 'aventura');

    const listed = await api('/api/admin/trip-categories', { token: adminToken });
    assert.equal(listed.status, 200);
    assert.equal(listed.body.length, 1);
    assert.equal(listed.body[0].name, 'Aventura');

    const duplicate = await api('/api/admin/trip-categories', {
      method: 'POST',
      token: adminToken,
      body: { name: 'AVENTURA' },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.message, 'Esa categoría ya está registrada.');

    const invalid = await api('/api/admin/trip-categories', {
      method: 'POST',
      token: adminToken,
      body: { name: '   ' },
    });
    assert.equal(invalid.status, 400);
    assert.equal(await TripCategory.countDocuments(), 1);
  });

  test('permite editar y eliminar categorías de viaje', async () => {
    const admin = await createTestUser({ role: 'admin' });
    const token = tokenFor(admin);

    const first = await api('/api/admin/trip-categories', {
      method: 'POST',
      token,
      body: { name: 'Aventura' },
    });
    const second = await api('/api/admin/trip-categories', {
      method: 'POST',
      token,
      body: { name: 'Playa' },
    });
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);

    const updated = await api(`/api/admin/trip-categories/${first.body._id}`, {
      method: 'PUT',
      token,
      body: { name: 'Montaña' },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.name, 'Montaña');
    assert.equal(updated.body.key, 'montaña');

    const duplicate = await api(`/api/admin/trip-categories/${first.body._id}`, {
      method: 'PUT',
      token,
      body: { name: 'PLAYA' },
    });
    assert.equal(duplicate.status, 409);

    const invalid = await api(`/api/admin/trip-categories/${first.body._id}`, {
      method: 'PUT',
      token,
      body: { name: '   ' },
    });
    assert.equal(invalid.status, 400);

    const removed = await api(`/api/admin/trip-categories/${first.body._id}`, {
      method: 'DELETE',
      token,
    });
    assert.equal(removed.status, 204);
    assert.equal(await TripCategory.countDocuments(), 1);

    const missing = await api(`/api/admin/trip-categories/${first.body._id}`, {
      method: 'DELETE',
      token,
    });
    assert.equal(missing.status, 404);
  });

  test('permite crear, listar, editar y eliminar seguros de viaje', async () => {
    const user = await createTestUser();
    const admin = await createTestUser({ role: 'admin' });
    const token = tokenFor(admin);

    assert.equal((await api('/api/admin/trip-insurances')).status, 401);
    assert.equal((await api('/api/admin/trip-insurances', { token: tokenFor(user) })).status, 403);

    const created = await api('/api/admin/trip-insurances', {
      method: 'POST',
      token,
      body: { name: 'Seguro básico', price: 15, coverage: ['<p><strong>Médica</strong></p>', '<p>Equipaje</p>'] },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.name, 'Seguro básico');
    assert.equal(created.body.price, 15);
    assert.deepEqual(created.body.coverage, ['<p><strong>Médica</strong></p>', '<p>Equipaje</p>']);

    const listed = await api('/api/admin/trip-insurances', { token });
    assert.equal(listed.status, 200);
    assert.equal(listed.body.length, 1);

    const invalid = await api('/api/admin/trip-insurances', {
      method: 'POST',
      token,
      body: { name: '  ', price: -5, coverage: [] },
    });
    assert.equal(invalid.status, 400);

    const updated = await api(`/api/admin/trip-insurances/${created.body._id}`, {
      method: 'PUT',
      token,
      body: { name: 'Seguro completo', price: 45, coverage: ['Médica', 'Cancelación'] },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.name, 'Seguro completo');
    assert.equal(updated.body.price, 45);
    assert.deepEqual(updated.body.coverage, ['Médica', 'Cancelación']);

    const removed = await api(`/api/admin/trip-insurances/${created.body._id}`, {
      method: 'DELETE',
      token,
    });
    assert.equal(removed.status, 204);
    assert.equal(await TripInsurancePlan.countDocuments(), 0);
  });

  test('rechaza viajes inválidos y fechas de regreso anteriores a la salida', async () => {
    const admin = await createTestUser({ role: 'admin' });
    const response = await api('/api/admin/trips', {
      method: 'POST',
      token: tokenFor(admin),
      body: {
        title: 'Viaje inválido',
        description: 'Descripción.',
        destination: 'Roma',
        startsAt: '2027-03-03T10:00:00.000Z',
        endsAt: '2027-03-01T10:00:00.000Z',
        price: 100,
        capacity: 5,
      },
    });
    assert.equal(response.status, 400);
    assert.equal(await Trip.countDocuments(), 0);
  });

  test('guarda el formulario completo del viaje, incluidas paradas y seguro', async () => {
    const admin = await createTestUser({ role: 'admin' });
    const response = await api('/api/admin/trips', {
      method: 'POST',
      token: tokenFor(admin),
      body: {
        title: 'Ruta por los Pirineos',
        description: '<p>Una ruta <strong>inolvidable</strong>.</p>',
        category: 'Aventura',
        destination: 'Pirineos',
        startsAt: '2027-12-31T09:00:00.000Z',
        endsAt: '2028-01-02T18:00:00.000Z',
        price: 240,
        capacity: 18,
        imageUrl: 'data:image/png;base64,abc',
        detailImageUrl: 'data:image/png;base64,def',
        itinerary: [
          { title: 'Primer día, 31 de diciembre', description: '<p>Salida.</p>', imageUrl: '' },
          { title: 'Segundo día, 1 de enero', description: '<p>Ruta.</p>', imageUrl: '' },
          { title: 'Tercer día, 2 de enero', description: '<p>Vuelta.</p>', imageUrl: '' },
        ],
        moreInfo: {
          offers: '<p>Paisajes únicos.</p>',
          includes: '<p>Alojamiento.</p>',
          excludes: '<p>Transporte.</p>',
        },
        hotel: {
          name: 'Hotel Miramar',
          description: '<p>Con vistas.</p>',
          imageUrl: '',
          location: 'Calle Mayor 1, Jaca',
          latitude: 42.57,
          longitude: -0.55,
          website: 'hotelmiramar.example',
        },
        insurances: [
          {
            id: 'plus',
            name: 'Seguro plus',
            price: 35,
            coverage: ['Asistencia médica completa'],
          },
          {
            id: 'basic',
            name: 'Seguro básico',
            price: 15,
            coverage: ['Asistencia médica básica'],
          },
        ],
        ageRange: { min: 30, max: 55 },
        cancellationPolicy: '<p>Cancelación gratuita 48 horas antes.</p>',
        bus: {
          enabled: true,
          stops: [
            {
              province: 'Madrid',
              locality: 'Getafe',
              location: 'Estación de autobuses',
              latitude: 40.3,
              longitude: -3.7,
              price: 12,
            },
          ],
        },
        coordinator: true,
      },
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.days, 3);
    assert.equal(response.body.category, 'Aventura');
    assert.equal(response.body.itinerary.length, 3);
    assert.equal(response.body.hotel.name, 'Hotel Miramar');
    assert.equal(response.body.hotel.website, 'https://hotelmiramar.example');
    assert.equal(response.body.insurances.length, 2);
    assert.equal(response.body.insurances[0].id, 'plus');
    assert.deepEqual(response.body.ageRange, { min: 30, max: 55 });
    assert.equal(response.body.bus.enabled, true);
    assert.equal(response.body.bus.stops.length, 1);
    assert.equal(response.body.coordinator, true);
    assert.equal(await Trip.countDocuments(), 1);
  });

  test('expone los viajes próximos en el listado público y permite consultar su detalle', async () => {
    const admin = await createTestUser({ role: 'admin' });
    const startsAt = new Date(Date.now() + 7 * 86_400_000);
    const endsAt = new Date(startsAt.getTime() + 2 * 86_400_000);

    const created = await api('/api/admin/trips', {
      method: 'POST',
      token: tokenFor(admin),
      body: {
        title: 'Escapada a la costa',
        description: '<p>Dos días junto al mar.</p>',
        category: 'Playas',
        destination: 'San Sebastián',
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        price: 150,
        capacity: 24,
        imageUrl: '',
      },
    });
    assert.equal(created.status, 201);

    const listed = await api('/api/trips');
    assert.equal(listed.status, 200);
    const publicTrip = listed.body.find((trip: { _id: string }) => trip._id === created.body._id);
    assert.ok(publicTrip);
    assert.equal(publicTrip.title, 'Escapada a la costa');
    assert.equal(publicTrip.category, 'Playas');
    assert.equal(publicTrip.destination, 'San Sebastián');
    assert.equal(publicTrip.price, 150);
    assert.equal(publicTrip.createdBy, undefined);

    const detail = await api(`/api/trips/${created.body._id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.title, 'Escapada a la costa');
    assert.equal(detail.body.destination, 'San Sebastián');
    assert.equal(detail.body.createdBy, undefined);

    assert.equal((await api('/api/trips/identificador-invalido')).status, 404);
  });

  test('valida los datos al compartir un evento por correo', async () => {
    const event = await createEvent('published');
    const invalidEmail = await api(`/api/events/${String(event._id)}/share`, {
      method: 'POST',
      body: { email: 'no-es-email' },
    });
    assert.equal(invalidEmail.status, 400);

    const invalidId = await api('/api/events/identificador-invalido/share', {
      method: 'POST',
      body: { email: 'destino@example.com' },
    });
    assert.equal(invalidId.status, 404);
  });

  test('archiva y restaura el evento sin confundirlo con una cancelación', async () => {
    const admin = await createTestUser({ role: 'admin' });
    const event = await createEvent('published');
    const token = tokenFor(admin);

    const visibleBeforeArchive = await api('/api/events?section=events');
    assert.equal(visibleBeforeArchive.body.some((item: { _id: string }) => item._id === String(event._id)), true);

    const archived = await api(`/api/admin/events/${String(event._id)}/archive`, { method: 'PATCH', token });
    assert.equal(archived.status, 200);
    assert.equal(archived.body.status, 'archived');
    assert.equal(archived.body.statusBeforeArchive, 'published');

    const hiddenFromPublic = await api('/api/events?section=events');
    assert.equal(hiddenFromPublic.status, 200);
    assert.equal(hiddenFromPublic.body.some((item: { _id: string }) => item._id === String(event._id)), false);

    const restored = await api(`/api/admin/events/${String(event._id)}/restore`, { method: 'PATCH', token });
    assert.equal(restored.status, 200);
    assert.equal(restored.body.status, 'published');
    assert.equal(restored.body.statusBeforeArchive, null);
  });
});
