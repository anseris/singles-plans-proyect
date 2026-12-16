import { notifyFollowers } from '../services/follows.js';
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { Event } from '../models/event.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { EventReview } from '../models/event-review.model.js';
import { pendingReviewEvents } from '../services/review-reminders.js';
import { Group } from '../models/group.model.js';
import { simulatedCreationFee } from '../services/event-payment.js';
import { areValidInterests, eventFields, isValidEventInput } from '../services/event-input.js';
import { isShareEmailConfigured, sendEventShareEmail } from '../services/event-share-email.js';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { GroupMembership } from '../models/group-membership.model.js';
import { getBlockedByViewerIds, getHiddenUserIdsForViewer } from '../services/user-blocks.js';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { UserBlock } from '../models/user-block.model.js';
import { User } from '../models/user.model.js';
import { notifyAttendeesAboutEvent } from '../services/account-lifecycle.js';

export async function listPublic(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const type = req.query['type'];
    const section = req.query['section'];
    const filter: Record<string, unknown> = { status: { $in: ['published', 'cancelled'] }, startsAt: { $gte: new Date() } };
    if (section === 'events') {
      filter['type'] = 'event';
    } else if (section === 'trips') {
      filter['type'] = { $in: ['trip', 'excursion'] };
    } else if (typeof type === 'string' && ['excursion', 'trip', 'event'].includes(type)) {
      filter['type'] = type;
    }
    const events = await Event.find(filter).populate('group', 'name city status').sort({ startsAt: 1 }).lean();
    const hiddenIds = req.auth?.userId ? await getHiddenUserIdsForViewer(req.auth.userId) : new Set<string>();
    const hiddenArray = [...hiddenIds];
    const eventIds = events.map((event) => event._id);
    const [counts, enrolledEventIds, hiddenCounts] = await Promise.all([
      Enrollment.aggregate([
        { $match: { event: { $in: eventIds }, status: { $ne: 'cancelled' } } },
        { $group: { _id: '$event', count: { $sum: 1 } } }
      ]),
      req.auth?.userId
        ? Enrollment.find({ user: req.auth.userId, event: { $in: eventIds }, status: { $ne: 'cancelled' } }).distinct('event')
        : Promise.resolve([]),
      hiddenArray.length
        ? Enrollment.aggregate([
            { $match: { event: { $in: eventIds }, status: { $ne: 'cancelled' }, user: { $in: hiddenArray.map((id) => new mongoose.Types.ObjectId(id)) } } },
            { $group: { _id: '$event', count: { $sum: 1 } } }
          ])
        : Promise.resolve([]),
    ]);
    const countByEvent = new Map(counts.map((entry) => [String(entry['_id']), entry['count'] as number]));
    const hiddenByEvent = new Map((hiddenCounts as Array<{ _id: unknown; count: number }>).map((entry) => [String(entry['_id']), entry.count]));
    const enrolledEventSet = new Set(enrolledEventIds.map(String));
    res.json(events.map((event) => ({
      ...event,
      enrolledCount: Math.max(0, (countByEvent.get(String(event['_id'])) ?? 0) - (hiddenByEvent.get(String(event['_id'])) ?? 0)),
      isEnrolled: enrolledEventSet.has(String(event['_id']))
    })));
  } catch (error) {
    next(error);
  }
}

export async function listMine(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const [created, enrollments] = await Promise.all([
      Event.find({ createdBy: req.auth?.userId, status: { $ne: 'archived' } }).populate('group', 'name city status').sort({ createdAt: -1 }).lean(),
      Enrollment.find({ user: req.auth?.userId, status: { $ne: 'cancelled' } }).populate({ path: 'event', match: { status: { $ne: 'archived' } }, populate: { path: 'group', select: 'name city status' } }).sort({ createdAt: -1 }).lean()
    ]);
    const enrolled = enrollments.flatMap((enrollment) => {
      const event = enrollment.event as { _id?: unknown; enrolledCount?: number } | null;
      return event ? [{ ...event, isEnrolled: true }] : [];
    });
    const hiddenIds = req.auth?.userId ? await getHiddenUserIdsForViewer(req.auth.userId) : new Set<string>();
    const hiddenArray = [...hiddenIds];
    const allEvents = [...created, ...enrolled];
    const hiddenByEvent = new Map<string, number>();
    if (hiddenArray.length && allEvents.length) {
      const hiddenCounts = await Enrollment.aggregate([
        {
          $match: {
            event: { $in: allEvents.map((event: any) => event._id) },
            status: { $ne: 'cancelled' },
            user: { $in: hiddenArray.map((id) => new mongoose.Types.ObjectId(id)) },
          },
        },
        { $group: { _id: '$event', count: { $sum: 1 } } },
      ]);
      for (const entry of hiddenCounts as Array<{ _id: unknown; count: number }>) {
        hiddenByEvent.set(String(entry._id), entry.count);
      }
    }
    const adjust = (event: any) => ({
      ...event,
      enrolledCount: Math.max(0, (event.enrolledCount ?? 0) - (hiddenByEvent.get(String(event._id)) ?? 0)),
    });
    res.json({ created: created.map(adjust), enrolled: enrolled.map(adjust) });
  } catch (error) {
    next(error);
  }
}

