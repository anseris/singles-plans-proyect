import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Event } from '../src/models/event.model.js';
import { Group } from '../src/models/group.model.js';
import { previewRecurrenceDates } from '../src/services/event-recurrence.js';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';

before(async () => { await setupTestApi(); });
beforeEach(async () => { await resetDatabase(); });
after(async () => { await teardownTestApi(); });

async function makeGroup(ownerId: mongoose.Types.ObjectId) {
  return Group.create({ name: `Grupo ${Date.now()}-${Math.random()}`, description: 'Grupo de prueba', city: 'Madrid', status: 'active', plan: 'standard', createdBy: ownerId });
}

function eventPayload(groupId: string, startsAt: string, endsAt: string) {
  return {
    title: 'Yoga semanal',
    description: 'Clase suave',
    type: 'event',
    location: 'Madrid',
    meetingPoint: { name: 'Parque', address: 'Calle 1, Madrid', placeId: '', latitude: null, longitude: null },
    interests: [],
    timeOfDay: 'afternoon',
    startsAt,
    endsAt,
    price: 0,
    capacity: 2,
    groupId,
    chatEnabled: true,
  };
}

test('DST: la recurrencia semanal conserva la hora local en Europe/Madrid', () => {
  // 2026-03-22 10:00 UTC = 11:00 CET (antes del cambio DST). El cambio es 2026-03-29.
  const start = new Date('2026-03-22T10:00:00Z');
  const dates = previewRecurrenceDates(start, { frequency: 'weekly', interval: 1, count: 3 }, 'Europe/Madrid');
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', day: '2-digit', month: '2-digit' });
  assert.deepEqual(dates.map((d) => fmt.format(d)), ['22/03, 11:00', '29/03, 11:00', '05/04, 11:00']);
  // La ocurrencia tras el DST debe ser 09:00 UTC (CEST) para mantener las 11:00 locales.
  assert.equal(dates[1].toISOString(), '2026-03-29T09:00:00.000Z');
  assert.equal(dates[2].toISOString(), '2026-04-05T09:00:00.000Z');
});

test('duplicación: copia datos sin participantes ni aforo ocupado', async () => {
  const owner = await createTestUser({ name: 'Ana' });
  const attendee = await createTestUser({ name: 'Beto', email: 'beto@test.local' });
  const group = await makeGroup(owner._id);
  const source = await Event.create({
    title: 'Plan original', description: 'Desc', type: 'event', location: 'Madrid', startsAt: new Date('2030-05-01T10:00:00Z'),
    endsAt: new Date('2030-05-01T12:00:00Z'), price: 5, capacity: 10, group: group._id, createdBy: owner._id, status: 'published', enrolledCount: 1,
  });
  await Enrollment.create({ event: source._id, user: attendee._id, status: 'active' });

  const dup = await api(`/api/events/${source._id}/duplicate`, {
    method: 'POST', token: tokenFor(owner), body: { startsAt: '2030-06-01T10:00:00Z' },
  });
  assert.equal(dup.status, 201);
  assert.equal(dup.body.title, 'Plan original');
  assert.equal(dup.body.status, 'pending'); // mantiene moderación
  assert.equal(dup.body.enrolledCount, 0);
  assert.equal(dup.body.seriesId, null);

  const enrollments = await Enrollment.find({ event: dup.body._id }).lean();
  assert.equal(enrollments.length, 0); // sin copiar participantes
  assert.notEqual(String(dup.body._id), String(source._id));

  const sourceAfter = await Event.findById(source._id).lean();
  assert.equal(sourceAfter?.enrolledCount, 1); // original intacto
});

test('serie: independencia de aforo y edición/cancelación por ocurrencia', async () => {
  const owner = await createTestUser({ name: 'Creador' });
  const u1 = await createTestUser({ name: 'U1', email: 'u1@test.local' });
  const u2 = await createTestUser({ name: 'U2', email: 'u2@test.local' });
  const group = await makeGroup(owner._id);
  const token = tokenFor(owner);

  const created = await api('/api/events/series', {
    method: 'POST', token,
    body: { ...eventPayload(String(group._id), '2030-07-01T10:00:00Z', '2030-07-01T11:00:00Z'), recurrence: { frequency: 'weekly', interval: 1, count: 3 } },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.items.length, 3);
  const ids = created.body.items.map((i: any) => i._id);
  assert.ok(created.body.seriesId);
  // Moderación: se crean pendientes; publicar para probar inscripciones/aforo.
  assert.deepEqual(created.body.items.map((i: any) => i.status), ['pending', 'pending', 'pending']);
  await Event.updateMany({ _id: { $in: ids } }, { $set: { status: 'published' } });

  // Inscribir distintos usuarios en ocurrencias distintas (aforo independiente)
  const e1 = await api(`/api/events/${ids[0]}/enroll`, { method: 'POST', token: tokenFor(u1) });
  const e2 = await api(`/api/events/${ids[1]}/enroll`, { method: 'POST', token: tokenFor(u2) });
  assert.equal(e1.status, 201);
  assert.equal(e2.status, 201);

  const events = await Event.find({ _id: { $in: ids } }).sort({ startsAt: 1 }).lean();
  assert.deepEqual(events.map((e) => e.enrolledCount), [2, 2, 1]); // creador+u1, creador+u2, solo creador
  // independencia: llenar ocurrencia 0 no afecta a la ocurrencia 2 (su propio aforo)
  const u3 = await createTestUser({ name: 'U3', email: 'u3@test.local' });
  const full = await api(`/api/events/${ids[0]}/enroll`, { method: 'POST', token: tokenFor(u3) });
  assert.equal(full.status, 409); // aforo 2 lleno (creador+u1)
  const stillOk = await api(`/api/events/${ids[2]}/enroll`, { method: 'POST', token: tokenFor(u3) });
  assert.equal(stillOk.status, 201); // otra ocurrencia tiene su propio aforo

  // Editar solo esta ocurrencia
  const editOne = await api(`/api/events/${ids[1]}/series`, {
    method: 'PATCH', token,
    body: { scope: 'single', ...eventPayload(String(group._id), '2030-07-08T12:00:00Z', '2030-07-08T13:00:00Z'), title: 'Yoga editado' },
  });
  assert.equal(editOne.status, 200);
  assert.equal(editOne.body.updatedCount, 1);
  const afterOne = await Event.find({ _id: { $in: ids } }).sort({ startsAt: 1 }).lean();
  assert.equal(afterOne[0].title, 'Yoga semanal');
  assert.equal(afterOne[1].title, 'Yoga editado');
  assert.equal(afterOne[2].title, 'Yoga semanal');

  // Cancelar esta y futuras
  const cancelFuture = await api(`/api/events/${ids[1]}/cancel-occurrence`, {
    method: 'POST', token, body: { scope: 'future' },
  });
  assert.equal(cancelFuture.status, 200);
  assert.equal(cancelFuture.body.cancelledCount, 2);
  const afterCancel = await Event.find({ _id: { $in: ids } }).sort({ startsAt: 1 }).lean();
  assert.equal(afterCancel[0].status, 'published'); // no afectada (la publicamos en el test)
  assert.equal(afterCancel[1].status, 'cancelled');
  assert.equal(afterCancel[2].status, 'cancelled');
});
