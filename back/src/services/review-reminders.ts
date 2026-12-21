import { preferences } from './notification-preferences.js';
import { silent } from './notification-time.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { EventReview } from '../models/event-review.model.js';
import { User } from '../models/user.model.js';
import { readSmtpConfig } from './smtp.js';
import { sendUserNotificationEmailSafe } from './user-notification-email.js';

export function pendingReviewEvents(now: Date) {
  const since = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
  return { status: { $in: ['published', 'cancelled'] as const }, endsAt: { $lt: now, $gte: since } };
}

export async function sendReviewReminders(now = new Date()) {
  if (!readSmtpConfig()) return;
  const events = Event.find(pendingReviewEvents(now)).select('title').lean().cursor();
  for await (const event of events) {
    const pending = {
      event: event._id,
      status: { $ne: 'cancelled' as const },
      reviewEmailSentAt: null,
      $or: [{ reviewEmailRetryAt: null }, { reviewEmailRetryAt: { $lte: now } }],
    };
    const attendees = Enrollment.find(pending).select('user').lean().cursor();
    for await (const attendee of attendees) {
      const user = attendee.user;
      if (await EventReview.exists({ event: event._id, user })) continue;
      const recipient = await User.findOne({ _id: user, deactivatedAt: null }).select('email notifications timezone').lean();
      if (!recipient?.email) continue;
      const { settings, zone } = preferences(recipient);
      if (!settings.remindersEmail || settings.weekly || silent(settings, zone, now)) continue;

      // Reserva el envío entre procesos. Si falla, se puede reintentar en seis horas.
      const retryAt = new Date(Date.now() + 6 * 60 * 60 * 1000);
      const claim = await Enrollment.updateOne(
        { ...pending, _id: attendee._id },
        { $set: { reviewEmailRetryAt: retryAt } },
        { timestamps: false },
      );
      if (!claim.matchedCount) continue;
      const sent = await sendUserNotificationEmailSafe({
        to: recipient.email,
        subject: 'Tienes una valoración pendiente en Plandeando',
        title: '¿Cómo fue el evento?',
        message: `Ya puedes dejar tu valoración de «${event.title}».`,
        actionPath: `/eventos/detalles/${event._id}`,
        actionLabel: 'Valorar el evento',
      });
      if (sent) {
        await Enrollment.updateOne(
          { _id: attendee._id, reviewEmailRetryAt: retryAt },
          { $set: { reviewEmailSentAt: new Date() }, $unset: { reviewEmailRetryAt: 1 } },
          { timestamps: false },
        );
      }
    }
  }
}
