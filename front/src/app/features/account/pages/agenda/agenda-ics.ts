export interface AgendaItem {
  checkedIn?: boolean;
  absent?: boolean;
  kind: 'event' | 'trip';
  id: string;
  uid: string;
  title: string;
  startsAt: string;
  endsAt: string;
  updatedAt: string;
  status: 'active' | 'pre_reserved' | 'cancelled';
}

export function calendarZone(zone?: string) {
  try {
    return new Intl.DateTimeFormat('es', { timeZone: zone || 'Europe/Madrid' }).resolvedOptions()
      .timeZone;
  } catch {
    return 'Europe/Madrid';
  }
}

function timestamp(date: Date) {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function escapeText(text: string) {
  return text.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
}

function fold(line: string) {
  const encoder = new TextEncoder();
  let length = 0;
  let result = '';
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (length + bytes > 75) {
      result += '\r\n ';
      length = 1;
    }
    result += char;
    length += bytes;
  }
  return result;
}

export function calendar(items: AgendaItem[], zone: string, now = new Date()) {
  const statuses = { active: 'CONFIRMED', pre_reserved: 'TENTATIVE', cancelled: 'CANCELLED' };
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Plandeando//Agenda personal//ES',
    'X-WR-CALNAME:Mi agenda de Plandeando',
    'X-WR-TIMEZONE:' + calendarZone(zone),
    ...items.flatMap((item) => {
      const modified = new Date(item.updatedAt);
      // UTC mantiene el instante incluso cuando se repite una hora local.
      return [
        'BEGIN:VEVENT',
        'UID:' + escapeText(item.uid),
        'DTSTAMP:' + timestamp(now),
        'LAST-MODIFIED:' + timestamp(modified),
        'SEQUENCE:' + Math.floor(modified.getTime() / 1000),
        'DTSTART:' + timestamp(new Date(item.startsAt)),
        'DTEND:' + timestamp(new Date(item.endsAt)),
        'SUMMARY:' + escapeText(item.title),
        'STATUS:' + statuses[item.status],
        'CLASS:PRIVATE',
        'END:VEVENT',
      ];
    }),
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
}