export async function listFavoriteEvents(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }

    const user = await User.findById(userId).select('favoriteEvents').lean();
    if (!user) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }
    const favoriteEventIds = user.favoriteEvents ?? [];
    if (!favoriteEventIds.length) {
      res.json([]);
      return;
    }

    const events = await Event.find({
      _id: { $in: favoriteEventIds },
      type: 'event',
      status: { $in: ['published', 'cancelled'] },
    })
      .populate('group', 'name city status')
      .sort({ startsAt: 1 })
      .lean();
    const eventIds = events.map((event) => event._id);
    const hiddenIds = await getHiddenUserIdsForViewer(userId);
    const [counts, hiddenCounts, enrolledEventIds] = await Promise.all([
      Enrollment.aggregate([
        { $match: { event: { $in: eventIds }, status: { $ne: 'cancelled' } } },
        { $group: { _id: '$event', count: { $sum: 1 } } },
      ]),
      hiddenIds.size
        ? Enrollment.aggregate([
            {
              $match: {
                event: { $in: eventIds },
                status: { $ne: 'cancelled' },
                user: { $in: [...hiddenIds].map((id) => new mongoose.Types.ObjectId(id)) },
              },
            },
            { $group: { _id: '$event', count: { $sum: 1 } } },
          ])
        : Promise.resolve([]),
      Enrollment.find({ user: userId, event: { $in: eventIds }, status: { $ne: 'cancelled' } }).distinct('event'),
    ]);
    const countByEvent = new Map(counts.map((entry) => [String(entry._id), entry.count as number]));
    const hiddenByEvent = new Map(
      (hiddenCounts as Array<{ _id: unknown; count: number }>).map((entry) => [String(entry._id), entry.count]),
    );
    const enrolledEventSet = new Set(enrolledEventIds.map(String));
    res.json(events.map((event) => ({
      ...event,
      enrolledCount: Math.max(0, (countByEvent.get(String(event._id)) ?? 0) - (hiddenByEvent.get(String(event._id)) ?? 0)),
      isEnrolled: enrolledEventSet.has(String(event._id)),
    })));
  } catch (error) {
    next(error);
  }
}

