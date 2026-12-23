import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Types } from 'mongoose';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { stream } from './helpers.js';
import { ChatConversation } from '../src/models/chat-conversation.model.js';
import { UserBlock } from '../src/models/user-block.model.js';
import { Group } from '../src/models/group.model.js';
import { GroupMembership } from '../src/models/group-membership.model.js';
import { deleteGroupsWithEvents } from '../src/services/subscriptions.js';
import { SpontaneousPlan } from '../src/models/spontaneous-plan.model.js';
import { ChatMessage } from '../src/models/chat-message.model.js';

before(setupTestApi);
beforeEach(resetDatabase);
after(teardownTestApi);

const base = '/api/messages';
const post = (path: string, token: string, body = {}) => api(path, { method: 'POST', token, body });

test('SSE privado: aísla hilos, admite reconexión y revoca al bloquear', async () => {
  const [a,b,c] = await Promise.all(['A','B','C'].map(name => createTestUser({ name, contactPermission:'cualquiera' })));
  const owner = tokenFor(a), member = tokenFor(b), outsider = tokenFor(c);
  const ab = base + '/' + (await post(base + '/conversations', owner, { recipientId:b.id })).body.id;
  const ac = base + '/' + (await post(base + '/conversations', owner, { recipientId:c.id })).body.id;
  const abort = new AbortController();
  const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(7000)]);
  try {
    assert.equal((await stream(ab, outsider, signal)).status,403);
    const first = await stream(ab, member, signal);
    assert.equal(first.status,200);
    await first.body!.cancel();
    await post(ab, owner, { content:'Durante la desconexión' });
    const reader = (await stream(ab, member, signal)).body!.pipeThrough(new TextDecoderStream()).getReader();
    assert.equal((await reader.read()).value,'data: ready\n\n');
    assert.equal((await api(ab,{token:member})).body.messages.length,1);
    await post(ac,owner,{content:'Otro hilo'});
    await post(ab,owner,{content:'Para B'});
    assert.equal((await reader.read()).value,'data: changed\n\n');
    await UserBlock.create({blocker:a._id,blocked:b._id});
    const last = (await api(ab,{token:owner})).body.messages.at(-1);
    assert.equal((await api(ab + '/messages/' + last.id,{method:'DELETE',token:owner})).status,204);
    assert.equal((await reader.read()).value,'data: revoked\n\n');
    assert.ok((await reader.read()).done);
    assert.equal((await stream(ab,member,signal)).status,403);
  } finally { abort.abort(); }
});

test('SSE de grupo: excluye invitados y cierra al retirar a un miembro', async () => {
  const [a,b,c] = await Promise.all([createTestUser(),createTestUser(),createTestUser()]);
  const group = await Group.create({ name:'SSE', description:'Chat', createdBy:a._id });
  await GroupMembership.insertMany([b,c].map(user => ({group:group._id,user:user._id})));
  const room = await ChatConversation.create({
    pairKey:'group:' + group.id,group:group._id,sequence:0,
    members:[{user:a._id,role:'owner'},{user:b._id,role:'member'},{user:c._id,role:'invited'}],
  });
  const path = base + '/groups/' + room.id;
  const abort = new AbortController();
  const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(6000)]);
  try {
    assert.equal((await stream(path,tokenFor(c),signal)).status,403);
    assert.equal((await stream(base + '/' + room.id,tokenFor(b),signal)).status,403);
    const reader = (await stream(path,tokenFor(b),signal)).body!.pipeThrough(new TextDecoderStream()).getReader();
    assert.equal((await reader.read()).value,'data: ready\n\n');
    await api(path,{method:'PATCH', token:tokenFor(a), body:{action:'remove', target:b.id}});
    assert.equal((await reader.read()).value,'data: revoked\n\n');
    assert.ok((await reader.read()).done);
    assert.equal((await stream(path,tokenFor(b),signal)).status,403);
  } finally { abort.abort(); }
});

test('los planes fijados se resuelven de nuevo para cada miembro del grupo', async () => {
  const a = await createTestUser(), b = await createTestUser();
  const group = await Group.create({ name: 'Grupo', description: 'Chat', createdBy: a._id });
  await GroupMembership.create({ group: group._id, user: b._id });
  const room = await ChatConversation.create({
    pairKey: 'group:' + group.id, group: group._id, sequence: 0,
    members: [{ user: a._id, role: 'owner' }, { user: b._id, role: 'member' }],
  });
  const plan = await SpontaneousPlan.create({ createdBy: a._id, activity: 'Paseo', zone: 'Centro',
    meetingPoint: 'Privado', startsAt: new Date(), expiresAt: new Date(Date.now()+60000), capacity: 3 });
  const url = base + '/groups/' + room.id;
  const sent = await post(url, tokenFor(a), { kind: 'plan', planRef: 'spontaneous:' + plan.id });
  assert.equal(sent.status, 201);
  await api(url, { method: 'PATCH', token: tokenFor(a), body: { action: 'pin', target: sent.body.id } });
  const read = async () => (await api(url, { token: tokenFor(b) })).body;
  assert.equal((await read()).pins[0].plan.title, 'Paseo');
  await SpontaneousPlan.updateOne({ _id: plan._id }, { status: 'cancelled' });
  assert.equal((await read()).pins[0].plan, null);
  assert.equal((await read()).messages[0].plan, null);
});

