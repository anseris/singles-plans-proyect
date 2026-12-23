import { messageInput, planPreviews } from '../services/chat-plans.js';
import { eventInbox } from './event-chat.controller.js';
import { groupInbox } from './group-chat.controller.js';
import { quotes, resolveReply } from '../services/chat-replies.js';
import { visibleReactions } from '../services/chat-visibility.js';
import type { Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { User } from '../models/user.model.js';
import { getContactDecision } from '../services/contact-permission.js';
import { isBlockedBy } from '../services/user-blocks.js';

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

function isParticipant(conversation: { participants: mongoose.Types.ObjectId[] }, userId: string): boolean {
  return conversation.participants.some((participant) => String(participant) === userId);
}

function otherParticipantId(conversation: { participants: mongoose.Types.ObjectId[] }, userId: string): string {
  const participant = conversation.participants.find((value) => String(value) !== userId);
  return participant ? String(participant) : '';
}

export async function startConversation(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const senderId = req.auth!.userId;
    const recipientId = req.body?.['recipientId'];
    if (typeof recipientId !== 'string' || !mongoose.isValidObjectId(recipientId)) {
      res.status(400).json({ message: 'Selecciona un usuario válido.' });
      return;
    }

    const recipient = await User.findOne({ _id: recipientId, deactivatedAt: null })
      .select('contactPermission')
      .lean();
    if (!recipient) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }

    const decision = await getContactDecision(senderId, recipient, req.auth?.role === 'admin');
    if (!decision.allowed) {
      res.status(403).json({ message: decision.reason });
      return;
    }

    const pairKey = [senderId, recipientId].sort().join(':');
    let conversation = await ChatConversation.findOne({ pairKey });
    if (!conversation) {
      try {
        conversation = await ChatConversation.create({
          pairKey,
          participants: [senderId, recipientId],
        });
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        conversation = await ChatConversation.findOne({ pairKey });
        if (!conversation) throw error;
      }
    }

    res.status(200).json({ id: String(conversation._id) });
  } catch (error) {
    next(error);
  }
}

export async function listConversations(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.auth!.userId;
    const [groupChats, eventChats, conversations] = await Promise.all([
      groupInbox(userId),
      eventInbox(userId),
      ChatConversation.find({ participants: userId, lastMessage: { $ne: null } })
        .sort({ lastMessageAt: -1, updatedAt: -1 })
        .limit(50)
        .lean(),
    ]);

    const otherIds = conversations
      .map((conversation) => otherParticipantId(conversation, userId))
      .filter(Boolean);
    const lastMessageIds = conversations
      .map((conversation) => conversation.lastMessage)
      .filter((id): id is mongoose.Types.ObjectId => id !== null);
    const [users, messages, unread] = await Promise.all([
      User.find({ _id: { $in: otherIds } })
        .select('name avatarUrl contactPermission deactivatedAt')
        .lean(),
      ChatMessage.find({ _id: { $in: lastMessageIds } }).select('sender content createdAt').lean(),
      ChatMessage.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        { $match: { recipient: new mongoose.Types.ObjectId(userId), readAt: null } },
        { $group: { _id: '$conversation', count: { $sum: 1 } } },
      ]),
    ]);

    const usersById = new Map(users.map((user) => [String(user._id), user]));
    const messagesById = new Map(messages.map((message) => [String(message._id), message]));
    const unreadByConversation = new Map(unread.map((item) => [String(item._id), item.count]));
    const result = await Promise.all(
      conversations.map(async (conversation) => {
        const otherId = otherParticipantId(conversation, userId);
        if (req.auth?.role !== 'admin' && await isBlockedBy(otherId, userId)) return null;
        const otherUser = usersById.get(otherId);
        const lastMessage = conversation.lastMessage
          ? messagesById.get(String(conversation.lastMessage))
          : undefined;
        const lastMessagePayload = lastMessage
          ? {
              content: lastMessage.content,
              senderId: String(lastMessage.sender),
              createdAt: lastMessage.createdAt?.toISOString() ?? '',
            }
          : null;
        const unreadCount = unreadByConversation.get(String(conversation._id)) ?? 0;

        if (!otherUser) {
          return {
            id: String(conversation._id),
            otherUser: {
              id: otherId,
              name: 'Usuario eliminado',
              avatarUrl: '',
            },
            lastMessage: lastMessagePayload,
            unreadCount,
            canSend: false,
            blockedReason: 'Esta cuenta ya no existe.',
          };
        }

        const decision = otherUser.deactivatedAt
          ? { allowed: false, reason: 'Esta persona ha desactivado su cuenta.' }
          : await getContactDecision(userId, otherUser, req.auth?.role === 'admin');
        return {
          id: String(conversation._id),
          otherUser: {
            id: otherId,
            name: otherUser.name,
            avatarUrl: otherUser.avatarUrl ?? '',
          },
          lastMessage: lastMessagePayload,
          unreadCount,
          canSend: decision.allowed,
          blockedReason: decision.allowed ? '' : decision.reason,
        };
      }),
    );

    const inbox = [...groupChats, ...result.filter(conversation => conversation !== null), ...eventChats]
      .filter(item => item.lastMessage || ('invited' in item && item.invited));
    inbox.sort((a, b) => new Date(b.lastMessage?.createdAt ?? 0).getTime() -
      new Date(a.lastMessage?.createdAt ?? 0).getTime());
    res.json(inbox.sort((a, b) => Number('invited' in b && !!b.invited) - Number('invited' in a && !!a.invited)));
  } catch (error) {
    next(error);
  }
}

