import type { NextFunction, Response } from 'express';
import mongoose from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { EventReview } from '../models/event-review.model.js';
import { Group } from '../models/group.model.js';
import {
  notifyOrganizersAboutReview,
  notifyReviewerAboutReply,
} from '../services/review-notifications.js';
import { getHiddenUserIdsForViewer } from '../services/user-blocks.js';

type ReviewLean = {
  _id: unknown;
  event: unknown;
  user: { _id?: unknown; name?: string; avatarUrl?: string } | null;
  rating: number;
  comment: string;
  organizerReply?: { content?: string; repliedBy?: unknown; repliedAt?: Date } | null;
  createdAt: Date;
  updatedAt: Date;
};

function asObjectId(id: string): mongoose.Types.ObjectId {
  return new mongoose.Types.ObjectId(id);
}

function canReplyToReview(
  groupCreatedBy: unknown,
  eventCreatedBy: unknown,
  auth: AuthenticatedRequest['auth'],
): boolean {
  if (!auth?.userId) return false;
  if (auth.role === 'admin') return true;
  const userId = auth.userId;
  return String(groupCreatedBy) === userId || String(eventCreatedBy) === userId;
}

function serializeReview(review: ReviewLean, canReply: boolean, currentUserId?: string) {
  const user = review.user;
  const reply = review.organizerReply;
  return {
    id: String(review._id),
    event: String(review.event),
    rating: review.rating,
    comment: review.comment ?? '',
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    user: {
      id: user?._id ? String(user._id) : '',
      name: user?.name ?? 'Usuario',
      avatarUrl: user?.avatarUrl ?? '',
    },
    isMine: !!currentUserId && !!user?._id && String(user._id) === currentUserId,
    canReply,
    organizerReply: reply?.content
      ? {
          content: reply.content,
          repliedAt: reply.repliedAt ?? null,
        }
      : null,
  };
}

async function ensureReviewableEvent(eventId: string) {
  if (!mongoose.isValidObjectId(eventId)) return null;
  const event = await Event.findById(eventId).select('_id title startsAt endsAt status createdBy group').lean();
  if (!event) return null;
  if (event.status === 'archived') return null;
  return event;
}

export async function getEventReviews(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const event = await ensureReviewableEvent(typeof req.params['id'] === 'string' ? req.params['id'] : '');
    if (!event || !['published', 'cancelled'].includes(String(event.status))) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    const hiddenIds = req.auth?.userId ? await getHiddenUserIdsForViewer(req.auth.userId) : new Set<string>();
    const hiddenArray = [...hiddenIds].map((id) => asObjectId(id));

    const [group, reviews, myEnrollment] = await Promise.all([
      Group.findById(event.group).select('createdBy').lean(),
      EventReview.find({
        event: event._id,
        ...(hiddenArray.length ? { user: { $nin: hiddenArray } } : {}),
      })
        .populate({ path: 'user', select: 'name avatarUrl', match: { deactivatedAt: null } })
        .sort({ createdAt: -1 })
        .lean<ReviewLean[]>(),
      req.auth?.userId
        ? Enrollment.exists({ event: event._id, user: req.auth.userId, status: { $ne: 'cancelled' } })
        : Promise.resolve(null),
    ]);

    const visibleReviews = reviews.filter((review) => review.user?._id);
    const canReply = canReplyToReview(group?.createdBy, event.createdBy, req.auth);
    const now = new Date();
    const hasEnded = new Date(event.endsAt) < now;
    const canReview = !!req.auth?.userId && !!myEnrollment && hasEnded;

    const summary = visibleReviews.reduce(
      (acc, review) => {
        acc.count += 1;
        acc.sum += review.rating;
        return acc;
      },
      { count: 0, sum: 0 },
    );

    res.json({
      eventId: String(event._id),
      averageRating: summary.count ? Number((summary.sum / summary.count).toFixed(2)) : 0,
      reviewCount: summary.count,
      canReview,
      reviews: visibleReviews.map((review) => serializeReview(review, canReply, req.auth?.userId)),
    });
  } catch (error) {
    next(error);
  }
}

