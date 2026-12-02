import type { EventItem } from '../models/event.model';
import type { IpLocation } from '../data-access/ip-geolocation.service';
import { selectFeaturedEvents, selectNearbyEvents } from './guest-home-events';

const now = new Date('2026-12-02T12:00:00Z');
const location: IpLocation = {
  city: 'Móstoles',
  region: 'Comunidad de Madrid',
  country: 'España',
  latitude: 40.3223,
  longitude: -3.8649,
};

function event(
  id: string,
  overrides: Partial<EventItem> = {},
): EventItem {
  return {
    _id: id,
    title: id,
    description: '',
    type: 'event',
    location: 'Madrid',
    meetingPoint: {
      name: '',
      address: '',
      placeId: '',
      latitude: null,
      longitude: null,
    },
    startsAt: '2026-12-10T18:00:00Z',
    endsAt: '2026-12-10T20:00:00Z',
    price: 0,
    capacity: 10,
    imageUrl: '',
    status: 'published',
    enrolledCount: 0,
    ...overrides,
  };
}

describe('guest home event selection', () => {
  it('orders upcoming published events by attendee count for the featured section', () => {
    const lowAttendance = event('few', { enrolledCount: 2 });
    const popular = event('popular', { enrolledCount: 15 });
    const cancelled = event('cancelled', { status: 'cancelled', enrolledCount: 40 });
    const past = event('past', { startsAt: '2026-12-01T10:00:00Z', enrolledCount: 30 });

    expect(selectFeaturedEvents([lowAttendance, popular, cancelled, past], now).map(({ _id }) => _id))
      .toEqual(['popular', 'few']);
  });

  it('ranks nearby coordinates and includes city-matched events without coordinates', () => {
    const close = event('close', {
      location: 'Móstoles',
      meetingPoint: {
        name: 'Plaza de España',
        address: 'Móstoles',
        placeId: '',
        latitude: 40.322,
        longitude: -3.865,
      },
    });
    const cityOnly = event('city-only', {
      location: 'Madrid',
      meetingPoint: { name: '', address: '', placeId: '', latitude: null, longitude: null },
    });
    const remote = event('remote', {
      location: 'Valencia',
      meetingPoint: {
        name: 'Centro',
        address: 'Valencia',
        placeId: '',
        latitude: 39.4699,
        longitude: -0.3763,
      },
    });

    expect(selectNearbyEvents([remote, cityOnly, close], location, now).map(({ _id }) => _id))
      .toEqual(['close', 'city-only']);
  });
});
