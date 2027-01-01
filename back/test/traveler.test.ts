import nodemailer from 'nodemailer';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { api, createTestUser, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { taskNotices } from '../src/services/trip-tasks.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';
import { TripChatMessage } from '../src/models/trip-chat-message.model.js';

let directory = '';

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'trip-documents-'));
  process.env['TRIP_DOCUMENTS_DIR'] = directory;
  await setupTestApi();
});
after(async () => {
  await teardownTestApi();
  delete process.env['TRIP_DOCUMENTS_DIR'];
  await rm(directory, { recursive: true, force: true });
});

function upload(name: string, kind: string, content: string, type = 'application/pdf') {
  const form = new FormData();
  form.set('name', name);
  form.set('kind', kind);
  form.set('file', new Blob([content], { type }), 'archivo');
  return form;
}

test('lista común por salida, avisos y progreso privados por reserva', async () => {
  const owner = await createTestUser();
  const other = await createTestUser();
  const admin = await createTestUser({ role: 'admin' });
  const trip = await Trip.create({
    title: 'Salida de prueba', description: 'Prueba', destination: 'Destino', days: 2,
    startsAt: new Date(Date.now() + 864e5), endsAt: new Date(Date.now() + 1728e5),
    capacity: 5, price: 100, createdBy: admin._id,
  });
  const data = {
    trip: trip._id, paymentMethod: 'form', acceptedTerms: true,
    basePrice: 100, insuranceTotal: 0, busTotal: 0, totalPrice: 100,
    personalData: { fullName: 'Prueba', email: 'test@example.test', phone: '600000000',
      documentId: 'DOC-PRUEBA', birthDate: new Date('1990-01-01') },
  };
  const a = await TripBooking.create({ ...data, user: owner._id, status: 'active' });
  const b = await TripBooking.create({ ...data, user: other._id, status: 'pre_reserved' });
  const panel = '/api/trips/mine/reservations/';
  const path = '/api/admin/trips/' + trip._id + '/checklist';
  const token = tokenFor(owner);
  const staff = tokenFor(admin);
  const second = tokenFor(other);
  assert.deepEqual((await api(panel + a._id, { token })).body.checklist, []);
  assert.equal((await api(path, { token })).status, 403);
  const empty = (await api(path, { token: staff })).body;
  assert.deepEqual(empty, { revision: null, tasks: [] });
  const task = { title: 'Revisar bono', dueDate: '2099-01-01', documentKind: 'voucher' };
  const body = { ...empty, tasks: [task] };
  assert.equal((await api(path, { method: 'PUT', token, body })).status, 403);
  const save = (body: unknown) => api(path, { method: 'PUT', token: staff, body });
  assert.equal((await save({ ...body, tasks: [{ ...task, dueDate: '2099-02-31' }] })).status, 400);
  assert.equal((await save({ ...body, tasks: [{ ...task, documentId: 'DOC-PRUEBA' }] })).status, 400);
  const saved = await save(body);
  assert.equal(saved.status, 200);
  assert.equal((await save(body)).status, 409);
  const current = saved.body.tasks[0];
  const url = panel + a._id + '/tasks/' + current.id;
  const toggle = (token: string, done: boolean) => api(url, { method: 'PATCH', token, body: { done } });
  assert.equal((await toggle(second, true)).status, 404);
  assert.equal((await toggle(staff, true)).status, 404);
  const notices = async (token: string) => (await api('/api/receipts', { token })).body.filter((n: any) => n.reservationId);
  const [notice] = await notices(token);
  assert.equal(notice.reservationId, String(a._id));
  const read = '/api/receipts/' + notice.id + '/read';
  assert.equal((await api(read, { token: second, method: 'POST' })).status, 409);
  assert.equal((await api(read, { token, method: 'POST' })).status, 200);
  assert.deepEqual(await notices(token), []);
  const date = new Date('2098-12-31T23:30:00Z');
  assert.equal((await taskNotices(String(owner._id), 'UTC', date)).length, 0);
  assert.equal((await taskNotices(String(owner._id), 'Europe/Madrid', date)).length, 1);
  assert.equal((await save({ ...saved.body, tasks: [{ ...current, title: 'Revisar el bono' }] })).status, 200);
  assert.equal((await notices(token)).length, 1);
  assert.equal((await toggle(token, true)).status, 200);
  assert.equal((await toggle(token, true)).status, 200);
  assert.deepEqual(await notices(token), []);
  const mine = (await api(panel + a._id, { token })).body;
  assert.equal(mine.checklist[0].done, true);
  assert.equal(mine.trip.checklist, undefined);
  assert.equal(mine.updatedAt, a.updatedAt.toISOString());
  assert.equal((await api(panel + b._id, { token: second })).body.checklist[0].done, false);
  assert.equal((await notices(second)).length, 1);
  const detail = await api('/api/admin/bookings/' + a._id, { token: staff });
  assert.equal(detail.body.personalData.documentId, undefined);
  assert.equal(detail.body.completedTasks, undefined);
  assert.equal((await api('/api/trips/' + trip._id)).body.checklist, undefined);
  assert.equal((await toggle(token, false)).status, 200);
  assert.equal((await api(panel + a._id, { token })).body.checklist[0].done, false);
  await TripBooking.updateOne({ _id: a._id }, { status: 'cancelled' });
  assert.deepEqual(await notices(token), []);
  assert.equal((await toggle(token, true)).status, 404);
  const latest = (await api(path, { token: staff })).body;
  assert.equal((await save({ revision: latest.revision, tasks: [] })).status, 200);
  assert.deepEqual((await api(panel + b._id, { token: second })).body.checklist, []);
  assert.deepEqual(await notices(second), []);
});

