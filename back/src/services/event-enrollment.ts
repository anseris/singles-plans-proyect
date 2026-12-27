import { notifyFollowers } from './follows.js';
import mongoose from 'mongoose';
import { Event } from '../models/event.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Group } from '../models/group.model.js';
import { GroupMembership } from '../models/group-membership.model.js';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { UserBlock } from '../models/user-block.model.js';
import { User } from '../models/user.model.js';

export class SeatConflict extends Error {}

export const promotionMessage = 'Se ha liberado una plaza y has pasado de la lista de espera a asistentes. Tu asistencia está confirmada.';

export async function activateEventSeat(
  eventId: string,
  userId: string,
  joinGroup = false,
  promotionNoticeId?: mongoose.Types.ObjectId,
  answers?: Array<{ questionId: mongoose.Types.ObjectId; answer: string }>,
  guestCount = 0,
  chatOptIn = true,
) {
  const seats = 1 + guestCount;
  const reserved = await Event.findOneAndUpdate(
    { _id: eventId, status: 'published', startsAt: { $gt: new Date() }, $expr: { $lte: [{ $add: ['$enrolledCount', seats] }, '$capacity'] } },
    { $inc: { enrolledCount: seats } },
    { new: true }
  ).select('+chatSequence');
  if (!reserved) {
    throw new SeatConflict('No quedan plazas para este plan.');
  }
  // La reserva y el envío se serializan con el mismo bloqueo del evento.
  const chatSince = reserved.chatSequence ?? 0;
  let activated = false;
  try {
    // Si la persona se había desapuntado, se reactiva su reserva anterior.
    const answerSet = answers && answers.length > 0 ? { answers } : {};
    const answerUnset = {
      firstTimeGuide: 1, introductionOptIn: 1,
      ...(answers?.length ? {} : { answers: 1 }),
    };
    const activeSince = new Date();
    await Enrollment.findOneAndUpdate(
      { event: eventId, user: userId, status: 'cancelled' },
      promotionNoticeId
        ? { $set: { status: 'active', guestCount, chatOptIn, activeSince, chatSince, chatRead: chatSince, promotionNoticeId, ...answerSet }, $unset: { announcements: 1, checkedIn: 1, absent: 1, ...answerUnset } }
        : { $set: { status: 'active', guestCount, chatOptIn, activeSince, chatSince, chatRead: chatSince, ...answerSet }, $unset: { promotionNoticeId: 1, announcements: 1, checkedIn: 1, absent: 1, ...answerUnset } },
      { upsert: true, new: true, runValidators: true }
    );
    activated = true;
    if (joinGroup) {
      const group = await Group.findById(reserved.group).select('status');
      if (group && group.status !== 'cancelled') {
        await GroupMembership.updateOne(
          { group: reserved.group, user: userId },
          { $setOnInsert: { group: reserved.group, user: userId } },
          { upsert: true }
        );
      }
    }
  } catch (error) {
    if (activated) {
      await Enrollment.updateOne({ event: eventId, user: userId }, { $set: { status: 'cancelled' } });
    }
    await Event.updateOne({ _id: eventId }, { $inc: { enrolledCount: -seats } });
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      throw new SeatConflict('Ya tienes una plaza en este plan.');
    }
    throw error;
  }
}

export async function notifyEventEnrollment(eventId: string, title: string, userId: string) {
  await notifyFollowers(userId, 'event', eventId, title);
  try {
    await notifyBlockedUsersAboutEnrollment(new mongoose.Types.ObjectId(eventId), title, userId);
  } catch {
    // Un fallo de mensajería no invalida la inscripción.
  }
}

async function notifyBlockedUsersAboutEnrollment(eventId: mongoose.Types.ObjectId, eventTitle: string, enrolleeId: string): Promise<void> {
  const enrollee = await User.findById(enrolleeId).select('name').lean();
  const enrolleeName = enrollee?.name?.trim() || 'Alguien';
  const blocks = await UserBlock.find({ blocked: enrolleeId }).select('blocker').lean();
  if (!blocks.length) return;
  const blockerIds = blocks.map((b) => b.blocker);
  const enrolledBlockers = await Enrollment.find({
    event: eventId,
    user: { $in: blockerIds },
    status: { $ne: 'cancelled' },
  })
    .select('user')
    .lean();
  if (!enrolledBlockers.length) return;

  for (const enrollment of enrolledBlockers) {
    const recipientId = enrollment.user as mongoose.Types.ObjectId;
    const pairKey = [String(recipientId), enrolleeId].sort().join(':');
    let conversation = await ChatConversation.findOne({ pairKey });
    if (!conversation) {
      try {
        conversation = await ChatConversation.create({ pairKey, participants: [recipientId, enrolleeId] });
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: number }).code === 11000) {
          conversation = await ChatConversation.findOne({ pairKey });
        } else {
          throw error;
        }
      }
    }
    if (!conversation) continue;
    const content = `${enrolleeName} se ha apuntado al evento «${eventTitle}», al que tú también estás apuntado/a.`;
    const message = await ChatMessage.create({
      conversation: conversation._id,
      sender: enrolleeId,
      recipient: recipientId,
      content,
      kind: 'block-notice',
    });
    conversation.lastMessage = message._id;
    conversation.lastMessageAt = message.createdAt;
    await conversation.save();
  }
}
