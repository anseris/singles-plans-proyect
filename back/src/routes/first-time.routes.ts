import { Router, type Response } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import { activeAccount, requireAuth, type AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { User } from '../models/user.model.js';
import { getBlockedUserIdsForViewer } from '../services/user-blocks.js';

const router = Router();
const missing = { message: 'La bienvenida no está disponible para esta cuenta y este plan.' };

async function welcome(req: AuthenticatedRequest, res: Response) {
  const me = req.auth!.userId;
  const { kind, id } = req.params;
  if (!isObjectIdOrHexString(id) || (kind !== 'events' && kind !== 'trips')) {
    return res.status(404).json(missing);
  }
  const event = kind === 'events';
  const endsAt = { $gt: new Date() };
  const host = event
    ? await Event.findOne({ _id: id, status: 'published', endsAt }).select('createdBy').lean()
    : null;
  const trip = event ? null : await Trip.findOne({
    _id: id, publication: 'published', operation: { $ne: 'cancelled' }, endsAt,
  }).select('coordinator').lean();
  if (!host && !trip) return res.status(404).json(missing);

  const active = { user: me, status: 'active' as const };
  const registration = { ...active, event: id };
  const booking = { ...active, trip: id };
  if (req.method === 'PATCH') {
    const body = req.body;
    const field = Object.keys(body ?? {})[0];
    if (!field || Object.keys(body).length !== 1 ||
        (field !== 'guide' && field !== 'introduce') || typeof body[field] !== 'boolean') {
      return res.status(400).json({ message: 'Elige una sola preferencia de bienvenida.' });
    }
    const change = { $set: field === 'guide'
      ? { firstTimeGuide: body.guide } : { introductionOptIn: body.introduce } };
    // La bienvenida no modifica la versión de pago o cancelación de la reserva.
    const result = event
      ? await Enrollment.updateOne(registration, change, { timestamps: false })
      : await TripBooking.updateOne(booking, change, { timestamps: false });
    if (!result.matchedCount) return res.status(404).json(missing);
  }

  const fields = '_id firstTimeGuide introductionOptIn';
  const own = event
    ? await Enrollment.findOne(registration).select(fields).lean()
    : await TripBooking.findOne(booking).select(fields).lean();
  if (!own) return res.status(404).json(missing);

  const blocked = await getBlockedUserIdsForViewer(me);
  const organizer = host && !blocked.has(String(host.createdBy))
    ? await User.findOne({ _id: host.createdBy, deactivatedAt: null }).select('name').lean()
    : null;
  const introduce = own.introductionOptIn === true;
  let introductions: string[] = [];
  if (introduce) {
    const optedIn = { status: 'active' as const, introductionOptIn: true };
    const people = event
      ? await Enrollment.distinct('user', { ...optedIn, event: id })
      : await TripBooking.distinct('user', { ...optedIn, trip: id });
    const visible = people.filter(user => String(user) !== me && !blocked.has(String(user)));
    const profiles = await User.find({ _id: { $in: visible }, deactivatedAt: null })
      .select('name -_id').sort({ name: 1 }).lean();
    introductions = profiles.map(profile => profile.name);
  }
  return res.json({
    guide: own.firstTimeGuide === true, introduce, introductions,
    responsible: event ? organizer?.name ?? 'Organización del evento'
      : trip?.coordinator ? 'Coordinación del viaje' : 'Organización del viaje',
    ...(trip && { reservationId: own._id }),
  });
}

router.route('/:kind/:id').all(requireAuth, activeAccount).get(welcome).patch(welcome);
export default router;
