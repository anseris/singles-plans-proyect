import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Types } from 'mongoose';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { Trip } from '../src/models/trip.model.js';
import { SpontaneousPlan } from '../src/models/spontaneous-plan.model.js';
import { UserBlock } from '../src/models/user-block.model.js';
import { Event } from '../src/models/event.model.js';
import { stream } from './helpers.js';
import { EventChatMessage } from '../src/models/event-chat-message.model.js';
import { ChatConversation } from '../src/models/chat-conversation.model.js';
import { Group } from '../src/models/group.model.js';
import { GroupMembership } from '../src/models/group-membership.model.js';
import { Waitlist } from '../src/models/waitlist.model.js';
import { User } from '../src/models/user.model.js';

before(setupTestApi);
beforeEach(resetDatabase);
after(teardownTestApi);

async function fixture() {
  const people = await Promise.all(['Ana', 'Bea', 'Leo', 'Max'].map((name, i) =>
    createTestUser({ name, role: i === 3 ? 'admin' : 'user' })));
  const [owner, a, b, admin] = people.map(tokenFor);
  const event = await Event.create({
    title: 'Excursión de prueba', description: 'Plan de prueba', createdBy: people[0]._id,
    type: 'event', status: 'published', capacity: 4, group: new Types.ObjectId(), location: 'Prueba',
    startsAt: new Date(Date.now() + 86400000), endsAt: new Date(Date.now() + 90000000),
  });
  const path = '/api/messages/events/' + event.id;
  const seat = '/api/events/' + event.id + '/enroll';
  const register = (token: string, method: 'POST' | 'DELETE' = 'POST') => api(seat, { token, method, body: {} });
  const send = (token: string, content: string) =>
    api(path, { method: 'POST', token, body: { content, sender: people[3].id } });
  const inbox = async (token: string) => (await api('/api/messages', { token })).body
    .find((item: { eventId?: string }) => item.eventId === event.id);
  const thread = (token: string) => api(path, { token });
  const read = (token: string) => api(path + '/read', { method: 'POST', token });
  return { people, owner, a, b, admin, event, path, register, send, inbox, thread, read };
}

test('los invitados respetan la plaza ofrecida a otra cuenta', async () => {
  const { event, people, a, b } = await fixture();
  const url = '/api/events/' + event.id + '/enroll';
  const offerId = new Types.ObjectId();
  await Waitlist.create({ _id: 'events:' + event.id,
    entries: [{ _id: offerId, user: people[2]._id, expiresAt: new Date(Date.now() + 600000) }] });
  const join = (token: string, guestCount: number, offerId?: string) =>
    api(url, { method: 'POST', token, body: { guestCount, offerId } });
  assert.equal((await join(a, 3)).status, 409);
  assert.equal((await join(a, 2)).status, 201);
  assert.equal((await join(b, 1, String(offerId))).status, 409);
  assert.equal((await join(b, 0, String(offerId))).status, 201);
  assert.equal((await Event.findById(event.id))?.enrolledCount, 4);
});

