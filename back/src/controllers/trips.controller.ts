import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { Trip } from '../models/trip.model.js';

export async function listPublicTrips(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const trips = await Trip.find({ startsAt: { $gte: new Date() } })
      .select('-createdBy')
      .sort({ startsAt: 1, createdAt: -1 })
      .lean();
    res.json(trips);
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

    res.json(trip);
  } catch (error) {
    next(error);
  }
}
