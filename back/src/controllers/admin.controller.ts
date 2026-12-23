import { deleteGroupChats, removeChatMember } from '../services/group-chat-lifecycle.js';
import { reunionOptions, reunionRecipients } from '../services/reunions.js';
import { creationOptions } from '../services/coorganizers.js';
import { EventChatMessage } from '../models/event-chat-message.model.js';
import { accountTripWaitlists, refreshAccountTripWaitlists, releaseAccountSeats, SeatConflict, updatePlan } from '../services/plan-availability.js';
import { removeFollows } from '../services/follows.js';
import { Post, removeAccountPosts } from '../models/post.model.js';
import { pendingPayments } from './admin-payments.controller.js';
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unlink } from 'node:fs/promises';
import { markScheduleChange } from '../services/event-schedule.js';
import { Event } from '../models/event.model.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { TripInterest } from '../models/trip-interest.model.js';
import { SpontaneousPlan } from '../models/spontaneous-plan.model.js';
import { SpontaneousPlanEnrollment } from '../models/spontaneous-plan-enrollment.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { EventReview } from '../models/event-review.model.js';
import { Group } from '../models/group.model.js';
import { GroupInterest } from '../models/group-interest.model.js';
import { TripCategory } from '../models/trip-category.model.js';
import { TripSeason } from '../models/trip-season.model.js';
import { TripInsurancePlan } from '../models/trip-insurance.model.js';
import { simulatedCreationFee } from '../services/event-payment.js';
import { areValidInterests, eventFields, isValidEventInput } from '../services/event-input.js';
import {
  EVENT_DESCRIPTION_MAX,
  descriptionTextLength,
  isValidDescription,
  sanitizeDescription,
} from '../services/description.js';
import { parseTripInput } from '../services/trip-input.js';
import { cancelDeparture, duplicateDeparture, resolveSeries } from '../services/trip-departures.js';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { PlanSettings } from '../models/plan-settings.model.js';
import { UserReport } from '../models/user-report.model.js';
import { removeSupportData, SupportTicket } from '../models/support-ticket.model.js';
import { User } from '../models/user.model.js';
import { UserBlock } from '../models/user-block.model.js';
import { sendAdminMessage } from '../services/admin-message.js';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { GroupMembership } from '../models/group-membership.model.js';
import { notifyAttendeesAboutEvent, notifyOwnedEventAttendeesBeforeDeletion } from '../services/account-lifecycle.js';
import { sendUserNotificationEmailSafe } from '../services/user-notification-email.js';

export async function getPlanSettings(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const settings = await PlanSettings.findOneAndUpdate(
      { key: 'group-plans' },
      { $setOnInsert: { standardPrice: 2, standardFreeEvents: 3, proMonthlyPrice: 15, proSemiannualMonthlyPrice: 12, proAnnualMonthlyPrice: 10 } },
      { upsert: true, new: true }
    ).lean();
    res.json({
      standardPrice: settings?.standardPrice ?? 2,
      standardFreeEvents: settings?.standardFreeEvents ?? 3,
      proMonthlyPrice: settings?.proMonthlyPrice ?? 15,
      proSemiannualMonthlyPrice: settings?.proSemiannualMonthlyPrice ?? 12,
      proAnnualMonthlyPrice: settings?.proAnnualMonthlyPrice ?? 10,
    });
  } catch (error) {
    next(error);
  }
}

export async function updatePlanSettings(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const standardPrice = Number(req.body['standardPrice']);
    const standardFreeEvents = Number(req.body['standardFreeEvents']);
    const proMonthlyPrice = Number(req.body['proMonthlyPrice']);
    const proSemiannualMonthlyPrice = Number(req.body['proSemiannualMonthlyPrice']);
    const proAnnualMonthlyPrice = Number(req.body['proAnnualMonthlyPrice']);
    if (!Number.isFinite(standardPrice) || standardPrice < 0 ||
        !Number.isInteger(standardFreeEvents) || standardFreeEvents < 0 ||
        !Number.isFinite(proMonthlyPrice) || proMonthlyPrice < 0 ||
        !Number.isFinite(proSemiannualMonthlyPrice) || proSemiannualMonthlyPrice < 0 ||
        !Number.isFinite(proAnnualMonthlyPrice) || proAnnualMonthlyPrice < 0) {
      res.status(400).json({ message: 'Indica valores numéricos válidos para los planes.' });
      return;
    }
    const settings = await PlanSettings.findOneAndUpdate(
      { key: 'group-plans' },
      { standardPrice, standardFreeEvents, proMonthlyPrice, proSemiannualMonthlyPrice, proAnnualMonthlyPrice },
      { upsert: true, new: true, runValidators: true }
    ).lean();
    res.json(settings);
  } catch (error) {
    next(error);
  }
}