test('invitados, aforo concurrente, privacidad del chat y nueva inscripción', async () => {
  const { event, owner, a, b, path, send, inbox, thread, read, register } = await fixture();
  const url = '/api/events/' + event.id;
  const join = (token: string, guestCount: unknown, chatOptIn: unknown = false) =>
    api(url + '/enroll', { method: 'POST', token, body: { guestCount, chatOptIn } });
  for (const invalid of [-1, 0.5, '2', null]) assert.equal((await join(a, invalid)).status, 400);
  assert.equal((await join(a, 0, 'false')).status, 400);
  assert.equal((await join(a, 4)).status, 409);
  const results = await Promise.all([join(a, 2), join(b, 2)]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  const token = results[0].status === 201 ? a : b;
  const details = async (viewer: string) => (await api(url + '/details', { token: viewer })).body;
  assert.equal((await details(token)).guestCount, 2);
  assert.equal((await details(token)).chatOptIn, false);
  assert.equal((await details(owner)).chatOptIn, undefined);
  assert.equal((await details(owner)).enrolledCount, 3);
  const attendees = async () => (await api(url + '/attendees', { token: owner })).body;
  const [person] = await attendees();
  assert.equal(person.guestCount, 2);
  assert.equal('chatOptIn' in person, false);
  assert.equal((await send(owner, 'Saludos')).status, 201);
  assert.equal(await inbox(token), undefined);
  assert.equal((await thread(token)).status, 403);
  assert.equal((await send(token, 'No autorizado')).status, 403);
  assert.equal((await read(token)).status, 403);
  assert.equal((await stream(path, token, AbortSignal.timeout(3000))).status, 403);
  assert.equal((await register(token, 'DELETE')).status, 200);
  assert.equal((await attendees())[0].guestCount, undefined);
  assert.equal((await Event.findById(event.id))?.enrolledCount, 0);
  assert.equal((await join(token, 0, true)).status, 201);
  assert.deepEqual((await thread(token)).body.messages, []);
  assert.equal((await send(token, 'Hola')).status, 201);
});

test('SSE de evento: exige plaza, avisa sin texto y revoca al salir del evento', async () => {
  const { owner, a, b, path, register, send } = await fixture();
  const abort = new AbortController();
  const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(6000)]);
  try {
    assert.equal((await api(path + '/stream?token=ignorado')).status, 401);
    assert.equal((await stream(path, b, signal)).status, 403);
    await register(a);
    const response = await stream(path, a, signal);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type')!, /text\/event-stream/);
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    assert.equal((await reader.read()).value, 'data: ready\n\n');
    await send(owner, 'Mensaje de prueba');
    assert.equal((await reader.read()).value, 'data: changed\n\n');
    await register(a, 'DELETE');
    await send(owner, 'Tras la baja');
    assert.equal((await reader.read()).value, 'data: revoked\n\n');
    assert.ok((await reader.read()).done);
    assert.equal((await stream(path, a, signal)).status, 403);
  } finally { abort.abort(); }
});

test('referencias de evento: rechaza HTML, URL, tipos y campos inventados y retira enlaces caducados', async () => {
  const { people, owner, a, b, event, path, register, thread } = await fixture();
  await register(a);
  const send = (body: unknown, token = owner) => api(path, { method: 'POST', token, body });
  const ref = { kind: 'plan', planRef: 'event:' + event.id };
  for (const planRef of [null, 1, { id: event.id }, 'event:123', 'https://example.org', '<b>Plan</b>',
    'user:' + event.id, ref.planRef + '/extra']) {
    assert.equal((await send({ kind: 'plan', planRef })).status, 400);
  }
  for (const extra of [{ url: 'https://example.org' }, { content: '<a>Hola</a>' }, { title: 'Otro' }, { html: '' }]) {
    assert.equal((await send({ ...ref, ...extra })).status, 400);
  }
  assert.equal((await send(ref, b)).status, 403);
  assert.equal((await send(ref)).status, 201);
  assert.equal((await thread(a)).body.messages[0].plan.id, event.id);
  const quick = await SpontaneousPlan.create({
    createdBy: people[0]._id, activity: 'Paseo', zone: 'Centro', meetingPoint: 'Puerta privada',
    status: 'active', startsAt: new Date(Date.now()+60000), expiresAt: new Date(Date.now()+7200000), capacity: 4,
  });
  const fast = { kind: 'plan', planRef: 'spontaneous:' + quick.id };
  const sent = await send(fast);
  assert.equal(sent.status, 201);
  assert.deepEqual(Object.keys(sent.body.plan).sort(), ['id','kind','startsAt','title']);
  assert.equal((await thread(a)).body.messages[1].plan.title, 'Paseo');
  await SpontaneousPlan.updateOne({ _id: quick._id }, { expiresAt: new Date(0) });
  assert.equal((await send(fast)).status, 422);
  const stale = (await thread(a)).body.messages[1];
  assert.equal(stale.plan, null);
  assert.ok(!JSON.stringify(stale).includes(quick.id));
  assert.ok(!JSON.stringify(stale).includes('Paseo'));
  await register(a, 'DELETE');
  assert.equal((await thread(a)).status, 403);
});

