import type { PaymentNotice } from '../../trips/data-access/trips.service';

export function groupNotices(items: PaymentNotice[]) {
  const groups = new Map<string, { key: string; label: string; items: PaymentNotice[] }>();
  for (const item of items) {
    const plan = item.eventId ? 'event:' + item.eventId : item.tripId ? 'trip:' + item.tripId : '';
    const type = item.wallPost ? 'wall' : item.followActivity ? 'activity' : item.announcement ? 'announcement' : '';
    const key = item.followRequest ? 'requests' : type && plan ? type + ':' + plan : item.id;
    const label = item.followRequest ? 'Solicitudes de seguimiento'
      : item.followActivity ? 'Inscripciones de personas que sigues' : item.title;
    const group = groups.get(key) ?? { key, label, items: [] as PaymentNotice[] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}