test('aísla chats privados, miembros, invitaciones, bloqueos y lectura individual', async () => {
  const people = await Promise.all(['Uno', 'Dos', 'Tres', 'Cuatro'].map(name =>
    createTestUser({ name, contactPermission: 'cualquiera' })));
  const [owner, member, invited, stranger] = people.map(tokenFor);
  const id = new Types.ObjectId();
  const group = await Group.create({ name: 'Prueba', description: 'Chat', createdBy: people[0]._id });
  await GroupMembership.insertMany(people.slice(1, 3).map(p => ({ group: group._id, user: p._id })));
  const room = await ChatConversation.create({
    _id: id, pairKey: 'group:' + group.id, group: group._id, sequence: 0,
    members: ['owner', 'member', 'invited'].map((role, i) => ({ user: people[i]._id, role })),
  });
  const path = base + '/groups/' + id;
  const inbox = async (token: string) => (await api(base, { token })).body
    .find((item: { id: string }) => item.id === 'group-' + room.id);
  assert.equal((await api(path)).status, 401);
  assert.equal((await api(path, { token: 'caducado' })).status, 401);
  assert.equal((await api(base + '/' + id, { token: owner })).status, 404);
  const privateChat = await post(base + '/conversations', owner, { recipientId: people[1].id });
  const privatePath = base + '/' + privateChat.body.id;
  const first = await post(privatePath, owner, { content: 'Privado' });
  assert.equal(first.status, 201);
  assert.equal((await post(privatePath, member, {
    content: 'Respuesta', replyTo: first.body.id,
  })).body.reply.content, 'Privado');
  assert.equal((await api(privatePath, { token: owner })).body.messages[1].reply.id, first.body.id);
  const second = (await api(privatePath, { token: member })).body.messages[1];
  const privateMessage = privatePath + '/messages/' + second.id;
  assert.equal((await api(privateMessage + '/reaction', {
    token: owner, method: 'PATCH', body: { emoji: '👍' },
  })).status, 204);
  assert.equal((await api(privateMessage, { token: owner, method: 'DELETE' })).status, 403);
  assert.equal((await api(privateMessage, { token: member, method: 'DELETE' })).status, 204);
  const privateInbox = (await api(base, { token: owner })).body;
  assert.equal(privateInbox.find((c: { id: string }) => c.id === privateChat.body.id).lastMessage.content, 'Privado');
  assert.equal((await post(path, owner, { content: 'Cruce', replyTo: first.body.id })).status, 400);
  assert.equal(await inbox(owner), undefined);
  assert.equal((await inbox(invited)).unreadCount, 1);
  assert.equal((await api(base + '/groups/' + privateChat.body.id, { token: owner })).status, 403);
  for (const token of [stranger, invited]) {
    assert.equal((await api(path, { token })).status, 403);
    assert.equal((await post(path, token, { content: 'Intento' })).status, 403);
    assert.equal((await post(path + '/read', token)).status, 403);
  }
  assert.equal((await post(path, owner, { content: '  ' })).status, 400);
  assert.equal((await post(path, owner, { content: 'Grupo', sender: people[3].id })).status, 201);
  assert.equal((await inbox(member)).unreadCount, 1);
  assert.equal((await inbox(owner)).unreadCount, 0);
  assert.equal((await inbox(invited)).lastMessage, null);
  assert.equal(await inbox(stranger), undefined);
  const thread = (await api(path, { token: member })).body;
  assert.equal(thread.messages.length, 1);
  assert.equal(thread.messages[0].senderId, people[0].id);
  assert.equal((await post(path + '/read', member)).status, 204);
  assert.equal((await inbox(member)).unreadCount, 0);
  await UserBlock.create({ blocker: people[0]._id, blocked: people[1]._id });
  assert.deepEqual((await api(path, { token: member })).body.messages, []);
  assert.equal(await inbox(member), undefined);
});

