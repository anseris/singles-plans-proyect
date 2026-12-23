import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { Post } from '../src/models/post.model.js';
import { Follow } from '../src/models/follow.model.js';
import { UserBlock } from '../src/models/user-block.model.js';
import { Event } from '../src/models/event.model.js';
import { Group } from '../src/models/group.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { User } from '../src/models/user.model.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';
import { Types } from 'mongoose';

const path = '/api/posts';
const notices = async (token: string) => {
  const result = await api('/api/receipts', { token });
  assert.equal(result.status, 200);
  return result.body.filter((item: { wallPost?: boolean }) => item.wallPost);
};
const draft = { text: 'Una tarde en el parque', audience: 'attendees' };

async function attended(...users: Types.ObjectId[]) {
  const event = await Event.create({
    group: new Types.ObjectId(), createdBy: users[0], title: 'Paseo', description: 'Prueba',
    type: 'event', location: 'Prueba', status: 'published', capacity: 4, startsAt: new Date(1), endsAt: new Date(2),
  });
  await Enrollment.insertMany(users.map(user => ({ user, event: event._id, checkedIn: true })));
  const experience = 'event:' + event.id;
  return { event: event._id, experience, feed: path + '?experience=' + experience };
}
const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q==';

describe('Muro de experiencias', () => {
  before(setupTestApi);
  beforeEach(resetDatabase);
  after(teardownTestApi);

  test('el resumen y la lectura directa respetan experiencia, audiencia, bloqueo, denuncia y sesión', async () => {
    const [author, reader, other, outsider] = await Promise.all(Array.from({ length: 4 }, () => createTestUser()));
    const token = tokenFor(reader);
    const summary = path + '/summary';
    const walls = async (suffix = '') => (await api(summary + suffix, { token })).body.items;
    const { event, experience, feed } = await attended(author._id, reader._id, other._id);
    const second = await attended(reader._id, author._id);
    const read = (experience: string, ids: string[], access = token) =>
      api(path + '/read', { method: 'POST', token: access, body: { experience, ids } });
    const post = await Post.create({ event, author: author._id, ...draft, unreadBy: [reader._id, other._id] });
    await Post.create({ event, author: author._id, ...draft, audience: 'private', createdAt: new Date(5000000000000) });
    const legacy = await Post.create({ event, author: author._id, ...draft, audience: 'followers',
      createdAt: new Date(4000000000000) });
    await Post.create({ event, trip: new Types.ObjectId(), author: author._id, ...draft, unreadBy: [reader._id] });
    assert.equal((await api(summary)).status, 401);
    assert.equal((await api(summary, { token: 'caducada' })).status, 401);
    assert.deepEqual((await api(summary, { token: tokenFor(outsider) })).body.items, []);
    assert.equal((await api(feed, { token: tokenFor(outsider) })).status, 404);
    assert.equal((await read(experience, [post.id], tokenFor(outsider))).status, 404);
    assert.equal((await read(second.experience, [post.id])).body.count, 0);
    const [first, empty] = await walls();
    assert.equal(first.uid, experience);
    assert.equal(first.lastPostAt, post.createdAt.toISOString());
    assert.equal(first.unreadCount, 1);
    assert.equal(empty.uid, second.experience);
    assert.equal(empty.lastPostAt, null);
    assert.deepEqual(Object.keys(first).sort(), ['id','kind','lastPostAt','startsAt','title','uid','unreadCount']);
    assert.deepEqual((await walls('?filter=unread')).map((w: any) => w.uid), [experience]);
    const page = (await api(feed, { token })).body;
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].unread, true);
    assert.equal(page.items[0].unreadBy, undefined);
    await Follow.create({ follower: reader._id, followed: author._id, status: 'accepted' });
    assert.equal((await walls())[0].lastPostAt, legacy.createdAt.toISOString());
    await Follow.deleteMany({});
    await UserBlock.create({ blocker: author._id, blocked: reader._id });
    assert.deepEqual(await walls('?filter=unread'), []);
    assert.ok((await walls()).every((w: any) => !w.lastPostAt));
    assert.equal((await read(experience, [post.id])).body.count, 0);
    assert.equal((await api('/api/receipts/' + post.id + '/read', { token, method: 'POST' })).status, 409);
    await UserBlock.deleteMany({});
    assert.equal((await read(experience, [post.id])).body.count, 1);
    assert.equal((await read(experience, [post.id])).body.count, 0);
    assert.deepEqual(await walls('?filter=unread'), []);
    assert.equal((await notices(tokenFor(other))).length, 1);
    assert.equal((await api(path + '/' + post.id + '/report', {
      token, method: 'POST', body: { reason: 'Prueba' },
    })).status, 201);
    assert.ok((await walls()).every((w: any) => !w.lastPostAt));
    await Enrollment.updateOne({ event, user: reader._id }, { checkedIn: false });
    assert.deepEqual((await walls()).map((w: any) => w.uid), [second.experience]);
    assert.equal((await api(feed, { token })).status, 404);
    assert.equal((await read(experience, [post.id])).status, 404);
    await User.updateOne({ _id: reader._id }, { deactivatedAt: new Date() });
    assert.equal((await api(summary, { token })).status, 401);
    assert.equal((await api(second.feed, { token })).status, 401);
    assert.equal((await read(second.experience, [post.id])).status, 401);
  });

  test('pagina muros empatados con permisos recalculados y rechaza cursores y filtros inválidos', async () => {
    const user = await createTestUser();
    const token = tokenFor(user);
    const url = path + '/summary';
    const plans = await Promise.all(Array.from({ length: 11 }, () => attended(user._id)));
    await Event.updateOne({ _id: plans[0].event }, { endsAt: new Date(Date.now() + 864e5) });
    await Event.updateOne({ _id: plans[1].event }, { status: 'cancelled' });
    const first = (await api(url, { token })).body;
    assert.equal(first.items.length, 8);
    const next = url + '?before=' + encodeURIComponent(first.next);
    const second = (await api(next, { token })).body;
    assert.equal(second.items.length, 1);
    assert.equal(second.next, null);
    assert.deepEqual(new Set([...first.items, ...second.items].map(w => w.uid)),
      new Set(plans.slice(2).map(p => p.experience)));
    await Enrollment.updateOne({ event: second.items[0].id }, { status: 'cancelled' });
    assert.deepEqual((await api(next, { token })).body.items, []);
    for (const query of ['?before=incorrecto', '?filter=private', '?filter=unread&filter=all']) {
      assert.equal((await api(url + query, { token })).status, 400);
    }
  });

  test('comentarios y reacciones respetan acceso, bloqueos, reintentos y moderación', async () => {
    const [author, reader, third, outsider, admin] = await Promise.all([
      createTestUser(), createTestUser(), createTestUser(), createTestUser(), createTestUser({ role: 'admin' }),
    ]);
    const { experience } = await attended(author._id, reader._id, third._id);
    const created = await api(path, { method: 'POST', token: tokenFor(author), body: { ...draft, experience } });
    const url = path + '/' + created.body.id;
    const token = tokenFor(reader);
    const comment = (requestId: string, text = 'Una buena experiencia') => api(url + '/comments', {
      method: 'POST', token, body: { text, requestId },
    });

    const key = 'f7f10d1c-4a46-41b6-9588-e7cb81f644b0';
    assert.deepEqual((await Promise.all([comment(key), comment(key)])).map(result => result.status).sort(), [200, 201]);
    assert.equal((await comment(key, 'Otro texto')).status, 409);
    assert.equal((await comment('a9d51730-ef40-4f4c-9e2b-6e129ab97887')).status, 201);
    assert.equal((await api(url + '/comments', { method: 'POST', token: tokenFor(outsider),
      body: { requestId: key, text: 'No asistí' } })).status, 404);
    const react = (access: string, kind: string | null) => api(url + '/reaction', {
      method: 'PUT', token: access, body: { kind },
    });
    assert.equal((await react(token, 'like')).status, 204);
    assert.equal((await react(token, 'love')).status, 204);
    assert.equal((await react(tokenFor(third), 'funny')).status, 204);
    const interactions = (access: string) => api(url + '/interactions', { token: access });
    let data = (await interactions(tokenFor(author))).body;
    assert.equal(data.comments.length, 2);
    assert.deepEqual(data.counts, { like: 0, love: 1, funny: 1 });
    const commentId = data.comments[0]._id;
    await UserBlock.create({ blocker: third._id, blocked: reader._id });
    data = (await interactions(tokenFor(third))).body;
    assert.equal(data.comments.length, 0);
    assert.equal(data.counts.love, 0);
    assert.equal((await api(url + '/comments/' + commentId + '/report', {
      method: 'POST', token: tokenFor(third), body: { reason: 'Prueba' },
    })).status, 404);
    const reportUrl = url + '/comments/' + commentId + '/report';
    const report = () => api(reportUrl, { method: 'POST', token: tokenFor(author), body: { reason: 'Prueba' } });
    assert.deepEqual((await Promise.all([report(), report()])).map(result => result.status).sort(), [201, 404]);
    assert.equal((await interactions(tokenFor(author))).body.comments.length, 1);
    const adminToken = tokenFor(admin);
    assert.equal((await api('/api/admin/post-comments/reports', { token })).status, 403);
    const [reported] = (await api('/api/admin/post-comments/reports', { token: adminToken })).body;
    assert.equal(reported._id, commentId);
    const reviewUrl = '/api/admin/posts/' + created.body.id + '/comments/' + commentId + '/review';
    assert.equal((await api(reviewUrl, { method: 'POST', token: adminToken, body: { action: 'remove', reports: 2, revision: reported.revision } })).status, 409);
    assert.equal((await api(reviewUrl, { method: 'POST', token: adminToken, body: { action: 'remove', reports: 1, revision: reported.revision } })).status, 204);
    assert.equal((await comment(key)).status, 200);
    assert.equal((await interactions(token)).body.comments.length, 1);
    assert.equal((await api(url + '/comments/' + (await interactions(token)).body.comments[0]._id, {
      method: 'DELETE', token: tokenFor(author),
    })).status, 404);
    assert.equal((await react(token, null)).status, 204);
    assert.equal((await interactions(token)).body.mine, null);
    await api(url, { method: 'PATCH', token: tokenFor(author), body: { ...draft, experience, audience: 'private' } });
    assert.equal((await interactions(token)).status, 404);
    assert.equal((await react(token, 'like')).status, 404);
  });

  test('el borrado de cuenta retira sus interacciones y denuncias sin eliminar las ajenas', async () => {
    const [author, commenter, reporter] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    const { experience } = await attended(author._id, commenter._id, reporter._id);
    const created = await api(path, { method: 'POST', token: tokenFor(author), body: { ...draft, experience } });
    const url = path + '/' + created.body.id;
    const submit = (user: typeof author, requestId: string) => api(url + '/comments', {
      method: 'POST', token: tokenFor(user), body: { text: 'Comentario de prueba', requestId },
    });
    await submit(author, 'f7f10d1c-4a46-41b6-9588-e7cb81f644b0');
    await submit(commenter, 'a9d51730-ef40-4f4c-9e2b-6e129ab97887');
    await api(url + '/reaction', { method: 'PUT', token: tokenFor(commenter), body: { kind: 'like' } });
    const data = (await api(url + '/interactions', { token: tokenFor(author) })).body;
    await api(url + '/comments/' + data.comments[0]._id + '/report', {
      method: 'POST', token: tokenFor(reporter), body: { reason: 'Prueba' },
    });
    assert.equal((await api('/api/auth/me', { method: 'DELETE', token: tokenFor(reporter) })).status, 204);
    assert.equal((await api('/api/auth/me', { method: 'DELETE', token: tokenFor(commenter) })).status, 204);
    const post = await Post.findById(created.body.id).lean();
    assert.equal(post?.comments.length, 1);
    assert.equal(post?.comments[0].reports.length, 0);
    assert.equal(post?.reactions.length, 0);
    assert.equal(post?.commentRequests.length, 1);
  });

  test('la campana avisa solo a los demás asistentes y la lectura es individual', async () => {
    const [author, first, second, absent] = await Promise.all(
      Array.from({ length: 4 }, () => createTestUser()),
    );
    const token = tokenFor(author);
    const { event, experience, feed } = await attended(author._id, first._id, second._id);
    await Enrollment.create({ user: absent._id, event, status: 'active' });
    const body = { ...draft, experience };
    const publish = () => api(path, { method: 'POST', token, body });
    await api(path, { method: 'POST', token, body: { ...body, audience: 'private' } });
    assert.deepEqual(await notices(tokenFor(first)), []);
    const { id } = (await publish()).body;
    assert.deepEqual(await notices(token), []);
    assert.deepEqual(await notices(tokenFor(absent)), []);
    const received = await notices(tokenFor(first));
    assert.equal(received.length, 1);
    assert.equal(received[0].id, id);
    assert.equal(received[0].eventId, String(event));
    assert.equal(received[0].read, false);
    assert.ok(received[0].message.includes(author.name));
    assert.equal((await api(feed, { token })).body.items[0].unreadBy, undefined);
    const read = (access: string) => api('/api/receipts/' + id + '/read', { method: 'POST', token: access });
    assert.equal((await read(tokenFor(absent))).status, 409);
    assert.equal((await read(tokenFor(first))).status, 200);
    await api(path + '/' + id, { token, method: 'PATCH', body });
    assert.deepEqual(await notices(tokenFor(first)), []);
    assert.equal((await notices(tokenFor(second))).length, 1);
    await api(path + '/' + id, { token, method: 'PATCH', body: { ...body, audience: 'private' } });
    assert.deepEqual(await notices(tokenFor(second)), []);
    const next = await publish();
    await UserBlock.create({ blocker: second._id, blocked: author._id });
    assert.deepEqual(await notices(tokenFor(second)), []);
    assert.equal((await notices(tokenFor(first))).length, 1);
    await api(path + '/' + next.body.id, { method: 'DELETE', token });
    assert.deepEqual(await notices(tokenFor(first)), []);
  });

  test('solo el autor puede editar, cambiar audiencia o borrar', async () => {
    const author = await createTestUser();
    const token = tokenFor(author);
    const reader = await createTestUser();
    const other = tokenFor(reader);
    const { experience, feed } = await attended(author._id, reader._id);
    assert.equal((await api(path)).status, 401);
    for (const body of [{ ...draft, text: ' ' }, { ...draft, photos: ['https://example.test/a.jpg'] },
      { ...draft, audience: 'invalid' }, { ...draft, photos: ['data:image/jpeg;base64,abc'] }]) {
      assert.equal((await api(path, { method: 'POST', token, body: { ...body, experience } })).status, 400);
    }
    assert.equal((await api(path, { method: 'POST', token, body: draft })).status, 400);
    const created = await api(path, { method: 'POST', token, body: { photos: [photo], audience: 'private', experience } });
    assert.equal(created.status, 201);
    const url = path + '/' + created.body.id;
    assert.equal((await api(feed, { token: other })).body.items.length, 0);
    assert.deepEqual((await api(feed, { token })).body.items[0].photos, [photo]);
    for (const method of ['PATCH', 'DELETE'] as const) {
      assert.equal((await api(url, { method, token: other, body: { ...draft, experience } })).status, 404);
    }
    assert.equal((await api(url, { method: 'PATCH', token, body: { ...draft, experience } })).status, 204);
    assert.equal((await api(feed, { token: other })).body.items[0].text, draft.text);
    const separate = await attended(author._id);
    assert.equal((await api(separate.feed, { token })).body.items.length, 0);
    assert.equal((await api(separate.feed, { token: other })).status, 404);
    assert.equal((await api(url, { method: 'PATCH', token, body: { ...draft, experience: separate.experience } })).status, 404);
    assert.equal((await api(url, { method: 'DELETE', token })).status, 204);
    assert.equal(await Post.countDocuments(), 0);
  });

  test('exige seguimiento aceptado, respeta bloqueos y evita denuncias duplicadas', async () => {
    const [author, reader] = await Promise.all([createTestUser(), createTestUser()]);
    const token = tokenFor(reader);
    const { event, feed } = await attended(author._id, reader._id);
    const post = await Post.create({ ...draft, audience: 'followers', author: author._id, event, photos: [photo] });
    const report = (access: string) => api(path + '/' + post.id + '/report', {
      method: 'POST', token: access, body: { reason: 'Prueba de moderación' },
    });
    const list = async () => (await api(feed, { token })).body.items;
    const follow = await Follow.create({ follower: reader._id, followed: author._id });
    assert.equal((await list()).length, 0);
    assert.equal((await report(token)).status, 404);
    await follow.updateOne({ status: 'accepted' });
    const [item] = await list();
    assert.equal(item.author.email, undefined);
    assert.equal(item.reports, undefined);
    const block = await UserBlock.create({ blocker: author._id, blocked: reader._id });
    assert.equal((await list()).length, 0);
    assert.equal((await report(token)).status, 404);
    await block.deleteOne();
    assert.equal((await report(tokenFor(author))).status, 404);
    assert.deepEqual((await Promise.all([report(token), report(token)])).map(r => r.status).sort(), [201,404]);
    assert.equal((await list()).length, 0);
    assert.equal((await Post.findById(post._id))?.reports.length, 1);
    assert.equal((await api('/api/auth/me', { method: 'DELETE', token: tokenFor(author) })).status, 204);
    assert.equal(await Post.countDocuments(), 0);
  });

  test('solo administración revisa publicaciones denunciadas y respeta cambios concurrentes', async () => {
    const author = await createTestUser();
    const reader = await createTestUser();
    const token = tokenFor(await createTestUser({ role: 'admin' }));
    const post = await Post.create({ ...draft, author: author._id, reports: [{ reporter: reader._id, reason: 'Prueba' }] });
    const list = '/api/admin/posts/reports';
    const url = '/api/admin/posts/' + post.id + '/review';
    assert.equal((await api(list, { token: tokenFor(reader) })).status, 403);
    const [item] = (await api(list, { token })).body;
    assert.equal(item.reports[0].reason, 'Prueba');
    const body = { action: 'keep', reports: 1, updatedAt: item.updatedAt };
    assert.equal((await api(url, { method: 'POST', token: tokenFor(author), body })).status, 403);
    assert.equal((await api(url, { method: 'POST', token, body: { ...body, reports: 2 } })).status, 409);
    await post.updateOne({ audience: 'private', text: 'Edición privada', photos: [photo] });
    const [changed] = (await api(list, { token })).body;
    assert.deepEqual(changed.photos, []);
    assert.notEqual(changed.text, 'Edición privada');
    assert.equal((await api(url, { method: 'POST', token, body })).status, 409);
    body.updatedAt = changed.updatedAt;
    assert.equal((await api(url, { method: 'POST', token, body })).status, 204);
    assert.equal((await api(list, { token })).body.length, 0);
    assert.ok(await Post.exists({ _id: post._id }));
    await post.updateOne({ audience: 'followers', $push: { reports: { reporter: reader._id, reason: 'Segunda' } } });
    const [again] = (await api(list, { token })).body;
    assert.equal((await api(url, { method: 'POST', token,
      body: { ...body, action: 'remove', updatedAt: again.updatedAt } })).status, 204);
    assert.equal(await Post.countDocuments(), 0);
  });

  test('pagina sin repetir al publicar y corta el acceso de cuentas desactivadas', async () => {
    const author = await createTestUser();
    const token = tokenFor(author);
    const { event, feed } = await attended(author._id);
    await Post.insertMany(Array.from({ length: 10 }, (_, i) => ({ ...draft, event, author: author._id, text: String(i) })));
    const first = (await api(feed, { token })).body;
    assert.ok(first.next);
    await Post.create({ ...draft, event, author: author._id });
    const last = (await api(feed + '&before=' + first.next, { token })).body;
    assert.equal(last.next, null);
    assert.equal(new Set([...first.items,...last.items].map(p => p._id)).size, 10);
    assert.equal((await api(path + '?before=bad', { token })).status, 400);
    await User.updateOne({ _id: author._id }, { deactivatedAt: new Date() });
    assert.equal((await api(path, { token })).status, 401);
  });

  test('comprueba la inscripción antes de vincular el evento y omite planes eliminados', async () => {
    const author = await createTestUser();
    const token = tokenFor(author);
    const group = await Group.create({ name: 'Grupo', description: 'Prueba', createdBy: author._id });
    const event = await Event.create({ group: group._id, createdBy: author._id, title: 'Paseo', description: 'Prueba',
      type: 'event', location: 'Prueba', status: 'published', capacity: 4, startsAt: new Date(1), endsAt: new Date(2) });
    const publish = () => api(path, { token, method: 'POST', body: { ...draft, experience: 'event:' + event.id } });
    assert.equal((await publish()).status, 400);
    await Enrollment.create({ user: author._id, event: event._id, status: 'active' });
    assert.equal((await publish()).status, 400);
    await Enrollment.updateOne({ event: event._id }, { checkedIn: true });
    assert.equal((await publish()).status, 201);
    const feed = path + '?experience=event:' + event.id;
    assert.equal((await api(feed, { token })).body.items[0].experienceTitle, 'Paseo');
    await event.deleteOne();
    assert.equal((await api(feed, { token })).status, 404);
  });

  test('el muro de viaje solo admite reservas confirmadas tras finalizar', async () => {
    const user = await createTestUser();
    const token = tokenFor(user);
    const trip = await Trip.create({ createdBy: user._id, title: 'Salida', description: 'Prueba', destination: 'Madrid',
      days: 1, price: 90, capacity: 4, startsAt: new Date(1), endsAt: new Date(2) });
    const experience = 'trip:' + trip.id;
    const feed = path + '?experience=' + experience;
    const publish = () => api(path, { token, method: 'POST', body: { ...draft, experience } });
    const booking = await TripBooking.create({ user: user._id, trip: trip._id, status: 'pre_reserved',
      paymentMethod: 'form', acceptedTerms: true, basePrice: 90, busTotal: 0, insuranceTotal: 0, totalPrice: 90,
      personalData: { fullName: 'Prueba', email: 'test@example.test', phone: '600000000', birthDate: new Date(1), documentId: 'prueba' } });
    assert.equal((await api(feed, { token })).status, 404);
    assert.equal((await publish()).status, 400);
    await booking.updateOne({ status: 'active' });
    assert.equal((await publish()).status, 201);
    assert.equal((await api(feed, { token })).body.items.length, 1);
    const traveler = await createTestUser();
    const travelerToken = tokenFor(traveler);
    const { _id, ...fields } = booking.toObject();
    const other = await TripBooking.create({ ...fields, user: traveler._id, status: 'pre_reserved' });
    await publish();
    assert.deepEqual(await notices(travelerToken), []);
    const summary = () => api(path + '/summary', { token: travelerToken });
    assert.deepEqual((await summary()).body.items, []);
    await other.updateOne({ status: 'active' });
    const shared = await publish();
    const [wall] = (await summary()).body.items;
    assert.equal(wall.uid, experience);
    assert.equal(wall.unreadCount, 1);
    const received = await notices(travelerToken);
    assert.equal(received.length, 1);
    assert.equal(received[0].tripId, trip.id);
    assert.equal(received[0].id, shared.body.id);
    await other.updateOne({ status: 'cancelled' });
    assert.deepEqual((await summary()).body.items, []);
    assert.deepEqual(await notices(travelerToken), []);
    await trip.updateOne({ endsAt: new Date(Date.now() + 60000) });
    assert.equal((await api(feed, { token })).status, 404);
    assert.equal((await publish()).status, 400);
  });
});