test('el panel del viajero es privado y centraliza pagos, bonos, documentos y coordinador', async () => {
  const owner = await createTestUser();
  const other = await createTestUser();
  const admin = await createTestUser({ role: 'admin' });
  const trip = await Trip.create({
    title: 'Escapada de prueba', description: 'Prueba', destination: 'Destino', days: 2,
    startsAt: new Date(Date.now() + 864e5), endsAt: new Date(Date.now() + 1728e5),
    capacity: 5, price: 100, coordinator: true, createdBy: admin._id,
    coordinatorContact: { name: 'Coordinadora Prueba', phone: '+34 600 000 000', email: 'coordina@example.test' },
    itinerary: [{ title: 'Día 1', description: 'Llegada' }],
  });
  const booking = await TripBooking.create({
    trip: trip._id, user: owner._id, status: 'pre_reserved', paymentMethod: 'form', acceptedTerms: true,
    basePrice: 100, insuranceTotal: 0, busTotal: 0, totalPrice: 100,
    personalData: {
      fullName: 'Persona de prueba', email: 'persona@example.test', phone: '600000000',
      documentId: 'DOC-PRUEBA', birthDate: new Date('1990-01-01'),
    },
  });
  const panel = `/api/trips/mine/reservations/${booking._id}`;

  assert.equal((await api(panel)).status, 401);
  assert.equal((await api(panel, { token: tokenFor(other) })).status, 404);
  assert.equal((await api('/api/trips/mine/reservations', { token: tokenFor(other) })).body.length, 0);

  const mine = await api('/api/trips/mine/reservations', { token: tokenFor(owner) });
  assert.equal(mine.body.length, 1);
  assert.equal(mine.body[0].paid, false);

  const pdf = '%PDF-1.4 contenido de prueba';
  const adminPath = `/api/admin/bookings/${booking._id}/documents`;
  assert.equal((await api(adminPath, { method: 'POST', token: tokenFor(owner), form: upload('Bono', 'voucher', pdf) })).status, 403);
  assert.equal((await api(adminPath, { method: 'POST', token: tokenFor(admin), form: upload('Falso', 'voucher', 'no es pdf') })).status, 400);
  assert.equal((await api(adminPath, { method: 'POST', token: tokenFor(admin), form: upload('Bono', 'otro', pdf) })).status, 400);
  assert.equal((await api(adminPath, { method: 'POST', token: tokenFor(admin), form: upload('Bono', 'voucher', pdf, 'text/html') })).status, 400);
  const created = await api(adminPath, { method: 'POST', token: tokenFor(admin), form: upload('Bono de hotel', 'voucher', pdf) });
  assert.equal(created.status, 201);
  assert.equal((await readdir(directory)).length, 1);

  const view = await api(panel, { token: tokenFor(owner) });
  assert.equal(view.status, 200);
  assert.equal(view.body.payment.status, 'pending');
  assert.equal(view.body.payment.totalPrice, 100);
  assert.equal(view.body.trip.itinerary[0].title, 'Día 1');
  assert.deepEqual(view.body.coordinator, {
    name: 'Coordinadora Prueba', phone: '+34 600 000 000', email: 'coordina@example.test',
  });
  assert.equal(view.body.trip.coordinatorContact, undefined);
  assert.equal(view.body.documents.length, 1);
  assert.equal(view.body.documents[0].fileName, undefined);
  assert.equal(JSON.stringify(view.body).includes('DOC-PRUEBA'), false);

  const file = `${panel}/documents/${created.body.id}`;
  assert.equal((await api(file)).status, 401);
  assert.equal((await api(file, { token: tokenFor(other) })).status, 404);
  const download = await api(file, { token: tokenFor(owner) });
  assert.equal(download.status, 200);
  assert.equal(download.body, pdf);

  const publicTrip = await api(`/api/trips/${trip._id}`);
  assert.equal(publicTrip.body.coordinatorContact, undefined);
  assert.equal(JSON.stringify((await api('/api/trips')).body).includes('coordina@example.test'), false);

  const upcoming = '/api/trips/mine/trips?period=upcoming';
  const past = '/api/trips/mine/trips?period=past';
  const counts = '/api/trips/mine/trips?period=counts';
  const auth = { token: tokenFor(owner) };
  assert.equal((await api(counts)).status, 401);
  assert.deepEqual((await api(counts, auth)).body, { upcoming: 0, past: 0 });
  assert.equal((await api(upcoming)).status, 401);
  assert.deepEqual((await api(upcoming, auth)).body, []);
  await TripBooking.updateOne({ _id: booking._id }, { status: 'active', paidAt: new Date() });
  assert.equal((await api(upcoming, auth)).body[0]._id, String(trip._id));
  assert.deepEqual((await api(counts, auth)).body, { upcoming: 1, past: 0 });
  assert.deepEqual((await api(upcoming, { token: tokenFor(other) })).body, []);
  assert.deepEqual((await api(past, auth)).body, []);
  assert.equal((await api(panel, { token: tokenFor(owner) })).body.payment.status, 'paid');

  assert.equal((await api(`${adminPath}/${created.body.id}`, { method: 'DELETE', token: tokenFor(owner) })).status, 403);
  assert.equal((await api(`${adminPath}/${created.body.id}`, { method: 'DELETE', token: tokenFor(admin) })).status, 200);
  assert.equal((await readdir(directory)).length, 0);
  assert.equal((await api(file, { token: tokenFor(owner) })).status, 404);

  await Trip.updateOne({ _id: trip._id }, { startsAt: new Date(0), endsAt: new Date(86400000) });
  assert.deepEqual((await api(upcoming, auth)).body, []);
  assert.equal((await api(past, auth)).body[0]._id, String(trip._id));
  assert.deepEqual((await api(counts, auth)).body, { upcoming: 0, past: 1 });
  await TripBooking.updateOne({ _id: booking._id }, { status: 'cancelled' });
  assert.deepEqual((await api(counts, auth)).body, { upcoming: 0, past: 0 });
  assert.deepEqual((await api(past, auth)).body, []);
  assert.equal((await api(panel, { token: tokenFor(owner) })).status, 404);
});

