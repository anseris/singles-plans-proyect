import { activateEventSeat, notifyEventEnrollment, promotionMessage, SeatConflict } from './event-enrollment.js';
import { Types } from 'mongoose';
import { setTimeout as delay } from 'node:timers/promises';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { User } from '../models/user.model.js';
import { Waitlist } from '../models/waitlist.model.js';
import { advanceWaitlist, type WaitlistEntry } from './waitlist.js';
import { isRegistrationOpen } from './event-input.js';
import { sendUserNotificationEmailSafe } from './user-notification-email.js';

export type PlanKind = 'events' | 'trips';
const day = 24 * 60 * 60 * 1000;

async function planData(kind: PlanKind, id: string) {
  const startsAt = { $gt: new Date() };
  if (kind === 'events') {
    const event = await Event.findOne({ _id: id, status: 'published', startsAt })
      .select('title startsAt capacity enrolledCount registrationOpensAt registrationClosesAt').lean();
    return event && { ...event, vacancies: event.capacity - event.enrolledCount };
  }
  const trip = await Trip.findOne({ _id: id, startsAt }).select('title startsAt capacity publication operation').lean();
  if (!trip || trip.operation === 'cancelled') return null;
  const count = await TripBooking.countDocuments({ trip: id, status: { $in: ['active', 'pre_reserved'] } });
  return { ...trip, vacancies: trip.capacity - count, paused: trip.publication !== 'published' || trip.operation === 'closed',
    waitOnly: trip.operation === 'waitlist' };
}

async function participants(kind: PlanKind, id: string, users: Types.ObjectId[]) {
  if (!users.length) return new Set<string>();
  const user = { $in: users };
  const ids = kind === 'events'
    ? await Enrollment.distinct('user', { event: id, user, status: { $ne: 'cancelled' } })
    : await TripBooking.distinct('user', { trip: id, user, status: { $in: ['active', 'pre_reserved'] } });
  return new Set(ids.map(String));
}

export function offerMessage(expiresAt: Date) {
  const deadline = expiresAt.toLocaleString('es-ES', {
    timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'medium',
  });
  return 'Tienes una plaza reservada hasta el ' + deadline +
    ' (hora de Madrid). Completa la inscripción antes de que venza la oferta.';
}

// MongoDB arbitra también entre varias instancias de la API. El bloqueo caduca
// si el proceso se interrumpe y solo su propietario puede guardar o liberarlo.
export async function withPlan<T>(kind: PlanKind, id: string, action: (state: PlanState) => Promise<T>) {
  id = id.toLowerCase();
  const key = kind + ':' + id;
  const lock = new Types.ObjectId();
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      const row = await Waitlist.findOneAndUpdate(
        { _id: key, $or: [{ lock: null }, { lockedUntil: { $lte: new Date() } }] },
        { $set: { lock, lockedUntil: new Date(Date.now() + 60000) } },
        { upsert: true, returnDocument: 'after' },
      ).lean();
      if (!row) continue;
      const state = new PlanState(kind, id, row.entries, lock);
      try {
        return await action(state);
      } finally {
        const owner = { _id: key, lock };
        const empty = await Waitlist.deleteOne({ ...owner, 'entries.0': { $exists: false } });
        if (!empty.deletedCount) {
          await Waitlist.updateOne(owner, { $unset: { lock: 1, lockedUntil: 1 } });
        }
      }
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 11000 && 'keyValue' in error &&
        (error.keyValue as { _id?: string })._id === key)) throw error;
      await delay(25);
    }
  }
  throw new Error('No se pudo obtener el bloqueo del plan.');
}

export class PlanState {
  constructor(
    private kind: PlanKind,
    private id: string,
    private entries: WaitlistEntry[],
    private lock: Types.ObjectId,
  ) {}

  async reserve<T>(user: string, offerId: unknown, write: () => Promise<T>, guests = 0) {
    const current = await this.refresh(user);
    if (!current.available || (offerId !== undefined && current.offerId !== offerId) ||
        (current.expiresAt && current.expiresAt.getTime() <= Date.now())) {
      throw new SeatConflict('El plan o la oferta ya no están disponibles.');
    }
    if (guests > 0) {
      const plan = await planData(this.kind, this.id);
      const held = this.entries.filter(entry => String(entry.user) !== user).length;
      if (!plan || plan.vacancies - held < guests + 1) {
        throw new SeatConflict('No quedan plazas suficientes para ti y tus invitados.');
      }
    }
    if (current.full && !current.enrolled && !current.offerId) {
      throw new SeatConflict('No quedan plazas disponibles. Puedes apuntarte a la lista de espera.');
    }
    const result = await write();
    if (current.offerId) await this.refresh();
    return result;
  }

