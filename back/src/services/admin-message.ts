import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';

export async function adminConversation(adminId: string, recipientId: string) {
  const pairKey = [adminId, recipientId].sort().join(':');
  let conversation = await ChatConversation.findOne({ pairKey });
  if (!conversation) {
    try {
      conversation = await ChatConversation.create({ pairKey, participants: [adminId, recipientId] });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: number }).code === 11000) {
        conversation = await ChatConversation.findOne({ pairKey });
      } else {
        throw error;
      }
    }
  }
  if (!conversation) throw new Error('No se pudo crear la conversación.');
  return conversation;
}

export async function sendAdminMessage(
  adminId: string, recipientId: string, content: string, paymentReceiptKey?: string,
): Promise<void> {
  const conversation = await adminConversation(adminId, recipientId);
  const message = await ChatMessage.create({
    paymentReceiptKey,
    conversation: conversation._id,
    sender: adminId,
    recipient: recipientId,
    content,
    kind: 'user',
  });
  conversation.lastMessage = message._id;
  conversation.lastMessageAt = message.createdAt;
  await conversation.save();
}
