import { Types } from 'mongoose';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';

interface Attendee {
  id: string;
  status: string;
  isBlockedByMe: boolean;
  isOrganizer: boolean;
}

export async function attendeeLabels(
  event: { _id: Types.ObjectId; group: Types.ObjectId; status: string },
  viewer: string,
  attendees: Attendee[],
) {
  const people = attendees.filter(person =>
    person.status === 'active' && !person.isBlockedByMe && person.id !== viewer);
  if (!people.length || event.status !== 'published') return attendees;

  const registered = attendees.some(person => person.id === viewer && person.status === 'active');
  const shared = registered ? await Enrollment.distinct('event', {
    user: viewer, status: 'active', checkedIn: true, event: { $ne: event._id },
  }) : [];

  // La fecha de reactivación sustituye a la de alta si hubo una baja previa.
  const history = await Enrollment.aggregate<{
    _id: Types.ObjectId; first: Types.ObjectId | null; familiar: boolean;
  }>([
    { $match: { user: { $in: people.map(p => new Types.ObjectId(p.id)) }, status: 'active' } },
    { $lookup: {
      from: Event.collection.name, localField: 'event', foreignField: '_id',
      pipeline: [
        { $match: { status: { $in: ['published', 'archived'] } } },
        { $project: { group: 1, endsAt: 1 } },
      ],
      as: 'plan',
    } },
    { $unwind: '$plan' },
    { $project: {
      user: 1, event: 1,
      sameGroup: { $eq: ['$plan.group', event.group] },
      since: { $ifNull: ['$activeSince', '$createdAt'] },
      familiar: { $and: [
        { $eq: ['$checkedIn', true] }, { $in: ['$event', shared] },
        { $lte: ['$plan.endsAt', new Date()] },
      ] },
    } },
    { $sort: { sameGroup: -1, since: 1, _id: 1 } },
    { $group: {
      _id: '$user', first: { $first: { $cond: ['$sameGroup', '$event', null] } },
      familiar: { $max: '$familiar' },
    } },
  ]);
  const byUser = new Map(history.map(row => [String(row._id), row]));
  return attendees.map(person => {
    const row = byUser.get(person.id);
    if (!row || person.status !== 'active') return person;
    return {
      ...person,
      ...(!person.isOrganizer && row.first?.equals(event._id) && { isNewToGroup: true }),
      ...(row.familiar && { familiarFace: true }),
    };
  });
}
