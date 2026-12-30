import type { Response } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { TripChatMessage } from '../models/trip-chat-message.model.js';
import { User } from '../models/user.model.js';
import { getBlockedUserIdsForViewer } from '../services/user-blocks.js';

async function membership(req: AuthenticatedRequest) {
  const trip = req.params['id'];
  if (typeof trip !== 'string' || !isObjectIdOrHexString(trip)) return null;
  const filter = { trip, status: 'active' as const, chatOptIn: true };
  const booking = await TripBooking.findOne({ ...filter, user: req.auth!.userId })
    .select('createdAt +activeSince').lean();
  if (!booking) return null;
  const plan = { _id: trip, publication: 'published' as const, operation: { $ne: 'cancelled' as const } };
  const departure = await Trip.findOne(plan).select('_id +chatSequence').lean();
  if (!departure) return null;
  return { filter, plan, sequence: departure.chatSequence, since: booking.activeSince ?? booking.createdAt };
}

export async function tripChat(req: AuthenticatedRequest, res: Response) {
  const room = await membership(req);
  if (!room) return res.sendStatus(404);
  const viewer = req.auth!.userId;
  const [ids, blocked] = await Promise.all([
    TripBooking.distinct('user', room.filter),
    getBlockedUserIdsForViewer(viewer),
  ]);
  const users = await User.find({
    _id: { $in: ids.filter(id => !blocked.has(String(id))) }, deactivatedAt: null,
  }).select('name').sort({ name: 1 }).lean();
  const participants = users.map(user => ({ id: String(user._id), name: user.name, mine: String(user._id) === viewer }));
  const messages = req.query['messages'] === '1'
    ? await TripChatMessage.find({
        trip: room.filter.trip, sender: { $in: users.map(user => user._id) }, createdAt: { $gte: room.since },
      }).select('content createdAt sender').sort({ createdAt: -1, _id: -1 }).limit(100).lean()
    : [];
  return res.json({ participants, messages });
}

export async function sendTripMessage(req: AuthenticatedRequest, res: Response) {
  const room = await membership(req);
  if (!room) return res.sendStatus(404);
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!content || content.length > 2000) return res.status(400).json({ message: 'Escribe entre 1 y 2000 caracteres.' });
  // Inicializa el contador sin sobrescribir los incrementos de otros envíos simultáneos.
  if (room.sequence == null) {
    const last = await TripChatMessage.findOne({ trip: room.filter.trip, sequence: { $gte: 0 } })
      .sort({ sequence: -1 }).select('sequence').lean();
    await Trip.updateOne({ ...room.plan, chatSequence: null },
      { $set: { chatSequence: last?.sequence ?? 0 } }, { timestamps: false });
  }
  const departure = await Trip.findOneAndUpdate(room.plan, { $inc: { chatSequence: 1 } },
    { returnDocument: 'after', timestamps: false }).select('_id +chatSequence').lean();
  if (departure?.chatSequence == null) return res.sendStatus(404);
  await TripChatMessage.create({
    trip: room.filter.trip, sequence: departure.chatSequence, sender: req.auth!.userId, content,
  });
  return res.sendStatus(201);
}
