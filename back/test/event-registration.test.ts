import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Event } from '../src/models/event.model.js';
import { Group } from '../src/models/group.model.js';
import { Waitlist } from '../src/models/waitlist.model.js';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';

before(async () => { await setupTestApi(); });
beforeEach(async () => { await resetDatabase(); });
after(async () => { await teardownTestApi(); });

async function makeGroup(ownerId: mongoose.Types.ObjectId) {
  return Group.create({ name: `Grupo ${Date.now()}-${Math.random()}`, description: 'Grupo de prueba', city: 'Madrid', status: 'active', plan: 'standard', createdBy: ownerId });
}

function eventPayload(groupId: string, startsAt: string, endsAt: string, extra: Record<string, unknown> = {}) {
  return {
    title: 'Yoga con preguntas',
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
    ...extra,
  };
}

test('registro: ventanas de apertura/cierre y preguntas opcionales se validan al crear y editar', async () => {
  const owner = await createTestUser({ name: 'Ana' });
  const other = await createTestUser({ name: 'Beto', email: 'beto@test.local' });
  const group = await makeGroup(owner._id);
  const token = tokenFor(owner);
  const start = '2030-05-01T10:00:00Z';
  const end = '2030-05-01T11:00:00Z';

  // Apertura posterior al cierre, cierre posterior al inicio: rechazados
  const invalidOpen = await api('/api/events', {
    method: 'POST', token,
    body: eventPayload(String(group._id), start, end, {
      registrationOpensAt: '2030-04-20T10:00:00Z',
      registrationClosesAt: '2030-04-10T10:00:00Z',
    }),
  });
  assert.equal(invalidOpen.status, 400);
  const invalidClose = await api('/api/events', {
    method: 'POST', token,
    body: eventPayload(String(group._id), start, end, { registrationClosesAt: '2030-05-02T10:00:00Z' }),
  });
  assert.equal(invalidClose.status, 400);

  // Más de 5 preguntas o campos no permitidos (datos sensibles por defecto)
  const tooMany = await api('/api/events', {
    method: 'POST', token,
    body: eventPayload(String(group._id), start, end, {
      enrollmentQuestions: Array.from({ length: 6 }, (_, i) => ({ label: 'P' + i, required: false })),
    }),
  });
  assert.equal(tooMany.status, 400);
  const sensitive = await api('/api/events', {
    method: 'POST', token,
    body: eventPayload(String(group._id), start, end, {
      enrollmentQuestions: [{ label: 'DNI', required: true, type: 'text', sensitive: true }],
    }),
  });
  assert.equal(sensitive.status, 400);

  const created = await api('/api/events', {
    method: 'POST', token,
    body: eventPayload(String(group._id), start, end, {
      registrationClosesAt: '2030-04-30T10:00:00Z',
      enrollmentQuestions: [
        { label: '¿Alguna preferencia?', required: true, type: 'text' },
        { label: 'Comentario', required: false, type: 'text' },
      ],
    }),
  });
  assert.equal(created.status, 201);
  const eventId = created.body._id;
  assert.equal((created.body.enrollmentQuestions ?? []).length, 2);
  assert.equal(created.body.enrollmentQuestions[0].type, 'text');
  await Event.updateOne({ _id: eventId }, { $set: { status: 'published' } });

  // Permisos: otro usuario no puede editar la configuración
  const forbidden = await api(`/api/events/${eventId}`, {
    method: 'PATCH', token: tokenFor(other),
    body: eventPayload(String(group._id), start, end, { registrationClosesAt: null }),
  });
  assert.equal(forbidden.status, 403);

  // Edición con cierre posterior al inicio rechazada
  const invalidEdit = await api(`/api/events/${eventId}`, {
    method: 'PATCH', token,
    body: eventPayload(String(group._id), start, end, { registrationClosesAt: '2030-05-02T10:00:00Z' }),
  });
  assert.equal(invalidEdit.status, 400);

  // Sin respuestas a obligatorias: 400
  const withoutAnswers = await api(`/api/events/${eventId}/enroll`, { method: 'POST', token: tokenFor(other) });
  assert.equal(withoutAnswers.status, 400);

  const qId = String(created.body.enrollmentQuestions[0]._id);
  const withAnswers = await api(`/api/events/${eventId}/enroll`, {
    method: 'POST', token: tokenFor(other),
    body: { answers: [{ questionId: qId, answer: 'Sin preferencias' }] },
  });
  assert.equal(withAnswers.status, 201, JSON.stringify(withAnswers.body));
  const saved = await Enrollment.findOne({ event: eventId, user: other._id }).select('+answers').lean();
  assert.equal(saved?.answers?.length, 1);
  assert.equal(saved?.answers?.[0].answer, 'Sin preferencias');
});

