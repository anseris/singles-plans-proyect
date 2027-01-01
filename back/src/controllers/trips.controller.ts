import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { Trip } from '../models/trip.model.js';
import { published } from '../services/trip-departures.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { Waitlist } from '../models/waitlist.model.js';
import { User } from '../models/user.model.js';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { isShareEmailConfigured, sendEventShareEmail } from '../services/event-share-email.js';
import { normalizeText, tokenizeQuery } from '../services/text-search.js';

async function withAvailability<T extends { _id: mongoose.Types.ObjectId; capacity: number; operation?: string | null }>(trips: T[]) {
  if (!trips.length) return [];
  const ids = trips.map(trip => trip._id);
  const [bookings, queues] = await Promise.all([
    TripBooking.aggregate<{ _id: mongoose.Types.ObjectId; confirmed: number; taken: number }>([
      { $match: { trip: { $in: ids }, status: { $in: ['active', 'pre_reserved'] } } },
      { $group: {
        _id: '$trip',
        confirmed: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
        taken: { $sum: 1 },
      } },
    ]),
    Waitlist.find({ _id: { $in: ids.map(id => 'trips:' + id) } }).select('entries.expiresAt').lean(),
  ]);
  const counts = new Map(bookings.map(row => [String(row._id), row]));
  const now = Date.now();
  const held = new Map(queues.map(row => [
    row._id, row.entries.filter(entry => !entry.expiresAt || +entry.expiresAt > now).length,
  ]));
  return trips.map(trip => {
    const count = counts.get(String(trip._id));
    const reserved = held.get('trips:' + trip._id) ?? 0;
    return {
      ...trip,
      bookedCount: count?.confirmed ?? 0,
      availableSeats: trip.operation === 'closed' || trip.operation === 'cancelled'
        ? 0 : Math.max(0, trip.capacity - (count?.taken ?? 0) - reserved),
    };
  });
}

export async function listMyTrips(req: AuthenticatedRequest, res: Response): Promise<void> {
  const past = req.query['period'] === 'past';
  const ids = await TripBooking.distinct('trip', { user: req.auth!.userId, status: 'active' });
  const now = new Date();
  const filter = {
    ...published,
    _id: { $in: ids },
    operation: { $ne: 'cancelled' as const },
  };
  if (req.query['period'] === 'counts') {
    const dates = await Trip.find(filter).select('endsAt -_id').lean();
    const pastCount = dates.filter(trip => trip.endsAt <= now).length;
    res.json({ upcoming: dates.length - pastCount, past: pastCount });
    return;
  }
  const trips = await Trip.find({
    ...filter,
    endsAt: past ? { $lte: now } : { $gt: now },
  }).select('-createdBy').sort({ startsAt: past ? -1 : 1 }).lean();
  res.json(await withAvailability(trips));
}

export async function listPublicTrips(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const trips = await Trip.find({ ...published, startsAt: { $gte: new Date() } })
      .select('-createdBy')
      .sort({ startsAt: 1, createdAt: -1 })
      .lean();
    const counts = new Map<string, number>();
    for (const trip of trips) {
      const key = String(trip.seriesId ?? trip._id);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const q = typeof req.query['q'] === 'string' ? req.query['q'] : '';
    const tokens = tokenizeQuery(q);
    const items = (await withAvailability(trips)).map(trip => ({
      ...trip, departureCount: counts.get(String(trip.seriesId ?? trip._id)),
    }));
    const filtered = tokens.length
      ? items.filter((trip) => {
          const haystack = normalizeText([trip.title, trip.description, trip.destination, trip.origin, trip.category, ...(trip.interests ?? [])].join(' '));
          return tokens.every((token) => haystack.includes(token));
        })
      : items;
    res.json(filtered);
  } catch (error) {
    next(error);
  }
}

export async function listFavoriteTrips(req: AuthenticatedRequest, res: Response): Promise<void> {
  const user = await User.findById(req.auth!.userId).select('+favoriteTrips').lean();
  if (!user) {
    res.status(404).json({ message: 'Usuario no encontrado.' });
    return;
  }
  const trips = await Trip.find({ ...published, _id: { $in: user.favoriteTrips ?? [] } })
    .select('-createdBy')
    .sort({ startsAt: 1 })
    .lean();
  res.json(await withAvailability(trips));
}

