import { Types } from 'mongoose';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';

export const published = { publication: 'published' as const };
export const bookable = { ...published, operation: { $nin: ['closed', 'cancelled'] as ('closed' | 'cancelled')[] } };

// El catálogo anterior publicaba todas las fichas. Ninguna otra condición se deduce de sus datos.
export async function migrateTrips() {
  await Trip.collection.updateMany({ publication: { $exists: false } }, { $set: { publication: 'published' } });
  await Trip.collection.updateMany({ seriesId: { $exists: false } }, [{ $set: { seriesId: '$_id' } }]);
}

export async function cancelDeparture(id: Types.ObjectId) {
  await TripBooking.updateMany({ trip: id, status: { $in: ['active', 'pre_reserved'] } },
    [{ $set: { status: 'cancelled', adminPending: true, departureNoticeId: '$_id' } }],
    { updatePipeline: true });
}

// Nunca se agrupan salidas por título o destino. Solo administración establece el vínculo.
export async function resolveSeries(linkedTripId: unknown, currentId?: string) {
  if (linkedTripId === undefined) return {};
  if (linkedTripId === '') return { seriesId: new Types.ObjectId() };
  if (typeof linkedTripId !== 'string' || !/^[a-f\d]{24}$/i.test(linkedTripId) ||
      linkedTripId.toLowerCase() === currentId?.toLowerCase()) return null;
  const source = await Trip.findById(linkedTripId).select('seriesId').lean();
  return source?.seriesId ? { seriesId: source.seriesId } : null;
}

export function duplicateDeparture(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}
