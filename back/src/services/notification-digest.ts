import { User } from '../models/user.model.js';
import { displayEventNotice, eventNotices, eventRecipients, markEventMail } from './event-notices.js';
import { Enrollment } from '../models/enrollment.model.js';
import { EventReview } from '../models/event-review.model.js';
import { readSmtpConfig } from './smtp.js';
import { mailLabels, preferences, type MailKind } from './notification-preferences.js';
import { silent, weeklySlot } from './notification-time.js';
import { pendingReviewEvents } from './review-reminders.js';
import { sendUserNotificationEmailSafe } from './user-notification-email.js';

async function reminders(user: string, now: Date) {
  const rows = await Enrollment.find({
    user, status: 'active', reviewEmailSentAt: null,
    $or: [{ reviewEmailRetryAt: null }, { reviewEmailRetryAt: { $lte: now } }],
  }).select('event').populate({ path: 'event', select: '_id', match: pendingReviewEvents(now) }).lean();
  const pending = rows.filter(row => row.event);
  if (!pending.length) return [];
  const reviewed = await EventReview.distinct('event', { user, event: { $in: pending.map(row => row.event._id) } });
  const excluded = new Set(reviewed.map(String));
  return pending.filter(row => !excluded.has(String(row.event._id))).map(row => row._id);
}

export async function sendNotificationDigests(now = new Date()) {
  if (!readSmtpConfig()) return;
  const kinds = Object.keys(mailLabels) as MailKind[];
  const recipients = await eventRecipients(now);
  const users = User.find({
    deactivatedAt: null,
    $or: [{ _id: { $in: [...recipients] } }, { 'notifications.weekly': true },
      ...kinds.map(kind => ({ ['notificationQueue.' + kind]: { $gt: 0 } }))],
  }).select('timezone notifications notificationSlot notificationQueue').lean().cursor();
  for await (const user of users) {
    const { settings, zone } = preferences(user);
    if (silent(settings, zone, now)) continue;
    const slot = settings.weekly ? weeklySlot(settings, zone, now) : '';
    if (slot && slot <= (user.notificationSlot ?? '')) continue;
    const userId = String(user._id);
    const hasEvents = recipients.has(userId) && (settings.eventChangeEmail || settings.eventReminderEmail);
    if (!slot && !hasEvents && !user.notificationQueue) continue;
    // Reserva por cuenta, compatible con varios servidores y recuperación tras un reinicio.
    const lease = new Date(+now + 10 * 60_000);
    const claim = await User.findOneAndUpdate({
      _id: user._id, deactivatedAt: null, notificationSlot: user.notificationSlot ?? null,
      notifications: user.notifications, timezone: user.timezone,
      $or: [{ notificationLease: null }, { notificationLease: { $lte: now } }],
    }, { $set: { notificationLease: lease } }, { returnDocument: 'after', timestamps: false })
      .select('email notificationQueue').lean();
    if (!claim) continue;

    const lines: string[] = [];
    // Consultar después de adquirir la reserva evita reenviar una versión ya procesada por otro servidor.
    const events = hasEvents ? (await eventNotices(userId, now, 'Sent'))
      .filter(item => settings[`${item.kind}Email`]) : [];
    if (slot) {
      const changes = events.filter(item => item.kind === 'eventChange').length;
      if (changes) lines.push('Cambios de horario o lugar: ' + changes);
      if (events.length > changes) lines.push('Recordatorios de eventos: ' + (events.length - changes));
    } else {
      for (const item of events) {
        const notice = displayEventNotice(item, zone);
        lines.push(notice.title + '\n' + notice.message);
      }
    }
    const decrement: Record<string, number> = {};
    for (const kind of kinds) {
      const count = claim.notificationQueue?.[kind] ?? 0;
      if (count && settings[`${kind}Email`]) {
        lines.push(mailLabels[kind] + ': ' + count);
        decrement['notificationQueue.' + kind] = -count;
      }
    }
    const pending = slot && settings.remindersEmail ? await reminders(String(user._id), now) : [];
    if (pending.length) lines.push('Valoraciones pendientes: ' + pending.length);
    const title = slot ? 'Resumen semanal de Plandeando' : events.length ? 'Avisos de tus eventos' :
      'Avisos de Plandeando durante el horario silencioso';
    if (lines.length && !await sendUserNotificationEmailSafe({
      to: claim.email, subject: title, title, message: lines.join('\n'),
      actionPath: !slot && events.length === 1 ? '/eventos/detalles/' + events[0]!.eventId : '/eventos',
      actionLabel: 'Abrir Plandeando',
    })) continue;
    await markEventMail(events);
    if (pending.length) {
      await Enrollment.updateMany({ _id: { $in: pending }, user: user._id },
        { $set: { reviewEmailSentAt: now }, $unset: { reviewEmailRetryAt: 1 } }, { timestamps: false });
    }
    // Restar solo la instantánea enviada conserva los avisos recibidos mientras respondía SMTP.
    await User.updateOne({ _id: user._id, notificationLease: lease, notifications: user.notifications }, {
      $unset: { notificationLease: 1 }, $inc: decrement,
      ...(slot && { $set: { notificationSlot: slot } }),
    }, { timestamps: false });
  }
}
