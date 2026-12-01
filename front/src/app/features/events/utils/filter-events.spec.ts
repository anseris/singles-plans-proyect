import type { EventItem } from '../models/event.model';
import { countActiveEventFilters, emptyEventFilters, filterEvents } from './filter-events';

function event(overrides: Partial<EventItem> = {}): EventItem {
  return {
    _id: 'event-1',
    title: 'Ruta por Móstoles',
    description: '<p>Una tarde de senderismo.</p>',
    type: 'event',
    location: 'Móstoles',
    meetingPoint: {
      name: 'Plaza del Rey',
      address: 'Plaza del Rey, 1, Móstoles',
      placeId: '',
      latitude: null,
      longitude: null,
    },
    interests: ['Senderismo', 'Fotografía'],
    ageRange: { min: 25, max: 45 },
    timeOfDay: 'afternoon',
    startsAt: '2026-12-10T15:00:00Z',
    endsAt: '2026-12-10T18:00:00Z',
    price: 12,
    capacity: 20,
    enrolledCount: 4,
    imageUrl: '',
    group: { _id: 'group-1', name: 'Grupo 1', description: '', city: 'Móstoles' },
    status: 'published',
    ...overrides,
  };
}

describe('filterEvents', () => {
  it('busca sin distinguir acentos en título, descripción, lugar e intereses', () => {
    const filters = { ...emptyEventFilters(), search: 'mostoles senderismo' };
    expect(filterEvents([event()], filters).map((item) => item._id)).toEqual(['event-1']);
    expect(filterEvents([event()], { ...filters, search: 'conciertos' })).toEqual([]);
  });

  it('busca también por fecha, precio, plazas, franja horaria, estado y tipo', () => {
    const base = emptyEventFilters();
    expect(filterEvents([event()], { ...base, search: '2026-12' }).length).toBe(1);
    expect(filterEvents([event()], { ...base, search: '12 €' }).length).toBe(1);
    expect(filterEvents([event()], { ...base, search: '16 plazas' }).length).toBe(1);
    expect(filterEvents([event()], { ...base, search: 'tarde' }).length).toBe(1);
    expect(filterEvents([event()], { ...base, search: 'publicado' }).length).toBe(1);
    expect(filterEvents([event()], { ...base, search: 'evento' }).length).toBe(1);
  });

  it('filtra por localización, punto de encuentro, grupo, intereses y horario', () => {
    const base = emptyEventFilters();
    expect(filterEvents([event()], { ...base, location: 'Móstoles' }).length).toBe(1);
    expect(filterEvents([event()], { ...base, location: 'Madrid' }).length).toBe(0);
    expect(filterEvents([event()], { ...base, meetingPoint: 'Plaza del Rey' }).length).toBe(1);
    expect(filterEvents([event()], { ...base, group: 'Grupo 1' }).length).toBe(1);
    expect(filterEvents([event()], { ...base, interests: ['fotografia'] }).length).toBe(1);
    expect(filterEvents([event()], { ...base, timeOfDay: 'night' }).length).toBe(0);
  });

  it('respeta solapamiento de edades y trata los eventos sin rango como aptos para todos', () => {
    const base = emptyEventFilters();
    expect(filterEvents([event()], { ...base, minAge: 40, maxAge: 60 }).length).toBe(1);
    expect(filterEvents([event()], { ...base, minAge: 18, maxAge: 24 }).length).toBe(0);
    expect(filterEvents([event({ ageRange: null })], { ...base, minAge: 18, maxAge: 24 }).length).toBe(1);
  });

  it('filtra por precio, fechas y plazas libres', () => {
    const base = emptyEventFilters();
    expect(filterEvents([event()], { ...base, minPrice: 15 }).length).toBe(0);
    expect(filterEvents([event()], { ...base, maxPrice: 20 }).length).toBe(1);
    expect(filterEvents([event()], { ...base, fromDate: '2026-12-11' }).length).toBe(0);
    expect(filterEvents([event()], { ...base, toDate: '2026-12-09' }).length).toBe(0);
    expect(filterEvents([event()], { ...base, onlyAvailable: true }).length).toBe(1);
    expect(filterEvents([event({ enrolledCount: 20 })], { ...base, onlyAvailable: true }).length).toBe(0);
  });

  it('cuenta las categorías de filtros activas', () => {
    const filters = {
      ...emptyEventFilters(),
      search: 'ruta',
      interests: ['Senderismo'],
      minPrice: 10,
      onlyAvailable: true,
    };
    expect(countActiveEventFilters(filters)).toBe(4);
    expect(countActiveEventFilters(emptyEventFilters())).toBe(0);
  });
});
