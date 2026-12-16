import mongoose from 'mongoose';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { User } from '../models/user.model.js';
import { isBlockedBetween } from './user-blocks.js';
import { sendUserNotificationEmailSafe } from './user-notification-email.js';

type ReviewNotificationKind = 'event-review' | 'event-review-reply';

const PREVIEW_LENGTH = 320;

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

function preview(value: string): string {
  const text = value.trim();
  if (text.length <= PREVIEW_LENGTH) return text;
  return `${text.slice(0, PREVIEW_LENGTH).trimEnd()}…`;
}

async function activeRecipients(ids: string[], senderId: string): Promise<Array<{ id: string; email: string }>> {
  const unique = [...new Set(ids)].filter(
    (id) => id && id !== senderId && mongoose.isValidObjectId(id),
  );
  if (!unique.length) return [];
  const users = await User.find({ _id: { $in: unique }, deactivatedAt: null })
    .select('_id email')
    .lean();
  return users.map((user) => ({ id: String(user._id), email: user.email || '' }));
}

async function sendNotification(
  senderId: string,
  recipientId: string,
  content: string,
  kind: ReviewNotificationKind,
  eventId: mongoose.Types.ObjectId | string,
): Promise<void> {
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
    }
  }
  if (!conversation) return;

  const message = await ChatMessage.create({
    conversation: conversation._id,
    sender: senderId,
    recipient: recipientId,
    content,
    kind,
    event: eventId,
  });
  conversation.lastMessage = message._id;
  conversation.lastMessageAt = message.createdAt;
  await conversation.save();
}

/**
 * Avisa a los organizadores del evento de que alguien acaba de dejar una
 * valoración. El aviso llega al chat y enlaza con la página del evento para
 * que puedan responder a la reseña.
 */
export async function notifyOrganizersAboutReview(input: {
  eventId: mongoose.Types.ObjectId | string;
  eventTitle: string;
  reviewerId: string;
  reviewerName: string;
  rating: number;
  comment: string;
  organizerIds: Array<string | undefined | null>;
}): Promise<void> {
  const recipients = await activeRecipients(
    input.organizerIds.map((id) => (id ? String(id) : '')),
    input.reviewerId,
  );
  if (!recipients.length) return;

  const comment = preview(input.comment);
  const commentLine = comment ? ` «${comment}»` : '';
  const content = `Nueva valoración de ${input.reviewerName} en «${input.eventTitle}»: ${input.rating}/5.${commentLine} Puedes responder desde la página del evento.`;

  for (const recipient of recipients) {
    if (await isBlockedBetween(input.reviewerId, recipient.id)) continue;
    await sendNotification(
      input.reviewerId,
      recipient.id,
      content,
      'event-review',
      input.eventId,
    );
    if (recipient.email) {
      await sendUserNotificationEmailSafe({
        to: recipient.email,
        subject: `Nueva valoración en «${input.eventTitle}»`,
        title: 'Nueva valoración en tu evento',
        message: content,
        actionPath: `/eventos/detalles/${String(input.eventId)}`,
        actionLabel: 'Ver el evento',
      });
    }
  }
}

/**
 * Avisa a la persona que escribió la reseña de que el organizador ha
 * respondido. También enlaza con la página del evento donde está la respuesta.
 */
export async function notifyReviewerAboutReply(input: {
  eventId: mongoose.Types.ObjectId | string;
  eventTitle: string;
  organizerId: string;
  reviewerId: string;
  replyContent: string;
}): Promise<void> {
  const recipients = await activeRecipients([input.reviewerId], input.organizerId);
  if (!recipients.length) return;

  const reply = preview(input.replyContent);
  const content = `He respondido a tu valoración de «${input.eventTitle}»: «${reply}». Puedes ver la respuesta en la página del evento.`;

  for (const recipient of recipients) {
    if (await isBlockedBetween(input.organizerId, recipient.id)) continue;
    await sendNotification(
      input.organizerId,
      recipient.id,
      content,
      'event-review-reply',
      input.eventId,
    );
    if (recipient.email) {
      await sendUserNotificationEmailSafe({
        to: recipient.email,
        subject: `Respuesta a tu valoración en «${input.eventTitle}»`,
        title: 'Han respondido a tu valoración',
        message: content,
        actionPath: `/eventos/detalles/${String(input.eventId)}`,
        actionLabel: 'Ver la respuesta',
      });
    }
  }
}