export async function addFavoriteEvent(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.auth?.userId;
    const id = req.params['id'];
    if (!userId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    const event = await Event.findOne({
      _id: id,
      type: 'event',
      status: { $in: ['published', 'cancelled'] },
    }).select('_id').lean();
    if (!event) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    const result = await User.updateOne(
      { _id: userId, deactivatedAt: null },
      { $addToSet: { favoriteEvents: event._id } },
    );
    if (!result.matchedCount) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function removeFavoriteEvent(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.auth?.userId;
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!userId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    await User.updateOne({ _id: userId }, { $pull: { favoriteEvents: new mongoose.Types.ObjectId(id) } });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function getEventDetails(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    const event = await Event.findById(id)
      .populate('group', 'name city imageUrl status')
      .populate('createdBy', 'name avatarUrl')
      .lean();
    if (!event) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    if (event.status === 'archived' && req.auth?.role !== 'admin') {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    const creator = event.createdBy as { _id?: unknown } | null;
    const isCreator = !!req.auth?.userId && String(creator?._id) === req.auth.userId;
    if (!['published', 'cancelled'].includes(event.status) && !isCreator && req.auth?.role !== 'admin') {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    const hiddenIds = req.auth?.userId ? await getHiddenUserIdsForViewer(req.auth.userId) : new Set<string>();
    const hiddenArray = [...hiddenIds];
    const visibleFilter: Record<string, unknown> = { event: event._id, status: { $ne: 'cancelled' } };
    if (hiddenArray.length) {
      visibleFilter['user'] = { $nin: hiddenArray.map((id) => new mongoose.Types.ObjectId(id)) };
    }
    const [enrollment, enrolledCount] = await Promise.all([
      req.auth?.userId
        ? Enrollment.exists({ event: event._id, user: req.auth.userId, status: { $ne: 'cancelled' } })
        : null,
      Enrollment.countDocuments(visibleFilter)
    ]);
    res.json({
      ...event,
      enrolledCount,
      isCreator,
      isEnrolled: !!enrollment
    });
  } catch (error) {
    next(error);
  }
}

const SHARE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function shareEventByEmail(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    const email = typeof req.body['email'] === 'string' ? req.body['email'].trim().toLowerCase() : '';
    if (!SHARE_EMAIL_PATTERN.test(email) || email.length > 160) {
      res.status(400).json({ message: 'Escribe una dirección de correo válida.' });
      return;
    }

    const event = await Event.findById(id).select('title location startsAt status').lean();
    if (!event || !['published', 'cancelled'].includes(event.status ?? '')) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    if (!isShareEmailConfigured()) {
      res.status(503).json({ message: 'El envío por correo no está disponible ahora mismo. Copia el enlace para compartirlo.' });
      return;
    }

    const origin = (process.env['FRONTEND_ORIGIN'] ?? 'http://localhost:4200').replace(/\/+$/, '');
    const eventUrl = `${origin}/eventos/detalles/${encodeURIComponent(id)}`;
    await sendEventShareEmail({
      to: email,
      eventTitle: event.title,
      eventLocation: event.location ?? '',
      startsAt: event.startsAt,
      eventUrl,
    });

    res.json({ message: 'Correo enviado.' });
  } catch (error) {
    next(error);
  }
}

export async function listEventAttendees(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    const event = await Event.findById(id).select('_id status createdBy').lean();
    if (!event) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    const isCreator = !!req.auth?.userId && String(event.createdBy) === req.auth.userId;
    if (!['published', 'cancelled'].includes(event.status) && !isCreator && req.auth?.role !== 'admin') {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    const [hiddenIds, blockedByMeIds] = req.auth?.userId
      ? await Promise.all([getHiddenUserIdsForViewer(req.auth.userId), getBlockedByViewerIds(req.auth.userId)])
      : [new Set<string>(), new Set<string>()];
    const enrollments = await Enrollment.find({ event: event._id })
      .populate({ path: 'user', select: 'name avatarUrl', match: { deactivatedAt: null } })
      .sort({ createdAt: 1 })
      .lean();
    const attendees = enrollments.flatMap((enrollment) => {
      const user = enrollment.user as { _id?: unknown; name?: string; avatarUrl?: string } | null;
      if (!user) return [];
      const id = String(user._id);
      if (hiddenIds.has(id)) return [];
      return [{
        id,
        name: user.name ?? '',
        avatarUrl: user.avatarUrl ?? '',
        status: enrollment.status === 'cancelled' ? 'cancelled' : 'active',
        isOrganizer: id === String(event.createdBy),
        isBlockedByMe: blockedByMeIds.has(id),
      }];
    });
    res.json(attendees);
  } catch (error) {
    next(error);
  }
}

export async function createCommunityEvent(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const input = req.body as Record<string, unknown>;
    if (!isValidEventInput(input, ['event']) || !areValidInterests(input)) {
      res.status(400).json({ message: 'Para crear un evento, selecciona tu grupo y comprueba los datos. Los viajes y excursiones solo los organiza Plandeando.' });
      return;
    }

    const group = await Group.findOne({ _id: input['groupId'], createdBy: req.auth?.userId, status: 'active' });
    if (!group) {
      res.status(403).json({ message: 'Solo puedes crear eventos dentro de un grupo activo que hayas creado.' });
      return;
    }

    const event = await Event.create({
      ...eventFields(input),
      simulatedCreationFee: await simulatedCreationFee(input, req.auth!.userId),
      status: 'pending',
      createdBy: req.auth?.userId
    });
    await Enrollment.create({
      event: event._id,
      user: req.auth?.userId,
      status: 'active'
    });
    await Event.updateOne({ _id: event._id }, { $set: { enrolledCount: 1 } });
    event.enrolledCount = 1;
    res.status(201).json(event);
  } catch (error) {
    next(error);
  }
}

export async function updateCommunityEvent(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    const currentEvent = await Event.findById(id);
    if (!currentEvent) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    if (String(currentEvent.createdBy) !== req.auth?.userId && req.auth?.role !== 'admin') {
      res.status(403).json({ message: 'Solo quien creó el evento puede editarlo.' });
      return;
    }

    const input = req.body as Record<string, unknown>;
    if (!isValidEventInput(input, ['event']) || !areValidInterests(input)) {
      res.status(400).json({ message: 'Revisa los datos del evento antes de guardar los cambios.' });
      return;
    }
    const group = await Group.findOne({ _id: input['groupId'], createdBy: req.auth?.userId, status: 'active' });
    if (!group && req.auth?.role !== 'admin') {
      res.status(403).json({ message: 'Selecciona uno de tus grupos activos para publicar el evento.' });
      return;
    }

    const updatedFields = eventFields(input);
    if (updatedFields.capacity < currentEvent.enrolledCount) {
      res.status(400).json({ message: 'El aforo no puede ser inferior al número de plazas reservadas.' });
      return;
    }
    const filter = req.auth?.role === 'admin'
      ? { _id: currentEvent._id }
      : { _id: currentEvent._id, createdBy: req.auth?.userId };
    const updatedEvent = await Event.findOneAndUpdate(filter, updatedFields, {
      new: true,
      runValidators: true
    });
    if (!updatedEvent) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    res.json(updatedEvent);
  } catch (error) {
    next(error);
  }
}

export async function deleteCommunityEvent(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    const filter = req.auth?.role === 'admin'
      ? { _id: id }
      : { _id: id, createdBy: req.auth?.userId };
    const event = await Event.findOne(filter).select('_id title createdBy');
    if (!event) {
      res.status(404).json({ message: 'No se encontró el evento o no tienes permiso para eliminarlo.' });
      return;
    }

    const senderId = req.auth?.userId ?? String(event.createdBy);
    try {
      await notifyAttendeesAboutEvent(String(event._id), senderId, event.title, 'event-deleted');
    } catch {
      // La notificación no debe impedir la eliminación del evento.
    }
    await Event.deleteOne({ _id: event._id });
    await Promise.all([
      Enrollment.deleteMany({ event: event._id }),
      EventReview.deleteMany({ event: event._id }),
    ]);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function cancelCommunityEvent(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    const filter = req.auth?.role === 'admin'
      ? { _id: id }
      : { _id: id, createdBy: req.auth?.userId };
    const existing = await Event.findOne(filter).select('status title createdBy');
    if (!existing) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    if (existing.status === 'cancelled') {
      res.json(existing);
      return;
    }
    const cancelled = await Event.findOneAndUpdate(
      filter,
      { $set: { status: 'cancelled' } },
      { new: true, runValidators: true }
    );
    const senderId = req.auth?.userId ?? String(existing.createdBy);
    try {
      await notifyAttendeesAboutEvent(String(existing._id), senderId, existing.title, 'event-cancelled');
    } catch {
      // La notificación no debe impedir la cancelación del evento.
    }
    res.json(cancelled);
  } catch (error) {
    next(error);
  }
}

async function notifyBlockedUsersAboutEnrollment(eventId: mongoose.Types.ObjectId, eventTitle: string, enrolleeId: string): Promise<void> {
  const enrollee = await User.findById(enrolleeId).select('name').lean();
  const enrolleeName = enrollee?.name?.trim() || 'Alguien';
  const blocks = await UserBlock.find({ blocked: enrolleeId }).select('blocker').lean();
  if (!blocks.length) return;
  const blockerIds = blocks.map((b) => b.blocker);
  const enrolledBlockers = await Enrollment.find({
    event: eventId,
    user: { $in: blockerIds },
    status: { $ne: 'cancelled' },
  })
    .select('user')
    .lean();
  if (!enrolledBlockers.length) return;

  for (const enrollment of enrolledBlockers) {
    const recipientId = enrollment.user as mongoose.Types.ObjectId;
    const pairKey = [String(recipientId), enrolleeId].sort().join(':');
    let conversation = await ChatConversation.findOne({ pairKey });
    if (!conversation) {
      try {
        conversation = await ChatConversation.create({ pairKey, participants: [recipientId, enrolleeId] });
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: number }).code === 11000) {
          conversation = await ChatConversation.findOne({ pairKey });
        } else {
          throw error;
        }
      }
    }
    if (!conversation) continue;
    const content = `${enrolleeName} se ha apuntado al evento «${eventTitle}», al que tú también estás apuntado/a.`;
    const message = await ChatMessage.create({
      conversation: conversation._id,
      sender: enrolleeId,
      recipient: recipientId,
      content,
      kind: 'block-notice',
    });
    conversation.lastMessage = message._id;
    conversation.lastMessageAt = message.createdAt;
    await conversation.save();
  }
}


