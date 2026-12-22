export type RecurrenceFrequency = 'weekly' | 'monthly';

export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  interval: number;
  count: number;
}

const MAX_COUNT = 12;
const MAX_INTERVAL = 4;

export function parseRecurrenceRule(value: unknown): RecurrenceRule | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const input = value as Record<string, unknown>;
  const frequency = input['frequency'];
  const interval = Number(input['interval'] ?? 1);
  const count = Number(input['count']);
  if (frequency !== 'weekly' && frequency !== 'monthly') return undefined;
  if (!Number.isInteger(interval) || interval < 1 || interval > MAX_INTERVAL) return undefined;
  if (!Number.isInteger(count) || count < 2 || count > MAX_COUNT) return undefined;
  return { frequency, interval, count };
}

function partsInZone(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const out: Record<string, number> = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== 'literal') out[part.type] = Number(part.value);
  }
  return out as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

function zonedTimeToUtc(local: { year: number; month: number; day: number; hour: number; minute: number; second: number }, timeZone: string): Date {
  // Solve for UTC instant whose representation in timeZone matches local.
  let guess = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  for (let i = 0; i < 4; i++) {
    const actual = partsInZone(new Date(guess), timeZone);
    const want = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
    const got = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
    const diff = want - got;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

function addMonths(year: number, month: number, day: number, months: number) {
  const total = (year * 12 + (month - 1)) + months;
  const y = Math.floor(total / 12);
  const m = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return { year: y, month: m + 1, day: Math.min(day, lastDay) };
}

export function previewRecurrenceDates(startsAt: Date, rule: RecurrenceRule, timeZone = 'Europe/Madrid'): Date[] {
  const start = partsInZone(startsAt, timeZone);
  const dates: Date[] = [new Date(startsAt)];
  for (let i = 1; i < rule.count; i++) {
    let next = { ...start };
    if (rule.frequency === 'weekly') {
      const base = new Date(Date.UTC(start.year, start.month - 1, start.day + i * rule.interval * 7));
      next.year = base.getUTCFullYear();
      next.month = base.getUTCMonth() + 1;
      next.day = base.getUTCDate();
    } else {
      const added = addMonths(start.year, start.month, start.day, i * rule.interval);
      next.year = added.year;
      next.month = added.month;
      next.day = added.day;
    }
    dates.push(zonedTimeToUtc(next, timeZone));
  }
  return dates;
}

export function shiftDateByRule(original: Date, occurrence: Date, target: Date, _rule: RecurrenceRule | null, timeZone = 'Europe/Madrid'): Date {
  // Preserve the duration offset from startsAt for endsAt.
  const diff = target.getTime() - occurrence.getTime();
  return new Date(original.getTime() + diff);
}
