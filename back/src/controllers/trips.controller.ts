import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { User } from '../models/user.model.js';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { isShareEmailConfigured, sendEventShareEmail } from '../services/event-share-email.js';

export async function listPublicTrips(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const trips = await Trip.find({ startsAt: { $gte: new Date() } })
      .select('-createdBy')
      .sort({ startsAt: 1, createdAt: -1 })
      .lean();
    const counts = await TripBooking.aggregate<{ _id: unknown; total: number }>([
      {
        $match: {
          trip: { $in: trips.map((trip) => trip._id) },
          status: 'active',
        },
      },
      { $group: { _id: '$trip', total: { $sum: 1 } } },
    ]);
    const bookedByTrip = new Map(counts.map((entry) => [String(entry._id), entry.total]));
    res.json(trips.map((trip) => ({ ...trip, bookedCount: bookedByTrip.get(String(trip._id)) ?? 0 })));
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
  const trips = await Trip.find({ _id: { $in: user.favoriteTrips ?? [] } })
    .select('-createdBy')
    .sort({ startsAt: 1 })
    .lean();
  const counts = await TripBooking.aggregate<{ _id: unknown; count: number }>([
    { $match: { trip: { $in: trips.map((trip) => trip._id) }, status: 'active' } },
    { $group: { _id: '$trip', count: { $sum: 1 } } },
  ]);
  const byTrip = new Map(counts.map((count) => [String(count._id), count.count]));
  res.json(trips.map((trip) => ({ ...trip, bookedCount: byTrip.get(String(trip._id)) ?? 0 })));
}

export async function addFavoriteTrip(req: AuthenticatedRequest, res: Response): Promise<void> {
  const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
  const trip = mongoose.isValidObjectId(id) ? await Trip.findById(id).select('_id').lean() : null;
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
  const trip = await Trip.findById(id).select('title destination startsAt').lean();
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

    const trip = await Trip.findById(id).select('-createdBy').lean();
    if (!trip) {
      res.status(404).json({ message: 'No se encontró el viaje.' });
      return;
    }

    const [taken, confirmed, singleTaken, sharedTaken] = await Promise.all([
      TripBooking.countDocuments({ trip: trip._id, status: { $in: ['active', 'pre_reserved'] } }),
      TripBooking.countDocuments({ trip: trip._id, status: 'active' }),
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
    res.json({ ...trip, rooming, bookedCount: confirmed, availableSeats: Math.max(0, trip.capacity - taken) });
  } catch (error) {
    next(error);
  }
}
