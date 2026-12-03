import type { NextFunction, Response } from 'express';
import mongoose from 'mongoose';
import { Event } from '../models/event.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Group } from '../models/group.model.js';
import { areValidInterests, eventFields, isValidEventInput } from '../services/event-input.js';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { GroupMembership } from '../models/group-membership.model.js';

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
    const [counts, enrolledEventIds] = await Promise.all([
      Enrollment.aggregate([
        { $match: { event: { $in: events.map((event) => event._id) }, status: { $ne: 'cancelled' } } },
        { $group: { _id: '$event', count: { $sum: 1 } } }
      ]),
      req.auth?.userId
        ? Enrollment.find({ user: req.auth.userId, event: { $in: events.map((event) => event._id) }, status: { $ne: 'cancelled' } }).distinct('event')
        : Promise.resolve([])
    ]);
    const countByEvent = new Map(counts.map((entry) => [String(entry['_id']), entry['count'] as number]));
    const enrolledEventSet = new Set(enrolledEventIds.map(String));
    res.json(events.map((event) => ({
      ...event,
      enrolledCount: countByEvent.get(String(event['_id'])) ?? 0,
      isEnrolled: enrolledEventSet.has(String(event['_id']))
    })));
  } catch (error) {
    next(error);
  }
}

export async function listMine(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const [created, enrollments] = await Promise.all([
      Event.find({ createdBy: req.auth?.userId }).populate('group', 'name city status').sort({ createdAt: -1 }).lean(),
      Enrollment.find({ user: req.auth?.userId, status: { $ne: 'cancelled' } }).populate({ path: 'event', populate: { path: 'group', select: 'name city status' } }).sort({ createdAt: -1 }).lean()
    ]);
    const enrolled = enrollments.flatMap((enrollment) => {
      const event = enrollment.event as { _id?: unknown } | null;
      return event ? [{ ...event, isEnrolled: true }] : [];
    });
    res.json({ created, enrolled });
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
    const creator = event.createdBy as { _id?: unknown } | null;
    const isCreator = !!req.auth?.userId && String(creator?._id) === req.auth.userId;
    if (!['published', 'cancelled'].includes(event.status) && !isCreator && req.auth?.role !== 'admin') {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    const [enrollment, enrolledCount] = await Promise.all([
      req.auth?.userId
        ? Enrollment.exists({ event: event._id, user: req.auth.userId, status: { $ne: 'cancelled' } })
        : null,
      Enrollment.countDocuments({ event: event._id, status: { $ne: 'cancelled' } })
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

    const enrollments = await Enrollment.find({ event: event._id })
      .populate({ path: 'user', select: 'name avatarUrl', match: { deactivatedAt: null } })
      .sort({ createdAt: 1 })
      .lean();
    const attendees = enrollments.flatMap((enrollment) => {
      const user = enrollment.user as { _id?: unknown; name?: string; avatarUrl?: string } | null;
      return user
        ? [{
            id: String(user._id),
            name: user.name ?? '',
            avatarUrl: user.avatarUrl ?? '',
            status: enrollment.status === 'cancelled' ? 'cancelled' : 'active',
            isOrganizer: String(user._id) === String(event.createdBy)
          }]
        : [];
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
    const event = await Event.findOneAndDelete(filter);
    if (!event) {
      res.status(404).json({ message: 'No se encontró el evento o no tienes permiso para eliminarlo.' });
      return;
    }
    await Enrollment.deleteMany({ event: event._id });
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
    const existing = await Event.findOne(filter).select('status');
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
    res.json(cancelled);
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
        { event: event.id, user: req.auth?.userId },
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
