import { preferences } from '../services/notification-preferences.js';
import { activeEnrollment, attendanceFields } from '../services/participation-metrics.js';
import { silent } from '../services/notification-time.js';
import { reunionOptions } from '../services/reunions.js';
import { creationOptions } from '../services/coorganizers.js';
import { EventChatMessage } from '../models/event-chat-message.model.js';
import { eventAccess } from '../services/coorganizers.js';
import { isBlockedBetween } from '../services/user-blocks.js';
import { withPlan, reservePlace, SeatConflict, updatePlan } from '../services/plan-availability.js';
import { activateEventSeat, notifyEventEnrollment } from '../services/event-enrollment.js';
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { Event } from '../models/event.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Waitlist } from '../models/waitlist.model.js';
import { EventReview } from '../models/event-review.model.js';
import { markScheduleChange } from '../services/event-schedule.js';
import { pendingReviewEvents } from '../services/review-reminders.js';
import { Group } from '../models/group.model.js';
import { simulatedCreationFee } from '../services/event-payment.js';
import { areValidEnrollmentQuestions, areValidInterests, eventFields, isRegistrationOpen, isValidEventInput, isValidRegistrationWindow, validateEnrollmentAnswers } from '../services/event-input.js';
import { isShareEmailConfigured, sendEventShareEmail } from '../services/event-share-email.js';
import { parseRecurrenceRule, previewRecurrenceDates } from '../services/event-recurrence.js';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { getBlockedByViewerIds, getHiddenUserIdsForViewer } from '../services/user-blocks.js';
import { normalizeText, tokenizeQuery } from '../services/text-search.js';
import { User } from '../models/user.model.js';
import { notifyAttendeesAboutEvent } from '../services/account-lifecycle.js';

async function waitingEvents(user: string | undefined) {
  if (!user) return new Set<string>();
  const keys = await Waitlist.distinct('_id', {
    _id: /^events:/,
    entries: { $elemMatch: { user, $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] } },
  });
  return new Set(keys);
}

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
    const [waiting, counts, enrolledEventIds, hiddenCounts] = await Promise.all([
      waitingEvents(req.auth?.userId),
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
    const q = typeof req.query['q'] === 'string' ? req.query['q'] : '';
    const tokens = tokenizeQuery(q);
    const items = events.map((event) => ({
      ...event,
      enrolledCount: Math.max(0, (countByEvent.get(String(event['_id'])) ?? 0) - (hiddenByEvent.get(String(event['_id'])) ?? 0)),
      isWaitlisted: event.status === 'published' && event.startsAt > new Date() &&
        !enrolledEventSet.has(String(event._id)) && waiting.has('events:' + event._id),
      isEnrolled: enrolledEventSet.has(String(event['_id']))
    }));
    const filtered = tokens.length
      ? items.filter((event) => {
          const group = event.group as { name?: string; city?: string; description?: string } | null;
          const haystack = normalizeText([
            event.title,
            event.description,
            event.location,
            event.meetingPoint?.name,
            event.meetingPoint?.address,
            group?.name,
            group?.city,
            ...(event.interests ?? []),
          ].join(' '));
          return tokens.every((token) => haystack.includes(token));
        })
      : items;
    res.json(filtered);
  } catch (error) {
    next(error);
  }
}

