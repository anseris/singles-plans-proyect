import { Follow } from '../models/follow.model.js';
import { followNotices } from '../services/follows.js';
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
  const [user, bookings, events, follows] = await Promise.all([
    User.findById(receiptRecipient).select('adminNotices').lean(),
    TripBooking.find({ receiptRecipient, user: receiptRecipient, $or: [{ status: 'active' }, { paymentCancelled: true }] })
      .select('paymentCancelled receiptId receiptRead trip totalPrice busStop insurances personalData.fullName')
      .populate<{ trip: { title: string; startsAt: Date; cancellationPolicy?: string } | null }>('trip', 'title startsAt cancellationPolicy').lean(),
    Event.find({ receiptRecipient }).select('paymentCancelled receiptId receiptRead title').lean(),
    followNotices(receiptRecipient),
  ]);
  res.json([
    ...follows,
    ...(user?.adminNotices ?? []).slice().reverse().map(n => ({
      id: n._id, read: !!n.read, title: 'Administración', message: n.message,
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
  if (booking.matchedCount || (action === 'read' &&
      ((await Event.updateOne(filter, read, { timestamps: false })).matchedCount ||
        (await User.updateOne({ _id: req.auth!.userId, 'adminNotices._id': id },
          { $set: { 'adminNotices.$.read': true } }, { timestamps: false })).matchedCount))) {
    res.json({ ok: true });
    return;
  }
  res.status(409).json({ message: 'La notificación ya no está disponible.' });
});

export default router;