export async function listGroups(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const groups = await Group.find().sort({ name: 1 }).lean();
    res.json(groups);
  } catch (error) {
    next(error);
  }
}

export async function listGroupInterests(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const interests = await GroupInterest.find().sort({ name: 1 }).lean();
    res.json(interests);
  } catch (error) {
    next(error);
  }
}

export async function createGroupInterest(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const name = typeof req.body['name'] === 'string' ? req.body['name'].trim() : '';
    if (!name || name.length > 40) {
      res.status(400).json({ message: 'El interés debe tener entre 1 y 40 caracteres.' });
      return;
    }

    const key = name.toLocaleLowerCase('es');
    const existing = await GroupInterest.findOne({ key });
    if (existing) {
      res.status(409).json({ message: 'Ese interés ya está registrado.' });
      return;
    }

    const interest = await GroupInterest.create({ name, key });
    res.status(201).json(interest);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      res.status(409).json({ message: 'Ese interés ya está registrado.' });
      return;
    }
    next(error);
  }
}

export async function listTripCategories(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const categories = await TripCategory.find().sort({ name: 1 }).lean();
    res.json(categories);
  } catch (error) {
    next(error);
  }
}

export async function createTripCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const name = typeof req.body['name'] === 'string' ? req.body['name'].trim() : '';
    if (!name || name.length > 80) {
      res.status(400).json({ message: 'La categoría debe tener entre 1 y 80 caracteres.' });
      return;
    }

    const key = name.toLocaleLowerCase('es');
    const existing = await TripCategory.findOne({ key });
    if (existing) {
      res.status(409).json({ message: 'Esa categoría ya está registrada.' });
      return;
    }

    const category = await TripCategory.create({ name, key });
    res.status(201).json(category);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      res.status(409).json({ message: 'Esa categoría ya está registrada.' });
      return;
    }
    next(error);
  }
}

export async function updateTripCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontró la categoría.' });
      return;
    }
    const name = typeof req.body['name'] === 'string' ? req.body['name'].trim() : '';
    if (!name || name.length > 80) {
      res.status(400).json({ message: 'La categoría debe tener entre 1 y 80 caracteres.' });
      return;
    }

    const key = name.toLocaleLowerCase('es');
    const existing = await TripCategory.findOne({ key, _id: { $ne: req.params['id'] } });
    if (existing) {
      res.status(409).json({ message: 'Esa categoría ya está registrada.' });
      return;
    }

    const category = await TripCategory.findByIdAndUpdate(
      req.params['id'],
      { name, key },
      { new: true, runValidators: true },
    );
    if (!category) {
      res.status(404).json({ message: 'No se encontró la categoría.' });
      return;
    }
    res.json(category);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      res.status(409).json({ message: 'Esa categoría ya está registrada.' });
      return;
    }
    next(error);
  }
}

export async function deleteTripCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontró la categoría.' });
      return;
    }
    const category = await TripCategory.findByIdAndDelete(req.params['id']);
    if (!category) {
      res.status(404).json({ message: 'No se encontró la categoría.' });
      return;
    }
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function listTripSeasons(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const seasons = await TripSeason.find().sort({ name: 1 }).lean();
    res.json(seasons);
  } catch (error) {
    next(error);
  }
}

export async function createTripSeason(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const name = typeof req.body['name'] === 'string' ? req.body['name'].trim() : '';
    if (!name || name.length > 80) {
      res.status(400).json({ message: 'La época del año debe tener entre 1 y 80 caracteres.' });
      return;
    }

    const key = name.toLocaleLowerCase('es');
    const existing = await TripSeason.findOne({ key });
    if (existing) {
      res.status(409).json({ message: 'Esa época del año ya está registrada.' });
      return;
    }

    const season = await TripSeason.create({ name, key });
    res.status(201).json(season);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: number }).code === 11000) {
      res.status(409).json({ message: 'Esa época del año ya está registrada.' });
      return;
    }
    next(error);
  }
}

