import mongoose from 'mongoose';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { Group } from '../models/group.model.js';
import {
  cancelOwnedSpontaneousPlansForDeactivation,
  restoreOwnedSpontaneousPlansForReactivation,
} from './spontaneous-plan-notices.js';

type NotificationKind = 'cancelled' | 'reactivated' | 'deleted';
type NotificationMessageKind = 'event-cancelled' | 'event-reactivated' | 'event-deleted';

const MESSAGE_KIND: Record<NotificationKind, NotificationMessageKind> = {
  cancelled: 'event-cancelled',
  reactivated: 'event-reactivated',
  deleted: 'event-deleted',
};

interface NotifiableEvent {
  _id: mongoose.Types.ObjectId;
  title: string;
}

interface LeanEnrollment {
  event: mongoose.Types.ObjectId;
  user: { _id?: mongoose.Types.ObjectId } | null;
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

async function sendNotification(
  senderId: mongoose.Types.ObjectId,
  recipientId: mongoose.Types.ObjectId,
  content: string,
  kind: NotificationMessageKind,
): Promise<void> {
  const pairKey = [String(senderId), String(recipientId)].sort().join(':');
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
  });
  conversation.lastMessage = message._id;
  conversation.lastMessageAt = message.createdAt;
  await conversation.save();
}

function notificationText(kind: NotificationKind, title: string): string {
  if (kind === 'cancelled') {
    return `El organizador ha desactivado su cuenta y el evento «${title}» queda cancelado.`;
  }
  if (kind === 'deleted') {
    return `El organizador ha eliminado su cuenta y el evento «${title}» queda cancelado.`;
  }
  return `El organizador ha reactivado su cuenta y el evento «${title}» vuelve a estar activo. Te esperamos.`;
}

function manualNotificationText(kind: 'event-cancelled' | 'event-deleted', title: string): string {
  return kind === 'event-cancelled'
    ? `El organizador ha cancelado el evento «${title}».`
    : `El organizador ha eliminado el evento «${title}».`;
}

async function notifyEnrolledUsers(
  senderId: mongoose.Types.ObjectId,
  events: NotifiableEvent[],
  kind: NotificationKind,
): Promise<void> {
  if (!events.length) return;

  const eventById = new Map(events.map((event) => [String(event._id), event]));
  const enrollments = await Enrollment.find({
    event: { $in: events.map((event) => event._id) },
    status: { $ne: 'cancelled' },
    user: { $ne: senderId },
  })
    .populate({ path: 'user', select: '_id deactivatedAt', match: { deactivatedAt: null } })
    .lean<LeanEnrollment[]>();

  for (const enrollment of enrollments) {
    const recipient = enrollment.user;
    if (!recipient?._id) continue;
    const event = eventById.get(String(enrollment.event));
    if (!event) continue;
    await sendNotification(
      senderId,
      recipient._id,
      notificationText(kind, event.title),
      MESSAGE_KIND[kind],
    );
  }
}

/**
 * Cancela los grupos y eventos que organiza una cuenta al desactivarse.
 * Guarda el estado previo para poder restaurarlos si la cuenta vuelve a activarse
 * y avisa por chat a las personas apuntadas a los eventos.
 */
export async function cancelOwnedPlansForDeactivation(userId: string): Promise<void> {
  const ownerId = new mongoose.Types.ObjectId(userId);

  const groups = await Group.find({ createdBy: ownerId, status: { $ne: 'cancelled' } })
    .select('_id')
    .lean();
  const groupIds = groups.map((group) => group._id);

  const eventFilter: Record<string, unknown> = {
    status: { $in: ['pending', 'published'] },
    startsAt: { $gt: new Date() },
  };
  eventFilter['$or'] = groupIds.length
    ? [{ createdBy: ownerId }, { group: { $in: groupIds } }]
    : [{ createdBy: ownerId }];
  const events = await Event.find(eventFilter).select('_id title status').lean();

  if (groups.length) {
    await Group.updateMany(
      { _id: { $in: groupIds } },
      { $set: { status: 'cancelled', cancelledByDeactivation: true } },
    );
  }

  if (events.length) {
    await Event.bulkWrite(
      events.map((event) => ({
        updateOne: {
          filter: { _id: event._id },
          update: {
            $set: {
              status: 'cancelled',
              cancelledByDeactivation: true,
              statusBeforeDeactivation: event.status,
            },
          },
        },
      })),
    );
  }

  await notifyEnrolledUsers(ownerId, events, 'cancelled');
  await cancelOwnedSpontaneousPlansForDeactivation(userId);
}