export async function upsertEventReview(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }

    const event = await ensureReviewableEvent(typeof req.params['id'] === 'string' ? req.params['id'] : '');
    if (!event || !['published', 'cancelled'].includes(String(event.status))) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    if (new Date(event.endsAt) >= new Date()) {
      res.status(400).json({ message: 'Solo puedes valorar un evento cuando ya haya finalizado.' });
      return;
    }

    const enrollment = await Enrollment.exists({ event: event._id, user: userId, status: { $ne: 'cancelled' } });
    if (!enrollment) {
      res.status(403).json({ message: 'Solo pueden valorar el evento las personas que asistieron.' });
      return;
    }

    const rating = req.body?.['rating'];
    const commentRaw = req.body?.['comment'];
    const comment = typeof commentRaw === 'string' ? commentRaw.trim() : '';
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ message: 'La valoración debe ser un número entero entre 1 y 5 estrellas.' });
      return;
    }
    if (comment.length > 2000) {
      res.status(400).json({ message: 'La reseña no puede superar los 2000 caracteres.' });
      return;
    }

    const isNewReview = !(await EventReview.exists({ event: event._id, user: userId }));
    const review = await EventReview.findOneAndUpdate(
      { event: event._id, user: userId },
      { $set: { rating, comment } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    )
      .populate({ path: 'user', select: 'name avatarUrl' })
      .lean<ReviewLean>();

    const group = await Group.findById(event.group).select('createdBy').lean();
    const canReply = canReplyToReview(group?.createdBy, event.createdBy, req.auth);

    if (isNewReview) {
      try {
        await notifyOrganizersAboutReview({
          eventId: event._id,
          eventTitle: event.title,
          reviewerId: userId,
          reviewerName: review?.user?.name ?? 'Un asistente',
          rating,
          comment,
          organizerIds: [event.createdBy ? String(event.createdBy) : null, group?.createdBy ? String(group.createdBy) : null],
        });
      } catch {
        // La reseña se guarda aunque no se pueda enviar el aviso.
      }
    }

    res.status(201).json(serializeReview(review as ReviewLean, canReply, userId));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: number }).code === 11000) {
      // race on upsert: retry once as update
      try {
        const userId = req.auth?.userId;
        const eventId = req.params['id'] ?? '';
        const rating = req.body?.['rating'];
        const comment = typeof req.body?.['comment'] === 'string' ? req.body['comment'].trim() : '';
        const review = await EventReview.findOneAndUpdate(
          { event: eventId, user: userId },
          { $set: { rating, comment } },
          { new: true }
        ).populate({ path: 'user', select: 'name avatarUrl' }).lean<ReviewLean>();
        if (review) {
          res.status(200).json({ ...serializeReview(review, false, userId) });
          return;
        }
      } catch {
        // fall through
      }
    }
    next(error);
  }
}

export async function replyToEventReview(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }

    const event = await ensureReviewableEvent(typeof req.params['id'] === 'string' ? req.params['id'] : '');
    if (!event) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    const group = await Group.findById(event.group).select('createdBy').lean();
    if (!group) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }
    if (!canReplyToReview(group.createdBy, event.createdBy, req.auth)) {
      res.status(403).json({ message: 'Solo el organizador del grupo puede responder a las reseñas.' });
      return;
    }

    const reviewId = typeof req.params['reviewId'] === 'string' ? req.params['reviewId'] : '';
    if (!mongoose.isValidObjectId(reviewId)) {
      res.status(404).json({ message: 'No se encontró la reseña.' });
      return;
    }
    const content = typeof req.body?.['content'] === 'string' ? req.body['content'].trim() : '';
    if (!content) {
      res.status(400).json({ message: 'Escribe una respuesta para la reseña.' });
      return;
    }
    if (content.length > 2000) {
      res.status(400).json({ message: 'La respuesta no puede superar los 2000 caracteres.' });
      return;
    }

    const review = await EventReview.findOneAndUpdate(
      { _id: reviewId, event: event._id },
      { $set: { organizerReply: { content, repliedBy: asObjectId(userId), repliedAt: new Date() } } },
      { new: true }
    )
      .populate({ path: 'user', select: 'name avatarUrl', match: { deactivatedAt: null } })
      .lean<ReviewLean>();

    if (!review) {
      res.status(404).json({ message: 'No se encontró la reseña.' });
      return;
    }

    const reviewerId = review.user?._id ? String(review.user._id) : '';
    if (reviewerId) {
      try {
        await notifyReviewerAboutReply({
          eventId: event._id,
          eventTitle: event.title,
          organizerId: userId,
          reviewerId,
          replyContent: content,
        });
      } catch {
        // La respuesta se guarda aunque no se pueda enviar el aviso.
      }
    }

    res.json(serializeReview(review, true, userId));
  } catch (error) {
    next(error);
  }
}

