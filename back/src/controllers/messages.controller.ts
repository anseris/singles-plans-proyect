import type { Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { User } from '../models/user.model.js';
import { getContactDecision } from '../services/contact-permission.js';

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

    const recipient = await User.findById(recipientId).select('contactPermission').lean();
    if (!recipient) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }

    const decision = await getContactDecision(senderId, recipient);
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
    const conversations = await ChatConversation.find({ participants: userId })
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .limit(50)
      .lean();
    if (!conversations.length) {
      res.json([]);
      return;
    }

    const otherIds = conversations
      .map((conversation) => otherParticipantId(conversation, userId))
      .filter(Boolean);
    const lastMessageIds = conversations
      .map((conversation) => conversation.lastMessage)
      .filter((id): id is mongoose.Types.ObjectId => id !== null);
    const [users, messages, unread] = await Promise.all([
      User.find({ _id: { $in: otherIds } }).select('name avatarUrl contactPermission').lean(),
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
        const otherUser = usersById.get(otherId);
        if (!otherUser) return null;
        const lastMessage = conversation.lastMessage
          ? messagesById.get(String(conversation.lastMessage))
          : undefined;
        const decision = await getContactDecision(userId, otherUser);
        return {
          id: String(conversation._id),
          otherUser: {
            id: otherId,
            name: otherUser.name,
            avatarUrl: otherUser.avatarUrl ?? '',
          },
          lastMessage: lastMessage
            ? {
                content: lastMessage.content,
                senderId: String(lastMessage.sender),
                createdAt: lastMessage.createdAt?.toISOString() ?? '',
              }
            : null,
          unreadCount: unreadByConversation.get(String(conversation._id)) ?? 0,
          canSend: decision.allowed,
          blockedReason: decision.allowed ? '' : decision.reason,
        };
      }),
    );

    res.json(result.filter((conversation) => conversation !== null));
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
    const [otherUser, messages] = await Promise.all([
      User.findById(recipientId).select('name avatarUrl contactPermission').lean(),
      ChatMessage.find({ conversation: conversation._id })
        .sort({ createdAt: -1, _id: -1 })
        .limit(100)
        .lean(),
    ]);
    if (!otherUser) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }

    const decision = await getContactDecision(userId, otherUser);
    res.json({
      id: String(conversation._id),
      otherUser: {
        id: recipientId,
        name: otherUser.name,
        avatarUrl: otherUser.avatarUrl ?? '',
      },
      canSend: decision.allowed,
      blockedReason: decision.allowed ? '' : decision.reason,
      messages: messages.reverse().map((message) => ({
        id: String(message._id),
        senderId: String(message.sender),
        content: message.content,
        createdAt: message.createdAt.toISOString(),
        readAt: message.readAt?.toISOString() ?? null,
      })),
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
    const content = typeof req.body?.['content'] === 'string' ? req.body['content'].trim() : '';
    if (!conversationId || !mongoose.isValidObjectId(conversationId)) {
      res.status(404).json({ message: 'Conversación no encontrada.' });
      return;
    }
    if (!content || content.length > 2000) {
      res.status(400).json({ message: 'El mensaje debe tener entre 1 y 2000 caracteres.' });
      return;
    }

    const senderId = req.auth!.userId;
    const conversation = await ChatConversation.findById(conversationId);
    if (!conversation || !isParticipant(conversation, senderId)) {
      res.status(404).json({ message: 'Conversación no encontrada.' });
      return;
    }

    const recipientId = otherParticipantId(conversation, senderId);
    const recipient = await User.findById(recipientId).select('contactPermission').lean();
    if (!recipient) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }
    const decision = await getContactDecision(senderId, recipient);
    if (!decision.allowed) {
      res.status(403).json({ message: decision.reason });
      return;
    }

    const message = await ChatMessage.create({
      conversation: conversation._id,
      sender: senderId,
      recipient: recipientId,
      content,
    });
    conversation.lastMessage = message._id;
    conversation.lastMessageAt = message.createdAt;
    await conversation.save();

    res.status(201).json({
      id: String(message._id),
      senderId,
      content: message.content,
      createdAt: message.createdAt.toISOString(),
      readAt: null,
    });
  } catch (error) {
    next(error);
  }
}