export async function updateTripSeason(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontró la época del año.' });
      return;
    }
    const name = typeof req.body['name'] === 'string' ? req.body['name'].trim() : '';
    if (!name || name.length > 80) {
      res.status(400).json({ message: 'La época del año debe tener entre 1 y 80 caracteres.' });
      return;
    }

    const key = name.toLocaleLowerCase('es');
    const existing = await TripSeason.findOne({ key, _id: { $ne: req.params['id'] } });
    if (existing) {
      res.status(409).json({ message: 'Esa época del año ya está registrada.' });
      return;
    }

    const season = await TripSeason.findByIdAndUpdate(
      req.params['id'],
      { name, key },
      { new: true, runValidators: true },
    );
    if (!season) {
      res.status(404).json({ message: 'No se encontró la época del año.' });
      return;
    }
    res.json(season);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: number }).code === 11000) {
      res.status(409).json({ message: 'Esa época del año ya está registrada.' });
      return;
    }
    next(error);
  }
}

export async function deleteTripSeason(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontró la época del año.' });
      return;
    }
    const season = await TripSeason.findByIdAndDelete(req.params['id']);
    if (!season) {
      res.status(404).json({ message: 'No se encontró la época del año.' });
      return;
    }
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

function parseTripInsuranceInput(body: Record<string, unknown>): {
  valid: boolean;
  name: string;
  price: number;
  coverage: string[];
} {
  const name = typeof body['name'] === 'string' ? body['name'].trim() : '';
  const price = Number(body['price']);
  const rawCoverage = Array.isArray(body['coverage']) ? body['coverage'] : [];
  const coverageValid = rawCoverage.every((item) => {
    if (typeof item !== 'string' || item.trim().length > 20_000) return false;
    const raw = item.trim();
    const sanitized = /<[a-z][\s\S]*>/i.test(raw) ? sanitizeDescription(raw) : raw;
    return descriptionTextLength(sanitized) <= EVENT_DESCRIPTION_MAX;
  });
  const coverage = rawCoverage
    .filter((item): item is string => typeof item === 'string')
    .map((item) => {
      const raw = item.trim();
      return /<[a-z][\s\S]*>/i.test(raw) ? sanitizeDescription(raw) : raw;
    })
    .filter((item) => item.length > 0);
  const valid =
    name.length >= 1 &&
    name.length <= 120 &&
    Number.isFinite(price) &&
    price >= 0 &&
    rawCoverage.length <= 20 &&
    coverageValid;

  return { valid, name, price: valid ? price : 0, coverage };
}

export async function listTripInsurances(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const insurances = await TripInsurancePlan.find().sort({ name: 1 }).lean();
    res.json(insurances);
  } catch (error) {
    next(error);
  }
}

export async function createTripInsurance(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const input = parseTripInsuranceInput(req.body as Record<string, unknown>);
    if (!input.valid) {
      res.status(400).json({ message: 'Revisa el nombre, las coberturas y el precio del seguro.' });
      return;
    }
    const insurance = await TripInsurancePlan.create({
      name: input.name,
      price: input.price,
      coverage: input.coverage,
    });
    res.status(201).json(insurance);
  } catch (error) {
    next(error);
  }
}

export async function updateTripInsurance(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontró el seguro.' });
      return;
    }
    const input = parseTripInsuranceInput(req.body as Record<string, unknown>);
    if (!input.valid) {
      res.status(400).json({ message: 'Revisa el nombre, las coberturas y el precio del seguro.' });
      return;
    }
    const insurance = await TripInsurancePlan.findByIdAndUpdate(
      req.params['id'],
      { name: input.name, price: input.price, coverage: input.coverage },
      { new: true, runValidators: true },
    );
    if (!insurance) {
      res.status(404).json({ message: 'No se encontró el seguro.' });
      return;
    }
    res.json(insurance);
  } catch (error) {
    next(error);
  }
}