  async minimumCapacity() {
    const plan = await planData(this.kind, this.id);
    if (!plan) return this.kind === 'trips'
      ? TripBooking.countDocuments({ trip: this.id, status: { $in: ['active', 'pre_reserved'] } }) : 0;
    const held = this.entries.filter(e => e.expiresAt && e.expiresAt.getTime() > Date.now());
    return plan.capacity - plan.vacancies + held.length;
  }

  async refresh(userId?: string, action?: 'join' | 'leave' | 'promote') {
    const plan = await planData(this.kind, this.id);
    const users = this.entries.map(e => e.user);
    if (userId) users.push(new Types.ObjectId(userId));
    const [members, accounts] = await Promise.all([
      participants(this.kind, this.id, users),
      User.find({ _id: { $in: users }, deactivatedAt: null }).select('email').lean(),
    ]);
    const emails = new Map(accounts.map(u => [String(u._id), u.email]));
    const now = new Date();
    const paused = !!plan && 'paused' in plan && plan.paused;
    const available = !!plan && plan.startsAt > now && !paused;
    const open = !!plan && isRegistrationOpen(plan as any, now);
    const queue = this.entries.filter(e => (available || paused) && emails.has(String(e.user)) &&
      !members.has(String(e.user)) && !(action === 'leave' && String(e.user) === userId));
    const deadline = new Date(Math.min(now.getTime() + day, plan?.startsAt.getTime() ?? 0));
    let shortened = false;
    for (const entry of queue) {
      if (entry.expiresAt && entry.expiresAt > deadline) {
        entry.expiresAt = deadline;
        shortened = true;
      }
    }
    let vacancies = plan?.vacancies ?? 0;
    // Fuera de la ventana de inscripción no se asignan ni confirman plazas de la cola.
    const mine = (e: WaitlistEntry) => String(e.user) === userId;
    const waitOnly = !!plan && 'waitOnly' in plan && plan.waitOnly;
    if (action === 'join' && userId && waitOnly && available && open && emails.has(userId) &&
        !members.has(userId) && !queue.some(mine)) {
      queue.push({ _id: new Types.ObjectId(), user: new Types.ObjectId(userId) });
    }
    const { queue: next, offers } = advanceWaitlist(queue, open && available ? vacancies : 0, now, deadline);
    // Solo la plaza de esta baja se confirma. Se respetan las ofertas anteriores.
    if (action === 'promote' && open && this.kind === 'events' && plan && offers.length) {
      const first = offers.shift()!;
      const recipient = String(first.user);
      await activateEventSeat(this.id, recipient, false, first._id);
      members.add(recipient);
      vacancies--;
      next.splice(next.findIndex(entry => String(entry.user) === recipient), 1);
      void sendUserNotificationEmailSafe({
        to: emails.get(recipient)!, title: plan.title,
        subject: 'Plaza confirmada en ' + plan.title, message: promotionMessage,
        actionPath: '/eventos/detalles/' + this.id, actionLabel: 'Ver evento',
      });
      void notifyEventEnrollment(this.id, plan.title, recipient).catch(() => {
        console.error('No se pudieron enviar los avisos de asistencia.');
      });
    }
    const enrolled = !!userId && members.has(userId);
    const full = available && (vacancies <= next.length || waitOnly);
    if (action === 'join' && userId && emails.has(userId) && open && full && !enrolled && !next.some(mine)) {
      next.push({ _id: new Types.ObjectId(), user: new Types.ObjectId(userId) });
    }
    if (this.entries.length !== next.length || offers.length || action || shortened) {
      const result = await Waitlist.updateOne({ _id: this.kind + ':' + this.id, lock: this.lock },
        { $set: { entries: next } });
      if (!result.matchedCount) throw new Error('El bloqueo de la lista ha caducado.');
    }
    this.entries = next;
    for (const offer of offers) {
      const path = this.kind === 'events' ? '/eventos/detalles/' : '/viajes/detalles/';
      void sendUserNotificationEmailSafe({
        to: emails.get(String(offer.user))!, title: plan!.title,
        subject: 'Plaza disponible en ' + plan!.title, message: offerMessage(deadline),
        actionPath: path + this.id, actionLabel: 'Ver mi plaza',
      });
    }
    const index = available ? next.findIndex(mine) : -1;
    const entry = next[index];
    return { available, registrationOpen: available && open, full, enrolled, position: index + 1,
      ...(available && waitOnly && { waitOnly: true }),
      offerId: entry?.expiresAt ? String(entry._id) : undefined, expiresAt: entry?.expiresAt };
  }
}

export async function refreshPlan(kind: PlanKind, id: string) {
  id = id.toLowerCase();
  try {
    if (await Waitlist.exists({ _id: kind + ':' + id, 'entries.0': { $exists: true } })) {
      await withPlan(kind, id, state => state.refresh());
    }
  } catch {
    // Una baja ya confirmada no debe fallar si hay que reintentar el aviso.
    console.error('Se reintentará la actualización de la lista de espera.');
  }
}