export async function listMine(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const [created, enrollments] = await Promise.all([
      Event.find({ createdBy: req.auth?.userId, status: { $ne: 'archived' } }).populate('group', 'name city status').sort({ createdAt: -1 }).lean(),
      Enrollment.find({ user: req.auth?.userId, status: { $ne: 'cancelled' } }).select('+checkedIn').populate({ path: 'event', match: { status: { $ne: 'archived' } }, populate: { path: 'group', select: 'name city status' } }).sort({ createdAt: -1 }).lean()
    ]);
    const enrolled = enrollments.flatMap((enrollment) => {
      const event = enrollment.event as { _id?: unknown; enrolledCount?: number } | null;
      return event ? [{ ...event, isEnrolled: true, checkedIn: enrollment.checkedIn === true }] : [];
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
    const ids = created.filter(event => event.status === 'published').map(event => event._id);
    const totals = ids.length ? await Enrollment.aggregate<{
      _id: mongoose.Types.ObjectId; present: number; absent: number; total: number;
    }>([
      { $match: { event: { $in: ids }, ...activeEnrollment,
        user: { $nin: hiddenArray.map(id => new mongoose.Types.ObjectId(id)) } } },
      { $group: { _id: '$event', total: { $sum: 1 },
        present: { $sum: { $cond: ['$' + attendanceFields.present, 1, 0] } },
        absent: { $sum: { $cond: ['$' + attendanceFields.absent, 1, 0] } },
      } },
    ]) : [];
    const stats = new Map(totals.map(({ _id, ...counts }) => [String(_id), counts]));
    res.json({
      created: created.map(event => ({
        ...adjust(event),
        attendance: event.status === 'published'
          ? stats.get(String(event._id)) ?? { total: 0, present: 0, absent: 0 } : undefined,
      })),
      enrolled: enrolled.map(adjust),
    });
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
    const [waiting, counts, hiddenCounts, registrations] = await Promise.all([
      waitingEvents(req.auth?.userId),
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
      Enrollment.find({ user: userId, event: { $in: eventIds }, status: { $ne: 'cancelled' } }).select('event checkedIn').lean(),
    ]);
    const countByEvent = new Map(counts.map((entry) => [String(entry._id), entry.count as number]));
    const hiddenByEvent = new Map(
      (hiddenCounts as Array<{ _id: unknown; count: number }>).map((entry) => [String(entry._id), entry.count]),
    );
    const enrolledEventSet = new Map(registrations.map(row => [String(row.event), row.checkedIn]));
    res.json(events.map((event) => ({
      ...event,
      checkedIn: enrolledEventSet.get(String(event._id)) === true,
      enrolledCount: Math.max(0, (countByEvent.get(String(event._id)) ?? 0) - (hiddenByEvent.get(String(event._id)) ?? 0)),
      isWaitlisted: event.status === 'published' && event.startsAt > new Date() &&
        !enrolledEventSet.has(String(event._id)) && waiting.has('events:' + event._id),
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
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }

    const event = await Event.findOne({
      _id: id,
      type: 'event',
      status: { $in: ['published', 'cancelled'] },
    }).select('_id').lean();
    if (!event) {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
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
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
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
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }
    const event = await Event.findById(id)
      .select('+coorganizers +reunionOf')
      .populate('group', 'name city imageUrl status')
      .populate('createdBy', 'name avatarUrl')
      .lean();
    if (!event) {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }
    if (event.status === 'archived' && req.auth?.role !== 'admin') {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }
    const creator = event.createdBy as { _id?: unknown } | null;
    const isCreator = !!req.auth?.userId && String(creator?._id) === req.auth.userId;
    if (!['published', 'cancelled'].includes(event.status) && !isCreator && req.auth?.role !== 'admin') {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }
    const hiddenIds = req.auth?.userId ? await getHiddenUserIdsForViewer(req.auth.userId) : new Set<string>();
    const hiddenArray = [...hiddenIds];
    const visibleFilter: Record<string, unknown> = { event: event._id, status: { $ne: 'cancelled' } };
    if (hiddenArray.length) {
      visibleFilter['user'] = { $nin: hiddenArray.map((id) => new mongoose.Types.ObjectId(id)) };
    }
    const { coorganizers, reunionOf, ...details } = event;
    const accepted = (coorganizers ?? []).filter(entry => entry.accepted && !hiddenIds.has(String(entry.user)));
    const [enrollment, enrolledCount, coorganizerProfiles] = await Promise.all([
      req.auth?.userId
        ? Enrollment.findOne({ event: event._id, user: req.auth.userId, status: { $ne: 'cancelled' } }).select('checkedIn').lean()
        : null,
      Enrollment.countDocuments(visibleFilter),
      accepted.length ? User.find({
        _id: { $in: accepted.map(entry => entry.user) }, deactivatedAt: null,
      }).select('name avatarUrl').lean() : [],
    ]);
    const draftTeam = isCreator && event.status === 'draft' ? coorganizers ?? [] : [];
    const invitations = [];
    if (draftTeam.length) {
      const blocked = await getBlockedByViewerIds(req.auth!.userId);
      const candidates = await User.find({
        _id: { $in: draftTeam.map(entry => entry.user), $nin: [...hiddenIds, ...blocked] },
        deactivatedAt: null,
      }).select('name').lean();
      const names = new Map(candidates.map(user => [String(user._id), user.name]));
      for (const entry of draftTeam) {
        const name = names.get(String(entry.user));
        if (name) invitations.push({ id: entry.user, name, attendees: entry.attendees, announcements: entry.announcements });
      }
    }
    res.json({
      ...details,
      ...(isCreator && event.status === 'draft' && { invitations, reunionOf }),
      coorganizerProfiles,
      enrolledCount,
      isCreator,
      checkedIn: enrollment?.checkedIn === true,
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
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }

    const email = typeof req.body['email'] === 'string' ? req.body['email'].trim().toLowerCase() : '';
    if (!SHARE_EMAIL_PATTERN.test(email) || email.length > 160) {
      res.status(400).json({ message: 'Escribe una direcciÃ³n de correo vÃ¡lida.' });
      return;
    }

    const event = await Event.findById(id).select('title location startsAt status').lean();
    if (!event || !['published', 'cancelled'].includes(event.status ?? '')) {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }

    if (!isShareEmailConfigured()) {
      res.status(503).json({ message: 'El envÃ­o por correo no estÃ¡ disponible ahora mismo. Copia el enlace para compartirlo.' });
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
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }

    const event = await Event.findById(id).select('_id status createdBy startsAt +coorganizers').lean();
    if (!event) {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }
    const isCreator = !!req.auth?.userId && String(event.createdBy) === req.auth.userId;
    if (!['published', 'cancelled'].includes(event.status) && !isCreator && req.auth?.role !== 'admin') {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }

    const [hiddenIds, blockedByMeIds] = req.auth?.userId
      ? await Promise.all([getHiddenUserIdsForViewer(req.auth.userId), getBlockedByViewerIds(req.auth.userId)])
      : [new Set<string>(), new Set<string>()];
    const profile = { select: 'name avatarUrl', match: { deactivatedAt: null } };
    const [enrollments, list] = await Promise.all([
      Enrollment.find({ event: event._id })
        .populate({ path: 'user', ...profile }).sort({ createdAt: 1 }).lean(),
      event.status === 'published' && event.startsAt > new Date()
        ? Waitlist.findById('events:' + event._id).select('entries')
            .populate({ path: 'entries.user', ...profile }).lean()
        : null,
    ]);
    const now = new Date();
    const waiting = (list?.entries ?? [])
      .filter(entry => !entry.expiresAt || entry.expiresAt > now)
      .map(entry => ({ user: entry.user, status: 'waiting' }));
    const team = new Set(event.coorganizers?.filter(entry => entry.accepted).map(entry => String(entry.user)));
    const confirmed = new Set<string>();
    const attendees = [...enrollments, ...waiting].flatMap(row => {
      const user = row.user as { _id?: unknown; name?: string; avatarUrl?: string } | null;
      if (!user) return [];
      const id = String(user._id);
      if (hiddenIds.has(id)) return [];
      const status = row.status ?? 'active';
      if (status === 'active') confirmed.add(id);
      if (status === 'waiting' && confirmed.has(id)) return [];
      return [{
        id,
        name: user.name ?? '',
        avatarUrl: user.avatarUrl ?? '',
        status,
        isOrganizer: id === String(event.createdBy),
        ...(status === 'active' && team.has(id) && { isCoorganizer: true }),
        isBlockedByMe: blockedByMeIds.has(id),
      }];
    });
    // Un permiso antiguo puede seguir vigente sin plaza (aforo completo o evento pasado).
    const missing = [...team].filter(id => !confirmed.has(id) && !hiddenIds.has(id));
    if (missing.length) {
      const profiles = await User.find({ _id: { $in: missing }, deactivatedAt: null })
        .select('name avatarUrl').lean();
      for (const person of profiles) {
        const id = String(person._id);
        attendees.push({
          id, name: person.name, avatarUrl: person.avatarUrl ?? '', status: 'unseated',
          isOrganizer: false, isCoorganizer: true, isBlockedByMe: blockedByMeIds.has(id),
        });
      }
    }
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

    const saveAsDraft = input['status'] === 'draft';
    const options = await creationOptions(input, req.auth!.userId);
    if (!options) {
      res.status(400).json({ message: 'Revisa el chat, los coorganizadores y sus permisos.' });
      return;
    }
    const reunion = await reunionOptions(input['reunionOf'], req.auth!.userId, req.auth!.role === 'admin');
    if (!reunion) {
      res.status(403).json({ message: 'No puedes proponer una quedada desde ese evento.' });
      return;
    }
    const event = await Event.create({
      ...reunion,
      ...eventFields(input),
      ...options,
      simulatedCreationFee: await simulatedCreationFee(input, req.auth!.userId),
      status: saveAsDraft ? 'draft' : 'pending',
      createdBy: req.auth?.userId
    });
    if (!saveAsDraft) {
      await Enrollment.create({
        event: event._id,
        user: req.auth?.userId,
        status: 'active'
      });
      await Event.updateOne({ _id: event._id }, { $set: { enrolledCount: 1 } });
      event.enrolledCount = 1;
    }
    res.status(201).json(event.toObject({ useProjection: true }));
  } catch (error) {
    next(error);
  }
}

export async function updateCommunityEvent(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }

    const currentEvent = await Event.findById(id);
    if (!currentEvent) {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }
    if (String(currentEvent.createdBy) !== req.auth?.userId && req.auth?.role !== 'admin') {
      res.status(403).json({ message: 'Solo quien creÃ³ el evento puede editarlo.' });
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
      res.status(400).json({ message: 'El aforo no puede ser inferior al nÃºmero de plazas reservadas.' });
      return;
    }
    const wantsDraft = input['status'] === 'draft';
    const publishDraft = currentEvent.status === 'draft' && input['status'] === 'pending';
    if (currentEvent.status === 'draft') {
      if (String(currentEvent.createdBy) === req.auth!.userId) {
        const options = await creationOptions(input, req.auth!.userId);
        if (!options) {
          res.status(400).json({ message: 'Revisa el chat, los coorganizadores y sus permisos.' });
          return;
        }
        Object.assign(updatedFields, options);
      }
      (updatedFields as Record<string, unknown>)['status'] = publishDraft ? 'pending' : 'draft';
    } else if (wantsDraft) {
      res.status(400).json({ message: 'Este evento ya no es un borrador.' });
      return;
    }

    const filter = req.auth?.role === 'admin'
      ? { _id: currentEvent._id }
      : { _id: currentEvent._id, createdBy: req.auth?.userId };
    markScheduleChange(currentEvent, updatedFields);
    const updatedEvent = await updatePlan('events', String(currentEvent._id), updatedFields.capacity,
      () => Event.findOneAndUpdate({ ...filter, status: currentEvent.status }, updatedFields, { new: true, runValidators: true }).exec());
    if (!updatedEvent) {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }

    if (publishDraft) {
      const existingEnrollment = await Enrollment.exists({ event: updatedEvent._id, user: req.auth?.userId, status: { $ne: 'cancelled' } });
      if (!existingEnrollment) {
        await Enrollment.create({ event: updatedEvent._id, user: req.auth?.userId, status: 'active' });
        await Event.updateOne({ _id: updatedEvent._id }, { $inc: { enrolledCount: 1 } });
        updatedEvent.enrolledCount = (updatedEvent.enrolledCount ?? 0) + 1;
      }
    }

    res.json(updatedEvent);
  } catch (error) {
    if (error instanceof SeatConflict) {
      res.status(409).json({ message: error.message });
      return;
    }
    next(error);
  }
}

export async function deleteCommunityEvent(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }

    const filter = req.auth?.role === 'admin'
      ? { _id: id }
      : { _id: id, createdBy: req.auth?.userId };
    const event = await Event.findOne(filter).select('_id title createdBy');
    if (!event) {
      res.status(404).json({ message: 'No se encontrÃ³ el evento o no tienes permiso para eliminarlo.' });
      return;
    }

    const senderId = req.auth?.userId ?? String(event.createdBy);
    try {
      await notifyAttendeesAboutEvent(String(event._id), senderId, event.title, 'event-deleted');
    } catch {
      // La notificaciÃ³n no debe impedir la eliminaciÃ³n del evento.
    }
    await Event.deleteOne({ _id: event._id });
    await Promise.all([
      EventChatMessage.deleteMany({ event: event._id }),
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
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }

    const filter = req.auth?.role === 'admin'
      ? { _id: id }
      : { _id: id, createdBy: req.auth?.userId };
    const existing = await Event.findOne(filter).select('status title createdBy');
    if (!existing) {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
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
      // La notificaciÃ³n no debe impedir la cancelaciÃ³n del evento.
    }
    res.json(cancelled);
  } catch (error) {
    next(error);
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
    const account = await User.findOne({ _id: userId, deactivatedAt: null }).select('timezone notifications').lean();
    const { settings, zone } = preferences(account);
    if (!account || !settings.remindersBell || silent(settings, zone, now)) return void res.json([]);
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
function canManageEvent(event: { createdBy: unknown }, req: AuthenticatedRequest) {
  return String(event.createdBy) === req.auth?.userId || req.auth?.role === 'admin';
}

export async function previewEventRecurrence(req: AuthenticatedRequest, res: Response): Promise<void> {
  const rule = parseRecurrenceRule((req.body as Record<string, unknown>)?.['recurrence']);
  if (rule === undefined || rule === null) {
    res.status(400).json({ message: 'Indica una regla de recurrencia vÃ¡lida (semanal o mensual, 2-12 ocurrencias).' });
    return;
  }
  const startsAt = new Date(String((req.body as Record<string, unknown>)?.['startsAt'] ?? ''));
  if (Number.isNaN(startsAt.getTime())) {
    res.status(400).json({ message: 'Indica una fecha de inicio vÃ¡lida.' });
    return;
  }
  const dates = previewRecurrenceDates(startsAt, rule);
  res.json({ rule, dates: dates.map((date) => date.toISOString()) });
}

export async function duplicateCommunityEvent(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) { res.status(404).json({ message: 'No se encontrÃ³ el evento.' }); return; }
    const source = await Event.findById(id).lean();
    if (!source) { res.status(404).json({ message: 'No se encontrÃ³ el evento.' }); return; }
    if (!canManageEvent(source, req)) { res.status(403).json({ message: 'Solo quien creÃ³ el evento puede duplicarlo.' }); return; }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const startsAt = body['startsAt'] ? new Date(String(body['startsAt'])) : new Date(source.startsAt);
    if (Number.isNaN(startsAt.getTime())) { res.status(400).json({ message: 'Indica una fecha de inicio vÃ¡lida.' }); return; }
    const duration = new Date(source.endsAt).getTime() - new Date(source.startsAt).getTime();
    const endsAt = body['endsAt'] ? new Date(String(body['endsAt'])) : new Date(startsAt.getTime() + Math.max(duration, 3600000));
    if (Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) { res.status(400).json({ message: 'La fecha de fin debe ser posterior al inicio.' }); return; }

    const sourceOpensAt = source.registrationOpensAt ? new Date(source.registrationOpensAt) : null;
    const sourceClosesAt = source.registrationClosesAt ? new Date(source.registrationClosesAt) : null;
    if ((sourceOpensAt && sourceClosesAt && sourceOpensAt > sourceClosesAt) ||
        (sourceOpensAt && sourceOpensAt > startsAt) ||
        (sourceClosesAt && sourceClosesAt > startsAt)) {
      res.status(400).json({ message: 'Revisa la ventana de inscripciÃ³n respecto a la nueva fecha de inicio.' });
      return;
    }
    const duplicated = await Event.create({
      title: source.title, description: source.description, type: source.type, location: source.location,
      meetingPoint: source.meetingPoint, interests: source.interests ?? [], ageRange: source.ageRange ?? null,
      timeOfDay: source.timeOfDay ?? 'afternoon', startsAt, endsAt, price: source.price ?? 0, capacity: source.capacity,
      registrationOpensAt: source.registrationOpensAt ?? null,
      registrationClosesAt: source.registrationClosesAt ?? null,
      enrollmentQuestions: (source.enrollmentQuestions ?? []).map((q: any) => ({ label: q.label, required: !!q.required, type: 'text' })),
      chatEnabled: source.chatEnabled !== false, imageUrl: source.imageUrl ?? '', group: source.group,
      status: 'pending', createdBy: req.auth!.userId, enrolledCount: 0, seriesId: null, recurrence: null,
    });
    res.status(201).json(duplicated.toObject({ useProjection: true }));
  } catch (error) { next(error); }
}

export async function createEventSeries(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const input = req.body as Record<string, unknown>;
    const rule = parseRecurrenceRule(input['recurrence']);
    if (!rule) { res.status(400).json({ message: 'Indica una regla de recurrencia vÃ¡lida (semanal o mensual, 2-12 ocurrencias).' }); return; }
    if (!isValidEventInput(input, ['event']) || !areValidInterests(input)) { res.status(400).json({ message: 'Revisa los datos del evento antes de crear la serie.' }); return; }
    const group = await Group.findOne({ _id: input['groupId'], createdBy: req.auth?.userId, status: 'active' });
    if (!group) { res.status(403).json({ message: 'Solo puedes crear eventos dentro de un grupo activo que hayas creado.' }); return; }
    const saveAsDraft = input['status'] === 'draft';
    const options = await creationOptions(input, req.auth!.userId);
    if (!options) { res.status(400).json({ message: 'Revisa el chat, los coorganizadores y sus permisos.' }); return; }
    const reunion = await reunionOptions(input['reunionOf'], req.auth!.userId, req.auth!.role === 'admin');
    if (!reunion) { res.status(403).json({ message: 'No puedes proponer una quedada desde ese evento.' }); return; }
    const fields = eventFields(input);
    const startsAt = fields['startsAt'] as Date;
    const endsAt = fields['endsAt'] as Date;
    const duration = endsAt.getTime() - startsAt.getTime();
    const dates = previewRecurrenceDates(startsAt, rule);
    const seriesId = new mongoose.Types.ObjectId();
    const docs = dates.map((date) => ({
      ...reunion, ...fields, startsAt: date, endsAt: new Date(date.getTime() + duration), ...options,
      simulatedCreationFee: 0, status: saveAsDraft ? 'draft' : 'pending', createdBy: req.auth?.userId,
      enrolledCount: 0, seriesId, recurrence: rule,
    }));
    const created = await Event.insertMany(docs);
    if (!saveAsDraft) {
      await Enrollment.insertMany(created.map((event) => ({ event: event._id, user: req.auth?.userId, status: 'active' })));
      await Event.updateMany({ _id: { $in: created.map((event) => event._id) } }, { $set: { enrolledCount: 1 } });
    }
    res.status(201).json({ seriesId: String(seriesId), items: created.map((event) => ({ _id: String(event._id), startsAt: event.startsAt, endsAt: event.endsAt, status: event.status })) });
  } catch (error) { next(error); }
}

export async function cancelEventOccurrence(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) { res.status(404).json({ message: 'No se encontrÃ³ el evento.' }); return; }
    const scope = (req.body as any)?.scope === 'future' ? 'future' : 'single';
    const filter = req.auth?.role === 'admin' ? { _id: id } : { _id: id, createdBy: req.auth?.userId };
    const existing = await Event.findOne(filter).select('status title createdBy startsAt seriesId');
    if (!existing) { res.status(404).json({ message: 'No se encontrÃ³ el evento.' }); return; }
    const targetFilter: Record<string, unknown> = scope === 'future' && existing.seriesId
      ? { seriesId: existing.seriesId, createdBy: existing.createdBy, status: { $ne: 'cancelled' as const }, startsAt: { $gte: existing.startsAt } }
      : { _id: existing._id, status: { $ne: 'cancelled' as const } };
    const toCancel = await Event.find(targetFilter as any).select('_id title createdBy').lean();
    if (!toCancel.length) { res.json({ cancelledCount: 0, event: existing }); return; }
    await Event.updateMany({ _id: { $in: toCancel.map((e) => e._id) } }, { $set: { status: 'cancelled' } });
    const senderId = req.auth?.userId ?? String(existing.createdBy);
    for (const event of toCancel) { try { await notifyAttendeesAboutEvent(String(event._id), senderId, String((event as any).title ?? ''), 'event-cancelled'); } catch { /* ignore */ } }
    const cancelled = await Event.findById(existing._id);
    res.json({ cancelledCount: toCancel.length, event: cancelled });
  } catch (error) { next(error); }
}

