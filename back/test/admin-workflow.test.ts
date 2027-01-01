import nodemailer from 'nodemailer';
import { ChatMessage } from '../src/models/chat-message.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Event } from '../src/models/event.model.js';
import { Group } from '../src/models/group.model.js';
import { GroupMembership } from '../src/models/group-membership.model.js';
import { Trip } from '../src/models/trip.model.js';
import { TripCategory } from '../src/models/trip-category.model.js';
import { TripSeason } from '../src/models/trip-season.model.js';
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

  test('restringe el listado y filtra por correo literal, rol y estado', async () => {
    const member = await createTestUser();
    const admin = await createTestUser({ role: 'admin' });
    const path = '/api/admin/users';
    assert.equal((await api(path)).status, 401);
    assert.equal((await api(path, { token: tokenFor(member) })).status, 403);
    const options = { token: tokenFor(admin) };
    assert.equal((await api(path + '?page=0', options)).status, 400);
    const { body } = await api(path + '?role=user&status=active&q=' + encodeURIComponent(member.email), options);
    assert.equal(body.total, 1);
    assert.equal(body.items[0].email, member.email);
    assert.equal('passwordHash' in body.items[0], false);
    assert.equal((await api(path + '?q=.*', options)).body.total, 0);
  });

  test('filtra los organizadores sin perder su rol de administración', async () => {
    const admin = await createTestUser({ role: 'admin', superusuario: true });
    const organizer = await createTestUser({ superusuario: true });
    const member = await createTestUser();
    const list = async (role: string) => {
      const result = await api('/api/admin/users?role=' + role, { token: tokenFor(admin) });
      assert.equal(result.status, 200);
      return result.body.items.map((item: { email: string }) => item.email).sort();
    };
    assert.deepEqual(await list('organizer'), [admin.email, organizer.email].sort());
    assert.deepEqual(await list('user'), [member.email]);
    assert.deepEqual(await list('admin'), [admin.email]);
  });

  test('cancelar un grupo avisa una sola vez por evento futuro a cada inscrito activo', async t => {
    const owner = await createTestUser();
    const first = await createTestUser();
    const second = await createTestUser();
    const former = await createTestUser();
    const group = await Group.create({ name: 'Senderistas', description: 'Rutas', city: 'Madrid', createdBy: owner._id });
    const make = (title: string, days: number) => Event.create({
      title, group: group._id, createdBy: owner._id, status: 'published', type: 'event',
      description: 'Ruta de prueba', location: 'Madrid', capacity: 10,
      startsAt: new Date(Date.now() + days * 86400000),
      endsAt: new Date(Date.now() + days * 86400000 + 3600000),
    });
    const a = await make('Monte', 1);
    const b = await make('Lago', 2);
    const past = await make('Parque', -2);
    await Enrollment.create([
      { user: owner._id, event: a._id },
      { user: first._id, event: a._id }, { user: second._id, event: a._id },
      { user: first._id, event: b._id }, { user: first._id, event: past._id },
      { user: former._id, event: b._id, status: 'cancelled' },
    ]);
    const sent: string[] = [];
    t.mock.method(nodemailer, 'createTransport', () => ({
      sendMail: async ({ to, text }: { to: { address: string }; text: string }) => {
        sent.push(to.address + ' ' + text);
      },
    }));
    const smtp = { SMTP_HOST: 'test.invalid', SMTP_PORT: '587', SMTP_USER: 'test',
      SMTP_PASSWORD: 'test', SMTP_FROM: 'test@example.test' };
    const env = { ...process.env };
    try {
      Object.assign(process.env, smtp);
      const cancel = () => api('/api/groups/' + group.id + '/cancel', { method: 'POST', token: tokenFor(owner) });
      assert.equal((await cancel()).status, 200);
      assert.equal((await cancel()).status, 200);
    } finally {
      for (const key of Object.keys(smtp)) {
        if (env[key] === undefined) delete process.env[key];
        else process.env[key] = env[key];
      }
    }
    assert.equal(await Event.countDocuments({ group: group._id, status: 'cancelled' }), 2);
    assert.equal((await Event.findById(past._id))?.status, 'published');
    assert.equal(sent.length, 3);
    const notices = async (person: typeof first) => (await api('/api/receipts', { token: tokenFor(person) })).body;
    assert.equal((await notices(owner)).length, 0);
    assert.ok(!sent.some(mail => mail.startsWith(owner.email)));
    assert.equal((await notices(former)).length, 0);
    for (const [person, titles] of [[first, ['Monte', 'Lago']], [second, ['Monte']]] as const) {
      const items = await notices(person);
      assert.equal(items.length, titles.length);
      for (const title of titles) {
        const item = items.find((n: { title: string }) => n.title === 'Evento cancelado · ' + title);
        assert.equal(item.read, false);
        assert.match(item.message, /Senderistas/);
        assert.ok(item.message.includes(title));
        assert.ok(sent.some(mail => mail.startsWith(person.email) && mail.includes(item.message)));
      }
    }
  });

  test('activar el grupo restaura únicamente los eventos futuros cancelados con él', async () => {
    const owner = await createTestUser();
    const group = await Group.create({ name: 'Rutas', description: 'Salidas', city: 'Madrid', createdBy: owner._id });
    const make = (status: 'published' | 'pending' | 'cancelled') => Event.create({
      title: 'Excursión', group: group._id, createdBy: owner._id, status, type: 'event',
      description: 'Ruta de prueba', location: 'Madrid', capacity: 10,
      startsAt: new Date(Date.now() + 86400000), endsAt: new Date(Date.now() + 90000000),
    });
    const events = await Promise.all([make('published'), make('pending'), make('cancelled'), make('published')]);
    const states = () => Promise.all(events.map(async event => (await Event.findById(event._id))?.status));
    const post = (action: string) => api('/api/groups/' + group.id + '/' + action, { method: 'POST', token: tokenFor(owner) });
    assert.equal((await post('cancel')).status, 200);
    assert.deepEqual(await states(), Array(4).fill('cancelled'));
    await Event.updateOne({ _id: events[3]._id }, { startsAt: new Date(Date.now() - 60000) });
    assert.equal((await post('activate')).status, 200);
    assert.deepEqual(await states(), ['published', 'pending', 'cancelled', 'cancelled']);
    await Event.updateOne({ _id: events[0]._id }, { status: 'cancelled' });
    assert.equal((await post('cancel')).status, 200);
    assert.equal((await post('activate')).status, 200);
    assert.deepEqual(await states(), ['cancelled', 'pending', 'cancelled', 'cancelled']);
  });

  test('solo el creador puede activar un grupo cancelado manualmente', async () => {
    const owner = await createTestUser();
    const member = await createTestUser();
    const group = await Group.create({ name: 'Grupo', description: 'Descripción', city: 'Madrid', createdBy: owner._id });
    await GroupMembership.create({ group: group._id, user: member._id });
    const path = '/api/groups/' + group.id;
    const post = (action: string, token = tokenFor(owner)) => api(path + '/' + action, { method: 'POST', token });
    assert.equal((await post('cancel')).status, 200);
    assert.equal((await post('activate', tokenFor(member))).status, 403);
    assert.equal((await post('activate')).body.status, 'active');
    assert.equal((await api(path + '/details', { token: tokenFor(member) })).body.isMember, true);
    assert.equal((await post('activate')).status, 409);
    await Group.updateOne({ _id: group._id }, { status: 'cancelled', cancelledByDeactivation: true });
    assert.equal((await post('activate')).status, 409);
    assert.equal((await Group.findById(group._id))?.status, 'cancelled');
  });

  test('permite consultar y abandonar solo la propia pertenencia a un grupo', async () => {
    const owner = await createTestUser();
    const member = await createTestUser();
    const other = await createTestUser();
    const group = await Group.create({ name: 'Grupo', description: 'Descripción', city: 'Madrid', createdBy: owner._id });
    await GroupMembership.create([{ group: group._id, user: member._id }, { group: group._id, user: other._id }]);
    const path = `/api/groups/${group._id}`;
    assert.equal((await api(`${path}/leave`, { method: 'POST' })).status, 401);
    await GroupMembership.create({ group: group._id, user: owner._id });
    assert.equal((await api(`${path}/leave`, { method: 'POST', token: tokenFor(owner) })).status, 403);
    assert.equal((await api(`${path}/details`, { token: tokenFor(owner) })).body.isMember, true);
    assert.equal((await api(`${path}/details`, { token: tokenFor(member) })).body.isMember, true);
    assert.equal((await api(`${path}/leave`, { method: 'POST', token: tokenFor(member) })).status, 200);
    assert.equal((await api(`${path}/details`, { token: tokenFor(member) })).body.isMember, false);
    assert.equal(await GroupMembership.countDocuments({ group: group._id, user: other._id }), 1);
    assert.equal((await api(`${path}/join`, { method: 'POST', token: tokenFor(member) })).status, 200);
    assert.equal((await api(`${path}/details`, { token: tokenFor(member) })).body.isMember, true);
    assert.equal((await api('/api/groups/invalid/leave', { method: 'POST', token: tokenFor(member) })).status, 404);
  });

  test('prerreserva una plaza y permite confirmarla con pago simulado sin duplicarla', async () => {
    const member = await createTestUser();
    const other = await createTestUser();
    const follower = await createTestUser();
    const followerToken = tokenFor(follower);
    await api('/api/users/' + member.id + '/follow', { method: 'POST', token: followerToken });
    const [request] = (await api('/api/receipts', { token: tokenFor(member) })).body;
    await api('/api/users/follow-requests/' + request.id, {
      method: 'POST', token: tokenFor(member), body: { action: 'accept' },
    });
    const trip = await Trip.create({
      title: 'Escapada', description: 'Fin de semana', destination: 'Madrid', days: 2,
      startsAt: new Date(Date.now() + 86400000), endsAt: new Date(Date.now() + 172800000),
      capacity: 1, price: 90, createdBy: member._id,
    });
    const book = (paymentMethod: string, token = tokenFor(member)) =>
      api('/api/trips/' + trip._id + '/bookings', {
        method: 'POST', token,
        body: {
          paymentMethod, acceptedTerms: true,
          personalData: {
            fullName: 'Usuario de prueba', email: 'test@example.test', phone: '600000000',
            birthDate: '1990-01-01', documentId: 'prueba',
          },
        },
      });
    assert.equal((await book('invalid')).status, 400);
    const held = await book('form');
    assert.equal(held.status, 201);
    assert.equal(held.body.booking.status, 'pre_reserved');
    assert.equal((await api('/api/trips/' + trip._id)).body.availableSeats, 0);
    assert.equal((await api('/api/trips/' + trip._id)).body.bookedCount, 0);
    assert.equal((await api('/api/trips')).body.find((item: { _id: string }) => item._id === String(trip._id)).bookedCount, 0);
    assert.equal((await book('simulated_card', tokenFor(other))).status, 409);
    for (const method of ['simulated_card', 'simulated_bizum']) {
      const confirmed = await book(method);
      assert.equal(confirmed.status, 200);
      assert.equal(confirmed.body.booking._id, held.body.booking._id);
      assert.equal(confirmed.body.booking.status, 'active');
      assert.equal(confirmed.body.booking.paymentMethod, method);
      assert.equal(confirmed.body.booking.totalPrice, 90);
    }
    assert.equal((await api('/api/trips/' + trip._id)).body.bookedCount, 1);
    assert.equal((await book('form')).status, 409);
    const activities = (await api('/api/receipts', { token: followerToken })).body;
    assert.equal(activities.length, 1);
    assert.equal(activities[0].tripId, trip.id);
    assert.equal(activities[0].booking, undefined);
    const admin = await createTestUser({ role: 'admin' });
    const paid = await api('/api/admin/payments/trips', { token: tokenFor(admin) });
    assert.equal(paid.body.total, 1);
    assert.equal(paid.body.items[0].method, 'simulated_bizum');
    const payment = paid.body.items[0];
    await api('/api/admin/payments/trips/' + payment._id, {
      method: 'POST', token: tokenFor(admin), body: { action: 'check', date: payment.date },
    });
    const token = tokenFor(member);
    const notices = await api('/api/receipts', { token });
    const cancel = () => api('/api/receipts/' + notices.body[0].id + '/cancel', { token, method: 'POST' });
    assert.equal((await cancel()).status, 200);
    assert.equal((await cancel()).status, 409);
    assert.deepEqual((await api('/api/receipts', { token })).body, []);
    assert.equal((await book('simulated_card', tokenFor(other))).status, 201);
    const mine = '/api/trips/mine/bookings';
    assert.equal((await api(mine)).status, 401);
    assert.deepEqual((await api(mine, { token })).body, []);
    const [own] = (await api(mine, { token: tokenFor(other) })).body;
    assert.equal(own.status, 'active');
    assert.equal(own.personalData, undefined);
    const cancelOwn = (auth: string) => api('/api/trips/' + trip._id + '/bookings/cancel', {
      method: 'POST', token: auth, body: { updatedAt: own.updatedAt },
    });
    assert.equal((await cancelOwn(token)).status, 409);
    assert.equal((await cancelOwn(tokenFor(other))).status, 200);
    assert.equal((await cancelOwn(tokenFor(other))).status, 409);
    assert.ok(await TripBooking.exists({ user: other._id, status: 'cancelled', adminPending: true }));
  });

  test('permite solo a administración contactar y notificar pese a restricciones', async () => {
    const member = await createTestUser();
    member.contactPermission = 'nadie';
    await member.save();
    const admin = await createTestUser({ role: 'admin' });
    const owner = tokenFor(member);
    const token = tokenFor(admin);
    await api('/api/users/' + admin._id + '/block', { method: 'POST', token: owner });
    const contact = (channel: string, auth = token) => api('/api/admin/users/' + member._id + '/contact', {
      method: 'POST', token: auth, body: { channel, message: 'Aviso de prueba' },
    });
    assert.equal((await contact('notification', owner)).status, 403);
    assert.equal((await contact('notification')).status, 200);
    assert.equal((await contact('app')).status, 200);
    const alerts = () => api('/api/receipts', { token: owner });
    const [notice] = (await alerts()).body;
    assert.equal(notice.message, 'Aviso de prueba');
    assert.equal((await api('/api/receipts/' + notice.id + '/read', { method: 'POST', token: owner })).status, 200);
    assert.equal((await alerts()).body[0].read, true);
    assert.equal((await api('/api/messages', { token })).body[0].canSend, true);
  });

  test('gestiona avisos, pagos y contacto de reservas solo desde administración', async (t) => {
    const member = await createTestUser();
    const admin = await createTestUser({ role: 'admin' });
    const trip = await Trip.create({
      title: 'Viaje', description: 'Fin de semana', destination: 'Madrid', days: 2,
      startsAt: new Date(Date.now() + 86400000), endsAt: new Date(Date.now() + 172800000),
      capacity: 1, price: 90, createdBy: admin._id,
    });
    const token = tokenFor(admin);
    const path = '/api/admin/bookings';
    const counter = '/api/admin/notifications/count';
    assert.equal((await api(counter)).status, 401);
    assert.equal((await api(counter, { token: tokenFor(member) })).status, 403);
    const count = async () => (await api(counter, { token })).body.total;
    const payments = async () => (await api('/api/admin/payments/trips', { token })).body;
    assert.equal(await count(), 0);
    const created = await api('/api/trips/' + trip._id + '/bookings', {
      method: 'POST', token: tokenFor(member),
      body: { paymentMethod: 'form', acceptedTerms: true, personalData: {
        fullName: 'Prueba', email: 'reserva@example.test', phone: '600000000',
        birthDate: '1990-01-01', documentId: 'prueba',
      } },
    });
    const url = path + '/' + created.body.booking._id;
    assert.equal((await api(path)).status, 401);
    assert.equal((await api(url, { token: tokenFor(member) })).status, 403);
    const pending = await api(path + '?pending=true&status=pre_reserved&paymentMethod=form', { token });
    assert.equal(pending.body.total, 1);
    assert.equal((await payments()).total, 0);
    assert.equal(await count(), 1);
    assert.deepEqual(Object.keys(pending.body.items[0].personalData), ['fullName']);
    assert.equal((await api(path + '?paymentMethod=simulated_card', { token })).body.total, 0);
    assert.equal((await api(path + '?status=invalid', { token })).status, 400);
    const detail = (await api(url, { token })).body;
    assert.equal(detail.trip.title, trip.title);
    const update = (action: string, updatedAt: string) =>
      api(url, { token, method: 'PATCH', body: { action, updatedAt } });
    const review = await update('review', detail.updatedAt);
    assert.equal(review.body.adminPending, false);
    assert.equal(await count(), 0);
    assert.equal((await api(path + '?pending=true', { token })).body.total, 0);
    const confirmed = await update('confirm', review.body.updatedAt);
    assert.equal(confirmed.body.status, 'active');
    assert.equal((await api(counter, { token })).body.payments.trips, 1);
    const received = await payments();
    assert.equal(received.total, 1);
    assert.equal(received.items[0].method, 'form');
    assert.equal(received.items[0].amount, 90);
    assert.equal(received.items[0].personalData, undefined);
    assert.equal(received.items[0].approximateDate, false);
    assert.equal((await update('cancel', review.body.updatedAt)).status, 409);
    const contact = (channel: string) => api(url + '/message', {
      token, method: 'POST', body: { channel, message: 'Mensaje de prueba' },
    });
    assert.equal((await contact('app')).status, 200);
    assert.equal(await ChatMessage.countDocuments({ sender: admin._id, recipient: member._id }), 1);
    const paymentUrl = '/api/admin/payments/trips/' + received.items[0]._id;
    const run = (action: string, auth = token) => api(paymentUrl, {
      method: 'POST', token: auth, body: { action, date: received.items[0].date },
    });
    assert.equal((await run('check', tokenFor(member))).status, 403);
    const opened = await run('chat');
    assert.equal(opened.status, 200);
    assert.equal(await ChatMessage.countDocuments({ recipient: member._id }), 1);
    const thread = '/api/messages/' + opened.body.id;
    assert.equal((await api(thread, { token })).body.canSend, true);
    assert.equal((await api(thread, { token, method: 'POST', body: { content: 'Consulta' } })).status, 201);
    const checks = await Promise.all([run('check'), run('check')]);
    assert.ok(checks.every(result => result.body.checked));
    assert.equal((await payments()).items[0].checked, true);
    assert.equal((await api(counter, { token })).body.payments.trips, 0);
    assert.equal(await ChatMessage.countDocuments({ recipient: member._id }), 2);
    const owner = tokenFor(member);
    const receipts = async () => (await api('/api/receipts', { token: owner })).body;
    const notices = await receipts();
    assert.equal(notices.length, 1);
    assert.equal(notices[0].title, trip.title);
    const receiptUrl = '/api/receipts/' + notices[0].id;
    assert.equal((await api(receiptUrl + '/cancel', { method: 'POST', token })).status, 409);
    assert.equal((await api(receiptUrl + '/read', { method: 'POST', token: owner })).status, 200);
    await run('check');
    assert.equal((await receipts())[0].read, true);
    const env = { ...process.env };
    let destination = '';
    t.mock.method(nodemailer, 'createTransport', () => ({
      sendMail: async ({ to }: { to: { address: string } }) => { destination = to.address; },
    }));
    try {
      Object.assign(process.env, { SMTP_HOST: 'test.invalid', SMTP_PORT: '587', SMTP_USER: 'test',
        SMTP_PASSWORD: 'test', SMTP_FROM: 'test@example.test' });
      assert.equal((await contact('email')).status, 200);
      assert.equal(destination, 'reserva@example.test');
    } finally {
      for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM']) {
        if (env[key] === undefined) delete process.env[key];
        else process.env[key] = env[key];
      }
    }
    assert.equal((await run('delete')).status, 409);
    assert.equal((await run('archive')).status, 409);
    const filtered = async (filters: string) =>
      (await api('/api/admin/payments/trips?' + filters, { token })).body.total;
    assert.equal(await filtered('q=viaje&status=checked&period=upcoming'), 1);
    assert.equal(await filtered('status=unchecked'), 0);
    assert.equal((await run('cancel')).status, 200);
    assert.equal((await receipts())[0].cancelled, true);
    assert.equal((await receipts())[0].read, false);
    assert.equal((await run('check')).status, 409);
    assert.equal(await filtered('status=cancelled'), 1);
    assert.equal((await update('cancel', confirmed.body.updatedAt)).status, 409);
    assert.equal(await TripBooking.countDocuments({ trip: trip._id, status: 'active' }), 0);
    assert.equal((await payments()).items[0].cancelled, true);
    await Trip.updateOne({ _id: trip._id }, { startsAt: new Date(0), endsAt: new Date(1000) });
    assert.equal((await run('archive')).status, 200);
    assert.equal((await payments()).total, 0);
    assert.equal(await filtered('archived=true&period=past'), 1);
    assert.equal((await run('restore')).status, 200);
    assert.equal((await run('delete')).status, 200);
    assert.equal(await TripBooking.countDocuments({ trip: trip._id }), 0);
    assert.ok(await Trip.exists({ _id: trip._id }));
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

  test('permite crear, listar, editar y eliminar épocas del año', async () => {
    const user = await createTestUser();
    const admin = await createTestUser({ role: 'admin' });
    const adminToken = tokenFor(admin);

    assert.equal((await api('/api/admin/trip-seasons')).status, 401);
    assert.equal((await api('/api/admin/trip-seasons', { token: tokenFor(user) })).status, 403);

    const created = await api('/api/admin/trip-seasons', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Primavera' },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.name, 'Primavera');
    assert.equal(created.body.key, 'primavera');

    const listed = await api('/api/admin/trip-seasons', { token: adminToken });
    assert.equal(listed.status, 200);
    assert.equal(listed.body.length, 1);

    const duplicate = await api('/api/admin/trip-seasons', {
      method: 'POST',
      token: adminToken,
      body: { name: 'PRIMAVERA' },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.message, 'Esa época del año ya está registrada.');

    const invalid = await api('/api/admin/trip-seasons', {
      method: 'POST',
      token: adminToken,
      body: { name: '   ' },
    });
    assert.equal(invalid.status, 400);

    const updated = await api(`/api/admin/trip-seasons/${created.body._id}`, {
      method: 'PUT',
      token: adminToken,
      body: { name: 'Verano' },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.name, 'Verano');
    assert.equal(updated.body.key, 'verano');

    assert.equal(
      (await api(`/api/admin/trip-seasons/${created.body._id}`, {
        method: 'DELETE',
        token: adminToken,
      })).status,
      204,
    );
    assert.equal(
      (await api(`/api/admin/trip-seasons/${created.body._id}`, {
        method: 'DELETE',
        token: adminToken,
      })).status,
      404,
    );
    assert.equal(await TripSeason.countDocuments(), 0);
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
        season: 'Invierno',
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
    assert.equal(response.body.season, 'Invierno');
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
        season: 'Verano',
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
    assert.equal(publicTrip.season, 'Verano');
    assert.equal(publicTrip.destination, 'San Sebastián');
    assert.equal(publicTrip.price, 150);
    assert.equal(publicTrip.createdBy, undefined);
    assert.equal(publicTrip.bookedCount, 0);

    const detail = await api(`/api/trips/${created.body._id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.title, 'Escapada a la costa');
    assert.equal(detail.body.destination, 'San Sebastián');
    assert.equal(detail.body.createdBy, undefined);
    assert.equal(detail.body.availableSeats, detail.body.capacity);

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