test('el chat del viaje exige reserva confirmada y consentimiento para leer y escribir', async () => {
  const owner = await createTestUser();
  owner.avatarUrl = '/uploads/avatars/prueba.jpg';
  await owner.save();
  const other = await createTestUser();
  const admin = await createTestUser({ role: 'admin' });
  const trip = await Trip.create({
    title: 'Salida de prueba', description: 'Prueba', destination: 'Destino', days: 2,
    startsAt: new Date(Date.now() + 864e5), endsAt: new Date(Date.now() + 1728e5),
    capacity: 5, price: 100, createdBy: admin._id,
  });
  const data = {
    trip: trip._id, paymentMethod: 'form', acceptedTerms: true,
    basePrice: 100, insuranceTotal: 0, busTotal: 0, totalPrice: 100,
    personalData: { fullName: 'Prueba', email: 'test@example.test', phone: '600000000',
      documentId: 'DOC-PRUEBA', birthDate: new Date('1990-01-01') },
  };
  const a = await TripBooking.create({ ...data, user: owner._id, status: 'active' });
  const b = await TripBooking.create({ ...data, user: other._id, status: 'pre_reserved' });
  const path = '/api/trips/' + trip._id + '/chat';
  const token = tokenFor(owner);
  const second = tokenFor(other);
  const send = (token: string) => api(path, { token, method: 'POST', body: { content: 'Hola' } });
  assert.equal((await api(path)).status, 401);
  assert.equal((await api(path, { token })).status, 404);
  assert.equal((await send(token)).status, 404);
  await TripBooking.updateMany({ trip: trip._id }, { chatOptIn: true });
  assert.equal((await api(path, { token: second })).status, 404);
  assert.equal((await api(path, { token })).body.participants.length, 1);
  await TripBooking.updateOne({ _id: b._id }, { status: 'active' });
  // Las instalaciones anteriores mantienen este índice y pueden tener un mensaje sin secuencia.
  await TripChatMessage.collection.createIndex({ trip: 1, sequence: -1 }, { unique: true });
  const legacy = { trip: trip._id, sender: other._id, content: 'Anterior', createdAt: new Date() };
  await TripChatMessage.collection.insertMany([legacy, { ...legacy, sequence: 8 }]);
  assert.equal((await send(second)).status, 201);
  const simultaneous = await Promise.all([send(second), send(second)]);
  assert.deepEqual(simultaneous.map(result => result.status), [201, 201]);
  const rows = await TripChatMessage.collection.find({ trip: trip._id, content: 'Hola' }).sort({ sequence: 1 }).toArray();
  assert.deepEqual(rows.map(row => row['sequence']), [9, 10, 11]);
  const read = async () => (await api(path + '?messages=1', { token })).body;
  const room = await read();
  assert.equal(room.participants.length, 2);
  assert.equal(room.participants.find((p: { mine: boolean }) => p.mine).avatarUrl, owner.avatarUrl);
  assert.equal(room.messages[0].content, 'Hola');
  const thread = path + '/thread';
  const original = room.messages[0]._id;
  const actions = thread + '/messages/' + original;
  const reply = await api(thread, { token, method: 'POST', body: { content: 'Buenas', replyTo: original } });
  assert.equal(reply.status, 201);
  assert.equal(reply.body.reply.content, 'Hola');
  assert.equal((await api(actions, { token, method: 'DELETE' })).status, 403);
  assert.equal((await api(actions + '/reaction', { token, method: 'PATCH', body: { emoji: '👍' } })).status, 204);
  const shared = (await api(thread, { token })).body;
  assert.equal(shared.otherUser.name, trip.title);
  assert.equal(shared.messages.find((m: { id: string }) => m.id === original).reactions[0].mine, true);
  assert.equal((await api(thread + '/messages/' + reply.body.id, { token, method: 'DELETE' })).status, 204);
  assert.equal(JSON.stringify(room).includes('test@example.test'), false);
  await Trip.updateOne({ _id: trip._id }, { startsAt: new Date(0), endsAt: new Date(86400000) });
  assert.equal((await read()).participants.length, 2);
  await TripBooking.updateOne({ _id: b._id }, { status: 'cancelled' });
  assert.equal((await send(second)).status, 404);
  assert.equal((await api(thread, { token: second })).status, 404);
  assert.equal((await api(actions + '/reaction', { token, method: 'PATCH', body: { emoji: '👍' } })).status, 403);
  assert.deepEqual((await read()).messages, []);
  assert.equal((await read()).participants.length, 1);
});