export async function deleteTripInsurance(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontró el seguro.' });
      return;
    }
    const insurance = await TripInsurancePlan.findByIdAndDelete(req.params['id']);
    if (!insurance) {
      res.status(404).json({ message: 'No se encontró el seguro.' });
      return;
    }
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function deleteGroup(req: Request, res: Response, next: NextFunction): Promise<void> {  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }
    const hasEvents = await Event.exists({ group: req.params['id'] });
    if (hasEvents) {
      res.status(409).json({ message: 'No puedes eliminar un grupo que ya tiene experiencias.' });
      return;
    }
    const group = await Group.findByIdAndDelete(req.params['id']);
    if (!group) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }
    await deleteGroupChats([group._id]);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function createEvent(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const input = req.body as Record<string, unknown>;
    if (!isValidEventInput(input, ['excursion', 'trip', 'event']) || !areValidInterests(input)) {
      res.status(400).json({ message: 'Revisa los datos, selecciona un grupo existente y comprueba las fechas, el precio y el aforo.' });
      return;
    }
    if (!(await Group.exists({ _id: input['groupId'], status: 'active' }))) {
      res.status(400).json({ message: 'El grupo seleccionado ya no existe o está cancelado. Crea o selecciona otro grupo.' });
      return;
    }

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
      ...(reunion.reunionOf && { reunionUnreadBy: await reunionRecipients(reunion.reunionOf, req.auth!.userId) }),
      ...eventFields(input),
      ...options,
      simulatedCreationFee: await simulatedCreationFee(input, req.auth!.userId),
      status: 'published',
      createdBy: req.auth?.userId
    });
    res.status(201).json(event.toObject({ useProjection: true }));
  } catch (error) {
    next(error);
  }
}

export async function listEvents(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const events = await Event.find().populate('createdBy', 'name email avatarUrl').populate('group', 'name city status').sort({ createdAt: -1 }).lean();
    const counts = await Enrollment.aggregate([
      { $match: { event: { $in: events.map((event) => event._id) }, status: { $ne: 'cancelled' } } },
      { $group: { _id: '$event', count: { $sum: 1 } } }
    ]);
    const countByEvent = new Map(counts.map((entry) => [String(entry['_id']), entry['count'] as number]));
    res.json(events.map((event) => ({ ...event, enrolledCount: countByEvent.get(String(event['_id'])) ?? 0 })));
  } catch (error) {
    next(error);
  }
}

export async function updateEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    const update: Record<string, unknown> = {};
    for (const field of ['title', 'description', 'type', 'location', 'meetingPoint', 'interests', 'ageRange', 'timeOfDay', 'startsAt', 'endsAt', 'price', 'capacity', 'imageUrl']) {
      if (field in req.body) update[field] = req.body[field];
    }
    if ('description' in update) {
      if (!isValidDescription(update['description'], EVENT_DESCRIPTION_MAX)) {
        res.status(400).json({ message: 'La descripción es obligatoria y no puede superar los 5000 caracteres.' });
        return;
      }
      update['description'] = sanitizeDescription(String(update['description']));
    }
    if ('interests' in req.body && !areValidInterests({ interests: req.body['interests'] })) {
      res.status(400).json({ message: 'Revisa los intereses seleccionados.' });
      return;
    }
    if ('groupId' in req.body) {
      if (!mongoose.isValidObjectId(req.body['groupId']) || !(await Group.exists({ _id: req.body['groupId'], status: 'active' }))) {
        res.status(400).json({ message: 'Selecciona un grupo activo existente.' });
        return;
      }
      update['group'] = req.body['groupId'];
    }
    const currentEvent = await Event.findById(req.params['id']).select('+reunionOf +reunionUnreadBy');
    if (!currentEvent) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    const nextCapacity = Number(update['capacity'] ?? currentEvent.capacity);
    if (!Number.isInteger(nextCapacity) || nextCapacity < currentEvent.enrolledCount) {
      res.status(400).json({ message: 'El aforo no puede ser inferior al número de plazas reservadas.' });
      return;
    }
    if ('status' in req.body) {
      if (!['draft', 'pending', 'published', 'rejected', 'cancelled'].includes(req.body['status'])) {
        res.status(400).json({ message: 'Estado de publicación no válido.' });
        return;
      }
      update['status'] = req.body['status'];
      update['statusBeforeArchive'] = null;
    }
    const firstPublication = update['status'] === 'published' && currentEvent.reunionOf &&
      currentEvent.reunionUnreadBy === undefined;
    if (firstPublication && currentEvent.reunionOf) {
      update['reunionUnreadBy'] = await reunionRecipients(currentEvent.reunionOf, String(currentEvent.createdBy));
    }
    markScheduleChange(currentEvent, update);
    const event = await updatePlan('events', String(currentEvent._id), nextCapacity,
      () => Event.findOneAndUpdate({
        _id: currentEvent._id,
        ...(firstPublication && { reunionUnreadBy: { $exists: false } }),
      }, update, { new: true, runValidators: true }).exec());
    if (!event) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    res.json(event);
  } catch (error) {
    if (error instanceof SeatConflict) {
      res.status(409).json({ message: error.message });
      return;
    }
    next(error);
  }
}

