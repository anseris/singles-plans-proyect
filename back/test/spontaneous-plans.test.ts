import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { ChatMessage } from '../src/models/chat-message.model.js';
import { SpontaneousPlan } from '../src/models/spontaneous-plan.model.js';
import { SpontaneousPlanEnrollment } from '../src/models/spontaneous-plan-enrollment.model.js';
import { UserBlock } from '../src/models/user-block.model.js';
import { UserReport } from '../src/models/user-report.model.js';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';

before(async () => {
  await setupTestApi();
});

beforeEach(async () => {
  await resetDatabase();
});

after(async () => {
  await teardownTestApi();
});

function future(minutes: number): string {
  return new Date(Date.now() + minutes * 60 * 1000).toISOString();
}

async function createPlan(
  token: string,
  overrides: Record<string, unknown> = {},
) {
  return api('/api/spontaneous-plans', {
    method: 'POST',
    token,
    body: {
      activity: 'Café y paseo',
      zone: 'Malasaña',
      meetingPoint: 'Puerta del metro, junto al quiosco',
      startsAt: future(30),
      capacity: 4,
      ...overrides,
    },
  });
}

test('plan espontáneo: crear, listar, caducar y cancelar', async () => {
  const owner = await createTestUser({ name: 'Ana' });
  const other = await createTestUser({ name: 'Luis', email: 'luis@test.local' });
  const ownerToken = tokenFor(owner);
  const otherToken = tokenFor(other);

  const created = await createPlan(ownerToken);
  assert.equal(created.status, 201);
  assert.equal(created.body.activity, 'Café y paseo');
  assert.equal(created.body.zone, 'Malasaña');
  assert.equal(created.body.capacity, 4);
  assert.equal(created.body.enrolledCount, 1);
  assert.equal(created.body.availableSeats, 3);
  assert.equal(created.body.isMine, true);
  assert.equal(created.body.isEnrolled, true);
  assert.ok(created.body.expiresAt);

  const listed = await api('/api/spontaneous-plans', { token: otherToken });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.items.length, 1);
  assert.equal(listed.body.items[0]._id, created.body._id);
  assert.equal(listed.body.items[0].createdBy.name, 'Ana');
  assert.equal(listed.body.items[0].isMine, false);
  assert.equal(listed.body.items[0].isEnrolled, false);
  assert.equal(listed.body.items[0].meetingPoint, undefined);

  const forbidden = await api(`/api/spontaneous-plans/${created.body._id}/cancel`, {
    method: 'POST',
    token: otherToken,
  });
  assert.equal(forbidden.status, 403);

  const cancelled = await api(`/api/spontaneous-plans/${created.body._id}/cancel`, {
    method: 'POST',
    token: ownerToken,
  });
  assert.equal(cancelled.status, 200);

  const afterCancel = await api('/api/spontaneous-plans');
  assert.deepEqual(afterCancel.body.items, []);
});

test('plan espontáneo: validaciones y caducidad automática', async () => {
  const user = await createTestUser();
  const token = tokenFor(user);

  const missing = await createPlan(token, { activity: '' });
  assert.equal(missing.status, 400);

  const missingMeetingPoint = await createPlan(token, { meetingPoint: '   ' });
  assert.equal(missingMeetingPoint.status, 400);

  const past = await createPlan(token, {
    startsAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  });
  assert.equal(past.status, 400);

  const badCapacity = await createPlan(token, { capacity: 0 });
  assert.equal(badCapacity.status, 400);

  const noAuth = await api('/api/spontaneous-plans', {
    method: 'POST',
    body: { activity: 'Tapeo', zone: 'Centro', meetingPoint: 'Plaza', startsAt: future(10), capacity: 3 },
  });
  assert.equal(noAuth.status, 401);

  // Caducado: no aparece en listado ni admite altas.
  await SpontaneousPlan.create({
    activity: 'Plan pasado',
    zone: 'Centro',
    meetingPoint: 'Punto privado',
    startsAt: new Date(Date.now() - 4 * 60 * 60 * 1000),
    expiresAt: new Date(Date.now() - 60 * 60 * 1000),
    capacity: 3,
    enrolledCount: 1,
    createdBy: user._id,
    status: 'active',
  });
  const listed = await api('/api/spontaneous-plans');
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.items, []);
});