export async function getGroupReviews(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const groupId = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!mongoose.isValidObjectId(groupId)) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }
    const group = await Group.findById(groupId).select('_id name createdBy').lean();
    if (!group) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }

    const hiddenIds = req.auth?.userId ? await getHiddenUserIdsForViewer(req.auth.userId) : new Set<string>();
    const hiddenArray = [...hiddenIds].map((id) => asObjectId(id));

    const events = await Event.find({ group: group._id, status: { $in: ['published', 'cancelled'] } })
      .select('_id title startsAt createdBy')
      .lean();
    const eventIds = events.map((event) => event._id);
    const eventById = new Map(events.map((event) => [String(event._id), event]));

    const reviews = eventIds.length
      ? await EventReview.find({
          event: { $in: eventIds },
          ...(hiddenArray.length ? { user: { $nin: hiddenArray } } : {}),
        })
          .populate({ path: 'user', select: 'name avatarUrl', match: { deactivatedAt: null } })
          .sort({ createdAt: -1 })
          .lean<ReviewLean[]>()
      : [];

    const visibleReviews = reviews.filter((review) => review.user?._id);
    const summary = visibleReviews.reduce(
      (acc, review) => {
        acc.count += 1;
        acc.sum += review.rating;
        return acc;
      },
      { count: 0, sum: 0 },
    );

    const canReplyForEvent = (eventCreatedBy: unknown) => canReplyToReview(group.createdBy, eventCreatedBy, req.auth);

    res.json({
      group: { id: String(group._id), name: group.name },
      averageRating: summary.count ? Number((summary.sum / summary.count).toFixed(2)) : 0,
      reviewCount: summary.count,
      reviews: visibleReviews.map((review) => {
        const event = eventById.get(String(review.event));
        return {
          ...serializeReview(review, canReplyForEvent(event?.createdBy), req.auth?.userId),
          eventId: String(review.event),
          eventTitle: event?.title ?? 'Evento',
          eventStartsAt: event?.startsAt ?? null,
        };
      }),
    });
  } catch (error) {
    next(error);
  }
}

export async function getGroupRatingSummaries(groupIds: mongoose.Types.ObjectId[]) {
  if (groupIds.length === 0) return new Map<string, { averageRating: number; reviewCount: number }>();
  const rows = await Event.aggregate([
    { $match: { group: { $in: groupIds }, status: { $in: ['published', 'cancelled', 'archived'] } } },
    { $project: { _id: 1, group: 1 } },
    {
      $lookup: {
        from: 'eventreviews',
        localField: '_id',
        foreignField: 'event',
        as: 'reviews',
      },
    },
    { $unwind: '$reviews' },
    {
      $group: {
        _id: '$group',
        averageRating: { $avg: '$reviews.rating' },
        reviewCount: { $sum: 1 },
      },
    },
  ]);
  return new Map(
    rows.map((row) => [
      String(row._id),
      { averageRating: Number(Number(row.averageRating).toFixed(2)), reviewCount: row.reviewCount as number },
    ]),
  );
}
