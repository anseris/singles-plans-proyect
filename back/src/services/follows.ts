import { Follow } from '../models/follow.model.js';
import { User } from '../models/user.model.js';
import { getBlockedUserIdsForViewer } from './user-blocks.js';
import { optionalMail } from './notification-preferences.js';

export async function removeFollows(a: string, b?: string) {
  await Follow.deleteMany({
    $or: b
      ? [{ follower: a, followed: b }, { follower: b, followed: a }]
      : [{ follower: a }, { followed: a }],
  });
}

export async function followNotices(userId: string) {
  const rows = await Follow.find({ $or: [
    { followed: userId, status: 'pending' },
    { follower: userId, status: 'accepted', 'notices.0': { $exists: true } },
  ] }).lean();
  if (!rows.length) return [];
  const other = (row: typeof rows[number]) =>
    String(row.status === 'pending' ? row.follower : row.followed);
  const blocked = await getBlockedUserIdsForViewer(userId);
  const people = await User.find({
    _id: { $in: rows.map(other).filter(id => !blocked.has(id)) }, deactivatedAt: null,
  }).select('name').lean();
  const names = new Map(people.map(person => [String(person._id), person.name]));
  const notices = [];
  for (const row of rows) {
    const name = names.get(other(row));
    if (!name) continue;
    if (row.status === 'pending') {
      notices.push({
        id: row._id, read: false, followRequest: true, title: 'Solicitud de seguimiento',
        message: `${name} solicita seguirte.`,
      });
    } else {
      for (const notice of row.notices) {
        notices.push({
          id: notice._id, read: false, followActivity: true, title: 'Nueva inscripción',
          message: activityMessage(name, notice.kind, notice.title),
          ...(notice.kind === 'trip' ? { tripId: notice.plan } : { eventId: notice.plan }),
        });
      }
    }
  }
  return notices;
}

function activityMessage(name: string, kind: string, title: string) {
  return `${name} se ha apuntado al ${kind === 'trip' ? 'viaje' : 'evento'} «${title}».`;
}

export async function notifyFollowers(
  followed: string, kind: 'event' | 'trip', plan: string, title: string,
) {
  try {
    const rows = await Follow.find({ followed, status: 'accepted' }).select('follower').lean();
    if (!rows.length) return;
    const actor = await User.findOne({ _id: followed, deactivatedAt: null }).select('name');
    if (!actor) return;
    const blocked = await getBlockedUserIdsForViewer(followed);
    const recipients = await User.find({
      _id: { $in: rows.map(row => row.follower).filter(id => !blocked.has(String(id))) },
      deactivatedAt: null,
    }).select('email').lean();
    const emails = new Map(recipients.map(user => [String(user._id), user.email]));
    for (const row of rows) {
      const to = emails.get(String(row.follower));
      if (!to) continue;
      const saved = await Follow.updateOne(
        { _id: row._id, status: 'accepted' },
        { $push: { notices: { kind, plan, title } } },
      );
      if (!saved.modifiedCount) continue;
      await optionalMail(String(row.follower), 'activity', {
        to, subject: 'Nueva inscripción en Plandeando', title: 'Nueva inscripción',
        message: activityMessage(actor.name, kind, title),
        actionPath: `/${kind === 'trip' ? 'viajes' : 'eventos'}/detalles/${plan}`,
        actionLabel: kind === 'trip' ? 'Ver viaje' : 'Ver evento',
      });
    }
  } catch {
    console.error('No se pudieron guardar los avisos de seguimiento.');
  }
}
