import type { EventItem } from '../../features/events/models/event.model';

export function meetingPointMapUrl(event: EventItem): string {
  const point = event.meetingPoint;
  const hasCoordinates =
    point !== undefined &&
    typeof point.latitude === 'number' &&
    typeof point.longitude === 'number';
  const url = new URL(
    hasCoordinates
      ? 'https://www.openstreetmap.org/'
      : 'https://www.openstreetmap.org/search',
  );
  if (hasCoordinates) {
    url.searchParams.set('mlat', String(point.latitude));
    url.searchParams.set('mlon', String(point.longitude));
    url.hash = `map=18/${point.latitude}/${point.longitude}`;
  } else {
    const query = [point?.name, point?.address, event.location].filter(Boolean).join(', ');
    url.searchParams.set('query', query);
  }
  return url.toString();
}
