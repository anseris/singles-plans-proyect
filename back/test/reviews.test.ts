import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { ChatMessage } from '../src/models/chat-message.model.js';
import nodemailer from 'nodemailer';
import { sendReviewReminders } from '../src/services/review-reminders.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Event } from '../src/models/event.model.js';
import { EventReview } from '../src/models/event-review.model.js';
import { Group } from '../src/models/group.model.js';
import {
  api,
  createTestUser,
  resetDatabase,
  setupTestApi,
  teardownTestApi,
  tokenFor,
} from './helpers.js';

async function createPastEvent(
  organizer: { _id: unknown },
  overrides: Record<string, unknown> = {},
) {
  const group = await Group.create({
    name: `Grupo ${Math.random().toString(36).slice(2, 9)}`,
    description: 'Grupo de prueba para reseñas',
    createdBy: organizer._id,
  });
  const event = await Event.create({
    title: 'Cena de prueba',
    description: 'Un plan para valorar',
    type: 'event',
    location: 'Madrid',
    startsAt: new Date('2026-01-10T18:00:00.000Z'),
    endsAt: new Date('2026-01-10T20:00:00.000Z'),
    capacity: 10,
    group: group._id,
    createdBy: organizer._id,
    status: 'published',
    ...overrides,
  });
  return { group, event };
}

describe('Valoraciones de eventos', () => {
  before(setupTestApi);
  after(teardownTestApi);
  beforeEach(resetDatabase);

  test('envía un único recordatorio pendiente y reintenta si SMTP falla', async (t) => {
    const previous = process.env;
    t.after(() => { process.env = previous; });
    process.env = {
      ...previous, SMTP_HOST: 'smtp.resend.com', SMTP_PORT: '587', SMTP_USER: 'resend',
      SMTP_PASSWORD: 'test', SMTP_FROM: 'onboarding@resend.dev', FRONTEND_ORIGIN: 'http://localhost:4200',
    };
    const sent: Array<{ to: { address: string }; html: string }> = [];
    t.mock.method(nodemailer, 'createTransport', () => ({
      sendMail: async (mail: typeof sent[number]) => {
        sent.push(mail);
        if (sent.length === 1) throw new Error('Prueba SMTP');
      },
    }));
    const organizer = await createTestUser();
    const member = await createTestUser({ email: 'prueba+lector@gmail.com' });
    const reviewed = await createTestUser();
    const { event } = await createPastEvent(organizer, {
      startsAt: new Date(Date.now() - 7200000), endsAt: new Date(Date.now() - 3600000),
    });
    await Enrollment.create([
      { event: event._id, user: member._id },
      { event: event._id, user: reviewed._id },
      { event: event._id, user: organizer._id, status: 'cancelled' },
    ]);
    await EventReview.create({ event: event._id, user: reviewed._id, rating: 4 });
    await Promise.all([sendReviewReminders(), sendReviewReminders()]);
    assert.equal(sent.length, 1);
    const later = new Date(Date.now() + 7 * 3600000);
    await sendReviewReminders(later);
    await sendReviewReminders(later);
    assert.deepEqual(sent.map(mail => mail.to.address), ['prueba@gmail.com', 'prueba@gmail.com']);
    assert.ok(sent[1].html.includes('/eventos/detalles/' + event._id));
    const alerts = await api('/api/events/pending-reviews', { token: tokenFor(member) });
    assert.equal(alerts.body.length, 1);
  });

  test('avisa al organizador y le permite responder a la reseña', async () => {
    const organizer = await createTestUser({ name: 'Organizadora' });
    const reviewer = await createTestUser({ name: 'Ana' });
    const { event } = await createPastEvent(organizer);
    await Enrollment.create({ event: event._id, user: reviewer._id, status: 'active' });

    const reviewResponse = await api(`/api/events/${event._id}/reviews`, {
      method: 'POST',
      token: tokenFor(reviewer),
      body: { rating: 5, comment: 'Me encantó el plan.' },
    });
    assert.equal(reviewResponse.status, 201);
    const reviewId = reviewResponse.body.id as string;

    const notification = await ChatMessage.findOne({
      sender: reviewer._id,
      recipient: organizer._id,
    });
    assert.ok(notification);
    assert.equal(notification.kind, 'event-review');
    assert.equal(String(notification.event), String(event._id));
    assert.match(notification.content, /Nueva valoración de Ana/);
    assert.match(notification.content, /Cena de prueba/);
    assert.match(notification.content, /Me encantó el plan/);

    const thread = await api(`/api/messages/${notification.conversation}`, {
      token: tokenFor(organizer),
    });
    assert.equal(thread.status, 200);
    const message = thread.body.messages.at(-1);
    assert.equal(message.kind, 'event-review');
    assert.equal(message.eventId, String(event._id));

    const replyResponse = await api(`/api/events/${event._id}/reviews/${reviewId}/reply`, {
      method: 'POST',
      token: tokenFor(organizer),
      body: { content: '¡Gracias por venir, Ana!' },
    });
    assert.equal(replyResponse.status, 200);
    assert.equal(replyResponse.body.organizerReply.content, '¡Gracias por venir, Ana!');

    const replyNotification = await ChatMessage.findOne({
      sender: organizer._id,
      recipient: reviewer._id,
      kind: 'event-review-reply',
    });
    assert.ok(replyNotification);
    assert.equal(String(replyNotification.event), String(event._id));
    assert.match(replyNotification.content, /He respondido a tu valoración/);
    assert.match(replyNotification.content, /Gracias por venir/);
  });

  test('solo avisa la primera vez que se envía la valoración', async () => {
    const organizer = await createTestUser({ name: 'Organizador' });
    const reviewer = await createTestUser({ name: 'Luis' });
    const { event } = await createPastEvent(organizer);
    await Enrollment.create({ event: event._id, user: reviewer._id, status: 'active' });

    const first = await api(`/api/events/${event._id}/reviews`, {
      method: 'POST',
      token: tokenFor(reviewer),
      body: { rating: 4, comment: 'Buen ambiente.' },
    });
    assert.equal(first.status, 201);

    const second = await api(`/api/events/${event._id}/reviews`, {
      method: 'POST',
      token: tokenFor(reviewer),
      body: { rating: 5, comment: 'Repetiría sin duda.' },
    });
    assert.equal(second.status, 201);

    assert.equal(await EventReview.countDocuments({ event: event._id, user: reviewer._id }), 1);
    assert.equal(
      await ChatMessage.countDocuments({
        sender: reviewer._id,
        recipient: organizer._id,
        kind: 'event-review',
      }),
      1,
    );
  });

  test('impide que alguien que no organiza responda a la reseña', async () => {
    const organizer = await createTestUser({ name: 'Organizador' });
    const reviewer = await createTestUser({ name: 'Marta' });
    const outsider = await createTestUser({ name: 'Intruso' });
    const { event } = await createPastEvent(organizer);
    await Enrollment.create({ event: event._id, user: reviewer._id, status: 'active' });

    const reviewResponse = await api(`/api/events/${event._id}/reviews`, {
      method: 'POST',
      token: tokenFor(reviewer),
      body: { rating: 3, comment: 'Estuvo bien.' },
    });
    assert.equal(reviewResponse.status, 201);

    const replyResponse = await api(
      `/api/events/${event._id}/reviews/${reviewResponse.body.id}/reply`,
      {
        method: 'POST',
        token: tokenFor(outsider),
        body: { content: 'No debería poder responder.' },
      },
    );
    assert.equal(replyResponse.status, 403);
  });
});