export async function archiveEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    const event = await Event.findById(id);
    if (!event) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    if (event.status === 'archived') {
      res.status(409).json({ message: 'El evento ya está archivado.' });
      return;
    }
    event.statusBeforeArchive = event.status;
    event.status = 'archived';
    await event.save();
    res.json(event);
  } catch (error) {
    next(error);
  }
}

export async function restoreEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    const event = await Event.findById(id);
    if (!event) {
      res.status(404).json({ message: 'No se encontró el evento.' });
      return;
    }
    if (event.status !== 'archived') {
      res.status(409).json({ message: 'El evento no está archivado.' });
      return;
    }
    event.status = event.statusBeforeArchive ?? 'published';
    event.statusBeforeArchive = null;
    await event.save();
    res.json(event);
  } catch (error) {
    next(error);
  }
}

export async function listTrips(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const trips = await Trip.find().select(req.query.summary === '1' ? 'title startsAt seriesId' : '+coordinatorContact')
      .sort({ startsAt: 1, createdAt: -1 }).lean();
    res.json(trips);
  } catch (error) {
    next(error);
  }
}

export async function createTrip(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const input = parseTripInput(req.body as Record<string, unknown>);
    if (!input.valid) {
      res.status(400).json({ message: 'Revisa el nombre, destino, descripción, fechas, precio, plazas y el resto de datos del viaje.' });
      return;
    }
    const series = await resolveSeries(req.body.linkedTripId);
    if (!series) return void res.status(400).json({ message: 'Selecciona una salida existente para vincularla.' });
    const trip = await Trip.create({
      ...series,
      ...input.fields,
      createdBy: req.auth?.userId,
    });
    res.status(201).json(trip);
  } catch (error) {
    if (duplicateDeparture(error)) return void res.status(409).json({ message: 'Ya hay una salida vinculada con esa fecha y hora.' });
    next(error);
  }
}

export async function updateTrip(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el viaje.' });
      return;
    }
    const input = parseTripInput(req.body as Record<string, unknown>);
    if (!input.valid) {
      res.status(400).json({ message: 'Revisa el nombre, destino, descripción, fechas, precio, plazas y el resto de datos del viaje.' });
      return;
    }
    const series = await resolveSeries(req.body.linkedTripId, String(id));
    if (!series) return void res.status(400).json({ message: 'Selecciona otra salida existente para vincularla.' });
    const trip = await updatePlan('trips', String(id), input.fields.capacity,
      async () => {
        const saved = await Trip.findByIdAndUpdate(id, { ...input.fields, ...series },
          { new: true, runValidators: true }).select('+coordinatorContact');
        if (saved?.operation === 'cancelled') await cancelDeparture(saved._id);
        return saved;
      });
    if (!trip) {
      res.status(404).json({ message: 'No se encontró el viaje.' });
      return;
    }
    res.json(trip);
  } catch (error) {
    if (duplicateDeparture(error)) return void res.status(409).json({ message: 'Ya hay una salida vinculada con esa fecha y hora.' });
    if (error instanceof SeatConflict) {
      res.status(409).json({ message: error.message });
      return;
    }
    next(error);
  }
}

export async function deleteTrip(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el viaje.' });
      return;
    }
    const trip = await Trip.findByIdAndDelete(id);
    if (!trip) {
      res.status(404).json({ message: 'No se encontró el viaje.' });
      return;
    }
    await TripBooking.deleteMany({ trip: trip._id });
    await TripInterest.deleteMany({ trip: trip._id });
    await User.updateMany({ favoriteTrips: trip._id }, { $pull: { favoriteTrips: trip._id } });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function deleteEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    const event = await Event.findById(req.params['id']).select('_id title createdBy');
    if (!event) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    const senderId = (req as AuthenticatedRequest).auth?.userId ?? String(event.createdBy);
    try {
      await notifyAttendeesAboutEvent(String(event._id), senderId, event.title, 'event-deleted');
    } catch {
      // La notificación no debe impedir la eliminación del evento.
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

function avatarDirectory(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '../../uploads/avatars');
}