test('plan espontáneo: denunciar crea reporte y bloquea abuso', async () => {
  const owner = await createTestUser({ name: 'Creador' });
  const reporter = await createTestUser({ name: 'Reporta', email: 'reporta@test.local' });
  const ownerToken = tokenFor(owner);
  const reporterToken = tokenFor(reporter);

  const created = await createPlan(ownerToken, { activity: 'Partida rápida', zone: 'Chamberí' });
  assert.equal(created.status, 201);

  const own = await api(`/api/spontaneous-plans/${created.body._id}/report`, {
    method: 'POST', token: ownerToken, body: { reason: 'Motivo' },
  });
  assert.equal(own.status, 400);

  const report = await api(`/api/spontaneous-plans/${created.body._id}/report`, {
    method: 'POST', token: reporterToken, body: { reason: 'Contenido inapropiado' },
  });
  assert.equal(report.status, 201);
  const stored = await UserReport.find({ reporter: reporter._id, reported: owner._id }).lean();
  assert.equal(stored.length, 1);
  assert.match(String(stored[0]?.reason), /Plan espontáneo/);

  const missingReason = await api(`/api/spontaneous-plans/${created.body._id}/report`, {
    method: 'POST', token: reporterToken, body: { reason: '   ' },
  });
  assert.equal(missingReason.status, 400);

  const notFound = await api(`/api/spontaneous-plans/${new mongoose.Types.ObjectId().toString()}/report`, {
    method: 'POST', token: reporterToken, body: { reason: 'Motivo' },
  });
  assert.equal(notFound.status, 404);
});

test('privacidad: punto de encuentro solo para creador y miembros', async () => {
  const owner = await createTestUser({ name: 'Ana' });
  const member = await createTestUser({ name: 'Luis', email: 'luis@test.local' });
  const outsider = await createTestUser({ name: 'Marta', email: 'marta@test.local' });
  const ownerToken = tokenFor(owner);
  const memberToken = tokenFor(member);
  const outsiderToken = tokenFor(outsider);
  const point = 'Café La Esquina, calle Fuencarral 12';

  const created = await createPlan(ownerToken, { meetingPoint: point, capacity: 3 });
  assert.equal(created.status, 201);
  assert.equal(created.body.meetingPoint, point);

  const stored = await SpontaneousPlan.findById(created.body._id).select('+meetingPoint').lean();
  assert.equal(stored?.meetingPoint, point);

  for (const token of [undefined, outsiderToken]) {
    const list = await api('/api/spontaneous-plans', { token });
    assert.equal(list.status, 200);
    assert.equal(JSON.stringify(list.body).includes(point), false);
    const detail = await api(`/api/spontaneous-plans/${created.body._id}`, { token });
    assert.equal(detail.status, 200);
    assert.equal(detail.body.meetingPoint, undefined);
    assert.equal(JSON.stringify(detail.body).includes(point), false);
  }

  const joined = await api(`/api/spontaneous-plans/${created.body._id}/enroll`, {
    method: 'POST', token: memberToken,
  });
  assert.equal(joined.status, 201);
  assert.equal(joined.body.meetingPoint, point);
  assert.equal(joined.body.enrolledCount, 2);
  assert.equal(joined.body.availableSeats, 1);
  assert.equal(joined.body.isEnrolled, true);

  const memberList = await api('/api/spontaneous-plans', { token: memberToken });
  assert.equal(memberList.body.items[0].meetingPoint, point);
  const memberDetail = await api(`/api/spontaneous-plans/${created.body._id}`, { token: memberToken });
  assert.equal(memberDetail.body.meetingPoint, point);

  // El aviso por chat al miembro incluye el punto, pero las respuestas públicas nunca lo filtran.
  const chat = await ChatMessage.find({ kind: 'spontaneous-plan-joined', recipient: member._id }).lean();
  assert.equal(chat.length, 1);
  assert.match(String(chat[0]?.content), /Café La Esquina/);

  const left = await api(`/api/spontaneous-plans/${created.body._id}/enroll`, {
    method: 'DELETE', token: memberToken,
  });
  assert.equal(left.status, 200);
  assert.equal(left.body.plan.meetingPoint, undefined);
  assert.equal(left.body.plan.enrolledCount, 1);

  const afterLeave = await api(`/api/spontaneous-plans/${created.body._id}`, { token: memberToken });
  assert.equal(afterLeave.body.meetingPoint, undefined);
  const afterLeaveList = await api('/api/spontaneous-plans', { token: memberToken });
  assert.equal(JSON.stringify(afterLeaveList.body).includes(point), false);
});

