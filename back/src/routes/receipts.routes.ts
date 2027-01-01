import { taskNotices, taskStatus } from '../services/trip-tasks.js';
import { profileZone } from '../services/notification-time.js';
import { preferences } from '../services/notification-preferences.js';
import { eventNotices, displayEventNotice } from '../services/event-notices.js';
import { silent } from '../services/notification-time.js';
import { SupportTicket } from '../models/support-ticket.model.js';
import { reunionNotices } from '../services/reunions.js';
import { invitationNotices } from '../services/coorganizers.js';
import { Enrollment } from '../models/enrollment.model.js';
import { promotionMessage } from '../services/event-enrollment.js';
import { refreshPlan, waitlistNotices } from '../services/plan-availability.js';
import { Follow } from '../models/follow.model.js';
import { followNotices } from '../services/follows.js';
import { readPostNotice } from '../services/wall-access.js';
import { postNotices } from '../services/post-notices.js';
import { markSpontaneousPlanNoticeRead, spontaneousPlanNotices } from '../services/spontaneous-plan-notices.js';
import { User } from '../models/user.model.js';
import { Router } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Event } from '../models/event.model.js';
import { TripBooking } from '../models/trip-booking.model.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req: AuthenticatedRequest, res) => {
  const receiptRecipient = req.auth!.userId;
  const [user, tickets, bookings, events, follows, offers, invitations, posts, reunions, notices, planNotices] = await Promise.all([
    User.findById(receiptRecipient).select('adminNotices deactivatedAt notifications timezone').lean(),
    SupportTicket.find({ owner: receiptRecipient, status: 'resolved', unread: true }).select('_id').lean(),
    TripBooking.find({ receiptRecipient, user: receiptRecipient, $or: [{ status: 'active' }, { paymentCancelled: true }] })
      .select('paymentCancelled receiptId receiptRead trip totalPrice busStop insurances personalData.fullName')
      .populate<{ trip: { title: string; startsAt: Date; cancellationPolicy?: string } | null }>('trip', 'title startsAt cancellationPolicy').lean(),
    Event.find({ receiptRecipient }).select('paymentCancelled receiptId receiptRead title').lean(),
    followNotices(receiptRecipient),
    waitlistNotices(receiptRecipient),
    invitationNotices(receiptRecipient),
    postNotices(receiptRecipient),
    reunionNotices(receiptRecipient),
    Enrollment.find({ user: receiptRecipient, status: 'active',
      $or: [{ promotionNoticeId: { $exists: true } }, { 'announcements.0': { $exists: true } }] })
      .select('promotionNoticeId announcements event')
      .populate<{ event: { _id: unknown; title: string } | null }>({
        path: 'event', select: 'title', match: { status: 'published' },
      }).lean(),
    spontaneousPlanNotices(receiptRecipient),
  ]);
  const { settings, zone } = preferences(user);
  const cancelledTrips = await TripBooking.find({ user: receiptRecipient, status: 'cancelled',
    departureNoticeId: { $exists: true } }).select('departureNoticeId trip')
    .populate<{ trip: { title: string; startsAt: Date } | null }>('trip', 'title startsAt').lean();
  const now = new Date();
  const show = user && !user.deactivatedAt && !silent(settings, zone, now);
  const scheduled = show && (settings.eventReminderBell || settings.eventChangeBell)
    ? await eventNotices(receiptRecipient, now, 'Read') : [];
  res.json([
    ...(show ? await taskNotices(receiptRecipient, zone, now) : []),
    ...cancelledTrips.map(item => ({
      id: item.departureNoticeId, read: false, title: 'Salida cancelada · ' + (item.trip?.title ?? 'Viaje'),
      message: 'Se ha cancelado tu reserva para la salida del ' +
        (item.trip?.startsAt.toLocaleString('es-ES', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' }) ?? 'viaje') +
        '. No se ha realizado ningún reembolso automático.',
    })),
    ...scheduled.filter(item => settings[`${item.kind}Bell`]).map(item => displayEventNotice(item, zone)),
    ...(user && !user.deactivatedAt ? tickets : []).map(ticket => ({
      id: ticket._id, support: true, read: false, title: 'Incidencia resuelta',
      message: 'Tienes una respuesta en el centro de ayuda.',
    })),
    ...notices.flatMap(({ event, announcements }) => event ? (announcements ?? []).map(n => ({
      id: n._id, announcement: true, title: 'Anuncio · ' + event.title, eventId: event._id, read: false, message: n.message,
    })) : []),
    ...notices.flatMap(p => p.event && p.promotionNoticeId ? [{
      id: p.promotionNoticeId, eventId: p.event._id, title: p.event.title, read: false, message: promotionMessage,
    }] : []),
    ...invitations,
    ...offers,
    ...(show ? planNotices : []),
    ...(show && settings.wallBell ? posts : []),
    ...(show && settings.reunionsBell ? reunions : []),
    ...(show ? follows.filter(item => item.followRequest ? settings.requestsBell : settings.activityBell) : []),
    ...(user?.adminNotices ?? []).slice().reverse().map(n => ({
      id: n._id, read: !!n.read, title: n.title ?? 'Administración', message: n.message,
    })),
    ...bookings.map(b => ({
      cancelled: b.paymentCancelled, id: b.receiptId, read: b.receiptRead, title: b.trip?.title ?? 'Viaje',
      booking: {
        policy: b.trip?.cancellationPolicy, name: b.personalData.fullName, startsAt: b.trip?.startsAt, total: b.totalPrice,
        stop: b.busStop?.location, insurances: b.insurances.map(i => i.name),
      },
    })),
    ...events.map(e => ({ cancelled: e.paymentCancelled, id: e.receiptId, read: e.receiptRead, title: e.title, eventId: e._id })),
  ]);
});