/**
 * Restaura los grupos y los eventos que aún están en plazo cuando la cuenta se
 * reactiva. Los eventos ya celebrados se quedan cancelados. Las personas
 * apuntadas a los eventos restaurados reciben un nuevo aviso por chat.
 */
export async function restoreOwnedPlansForReactivation(userId: string): Promise<void> {
  const ownerId = new mongoose.Types.ObjectId(userId);

  const groups = await Group.find({ createdBy: ownerId, cancelledByDeactivation: true })
    .select('_id')
    .lean();
  if (groups.length) {
    await Group.updateMany(
      { _id: { $in: groups.map((group) => group._id) } },
      { $set: { status: 'active', cancelledByDeactivation: false } },
    );
  }

  const ownedGroupIds = await Group.find({ createdBy: ownerId }).distinct('_id');
  const eventFilter: Record<string, unknown> = { cancelledByDeactivation: true };
  eventFilter['$or'] = ownedGroupIds.length
    ? [{ createdBy: ownerId }, { group: { $in: ownedGroupIds } }]
    : [{ createdBy: ownerId }];
  const flaggedEvents = await Event.find(eventFilter)
    .select('_id title group startsAt statusBeforeDeactivation')
    .lean();

  const eventGroupIds = [...new Set(flaggedEvents.map((event) => String(event.group)))];
  const activeGroupIds = new Set(
    (
      await Group.find({ _id: { $in: eventGroupIds }, status: 'active' }).distinct('_id')
    ).map(String),
  );

  const now = Date.now();
  const upcoming = flaggedEvents.filter(
    (event) =>
      activeGroupIds.has(String(event.group)) &&
      new Date(event.startsAt).getTime() > now,
  );
  const past = flaggedEvents.filter(
    (event) =>
      !activeGroupIds.has(String(event.group)) ||
      new Date(event.startsAt).getTime() <= now,
  );

  if (upcoming.length) {
    await Event.bulkWrite(
      upcoming.map((event) => ({
        updateOne: {
          filter: { _id: event._id },
          update: {
            $set: {
              status: event.statusBeforeDeactivation ?? 'published',
              cancelledByDeactivation: false,
            },
            $unset: { statusBeforeDeactivation: 1 },
          },
        },
      })),
    );
  }

  if (past.length) {
    await Event.updateMany(
      { _id: { $in: past.map((event) => event._id) } },
      {
        $set: { cancelledByDeactivation: false },
        $unset: { statusBeforeDeactivation: 1 },
      },
    );
  }

  await notifyEnrolledUsers(ownerId, upcoming, 'reactivated');
  await restoreOwnedSpontaneousPlansForReactivation(userId);
}

/**
 * Avisa por chat a las personas apuntadas a los eventos que se van a eliminar
 * junto con la cuenta. Los mensajes se conservan después del borrado.
 */
export async function notifyOwnedEventAttendeesBeforeDeletion(userId: string): Promise<void> {
  const ownerId = new mongoose.Types.ObjectId(userId);

  const ownedGroupIds = await Group.find({ createdBy: ownerId }).distinct('_id');
  const eventFilter: Record<string, unknown> = {
    status: { $in: ['pending', 'published'] },
    startsAt: { $gt: new Date() },
  };
  eventFilter['$or'] = ownedGroupIds.length
    ? [{ createdBy: ownerId }, { group: { $in: ownedGroupIds } }]
    : [{ createdBy: ownerId }];

  const events = await Event.find(eventFilter).select('_id title').lean();
  await notifyEnrolledUsers(ownerId, events, 'deleted');
  await cancelOwnedSpontaneousPlansForDeactivation(userId);
}

export async function notifyAttendeesAboutEvent(
  eventId: string,
  senderId: string,
  title: string,
  kind: 'event-cancelled' | 'event-deleted',
): Promise<void> {
  const eventObjectId = new mongoose.Types.ObjectId(eventId);
  const senderObjectId = new mongoose.Types.ObjectId(senderId);
  const enrollments = await Enrollment.find({
    event: eventObjectId,
    status: { $ne: 'cancelled' },
    user: { $ne: senderObjectId },
  })
    .populate({ path: 'user', select: '_id deactivatedAt', match: { deactivatedAt: null } })
    .lean<LeanEnrollment[]>();

  for (const enrollment of enrollments) {
    const recipient = enrollment.user;
    if (!recipient?._id) continue;
    await sendNotification(senderObjectId, recipient._id, manualNotificationText(kind, title), kind);
  }
}
