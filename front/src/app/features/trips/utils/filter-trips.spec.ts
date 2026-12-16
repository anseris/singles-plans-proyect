import type { TripItem } from '../models/trip.model';
import {
  cloneTripFilters,
  countActiveTripFilters,
  emptyTripFilters,
  filterTrips,
} from './filter-trips';

function trip(overrides: Partial<TripItem> = {}): TripItem {
  return {
    _id: 'trip-1',
    title: 'Escapada a la sierra',
    description: 'Una ruta de tres días.',
    category: 'Excursiones',
    season: 'Invierno',
    destination: 'Ávila',
    startsAt: '2026-12-20T09:00:00Z',
    endsAt: '2026-12-22T18:00:00Z',
    days: 3,
    price: 120,
    capacity: 20,
    imageUrl: '',
    detailImageUrl: '',
    itinerary: [],
    moreInfo: { offers: '', includes: '', excludes: '' },
    hotel: {
      name: 'Hotel Central',
      description: '',
      imageUrl: '',
      location: 'Ávila',
      latitude: null,
      longitude: null,
      website: '',
    },
    insurances: [{ id: 'i1', name: 'Asistencia médica', price: 8, coverage: [] }],
    ageRange: { min: 25, max: 45 },
    cancellationPolicy: '',
    bus: {
      enabled: true,
      stops: [
        {
          province: 'Madrid',
          locality: 'Móstoles',
          location: 'Estación de autobuses',
          latitude: null,
          longitude: null,
          price: 0,
        },
      ],
    },
    coordinator: true,
    createdAt: '2026-11-01T09:00:00Z',
    ...overrides,
  };
}

describe('filterTrips', () => {
  it('devuelve todos los viajes ordenados por fecha con los filtros vacíos', () => {
    const early = trip({ _id: 'early', startsAt: '2026-12-19T09:00:00Z' });
    const late = trip({ _id: 'late', startsAt: '2026-12-25T09:00:00Z' });
    expect(filterTrips([late, early], emptyTripFilters()).map((item) => item._id)).toEqual([
      'early',
      'late',
    ]);
    expect(filterTrips([trip({ days: 0 })], emptyTripFilters())).toHaveLength(1);
  });

  it('filtra por época del año sin distinguir acentos', () => {
    const base = emptyTripFilters();
    expect(filterTrips([trip()], { ...base, season: 'invierno' })).toHaveLength(1);
    expect(filterTrips([trip()], { ...base, season: 'verano' })).toHaveLength(0);
  });

  it('filtra por categoría, destino, alojamiento y seguros sin distinguir acentos', () => {
    const base = emptyTripFilters();
    expect(filterTrips([trip()], { ...base, category: 'excursiones' })).toHaveLength(1);
    expect(filterTrips([trip()], { ...base, destination: 'avila' })).toHaveLength(1);
    expect(filterTrips([trip()], { ...base, hotel: 'hotel central' })).toHaveLength(1);
    expect(filterTrips([trip()], { ...base, insurances: ['asistencia medica'] })).toHaveLength(1);
    expect(filterTrips([trip()], { ...base, insurances: ['Cancelación'] })).toHaveLength(0);
  });

  it('filtra por provincia, localidad y parada de autobús', () => {
    const base = emptyTripFilters();
    expect(filterTrips([trip()], { ...base, busProvince: 'Madrid' })).toHaveLength(1);
    expect(filterTrips([trip()], { ...base, busLocality: 'mostoles' })).toHaveLength(1);
    expect(filterTrips([trip()], { ...base, busStop: 'Estación de autobuses' })).toHaveLength(1);
    expect(filterTrips([trip()], { ...base, busProvince: 'Barcelona' })).toHaveLength(0);
    expect(
      filterTrips([trip({ bus: { enabled: false, stops: [] } })], {
        ...base,
        onlyBus: true,
      }),
    ).toHaveLength(0);
  });

  it('respeta el solapamiento de edades y los viajes sin límite', () => {
    const base = emptyTripFilters();
    expect(filterTrips([trip()], { ...base, minAge: 40, maxAge: 60 })).toHaveLength(1);
    expect(filterTrips([trip()], { ...base, minAge: 18, maxAge: 24 })).toHaveLength(0);
    expect(filterTrips([trip({ ageRange: null })], { ...base, anyAge: true })).toHaveLength(1);
    expect(filterTrips([trip()], { ...base, anyAge: true })).toHaveLength(0);
  });

  it('filtra por precio, duración, fechas y coordinador', () => {
    const base = emptyTripFilters();
    expect(filterTrips([trip()], { ...base, minPrice: 150 })).toHaveLength(0);
    expect(filterTrips([trip()], { ...base, maxPrice: 150 })).toHaveLength(1);
    expect(filterTrips([trip()], { ...base, minDays: 4 })).toHaveLength(0);
    expect(filterTrips([trip()], { ...base, maxDays: 2 })).toHaveLength(0);
    expect(filterTrips([trip()], { ...base, fromDate: '2026-12-21' })).toHaveLength(0);
    expect(filterTrips([trip()], { ...base, toDate: '2026-12-19' })).toHaveLength(0);
    expect(
      filterTrips([trip({ coordinator: false })], { ...base, onlyCoordinator: true }),
    ).toHaveLength(0);
  });

  it('ordena por precio, duración y destino', () => {
    const cheap = trip({ _id: 'cheap', price: 50, days: 7, destination: 'Zaragoza' });
    const dear = trip({ _id: 'dear', price: 200, days: 2, destination: 'Ávila' });
    expect(
      filterTrips([dear, cheap], { ...emptyTripFilters(), sort: 'price-asc' }).map(
        (item) => item._id,
      ),
    ).toEqual(['cheap', 'dear']);
    expect(
      filterTrips([cheap, dear], { ...emptyTripFilters(), sort: 'price-desc' }).map(
        (item) => item._id,
      ),
    ).toEqual(['dear', 'cheap']);
    expect(
      filterTrips([cheap, dear], { ...emptyTripFilters(), sort: 'duration-asc' }).map(
        (item) => item._id,
      ),
    ).toEqual(['dear', 'cheap']);
    expect(
      filterTrips([cheap, dear], { ...emptyTripFilters(), sort: 'duration-desc' }).map(
        (item) => item._id,
      ),
    ).toEqual(['cheap', 'dear']);
    expect(
      filterTrips([cheap, dear], { ...emptyTripFilters(), sort: 'destination' }).map(
        (item) => item._id,
      ),
    ).toEqual(['dear', 'cheap']);
  });

  it('cuenta los filtros activos y clona los seguros sin compartir la lista', () => {
    const filters = {
      ...emptyTripFilters(),
      season: 'Invierno',
      destination: 'Ávila',
      insurances: ['Asistencia médica'],
      minPrice: 100,
      onlyBus: true,
      sort: 'price-asc' as const,
    };
    expect(countActiveTripFilters(filters)).toBe(6);
    expect(countActiveTripFilters(emptyTripFilters())).toBe(0);
    const clone = cloneTripFilters(filters);
    clone.insurances.push('Cancelación');
    expect(filters.insurances).toEqual(['Asistencia médica']);
  });
});
