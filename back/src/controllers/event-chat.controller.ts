import type { Response } from 'express';
import { isObjectIdOrHexString, Types, type PipelineStage } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { EventChatMessage } from '../models/event-chat-message.model.js';
import { User } from '../models/user.model.js';
import { getBlockedUserIdsForViewer } from '../services/user-blocks.js';
import { withPlan } from '../services/plan-availability.js';

async function rooms(user: string, id?: string) {
  const [account, memberships] = await Promise.all([
    User.exists({ _id: user, deactivatedAt: null }),
    Enrollment.find({ user, status: 'active', ...(id && { event: id }) })
      .select('event chatSince chatRead').lean(),
  ]);
  if (!account) return [];
  const seats = new Map(memberships.map(row => [String(row.event), row]));
  const events = await Event.find({
    status: 'published', chatEnabled: { $ne: false }, ...(id && { _id: id }),
    $or: [{ createdBy: user }, { _id: { $in: [...seats.keys()] } }],
  }).select('title createdBy chatSequence creatorChatRead').lean();

  return events.map(event => {
    const eventId = String(event._id);
    const owner = String(event.createdBy) === user;
    const seat = seats.get(eventId);
    const since = owner ? 0 : seat?.chatSince ?? 0;
    return {
      event: event._id, owner, since, sequence: event.chatSequence ?? 0,
      read: owner ? event.creatorChatRead ?? 0 : seat?.chatRead ?? since,
      summary: {
        id: 'event-' + eventId, eventId, canSend: true, blockedReason: '',
        otherUser: { id: eventId, name: event.title, avatarUrl: '' },
      },
    };
  });
}

type Room = Awaited<ReturnType<typeof rooms>>[number];

interface VisibleMessage {
  _id: Types.ObjectId;
  sender: Types.ObjectId;
  senderName: string;
  content: string;
  createdAt: Date;
}

// Aplicar visibilidad antes de elegir la última intervención o limitar el historial.
async function visibility(user: string) {
  const excluded = await getBlockedUserIdsForViewer(user);
  const sender = { $nin: [...excluded].map(id => new Types.ObjectId(id)) };
  const author: PipelineStage.Lookup['$lookup']['pipeline'] = [
    { $lookup: {
      from: User.collection.name, localField: 'sender', foreignField: '_id', as: 'author',
      pipeline: [{ $match: { deactivatedAt: null } }, { $project: { name: 1 } }],
    } },
    { $unwind: '$author' },
    { $set: { senderName: '$author.name' } },
  ];
  return { sender, author };
}

async function chatSummaries(user: string, started: Room[]) {
  if (!started.length) return [];
  const { sender, author } = await visibility(user);
  const cursor = (field: 'since' | 'read') => ({
    $switch: {
      branches: started.map(room => ({ case: { $eq: ['$_id', room.event] }, then: room[field] })),
      default: 0,
    },
  });
  // Dos búsquedas indexadas por evento. El contador solo recorre los mensajes posteriores a la lectura.
  const source = {
    from: EventChatMessage.collection.name, localField: '_id', foreignField: 'event',
  };
  return Event.aggregate<{ _id: Types.ObjectId; last: VisibleMessage; unreadCount: number }>([
    { $match: { _id: { $in: started.map(room => room.event) }, status: 'published', chatEnabled: { $ne: false } } },
    { $project: { since: cursor('since'), read: cursor('read') } },
    { $lookup: {
      ...source, as: 'latest', let: { since: '$since' },
      pipeline: [
        { $match: { sender, $expr: { $gt: ['$sequence', '$$since'] } } },
        { $sort: { sequence: -1 } }, ...author, { $limit: 1 },
      ],
    } },
    { $lookup: {
      ...source, as: 'unread', let: { read: '$read' },
      pipeline: [
        { $match: {
          sender: { ...sender, $ne: new Types.ObjectId(user) },
          $expr: { $gt: ['$sequence', '$$read'] },
        } },
        ...author, { $count: 'total' },
      ],
    } },
    { $project: { last: { $first: '$latest' }, unreadCount: { $first: '$unread.total' } } },
  ]);
}

export async function eventInbox(user: string) {
  const accessible = await rooms(user);
  const summaries = await chatSummaries(user, accessible.filter(room => room.sequence > room.since));
  const byEvent = new Map(summaries.map(row => [String(row._id), row]));
  return accessible.map(({ summary }) => {
    const row = byEvent.get(summary.eventId);
    const last = row?.last;
    return {
      ...summary, unreadCount: row?.unreadCount ?? 0,
      lastMessage: last ? {
        senderId: String(last.sender), senderName: last.senderName,
        content: last.content, createdAt: last.createdAt,
      } : null,
    };
  });
}

function denied(res: Response) {
  res.status(403).json({ message: 'No tienes acceso al chat de este evento.' });
}

function eventId(req: AuthenticatedRequest) {
  const id = req.params['eventId'];
  return typeof id === 'string' && isObjectIdOrHexString(id) ? id.toLowerCase() : null;
}

export async function getEventChat(req: AuthenticatedRequest, res: Response) {
  const id = eventId(req);
  if (!id) return denied(res);
  const user = req.auth!.userId;
  const [room] = await rooms(user, id);
  if (!room) return denied(res);
  const { sender, author } = await visibility(user);
  const messages = await EventChatMessage.aggregate<VisibleMessage>([
    { $match: { event: room.event, sender, sequence: { $gt: room.since } } },
    { $sort: { sequence: -1 } }, ...author,
    { $limit: 100 },
  ]);
  res.json({
    ...room.summary,
    messages: messages.reverse().map(message => ({
      id: message._id, senderId: message.sender, senderName: message.senderName,
      content: message.content, createdAt: message.createdAt, readAt: null,
    })),
  });
}

export async function readEventChat(req: AuthenticatedRequest, res: Response) {
  const id = eventId(req);
  if (!id) return denied(res);
  const user = req.auth!.userId;
  const [room] = await rooms(user, id);
  if (!room) return denied(res);
  if (room.sequence > room.read) {
    const result = room.owner
      ? await Event.updateOne({ _id: id, createdBy: user, status: 'published', chatEnabled: { $ne: false } },
          { $max: { creatorChatRead: room.sequence } }, { timestamps: false })
      : await Enrollment.updateOne({ event: id, user, status: 'active' },
          { $max: { chatRead: room.sequence } }, { timestamps: false });
    if (!result.matchedCount) return denied(res);
  }
  res.sendStatus(204);
}

export async function sendEventMessage(req: AuthenticatedRequest, res: Response) {
  const id = eventId(req);
  if (!id) return denied(res);
  const user = req.auth!.userId;
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!content || content.length > 2000) {
    res.status(400).json({ message: 'El mensaje debe tener entre 1 y 2000 caracteres.' });
    return;
  }
  await withPlan('events', id, async () => {
    const [room] = await rooms(user, id);
    if (!room) return denied(res);
    const event = await Event.findOneAndUpdate(
      { _id: id, status: 'published', chatEnabled: { $ne: false } }, { $inc: { chatSequence: 1 } },
      { returnDocument: 'after', timestamps: false },
    ).select('chatSequence').lean();
    if (!event?.chatSequence) return denied(res);
    const message = await EventChatMessage.create({
      event: id, sequence: event.chatSequence, sender: user, content,
    });
    res.status(201).json({
      id: message._id, senderId: user, content, createdAt: message.createdAt, readAt: null,
    });
  });
}
