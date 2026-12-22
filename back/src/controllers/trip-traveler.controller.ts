import { taskView, type TripTask } from '../services/trip-tasks.js';
import type { Response } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { sendTripDocument } from '../services/trip-documents.js';

const missing = { message: 'No se encontró la reserva.' };
const visibleStatus = { $in: ['active', 'pre_reserved'] as Array<'active' | 'pre_reserved'> };

export async function listReservations(req: AuthenticatedRequest, res: Response): Promise<void> {
  const bookings = await TripBooking.find({ user: req.auth!.userId, status: visibleStatus })
    .select('trip status totalPrice paymentMethod paidAt documents._id updatedAt')
    .populate('trip', 'title destination startsAt endsAt imageUrl')
    .sort({ createdAt: -1 })
    .lean();
  res.json(bookings.filter((booking) => booking.trip).map((booking) => ({
    _id: booking._id,
    status: booking.status,
    totalPrice: booking.totalPrice,
    paid: !!booking.paidAt || booking.paymentMethod !== 'form',
    documentCount: booking.documents?.length ?? 0,
    trip: booking.trip,
  })));
}

export async function reservationPanel(req: AuthenticatedRequest, res: Response): Promise<void> {
  const id = req.params['id'];
  const booking = isObjectIdOrHexString(id)
    ? await TripBooking.findOne({ _id: id, user: req.auth!.userId, status: visibleStatus })
        .select('trip completedTasks status insurances busStop room basePrice insuranceTotal busTotal roomTotal totalPrice paymentMethod paidAt documents createdAt updatedAt')
        .populate({
          path: 'trip',
          select: 'title destination startsAt endsAt days imageUrl detailImageUrl itinerary hotel cancellationPolicy coordinator +coordinatorContact checklist',
        })
        .lean()
    : null;
  const trip = booking?.trip as unknown as {
    coordinator?: boolean;
    coordinatorContact?: { name?: string; phone?: string; email?: string };
    hotel?: { name?: string; location?: string; website?: string };
    [key: string]: unknown;
  } | null;
  if (!booking || !trip) {
    res.status(404).json(missing);
    return;
  }
  const { coordinatorContact, hotel, checklist, ...publicTrip } = trip;
  const contact = trip.coordinator ? coordinatorContact : undefined;
  res.json({
    _id: booking._id,
    status: booking.status,
    createdAt: booking.createdAt,
    updatedAt: booking.updatedAt,
    trip: { ...publicTrip, hotel: { name: hotel?.name ?? '', location: hotel?.location ?? '', website: hotel?.website ?? '' } },
    payment: {
      status: booking.paidAt || booking.paymentMethod !== 'form' ? 'paid' : 'pending',
      method: booking.paymentMethod,
      paidAt: booking.paidAt ?? null,
      basePrice: booking.basePrice,
      insuranceTotal: booking.insuranceTotal,
      busTotal: booking.busTotal,
      roomTotal: booking.roomTotal ?? 0,
      totalPrice: booking.totalPrice,
    },
    insurances: booking.insurances,
    busStop: booking.busStop,
    room: booking.room ?? null,
    checklist: ((checklist ?? []) as TripTask[]).map(task => ({
      ...taskView(task), done: booking.completedTasks?.some(done => done.equals(task._id)) ?? false,
    })),
    documents: booking.documents.map((document) => ({
      id: document._id,
      kind: document.kind,
      name: document.name,
      mimeType: document.mimeType,
      size: document.size,
      uploadedAt: document.uploadedAt,
    })),
    coordinator: contact && (contact.name || contact.phone || contact.email)
      ? { name: contact.name ?? '', phone: contact.phone ?? '', email: contact.email ?? '' }
      : null,
  });
}

export async function downloadMyDocument(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { id, documentId } = req.params;
  const booking = isObjectIdOrHexString(id) && isObjectIdOrHexString(documentId)
    ? await TripBooking.findOne({ _id: id, user: req.auth!.userId, status: visibleStatus }).select('documents').lean()
    : null;
  const document = booking?.documents.find((item) => String(item._id) === documentId);
  if (!document) {
    res.status(404).json({ message: 'No se encontró el documento.' });
    return;
  }
  sendTripDocument(res, document);
}