async function deleteStoredAvatar(url: string): Promise<void> {
  const prefix = '/uploads/avatars/';
  if (!url.startsWith(prefix)) return;
  const filename = basename(url);
  if (!filename || filename.includes('..') || filename === 'avatars') return;
  try {
    await unlink(join(avatarDirectory(), filename));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('No se pudo eliminar el avatar anterior:', error);
    }
  }
}

async function purgeUserAccount(userId: string): Promise<boolean> {
  const user = await User.findById(userId);
  if (!user) return false;

  await notifyOwnedEventAttendeesBeforeDeletion(user.id);
  const ownedTrips = await Trip.find({ createdBy: user._id }).select('_id').lean();
  const ownedTripIds = ownedTrips.map((trip) => trip._id);
  const tripWaitlists = await accountTripWaitlists(user._id);
  await TripBooking.deleteMany({
    $or: [
      { user: user._id },
      ...(ownedTripIds.length ? [{ trip: { $in: ownedTripIds } }] : []),
    ],
  });
  await Trip.deleteMany({ createdBy: user._id });
  const ownedSpontaneousPlans = await SpontaneousPlan.find({ createdBy: user._id }).select('_id').lean();
  await SpontaneousPlanEnrollment.deleteMany({
    $or: [
      { user: user._id },
      ...(ownedSpontaneousPlans.length
        ? [{ plan: { $in: ownedSpontaneousPlans.map(plan => plan._id) } }]
        : []),
    ],
  });
  await SpontaneousPlan.deleteMany({ createdBy: user._id });
  if (ownedTripIds.length) {
    await User.updateMany({ favoriteTrips: { $in: ownedTripIds } }, { $pull: { favoriteTrips: { $in: ownedTripIds } } });
  }

  const groups = await Group.find({ createdBy: user._id }).select('_id').lean();
  const groupIds = groups.map((group) => group._id);
  const eventFilter = groupIds.length
    ? { $or: [{ createdBy: user._id }, { group: { $in: groupIds } }] }
    : { createdBy: user._id };
  const events = await Event.find(eventFilter).select('_id').lean();
  const eventIds = events.map((event) => event._id);
  const conversations = await ChatConversation.find({ participants: user._id }).select('_id').lean();
  const conversationIds = conversations.map((conversation) => conversation._id);

  await ChatMessage.deleteMany({
    $and: [
      {
        $or: [
          { sender: user._id },
          { recipient: user._id },
          ...(conversationIds.length ? [{ conversation: { $in: conversationIds } }] : []),
        ],
      },
      { kind: { $nin: ['event-cancelled', 'event-reactivated', 'event-deleted', 'spontaneous-plan-cancelled'] } },
    ],
  });

  if (conversationIds.length) {
    const remaining = await ChatMessage.aggregate<{
      _id: mongoose.Types.ObjectId;
      messageId: mongoose.Types.ObjectId;
      lastMessageAt: Date;
    }>([
      { $match: { conversation: { $in: conversationIds } } },
      { $sort: { createdAt: -1, _id: -1 } },
      {
        $group: {
          _id: '$conversation',
          messageId: { $first: '$_id' },
          lastMessageAt: { $first: '$createdAt' },
        },
      },
    ]);
    const keptConversationIds = new Set(remaining.map((item) => String(item._id)));
    const emptyConversationIds = conversationIds.filter((id) => !keptConversationIds.has(String(id)));
    if (emptyConversationIds.length) {
      await ChatConversation.deleteMany({ _id: { $in: emptyConversationIds } });
    }
    await Promise.all(
      remaining.map((item) =>
        ChatConversation.updateOne(
          { _id: item._id },
          { $set: { lastMessage: item.messageId, lastMessageAt: item.lastMessageAt } },
        ),
      ),
    );
  }

  await releaseAccountSeats(user._id, eventIds);
  await EventChatMessage.deleteMany({ $or: [{ sender: user._id }, { event: { $in: eventIds } }] });
  await Enrollment.deleteMany({
    $or: [{ user: user._id }, ...(eventIds.length ? [{ event: { $in: eventIds } }] : [])],
  });
  await EventReview.deleteMany({
    $or: [{ user: user._id }, ...(eventIds.length ? [{ event: { $in: eventIds } }] : [])],
  });
  await GroupMembership.deleteMany({
    $or: [{ user: user._id }, ...(groupIds.length ? [{ group: { $in: groupIds } }] : [])],
  });
  await UserBlock.deleteMany({ $or: [{ blocker: user._id }, { blocked: user._id }] });
  await UserReport.deleteMany({ $or: [{ reporter: user._id }, { reported: user._id }] });
  if (eventIds.length) await Event.deleteMany({ _id: { $in: eventIds } });
  await removeChatMember(user._id);
  await ChatMessage.updateMany({ 'reactions.user': user._id }, { $pull: { reactions: { user: user._id } } });
  await EventChatMessage.updateMany({ 'reactions.user': user._id }, { $pull: { reactions: { user: user._id } } });
  await deleteGroupChats(groupIds);
  if (groupIds.length) await Group.deleteMany({ _id: { $in: groupIds } });
  await deleteStoredAvatar(user.avatarUrl ?? '');
  await removeFollows(String(user._id));
  await removeAccountPosts(user._id);
  await Event.updateMany({ 'coorganizers.user': user._id },
    { $pull: { coorganizers: { user: user._id } } }, { timestamps: false });
  await removeSupportData(user._id);
  await User.deleteOne({ _id: user._id });
  await refreshAccountTripWaitlists(tripWaitlists);
  return true;
}