export async function getConversation(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const conversationId = req.params['id'];
    if (!conversationId || !mongoose.isValidObjectId(conversationId)) {
      res.status(404).json({ message: 'Conversación no encontrada.' });
      return;
    }

    const userId = req.auth!.userId;
    const conversation = await ChatConversation.findById(conversationId).lean();
    if (!conversation || !isParticipant(conversation, userId)) {
      res.status(404).json({ message: 'Conversación no encontrada.' });
      return;
    }

    const recipientId = otherParticipantId(conversation, userId);
    if (req.auth?.role !== 'admin' && await isBlockedBy(recipientId, userId)) {
      res.status(404).json({ message: 'Conversación no encontrada.' });
      return;
    }
    const [otherUser, messages] = await Promise.all([
      User.findOne({ _id: recipientId })
        .select('name avatarUrl contactPermission deactivatedAt')
        .lean(),
      ChatMessage.find({ conversation: conversation._id })
        .sort({ createdAt: -1, _id: -1 })
        .limit(100)
        .lean(),
    ]);
    const replies = await quotes(userId, { conversation: conversation._id }, messages);
    const reactions = await visibleReactions(userId, messages);
    const preview = await planPreviews(userId, messages);
    const messagePayload = messages.reverse().map((message) => ({
      reactions: reactions(message),
      reply: replies.get(String(message.replyTo)),
      id: String(message._id),
      senderId: String(message.sender),
      content: message.content,
      kind: message.kind,
      ...preview(message),
      eventId: message.event ? String(message.event) : null,
      createdAt: message.createdAt.toISOString(),
      readAt: message.readAt?.toISOString() ?? null,
    }));

    if (!otherUser) {
      res.json({
        id: String(conversation._id),
        otherUser: {
          id: recipientId,
          name: 'Usuario eliminado',
          avatarUrl: '',
        },
        canSend: false,
        blockedReason: 'Esta cuenta ya no existe.',
        messages: messagePayload,
      });
      return;
    }

    const decision = otherUser.deactivatedAt
      ? { allowed: false, reason: 'Esta persona ha desactivado su cuenta.' }
      : await getContactDecision(userId, otherUser, req.auth?.role === 'admin');
    res.json({
      id: String(conversation._id),
      otherUser: {
        id: recipientId,
        name: otherUser.name,
        avatarUrl: otherUser.avatarUrl ?? '',
      },
      canSend: decision.allowed,
      blockedReason: decision.allowed ? '' : decision.reason,
      messages: messagePayload,
    });
  } catch (error) {
    next(error);
  }
}

export async function markConversationRead(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const conversationId = req.params['id'];
    if (!conversationId || !mongoose.isValidObjectId(conversationId)) {
      res.status(404).json({ message: 'Conversación no encontrada.' });
      return;
    }

    const userId = req.auth!.userId;
    const conversation = await ChatConversation.findById(conversationId).lean();
    if (!conversation || !isParticipant(conversation, userId)) {
      res.status(404).json({ message: 'Conversación no encontrada.' });
      return;
    }

    await ChatMessage.updateMany(
      { conversation: conversation._id, recipient: userId, readAt: null },
      { $set: { readAt: new Date() } },
    );
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function sendMessage(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const conversationId = req.params['id'];
    if (!conversationId || !mongoose.isValidObjectId(conversationId)) {
      res.status(404).json({ message: 'Conversación no encontrada.' });
      return;
    }

    const senderId = req.auth!.userId;
    const conversation = await ChatConversation.findById(conversationId);
    if (!conversation || !isParticipant(conversation, senderId)) {
      res.status(404).json({ message: 'Conversación no encontrada.' });
      return;
    }

    const recipientId = otherParticipantId(conversation, senderId);
    const recipient = await User.findById(recipientId)
      .select('contactPermission deactivatedAt')
      .lean();
    if (!recipient) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }
    if (recipient.deactivatedAt) {
      res.status(403).json({
        message: 'Esta persona ha desactivado su cuenta y no puede recibir mensajes.',
      });
      return;
    }
    const decision = await getContactDecision(
      senderId, recipient, req.auth?.role === 'admin' && req.body?.kind !== 'plan',
    );
    if (!decision.allowed) {
      res.status(403).json({ message: decision.reason });
      return;
    }

    const input = await messageInput(req, res);
    if (!input) return;
    const reply = await resolveReply(senderId, { conversation: conversation._id }, req.body?.replyTo);
    if (reply === null) {
      res.status(400).json({ message: 'El mensaje original no está disponible.' });
      return;
    }
    const message = await ChatMessage.create({
      replyTo: reply?.id,
      conversation: conversation._id,
      sender: senderId,
      recipient: recipientId,
      ...input.fields,
    });
    conversation.lastMessage = message._id;
    conversation.lastMessageAt = message.createdAt;
    await conversation.save();

    res.status(201).json({
      reply,
      id: String(message._id),
      senderId,
      content: message.content,
      kind: message.kind,
      ...input.preview,
      eventId: null,
      createdAt: message.createdAt.toISOString(),
      readAt: null,
    });
  } catch (error) {
    next(error);
  }
}
