import type { AppUser } from '../../../core/auth/auth.service';
import type { EventItem } from '../models/event.model';
import { ageFromBirthDate, suggestEvents } from './suggest-events';

const now = new Date('2026-11-30T12:00:00Z');

function event(id: string, overrides: Partial<EventItem> = {}): EventItem {
  return {
    _id: id,
    title: id,
    description: '',
    type: 'event',
    location: 'Madrid',
    interests: [],
    ageRange: null,
    startsAt: '2026-12-15T10:00:00Z',
    endsAt: '2026-12-15T12:00:00Z',
    price: 0,
    capacity: 10,
    imageUrl: '',
    status: 'published',
    group: { _id: 'group-other', name: 'Otro grupo', description: '', city: 'Madrid' },
    ...overrides,
  };
}

const user: AppUser = {
  id: 'user-1',
  name: 'Ana',
  email: 'ana@example.com',
  role: 'user',
  location: 'Móstoles',
  birthDate: '1990-06-15',
  interests: ['Senderismo', 'Música'],
};

describe('suggestEvents', () => {
  it('calcula la edad teniendo en cuenta si ya pasó el cumpleaños', () => {
    expect(ageFromBirthDate('1990-06-15', now)).toBe(36);
    expect(ageFromBirthDate('1990-12-15', now)).toBe(35);
    expect(ageFromBirthDate('no-fecha', now)).toBeNull();
  });

  it('incluye eventos de grupos a los que el usuario no pertenece', () => {
    const suggested = suggestEvents(
      [
        event('match', { interests: ['senderismo'] }),
        event('otro-interes', {
          interests: ['Cine'],
          location: 'Valencia',
          ageRange: { min: 18, max: 25 },
        }),
      ],
      user,
      now,
    );

    expect(suggested.map((item) => item._id)).toEqual(['match']);
  });

  it('descarta eventos con un rango de edad incompatible', () => {
    const suggested = suggestEvents(
      [
        event('dentro', { ageRange: { min: 25, max: 45 } }),
        event('fuera', { ageRange: { min: 18, max: 25 } }),
      ],
      { ...user, interests: [], location: '' },
      now,
    );

    expect(suggested.map((item) => item._id)).toEqual(['dentro']);
  });

  it('ordena por número de criterios coincidentes y después por fecha', () => {
    const suggested = suggestEvents(
      [
        event('solo-edad', { startsAt: '2026-12-01T10:00:00Z', location: 'Valencia' }),
        event('edad-y-lugar', {
          location: 'Móstoles',
          meetingPoint: { name: 'Plaza del Rey', address: 'Plaza del Rey, Móstoles', placeId: '', latitude: null, longitude: null },
          startsAt: '2026-12-20T10:00:00Z',
        }),
        event('todo', {
          location: 'Móstoles',
          interests: ['Música'],
          startsAt: '2026-12-10T10:00:00Z',
        }),
      ],
      user,
      now,
    );

    expect(suggested.map((item) => item._id)).toEqual(['todo', 'edad-y-lugar', 'solo-edad']);
  });

  it('no sugiere nada a un visitante', () => {
    expect(suggestEvents([event('match', { interests: ['Senderismo'] })], null, now)).toEqual([]);
  });
});