export async function processWaitlists() {
  await Waitlist.deleteMany({ 'entries.0': { $exists: false }, lockedUntil: { $lte: new Date() } });
  const cursor = Waitlist.find({ 'entries.0': { $exists: true } }).select('_id').lean().cursor();
  for await (const row of cursor) {
    const [kind, id] = row._id.split(':');
    await refreshPlan(kind as PlanKind, id);
  }
}

export async function waitlistNotices(userId: string) {
  const rows = await Waitlist.find({
    entries: { $elemMatch: { user: userId, expiresAt: { $gt: new Date() } } },
  }).select('entries.$').lean();
  const notices = [];
  for (const row of rows) {
    const [kind, id] = row._id.split(':');
    const plan = await planData(kind as PlanKind, id);
    const entry = row.entries[0];
    if (!plan || ('paused' in plan && plan.paused) || !entry?.expiresAt || !isRegistrationOpen(plan as any, new Date())) continue;
    notices.push({ id: entry._id, read: false, waitlist: true, title: plan.title,
      message: offerMessage(new Date(Math.min(+entry.expiresAt, +plan.startsAt))),
      ...(kind === 'events' ? { eventId: id } : { tripId: id }) });
  }
  return notices;
}

export { SeatConflict };

// Mantiene el bloqueo solo durante las comprobaciones y la escritura de la plaza.
// Tanto las notificaciones externas de alta como la respuesta HTTP quedan fuera.
export function reservePlace<T>(kind: PlanKind, id: string, user: string, offerId: unknown,
  write: () => Promise<T>, guests = 0) {
  return withPlan(kind, id, state => state.reserve(user, offerId, write, guests));
}

export async function readAvailability(kind: PlanKind, id: string, userId?: string) {
  const [plan, list] = await Promise.all([
    planData(kind, id),
    Waitlist.findById(kind + ':' + id.toLowerCase()).select('entries').lean(),
  ]);
  const now = new Date();
  const available = !!plan && !('paused' in plan && plan.paused);
  const entries = available ? (list?.entries ?? []).filter(e => !e.expiresAt || +e.expiresAt > +now) : [];
  const index = entries.findIndex(e => String(e.user) === userId);
  const mine = entries[index];
  const enrolled = !!userId && !!plan && (await participants(kind, id, [new Types.ObjectId(userId)])).has(userId);
  return {
    available, registrationOpen: available && isRegistrationOpen(plan as any, now),
    ...(available && 'waitOnly' in plan && plan.waitOnly && { waitOnly: true }),
    full: available && (plan.vacancies <= entries.length || ('waitOnly' in plan && plan.waitOnly)), enrolled,
    position: index + 1,
    offerId: mine?.expiresAt ? String(mine._id) : undefined,
    expiresAt: mine?.expiresAt && plan ? new Date(Math.min(+mine.expiresAt, +plan.startsAt)) : undefined,
  };
}

export async function updatePlan<T>(kind: PlanKind, id: string, capacity: number, write: () => Promise<T>) {
  return withPlan(kind, id, async state => {
    if (capacity < await state.minimumCapacity()) {
      throw new SeatConflict('El aforo debe cubrir las inscripciones y las plazas ofrecidas.');
    }
    const result = await write();
    await state.refresh();
    return result;
  });
}

export async function accountTripWaitlists(user: Types.ObjectId) {
  const trips = await TripBooking.distinct('trip', {
    user, status: { $in: ['active', 'pre_reserved'] },
  });
  return Waitlist.distinct('_id', {
    $or: [
      { _id: { $in: trips.map(id => 'trips:' + id) } },
      { _id: /^trips:/, 'entries.user': user },
    ],
  });
}

// Tras borrar la cuenta, refresh descarta también sus ofertas pendientes.
export async function refreshAccountTripWaitlists(keys: string[]) {
  for (const key of keys) await refreshPlan('trips', key.slice('trips:'.length));
}

// La eliminación de una cuenta también libera las plazas de sus eventos futuros.
// Se excluyen los planes que se borrarán junto con la propia cuenta.
export async function releaseAccountSeats(user: Types.ObjectId, removedEvents: Types.ObjectId[]) {
  const events = await Enrollment.distinct('event', {
    user, status: { $ne: 'cancelled' }, event: { $nin: removedEvents },
  });
  const upcoming = await Event.find({ _id: { $in: events }, startsAt: { $gt: new Date() } })
    .select('_id').lean();
  for (const { _id: event } of upcoming) {
    await withPlan('events', String(event), async state => {
      const removed = await Enrollment.findOneAndDelete({ event, user, status: { $ne: 'cancelled' } }).select('+guestCount');
      if (removed) {
        await Event.updateOne({ _id: event, enrolledCount: { $gt: 0 } }, { $inc: { enrolledCount: -1 - (removed.guestCount ?? 0) } });
        await state.refresh();
      }
    });
  }
}
