import { createHash } from 'node:crypto';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';

const lead = 24 * 60 * 60_000;

type Kind = 'eventReminder' | 'eventChange';
interface Plan {
  _id: unknown;
  title: string;
  startsAt: Date;
  endsAt: Date;
  location: string;
  meetingPoint?: { name: string; address: string } | null;
  scheduleChangedAt?: Date | null;
}

function describe(plan: Plan, zone: string) {
  const format = new Intl.DateTimeFormat('es-ES', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' });
  const point = plan.meetingPoint;
  return [
    format.format(plan.startsAt) + ' – ' + format.format(plan.endsAt) + ' (' + zone + ')',
    plan.location, point && point.name + ' · ' + point.address,
  ].filter(Boolean).join('\n');
}

// Una clave estable por inscripción, canal lógico y versión. No se guarda texto ni una copia del plan.
function noticeId(seat: string, since: Date, kind: Kind, version: Date) {
  return createHash('sha256').update([seat, +since, kind, +version].join(':')).digest('hex').slice(0, 24);
}

export interface EventNotice {
  id: string;
  seat: string;
  kind: Kind;
  eventId: string;
  plan: Plan;
}

function upcoming(now: Date) {
  return {
    status: 'published' as const, startsAt: { $gt: now },
    $or: [{ startsAt: { $lte: new Date(+now + lead) } }, { scheduleChangedAt: { $exists: true } }],
  };
}

interface Seat {
  _id: unknown;
  activeSince?: Date | null;
  createdAt: Date;
  eventReminderSent?: string | null;
  eventChangeSent?: string | null;
  eventReminderRead?: string | null;
  eventChangeRead?: string | null;
}

function pending(row: Seat, plan: Pick<Plan, 'startsAt' | 'scheduleChangedAt'>, now: Date, channel: 'Read' | 'Sent') {
  const since = row.activeSince ?? row.createdAt;
  const seat = String(row._id);
  const items: Pick<EventNotice, 'seat' | 'kind' | 'id'>[] = [];
  const add = (kind: Kind, version: Date) => {
    const id = noticeId(seat, since, kind, version);
    if (row[`${kind}${channel}`] !== id) items.push({ seat, kind, id });
  };
  if (plan.scheduleChangedAt && plan.scheduleChangedAt > since) add('eventChange', plan.scheduleChangedAt);
  if (+plan.startsAt <= +now + lead) add('eventReminder', plan.startsAt);
  return items;
}

// Evita reservar cada minuto las cuentas que ya recibieron la versión vigente.
export async function eventRecipients(now: Date) {
  const events = await Event.find(upcoming(now)).select('startsAt scheduleChangedAt').lean();
  const plans = new Map(events.map(event => [String(event._id), event]));
  const users = new Set<string>();
  if (!events.length) return users;
  const rows = Enrollment.find({ status: 'active', event: { $in: events.map(event => event._id) } })
    .select('user event createdAt activeSince eventReminderSent eventChangeSent').lean().cursor();
  for await (const row of rows) {
    const plan = plans.get(String(row.event));
    if (plan && pending(row, plan, now, 'Sent').length) users.add(String(row.user));
  }
  return users;
}

export async function eventNotices(user: string, now: Date, channel: 'Read' | 'Sent') {
  const rows = await Enrollment.find({ user, status: 'active' })
    .select('event createdAt activeSince eventReminderRead eventReminderSent eventChangeRead eventChangeSent')
    .populate<{ event: Plan | null }>({
      path: 'event', match: upcoming(now),
      select: 'title startsAt endsAt location meetingPoint scheduleChangedAt',
    }).lean();
  const result: EventNotice[] = [];
  for (const row of rows) {
    const plan = row.event;
    if (!plan) continue;
    for (const item of pending(row, plan, now, channel)) {
      result.push({ ...item, plan, eventId: String(plan._id) });
    }
  }
  return result;
}

export function displayEventNotice(item: EventNotice, zone: string) {
  const label = item.kind === 'eventChange' ? 'Cambios de horario o lugar' : 'Recordatorio';
  return {
    id: item.id, eventId: item.eventId, read: false,
    title: label + ' · ' + item.plan.title, message: describe(item.plan, zone),
  };
}

export async function markEventMail(items: EventNotice[]) {
  if (!items.length) return;
  await Enrollment.bulkWrite(items.map(item => ({
    updateOne: {
      filter: { _id: item.seat, status: 'active' },
      update: { $set: { [item.kind + 'Sent']: item.id } }, timestamps: false,
    },
  })));
}
