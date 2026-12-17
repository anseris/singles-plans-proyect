import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';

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

    const [taken, confirmed] = await Promise.all([
      TripBooking.countDocuments({ trip: trip._id, status: { $in: ['active', 'pre_reserved'] } }),
      TripBooking.countDocuments({ trip: trip._id, status: 'active' }),
    ]);
    res.json({ ...trip, bookedCount: confirmed, availableSeats: Math.max(0, trip.capacity - taken) });
  } catch (error) {
    next(error);
  }
}