router.post('/:id/:action', async (req: AuthenticatedRequest, res) => {
  const { id, action } = req.params;
  if (!isObjectIdOrHexString(id) || (action !== 'read' && action !== 'cancel')) {
    res.status(400).json({ message: 'Solicitud no válida.' });
    return;
  }
  if (action === 'read') {
    const departure = await TripBooking.updateOne({ user: req.auth!.userId, departureNoticeId: id },
      { $unset: { departureNoticeId: 1 } }, { timestamps: false });
    if (departure.modifiedCount) return res.json({ ok: true });
    const ticket = await SupportTicket.updateOne({ _id: id, owner: req.auth!.userId, unread: true },
      { $unset: { unread: 1 } }, { timestamps: false });
    if (ticket.modifiedCount) return res.json({ ok: true });
    const reunion = await Event.updateOne(
      { _id: id, reunionUnreadBy: req.auth!.userId },
      { $pull: { reunionUnreadBy: req.auth!.userId } }, { timestamps: false },
    );
    if (reunion.modifiedCount) {
      res.json({ ok: true });
      return;
    }
    if (await readPostNotice(req.auth!.userId, String(id))) {
      res.json({ ok: true });
      return;
    }
    const announcement = await Enrollment.updateOne(
      { user: req.auth!.userId, 'announcements._id': id },
      { $pull: { announcements: { _id: id } } }, { timestamps: false },
    );
    if (announcement.modifiedCount) {
      res.json({ ok: true });
      return;
    }
    const promotion = await Enrollment.updateOne(
      { user: req.auth!.userId, promotionNoticeId: id },
      { $unset: { promotionNoticeId: 1 } }, { timestamps: false },
    );
    if (promotion.modifiedCount) {
      res.json({ ok: true });
      return;
    }
    if (await markSpontaneousPlanNoticeRead(req.auth!.userId, String(id))) {
      res.json({ ok: true });
      return;
    }
    const result = await Follow.updateOne(
      { follower: req.auth!.userId, 'notices._id': id },
      { $pull: { notices: { _id: id } } },
    );
    if (result.modifiedCount) {
      res.json({ ok: true });
      return;
    }
  }
  const filter = { receiptId: id, receiptRecipient: req.auth!.userId };
  const read = { $set: { receiptRead: true } };
  const booking = await TripBooking.updateOne(
    { ...filter, user: req.auth!.userId, ...(action === 'cancel' && { status: 'active' }) },
    action === 'cancel' ? { $set: { status: 'cancelled', adminPending: true } } : read,
    { timestamps: action === 'cancel' },
  );
  if (booking.matchedCount && action === 'cancel') {
    const row = await TripBooking.findOne(filter).select('trip').lean();
    if (row) await refreshPlan('trips', String(row.trip));
  }
  if (booking.matchedCount || (action === 'read' &&
      ((await Event.updateOne(filter, read, { timestamps: false })).matchedCount ||
        (await User.updateOne({ _id: req.auth!.userId, 'adminNotices._id': id },
          { $set: { 'adminNotices.$.read': true } }, { timestamps: false })).matchedCount))) {
    res.json({ ok: true });
    return;
  }
  if (action === 'read') {
    const user = await User.findById(req.auth!.userId).select('timezone').lean();
    const task = (await taskNotices(req.auth!.userId, profileZone(user?.timezone), new Date())).find(item => item.id === id);
    if (task) {
      const saved = await TripBooking.updateOne({ _id: task.reservationId, user: req.auth!.userId, status: taskStatus },
        { $addToSet: { taskReads: task.id } }, { timestamps: false });
      if (saved.matchedCount) return res.json({ ok: true });
    }
    const notice = (await eventNotices(req.auth!.userId, new Date(), 'Read')).find(item => item.id === id);
    if (notice) {
      const result = await Enrollment.updateOne({ _id: notice.seat, user: req.auth!.userId, status: 'active' },
        { $set: { [notice.kind + 'Read']: notice.id } }, { timestamps: false });
      if (result.modifiedCount) return res.json({ ok: true });
    }
  }
  res.status(409).json({ message: 'La notificación ya no está disponible.' });
});

export default router;
