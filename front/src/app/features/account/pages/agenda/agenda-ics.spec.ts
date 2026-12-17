import { calendar, calendarZone, type AgendaItem } from './agenda-ics';

const plan: AgendaItem = {
  kind: 'event',
  id: '1',
  uid: 'event-1@plandeando',
  status: 'active',
  startsAt: '2027-10-31T02:30:00+02:00',
  endsAt: '2027-10-31T02:30:00+01:00',
  updatedAt: '2027-01-01T12:00Z',
  title: 'Prueba',
};

describe('Agenda ICS', () => {
  it('conserva los dos instantes durante el cambio de hora y la zona del perfil', () => {
    const file = calendar([plan], 'Europe/Madrid');
    expect(file).toContain('X-WR-TIMEZONE:Europe/Madrid');
    expect(file).toContain('DTSTART:20271031T003000Z');
    expect(file).toContain('DTEND:20271031T013000Z');
    expect(file.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(calendarZone('zona inválida')).toBe('Europe/Madrid');
  });

  it('mantiene el UID y aumenta la revisión al cancelar', () => {
    const first = calendar([plan], 'Atlantic/Canary');
    const next = calendar(
      [{ ...plan, status: 'cancelled', updatedAt: '2027-02-01T12:00Z' }],
      'UTC',
    );
    for (const file of [first, next]) expect(file).toContain('UID:event-1@plandeando');
    expect(next).toContain('STATUS:CANCELLED');
    const sequence = (file: string) => Number(file.match(/SEQUENCE:(\d+)/)?.[1]);
    expect(sequence(next)).toBeGreaterThan(sequence(first));
  });

  it('escapa texto y limita cada línea a 75 octetos', () => {
    const title = 'Á'.repeat(90) + ',;\nEND:VEVENT';
    const file = calendar([{ ...plan, title, status: 'pre_reserved' }], 'UTC');
    expect(file).toContain('STATUS:TENTATIVE');
    expect(file.replace(/\r\n /g, '')).toContain('\\,\\;\\nEND:VEVENT');
    expect(file.split('\r\nEND:VEVENT')).toHaveLength(2);
    for (const line of file.split('\r\n')) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
  });
});
