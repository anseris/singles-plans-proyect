import {
  EVENT_DESCRIPTION_MAX,
  descriptionTextLength,
  sanitizeDescription,
} from './description.js';

import { operations, publications } from '../models/trip.model.js';

const MAX_IMAGE_LENGTH = 8_000_000;
const MAX_TRIP_DAYS = 60;
const MAX_BUS_STOPS = 30;
const MAX_INSURANCE_COVERAGES = 20;
const MAX_TRIP_INSURANCES = 20;

function tripDayCount(startsAt: Date, endsAt: Date): number {
  const startDay = Date.UTC(startsAt.getFullYear(), startsAt.getMonth(), startsAt.getDate());
  const endDay = Date.UTC(endsAt.getFullYear(), endsAt.getMonth(), endsAt.getDate());
  return Math.round((endDay - startDay) / 86_400_000) + 1;
}

export interface TripInputFields {
  publication?: typeof publications[number];
  operation?: typeof operations[number] | null;
  origin?: string;
  modality?: string;
  title: string;
  description: string;
  category: string;
  season: string;
  destination: string;
  interests: string[];
  startsAt: Date;
  endsAt: Date;
  days: number;
  price: number;
  capacity: number;
  imageUrl: string;
  detailImageUrl: string;
  itinerary: Array<{ title: string; description: string; imageUrl: string }>;
  moreInfo: { offers: string; includes: string; excludes: string };
  hotel: {
    name: string;
    description: string;
    imageUrl: string;
    location: string;
    latitude: number | null;
    longitude: number | null;
    website: string;
  };
  insurances: Array<{ id: string; name: string; price: number; coverage: string[] }>;
  ageRange: { min: number; max: number } | null;
  cancellationPolicy: string;
  bus: {
    enabled: boolean;
    stops: Array<{
      province: string;
      locality: string;
      location: string;
      latitude: number | null;
      longitude: number | null;
      price: number;
    }>;
  };
  rooming: {
    enabled: boolean;
    single: { supplement: number; available: number };
    shared: { supplement: number; available: number };
  };
  coordinator: boolean;
  coordinatorContact: { name: string; phone: string; email: string };
}

/**
 * Valida y normaliza el formulario completo de viaje. Los campos nuevos son
 * opcionales para no romper los viajes creados con el formulario antiguo.
 */
