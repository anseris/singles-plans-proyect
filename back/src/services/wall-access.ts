import { Types } from 'mongoose';
import { Event } from '../models/event.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { Follow } from '../models/follow.model.js';
import { User } from '../models/user.model.js';
import { Post } from '../models/post.model.js';
import { getBlockedUserIdsForViewer } from './user-blocks.js';

export const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);

export const attended = { status: 'active', checkedIn: true } as const;
export const booked = { status: 'active' } as const;
export const completed = (now: Date) => ({ endsAt: { $lte: now } });
export const completedEvent = (now: Date) => ({ ...completed(now), status: 'published' as const });

// Las agregaciones de MongoDB necesitan ObjectId explícitos, a diferencia de find().
export async function visibleTo(user: string) {
  const [blocked, following, inactive] = await Promise.all([
    getBlockedUserIdsForViewer(user),
    Follow.distinct('followed', { follower: user, status: 'accepted' }),
    User.distinct('_id', { deactivatedAt: { $ne: null } }),
  ]);
  const viewer = new Types.ObjectId(user);
  return {
    author: { $nin: [...inactive.map(String), ...blocked].map(id => new Types.ObjectId(id)) },
    'reports.reporter': { $ne: viewer },
    $or: [
      { author: viewer },
      { audience: 'attendees' as const },
      { audience: 'followers' as const, author: { $in: following } },
    ],
  };
}

export async function linkedPlan(value: unknown, user: string) {
  if (typeof value !== 'string') return null;
  const [kind, id, extra] = value.split(':');
  if (extra !== undefined || !validId(id)) return null;
  const now = new Date();
  if (kind === 'event') {
    const registration = await Enrollment.findOne({ user, event: id, ...attended })
      .select('reunionOptIn').lean();
    if (!registration) return null;
    const event = await Event.findOne({ _id: id, ...completedEvent(now) }).select('title startsAt createdBy').lean();
    if (event) {
      const { createdBy, ...plan } = event;
      return {
        plan: { ...plan, isCreator: String(createdBy) === user, reunionOptIn: registration.reunionOptIn === true },
        filter: { event: id, trip: null },
      };
    }
  }
  if (kind === 'trip' && await TripBooking.exists({ user, trip: id, ...booked })) {
    const plan = await Trip.findOne({ _id: id, ...completed(now) }).select('title startsAt').lean();
    if (plan) return { plan, filter: { event: null, trip: id } };
  }
  return null;
}

export async function markWallRead(user: string, experience: unknown, ids: string[]) {
  const link = await linkedPlan(experience, user);
  if (!link) return null;
  const result = await Post.updateMany({
    ...link.filter, ...await visibleTo(user), _id: { $in: ids }, unreadBy: user, audience: 'attendees',
  }, { $pull: { unreadBy: user } }, { timestamps: false });
  return result.modifiedCount;
}

export async function readPostNotice(user: string, id: string) {
  const post = await Post.findOne({ _id: id, unreadBy: user }).select('event trip').lean();
  if (!post || !await User.exists({ _id: user, deactivatedAt: null })) return false;
  const experience = post.event ? 'event:' + post.event : 'trip:' + post.trip;
  return !!await markWallRead(user, experience, [id]);
}