test('solo el creador gestiona el chat y cada aceptación reinicia el historial y los fijados', async () => {
  const users = await Promise.all(['Alicia', 'Bruno', 'Carla'].map(name => createTestUser({ name })));
  const [owner, member, other] = users.map(tokenFor);
  const group = await Group.create({ name: 'Rutas', description: 'Senderismo', createdBy: users[0]._id });
  const target = users[1].id;
  await GroupMembership.create({ group: group.id, user: target });
  const open = (token: string) => post(base + '/groups', token, { groupId: group.id });
  assert.equal((await open(member)).status, 403);
  const id = (await open(owner)).body.id;
  assert.equal((await open(owner)).body.id, id);
  const path = base + '/groups/' + id.slice(6);
  const manage = (token: string, action: string, value = target) =>
    api(path, { token, method: 'PATCH', body: { action, target: value } });
  const thread = () => api(path, { token: member });
  assert.equal((await manage(owner, 'invite', users[2].id)).status, 403);
  assert.equal((await manage(owner, 'remove', users[0].id)).status, 403);
  assert.equal((await manage(owner, 'invite')).status, 204);
  assert.equal((await manage(other, 'accept')).status, 403);
  assert.equal((await manage(member, 'decline')).status, 204);
  assert.equal((await manage(member, 'accept')).status, 403);
  const invites = await Promise.all([manage(owner, 'invite'), manage(owner, 'invite')]);
  assert.deepEqual(invites.map(i => i.status).sort(), [204, 409]);
  const old = await post(path, owner, { content: 'Anterior' });
  assert.equal((await manage(owner, 'pin', old.body.id)).status, 204);
  assert.equal((await manage(member, 'accept')).status, 204);
  assert.deepEqual((await thread()).body.pins, []);
  assert.equal((await post(path, member, { content: 'Oculto', replyTo: old.body.id })).status, 400);
  const msg = await post(path, member, { content: 'Nuevo' });
  for (const action of ['pin', 'invite', 'remove', 'unpin']) {
    assert.equal((await manage(member, action, msg.body.id)).status, 403);
  }
  assert.equal((await manage(owner, 'pin', msg.body.id)).status, 204);
  assert.equal((await thread()).body.pins[0].content, 'Nuevo');
  const item = path + '/messages/' + msg.body.id;
  const react = (token: string, emoji: string | null) =>
    api(item + '/reaction', { token, method: 'PATCH', body: { emoji } });
  assert.equal((await react(other, '👍')).status, 403);
  assert.equal((await react(owner, 'xyz')).status, 400);
  assert.equal((await react(owner, '👍')).status, 204);
  await react(owner, '❤️');
  await react(member, '❤️');
  assert.deepEqual((await thread()).body.messages[0].reactions, [{ emoji: '❤️', count: 2, mine: true }]);
  await react(member, null);
  assert.deepEqual((await thread()).body.messages[0].reactions, [{ emoji: '❤️', count: 1, mine: false }]);
  assert.equal((await api(item, { token: owner, method: 'DELETE' })).status, 403);
  assert.equal((await thread()).body.messages.length, 1);
  await post(path, owner, { content: 'Respuesta', replyTo: msg.body.id });
  assert.equal((await thread()).body.messages.at(-1).reply.content, 'Nuevo');
  await post(path, owner, { content: 'Sin cita visible', replyTo: old.body.id });
  assert.equal((await thread()).body.messages.at(-1).reply, undefined);
  assert.equal((await manage(owner, 'unpin', msg.body.id)).status, 204);
  assert.deepEqual((await thread()).body.pins, []);
  assert.equal((await manage(owner, 'remove')).status, 204);
  assert.equal((await thread()).status, 403);
  assert.equal((await post(path, member, { content: 'Intento' })).status, 403);
  await manage(owner, 'invite');
  await manage(member, 'accept');
  assert.deepEqual((await thread()).body.messages, []);
  assert.equal((await react(member, '👍')).status, 403);
  const own = await post(path, member, { content: 'Temporal' });
  await manage(owner, 'pin', own.body.id);
  await post(path, owner, { content: 'Respuesta', replyTo: own.body.id });
  assert.equal((await api(path + '/messages/' + own.body.id, { token: member, method: 'DELETE' })).status, 204);
  assert.deepEqual((await thread()).body.pins, []);
  assert.equal((await thread()).body.messages[0].reply, undefined);
  await post('/api/groups/' + group.id + '/leave', member);
  assert.equal((await thread()).status, 403);
  await post('/api/groups/' + group.id + '/join', member);
  assert.equal((await thread()).status, 403);
  await deleteGroupsWithEvents([group._id]);
  assert.equal(await ChatConversation.countDocuments({ group: group.id }), 0);
  assert.equal(await ChatMessage.countDocuments({ conversation: id.slice(6) }), 0);
});
