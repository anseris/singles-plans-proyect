import type { Types } from 'mongoose';
import { Enrollment } from '../models/enrollment.model.js';
import { Post } from '../models/post.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { User } from '../models/user.model.js';
import { getBlockedUserIdsForViewer } from './user-blocks.js';

type Plan = { _id: Types.ObjectId; title: string };

export async function postRecipients(author: string, plan: { event: string | null; trip: string | null }) {
  const [participants, blocked] = await Promise.all([
    plan.event
      ? Enrollment.distinct('user', { event: plan.event, status: 'active', checkedIn: true })
      : TripBooking.distinct('user', { trip: plan.trip, status: 'active' }),
    getBlockedUserIdsForViewer(author),
  ]);
  const ids = participants.filter(id => String(id) !== author && !blocked.has(String(id)));
  const active = await User.find({ _id: { $in: ids }, deactivatedAt: null }).select('_id').lean();
  return active.map(user => user._id);
}

// Se vuelven a comprobar los permisos porque pueden cambiar antes de abrir la campana.
export async function postNotices(user: string) {
  const finished = { endsAt: { $lte: new Date() } };
  const posts = await Post.find({
    unreadBy: user, audience: 'attendees', 'reports.reporter': { $ne: user },
    $or: [{ event: { $ne: null }, trip: null }, { trip: { $ne: null }, event: null }],
  }).select('author event trip').sort({ _id: -1 })
    .populate<{ author: { _id: Types.ObjectId; name: string } | null }>({
      path: 'author', select: 'name', match: { deactivatedAt: null },
    })
    .populate<{ event: Plan | null }>({
      path: 'event', select: 'title', match: { ...finished, status: 'published' },
    })
    .populate<{ trip: Plan | null }>({ path: 'trip', select: 'title', match: finished })
    .lean();
  if (!posts.length) return [];

  const eventIds = posts.flatMap(p => p.event ? [p.event._id] : []);
  const tripIds = posts.flatMap(p => p.trip ? [p.trip._id] : []);
  const [active, blocked, events, trips] = await Promise.all([
    User.exists({ _id: user, deactivatedAt: null }),
    getBlockedUserIdsForViewer(user),
    eventIds.length ? Enrollment.distinct('event', {
      event: { $in: eventIds }, user, status: 'active', checkedIn: true,
    }) : [],
    tripIds.length ? TripBooking.distinct('trip', {
      trip: { $in: tripIds }, user, status: 'active',
    }) : [],
  ]);
  if (!active) return [];
  const attended = new Set(events.map(String));
  const booked = new Set(trips.map(String));
  return posts.flatMap(({ _id, author, event, trip }) => {
    const plan = event ?? trip;
    if (!author || blocked.has(String(author._id)) || !plan ||
        !(event ? attended : booked).has(String(plan._id))) return [];
    return [{
      id: _id, read: false, wallPost: true, title: 'Muro · ' + plan.title,
      message: author.name + ' ha publicado en el muro del ' + (event ? 'evento.' : 'viaje.'),
      ...(event ? { eventId: plan._id } : { tripId: plan._id }),
    }];
  });
}