test('privados: favoritos propios, bloqueo, cancelación y eliminación de mensajes de plan', async () => {
  const { people, a, b, event } = await fixture();
  await User.updateOne({ _id: people[2]._id }, { contactPermission: 'cualquiera' });
  const trip = new Types.ObjectId();
  await Trip.collection.insertOne({ _id: trip, title: 'Costa', createdBy: people[0]._id,
    publication: 'published', startsAt: event.startsAt, coordinatorContact: { phone: 'privado' } });
  await User.updateOne({ _id: people[1]._id }, { favoriteTrips: [trip], favoriteEvents: [event._id] });
  const options = async (token: string) => (await api('/api/messages/plans', { token })).body;
  assert.equal((await options(a)).filter((p: any) => p.favorite).length, 2);
  assert.equal((await options(b)).filter((p: any) => p.favorite).length, 0);
  const opened = await api('/api/messages/conversations', { method: 'POST', token: a, body: { recipientId: people[2].id } });
  const url = '/api/messages/' + opened.body.id;
  const send = (planRef: string) => api(url, { method: 'POST', token: a, body: { kind: 'plan', planRef } });
  const read = async () => (await api(url, { token: b })).body.messages;
  const msg = await send('trip:' + trip);
  assert.equal(msg.status, 201);
  assert.equal((await send('event:' + event.id)).status, 201);
  const initial = await read();
  assert.equal(initial[0].plan.title, 'Costa');
  assert.equal(initial[0].plan.favorite, undefined);
  assert.equal(initial[0].planRef, undefined);
  assert.equal(initial[0].plan.coordinatorContact, undefined);
  await User.updateOne({ _id: people[1]._id }, { favoriteTrips: [] });
  assert.equal((await read())[0].plan.title, 'Costa');
  await UserBlock.create({ blocker: people[2]._id, blocked: people[0]._id });
  assert.deepEqual((await read()).map((m: any) => m.plan), [null,null]);
  assert.deepEqual(await options(b), []);
  await UserBlock.deleteMany({});
  await Trip.updateOne({ _id: trip }, { operation: 'cancelled' });
  await Event.updateOne({ _id: event._id }, { status: 'cancelled' });
  assert.equal((await send('trip:' + trip)).status, 422);
  assert.equal((await send('event:' + event.id)).status, 422);
  assert.deepEqual((await read()).map((m: any) => m.plan), [null,null]);
  assert.deepEqual(await options(a), []);
  assert.equal((await api(url + '/messages/' + msg.body.id, { method: 'DELETE', token: a })).status, 204);
  await UserBlock.create({ blocker: people[2]._id, blocked: people[1]._id });
  assert.equal((await send('event:' + event.id)).status, 403);
});

test('solo acceden titular y plazas activas, incluso por URL directa y tras cancelaciones', async () => {
  const { people, owner, a, b, admin, event, path, register, send, inbox, thread, read } = await fixture();
  assert.equal((await api(path)).status, 401);
  assert.equal((await api(path, { token: 'caducado' })).status, 401);
  await Waitlist.create({ _id: 'events:' + event.id, entries: [{ user: people[2]._id }] });
  for (const token of [a, b, admin]) {
    assert.equal((await thread(token)).status, 403);
    assert.equal((await read(token)).status, 403);
    assert.equal((await send(token, 'Prueba')).status, 403);
    assert.equal(await inbox(token), undefined);
  }
  await Waitlist.deleteMany({});
  assert.equal((await thread(owner)).status, 200);
  assert.equal((await register(a)).status, 201);
  assert.equal((await send(a, '   ')).status, 400);
  assert.equal((await send(a, 'x'.repeat(2001))).status, 400);
  const sent = await send(a, 'Hola');
  assert.equal(sent.status, 201);
  assert.equal(sent.body.senderId, people[1].id);
  assert.equal((await inbox(owner)).unreadCount, 1);
  assert.equal((await read(owner)).status, 204);
  assert.equal((await inbox(owner)).unreadCount, 0);
  assert.equal(await ChatConversation.countDocuments(), 0);
  await Event.updateOne({ _id: event.id }, {
    startsAt: new Date(Date.now() - 7200000), endsAt: new Date(Date.now() - 3600000),
  });
  assert.equal((await send(a, 'Gracias')).status, 201);
  for (const status of ['cancelled', 'archived']) {
    await Event.updateOne({ _id: event.id }, { status });
    assert.equal((await thread(a)).status, 403);
    assert.equal((await send(owner, 'Prueba')).status, 403);
    assert.equal(await inbox(a), undefined);
  }
});

