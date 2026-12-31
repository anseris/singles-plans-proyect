import { tripRoom } from './trip-chat.controller.js';
import { TripChatMessage } from '../models/trip-chat-message.model.js';
import type { Response } from 'express';
import { isObjectIdOrHexString, Types } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { EventChatMessage } from '../models/event-chat-message.model.js';
import { emojis } from '../models/chat-reaction.js';
import { User } from '../models/user.model.js';
import { getContactDecision } from '../services/contact-permission.js';
import { isBlockedBetween } from '../services/user-blocks.js';
import { access as groupAccess } from './group-chat.controller.js';
import { rooms as eventRooms } from './event-chat.controller.js';

type Channel = 'trips' | 'groups' | 'events' | 'private';

async function scope(req: AuthenticatedRequest, channel: Channel, id: string) {
  const user = req.auth!.userId;
  if (channel === 'trips') return (await tripRoom(req))?.messages;
  if (channel === 'events') {
    const [room] = await eventRooms(user, id);
    if (room) return { event: room.event, sequence: { $gt: room.since } };
    return;
  }
  if (channel === 'groups') {
    const context = await groupAccess(req);
    if (context) return { conversation: context.room._id, sequence: { $gt: context.me.since } };
    return;
  }
  const chat = await ChatConversation.findOne({ _id: id, participants: user }).lean();
  const other = chat?.participants.find(p => !p.equals(user));
  if (!chat || !other || !await User.exists({ _id: user, deactivatedAt: null })) return;
  if (req.method !== 'DELETE') {
    const recipient = await User.findOne({ _id: other, deactivatedAt: null }).select('contactPermission');
    if (!recipient || !(await getContactDecision(user, recipient)).allowed) return;
  }
  return { conversation: chat._id };
}

export function messageAction(channel: Channel) {
  return async (req: AuthenticatedRequest, res: Response) => {
    const { id, messageId } = req.params;
    const user = req.auth!.userId;
    const deny = () => { res.status(403).json({ message: 'No puedes modificar este mensaje.' }); };
    if (typeof id !== 'string' || typeof messageId !== 'string' ||
        !isObjectIdOrHexString(id) || !isObjectIdOrHexString(messageId)) return deny();
    const room = await scope(req, channel, id);
    if (!room) return deny();
    const _id = new Types.ObjectId(messageId);
    if (req.method === 'DELETE') {
      const owned = { ...room, _id, sender: new Types.ObjectId(user) };
      const result = channel === 'trips' ? await TripChatMessage.deleteOne(owned) : channel === 'events'
        ? await EventChatMessage.deleteOne(owned)
        : await ChatMessage.deleteOne({ ...owned, kind: { $in: ['user','plan'] }, paymentReceiptKey: { $exists: false } });
      if (!result.deletedCount) return deny();
      if (channel === 'private') {
        const last = await ChatMessage.findOne({ conversation: id })
          .sort({ createdAt: -1, _id: -1 }).select('createdAt').lean();
        await ChatConversation.updateOne({ _id: id, lastMessage: _id }, {
          $set: { lastMessage: last?._id ?? null, lastMessageAt: last?.createdAt ?? null },
        });
      }
    } else {
      const emoji = req.body?.emoji;
      if (emoji !== null && !emojis.includes(emoji)) {
        res.status(400).json({ message: 'Selecciona una reacción válida.' });
        return;
      }
      const filter = { ...room, _id };
      const message = channel === 'trips' ? await TripChatMessage.findOne(filter).select('sender').lean() : channel === 'events'
        ? await EventChatMessage.findOne(filter).select('sender').lean()
        : await ChatMessage.findOne(filter).select('sender').lean();
      if (!message || await isBlockedBetween(user, String(message.sender)) ||
          !await User.exists({ _id: message.sender, deactivatedAt: null })) return deny();
      const actor = new Types.ObjectId(user);
      const update = [{ $set: { reactions: { $concatArrays: [
        { $filter: {
          input: { $ifNull: ['$reactions', []] }, as: 'r', cond: { $ne: ['$$r.user', actor] },
        } },
        emoji ? [{ user: actor, emoji }] : [],
      ] } } }];
      const options = { updatePipeline: true, timestamps: false };
      const result = channel === 'trips' ? await TripChatMessage.updateOne(filter, update, options) : channel === 'events'
        ? await EventChatMessage.updateOne(filter, update, options)
        : await ChatMessage.updateOne(filter, update, options);
      if (!result.matchedCount) return deny();
    }
    res.sendStatus(204);
  };
}