export function parseTripInput(input: Record<string, unknown>): {
  valid: boolean;
  fields: TripInputFields;
} {
  let valid = true;
  const extra: Partial<Pick<TripInputFields, 'publication' | 'operation' | 'origin' | 'modality'>> = {};
  if ('publication' in input) {
    const value = publications.find(key => input.publication === key);
    if (value) extra.publication = value;
    else valid = false;
  }
  if ('operation' in input) {
    const value = operations.find(key => input.operation === key);
    if (value || input.operation === null) extra.operation = value ?? null;
    else valid = false;
  }
  for (const key of ['origin', 'modality'] as const) {
    if (!(key in input)) continue;
    const value = input[key];
    if (typeof value !== 'string' || value.trim().length > (key === 'origin' ? 160 : 100)) valid = false;
    else extra[key] = value.trim();
  }

  const text = (value: unknown, maxLength: number, required = false): string => {
    if (typeof value !== 'string') {
      if (required) valid = false;
      return '';
    }
    const trimmed = value.trim();
    if (!trimmed) {
      if (required) valid = false;
      return '';
    }
    if (trimmed.length > maxLength) {
      valid = false;
      return '';
    }
    return trimmed;
  };

  const richText = (value: unknown, maxLength: number, required = false): string => {
    if (value === undefined || value === null || value === '') {
      if (required) valid = false;
      return '';
    }
    if (typeof value !== 'string') {
      valid = false;
      return '';
    }
    const sanitized = sanitizeDescription(value);
    if (!sanitized) {
      if (required) valid = false;
      return '';
    }
    if (descriptionTextLength(sanitized) > maxLength) {
      valid = false;
      return '';
    }
    return sanitized;
  };

  const image = (value: unknown): string => {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') {
      valid = false;
      return '';
    }
    const trimmed = value.trim();
    if (trimmed.length > MAX_IMAGE_LENGTH) {
      valid = false;
      return '';
    }
    return trimmed;
  };

  const coordinate = (value: unknown, min: number, max: number): number | null => {
    if (value === undefined || value === null || value === '') return null;
    const number = Number(value);
    if (!Number.isFinite(number) || number < min || number > max) {
      valid = false;
      return null;
    }
    return number;
  };

  const finiteNumber = (value: unknown, min: number, max: number): number => {
    const number = Number(value);
    if (!Number.isFinite(number) || number < min || number > max) {
      valid = false;
      return 0;
    }
    return number;
  };

  const integerNumber = (value: unknown, min: number, max: number): number => {
    const number = Number(value);
    if (!Number.isInteger(number) || number < min || number > max) {
      valid = false;
      return min;
    }
    return number;
  };

  const website = (value: unknown): string => {
    const raw = text(value, 500);
    if (!raw) return '';
    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      const url = new URL(normalized);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        valid = false;
        return '';
      }
      return normalized;
    } catch {
      valid = false;
      return '';
    }
  };

  const title = text(input['title'], 120, true);
  const description = richText(input['description'], EVENT_DESCRIPTION_MAX, true);
  const category = text(input['category'], 80);
  const season = text(input['season'], 80);
  const destination = text(input['destination'], 160, true);
  const interests = Array.isArray(input['interests'])
    ? [...new Set(input['interests']
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item.length > 0 && item.length <= 40))].slice(0, 20)
    : [];
  const startsAt = new Date(String(input['startsAt'] ?? ''));
  const endsAt = new Date(String(input['endsAt'] ?? ''));
  if (
    !Number.isFinite(startsAt.getTime()) ||
    !Number.isFinite(endsAt.getTime()) ||
    startsAt >= endsAt
  ) {
    valid = false;
  }
  const computedDays =
    Number.isFinite(startsAt.getTime()) && Number.isFinite(endsAt.getTime()) && startsAt < endsAt
      ? tripDayCount(startsAt, endsAt)
      : 1;
  if (computedDays < 1 || computedDays > MAX_TRIP_DAYS) valid = false;

  const price = finiteNumber(input['price'], 0, Number.MAX_SAFE_INTEGER);
  const capacity = integerNumber(input['capacity'], 1, 10_000);

  const rawItinerary = Array.isArray(input['itinerary']) ? input['itinerary'] : [];
  if (rawItinerary.length > MAX_TRIP_DAYS) valid = false;
  const itinerary = rawItinerary.slice(0, MAX_TRIP_DAYS).map((value) => {
    const day =
      typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
    return {
      title: text(day['title'], 160),
      description: richText(day['description'], EVENT_DESCRIPTION_MAX),
      imageUrl: image(day['imageUrl']),
    };
  });

  const rawMoreInfo =
    typeof input['moreInfo'] === 'object' && input['moreInfo'] !== null
      ? (input['moreInfo'] as Record<string, unknown>)
      : {};
  const moreInfo = {
    offers: richText(rawMoreInfo['offers'], EVENT_DESCRIPTION_MAX),
    includes: richText(rawMoreInfo['includes'], EVENT_DESCRIPTION_MAX),
    excludes: richText(rawMoreInfo['excludes'], EVENT_DESCRIPTION_MAX),
  };

  const rawHotel =
    typeof input['hotel'] === 'object' && input['hotel'] !== null
      ? (input['hotel'] as Record<string, unknown>)
      : {};
  const hotel = {
    name: text(rawHotel['name'], 160),
    description: richText(rawHotel['description'], EVENT_DESCRIPTION_MAX),
    imageUrl: image(rawHotel['imageUrl']),
    location: text(rawHotel['location'], 300),
    latitude: coordinate(rawHotel['latitude'], -90, 90),
    longitude: coordinate(rawHotel['longitude'], -180, 180),
    website: website(rawHotel['website']),
  };

  const rawInsurancesSource =
    input['insurances'] !== undefined
      ? input['insurances']
      : input['insurance'] !== undefined && input['insurance'] !== null
        ? [input['insurance']]
        : [];
  const rawInsurances = Array.isArray(rawInsurancesSource) ? rawInsurancesSource : [];
  if (rawInsurances.length > MAX_TRIP_INSURANCES) valid = false;
  const insurances = rawInsurances
    .slice(0, MAX_TRIP_INSURANCES)
    .map((value) => {
      const insuranceValue =
        typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
      const id = text(insuranceValue['id'], 60, true);
      const name = text(insuranceValue['name'], 120, true);
      const insurancePrice = finiteNumber(
        insuranceValue['price'],
        0,
        Number.MAX_SAFE_INTEGER,
      );
      const coverageInput = Array.isArray(insuranceValue['coverage'])
        ? insuranceValue['coverage']
        : [];
      if (coverageInput.length > MAX_INSURANCE_COVERAGES) valid = false;
      const coverage = coverageInput
        .slice(0, MAX_INSURANCE_COVERAGES)
        .map((item) => richText(item, EVENT_DESCRIPTION_MAX))
        .filter((item) => item.length > 0);
      return id && name ? { id, name, price: insurancePrice, coverage } : null;
    })
    .filter(
      (item): item is { id: string; name: string; price: number; coverage: string[] } =>
        item !== null,
    );

  let ageRange: TripInputFields['ageRange'] = null;
  const rawAgeRange = input['ageRange'];
  if (rawAgeRange !== undefined && rawAgeRange !== null) {
    const range =
      typeof rawAgeRange === 'object' ? (rawAgeRange as Record<string, unknown>) : {};
    const min = Number(range['min']);
    const max = Number(range['max']);
    if (
      Number.isInteger(min) &&
      Number.isInteger(max) &&
      min >= 18 &&
      max <= 100 &&
      min <= max
    ) {
      ageRange = { min, max };
    } else {
      valid = false;
    }
  }

  const cancellationPolicy = richText(input['cancellationPolicy'], EVENT_DESCRIPTION_MAX);

  const rawBus =
    typeof input['bus'] === 'object' && input['bus'] !== null
      ? (input['bus'] as Record<string, unknown>)
      : {};
  const busEnabled = rawBus['enabled'] === true;
  const rawStops = Array.isArray(rawBus['stops']) ? rawBus['stops'] : [];
  if (rawStops.length > MAX_BUS_STOPS) valid = false;
  if (busEnabled && rawStops.length === 0) valid = false;
  const stops = busEnabled
    ? rawStops.slice(0, MAX_BUS_STOPS).map((value) => {
        const stop =
          typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
        return {
          province: text(stop['province'], 120, true),
          locality: text(stop['locality'], 160, true),
          location: text(stop['location'], 300, true),
          latitude: coordinate(stop['latitude'], -90, 90),
          longitude: coordinate(stop['longitude'], -180, 180),
          price: finiteNumber(stop['price'], 0, Number.MAX_SAFE_INTEGER),
        };
      })
    : [];

  const rawRooming =
    typeof input['rooming'] === 'object' && input['rooming'] !== null
      ? (input['rooming'] as Record<string, unknown>)
      : {};
  const roomingEnabled = rawRooming['enabled'] === true;
  const rawSingle =
    typeof rawRooming['single'] === 'object' && rawRooming['single'] !== null
      ? (rawRooming['single'] as Record<string, unknown>)
      : {};
  const rawShared =
    typeof rawRooming['shared'] === 'object' && rawRooming['shared'] !== null
      ? (rawRooming['shared'] as Record<string, unknown>)
      : {};
  const roomNumber = (value: unknown, min: number, max: number, integer: boolean): number => {
    if (value === undefined || value === null || value === '') return 0;
    const number = Number(value);
    if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) {
      valid = false;
      return 0;
    }
    return number;
  };
  const singleSupplement = roomNumber(rawSingle['supplement'], 0, 100_000, false);
  const singleAvailable = roomNumber(rawSingle['available'], 0, 10_000, true);
  const sharedSupplement = roomNumber(rawShared['supplement'], 0, 100_000, false);
  const sharedAvailable = roomNumber(rawShared['available'], 0, 10_000, true);
  if (roomingEnabled && singleAvailable <= 0 && sharedAvailable <= 0) valid = false;

  const coordinator = input['coordinator'] === true;
  const rawContact =
    typeof input['coordinatorContact'] === 'object' && input['coordinatorContact'] !== null
      ? (input['coordinatorContact'] as Record<string, unknown>)
      : {};
  const coordinatorContact = coordinator
    ? {
        name: text(rawContact['name'], 120),
        phone: text(rawContact['phone'], 30),
        email: text(rawContact['email'], 160).toLowerCase(),
      }
    : { name: '', phone: '', email: '' };
  if (coordinatorContact.phone && !/^[+()\d\s.-]{6,30}$/.test(coordinatorContact.phone)) valid = false;
  if (coordinatorContact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(coordinatorContact.email)) valid = false;

  return {
    valid,
    fields: {
      ...extra,
      title,
      description,
      category,
      season,
      destination,
      interests,
      startsAt,
      endsAt,
      days: computedDays,
      price,
      capacity,
      imageUrl: image(input['imageUrl']),
      detailImageUrl: image(input['detailImageUrl']),
      itinerary,
      moreInfo,
      hotel,
      insurances,
      ageRange,
      cancellationPolicy,
      bus: { enabled: busEnabled, stops },
      rooming: {
        enabled: roomingEnabled,
        single: { supplement: singleSupplement, available: singleAvailable },
        shared: { supplement: sharedSupplement, available: sharedAvailable },
      },
      coordinator,
      coordinatorContact,
    },
  };
}