test('la consulta se envía al administrador y solo desde una reserva propia', async t => {
  const owner = await createTestUser();
  const other = await createTestUser();
  const admin = await createTestUser({ role: 'admin' });
  const trip = await Trip.create({
    title: 'Salida de prueba', description: 'Prueba', destination: 'Destino', days: 2,
    startsAt: new Date(Date.now() + 864e5), endsAt: new Date(Date.now() + 1728e5),
    capacity: 5, price: 100, createdBy: admin._id,
  });
  const data = {
    trip: trip._id, paymentMethod: 'form', acceptedTerms: true,
    basePrice: 100, insuranceTotal: 0, busTotal: 0, totalPrice: 100,
    personalData: { fullName: 'Prueba', email: 'test@example.test', phone: '600000000',
      documentId: 'DOC-PRUEBA', birthDate: new Date('1990-01-01') },
  };
  const a = await TripBooking.create({ ...data, user: owner._id, status: 'active' });
  const previous = process.env;
  process.env = { ...previous, ADMIN_EMAIL: 'admin@example.test', SMTP_HOST: 'test.invalid',
    SMTP_USER: 'test', SMTP_PASSWORD: 'test', SMTP_FROM: 'test@example.test', SMTP_PORT: '587' };
  t.after(() => { process.env = previous; });
  const copy = '/api/trips/mine/reservations/' + a._id;
  const auth = { token: tokenFor(owner) };
  for (const suffix of ['/details', '/pdf', '/email']) {
    assert.equal((await api(copy + suffix, {
      token: tokenFor(other), method: suffix === '/email' ? 'POST' : 'GET',
    })).status, 404);
  }
  assert.ok(JSON.stringify((await api(copy + '/details', auth)).body).includes('DOC-PRUEBA'));
  assert.ok((await api(copy + '/pdf', auth)).body.startsWith('%PDF-'));
  const sent: string[] = [];
  t.mock.method(nodemailer, 'createTransport', () => ({
    async sendMail(mail: { to: { address: string }; text: string; attachments?: {content: Buffer; contentType: string}[] }) {
      const pdf = mail.attachments?.find(item => item.contentType === 'application/pdf');
      if (pdf) {
        assert.equal(mail.to.address, owner.email);
        assert.equal(pdf.content.subarray(0, 5).toString(), '%PDF-');
        return;
      }
      assert.equal(mail.to.address, 'admin@example.test');
      sent.push(mail.text);
    },
  }));
  assert.equal((await api(copy + '/email', { ...auth, method: 'POST', body: { to: 'otro@example.test' } })).status, 204);
  const send = (token: string, message = 'Consulta de prueba') => api('/api/trips/' + trip._id + '/contact',
    { method: 'POST', token, body: { message, to: 'otro@example.test' } });
  assert.equal((await send(tokenFor(other))).status, 404);
  assert.equal((await send(tokenFor(owner), '  ')).status, 400);
  assert.equal((await send(tokenFor(owner))).status, 200);
  assert.equal((await send(tokenFor(owner))).status, 429);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].includes('Consulta de prueba'));
  assert.ok(sent[0].includes(String(a._id)));
  assert.ok(sent[0].includes(owner.email));
  assert.equal((await TripBooking.findById(a._id))?.updatedAt.getTime(), a.updatedAt.getTime());
});