export async function addFavoriteTrip(req: AuthenticatedRequest, res: Response): Promise<void> {
  const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
  const trip = mongoose.isValidObjectId(id) ? await Trip.findOne({ _id: id, ...published }).select('_id').lean() : null;
  if (!trip) {
    res.status(404).json({ message: 'No se encontró el viaje.' });
    return;
  }
  const result = await User.updateOne(
    { _id: req.auth!.userId, deactivatedAt: null },
    { $addToSet: { favoriteTrips: trip._id } },
  );
  if (!result.matchedCount) {
    res.status(404).json({ message: 'Usuario no encontrado.' });
    return;
  }
  res.sendStatus(204);
}

export async function removeFavoriteTrip(req: AuthenticatedRequest, res: Response): Promise<void> {
  const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
  if (!mongoose.isValidObjectId(id)) {
    res.status(404).json({ message: 'No se encontró el viaje.' });
    return;
  }
  await User.updateOne({ _id: req.auth!.userId }, { $pull: { favoriteTrips: new mongoose.Types.ObjectId(id) } });
  res.sendStatus(204);
}

export async function shareTripByEmail(req: Request, res: Response): Promise<void> {
  const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
  if (!mongoose.isValidObjectId(id)) {
    res.status(404).json({ message: 'No se encontró el viaje.' });
    return;
  }
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
    res.status(400).json({ message: 'Escribe una dirección de correo válida.' });
    return;
  }
  const trip = await Trip.findOne({ _id: id, ...published }).select('title destination startsAt').lean();
  if (!trip) {
    res.status(404).json({ message: 'No se encontró el viaje.' });
    return;
  }
  if (!isShareEmailConfigured()) {
    res.status(503).json({ message: 'El envío por correo no está disponible ahora mismo. Copia el enlace para compartirlo.' });
    return;
  }
  const origin = (process.env['FRONTEND_ORIGIN'] ?? 'http://localhost:4200').replace(/\/+$/, '');
  await sendEventShareEmail({
    to: email,
    eventTitle: trip.title,
    eventLocation: trip.destination,
    startsAt: trip.startsAt,
    eventUrl: `${origin}/viajes/detalles/${encodeURIComponent(id)}`,
    kind: 'viaje',
  });
  res.json({ message: 'Correo enviado.' });
}

export async function getPublicTrip(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el viaje.' });
      return;
    }

    const trip = await Trip.findOne({ _id: id, ...published }).select('-createdBy').lean();
    if (!trip) {
      res.status(404).json({ message: 'No se encontró el viaje.' });
      return;
    }

    const [others, singleTaken, sharedTaken] = await Promise.all([
      Trip.find({ ...published, seriesId: trip.seriesId ?? trip._id, _id: { $ne: trip._id }, startsAt: { $gt: new Date() } })
        .select('startsAt endsAt price capacity origin modality operation').sort({ startsAt: 1 }).lean(),
      TripBooking.countDocuments({ trip: trip._id, status: { $in: ['active', 'pre_reserved'] }, 'room.type': 'single' }),
      TripBooking.countDocuments({ trip: trip._id, status: { $in: ['active', 'pre_reserved'] }, 'room.type': 'shared' }),
    ]);
    const rooming = trip.rooming?.enabled
      ? {
          enabled: true,
          single: {
            supplement: Number(trip.rooming.single?.supplement) || 0,
            available: Number(trip.rooming.single?.available) || 0,
            remaining: Math.max(0, (Number(trip.rooming.single?.available) || 0) - singleTaken),
          },
          shared: {
            supplement: Number(trip.rooming.shared?.supplement) || 0,
            available: Number(trip.rooming.shared?.available) || 0,
            remaining: Math.max(0, (Number(trip.rooming.shared?.available) || 0) - sharedTaken),
          },
        }
      : { enabled: false, single: { supplement: 0, available: 0, remaining: 0 }, shared: { supplement: 0, available: 0, remaining: 0 } };
    const [current, ...departures] = await withAvailability([trip, ...others]);
    res.json({ ...current, rooming, departures });
  } catch (error) {
    next(error);
  }
}
