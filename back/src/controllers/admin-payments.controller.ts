import { refreshPlan } from '../services/plan-availability.js';
import type { Request, Response } from 'express';
import { Types, isObjectIdOrHexString, type PipelineStage } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { getContactDecision } from '../services/contact-permission.js';
import { adminConversation } from '../services/admin-message.js';
import { Event } from '../models/event.model.js';
import { Group } from '../models/group.model.js';
import { PlanSettings } from '../models/plan-settings.model.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { User } from '../models/user.model.js';
import { sendUserNotificationEmailSafe } from '../services/user-notification-email.js';

const pageSize = 20;

interface Filters {
  q: string;
  status: string;
  period: string;
  archived: boolean;
}

function paginate(kind: string, page: number, id?: Types.ObjectId, filters?: Filters): PipelineStage[] {
  return [
    ...(id ? [{ $match: { _id: id } }] : []),
    { $set: { legacyKey: { $concat: [kind + ':', { $toString: '$_id' }, ':', { $toString: '$date' }] } } },
    { $lookup: {
      from: ChatMessage.collection.name, localField: 'legacyKey', foreignField: 'paymentReceiptKey',
      pipeline: [{ $project: { _id: 1 } }, { $limit: 1 }], as: 'legacy',
    } },
    { $set: {
      checked: { $or: [
        { $ifNull: ['$paymentChecked', { $ne: [{ $ifNull: ['$receiptId', null] }, null] }] },
        { $gt: [{ $size: '$legacy' }, 0] },
      ] },
      past: { $and: [{ $ne: [{ $ifNull: ['$endsAt', null] }, null] }, { $lte: ['$endsAt', '$$NOW'] }] },
      distance: { $abs: { $subtract: [{ $ifNull: ['$startsAt', '$date'] }, '$$NOW'] } },
    } },
    ...(filters ? [{ $match: {
      archived: filters.archived,
      ...(filters.status === 'cancelled' && { cancelled: true }),
      ...(['checked', 'unchecked'].includes(filters.status) && {
        cancelled: false, checked: filters.status === 'checked',
      }),
      ...(filters.period === 'past' && { past: true }),
      ...(filters.period === 'upcoming' && { startsAt: { $gt: new Date() } }),
      ...(filters.period === 'ongoing' && { startsAt: { $lte: new Date() }, past: false }),
      ...(filters.q && { $or: ['title', 'payer', 'group'].map(field => ({
        [field]: { $regex: filters.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' },
      })) }),
    } }] : []),
    { $sort: { past: 1, distance: 1, date: -1, _id: -1 } },
    { $unset: ['legacyKey', 'legacy', 'receiptId', 'paymentChecked', 'distance'] },
    { $facet: {
      items: [{ $skip: (page - 1) * pageSize }, { $limit: pageSize }],
      count: [{ $count: 'value' }],
    } },
    { $project: {
      items: 1,
      total: { $ifNull: [{ $first: '$count.value' }, 0] },
    } },
  ];
}

async function tripPayments(page: number, id?: Types.ObjectId, filters?: Filters) {
  return TripBooking.aggregate([
    { $match: {
      totalPrice: { $gt: 0 },
      $or: [
        { paymentMethod: { $in: ['simulated_card', 'simulated_bizum'] } },
        { paymentMethod: 'form', status: 'active' },
        { paymentMethod: 'form', paidAt: { $type: 'date' } },
      ],
    } },
    { $lookup: { from: Trip.collection.name, localField: 'trip', foreignField: '_id', as: 'trip',
      pipeline: [{ $project: { title: 1, startsAt: 1, endsAt: 1 } }] } },
    { $project: {
      date: { $ifNull: ['$paidAt', '$createdAt'] },
      approximateDate: { $eq: [{ $ifNull: ['$paidAt', null] }, null] },
      title: { $first: '$trip.title' },
      startsAt: { $first: '$trip.startsAt' }, endsAt: { $first: '$trip.endsAt' },
      archived: { $ifNull: ['$paymentArchived', false] }, paymentChecked: 1,
      receiptId: 1,
      payerId: '$user',
      payer: '$personalData.fullName',
      amount: '$totalPrice',
      method: '$paymentMethod',
      cancelled: { $eq: ['$status', 'cancelled'] },
    } },
    ...paginate('trips', page, id, filters),
  ]);
}

async function eventPayments(page: number, id?: Types.ObjectId, filters?: Filters) {
  const settings = await PlanSettings.findOne({ key: 'group-plans' }).lean();
  // Los eventos anteriores al registro de la tarifa siguen la simulación de Suscripciones.
  return Event.aggregate([
    { $setWindowFields: {
      partitionBy: '$group', sortBy: { createdAt: 1, _id: 1 },
      output: { position: { $sum: 1, window: { documents: ['unbounded', 'current'] } } },
    } },
    { $lookup: { from: Group.collection.name, localField: 'group', foreignField: '_id', as: 'group',
      pipeline: [{ $project: { name: 1, plan: 1, createdBy: 1 } }] } },
    { $unwind: '$group' },
    { $match: { $or: [
      { simulatedCreationFee: { $gt: 0 } },
      { simulatedCreationFee: { $exists: false }, 'group.plan': 'standard',
        position: { $gt: settings?.standardFreeEvents ?? 3 } },
    ] } },
    { $lookup: { from: User.collection.name, localField: 'group.createdBy', foreignField: '_id', as: 'owner',
      pipeline: [{ $project: { name: 1 } }] } },
    { $project: {
      receiptId: 1,
      startsAt: 1, endsAt: 1, paymentChecked: 1, archived: { $literal: false },
      cancelled: { $ifNull: ['$paymentCancelled', false] },
      payerId: { $first: '$owner._id' },
      date: '$createdAt', title: 1, group: '$group.name', payer: { $first: '$owner.name' },
      amount: { $ifNull: ['$simulatedCreationFee', settings?.standardPrice ?? 2] },
      method: { $cond: [{ $gt: ['$simulatedCreationFee', 0] }, 'simulated_card', 'estimated'] },
    } },
    { $match: { amount: { $gt: 0 } } },
    ...paginate('events', page, id, filters),
  ]);
}

export async function listPayments(req: Request, res: Response): Promise<void> {
  const kind = req.params['kind'];
  const page = req.query['page'] ?? '1';
  if ((kind !== 'events' && kind !== 'trips') || typeof page !== 'string' || !/^[1-9]\d{0,6}$/.test(page)) {
    res.status(400).json({ message: 'Tipo de pago o página no válidos.' });
    return;
  }
  const { q = '', status = '', period = '', archived = 'false' } = req.query;
  if (typeof q !== 'string' || q.length > 120 ||
      typeof status !== 'string' || !['', 'checked', 'unchecked', 'cancelled'].includes(status) ||
      typeof period !== 'string' || !['', 'past', 'upcoming', 'ongoing'].includes(period) ||
      (archived !== 'true' && archived !== 'false')) {
    res.status(400).json({ message: 'Filtros de pago no válidos.' });
    return;
  }
  const filters = { q: q.trim(), status, period, archived: archived === 'true' };
  const query = kind === 'trips' ? tripPayments : eventPayments;
  const [result] = await query(Number(page), undefined, filters);
  const items: PaymentRow[] = result.items;
  res.json({
    total: result.total,
    pages: Math.ceil(result.total / pageSize),
    items: items.map(({ payerId, ...item }) => ({ ...item, canContact: !!payerId })),
  });
}

interface PaymentRow {
  checked: boolean;
  past: boolean;
  archived: boolean;
  cancelled?: boolean;
  _id: Types.ObjectId;
  payerId?: Types.ObjectId;
  date: Date;
  title?: string;
  amount?: number;
}


export async function paymentAction(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { kind, id } = req.params;
  const action = req.body?.action;
  if ((kind !== 'events' && kind !== 'trips') || typeof id !== 'string' ||
      !isObjectIdOrHexString(id) || !['check', 'chat', 'cancel', 'archive', 'restore', 'delete'].includes(action)) {
    res.status(400).json({ message: 'Acción de pago no válida.' });
    return;
  }
  const paymentId = new Types.ObjectId(id);
  const [result] = await (kind === 'trips' ? tripPayments(1, paymentId) : eventPayments(1, paymentId));
  const item: PaymentRow | undefined = result.items[0];
  if (!item?.payerId) {
    res.status(404).json({ message: 'No se encontró el pago o su titular.' });
    return;
  }
  if (req.body.date !== item.date.toISOString()) {
    res.status(409).json({ message: 'El pago ha cambiado. Actualiza el listado.' });
    return;
  }
  const current = {
    _id: paymentId, user: item.payerId,
    $expr: { $eq: [{ $ifNull: ['$paidAt', '$createdAt'] }, item.date] },
  };
  if (['archive', 'restore', 'delete'].includes(action)) {
    if (kind !== 'trips' || !item.past) {
      res.status(409).json({ message: 'El viaje debe haber terminado.' });
      return;
    }
    const changed = action === 'delete'
      ? await TripBooking.findOneAndDelete(current)
      : await TripBooking.findOneAndUpdate(current, { paymentArchived: action === 'archive' });
    if (!changed) {
      res.status(409).json({ message: 'La reserva ha cambiado.' });
      return;
    }
    res.json({ ok: true });
    return;
  }
  const recipient = await User.findOne({ _id: item.payerId, deactivatedAt: null }).select('contactPermission email');
  if (!recipient) {
    res.status(404).json({ message: 'La cuenta ya no está disponible.' });
    return;
  }
  if (action === 'cancel') {
    const notification = {
      receiptId: new Types.ObjectId(), receiptRecipient: recipient._id, receiptRead: false,
      paymentCancelled: true, paymentChecked: item.checked,
    };
    const changed = kind === 'trips'
      ? await TripBooking.findOneAndUpdate({ ...current, status: 'active' },
          { $set: { ...notification, status: 'cancelled', adminPending: false } })
      : await Event.findOneAndUpdate({ _id: paymentId, paymentCancelled: { $ne: true } },
          { $set: notification });
    if (!changed) {
      res.status(409).json({ message: 'El pago ya está cancelado o ha cambiado.' });
      return;
    }
    if ('trip' in changed) await refreshPlan('trips', String(changed.trip));
    if (recipient.email) {
      await sendUserNotificationEmailSafe({
        to: recipient.email,
        subject: `Pago cancelado: ${item.title ?? 'Plandeando'}`,
        title: 'Pago cancelado',
        message: `Tu pago de «${item.title ?? 'tu reserva'}» ha sido cancelado por administración.`,
        actionPath: '/eventos',
        actionLabel: 'Ver en Plandeando',
      });
    }
    res.json({ ok: true });
    return;
  }
  if (action === 'check') {
    if (item.cancelled) {
      res.status(409).json({ message: 'La reserva ya está cancelada.' });
      return;
    }
    const filter = { _id: paymentId, receiptId: null };
    const update = { $set: {
      receiptId: new Types.ObjectId(), receiptRecipient: recipient._id, receiptRead: false,
    } };
    const active = { ...current, status: 'active' as const };
    // Leer o comprobar el aviso no modifica la versión de la ficha administrativa.
    const options = { timestamps: false };
    let notified = false;
    if (kind === 'trips') {
      const result = await TripBooking.updateOne({ ...active, ...filter }, update, options);
      if (!result.matchedCount && !await TripBooking.exists(active)) {
        res.status(409).json({ message: 'La reserva ha cambiado.' });
        return;
      }
      notified = result.matchedCount > 0;
    } else {
      const result = await Event.updateOne(filter, update, options);
      if (!result.matchedCount && !await Event.exists({ _id: paymentId, paymentCancelled: { $ne: true } })) {
        res.status(409).json({ message: 'El pago ha cambiado.' });
        return;
      }
      notified = result.matchedCount > 0;
    }
    if (notified && recipient.email) {
      await sendUserNotificationEmailSafe({
        to: recipient.email,
        subject: `Pago comprobado: ${item.title ?? 'Plandeando'}`,
        title: 'Pago comprobado',
        message: `Tu pago de «${item.title ?? 'tu reserva'}» ha sido comprobado.`,
        actionPath: '/eventos',
        actionLabel: 'Ver en Plandeando',
      });
    }
    res.json({ checked: true });
    return;
  }
  const sender = req.auth!.userId;
  const decision = await getContactDecision(sender, recipient, true);
  if (!decision.allowed) {
    res.status(403).json({ message: decision.reason });
    return;
  }
  const recipientId = String(recipient._id);
  const conversation = await adminConversation(sender, recipientId);
  conversation.paymentAdmin = new Types.ObjectId(sender);
  await conversation.save();
  res.json({ id: String(conversation._id) });
}

export async function pendingPayments() {
  const filters = { q: '', period: '', status: 'unchecked', archived: false };
  const [[trips], [events]] = await Promise.all([
    tripPayments(1, undefined, filters), eventPayments(1, undefined, filters),
  ]);
  return { trips: trips.total, events: events.total };
}