test('la última alta delimita historial, vista previa y mensajes sin leer', async () => {
  const { owner, a, event, register, send, inbox, thread, read } = await fixture();
  assert.equal(await inbox(owner), undefined);
  await send(owner, 'Antes');
  await register(a);
  assert.deepEqual((await thread(a)).body.messages, []);
  assert.equal(await inbox(a), undefined);
  await send(owner, 'Primera alta');
  assert.equal((await inbox(a)).unreadCount, 1);
  assert.equal((await register(a, 'DELETE')).status, 200);
  assert.equal((await read(a)).status, 403);
  assert.equal((await send(a, 'Sin plaza')).status, 403);
  assert.equal((await thread(a)).status, 403);
  assert.equal(await inbox(a), undefined);
  await send(owner, 'Durante la baja');
  await register(a);
  assert.equal(await inbox(a), undefined);
  await send(owner, 'Segunda alta');
  const chat = (await thread(a)).body;
  assert.equal(chat.id, 'event-' + event.id);
  assert.equal(chat.messages.length, 1);
  assert.equal(chat.messages[0].content, 'Segunda alta');
  assert.equal(chat.messages[0].senderName, 'Ana');
  assert.equal(chat.messages[0].email, undefined);
  await read(a);
  assert.equal((await inbox(a)).unreadCount, 0);
  assert.equal((await thread(owner)).body.messages.length, 4);
  const response = await api('/api/messages/events/' + event.id, {
    method: 'POST', token: a, body: { content: 'Respuesta', replyTo: chat.messages[0].id },
  });
  assert.equal(response.body.reply.content, 'Segunda alta');
  assert.equal((await thread(owner)).body.messages.at(-1).reply.senderName, 'Ana');
  const item = '/api/messages/events/' + event.id + '/messages/' + response.body.id;
  assert.equal((await api(item + '/reaction', { token: owner, method: 'PATCH', body: { emoji: '👏' } })).status, 204);
  assert.equal((await thread(a)).body.messages.at(-1).reactions[0].emoji, '👏');
  assert.equal((await api(item, { token: owner, method: 'DELETE' })).status, 403);
  assert.equal((await api(item, { token: a, method: 'DELETE' })).status, 204);
  assert.equal((await api('/api/events/' + event.id, { method: 'DELETE', token: owner })).status, 204);
  assert.equal(await EventChatMessage.countDocuments(), 0);
});

test('bloqueos y denuncias ocultan mensajes en ambos sentidos sin expulsar a terceros', async () => {
  const { people, owner, a, b, register, send, inbox, thread } = await fixture();
  await register(a);
  await register(b);
  await send(owner, 'Común');
  await send(a, 'Mensaje A');
  const target = '/api/users/' + people[1].id;
  assert.equal((await api(target + '/block', { token: b, method: 'POST' })).status, 204);
  assert.equal((await inbox(b)).lastMessage.content, 'Común');
  assert.equal((await inbox(b)).unreadCount, 1);
  await send(b, 'Mensaje B');
  assert.equal((await thread(a)).body.messages.length, 2);
  assert.equal((await thread(owner)).body.messages.length, 3);
  await api(target + '/block', { token: b, method: 'DELETE' });
  assert.equal((await thread(b)).body.messages.length, 3);
  await api(target + '/report', { token: b, method: 'POST', body: { reason: 'Prueba' } });
  assert.equal((await thread(b)).body.messages.length, 2);
  assert.equal((await thread(a)).body.messages.length, 2);
  await User.updateOne({ _id: people[1]._id }, { deactivatedAt: new Date() });
  assert.equal((await thread(a)).status, 403);
  assert.equal((await thread(owner)).body.messages.length, 2);
});

