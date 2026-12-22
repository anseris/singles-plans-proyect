import nodemailer from 'nodemailer';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, createTestUser, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { Group } from '../src/models/group.model.js';
import { GroupMembership } from '../src/models/group-membership.model.js';
import { Event } from '../src/models/event.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { eventAccess, restoreCoorganizerSeats } from '../src/services/coorganizers.js';

before(setupTestApi);
after(teardownTestApi);

test('invitación privada, aceptación explícita y revocación por evento', async t => {
  const previous = process.env;
  process.env = { ...previous, SMTP_HOST: 'test.invalid', SMTP_PORT: '587', SMTP_USER: 'test',
    SMTP_PASSWORD: 'simulada', SMTP_FROM: 'test@example.test' };
  t.after(() => { process.env = previous; });
  const sent: string[] = [];
  t.mock.method(nodemailer, 'createTransport', () => ({
    async sendMail(mail: { to: { address: string } }) { sent.push(mail.to.address); },
  }));
  const people = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
  const [creator, guest, other] = people;
  const [owner, delegate, attendee] = people.map(tokenFor);
  const group = await Group.create({ name: 'Grupo de prueba', description: 'Prueba', createdBy: creator._id });
  await GroupMembership.insertMany(people.map(user => ({ user: user._id, group: group._id })));
  const data = {
    createdBy: creator._id, title: 'Evento de prueba', description: 'Prueba', capacity: 4,
    // Fuera de la ventana del recordatorio para aislar invitaciones y anuncios.
    startsAt: new Date(Date.now() + 172800000), endsAt: new Date(Date.now() + 176400000),
    type: 'event', status: 'published', group: group._id, location: 'Prueba',
  };
  const event = await Event.create({ ...data, enrolledCount: 3 });
  const second = await Event.create(data);
  await Enrollment.insertMany(people.map(user => ({ user: user._id, event: event._id })));
  const path = '/api/events/' + event.id;
  const team = path + '/coorganizers/';
  const post = (url: string, token: string | undefined, body: unknown) =>
    api(url, { method: 'POST', token, body });
  const permissions = { attendees: true, announcements: false };
  const invite = team + guest.id;
  const target = path + '/attendees/' + other.id;
  const mark = (checkedIn: boolean) => api(target, { method: 'PATCH', token: delegate, body: { checkedIn } });
  const search = path + '/coorganizers?q=Usuario';
  const candidates = (await api(search, { token: owner })).body.candidates;
  assert.equal(candidates.length, 2);
  assert.equal(candidates[0].email, undefined);
  assert.equal((await api(search, { token: delegate })).body, null);
  assert.equal((await mark(true)).status, 403);
  const notices = async (token: string) => (await api('/api/receipts', { token })).body;
  assert.equal((await post(invite, undefined, permissions)).status, 401);
  assert.equal((await post(invite, attendee, permissions)).status, 403);
  assert.equal((await post(invite, owner, { ...permissions, admin: true })).status, 400);
  assert.equal((await post(invite, owner, permissions)).status, 201);
  assert.equal((await post(invite, owner, permissions)).status, 409);
  assert.equal((await api(path + '/details')).body.coorganizers, undefined);
  assert.equal((await notices(attendee)).length, 0);
  assert.equal((await eventAccess(event.id, guest.id))?.attendees, false);
  assert.equal((await post(path + '/announcements', delegate, { message: 'Prueba' })).status, 403);
  const [invitation] = await notices(delegate);
  assert.equal(invitation.coorganizerInvite, true);
  const decision = team + invitation.id + '/decision';
  assert.equal((await post(decision, attendee, { accept: true })).status, 403);
  assert.equal((await post(decision, delegate, { accept: false })).status, 200);
  assert.equal((await notices(delegate)).length, 0);
  assert.equal((await post(invite, owner, permissions)).status, 201);
  const [retry] = await notices(delegate);
  assert.equal((await post(decision, delegate, { accept: true })).status, 403);
  assert.equal((await post(team + retry.id + '/decision', delegate, { accept: true })).status, 200);
  assert.equal((await eventAccess(event.id, guest.id))?.attendees, true);
  assert.equal((await mark(true)).status, 200);
  assert.deepEqual((await api(path + '/coorganizers', { token: delegate })).body.checkedIn, [other.id]);
  const stats = async () => (await api('/api/events/mine', { token: owner })).body.created
    .find((item: { _id: string }) => item._id === event.id).attendance;
  const history = async () => (await api('/api/events/mine/agenda', { token: attendee })).body[0];
  const absence = () => api(target, { method: 'PATCH', token: delegate, body: { checkedIn: false, absent: true } });
  assert.equal((await absence()).status, 400);
  assert.deepEqual(await stats(), { total: 3, present: 1, absent: 0 });
  assert.equal((await history()).checkedIn, true);
  assert.equal((await api(path + '/details', { token: attendee })).body.checkedIn, true);
  assert.equal((await api(path + '/details')).body.checkedIn, false);
  assert.equal((await api('/api/events/mine', { token: attendee })).body.enrolled[0].checkedIn, true);
  assert.equal((await mark(false)).status, 200);
  assert.deepEqual(await stats(), { total: 3, present: 0, absent: 0 });
  await Event.updateOne({ _id: event.id }, { startsAt: new Date(Date.now()-7200000), endsAt: new Date(Date.now()-3600000) });
  assert.equal((await absence()).status, 200);
  assert.deepEqual(await stats(), { total: 3, present: 0, absent: 1 });
  assert.equal((await history()).absent, true);
  assert.deepEqual((await api(path + '/coorganizers', { token: delegate })).body.absent, [other.id]);
  assert.equal((await mark(true)).status, 200);
  assert.equal((await history()).absent, false);
  await Event.updateOne({ _id: event.id }, { startsAt: data.startsAt, endsAt: data.endsAt });
  assert.equal((await api(path + '/attendees/' + creator.id, { method: 'DELETE', token: delegate })).status, 403);
  assert.equal((await eventAccess(second.id, guest.id))?.attendees, false);
  assert.equal((await post(team + other.id, delegate, permissions)).status, 403);
  assert.equal((await post(path + '/announcements', delegate, { message: 'Prueba' })).status, 403);
  assert.equal((await api(path, { method: 'PATCH', token: delegate, body: data })).status, 403);
  assert.equal((await api('/api/admin/payments/events', { token: delegate })).status, 403);
  assert.equal((await api(team + retry.id, { method: 'DELETE', token: delegate })).status, 403);
  assert.equal((await api(team + retry.id, { method: 'DELETE', token: owner })).status, 200);
  assert.equal((await eventAccess(event.id, guest.id))?.attendees, false);
  assert.equal((await mark(true)).status, 403);
  const announcements = { attendees: false, announcements: true };
  await post(invite, owner, announcements);
  const [next] = await notices(delegate);
  await post(team + next.id + '/decision', delegate, { accept: true });
  const access = (await api(path + '/coorganizers', { token: delegate })).body;
  assert.deepEqual(access, { owner: false, ...announcements });
  assert.equal((await post(path + '/announcements', delegate, { message: '  ' })).status, 400);
  const outsider = await createTestUser();
  await Enrollment.create({ user: outsider._id, event: event._id, status: 'cancelled' });
  assert.equal((await post(path + '/announcements', delegate, {
    message: 'Cambio de punto de encuentro', user: outsider.id,
  })).status, 200);
  assert.deepEqual(sent.sort(), [creator.email, other.email].sort());
  assert.equal((await mark(true)).status, 403);
  assert.equal((await api(target, { method: 'DELETE', token: delegate })).status, 403);
  assert.deepEqual(await notices(tokenFor(outsider)), []);
  assert.deepEqual(await notices(delegate), []);
  const [notice] = await notices(attendee);
  assert.equal(notice.message, 'Cambio de punto de encuentro');
  assert.equal(notice.eventId, event.id);
  const read = '/api/receipts/' + notice.id + '/read';
  assert.equal((await post(read, attendee, {})).status, 200);
  assert.deepEqual(await notices(attendee), []);
  assert.equal((await notices(owner)).length, 1);
  assert.equal((await api(team + next.id, { method: 'DELETE', token: owner })).status, 200);
  assert.equal((await post(path + '/announcements', delegate, { message: 'Prueba' })).status, 403);
  await post(invite, owner, permissions);
  const [last] = await notices(delegate);
  await post(team + last.id + '/decision', delegate, { accept: true });
  assert.equal((await api(target, { method: 'DELETE', token: delegate })).status, 200);
  assert.equal((await api(target, { method: 'DELETE', token: delegate })).status, 404);
  assert.equal((await Event.findById(event.id))?.enrolledCount, 2);
  assert.equal((await Enrollment.findOne({ event: event.id, user: other.id }))?.status, 'cancelled');
});

