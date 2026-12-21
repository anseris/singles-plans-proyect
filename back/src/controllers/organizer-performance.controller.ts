import type { Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { TripInterest } from '../models/trip-interest.model.js';
import { User } from '../models/user.model.js';
import { getBlockedUserIdsForViewer } from '../services/user-blocks.js';

function instant(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString() === value ? date : null;
}

export async function organizerPerformance(req: AuthenticatedRequest, res: Response) {
  const createdBy = req.auth!.userId;
  if (!await User.exists({ _id: createdBy, superusuario: true, deactivatedAt: null })) {
    return res.status(403).json({ message: 'Necesitas una cuenta de organizador activa.' });
  }
  const from = instant(req.query['from']);
  const until = instant(req.query['until']);
  if (!from || !until || from >= until) {
    return res.status(400).json({ message: 'Revisa el periodo seleccionado.' });
  }
  const filter = { createdBy, startsAt: { $gte: from, $lt: until } };
  const [events, trips, blocked] = await Promise.all([
    Event.find({ ...filter, status: { $in: ['published', 'cancelled'] } }).select('capacity status').lean(),
    Trip.find(filter).select('capacity').lean(),
    getBlockedUserIdsForViewer(createdBy),
  ]);
  const published = events.filter(event => event.status === 'published');
  const eventIds = published.map(event => event._id);
  const tripIds = trips.map(trip => trip._id);
  const [enrollments, bookings, favorites, interests] = await Promise.all([
    Enrollment.find({ event: { $in: eventIds } }).select('event user status').lean(),
    TripBooking.find({ trip: { $in: tripIds } }).select('trip user status').lean(),
    eventIds.length ? User.find({ favoriteEvents: { $in: eventIds }, deactivatedAt: null })
      .select('favoriteEvents').lean() : [],
    TripInterest.find({ trip: { $in: tripIds } }).select('trip user').lean(),
  ]);

  const ownIds = new Set(eventIds.map(String));
  const eventInterest = new Set<string>();
  const tripInterest = new Set<string>();
  for (const person of favorites) {
    if (blocked.has(String(person._id)) || String(person._id) === createdBy) continue;
    for (const id of person.favoriteEvents) {
      if (ownIds.has(String(id))) eventInterest.add(id + ':' + person._id);
    }
  }
  for (const row of interests) {
    if (!blocked.has(String(row.user)) && String(row.user) !== createdBy) {
      tripInterest.add(row.trip + ':' + row.user);
    }
  }

  function summary(plans: { capacity: number }[], interested: number) {
    return {
      plans: plans.length, capacity: plans.reduce((sum, plan) => sum + plan.capacity, 0),
      occupied: 0, registrations: 0, cancelled: 0, preReserved: 0, interested, converted: 0,
      participants: 0, returning: 0,
    };
  }
  const event = summary(published, eventInterest.size);
  const trip = summary(trips, tripInterest.size);
  const all = summary([...published, ...trips], event.interested + trip.interested);
  const seen = new Map([event, trip, all].map(stats => [stats, new Map<string, number>()] as const));

  // Hay un único registro por cuenta y plan, incluso tras volver a inscribirse.
  function count(kind: typeof event, user: string, status: string | null | undefined, converted: boolean) {
    if (blocked.has(user)) return;
    for (const stats of [kind, all]) {
      if (status !== 'cancelled') stats.occupied++;
      // La plaza automática del creador consume aforo, pero no es demanda.
      if (user === createdBy) continue;
      stats.registrations++;
      if (status === 'cancelled') {
        stats.cancelled++;
        continue;
      }
      if (status === 'pre_reserved') stats.preReserved++;
      if (converted) stats.converted++;
      const users = seen.get(stats)!;
      const previous = users.get(user) ?? 0;
      if (!previous) stats.participants++;
      if (previous === 1) stats.returning++;
      users.set(user, previous + 1);
    }
  }
  for (const row of enrollments) {
    count(event, String(row.user), row.status, eventInterest.has(row.event + ':' + row.user));
  }
  for (const row of bookings) {
    count(trip, String(row.user), row.status, tripInterest.has(row.trip + ':' + row.user));
  }
  return res.json({ all, event, trip, cancelledEvents: events.length - published.length });
}