test('inscripción: apertura/cierre bloquean altas y lista de espera, y respetan ofertas', async () => {
  const owner = await createTestUser({ name: 'Ana' });
  const u1 = await createTestUser({ name: 'U1', email: 'u1@test.local' });
  const u2 = await createTestUser({ name: 'U2', email: 'u2@test.local' });
  const group = await makeGroup(owner._id);
  const token = tokenFor(owner);
  const start = '2030-06-01T10:00:00Z';
  const end = '2030-06-01T11:00:00Z';

  // Ventana futura: ni inscripción ni lista de espera antes de abrir
  const created = await api('/api/events', {
    method: 'POST', token,
    body: eventPayload(String(group._id), start, end, {
      capacity: 2,
      registrationOpensAt: '2030-05-20T10:00:00Z',
      registrationClosesAt: '2030-05-31T10:00:00Z',
    }),
  });
  assert.equal(created.status, 201);
  const eventId = created.body._id;
  await Event.updateOne({ _id: eventId }, { $set: { status: 'published' } });

  const early = await api(`/api/events/${eventId}/enroll`, { method: 'POST', token: tokenFor(u1) });
  assert.equal(early.status, 409);
  const earlyWait = await api(`/api/events/${eventId}/waitlist`, { method: 'POST', token: tokenFor(u2) });
  assert.equal(earlyWait.status, 409);
  const availability = await api(`/api/events/${eventId}/waitlist`, { token: tokenFor(u2) });
  assert.equal(availability.body.registrationOpen, false);

  // Simular ventana abierta: se permiten altas y lista de espera
  await Event.updateOne({ _id: eventId }, {
    $set: { registrationOpensAt: new Date(Date.now() - 60000), registrationClosesAt: new Date(Date.now() + 3600000) },
  });
  const enrolled = await api(`/api/events/${eventId}/enroll`, { method: 'POST', token: tokenFor(u1) });
  assert.equal(enrolled.status, 201); // aforo 1 (sin inscripción automática del creador en PATCH directo)
  const joined = await api(`/api/events/${eventId}/waitlist`, { method: 'POST', token: tokenFor(u2) });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.position, 1);

  // Cerrar inscripción: ya no admite altas ni nuevas entradas en cola
  await Event.updateOne({ _id: eventId }, { $set: { registrationClosesAt: new Date(Date.now() - 60000) } });
  const late = await api(`/api/events/${eventId}/enroll`, { method: 'POST', token: tokenFor(owner) });
  assert.equal(late.status, 409);
  const lateWait = await api(`/api/events/${eventId}/waitlist`, { method: 'DELETE', token: tokenFor(u2) });
  assert.equal(lateWait.status, 200); // salir siempre permitido
  const lateJoin = await api(`/api/events/${eventId}/waitlist`, { method: 'POST', token: tokenFor(owner) });
  assert.equal(lateJoin.status, 409);

  const list = await Waitlist.findById('events:' + eventId).lean();
  assert.equal(list?.entries?.length ?? 0, 0);
});