test('aceptar reserva una única plaza y publica solo el perfil aceptado', async () => {
  const [creator, guest, other] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
  const owner = tokenFor(creator);
  const event = await Event.create({
    title: 'Evento con una plaza', description: 'Prueba', capacity: 1, createdBy: creator._id,
    startsAt: new Date(Date.now() + 86400000), endsAt: new Date(Date.now() + 90000000),
    type: 'event', status: 'published', group: creator._id, location: 'Prueba',
  });
  const path = '/api/events/' + event.id;
  const team = path + '/coorganizers/';
  async function invite(user: typeof guest) {
    await api(team + user.id, { method: 'POST', token: owner, body: { attendees: true, announcements: false } });
    const token = tokenFor(user);
    const [notice] = (await api('/api/receipts', { token })).body;
    return () => api(team + notice.id + '/decision', { method: 'POST', token, body: { accept: true } });
  }
  const first = await invite(guest);
  const second = await invite(other);
  const details = async () => (await api(path + '/details')).body;
  assert.deepEqual((await details()).coorganizerProfiles, []);
  const results = await Promise.all([first(), second()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const winner = results[0].status === 200 ? guest : other;
  const loser = winner === guest ? other : guest;
  assert.equal((await api('/api/receipts', { token: tokenFor(loser) })).body.length, 1);
  assert.equal((await Event.findById(event.id))?.enrolledCount, 1);
  const detail = await details();
  assert.equal(detail.coorganizers, undefined);
  assert.deepEqual(detail.coorganizerProfiles, [{ _id: winner.id, name: winner.name, avatarUrl: '' }]);
  const rows = (await api(path + '/attendees', { token: owner })).body;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, winner.id);
  assert.equal(rows[0].isCoorganizer, true);
  assert.equal(rows[0].status, 'active');
  assert.equal((await Enrollment.findOne({ event: event.id, user: winner.id }).select('checkedIn'))?.checkedIn, undefined);
  const token = tokenFor(winner);
  assert.equal((await api(path + '/enroll', { token, method: 'DELETE' })).status, 200);
  assert.deepEqual((await details()).coorganizerProfiles, []);
  assert.equal((await eventAccess(event.id, winner.id))?.attendees, false);
  assert.equal((await api(path + '/enroll', { token, method: 'POST', body: {} })).status, 201);
  assert.equal((await api(path + '/coorganizers', { token })).body, null);
  const [row] = (await api(path + '/attendees', { token: owner })).body;
  assert.equal(row.isCoorganizer, undefined);
});

test('recupera coorganizadores antiguos sin duplicar plazas ni superar el aforo', async () => {
  const [creator, guest, pending] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
  const token = tokenFor(creator);
  const event = await Event.create({
    title: 'Evento anterior', description: 'Prueba', capacity: 1, createdBy: creator._id,
    startsAt: new Date(Date.now() + 86400000), endsAt: new Date(Date.now() + 90000000),
    type: 'event', status: 'published', group: creator._id, location: 'Prueba',
    coorganizers: [guest, pending].map(person => ({
      user: person._id, accepted: person === guest, attendees: true, announcements: false,
    })),
  });
  const list = async () => (await api('/api/events/' + event.id + '/attendees', { token })).body;
  const before = await list();
  assert.equal(before.length, 1);
  assert.equal(before[0].status, 'unseated');
  assert.equal(before[0].isCoorganizer, true);
  await restoreCoorganizerSeats();
  await restoreCoorganizerSeats();
  const after = await list();
  assert.equal(after.length, 1);
  assert.equal(after[0].id, guest.id);
  assert.equal(after[0].status, 'active');
  assert.equal(after[0].isCoorganizer, true);
  await Event.updateOne({ _id: event.id }, { $set: { 'coorganizers.1.accepted': true } });
  await restoreCoorganizerSeats();
  const full = await list();
  assert.deepEqual(full.map((row: { status: string }) => row.status), ['active', 'unseated']);
  assert.equal((await Event.findById(event.id))?.enrolledCount, 1);
  assert.equal(await Enrollment.countDocuments({ event: event.id }), 1);
});
