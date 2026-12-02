import type { EventItem } from '../models/event.model';
import type { IpLocation } from '../data-access/ip-geolocation.service';

export const NEARBY_EVENT_RADIUS_KM = 75;
const GUEST_HOME_EVENT_LIMIT = 6;

function isUpcomingPublishedEvent(event: EventItem, now: Date): boolean {
  return event.type === 'event' && event.status === 'published' && Date.parse(event.startsAt) >= now.getTime();
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es')
    .trim();
}

function distanceInKilometers(
  firstLatitude: number,
  firstLongitude: number,
  secondLatitude: number,
  secondLongitude: number,
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(secondLatitude - firstLatitude);
  const longitudeDelta = radians(secondLongitude - firstLongitude);
  const halfChord =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(firstLatitude)) *
      Math.cos(radians(secondLatitude)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(halfChord), Math.sqrt(1 - halfChord));
}

function matchesApproximateArea(event: EventItem, location: IpLocation): boolean {
  const areas = [location.city, location.region]
    .map(normalize)
    .filter((area) => area.length >= 3);
  const eventAreas = [event.location, event.group?.city ?? '']
    .map(normalize)
    .filter(Boolean);
  return eventAreas.some((eventArea) =>
    areas.some((area) => eventArea.includes(area) || area.includes(eventArea)),
  );
}

export function selectFeaturedEvents(
  events: readonly EventItem[],
  now = new Date(),
  limit = GUEST_HOME_EVENT_LIMIT,
): EventItem[] {
  return events
    .filter((event) => isUpcomingPublishedEvent(event, now))
    .slice()
    .sort(
      (first, second) =>
        (second.enrolledCount ?? 0) - (first.enrolledCount ?? 0) ||
        Date.parse(first.startsAt) - Date.parse(second.startsAt),
    )
    .slice(0, limit);
}

export function selectNearbyEvents(
  events: readonly EventItem[],
  location: IpLocation,
  now = new Date(),
  radiusKm = NEARBY_EVENT_RADIUS_KM,
  limit = GUEST_HOME_EVENT_LIMIT,
): EventItem[] {
  const nearby: { event: EventItem; distance: number | null }[] = [];
  for (const event of events) {
    if (!isUpcomingPublishedEvent(event, now)) continue;
    const latitude = event.meetingPoint?.latitude;
    const longitude = event.meetingPoint?.longitude;

    if (typeof latitude === 'number' && typeof longitude === 'number') {
      const distance = distanceInKilometers(location.latitude, location.longitude, latitude, longitude);
      if (distance <= radiusKm) nearby.push({ event, distance });
      continue;
    }
    if (matchesApproximateArea(event, location)) nearby.push({ event, distance: null });
  }

  return nearby
    .sort(
      (first, second) => {
        if (first.distance !== null && second.distance !== null && first.distance !== second.distance) {
          return first.distance - second.distance;
        }
        if (first.distance !== null) return -1;
        if (second.distance !== null) return 1;
        return (
          (second.event.enrolledCount ?? 0) - (first.event.enrolledCount ?? 0) ||
          Date.parse(first.event.startsAt) - Date.parse(second.event.startsAt)
        );
      },
    )
    .slice(0, limit)
    .map(({ event }) => event);
}