export async function listUsers(req: Request, res: Response): Promise<void> {
  const { q = '', role = '', status = '', page = '1' } = req.query;
  if (typeof q !== 'string' || q.length > 254 ||
      (role !== '' && role !== 'user' && role !== 'organizer' && role !== 'admin') ||
      (status !== '' && status !== 'active' && status !== 'inactive') ||
      typeof page !== 'string' || !/^[1-9]\d{0,6}$/.test(page)) {
    res.status(400).json({ message: 'Filtros de usuario no válidos.' });
    return;
  }

  const search = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const filter = {
    ...(q.trim() && { $or: [{ name: search }, { email: search }] }),
    ...(role === 'organizer' && { superusuario: true }),
    ...(role === 'user' && { role: 'user' as const, superusuario: { $ne: true } }),
    ...(role === 'admin' && { role: 'admin' as const }),
    ...(status && { deactivatedAt: status === 'active' ? null : { $ne: null } }),
  };
  const limit = 20;
  const [items, total] = await Promise.all([
    User.find(filter).select('name email role location superusuario createdAt deactivatedAt')
      .sort({ name: 1, _id: 1 }).skip((Number(page) - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  res.json({ items, total, pages: Math.ceil(total / limit) });
}

export async function countPendingNotifications(_req: Request, res: Response): Promise<void> {
  const [support, payments, events, reports, bookings, posts, comments] = await Promise.all([
    SupportTicket.countDocuments({ status: 'open' }),
    pendingPayments(),
    Event.countDocuments({ status: 'pending' }),
    UserReport.countDocuments({ status: 'pending' }),
    TripBooking.countDocuments({ adminPending: true }),
    Post.countDocuments({ 'reports.0': { $exists: true } }),
    Post.aggregate<{ count: number }>([
      { $unwind: '$comments' },
      { $match: { 'comments.reports.0': { $exists: true } } },
      { $count: 'count' },
    ]),
  ]);
  res.json({ support, payments, total: support + events + reports + bookings + posts + (comments[0]?.count ?? 0) + payments.trips + payments.events });
}

export async function listReports(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const reports = await UserReport.find()
      .populate('reporter', 'name email avatarUrl')
      .populate('reported', 'name email avatarUrl deactivatedAt')
      .populate('resolvedBy', 'name')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    res.json(reports);
  } catch (error) {
    next(error);
  }
}

export async function dismissReport(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró la denuncia.' });
      return;
    }
    const adminNote = typeof req.body?.['adminNote'] === 'string' ? req.body['adminNote'].trim().slice(0, 2000) : '';
    const report = await UserReport.findByIdAndUpdate(
      id,
      { $set: { status: 'dismissed', adminNote, resolvedAt: new Date(), resolvedBy: req.auth?.userId ?? null } },
      { new: true },
    )
      .populate('reporter', 'name email avatarUrl')
      .populate('reported', 'name email avatarUrl deactivatedAt')
      .populate('resolvedBy', 'name')
      .lean();
    if (!report) {
      res.status(404).json({ message: 'No se encontró la denuncia.' });
      return;
    }
    res.json(report);
  } catch (error) {
    next(error);
  }
}

export async function messageReportedUser(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró la denuncia.' });
      return;
    }
    const content = typeof req.body?.['message'] === 'string' ? req.body['message'].trim() : '';
    if (!content) {
      res.status(400).json({ message: 'Escribe un mensaje para el usuario denunciado.' });
      return;
    }
    if (content.length > 2000) {
      res.status(400).json({ message: 'El mensaje es demasiado largo.' });
      return;
    }
    const report = await UserReport.findById(id).populate('reported', 'name email deactivatedAt').lean();
    if (!report) {
      res.status(404).json({ message: 'No se encontró la denuncia.' });
      return;
    }
    const reported = report.reported as unknown as { _id?: mongoose.Types.ObjectId; deactivatedAt?: Date | null } | null;
    const reportedId = reported?._id ? String(reported._id) : '';
    if (!reportedId) {
      res.status(404).json({ message: 'El usuario denunciado ya no existe.' });
      return;
    }
    if (reported?.deactivatedAt) {
      res.status(409).json({ message: 'El usuario denunciado tiene la cuenta desactivada.' });
      return;
    }

    const adminId = req.auth!.userId;
    await sendAdminMessage(adminId, reportedId, content);

    const updated = await UserReport.findByIdAndUpdate(
      id,
      { $set: { status: 'reviewed', adminNote: content.slice(0, 2000), resolvedAt: new Date(), resolvedBy: adminId } },
      { new: true },
    )
      .populate('reporter', 'name email avatarUrl')
      .populate('reported', 'name email avatarUrl deactivatedAt')
      .populate('resolvedBy', 'name')
      .lean();
    res.json(updated);
  } catch (error) {
    next(error);
  }
}