test('concurrencia: aforo atómico con última plaza y alta duplicada', async () => {
  const owner = await createTestUser({ name: 'Ana' });
  const created = await createPlan(tokenFor(owner), { capacity: 2 });
  assert.equal(created.status, 201);

  const competitors = await Promise.all(Array.from({ length: 5 }, (_, index) =>
    createTestUser({ name: `Persona ${index}`, email: `p${index}@test.local` })));
  const results = await Promise.all(competitors.map(competitor =>
    api(`/api/spontaneous-plans/${created.body._id}/enroll`, {
      method: 'POST', token: tokenFor(competitor),
    })));
  assert.equal(results.filter(result => result.status === 201).length, 1);
  assert.equal(results.filter(result => result.status === 409).length, 4);

  const plan = await SpontaneousPlan.findById(created.body._id).lean();
  assert.equal(plan?.enrolledCount, 2);
  const active = await SpontaneousPlanEnrollment.countDocuments({ plan: created.body._id, status: 'active' });
  assert.equal(active, 2);

  const winner = competitors[results.findIndex(result => result.status === 201)];
  const duplicate = await Promise.all([0, 1].map(() =>
    api(`/api/spontaneous-plans/${created.body._id}/enroll`, {
      method: 'DELETE', token: tokenFor(winner),
    })));
  assert.equal(duplicate.filter(result => result.status === 200).length, 1);
  assert.equal(duplicate.filter(result => result.status === 404).length, 1);
  const afterLeave = await SpontaneousPlan.findById(created.body._id).lean();
  assert.equal(afterLeave?.enrolledCount, 1);

  const sameUser = await Promise.all([0, 1].map(() =>
    api(`/api/spontaneous-plans/${created.body._id}/enroll`, {
      method: 'POST', token: tokenFor(winner),
    })));
  assert.equal(sameUser.filter(result => result.status === 201).length, 1);
  assert.equal(sameUser.filter(result => result.status === 409).length, 1);
  const consistent = await SpontaneousPlan.findById(created.body._id).lean();
  assert.equal(consistent?.enrolledCount, 2);
  assert.equal(await SpontaneousPlanEnrollment.countDocuments({ plan: created.body._id, status: 'active' }), 2);
});

test('baja, reinscripción y avisos al creador y a los miembros', async () => {
  const owner = await createTestUser({ name: 'Ana' });
  const member = await createTestUser({ name: 'Luis', email: 'luis@test.local' });
  const ownerToken = tokenFor(owner);
  const memberToken = tokenFor(member);

  const created = await createPlan(ownerToken);
  const id = created.body._id;
  const joined = await api(`/api/spontaneous-plans/${id}/enroll`, { method: 'POST', token: memberToken });
  assert.equal(joined.status, 201);

  const ownerReceipts = await api('/api/receipts', { token: ownerToken });
  const joinNotice = ownerReceipts.body.find((item: any) => item.spontaneousPlan && item.message.includes('se ha apuntado'));
  assert.ok(joinNotice);
  assert.equal(joinNotice.read, false);
  assert.equal(JSON.stringify(joinNotice).includes('Puerta del metro'), false);

  const left = await api(`/api/spontaneous-plans/${id}/enroll`, { method: 'DELETE', token: memberToken });
  assert.equal(left.status, 200);
  assert.equal((await SpontaneousPlan.findById(id).lean())?.enrolledCount, 1);

  const leaveMessages = await ChatMessage.find({ kind: 'spontaneous-plan-left', recipient: owner._id }).lean();
  assert.equal(leaveMessages.length, 1);
  assert.match(String(leaveMessages[0]?.content), /Luis/);

  const rejoined = await api(`/api/spontaneous-plans/${id}/enroll`, { method: 'POST', token: memberToken });
  assert.equal(rejoined.status, 201);
  assert.equal((await SpontaneousPlan.findById(id).lean())?.enrolledCount, 2);

  const cancelled = await api(`/api/spontaneous-plans/${id}/cancel`, { method: 'POST', token: ownerToken });
  assert.equal(cancelled.status, 200);
  const memberReceipts = await api('/api/receipts', { token: memberToken });
  const cancelNotice = memberReceipts.body.find((item: any) => item.spontaneousPlan && item.title.includes('cancelado'));
  assert.ok(cancelNotice);
  assert.equal(JSON.stringify(cancelNotice).includes('Puerta del metro'), false);
  const cancelChats = await ChatMessage.find({ kind: 'spontaneous-plan-cancelled', recipient: member._id }).lean();
  assert.equal(cancelChats.length, 1);

  const marked = await api(`/api/receipts/${cancelNotice.id}/read`, { method: 'POST', token: memberToken });
  assert.equal(marked.status, 200);
  const afterRead = await api('/api/receipts', { token: memberToken });
  assert.equal(afterRead.body.some((item: any) => item.id === cancelNotice.id), false);
});

test('límites de abuso y bloqueos', async () => {
  const owner = await createTestUser({ name: 'Ana' });
  const ownerToken = tokenFor(owner);
  const first = await createPlan(ownerToken, { activity: 'Plan 0' });
  assert.equal(first.status, 201);
  for (let index = 1; index < 3; index += 1) {
    const created = await createPlan(ownerToken, { activity: `Plan ${index}` });
    assert.equal(created.status, 201);
  }
  const tooMany = await createPlan(ownerToken, { activity: 'Plan 4' });
  assert.equal(tooMany.status, 429);

  const other = await createTestUser({ name: 'Luis', email: 'luis@test.local' });
  const otherToken = tokenFor(other);
  await UserBlock.create({ blocker: owner._id, blocked: other._id });
  const blockedJoin = await api(`/api/spontaneous-plans/${first.body._id}/enroll`, {
    method: 'POST', token: otherToken,
  });
  assert.equal(blockedJoin.status, 403);
  assert.equal((await SpontaneousPlan.findById(first.body._id).lean())?.enrolledCount, 1);
});
