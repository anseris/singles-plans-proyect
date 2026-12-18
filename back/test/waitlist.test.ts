import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { Event } from '../src/models/event.model.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';
import { Waitlist } from '../src/models/waitlist.model.js';
import { UserBlock } from '../src/models/user-block.model.js';
import { UserReport } from '../src/models/user-report.model.js';
import { processWaitlists } from '../src/services/plan-availability.js';
import { Types } from 'mongoose';
import nodemailer from 'nodemailer';
import { advanceWaitlist } from '../src/services/waitlist.js';

function entry() {
  return { _id: new Types.ObjectId(), user: new Types.ObjectId() };
}

describe('Lista de espera automática', () => {
  before(setupTestApi);
  beforeEach(resetDatabase);
  after(teardownTestApi);

  for (const kind of ['events', 'trips']) {
    test(kind + ': aforo, privacidad y asignación por orden de entrada', async t => {
      const previous = process.env;
      process.env = { ...previous, SMTP_HOST: 'test.invalid', SMTP_PORT: '587', SMTP_USER: 'test',
        SMTP_PASSWORD: 'simulada', SMTP_FROM: 'test@example.test' };
      t.after(() => { process.env = previous; });
      const sent: string[] = [];
      t.mock.method(nodemailer, 'createTransport', () => ({
        async sendMail(mail: { to: { address: string } }) { sent.push(mail.to.address); },
      }));
      const users = await Promise.all(Array.from({ length: 5 }, () => createTestUser()));
      const [owner, a, b, c, other] = users.map(tokenFor);
      const common = {
        title: 'Excursión de prueba', description: 'Solo para pruebas', capacity: 1,
        startsAt: new Date(Date.now() + 3 * 86400000), endsAt: new Date(Date.now() + 4 * 86400000),
        createdBy: users[0]._id,
      };
      const event = kind === 'events';
      const plan = event
        ? await Event.create({ ...common, group: new Types.ObjectId(), status: 'published', type: 'event', location: 'Madrid' })
        : await Trip.create({ ...common, days: 1, price: 90, destination: 'Madrid' });
      const path = '/api/' + kind + '/' + plan._id;
      const queue = (token?: string, method: 'POST' | 'DELETE' | 'GET' = 'POST') =>
        api(path + '/waitlist', { token, method });
      const book = (token: string, offerId?: string) =>
        api(path + (event ? '/enroll' : '/bookings'), {
          token, method: 'POST', body: { offerId, acceptedTerms: true, paymentMethod: 'form',
            personalData: { fullName: 'Prueba simulada', email: 'test@example.test',
              phone: '600000000', birthDate: '1990-01-01', documentId: 'prueba' } },
        });
      const cancel = async () => event
        ? api(path + '/enroll', { method: 'DELETE', token: owner })
        : api(path + '/bookings/cancel', { method: 'POST', token: owner,
            body: { updatedAt: (await TripBooking.findOne({ trip: plan._id }))!.updatedAt } });
      assert.equal((await queue()).status, 401);
      assert.equal((await queue(a)).status, 409);
      assert.equal((await book(owner)).status, 201);
      if (!event) {
        const [card] = (await api('/api/trips')).body;
        assert.equal(card.bookedCount, 0);
        assert.equal(card.availableSeats, 0);
      }
      assert.equal((await queue(owner)).status, 409);
      assert.deepEqual((await Promise.all([queue(a), queue(a)])).map(r => r.body.position), [1, 1]);
      assert.equal((await queue(b)).body.position, 2);
      assert.equal((await queue(c)).body.position, 3);
      if (event) {
        const list = '/api/events?section=events';
        assert.equal((await api(list, { token: a })).body[0].isWaitlisted, true);
        assert.equal((await api(list, { token: owner })).body[0].isWaitlisted, false);
        assert.equal((await api(list)).body[0].isWaitlisted, false);
        const attendees = path + '/attendees';
        assert.equal((await api(attendees)).status, 401);
        const rows = (await api(attendees, { token: owner })).body;
        assert.deepEqual(rows.map((row: { status: string }) => row.status),
          ['active', 'waiting', 'waiting', 'waiting']);
        assert.deepEqual(rows.map((row: { id: string }) => row.id), users.slice(0, 4).map(u => u.id));
        const block = await UserBlock.create({ blocker: users[1]._id, blocked: users[4]._id });
        const visible = (await api(attendees, { token: other })).body;
        assert.deepEqual(visible.map((row: { id: string }) => row.id),
          [users[0].id, users[2].id, users[3].id]);
        await block.deleteOne();
      }
      assert.equal((await cancel()).status, 200);
      const first = (await queue(a, 'GET')).body;
      if (event) {
        assert.equal(first.enrolled, true);
        assert.equal(first.position, 0);
        assert.equal(first.offerId, undefined);
        assert.equal((await queue(b, 'GET')).body.position, 1);
        const rows = (await api(path + '/attendees', { token: owner })).body;
        assert.equal(rows.find((row: { id: string }) => row.id === users[1].id).status, 'active');
        await Promise.all([processWaitlists(), processWaitlists()]);
        assert.deepEqual(sent, [users[1].email]);
        assert.equal((await book(other)).status, 409);
        const notices = async () => (await api('/api/receipts', { token: a })).body;
        const [notice] = await notices();
        assert.equal(notice.eventId, String(plan._id));
        assert.match(notice.message, /asistencia está confirmada/);
        const read = (token: string) => api('/api/receipts/' + notice.id + '/read', { token, method: 'POST' });
        assert.equal((await read(other)).status, 409);
        assert.equal((await notices()).length, 1);
        assert.equal((await read(a)).status, 200);
        assert.equal((await notices()).length, 0);
        assert.equal((await api(path + '/enroll', { method: 'DELETE', token: a })).status, 200);
        assert.equal((await queue(b, 'GET')).body.enrolled, true);
        assert.equal((await Event.findById(plan._id))?.enrolledCount, 1);
        assert.deepEqual(sent, [users[1].email, users[2].email]);
        return;
      }
      assert.ok(Math.abs(Date.parse(first.expiresAt) - Date.now() - 86400000) < 10000);
      assert.equal((await api('/api/trips')).body[0].availableSeats, 0);
      assert.equal((await queue(other, 'GET')).body.offerId, undefined);
      assert.equal((await api('/api/receipts', { token: a })).body[0].id, first.offerId);
      assert.equal((await book(other, first.offerId)).status, 409);
      assert.equal((await book(other)).status, 409);
      assert.equal((await queue(a, 'DELETE')).status, 200);
      const second = (await queue(b, 'GET')).body;
      assert.ok(second.offerId);
      await Waitlist.updateOne({ 'entries._id': second.offerId }, { $set: { 'entries.$.expiresAt': new Date(0) } });
      assert.equal((await api('/api/trips')).body[0].availableSeats, 0);
      await Promise.all([processWaitlists(), processWaitlists()]);
      assert.equal((await book(b, second.offerId)).status, 409);
      const last = (await queue(c, 'GET')).body;
      assert.ok(last.offerId);
      assert.equal(last.position, 1);
      const responses = await Promise.all([book(c, last.offerId), book(c, last.offerId)]);
      assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
      assert.equal((await queue(c, 'GET')).body.position, 0);
      assert.equal((await api('/api/receipts', { token: c })).body.length, 0);
      assert.equal((await book(other)).status, 409);
      assert.deepEqual(sent, users.slice(1, 4).map(user => user.email));
    });
  }

  test('viajes: borrar cuentas libera la prerreserva y la oferta sin esperar al proceso periódico', async t => {
    t.mock.method(nodemailer, 'createTransport', () => ({ async sendMail() {} }));
    const admin = await createTestUser({ role: 'admin' });
    const [holder, first, second] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    const trip = await Trip.create({
      title: 'Viaje de prueba', description: 'Prueba', capacity: 1, destination: 'Madrid',
      startsAt: new Date(Date.now() + 3600000), endsAt: new Date(Date.now() + 7200000),
      createdBy: admin._id, days: 1, price: 90,
    });
    const path = '/api/trips/' + trip._id;
    const booking = await api(path + '/bookings', {
      method: 'POST', token: tokenFor(holder), body: {
        acceptedTerms: true, paymentMethod: 'form',
        personalData: { fullName: 'Prueba simulada', email: 'test@example.test',
          phone: '600000000', birthDate: '1990-01-01', documentId: 'prueba' },
      },
    });
    assert.equal(booking.status, 201);
    for (const [index, user] of [first, second].entries()) {
      const joined = await api(path + '/waitlist', { method: 'POST', token: tokenFor(user) });
      assert.equal(joined.body.position, index + 1);
    }
    const notices = async (token: string) => (await api('/api/receipts', { token })).body;
    assert.equal((await api('/api/auth/me', { method: 'DELETE', token: tokenFor(holder) })).status, 204);
    assert.equal((await notices(tokenFor(first)))[0]?.waitlist, true);
    assert.equal((await notices(tokenFor(second))).length, 0);

    const report = await UserReport.create({ reporter: admin._id, reported: first._id, reason: 'Prueba' });
    const deleted = await api('/api/admin/reports/' + report.id + '/delete-user', {
      method: 'POST', token: tokenFor(admin),
    });
    assert.equal(deleted.status, 204);
    const offers = await notices(tokenFor(second));
    assert.equal(offers.length, 1);
    assert.equal(offers[0].waitlist, true);
    assert.equal(await TripBooking.countDocuments({ trip: trip._id }), 0);
  });

  test('la última plaza es única y borrar la cuenta del asistente ofrece la vacante', async t => {
    t.mock.method(nodemailer, 'createTransport', () => ({ async sendMail() {} }));
    const owner = await createTestUser();
    const tokens = [tokenFor(await createTestUser()), tokenFor(await createTestUser())];
    const event = await Event.create({
      title: 'Evento de prueba', description: 'Prueba', capacity: 1,
      startsAt: new Date(Date.now() + 3600000), endsAt: new Date(Date.now() + 7200000),
      createdBy: owner._id, group: new Types.ObjectId(), type: 'event', location: 'Madrid', status: 'published',
    });
    const path = '/api/events/' + event._id;
    const results = await Promise.all(tokens.map(token =>
      api(path + '/enroll', { method: 'POST', token, body: {} })));
    assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
    const winner = results.findIndex(r => r.status === 201);
    const token = tokens[1 - winner];
    assert.equal((await api(path + '/waitlist', { token, method: 'POST' })).body.position, 1);
    assert.equal((await api('/api/auth/me', { token: tokens[winner], method: 'DELETE' })).status, 204);
    assert.ok((await api(path + '/waitlist', { token })).body.offerId);
    assert.equal((await Event.findById(event._id))?.enrolledCount, 0);
  });

  test('al ampliar el aforo limita el plazo al inicio, protege la oferta y retira avisos al cancelar', async t => {
    t.mock.method(nodemailer, 'createTransport', () => ({
      async sendMail() { throw new Error('Fallo SMTP simulado'); },
    }));
    const admin = await createTestUser({ role: 'admin' });
    const member = await createTestUser();
    const startsAt = new Date(Date.now() + 3600000);
    const event = await Event.create({
      title: 'Evento de prueba', description: 'Prueba', capacity: 1, startsAt,
      endsAt: new Date(+startsAt + 3600000), createdBy: admin._id, group: new Types.ObjectId(),
      type: 'event', location: 'Madrid', status: 'published',
    });
    const path = '/api/events/' + event._id;
    const token = tokenFor(member);
    const patch = (body: object) => api('/api/admin/events/' + event._id, {
      token: tokenFor(admin), method: 'PATCH', body,
    });
    await api(path + '/enroll', { method: 'POST', token: tokenFor(admin), body: {} });
    assert.equal((await api(path + '/waitlist', { token, method: 'POST' })).body.position, 1);
    assert.equal((await patch({ capacity: 2 })).status, 200);
    assert.equal((await api(path + '/waitlist', { token })).body.expiresAt, startsAt.toISOString());
    assert.equal((await api('/api/receipts', { token })).body[0].waitlist, true);
    assert.equal((await patch({ capacity: 1 })).status, 409);
    assert.equal((await patch({ status: 'cancelled' })).status, 200);
    assert.equal((await api('/api/receipts', { token })).body.length, 0);
    assert.equal((await api(path + '/waitlist', { token, method: 'POST' })).status, 409);
  });
});

test('el vencimiento libera la oferta sin prorrogar las demás ni duplicar avisos', () => {
  const first = entry();
  const second = entry();
  const third = entry();
  const now = new Date(1000);
  const deadline = new Date(2000);
  const next = new Date(3000);
  const initial = advanceWaitlist([first, second, third], 1, now, deadline);
  assert.deepEqual(initial.offers, [{ ...first, expiresAt: deadline }]);
  const more = advanceWaitlist(initial.queue, 2, now, next);
  assert.deepEqual(more.offers, [{ ...second, expiresAt: next }]);
  assert.deepEqual(advanceWaitlist(more.queue, 2, now, next).offers, []);
  const rotated = advanceWaitlist(more.queue, 2, deadline, next);
  assert.deepEqual(rotated.offers, [{ ...third, expiresAt: next }]);
  assert.equal(rotated.queue.length, 2);
  assert.equal(advanceWaitlist(rotated.queue, 2, next, next).queue.length, 0);
});
