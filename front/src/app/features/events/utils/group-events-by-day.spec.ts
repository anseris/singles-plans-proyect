import type { EventItem } from '../models/event.model';
import { groupEventsByDay } from './group-events-by-day';

function event(id: string, startsAt: string, isEnrolled = false): EventItem {
  return {
    _id: id,
    title: id,
    description: '',
    type: 'event',
    location: 'Madrid',
    startsAt,
    endsAt: startsAt,
    price: 0,
    capacity: 10,
    imageUrl: '',
    status: 'published',
    isEnrolled,
  };
}

describe('groupEventsByDay', () => {
  it('coloca primero los días y eventos en los que la cuenta ya está apuntada', () => {
    const groups = groupEventsByDay([
      event('lunes-libre', '2026-12-14T10:00:00Z'),
      event('viernes-libre', '2026-12-18T10:00:00Z'),
      event('viernes-apuntado', '2026-12-18T18:00:00Z', true),
      event('miercoles-apuntado', '2026-12-16T10:00:00Z', true),
      event('lunes-apuntado', '2026-12-14T12:00:00Z', true),
    ]);

    expect(groups.map((group) => group.events.map((item) => item._id))).toEqual([
      ['lunes-apuntado', 'lunes-libre'],
      ['miercoles-apuntado'],
      ['viernes-apuntado', 'viernes-libre'],
    ]);
  });

  it('mantiene el orden cronológico cuando no hay eventos apuntados', () => {
    const groups = groupEventsByDay([
      event('segundo', '2026-12-18T10:00:00Z'),
      event('primero', '2026-12-14T10:00:00Z'),
    ]);
    expect(groups.map((group) => group.events[0]._id)).toEqual(['primero', 'segundo']);
  });
});
