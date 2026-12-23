import type { Response } from 'express';
import { Types, type PipelineStage } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { Post } from '../models/post.model.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { User } from '../models/user.model.js';
import { attended, booked, completed, completedEvent, visibleTo } from '../services/wall-access.js';

type Kind = 'event' | 'trip';
interface Wall {
  uid: string;
  id: Types.ObjectId;
  kind: Kind;
  title: string;
  startsAt: Date;
  activity: Date;
  lastPostAt: Date | null;
  unreadCount: number;
}

function walls(kind: Kind, user: Types.ObjectId, now: Date, visible: Awaited<ReturnType<typeof visibleTo>>) {
  const event = kind === 'event';
  const other = event ? 'trip' : 'event';
  return [
    { $match: { user, ...(event ? attended : booked) } },
    { $project: { _id: 0, id: '$' + kind } },
    { $lookup: {
      from: event ? Event.collection.name : Trip.collection.name,
      localField: 'id', foreignField: '_id', as: 'plan',
      pipeline: [
        { $match: event ? completedEvent(now) : completed(now) },
        { $project: { title: 1, startsAt: 1, endsAt: 1 } },
      ],
    } },
    { $unwind: '$plan' },
    { $lookup: {
      from: Post.collection.name, localField: 'id', foreignField: kind, as: 'activity',
      pipeline: [
        { $match: { ...visible, [other]: null } },
        // Ni las fotos ni los textos salen de la colección. Se comprueba cada autor una sola vez por muro.
        { $group: {
          _id: '$author', last: { $max: '$createdAt' },
          unread: { $sum: { $cond: [{ $and: [
            { $eq: ['$audience', 'attendees'] }, { $in: [user, { $ifNull: ['$unreadBy', []] }] },
          ] }, 1, 0] } },
        } },
        { $lookup: {
          from: User.collection.name, localField: '_id', foreignField: '_id', as: 'account',
          pipeline: [{ $match: { deactivatedAt: null } }, { $project: { _id: 1 } }],
        } },
        { $unwind: '$account' },
        { $group: { _id: null, last: { $max: '$last' }, unread: { $sum: '$unread' } } },
      ],
    } },
    { $project: {
      id: 1, uid: { $concat: [kind + ':', { $toString: '$id' }] }, kind: { $literal: kind },
      title: '$plan.title', startsAt: '$plan.startsAt',
      lastPostAt: { $ifNull: [{ $first: '$activity.last' }, null] },
      unreadCount: { $ifNull: [{ $first: '$activity.unread' }, 0] },
      activity: { $ifNull: [{ $first: '$activity.last' }, '$plan.endsAt'] },
    } },
  ] satisfies PipelineStage[];
}

export async function wallSummary(req: AuthenticatedRequest, res: Response) {
  const { filter = 'all', before } = req.query;
  const cursor = typeof before === 'string' && /^(-?\d{1,15}):((?:event|trip):[a-f\d]{24})$/.exec(before);
  if ((filter !== 'all' && filter !== 'unread') || (before !== undefined && !cursor)) {
    return res.status(400).json({ message: 'Filtro o página de muros no válidos.' });
  }
  const viewer = req.auth!.userId;
  const user = new Types.ObjectId(viewer);
  const visible = await visibleTo(viewer);
  const now = new Date();
  const limit = 8;
  const pipeline: PipelineStage[] = [
    ...walls('event', user, now, visible),
    { $unionWith: { coll: TripBooking.collection.name, pipeline: walls('trip', user, now, visible) } },
  ];
  if (filter === 'unread') pipeline.push({ $match: { unreadCount: { $gt: 0 } } });
  if (cursor) {
    const activity = new Date(Number(cursor[1]));
    pipeline.push({ $match: { $or: [{ activity: { $lt: activity } }, { activity, uid: { $lt: cursor[2] } }] } });
  }
  pipeline.push({ $sort: { activity: -1, uid: -1 } }, { $limit: limit + 1 });
  const rows = await Enrollment.aggregate<Wall>(pipeline);
  const last = rows[limit - 1];
  res.json({
    items: rows.slice(0, limit).map(({ activity, ...item }) => item),
    next: rows.length > limit ? last.activity.getTime() + ':' + last.uid : null,
  });
}