export async function listPendingReviews(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }
    const now = new Date();
    const enrollments = await Enrollment.find({ user: userId, status: { $ne: 'cancelled' } })
      .populate({
        path: 'event',
        match: pendingReviewEvents(now),
        select: 'title imageUrl group endsAt startsAt location',
        populate: { path: 'group', select: 'name' }
      })
      .lean();

    const events = enrollments.flatMap((enrollment) => {
      const event = enrollment.event as { _id?: unknown } | null;
      return event?._id ? [event as Record<string, unknown>] : [];
    });
    const eventIds = events.map((event) => event['_id']).filter(Boolean);
    const reviewed = eventIds.length
      ? await EventReview.find({ user: userId as any, event: { $in: eventIds as any } }).distinct('event')
      : [];
    const reviewedSet = new Set(reviewed.map(String));

    res.json(
      events
        .filter((event) => !reviewedSet.has(String(event['_id'])))
        .sort((a, b) => new Date(String(b['endsAt'] ?? 0)).getTime() - new Date(String(a['endsAt'] ?? 0)).getTime())
    );
  } catch (error) {
    next(error);
  }
}
export async function enroll(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    const event = await Event.findOne({
      _id: req.params['id'],
      status: 'published',
      startsAt: { $gt: new Date() }
    });
    if (!event) {
      res.status(404).json({ message: 'Este plan ya no está disponible.' });
      return;
    }
    const alreadyEnrolled = await Enrollment.exists({
      event: event._id,
      user: req.auth?.userId,
      status: { $ne: 'cancelled' }
    });
    if (alreadyEnrolled) {
      res.status(409).json({ message: 'Ya tienes una plaza en este plan.' });
      return;
    }
    const reserved = await Event.findOneAndUpdate(
      { _id: event.id, status: 'published', $expr: { $lt: ['$enrolledCount', '$capacity'] } },
      { $inc: { enrolledCount: 1 } },
      { new: true }
    );
    if (!reserved) {
      res.status(409).json({ message: 'No quedan plazas para este plan.' });
      return;
    }
    try {
      // Si la persona se había desapuntado, se reactiva su reserva anterior.
      await Enrollment.findOneAndUpdate(
        { event: event.id, user: req.auth?.userId, status: 'cancelled' },
        { $set: { status: 'active' } },
        { upsert: true, new: true, runValidators: true }
      );
      if (req.body['joinGroup'] === true) {
        const group = await Group.findById(event.group).select('status');
        if (group && group.status !== 'cancelled') {
          await GroupMembership.updateOne(
            { group: event.group, user: req.auth?.userId },
            { $setOnInsert: { group: event.group, user: req.auth?.userId } },
            { upsert: true }
          );
        }
      }
    } catch (error) {
      await Event.updateOne({ _id: event.id }, { $inc: { enrolledCount: -1 } });
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        res.status(409).json({ message: 'Ya tienes una plaza en este plan.' });
        return;
      }
      throw error;
    }
    await notifyFollowers(req.auth!.userId, 'event', String(event._id), event.title);
    try {
      await notifyBlockedUsersAboutEnrollment(event._id as mongoose.Types.ObjectId, event.title, req.auth!.userId);
    } catch {
      // La notificación no debe impedir la reserva.
    }
    res.status(201).json({
      message: req.body['joinGroup'] === true
        ? '¡Plaza reservada! Ya formas parte del grupo.'
        : '¡Plaza reservada! Te esperamos.',
      joinedGroup: req.body['joinGroup'] === true
    });
  } catch (error) {
    next(error);
  }
}

export async function unenroll(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }

    const event = await Event.findOne({
      _id: id,
      status: 'published',
      startsAt: { $gt: new Date() }
    }).select('_id');
    if (!event) {
      res.status(404).json({ message: 'Este evento ya no está disponible para modificar la asistencia.' });
      return;
    }

    const enrollment = await Enrollment.findOneAndUpdate(
      { event: event._id, user: req.auth?.userId, status: { $ne: 'cancelled' } },
      { $set: { status: 'cancelled' } },
      { new: true }
    );
    if (!enrollment) {
      res.status(404).json({ message: 'No tienes una plaza reservada en este evento.' });
      return;
    }

    const countUpdate = await Event.updateOne(
      { _id: event._id, enrolledCount: { $gt: 0 } },
      { $inc: { enrolledCount: -1 } }
    );
    if (countUpdate.modifiedCount === 0) {
      await Enrollment.updateOne({ _id: enrollment._id }, { $set: { status: 'active' } });
      res.status(409).json({ message: 'No se pudo actualizar el aforo. Tu reserva se ha mantenido.' });
      return;
    }

    res.json({ message: 'Ya no tienes una plaza reservada en este evento.' });
  } catch (error) {
    next(error);
  }
}
