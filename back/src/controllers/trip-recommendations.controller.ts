import type { Response } from 'express';
import { bookingStatuses } from '../services/participation-metrics.js';
import mongoose from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Event } from '../models/event.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Group } from '../models/group.model.js';
import { GroupMembership } from '../models/group-membership.model.js';
import { bookable } from '../services/trip-departures.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { TripInterest } from '../models/trip-interest.model.js';
import { User } from '../models/user.model.js';
import { Waitlist } from '../models/waitlist.model.js';

function normalizeInterest(value: string): string {
  return value.trim().toLocaleLowerCase('es');
}

async function withAvailability<T extends { _id: mongoose.Types.ObjectId; capacity: number }>(trips: T[]) {
  if (!trips.length) return [];
  const ids = trips.map((trip) => trip._id);
  const [bookings, queues] = await Promise.all([
    TripBooking.aggregate<{ _id: mongoose.Types.ObjectId; confirmed: number; taken: number }>([
      { $match: { trip: { $in: ids }, status: { $in: ['active', 'pre_reserved'] } } },
      {
        $group: {
          _id: '$trip',
          confirmed: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
          taken: { $sum: 1 },
        },
      },
    ]),
    Waitlist.find({ _id: { $in: ids.map((id) => 'trips:' + id) } }).select('entries.expiresAt').lean(),
  ]);
  const counts = new Map(bookings.map((row) => [String(row._id), row]));
  const now = Date.now();
  const held = new Map(
    queues.map((row) => [
      row._id,
      row.entries.filter((entry) => !entry.expiresAt || +entry.expiresAt > now).length,
    ]),
  );
  return trips.map((trip) => {
    const count = counts.get(String(trip._id));
    const reserved = held.get('trips:' + trip._id) ?? 0;
    return {
      ...trip,
      bookedCount: count?.confirmed ?? 0,
      availableSeats: Math.max(0, trip.capacity - (count?.taken ?? 0) - reserved),
    };
  });
}

const weekendSlots = new Set(['sat-morning', 'sat-afternoon', 'sat-evening', 'sun-morning', 'sun-afternoon', 'sun-evening', 'weekends']);

function hasWeekendAvailability(availability: string[]) {
  return availability.some((slot) => weekendSlots.has(slot) || slot === 'any-day');
}

function availabilityReason(availability: string[], startsAt: Date) {
  if (!availability.length) return null;
  const day = startsAt.getUTCDay();
  const isWeekendTrip = day === 0 || day === 6;
  if (availability.includes('any-day')) return 'Encaja con tu disponibilidad.';
  if (isWeekendTrip && hasWeekendAvailability(availability)) return 'Encaja con tu disponibilidad de fin de semana.';
  return null;
}

async function userInterestProfile(userId: string) {
  const [user, memberships] = await Promise.all([
    User.findById(userId).select('interests availability').lean() as Promise<{ interests?: string[]; availability?: string[] } | null>,
    GroupMembership.find({ user: userId }).select('group').lean(),
  ]);

  const interests = new Set<string>();
  for (const interest of user?.interests ?? []) {
    const normalized = normalizeInterest(interest);
    if (normalized) interests.add(normalized);
  }
  const availability = [...new Set((user?.availability ?? []).filter((value): value is string => typeof value === 'string' && value.length > 0))];

  const groupIds = memberships.map((membership) => membership.group);
  if (!groupIds.length) {
    return { interests, availability };
  }

  const [groups, enrollments, createdEvents] = await Promise.all([
    Group.find({ _id: { $in: groupIds }, status: 'active' }).select('_id interests').lean(),
    Enrollment.find({ user: userId, status: 'active' }).select('event').lean(),
    Event.find({ createdBy: userId }).select('interests').lean(),
  ]);

  for (const group of groups) {
    for (const interest of group.interests ?? []) {
      const normalized = normalizeInterest(interest);
      if (normalized) interests.add(normalized);
    }
  }

  const eventIds = enrollments.map((enrollment) => enrollment.event);
  if (eventIds.length) {
    const events = await Event.find({ _id: { $in: eventIds } }).select('interests').lean();
    for (const event of events) {
      for (const interest of event.interests ?? []) {
        const normalized = normalizeInterest(interest);
        if (normalized) interests.add(normalized);
      }
    }
  }

  for (const event of createdEvents) {
    for (const interest of event.interests ?? []) {
      const normalized = normalizeInterest(interest);
      if (normalized) interests.add(normalized);
    }
  }

  return { interests, availability };
}

