import { refreshPlan } from '../services/plan-availability.js';
import type { Request, Response } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { User } from '../models/user.model.js';
import { createMailer, readSmtpConfig } from '../services/smtp.js';
import { sendAdminMessage } from '../services/admin-message.js';
import { getContactDecision } from '../services/contact-permission.js';

const tripFields = 'title destination startsAt endsAt';
const missing = { message: 'No se encontró la reserva.' };

export async function listBookings(req: Request, res: Response): Promise<void> {
  const { status = '', paymentMethod = '', pending = '', page = '1' } = req.query;
  if ((status !== '' && status !== 'active' && status !== 'pre_reserved' && status !== 'cancelled') ||
      (paymentMethod !== '' && paymentMethod !== 'form' && paymentMethod !== 'simulated_card' &&
       paymentMethod !== 'simulated_bizum' && paymentMethod !== 'unknown') ||
      (pending !== '' && pending !== 'true') || typeof page !== 'string' || !/^[1-9]\d{0,6}$/.test(page)) {
    res.status(400).json({ message: 'Filtros de reserva no válidos.' });
    return;
  }
  const filter = {
    ...(status && { status: status as typeof status }),
    ...(paymentMethod && { paymentMethod: paymentMethod === 'unknown' ? { $exists: false } : paymentMethod as typeof paymentMethod }),
    ...(pending && { adminPending: true }),
  };
  const limit = 20;
  const [total, items] = await Promise.all([
    TripBooking.countDocuments(filter),
    TripBooking.find(filter)
      .select('trip personalData.fullName status paymentMethod totalPrice adminPending createdAt updatedAt')
      .populate('trip', tripFields).sort({ updatedAt: -1, _id: -1 })
      .skip((Number(page) - 1) * limit).limit(limit).lean(),
  ]);
  res.json({ total, pages: Math.ceil(total / limit), items });
}

export async function bookingDetails(req: Request, res: Response): Promise<void> {
  const id = req.params['id'];
  const booking = isObjectIdOrHexString(id)
    ? await TripBooking.findById(id).select('-__v').populate('trip', tripFields).lean()
    : null;
  if (!booking) {
    res.status(404).json(missing);
    return;
  }
  res.json(booking);
}

export async function updateBooking(req: Request, res: Response): Promise<void> {
  const id = req.params['id'];
  if (!isObjectIdOrHexString(id)) {
    res.status(404).json(missing);
    return;
  }
  const { action, updatedAt } = req.body ?? {};
  if (!['confirm', 'cancel', 'review'].includes(action) || typeof updatedAt !== 'string' ||
      !Number.isFinite(Date.parse(updatedAt))) {
    res.status(400).json({ message: 'Acción de reserva no válida.' });
    return;
  }
  const updated = await TripBooking.findOneAndUpdate({
    _id: id, updatedAt: new Date(updatedAt),
    ...(action === 'confirm' && { status: 'pre_reserved' }),
    ...(action === 'cancel' && { status: { $in: ['pre_reserved', 'active'] } }),
    ...(action === 'review' && { adminPending: true }),
  }, { $set: {
    adminPending: false,
    ...(action === 'confirm' && { status: 'active', paidAt: new Date() }),
    ...(action === 'cancel' && { status: 'cancelled' }),
  } }, { new: true, runValidators: true }).select('trip status adminPending updatedAt');
  if (!updated) {
    res.status(409).json({ message: 'La reserva ha cambiado o ya no admite esta acción. Vuelve a abrir la ficha.' });
    return;
  }
  if (action === 'cancel') await refreshPlan('trips', String(updated.trip));
  res.json({ _id: updated._id, status: updated.status, adminPending: updated.adminPending, updatedAt: updated.updatedAt });
}

export async function contactBooking(req: AuthenticatedRequest, res: Response): Promise<void> {
  const id = req.params['id'];
  const channel = req.body?.channel;
  const text = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!text || text.length > 1800 || (channel !== 'email' && channel !== 'app')) {
    res.status(400).json({ message: 'Elige un canal y escribe un mensaje de hasta 1800 caracteres.' });
    return;
  }
  const booking = isObjectIdOrHexString(id)
    ? await TripBooking.findById(id).select('user trip personalData.email')
        .populate<{ trip: { title: string } | null }>('trip', 'title').lean()
    : null;
  if (!booking?.trip) {
    res.status(404).json(missing);
    return;
  }
  const recipient = await User.findById(booking.user).select('contactPermission deactivatedAt');
  if (!recipient || recipient.deactivatedAt) {
    res.status(409).json({ message: 'La cuenta ya no está activa.' });
    return;
  }
  const sender = req.auth!.userId;
  const title = booking.trip.title.replace(/[\r\n]+/g, ' ');
  if (channel === 'email') {
    const config = readSmtpConfig();
    if (!config) {
      res.status(503).json({ message: 'El envío de correo no está configurado.' });
      return;
    }
    try {
      await createMailer(config).sendMail({
        from: config.from,
        to: { name: '', address: booking.personalData.email },
        subject: 'Plandeando · Reserva de ' + title,
        text,
      });
    } catch {
      res.status(502).json({ message: 'No se pudo enviar el correo. Inténtalo de nuevo.' });
      return;
    }
  } else {
    const decision = await getContactDecision(sender, recipient, true);
    if (!decision.allowed) {
      res.status(403).json({ message: decision.reason });
      return;
    }
    await sendAdminMessage(sender, String(recipient._id), 'Reserva de ' + title + '\n\n' + text);
  }
  res.json({ message: channel === 'email' ? 'Correo enviado.' : 'Mensaje enviado en Plandeando.' });
}
