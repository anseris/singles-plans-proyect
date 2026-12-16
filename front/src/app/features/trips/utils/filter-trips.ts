import { normalizeText } from '../../../shared/utils/text';
import type { TripItem } from '../models/trip.model';

export type TripSort =
  'date' | 'price-asc' | 'price-desc' | 'duration-asc' | 'duration-desc' | 'destination';

export interface TripFilters {
  category: string;
  season: string;
  destination: string;
  hotel: string;
  busProvince: string;
  busLocality: string;
  busStop: string;
  insurances: string[];
  minAge: number | null;
  maxAge: number | null;
  anyAge: boolean;
  minPrice: number | null;
  maxPrice: number | null;
  minDays: number | null;
  maxDays: number | null;
  fromDate: string;
  toDate: string;
  onlyBus: boolean;
  onlyCoordinator: boolean;
  sort: TripSort;
}

export function emptyTripFilters(): TripFilters {
  return {
    category: '',
    season: '',
    destination: '',
    hotel: '',
    busProvince: '',
    busLocality: '',
    busStop: '',
    insurances: [],
    minAge: null,
    maxAge: null,
    anyAge: false,
    minPrice: null,
    maxPrice: null,
    minDays: null,
    maxDays: null,
    fromDate: '',
    toDate: '',
    onlyBus: false,
    onlyCoordinator: false,
    sort: 'date',
  };
}

export function cloneTripFilters(filters: TripFilters): TripFilters {
  return { ...filters, insurances: [...filters.insurances] };
}

export function countActiveTripFilters(filters: TripFilters): number {
  let count = 0;
  if (filters.category) count += 1;
  if (filters.season) count += 1;
  if (filters.destination) count += 1;
  if (filters.hotel) count += 1;
  if (filters.busProvince) count += 1;
  if (filters.busLocality) count += 1;
  if (filters.busStop) count += 1;
  if (filters.insurances.length > 0) count += 1;
  if (filters.minAge !== null || filters.maxAge !== null || filters.anyAge) count += 1;
  if (filters.minPrice !== null || filters.maxPrice !== null) count += 1;
  if (filters.minDays !== null || filters.maxDays !== null) count += 1;
  if (filters.fromDate || filters.toDate) count += 1;
  if (filters.onlyBus) count += 1;
  if (filters.onlyCoordinator) count += 1;
  if (filters.sort !== 'date') count += 1;
  return count;
}

function tripDate(trip: TripItem): string {
  return new Date(trip.startsAt).toISOString().slice(0, 10);
}

function matchesAge(trip: TripItem, filters: TripFilters): boolean {
  if (filters.anyAge) return !trip.ageRange;
  if (filters.minAge === null && filters.maxAge === null) return true;
  if (!trip.ageRange) return true;
  const from = filters.minAge ?? 18;
  const to = filters.maxAge ?? 100;
  return trip.ageRange.max >= from && trip.ageRange.min <= to;
}

function matchesBus(trip: TripItem, filters: TripFilters): boolean {
  if (filters.onlyBus && !trip.bus?.enabled) return false;
  const province = normalizeText(filters.busProvince);
  const locality = normalizeText(filters.busLocality);
  const stop = normalizeText(filters.busStop);
  if (!province && !locality && !stop) return true;
  return (trip.bus?.stops ?? []).some(
    (item) =>
      (!province || normalizeText(item.province) === province) &&
      (!locality || normalizeText(item.locality) === locality) &&
      (!stop || normalizeText(item.location) === stop),
  );
}

function sortTrips(trips: TripItem[], sort: TripSort): TripItem[] {
  const sorted = [...trips];
  switch (sort) {
    case 'price-asc':
      return sorted.sort((a, b) => a.price - b.price);
    case 'price-desc':
      return sorted.sort((a, b) => b.price - a.price);
    case 'duration-asc':
      return sorted.sort((a, b) => a.days - b.days);
    case 'duration-desc':
      return sorted.sort((a, b) => b.days - a.days);
    case 'destination':
      return sorted.sort((a, b) =>
        normalizeText(a.destination).localeCompare(normalizeText(b.destination), 'es'),
      );
    default:
      return sorted.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  }
}

export function filterTrips(trips: readonly TripItem[], filters: TripFilters): TripItem[] {
  const category = normalizeText(filters.category);
  const season = normalizeText(filters.season);
  const destination = normalizeText(filters.destination);
  const hotel = normalizeText(filters.hotel);
  const insurances = filters.insurances.map(normalizeText);
  const filtered = trips.filter((trip) => {
    if (category && normalizeText(trip.category) !== category) return false;
    if (season && normalizeText(trip.season) !== season) return false;
    if (destination && normalizeText(trip.destination) !== destination) return false;
    if (hotel && normalizeText(trip.hotel?.name) !== hotel) return false;
    if (
      insurances.length > 0 &&
      !insurances.some((name) =>
        (trip.insurances ?? []).some((insurance) => normalizeText(insurance.name) === name),
      )
    ) {
      return false;
    }
    if (!matchesAge(trip, filters)) return false;
    if (filters.minPrice !== null && trip.price < filters.minPrice) return false;
    if (filters.maxPrice !== null && trip.price > filters.maxPrice) return false;
    if (filters.minDays !== null && trip.days < filters.minDays) return false;
    if (filters.maxDays !== null && trip.days > filters.maxDays) return false;
    const startsAt = tripDate(trip);
    if (filters.fromDate && startsAt < filters.fromDate) return false;
    if (filters.toDate && startsAt > filters.toDate) return false;
    if (filters.onlyCoordinator && !trip.coordinator) return false;
    return matchesBus(trip, filters);
  });

  return sortTrips(filtered, filters.sort);
}