export async function deleteReportedUser(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró la denuncia.' });
      return;
    }
    const report = await UserReport.findById(id).lean();
    if (!report) {
      res.status(404).json({ message: 'No se encontró la denuncia.' });
      return;
    }
    const reportedId = String(report.reported);
    const deleted = await purgeUserAccount(reportedId);
    if (!deleted) {
      res.status(404).json({ message: 'El usuario denunciado ya no existe.' });
      return;
    }
    // Marcar denuncias relacionadas como revisadas
    await UserReport.updateMany(
      { reported: reportedId, status: 'pending' },
      { $set: { status: 'reviewed', resolvedAt: new Date(), resolvedBy: req.auth?.userId ?? null, adminNote: 'Usuario eliminado por administración.' } },
    );
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function contactUser(req: AuthenticatedRequest, res: Response): Promise<void> {
  const id = req.params['id'];
  const { channel, message } = req.body ?? {};
  if (typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id) || id === req.auth!.userId ||
      !['app', 'notification'].includes(channel) || typeof message !== 'string' ||
      !message.trim() || message.trim().length > 1800) {
    res.status(400).json({ message: 'Comprueba el destinatario, el canal y el texto.' });
    return;
  }
  const filter = { _id: id, deactivatedAt: null };
  const text = message.trim();
  const recipient = channel === 'notification'
    ? await User.findOneAndUpdate(filter, {
        $push: { adminNotices: { message: text, read: false } },
      }).select('_id email')
    : await User.findOne(filter).select('_id email');
  if (!recipient) {
    res.status(404).json({ message: 'Cuenta no disponible.' });
    return;
  }
  if (channel === 'app') await sendAdminMessage(req.auth!.userId, id, text);
  if (recipient.email) {
    await sendUserNotificationEmailSafe({
      to: recipient.email,
      subject: 'Tienes una notificación de Plandeando',
      title: channel === 'notification' ? 'Mensaje de administración' : 'Nuevo mensaje de administración',
      message: text,
      actionPath: channel === 'app' ? '/mensajes' : '/eventos',
      actionLabel: 'Ver en Plandeando',
    });
  }
  res.json({ ok: true });
}