export async function updateEventSeries(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) { res.status(404).json({ message: 'No se encontrÃ³ el evento.' }); return; }
    const scope = (req.body as any)?.scope === 'future' ? 'future' : 'single';
    const currentEvent = await Event.findById(id);
    if (!currentEvent) { res.status(404).json({ message: 'No se encontrÃ³ el evento.' }); return; }
    if (!canManageEvent(currentEvent, req)) { res.status(403).json({ message: 'Solo quien creÃ³ el evento puede editarlo.' }); return; }
    const input = req.body as Record<string, unknown>;
    if (!isValidEventInput(input, ['event']) || !areValidInterests(input)) { res.status(400).json({ message: 'Revisa los datos del evento antes de guardar los cambios.' }); return; }
    const updatedFields = eventFields(input) as Record<string, unknown>;
    const newStartsAt = updatedFields['startsAt'] as Date;
    const newEndsAt = updatedFields['endsAt'] as Date;
    const deltaMs = newStartsAt.getTime() - new Date(currentEvent.startsAt).getTime();
    const durationMs = newEndsAt.getTime() - newStartsAt.getTime();
    const targets = scope === 'future' && currentEvent.seriesId
      ? await Event.find({ seriesId: currentEvent.seriesId, createdBy: currentEvent.createdBy, startsAt: { $gte: currentEvent.startsAt }, status: { $ne: 'archived' as const } } as any).sort({ startsAt: 1 })
      : [currentEvent];
    for (const target of targets) {
      if ((updatedFields['capacity'] as number) < ((target as any).enrolledCount ?? 0)) { res.status(400).json({ message: 'El aforo no puede ser inferior al nÃºmero de plazas reservadas en una de las ocurrencias.' }); return; }
    }
    let updatedCount = 0;
    for (const target of targets) {
      const isAnchor = String((target as any)._id) === String(currentEvent._id);
      const targetStartsAt = isAnchor ? newStartsAt : new Date(new Date((target as any).startsAt).getTime() + deltaMs);
      const targetEndsAt = isAnchor ? newEndsAt : new Date(targetStartsAt.getTime() + durationMs);
      const perTarget = { ...updatedFields, startsAt: targetStartsAt, endsAt: targetEndsAt } as Record<string, unknown>;
      markScheduleChange(target, perTarget);
      const result = await updatePlan('events', String((target as any)._id), (perTarget['capacity'] as number), () => Event.findOneAndUpdate({ _id: (target as any)._id, status: (target as any).status } as any, perTarget as any, { new: true, runValidators: true }).exec());
      if (result) updatedCount++;
    }
    res.json({ updatedCount, scope, seriesId: currentEvent.seriesId ? String(currentEvent.seriesId) : null });
  } catch (error) { if (error instanceof SeatConflict) { res.status(409).json({ message: error.message }); return; } next(error); }
}

