import assert from 'node:assert/strict';
import { before, after, beforeEach, test, type TestContext } from 'node:test';
import nodemailer from 'nodemailer';
import { Types } from 'mongoose';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { defaults, optionalMail, savePreferences } from '../src/services/notification-preferences.js';
import { sendNotificationDigests } from '../src/services/notification-digest.js';
import { User } from '../src/models/user.model.js';
import { Event } from '../src/models/event.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { sendReviewReminders } from '../src/services/review-reminders.js';
import { profileZone, silent, weeklySlot } from '../src/services/notification-time.js';

const schedule = { quiet: true, start: '22:30', end: '07:00', weekly: true, weekday: 1, time: '09:00' };
const zone = 'Europe/Madrid';
before(setupTestApi);
beforeEach(resetDatabase);
after(teardownTestApi);

function fakeSmtp(t: TestContext, failFirst = false) {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { ...original, SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587',
    SMTP_USER: 'test', SMTP_PASSWORD: 'test', SMTP_FROM: 'test@example.test' };
  const sent: string[] = [];
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async (mail: { text: string }) => {
      sent.push(mail.text);
      if (failFirst && sent.length === 1) throw new Error('Simulación');
    },
  }));
  return sent;
}

test('preferencias privadas y validadas, canales independientes y avisos esenciales intactos', async t => {
  const sent = fakeSmtp(t);
  const user = await createTestUser({ adminNotices: [{ message: 'Aviso esencial' }] });
  const sender = await createTestUser();
  const token = tokenFor(user);
  const path = '/api/auth/me/notifications';
  const save = (changes: object) => api(path, { method: 'PATCH', token, body: { ...defaults, ...changes } });
  assert.equal((await api(path)).status, 401);
  assert.deepEqual((await api(path, { token })).body.settings, defaults);
  for (const bad of [{ weekly: 'true' }, { weekday: 7 }, { start: '24:00' }, { end: defaults.start }, { paymentsBell: false }]) {
    assert.equal((await save(bad)).status, 400);
  }
  assert.equal((await save({ requestsEmail: false })).status, 200);
  assert.equal((await User.findById(user._id).lean())?.notifications, undefined);
  assert.equal((await api('/api/users/' + user.id + '/follow', { method: 'POST', token: tokenFor(sender) })).status, 201);
  const notices = async () => (await api('/api/receipts', { token })).body;
  assert.equal((await notices()).length, 2);
  assert.equal(sent.length, 0);
  await save({ requestsBell: false });
  const remaining = await notices();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].message, 'Aviso esencial');
  await save({});
  assert.equal((await notices()).length, 2);
});

const mail = { to: 'test@example.test', title: 'Privado', subject: 'Privado', message: 'Privado' };
test('un único resumen semanal, sin texto privado, con recordatorios y sin duplicados al reintentar', async t => {
  const sent = fakeSmtp(t);
  const user = await createTestUser();
  const now = new Date('2026-01-05T07:00Z');
  await savePreferences(user.id, { ...defaults, weekly: true }, now);
  const event = await Event.create({ createdBy: user._id, group: new Types.ObjectId(), title: 'Prueba',
    type: 'event', status: 'published', capacity: 5, description: 'Prueba', location: 'Prueba',
    startsAt: new Date('2026-01-03T08:00Z'), endsAt: new Date('2026-01-03T10:00Z') });
  await Enrollment.create({ user: user._id, event: event._id });
  await sendReviewReminders(now);
  await optionalMail(user.id, 'activity', mail, now);
  await optionalMail(user.id, 'activity', mail, now);
  await sendNotificationDigests(now);
  assert.equal(sent.length, 0);
  const due = new Date('2026-01-05T08:00Z');
  await Promise.all([sendNotificationDigests(due), sendNotificationDigests(due)]);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /Inscripciones de personas que sigues: 2/);
  assert.match(sent[0], /Valoraciones pendientes: 1/);
  assert.doesNotMatch(sent[0], /Privado/);
  await optionalMail(user.id, 'reviews', mail, due);
  await sendNotificationDigests(due);
  assert.equal(sent.length, 1);
  await sendNotificationDigests(new Date('2026-01-12T08:00Z'));
  assert.equal(sent.length, 2);
  assert.doesNotMatch(sent[1], /Valoraciones pendientes/);
});

test('aplaza también el resumen semanal hasta el fin del silencio y no envía semanas vacías', async t => {
  const sent = fakeSmtp(t);
  const user = await createTestUser();
  const before = new Date('2026-01-04T20:00Z');
  await savePreferences(user.id, { ...defaults, weekly: true, quiet: true, time: '02:00' }, before);
  await optionalMail(user.id, 'requests', mail, before);
  await sendNotificationDigests(new Date('2026-01-05T01:00Z'));
  assert.equal(sent.length, 0);
  await sendNotificationDigests(new Date('2026-01-05T07:00Z'));
  assert.equal(sent.length, 1);
  assert.match(sent[0], /Resumen semanal/);
  await sendNotificationDigests(new Date('2026-01-12T07:00Z'));
  assert.equal(sent.length, 1);
});

test('aplaza durante el silencio, conserva la cola si falla SMTP y respeta la baja del canal', async t => {
  const sent = fakeSmtp(t, true);
  const user = await createTestUser();
  const night = new Date('2026-01-04T23:00Z');
  await savePreferences(user.id, { ...defaults, quiet: true }, night);
  await optionalMail(user.id, 'reviews', mail, night);
  await optionalMail(user.id, 'requests', mail, night);
  await sendNotificationDigests(night);
  assert.equal(sent.length, 0);
  await savePreferences(user.id, { ...defaults, quiet: true, requestsEmail: false }, night);
  await sendNotificationDigests(new Date('2026-01-05T07:00Z'));
  await sendNotificationDigests(new Date('2026-01-05T07:15Z'));
  await sendNotificationDigests(new Date('2026-01-05T07:16Z'));
  assert.equal(sent.length, 2);
  assert.match(sent[1], /Valoraciones y respuestas: 1/);
  assert.doesNotMatch(sent[1], /Solicitudes/);
});

test('el silencio usa la zona local, incluye el inicio y excluye el final', () => {
  assert.equal(profileZone('zona inexistente'), zone);
  const start = new Date('2026-01-04T21:30Z');
  assert.equal(silent(schedule, zone, start), true);
  assert.equal(silent(schedule, 'Atlantic/Canary', start), false);
  assert.equal(silent(schedule, zone, new Date('2026-01-05T05:59Z')), true);
  assert.equal(silent(schedule, zone, new Date('2026-01-05T06:00Z')), false);
  assert.equal(silent({ ...schedule, start: '09:00', end: '18:00' }, zone, start), false);
  assert.equal(silent({ ...schedule, quiet: false }, zone, start), false);
});

test('la hora semanal se mantiene en los cambios de hora y no repite la franja de otoño', () => {
  const sunday = { ...schedule, weekday: 0, time: '02:30' };
  assert.equal(weeklySlot(sunday, zone, new Date('2026-03-29T00:55Z')), '2026-03-22T02:30');
  assert.equal(weeklySlot(sunday, zone, new Date('2026-03-29T01:00Z')), '2026-03-29T02:30');
  for (const hour of ['00', '01']) {
    assert.equal(weeklySlot(sunday, zone, new Date('2026-10-25T' + hour + ':35Z')), '2026-10-25T02:30');
  }
});
