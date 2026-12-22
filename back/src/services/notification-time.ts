export interface NotificationSchedule {
  quiet: boolean;
  start: string;
  end: string;
  weekly: boolean;
  weekday: number;
  time: string;
}

export function profileZone(zone?: string | null) {
  try {
    return new Intl.DateTimeFormat('es', { timeZone: zone || 'Europe/Madrid' }).resolvedOptions().timeZone;
  } catch {
    return 'Europe/Madrid';
  }
}

// Fechas de calendario local. No se suman 168 horas reales entre semanas con cambio de hora.
function localClock(date: Date, zone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const day = new Date(Date.UTC(+fields['year']!, +fields['month']! - 1, +fields['day']!));
  return { day, time: fields['hour'] + ':' + fields['minute'] };
}

export function localDate(now: Date, zone: string) {
  return localClock(now, zone).day.toISOString().slice(0, 10);
}

export function silent(schedule: NotificationSchedule, zone: string, now: Date) {
  if (!schedule.quiet) return false;
  const { time } = localClock(now, zone);
  const { start, end } = schedule;
  return start < end ? time >= start && time < end : time >= start || time < end;
}

export function weeklySlot(schedule: NotificationSchedule, zone: string, now: Date) {
  const { day, time } = localClock(now, zone);
  const elapsed = (day.getUTCDay() - schedule.weekday + 7) % 7;
  day.setUTCDate(day.getUTCDate() - (elapsed || (time < schedule.time ? 7 : 0)));
  return day.toISOString().slice(0, 10) + 'T' + schedule.time;
}