export async function enroll(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontrÃ³ el plan.' });
      return;
    }
    const event = await Event.findOne({
      _id: req.params['id'],
      status: 'published',
      startsAt: { $gt: new Date() }
    }).select('+enrollmentQuestions');
    if (!event) {
      res.status(404).json({ message: 'Este plan ya no estÃ¡ disponible.' });
      return;
    }
    if (!isRegistrationOpen(event as any)) {
      res.status(409).json({ message: 'La inscripciÃ³n no estÃ¡ abierta en este momento.' });
      return;
    }
    const parsedAnswers = validateEnrollmentAnswers((event as any).enrollmentQuestions ?? [], (req.body as any)?.answers);
    if ('error' in parsedAnswers) {
      res.status(400).json({ message: parsedAnswers.error });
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
    await reservePlace('events', String(event._id), req.auth!.userId, req.body?.offerId, async () => {
      await activateEventSeat(String(event._id), req.auth!.userId, req.body?.['joinGroup'] === true, undefined, parsedAnswers.answers);
    });
    await notifyEventEnrollment(String(event._id), event.title, req.auth!.userId);
    res.status(201).json({
      message: req.body?.['joinGroup'] === true
        ? 'Â¡Plaza reservada! Ya formas parte del grupo.'
        : 'Â¡Plaza reservada! Te esperamos.',
      joinedGroup: req.body?.['joinGroup'] === true
    });
  } catch (error) {
    if (error instanceof SeatConflict) {
      res.status(409).json({ message: error.message });
      return;
    }
    next(error);
  }
}

