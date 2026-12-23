import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { Event } from '../src/models/event.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Group } from '../src/models/group.model.js';
import { Trip } from '../src/models/trip.model.js';
import { User } from '../src/models/user.model.js';
import { UserBlock } from '../src/models/user-block.model.js';

describe('Búsqueda unificada', () => {
  before(setupTestApi);
  beforeEach(resetDatabase);
  after(teardownTestApi);

  async function seed() {
    const owner = await createTestUser({ name: 'Organizadora' });
    const group = await Group.create({
      name: 'Senderismo Málaga',
      description: 'Rutas y naturaleza por la sierra',
      city: 'Málaga',
      interests: ['senderismo'],
      createdBy: owner._id,
      status: 'active',
    });
    const now = Date.now();
    const published = await Event.create({
      group: group._id,
      createdBy: owner._id,
      title: 'Caminata al atardecer',
      description: 'Paseo suave por Málaga',
      type: 'event',
      location: 'Málaga Centro',
      status: 'published',
      capacity: 10,
      startsAt: new Date(now + 86400000),
      endsAt: new Date(now + 90000000),
    });
    await Event.create({
      group: group._id,
      createdBy: owner._id,
      title: 'Borrador privado',
      description: 'No debería aparecer',
      type: 'event',
      location: 'Málaga',
      status: 'draft',
      capacity: 10,
      startsAt: new Date(now + 86400000),
      endsAt: new Date(now + 90000000),
    });
    const trip = await Trip.create({
      createdBy: owner._id,
      title: 'Escapada a Cádiz',
      description: 'Fin de semana en la playa',
      destination: 'Cádiz',
      origin: 'Sevilla',
      category: 'playa',
      interests: ['playa'],
      days: 2,
      price: 120,
      capacity: 20,
      status: 'published',
      published: true,
      startsAt: new Date(now + 172800000),
      endsAt: new Date(now + 259200000),
    });
    return { owner, group, published, trip };
  }

  test('usuario nuevo puede buscar resultados públicos', async () => {
    const { published } = await seed();
    const freshUser = await createTestUser({ name: 'Persona Nueva' });
    const token = tokenFor(freshUser);

    const result = await api('/api/search?q=caminata&type=events', { token });

    assert.equal(result.status, 200);
    assert.equal(result.body.total, 1);
    assert.equal(result.body.items[0].kind, 'event');
    assert.equal(String(result.body.items[0]._id), String(published._id));
    assert.equal(result.body.page, 1);
  });

  test('la búsqueda normaliza acentos y mayúsculas', async () => {
    await seed();
    const freshUser = await createTestUser({ name: 'Persona Nueva' });
    const token = tokenFor(freshUser);

    const noAccent = await api('/api/search?q=malaga&type=all', { token });
    assert.equal(noAccent.status, 200);
    const kinds = (noAccent.body.items as Array<{ kind: string; title?: string; name?: string }>).map((item) => item.kind);
    assert.ok(kinds.includes('event'));
    assert.ok(kinds.includes('group'));

    const accent = await api('/api/search?q=CÁDIZ&type=trips', { token });
    assert.equal(accent.status, 200);
    assert.equal(accent.body.total, 1);
    assert.equal(accent.body.items[0].kind, 'trip');
  });

  test('filtros combinados y paginación funcionan juntos', async () => {
    const { owner } = await seed();
    const now = Date.now();
    await Event.create({
      group: (await Group.findOne({ name: 'Senderismo Málaga' }))!._id,
      createdBy: owner._id,
      title: 'Caminata nocturna',
      description: 'Ruta por Málaga de noche',
      type: 'event',
      location: 'Málaga Centro',
      status: 'published',
      capacity: 10,
      startsAt: new Date(now + 345600000),
      endsAt: new Date(now + 350000000),
    });

    const freshUser = await createTestUser({ name: 'Persona Nueva' });
    const token = tokenFor(freshUser);
    const result = await api('/api/search?q=caminata&type=events&city=malaga&page=1&limit=1', { token });

    assert.equal(result.status, 200);
    assert.equal(result.body.total, 2);
    assert.equal(result.body.items.length, 1);
    assert.equal(result.body.page, 1);
    assert.equal(result.body.limit, 1);
    assert.equal(result.body.pages, 2);

    const page2 = await api('/api/search?q=caminata&type=events&city=malaga&page=2&limit=1', { token });
    assert.equal(page2.status, 200);
    assert.equal(page2.body.items.length, 1);
    assert.notEqual(String(page2.body.items[0]._id), String(result.body.items[0]._id));
  });

  test('cero resultados devuelve una respuesta vacía válida', async () => {
    await seed();
    const freshUser = await createTestUser({ name: 'Persona Nueva' });
    const token = tokenFor(freshUser);

    const result = await api('/api/search?q=paracaidismo&type=all', { token });

    assert.equal(result.status, 200);
    assert.deepEqual(result.body.items, []);
    assert.equal(result.body.total, 0);
    assert.equal(result.body.pages, 1);
  });

  test('respeta privacidad: oculta no publicados y usuarios bloqueados', async () => {
    const { owner, published } = await seed();
    const viewer = await createTestUser({ name: 'Persona Nueva' });
    const blocked = await createTestUser({ name: 'Bloqueada' });
    await Enrollment.create({ event: published._id, user: blocked._id, status: 'active' });
    await Enrollment.create({ event: published._id, user: viewer._id, status: 'active' });
    // El usuario bloqueado ha bloqueado al visor: su presencia no debe contarse.
    await UserBlock.create({ blocker: blocked._id, blocked: viewer._id });

    const result = await api('/api/search?q=caminata&type=events', { token: tokenFor(viewer) });
    assert.equal(result.status, 200);
    assert.equal(result.body.total, 1);
    assert.equal(result.body.items[0].enrolledCount, 1);
    assert.equal(result.body.items[0].isEnrolled, true);

    const anon = await api('/api/search?q=borrador&type=events');
    assert.equal(anon.status, 200);
    assert.equal(anon.body.total, 0);

    // El endpoint existente también respeta el filtro q sin romper su forma de respuesta.
    const legacy = await api('/api/events?section=events&q=camInata');
    assert.equal(legacy.status, 200);
    assert.ok(Array.isArray(legacy.body));
    assert.equal(legacy.body.length, 1);
    assert.equal(String(legacy.body[0]._id), String(published._id));

    // Privacidad: la búsqueda no expone usuarios ni campos privados.
    const raw = JSON.stringify(result.body);
    assert.equal(raw.includes('passwordHash'), false);
    assert.equal(raw.includes('email'), false);

    // El usuario nuevo existe y no tiene bloqueos previos.
    const stored = await User.findById(viewer._id).lean();
    assert.ok(stored);
    assert.equal(String(owner._id) !== String(viewer._id), true);
  });
});
