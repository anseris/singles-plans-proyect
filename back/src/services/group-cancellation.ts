import { Event } from '../models/event.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { User } from '../models/user.model.js';
import { withPlan } from './plan-availability.js';
import { sendUserNotificationEmailSafe } from './user-notification-email.js';

export async function restoreUpcomingGroupEvents(groupId: string) {
  await Event.updateMany(
    {
      group: groupId,
      startsAt: { $gt: new Date() },
      status: 'cancelled',
      statusBeforeGroupCancellation: { $in: ['published', 'pending'] },
      cancelledByDeactivation: { $ne: true },
    },
    [
      { $set: { status: '$statusBeforeGroupCancellation' } },
      { $unset: 'statusBeforeGroupCancellation' },
    ],
    { updatePipeline: true },
  );
}

export async function cancelUpcomingGroupEvents(groupId: string, groupName: string, ownerId: string) {
  const filter = {
    group: groupId,
    startsAt: { $gt: new Date() },
    status: { $in: ['published' as const, 'pending' as const] },
  };
  const events = await Event.find(filter).select('_id').lean();
  const deliveries = [];
  for (const { _id } of events) {
    const delivery = await withPlan('events', String(_id), async () => {
      const event = await Event.findOneAndUpdate(
        { ...filter, _id },
        [{ $set: { statusBeforeGroupCancellation: '$status', status: 'cancelled' } }],
        { updatePipeline: true },
      ).select('title').lean();
      if (!event) return;

      const ids = await Enrollment.distinct('user', { event: _id, status: 'active' });
      if (!ids.length) return;
      const title = 'Evento cancelado · ' + event.title;
      const message = 'Se ha cancelado el grupo «' + groupName +
        '», por lo que también se ha cancelado el evento «' + event.title + '» al que te habías apuntado.';
      const recipients = await User.find({ _id: { $in: ids, $ne: ownerId }, deactivatedAt: null }).select('email').lean();
      await User.updateMany(
        { _id: { $in: recipients.map(person => person._id) } },
        { $push: { adminNotices: { title, message, read: false } } },
        { timestamps: false },
      );
      return { title, message, recipients };
    });
    if (delivery) deliveries.push(delivery);
  }

  // Todos los avisos se guardan antes de esperar al correo y fuera del envío SMTP.
  for (const { title, message, recipients } of deliveries) {
    for (let i = 0; i < recipients.length; i += 5) {
      await Promise.all(recipients.slice(i, i + 5).map(person =>
        sendUserNotificationEmailSafe({
          to: person.email, subject: title, title, message,
          actionPath: '/cuenta/agenda', actionLabel: 'Ver mi agenda',
        })));
    }
  }
}
