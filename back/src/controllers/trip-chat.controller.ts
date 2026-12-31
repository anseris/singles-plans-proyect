import { messageInput, planPreviews } from '../services/chat-plans.js';
import { visibleReactions } from '../services/chat-visibility.js';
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
  const departure = await Trip.findOne(plan).select('_id title +chatSequence').lean();
  if (!departure) return null;
  return { filter, plan, title: departure.title, sequence: departure.chatSequence, since: booking.activeSince ?? booking.createdAt };
}

export async function tripRoom(req: AuthenticatedRequest) {
  const room = await membership(req);
  if (!room) return null;
  const viewer = req.auth!.userId;
  const [ids, blocked] = await Promise.all([
    TripBooking.distinct('user', room.filter),
    getBlockedUserIdsForViewer(viewer),
  ]);
  const users = await User.find({
    _id: { $in: ids.filter(id => !blocked.has(String(id))) }, deactivatedAt: null,
  }).select('name avatarUrl').sort({ name: 1 }).lean();
  const participants = users.map(user => ({
    id: String(user._id), name: user.name, avatarUrl: user.avatarUrl ?? '', mine: String(user._id) === viewer,
  }));
  const filter = { trip: room.filter.trip, sender: { $in: users.map(user => user._id) }, createdAt: { $gte: room.since } };
  return { ...room, participants, messages: filter };
}

export async function tripChat(req: AuthenticatedRequest, res: Response) {
  const room = await tripRoom(req);
  if (!room) return res.sendStatus(404);
  const { participants } = room;
  const messages = req.query['messages'] === '1'
    ? await TripChatMessage.find(room.messages).select('content createdAt sender').sort({ createdAt: -1, _id: -1 }).limit(100).lean()
    : [];
  return res.json({ participants, messages });
}

type Room = NonNullable<Awaited<ReturnType<typeof tripRoom>>>;

async function tripQuotes(room: Room, ids: string[]) {
  const originals = ids.length ? await TripChatMessage.find({ ...room.messages, _id: { $in: ids } })
    .select('sender content').lean() : [];
  return new Map(originals.map(row => [String(row._id), {
    id: String(row._id), content: row.content.slice(0, 180),
    senderName: room.participants.find(p => p.id === String(row.sender))?.name,
  }]));
}

export async function tripThread(req: AuthenticatedRequest, res: Response) {
  const room = await tripRoom(req);
  if (!room) return res.sendStatus(404);
  const viewer = req.auth!.userId;
  const rows = await TripChatMessage.find(room.messages).sort({ createdAt: -1, _id: -1 }).limit(100).lean();
  const names = new Map(room.participants.map(p => [p.id, p.name]));
  const [preview, reactions, replies] = await Promise.all([
    planPreviews(viewer, rows),
    visibleReactions(viewer, rows.map(row => ({ reactions: row.reactions?.filter(r => names.has(String(r.user))) }))),
    tripQuotes(room, rows.flatMap(row => row.replyTo ? [String(row.replyTo)] : [])),
  ]);
  const tripId = room.filter.trip;
  res.json({
    id: 'trip-' + tripId, tripId, otherUser: { id: tripId, name: room.title, avatarUrl: '' },
    canSend: true, blockedReason: '',
    messages: rows.reverse().map(row => ({
      ...preview(row), id: row._id, senderId: row.sender, senderName: names.get(String(row.sender)),
      content: row.content, createdAt: row.createdAt, readAt: null,
      reply: replies.get(String(row.replyTo)), reactions: reactions(row),
    })),
  });
}

export async function sendTripMessage(req: AuthenticatedRequest, res: Response) {
  const room = await tripRoom(req);
  if (!room) return res.sendStatus(404);
  const input = await messageInput(req, res);
  if (!input) return;
  const id = req.body?.replyTo;
  const reply = typeof id === 'string' && isObjectIdOrHexString(id)
    ? (await tripQuotes(room, [id])).get(id) : undefined;
  if (id !== undefined && !reply) return res.status(400).json({ message: 'El mensaje original no está disponible.' });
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
  const message = await TripChatMessage.create({
    trip: room.filter.trip, sequence: departure.chatSequence, sender: req.auth!.userId, ...input.fields, replyTo: reply?.id,
  });
  return res.status(201).json({
    ...input.preview, reply, id: message._id, senderId: message.sender, content: message.content,
    createdAt: message.createdAt, readAt: null,
  });
}