export async function listRecommendedTrips(req: AuthenticatedRequest, res: Response): Promise<void> {
  const userId = req.auth!.userId;
  const { interests, availability } = await userInterestProfile(userId);
  if (!interests.size) {
    res.json([]);
    return;
  }

  const now = new Date();
  const [trips, myInterests, myBookings] = await Promise.all([
    Trip.find({ ...bookable, startsAt: { $gte: now } }).select('-createdBy -coordinatorContact').sort({ startsAt: 1 }).lean(),
    TripInterest.find({ user: userId }).select('trip').lean(),
    TripBooking.find({ user: userId, status: { $in: ['active', 'pre_reserved'] } }).select('trip status').lean(),
  ]);

  const interestedIds = new Set(myInterests.map((item) => String(item.trip)));
  const bookedStatus = new Map(myBookings.map((item) => [String(item.trip), item.status]));

  const recommended = (await withAvailability(trips))
    .map((trip) => {
      const tripInterests = (trip.interests ?? []).map(normalizeInterest).filter(Boolean);
      const matchedInterests = [...new Set(tripInterests.filter((interest) => interests.has(interest)))];
      const reasons: string[] = [];
      if (matchedInterests.length) {
        const label = matchedInterests.slice(0, 3).join(', ');
        reasons.push(`Coincide con tus intereses: ${label}.`);
      }
      const timing = availabilityReason(availability, trip.startsAt);
      if (timing) reasons.push(timing);
      return {
        ...trip,
        matchedInterests,
        matchCount: matchedInterests.length,
        reasons,
        interested: interestedIds.has(String(trip._id)),
        myBookingStatus: bookedStatus.get(String(trip._id)) ?? null,
      };
    })
    .filter((trip) => trip.matchCount > 0)
    .sort((a, b) => b.matchCount - a.matchCount || +new Date(a.startsAt) - +new Date(b.startsAt))
    .slice(0, 12);

  res.json(recommended);
}

export async function listMyTripInterests(req: AuthenticatedRequest, res: Response): Promise<void> {
  const items = await TripInterest.find({ user: req.auth!.userId }).select('trip').lean();
  res.json(items.map((item) => String(item.trip)));
}

export async function expressTripInterest(req: AuthenticatedRequest, res: Response): Promise<void> {
  const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
  if (!mongoose.isValidObjectId(id)) {
    res.status(404).json({ message: 'No se encontró el viaje.' });
    return;
  }
  const trip = await Trip.findOne({ _id: id, ...bookable }).select('_id startsAt').lean();
  if (!trip) {
    res.status(404).json({ message: 'No se encontró el viaje.' });
    return;
  }
  if (trip.startsAt.getTime() <= Date.now()) {
    res.status(409).json({ message: 'Este viaje ya ha comenzado.' });
    return;
  }
  await TripInterest.updateOne(
    { trip: trip._id, user: req.auth!.userId },
    { $setOnInsert: { trip: trip._id, user: req.auth!.userId } },
    { upsert: true },
  );
  res.sendStatus(204);
}

export async function removeTripInterest(req: AuthenticatedRequest, res: Response): Promise<void> {
  const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
  if (!mongoose.isValidObjectId(id)) {
    res.status(404).json({ message: 'No se encontró el viaje.' });
    return;
  }
  await TripInterest.deleteOne({ trip: id, user: req.auth!.userId });
  res.sendStatus(204);
}

export async function listTripConversions(_req: AuthenticatedRequest, res: Response): Promise<void> {
  const trips = await Trip.find().select('_id title destination startsAt interests capacity').sort({ startsAt: -1 }).lean();
  if (!trips.length) {
    res.json([]);
    return;
  }
  const ids = trips.map((trip) => trip._id);
  const [interests, bookings] = await Promise.all([
    TripInterest.find({ trip: { $in: ids } }).select('trip user').lean(),
    TripBooking.find({ trip: { $in: ids }, status: { $in: [...bookingStatuses] } }).select('trip user status').lean(),
  ]);

  const interestedByTrip = new Map<string, Set<string>>();
  for (const item of interests) {
    const key = String(item.trip);
    const set = interestedByTrip.get(key) ?? new Set<string>();
    set.add(String(item.user));
    interestedByTrip.set(key, set);
  }
  const bookedByTrip = new Map<string, Set<string>>();
  for (const item of bookings) {
    const key = String(item.trip);
    const set = bookedByTrip.get(key) ?? new Set<string>();
    set.add(String(item.user));
    bookedByTrip.set(key, set);
  }

  res.json(
    trips.map((trip) => {
      const key = String(trip._id);
      const interestedUsers = interestedByTrip.get(key) ?? new Set<string>();
      const bookedUsers = bookedByTrip.get(key) ?? new Set<string>();
      let converted = 0;
      for (const user of interestedUsers) {
        if (bookedUsers.has(user)) converted += 1;
      }
      return {
        _id: key,
        title: trip.title,
        destination: trip.destination,
        startsAt: trip.startsAt,
        interests: trip.interests ?? [],
        interestedCount: interestedUsers.size,
        bookedCount: bookedUsers.size,
        convertedCount: converted,
      };
    }),
  );
}