export async function unenroll(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontrÃ³ el evento.' });
      return;
    }

    const event = await Event.findOne({
      _id: id,
      status: 'published',
      startsAt: { $gt: new Date() }
    }).select('_id');
    if (!event) {
      res.status(404).json({ message: 'Este evento ya no estÃ¡ disponible para modificar la asistencia.' });
      return;
    }

    await withPlan('events', String(event._id), async state => {
      const actor = req.auth!.userId;
      const target = String(req.params['userId'] ?? actor).toLowerCase();
      const delegated = !!req.params['userId'];
      if (delegated) {
        const access = await eventAccess(String(event._id), actor);
        if (!access?.attendees || !mongoose.isObjectIdOrHexString(target) ||
            target === actor || target === String(access.event.createdBy) ||
            await isBlockedBetween(actor, target) ||
            !await User.exists({ _id: target, deactivatedAt: null })) {
          res.status(403).json({ message: 'No puedes dar de baja a esta persona.' });
          return;
        }
      }
      const enrollment = await Enrollment.findOneAndUpdate(
        { event: event._id, user: target, status: { $ne: 'cancelled' } },
        { $set: { status: 'cancelled' } },
        { new: true }
      );
      if (!enrollment) {
        res.status(404).json({ message: delegated ? 'Esta persona ya no tiene plaza.' : 'No tienes una plaza reservada en este evento.' });
        return;
      }

      const countUpdate = await Event.updateOne(
        { _id: event._id, enrolledCount: { $gt: 0 } },
        {
          $inc: { enrolledCount: -1 },
          $pull: { coorganizers: { user: target, accepted: true } },
        }
      );
      if (countUpdate.modifiedCount === 0) {
        await Enrollment.updateOne({ _id: enrollment._id }, { $set: { status: 'active' } });
        res.status(409).json({ message: 'No se pudo actualizar el aforo. Tu reserva se ha mantenido.' });
        return;
      }

      try {
        await state.refresh(undefined, 'promote');
      } catch {
        console.error('No se pudo procesar la lista tras la baja del asistente.');
      }
      res.json({ message: delegated ? 'Baja registrada.' : 'Ya no tienes una plaza reservada en este evento.' });
    });
  } catch (error) {
    next(error);
  }
}