test('activar el chat conserva el alta opcional en el grupo del evento', async () => {
  const { people, event, a, owner, send, thread } = await fixture();
  await Group.create({
    _id: event.group, name: 'Grupo de prueba', description: 'Prueba', createdBy: people[0]._id,
  });
  await send(owner, 'Anterior');
  const response = await api('/api/events/' + event.id + '/enroll', {
    method: 'POST', token: a, body: { joinGroup: true },
  });
  assert.equal(response.status, 201);
  assert.ok(await GroupMembership.exists({ group: event.group, user: people[1]._id }));
  assert.deepEqual((await thread(a)).body.messages, []);
});

test('creación con chat desactivado e invitación privada hasta la publicación', async () => {
  const { people, owner, a } = await fixture();
  const group = await Group.create({ name: 'Organización', description: 'Prueba', createdBy: people[0]._id });
  const search = '/api/events/coorganizer-candidates?q=Bea';
  assert.equal((await api(search, { token: a })).status, 403);
  const candidates = (await api(search, { token: owner })).body.candidates;
  assert.equal(candidates[0].id, people[1].id);
  assert.equal(candidates[0].email, undefined);
  const invitation = { id: people[1].id, attendees: true, announcements: false };
  const input = {
    title: 'Paseo', description: 'Paseo de prueba', groupId: group.id, type: 'event',
    startsAt: new Date(Date.now() + 86400000), endsAt: new Date(Date.now() + 90000000),
    price: 0, capacity: 4, location: 'Prueba', status: 'draft', chatEnabled: false,
    meetingPoint: { name: 'Plaza', address: 'Centro', latitude: null, longitude: null, placeId: '' },
    invitations: [invitation],
  };
  const create = (body: unknown) => api('/api/events', { token: owner, method: 'POST', body });
  for (const invitations of [[invitation, invitation], [{ ...invitation, accepted: true }],
    [{ ...invitation, attendees: false }], [{ ...invitation, id: people[0].id }]]) {
    assert.equal((await create({ ...input, invitations })).status, 400);
  }
  const created = await create(input);
  assert.equal(created.status, 201);
  const id = created.body._id;
  const path = '/api/events/' + id;
  const details = (await api(path + '/details', { token: owner })).body;
  assert.equal(details.chatEnabled, false);
  assert.deepEqual(details.invitations, [{ ...invitation, name: 'Bea' }]);
  assert.equal((await api(path, { method: 'PATCH', token: owner, body: { ...input, status: 'pending' } })).status, 200);
  assert.equal((await api('/api/receipts', { token: a })).body.length, 0);
  await Event.updateOne({ _id: id }, { status: 'published' });
  assert.equal((await api(path + '/details')).body.invitations, undefined);
  const [notice] = (await api('/api/receipts', { token: a })).body;
  assert.equal(notice.eventId, id);
  const decision = await api(path + '/coorganizers/' + notice.id + '/decision',
    { method: 'POST', token: a, body: { accept: true } });
  assert.equal(decision.status, 200);
  for (const token of [owner, a]) {
    const chat = '/api/messages/events/' + id;
    assert.equal((await api(chat, { token })).status, 403);
    assert.equal((await api(chat, { token, method: 'POST', body: { content: 'Hola' } })).status, 403);
    assert.equal((await api(chat + '/read', { token, method: 'POST' })).status, 403);
    assert.ok(!(await api('/api/messages', { token })).body.some((item: any) => item.eventId === id));
  }
});
