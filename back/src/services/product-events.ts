import { randomUUID } from 'node:crypto';
import type { Types } from 'mongoose';
import { Event } from '../models/event.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { TripInterest } from '../models/trip-interest.model.js';
import { activeEnrollment, attendanceFields, bookingStatuses } from './participation-metrics.js';
import { published } from './trip-departures.js';

export const day = 86400000;
export const week = 7 * day;
export function monday(date: Date) {
  return (
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) -
    ((date.getUTCDay() + 6) % 7) * day
  );
}

type Account = { _id: Types.ObjectId; createdAt: Date };
type Action =
  | 'signup'
  | 'enrolled'
  | 'booked'
  | 'interest'
  | 'converted'
  | 'present'
  | 'absent'
  | 'unrecorded'
  | 'cancelled'
  | 'missing';
export interface ProductEvent {
  actor: string;
  cohort: number;
  action: Action;
  subject: string;
  ageDays: number | null;
}

function valid(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Proyección efímera. Los seudónimos solo enlazan operaciones del mismo lote.
// Ningún identificador original, texto libre o instante individual sale de esta función.
export async function productEvents(accounts: Account[], now: Date): Promise<ProductEvent[]> {
  const members = new Map(accounts.map((a) => [String(a._id), a]));
  const user = { $in: accounts.map((a) => a._id) };
  const [seats, interests, bookings] = await Promise.all([
    Enrollment.find({ user }).select('user event status activeSince createdAt checkedIn absent').lean(),
    TripInterest.find({ user }).select('user trip createdAt').lean(),
    TripBooking.find({ user }).select('user trip status activeSince createdAt').lean(),
  ]);
  const [events, trips] = await Promise.all([
    Event.find({ _id: { $in: seats.map((s) => s.event) }, status: 'published' })
      .select('createdBy endsAt')
      .lean(),
    Trip.find({
      _id: { $in: [...interests, ...bookings].map((b) => b.trip) },
      ...published,
      operation: { $ne: 'cancelled' },
    })
      .select('createdBy')
      .lean(),
  ]);
  const eventById = new Map(events.map((e) => [String(e._id), e]));
  const tripById = new Map(trips.map((t) => [String(t._id), t]));
  const pseudonyms = new Map<string, string>();
  function alias(key: string) {
    if (!pseudonyms.has(key)) pseudonyms.set(key, randomUUID());
    return pseudonyms.get(key)!;
  }
  const output: ProductEvent[] = [];
  function record(person: Types.ObjectId, action: Action, subject: string, at: unknown) {
    const member = members.get(String(person));
    if (!member || !valid(member.createdAt) || member.createdAt > now) return;
    const ageDays =
      valid(at) && at >= member.createdAt && at <= now ? Math.floor((+at - +member.createdAt) / day) : null;
    if (ageDays !== null && ageDays >= 30) return;
    output.push({
      actor: alias('user:' + person),
      cohort: monday(member.createdAt),
      action: ageDays === null ? 'missing' : action,
      subject: alias(subject),
      ageDays,
    });
  }
  for (const a of accounts) record(a._id, 'signup', 'signup', a.createdAt);
  for (const seat of seats) {
    const event = eventById.get(String(seat.event));
    if (!event || String(event.createdBy) === String(seat.user)) continue;
    const key = 'event:' + seat.event;
    const since = seat.activeSince ?? seat.createdAt;
    if (seat.status === 'cancelled') {
      record(seat.user, 'cancelled', key, since);
      continue;
    }
    if (seat.status !== activeEnrollment.status) {
      record(seat.user, 'missing', key, null);
      continue;
    }
    record(seat.user, 'enrolled', key, since);
    if (!valid(event.endsAt) || (valid(since) && event.endsAt < since)) {
      record(seat.user, 'missing', key, null);
      continue;
    }
    if (event.endsAt > now) continue;
    const present = seat[attendanceFields.present] === true;
    const absent = seat[attendanceFields.absent] === true;
    record(seat.user, present === absent ? 'unrecorded' : present ? 'present' : 'absent', key, event.endsAt);
  }

  const reservation = new Map(bookings.map((b) => [b.user + ':' + b.trip, b]));
  for (const b of bookings) {
    const trip = tripById.get(String(b.trip));
    if (!trip || String(trip.createdBy) === String(b.user)) continue;
    const key = 'trip:' + b.trip;
    if (b.status === 'cancelled') record(b.user, 'cancelled', key, b.activeSince ?? b.createdAt);
    else if (bookingStatuses.some((s) => s === b.status))
      record(b.user, 'booked', key, b.activeSince ?? b.createdAt);
    else record(b.user, 'missing', key, null);
  }
  for (const interest of interests) {
    const trip = tripById.get(String(interest.trip));
    if (!trip || String(trip.createdBy) === String(interest.user)) continue;
    const key = 'trip:' + interest.trip;
    const b = reservation.get(interest.user + ':' + interest.trip);
    const since = b?.activeSince ?? b?.createdAt;
    const signup = members.get(String(interest.user))?.createdAt;
    if (
      b &&
      b.status !== 'cancelled' &&
      (!valid(since) ||
        !valid(signup) ||
        since < signup ||
        since > now ||
        !bookingStatuses.some((s) => s === b.status))
    ) {
      // Sin fecha o estado no sabemos si la reserva siguió al interés.
      continue;
    }
    record(interest.user, 'interest', key, interest.createdAt);
    if (
      b &&
      b.status !== 'cancelled' &&
      valid(since) &&
      valid(interest.createdAt) &&
      since >= interest.createdAt
    ) {
      record(interest.user, 'converted', key, since);
    }
  }
  return output;
}
