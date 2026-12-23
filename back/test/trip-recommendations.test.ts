import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { api, createTestUser, setupTestApi, tokenFor, teardownTestApi } from './helpers.js';
import { User } from '../src/models/user.model.js';
import { Trip } from '../src/models/trip.model.js';

before(setupTestApi);
after(teardownTestApi);

function future(days: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(10, 0, 0, 0);
  return date;
}

async function createTrip(overrides: Record<string, unknown> = {}) {
  const startsAt = (overrides['startsAt'] as Date | undefined) ?? future(10);
  const endsAt = (overrides['endsAt'] as Date | undefined) ?? new Date(startsAt.getTime() + 2 * 86400000);
  const creator = (overrides['createdBy'] as string | undefined) ?? String((await createTestUser({ name: 'Organizador trip' }))._id);
  return Trip.create({
    createdBy: creator,
    title: 'Viaje recomendado',
    destination: 'Valencia',
    category: 'aventura',
    interests: ['senderismo', 'naturaleza'],
    description: 'Plan de prueba',
    startsAt,
    endsAt,
    days: 3,
    capacity: 10,
    price: 100,
    imageUrl: 'https://example.com/trip.jpg',
    detailImageUrl: 'https://example.com/trip-detail.jpg',
    ...overrides,
  });
}

test('nuevo usuario sin grupo recibe recomendaciones por intereses explícitos y disponibilidad', async () => {
  const user = await createTestUser({ name: 'Nuevo' });
  await User.updateOne({ _id: user._id }, { $set: { interests: ['Senderismo', 'Fotografía'], availability: ['weekends'] } });
  const token = tokenFor({ _id: user._id, role: (user as any).role ?? 'user' });

  // sábado futuro (fin de semana) => debe casar por interés y por disponibilidad
  const weekend = new Date('2027-01-02T10:00:00.000Z'); // Saturday
  const match = await createTrip({ title: 'Ruta de fin de semana', interests: ['senderismo', 'playa'], startsAt: weekend, endsAt: new Date('2027-01-04T10:00:00.000Z') });
  await createTrip({ title: 'Sin relación', interests: ['cocina'], startsAt: future(12), endsAt: future(14) });

  const res = await api('/api/trips/recommended', { token });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  assert.equal(String(res.body[0]._id), String(match._id));
  assert.deepEqual(res.body[0].matchedInterests, ['senderismo']);
  assert.ok(res.body[0].reasons.some((r: string) => r.includes('intereses')));
  assert.ok(res.body[0].reasons.some((r: string) => r.toLowerCase().includes('disponibilidad')));
  assert.equal(res.body[0].interested, false);
  assert.equal(res.body[0].myBookingStatus, null);

  // control: marcar/quitar interés funciona sobre el viaje recomendado
  const like = await api('/api/trips/' + match._id + '/interest', { method: 'POST', token });
  assert.equal(like.status, 204);
  const afterLike = await api('/api/trips/recommended', { token });
  assert.equal(afterLike.body[0].interested, true);
  const unlike = await api('/api/trips/' + match._id + '/interest', { method: 'DELETE', token });
  assert.equal(unlike.status, 204);
});

test('sin coincidencias devuelve vacío (sin inferencias sensibles)', async () => {
  const user = await createTestUser({ name: 'Sin match' });
  await User.updateOne({ _id: user._id }, { $set: { interests: ['buceo'], availability: ['morning'] } });
  const token = tokenFor({ _id: user._id, role: (user as any).role ?? 'user' });

  await createTrip({ title: 'No encaja', interests: ['teatro', 'museos'], startsAt: future(20), endsAt: future(22) });

  const res = await api('/api/trips/recommended', { token });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, []);
});

test('acceso a recomendaciones requiere sesión (bloqueo de acceso sin autenticación)', async () => {
  const res = await api('/api/trips/recommended');
  assert.equal(res.status, 401);

  // un usuario sin intereses explícitos ni actividad tampoco recibe recomendaciones inventadas
  const empty = await createTestUser({ name: 'Vac?o' });
  const token = tokenFor({ _id: empty._id, role: (empty as any).role ?? 'user' });
  await createTrip({ title: 'Viaje cualquiera', interests: ['senderismo'], startsAt: future(15), endsAt: future(16) });
  const res2 = await api('/api/trips/recommended', { token });
  assert.equal(res2.status, 200);
  assert.deepEqual(res2.body, []);
});
