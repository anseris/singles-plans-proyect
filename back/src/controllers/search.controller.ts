import type { NextFunction, Response } from 'express';
import mongoose from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Enrollment, occupiedSeats } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { Group } from '../models/group.model.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { User } from '../models/user.model.js';
import { Waitlist } from '../models/waitlist.model.js';
import { getHiddenUserIdsForViewer } from '../services/user-blocks.js';
import { published } from '../services/trip-departures.js';
import { normalizeText, tokenizeQuery } from '../services/text-search.js';
import { getGroupRatingSummaries } from './reviews.controller.js';

type SearchKind = 'event' | 'group' | 'trip';

interface SearchItem {
  kind: SearchKind;
  score: number;
  date: number;
  payload: Record<string, unknown>;
}

const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 50;

function parseKind(value: unknown): SearchKind[] {
  if (value === 'events' || value === 'event') return ['event'];
  if (value === 'groups' || value === 'group') return ['group'];
  if (value === 'trips' || value === 'trip') return ['trip'];
  return ['event', 'group', 'trip'];
}

function parsePositiveInt(value: unknown, fallback: number): number {
  const raw = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN;
  if (!Number.isInteger(raw) || raw < 1) return fallback;
  return raw;
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function scoreText(tokens: string[], fields: Array<string | undefined | null>): number {
  if (!tokens.length) return 0;
  const normalizedFields = fields.map((field) => normalizeText(field));
  const haystack = normalizedFields.join(' ');
  if (!tokens.every((token) => haystack.includes(token))) return -1;
  let score = 1;
  const title = normalizedFields[0] ?? '';
  for (const token of tokens) {
    if (title.includes(token)) score += 3;
    if (title.startsWith(token)) score += 2;
  }
  return score;
}

function withinDateRange(dateValue: unknown, from: Date | null, to: Date | null): boolean {
  if (!from && !to) return true;
  const time = new Date(String(dateValue ?? '')).getTime();
  if (Number.isNaN(time)) return false;
  if (from && time < from.getTime()) return false;
  if (to) {
    const end = new Date(to);
    end.setHours(23, 59, 59, 999);
    if (time > end.getTime()) return false;
  }
  return true;
}

function matchesCity(tokens: string[], cityQuery: string, ...fields: Array<string | undefined | null>): boolean {
  if (cityQuery) {
    const normalizedCity = normalizeText(cityQuery);
    const ok = fields.some((field) => normalizeText(field).includes(normalizedCity));
    if (!ok) return false;
  }
  return tokens.length ? true : true;
}

async function searchEvents(req: AuthenticatedRequest, tokens: string[], city: string, dateFrom: Date | null, dateTo: Date | null): Promise<SearchItem[]> {
  const filter: Record<string, unknown> = {
    status: { $in: ['published', 'cancelled'] },
    startsAt: { $gte: new Date() },
  };
  if (dateFrom || dateTo) {
    const startsAt: Record<string, Date> = { '$gte': dateFrom && dateFrom > new Date() ? dateFrom : new Date() };
    if (dateTo) {
      const end = new Date(dateTo);
      end.setHours(23, 59, 59, 999);
      startsAt['$lte'] = end;
    }
    filter['startsAt'] = startsAt;
  }

  const events = await Event.find(filter).populate('group', 'name city status').sort({ startsAt: 1 }).lean();
  const hiddenIds = req.auth?.userId ? await getHiddenUserIdsForViewer(req.auth.userId) : new Set<string>();
  const hiddenArray = [...hiddenIds];
  const eventIds = events.map((event) => event._id);
  const [counts, enrolledEventIds, hiddenCounts] = await Promise.all([
    Enrollment.aggregate([
      { $match: { event: { $in: eventIds }, status: { $ne: 'cancelled' } } },
      { $group: { _id: '$event', count: occupiedSeats } },
    ]),
    req.auth?.userId
      ? Enrollment.find({ user: req.auth.userId, event: { $in: eventIds }, status: { $ne: 'cancelled' } }).distinct('event')
      : Promise.resolve([]),
    hiddenArray.length
      ? Enrollment.aggregate([
          { $match: { event: { $in: eventIds }, status: { $ne: 'cancelled' }, user: { $in: hiddenArray.map((id) => new mongoose.Types.ObjectId(id)) } } },
          { $group: { _id: '$event', count: occupiedSeats } },
        ])
      : Promise.resolve([]),
  ]);

  const countByEvent = new Map(counts.map((entry) => [String(entry['_id']), entry['count'] as number]));
  const hiddenByEvent = new Map((hiddenCounts as Array<{ _id: unknown; count: number }>).map((entry) => [String(entry['_id']), entry.count]));
  const enrolledEventSet = new Set(enrolledEventIds.map(String));
  const cityNeedle = normalizeText(city);

  const items: SearchItem[] = [];
  for (const event of events) {
    const group = event.group as { name?: string; city?: string } | null;
    if (cityNeedle) {
      const locationHaystack = normalizeText([event.location, event.meetingPoint?.name, event.meetingPoint?.address, group?.city].join(' '));
      if (!locationHaystack.includes(cityNeedle)) continue;
    }
    const score = scoreText(tokens, [
      event.title,
      event.description,
      event.location,
      event.meetingPoint?.name,
      event.meetingPoint?.address,
      group?.name,
      group?.city,
      ...(event.interests ?? []),
    ]);
    if (score < 0) continue;
    const id = String(event._id);
    items.push({
      kind: 'event',
      score,
      date: new Date(event.startsAt).getTime(),
      payload: {
        ...event,
        enrolledCount: Math.max(0, (countByEvent.get(id) ?? 0) - (hiddenByEvent.get(id) ?? 0)),
        isEnrolled: enrolledEventSet.has(id),
        kind: 'event',
      },
    });
  }
  return items;
}

async function searchGroups(_req: AuthenticatedRequest, tokens: string[], city: string): Promise<SearchItem[]> {
  const groups = await Group.find().select('name description city ageRange imageUrl interests status createdAt').sort({ createdAt: -1 }).lean();
  const summaries = await getGroupRatingSummaries(groups.map((group) => group._id as mongoose.Types.ObjectId));
  const cityNeedle = normalizeText(city);
  const items: SearchItem[] = [];
  for (const group of groups) {
    if (cityNeedle && !normalizeText(group.city).includes(cityNeedle)) continue;
    const score = scoreText(tokens, [group.name, group.description, group.city, ...(group.interests ?? [])]);
    if (score < 0) continue;
    const summary = summaries.get(String(group._id));
    items.push({
      kind: 'group',
      score,
      date: new Date(group.createdAt).getTime(),
      payload: {
        ...group,
        ratingAverage: summary?.averageRating ?? 0,
        ratingCount: summary?.reviewCount ?? 0,
        kind: 'group',
      },
    });
  }
  return items;
}

async function searchTrips(tokens: string[], city: string, dateFrom: Date | null, dateTo: Date | null): Promise<SearchItem[]> {
  const filter: Record<string, unknown> = { ...published, startsAt: { $gte: new Date() } };
  if (dateFrom || dateTo) {
    const startsAt: Record<string, Date> = { '$gte': dateFrom && dateFrom > new Date() ? dateFrom : new Date() };
    if (dateTo) {
      const end = new Date(dateTo);
      end.setHours(23, 59, 59, 999);
      startsAt['$lte'] = end;
    }
    filter['startsAt'] = startsAt;
  }
  const trips = await Trip.find(filter).select('-createdBy').sort({ startsAt: 1, createdAt: -1 }).lean();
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
  const held = new Map(queues.map((row) => [row._id, row.entries.filter((entry) => !entry.expiresAt || +entry.expiresAt > now).length]));
  const cityNeedle = normalizeText(city);
  const items: SearchItem[] = [];
  for (const trip of trips) {
    if (cityNeedle && !normalizeText([trip.destination, trip.origin].join(' ')).includes(cityNeedle)) continue;
    const score = scoreText(tokens, [trip.title, trip.description, trip.destination, trip.origin, trip.category, ...(trip.interests ?? [])]);
    if (score < 0) continue;
    const count = counts.get(String(trip._id));
    const reserved = held.get('trips:' + trip._id) ?? 0;
    items.push({
      kind: 'trip',
      score,
      date: new Date(trip.startsAt).getTime(),
      payload: {
        ...trip,
        bookedCount: count?.confirmed ?? 0,
        availableSeats:
          trip.operation === 'closed' || trip.operation === 'cancelled'
            ? 0
            : Math.max(0, trip.capacity - (count?.taken ?? 0) - reserved),
        kind: 'trip',
      },
    });
  }
  return items;
}

export async function unifiedSearch(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const kinds = parseKind(req.query['type'] ?? req.query['kind']);
    const q = typeof req.query['q'] === 'string' ? req.query['q'] : '';
    const tokens = tokenizeQuery(q);
    const city = typeof req.query['city'] === 'string' ? req.query['city'].trim() : '';
    const dateFrom = parseDate(req.query['dateFrom'] ?? req.query['from']);
    const dateTo = parseDate(req.query['dateTo'] ?? req.query['to']);
    const page = parsePositiveInt(req.query['page'], 1);
    const limit = Math.min(parsePositiveInt(req.query['limit'], DEFAULT_LIMIT), MAX_LIMIT);

    const chunks = await Promise.all([
      kinds.includes('event') ? searchEvents(req, tokens, city, dateFrom, dateTo) : Promise.resolve([]),
      kinds.includes('group') ? searchGroups(req, tokens, city) : Promise.resolve([]),
      kinds.includes('trip') ? searchTrips(tokens, city, dateFrom, dateTo) : Promise.resolve([]),
    ]);

    const merged = chunks.flat().sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      // Dated items (events/trips) ascending by next date; groups fall back to newest first.
      if (a.kind !== 'group' && b.kind !== 'group') return a.date - b.date;
      if (a.kind === 'group' && b.kind === 'group') return b.date - a.date;
      return a.kind === 'group' ? 1 : -1;
    });

    const total = merged.length;
    const pages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, pages);
    const start = (safePage - 1) * limit;
    const items = merged.slice(start, start + limit).map((item) => item.payload);

    res.json({ items, total, page: safePage, limit, pages });
  } catch (error) {
    next(error);
  }
}
