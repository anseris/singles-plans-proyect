import { deleteGroupChats } from './group-chat-lifecycle.js';
import { EventChatMessage } from '../models/event-chat-message.model.js';
import mongoose from 'mongoose';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { EventReview } from '../models/event-review.model.js';
import { Group } from '../models/group.model.js';
import { GroupMembership } from '../models/group-membership.model.js';

export const SUBSCRIPTION_PLANS = ['standard', 'pro'] as const;
export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];

export function isSubscriptionPlan(value: unknown): value is SubscriptionPlan {
  return value === 'standard' || value === 'pro';
}

/**
 * Último día del mes de la fecha indicada, a las 23:59:59.999. Es el momento
 * en el que se hace efectiva la baja de una suscripción de organizador.
 */
export function lastDayOfMonth(date: Date = new Date()): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
}

export async function deleteGroupsWithEvents(groupIds: mongoose.Types.ObjectId[]): Promise<void> {
  if (!groupIds.length) return;

  const events = await Event.find({ group: { $in: groupIds } }).select('_id').lean();
  const eventIds = events.map((event) => event._id);

  await Promise.all([
    EventChatMessage.deleteMany({ event: { $in: eventIds } }),
    eventIds.length
      ? Enrollment.deleteMany({ event: { $in: eventIds } })
      : Promise.resolve(),
    eventIds.length
      ? EventReview.deleteMany({ event: { $in: eventIds } })
      : Promise.resolve(),
    deleteGroupChats(groupIds),
    GroupMembership.deleteMany({ group: { $in: groupIds } }),
  ]);

  if (eventIds.length) await Event.deleteMany({ _id: { $in: eventIds } });
  await Group.deleteMany({ _id: { $in: groupIds } });
}

/**
 * Elimina los grupos cuya baja de suscripción ya ha vencido, junto con sus
 * eventos, reservas y membresías. Se ejecuta de forma perezosa desde las rutas
 * de grupos, eventos y suscripciones para no depender de un proceso externo.
 */
export async function processDueSubscriptionCancellations(
  now: Date = new Date(),
): Promise<string[]> {
  const dueGroups = await Group.find({
    subscriptionCancelAt: { $ne: null, $lte: now },
  })
    .select('_id')
    .lean();

  if (!dueGroups.length) return [];

  const groupIds = dueGroups.map((group) => group._id);
  await deleteGroupsWithEvents(groupIds);
  return groupIds.map(String);
}
