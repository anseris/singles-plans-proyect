import { normalizeText } from '../../../shared/utils/text';
import type {
  EventItem,
  EventStatus,
  EventTimeOfDay,
  EventType,
} from '../models/event.model';

const eventTypeLabels: Record<EventType, string> = {
  excursion: 'excursión',
  trip: 'viaje',
  event: 'evento',
};

const eventStatusLabels: Record<EventStatus, string> = {
  draft: 'borrador',
  pending: 'pendiente',
  published: 'publicado',
  rejected: 'rechazado',
  cancelled: 'cancelado',
  archived: 'archivado',
};

const timeOfDayLabels: Record<EventTimeOfDay, string> = {
  afternoon: 'tarde',
  night: 'noche',
  'all-day': 'todo el día',
};

export interface EventFilters {
  search: string;
  location: string;
  meetingPoint: string;
  group: string;
  interests: string[];
  timeOfDay: EventTimeOfDay | '';
  minAge: number | null;
  maxAge: number | null;
  minPrice: number | null;
  maxPrice: number | null;
  fromDate: string;
  toDate: string;
  onlyAvailable: boolean;
}

export function emptyEventFilters(): EventFilters {
  return {
    search: '',
    location: '',
    meetingPoint: '',
    group: '',
    interests: [],
    timeOfDay: '',
    minAge: null,
    maxAge: null,
    minPrice: null,
    maxPrice: null,
    fromDate: '',
    toDate: '',
    onlyAvailable: false,
  };
}

function searchableText(event: EventItem): string {
  const placesLeft = Math.max(0, event.capacity - (event.enrolledCount ?? 0));
  return normalizeText(
    [
      event.title,
      event.description.replace(/<[^>]*>/g, ' '),
      eventTypeLabels[event.type] ?? event.type,
      event.location,
      event.meetingPoint?.name,
      event.meetingPoint?.address,
      event.group?.name,
      event.group?.city,
      event.group?.description,
      ...(event.interests ?? []),
      event.ageRange ? `${event.ageRange.min} ${event.ageRange.max} años` : '',
      event.timeOfDay ?? '',
      event.timeOfDay ? timeOfDayLabels[event.timeOfDay] : '',
      event.startsAt,
      event.endsAt,
      String(event.price),
      `${event.price} €`,
      String(event.capacity),
      String(event.enrolledCount ?? 0),
      String(placesLeft),
      'plazas libres',
      event.status,
      eventStatusLabels[event.status],
      event.isEnrolled ? 'inscrito apuntado' : '',
      event.featured ? 'destacado' : '',
      event.createdBy?.name,
    ].join(' '),
  );
}

function eventDate(event: EventItem): string {
  return new Date(event.startsAt).toISOString().slice(0, 10);
}

function matchesAge(event: EventItem, minAge: number | null, maxAge: number | null): boolean {
  const range = event.ageRange;
  if (!range) return true;
  const from = minAge ?? 18;
  const to = maxAge ?? 100;
  return range.max >= from && range.min <= to;
}

export function countActiveEventFilters(filters: EventFilters): number {
  let count = 0;
  if (filters.search.trim()) count += 1;
  if (filters.location) count += 1;
  if (filters.meetingPoint) count += 1;
  if (filters.group) count += 1;
  if (filters.interests.length > 0) count += 1;
  if (filters.timeOfDay) count += 1;
  if (filters.minAge !== null || filters.maxAge !== null) count += 1;
  if (filters.minPrice !== null || filters.maxPrice !== null) count += 1;
  if (filters.fromDate || filters.toDate) count += 1;
  if (filters.onlyAvailable) count += 1;
  return count;
}

/** Aplica a los eventos los mismos campos que se usan al crearlos. */
export function filterEvents(
  events: readonly EventItem[],
  filters: EventFilters,
): EventItem[] {
  const tokens = normalizeText(filters.search).split(/\s+/).filter(Boolean);
  const interests = filters.interests.map(normalizeText);
  const location = normalizeText(filters.location);
  const meetingPoint = normalizeText(filters.meetingPoint);
  const group = normalizeText(filters.group);
  const minPrice = filters.minPrice ?? 0;
  const maxPrice = filters.maxPrice ?? Number.POSITIVE_INFINITY;

  return events.filter((event) => {
    if (tokens.length) {
      const text = searchableText(event);
      if (!tokens.every(token => text.includes(token))) return false;
    }
    if (location && normalizeText(event.location) !== location) return false;
    if (meetingPoint && normalizeText(event.meetingPoint?.name) !== meetingPoint) return false;
    if (group && normalizeText(event.group?.name) !== group) return false;
    if (
      interests.length > 0 &&
      !interests.some((interest) => (event.interests ?? []).some((item) => normalizeText(item) === interest))
    ) {
      return false;
    }
    if (filters.timeOfDay && (event.timeOfDay ?? 'afternoon') !== filters.timeOfDay) return false;
    if (!matchesAge(event, filters.minAge, filters.maxAge)) return false;
    if (event.price < minPrice || event.price > maxPrice) return false;
    const date = eventDate(event);
    if (filters.fromDate && date < filters.fromDate) return false;
    if (filters.toDate && date > filters.toDate) return false;
    if (
      filters.onlyAvailable &&
      (event.capacity ?? 0) - (event.enrolledCount ?? 0) <= 0
    ) {
      return false;
    }
    return true;
  });
}
