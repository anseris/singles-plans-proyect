import mongoose, { Types } from 'mongoose';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { SpontaneousPlan } from '../models/spontaneous-plan.model.js';
import { SpontaneousPlanEnrollment } from '../models/spontaneous-plan-enrollment.model.js';
import { User } from '../models/user.model.js';
import { getHiddenUserIdsForViewer } from './user-blocks.js';
import { readSmtpConfig } from './smtp.js';
import { sendUserNotificationEmailSafe } from './user-notification-email.js';

type NoticeKind =
  | 'spontaneous-plan-joined'
  | 'spontaneous-plan-left'
  | 'spontaneous-plan-cancelled';

export interface NotifiablePlan {
  _id: Types.ObjectId;
  activity: string;
  createdBy: Types.ObjectId | string | { _id?: Types.ObjectId | string };
}

interface PlanDocument {
  _id: Types.ObjectId;
  activity: string;
  createdBy: Types.ObjectId;
  expiresAt: Date;
  status: string;
  cancelledByDeactivation?: boolean;
}

function ownerIdOf(plan: NotifiablePlan): string {
  const value = plan.createdBy;
  if (value && typeof value === 'object' && '_id' in value && value._id) return String(value._id);
  return String(value);
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

async function sendChatNotice(
  senderId: Types.ObjectId | string,
  recipientId: Types.ObjectId | string,
  content: string,
  kind: NoticeKind,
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

async function notifyByEmail(recipientId: string, title: string, message: string): Promise<void> {
  if (!readSmtpConfig()) return;
  const user = await User.findById(recipientId).select('email deactivatedAt').lean();
  if (!user || user.deactivatedAt) return;
  await sendUserNotificationEmailSafe({
    to: user.email,
    subject: title,
    title,
    message,
    actionPath: '/eventos',
    actionLabel: 'Ver planes espontáneos',
  });
}

export async function notifySpontaneousPlanJoin(
  plan: NotifiablePlan,
  memberId: string,
  memberName: string,
  meetingPoint: string,
): Promise<void> {
  const ownerId = ownerIdOf(plan);
  if (ownerId === memberId) return;
  const ownerNoticeId = new mongoose.Types.ObjectId();
  const ownerNoticeMessage = `${memberName} se ha apuntado al plan «${plan.activity}».`.slice(0, 500);
  await Promise.all([
    SpontaneousPlanEnrollment.updateOne(
      { plan: plan._id, user: memberId, status: 'active' },
      { $set: { ownerNoticeId, ownerNoticeMessage } },
    ),
    sendChatNotice(
      ownerId,
      memberId,
      `Te has apuntado al plan «${plan.activity}». Punto de encuentro: ${meetingPoint}.`,
      'spontaneous-plan-joined',
    ),
    sendChatNotice(memberId, ownerId, ownerNoticeMessage, 'spontaneous-plan-joined'),
  ]);
  await notifyByEmail(
    memberId,
    `Plaza confirmada · ${plan.activity}`,
    `Te has apuntado al plan «${plan.activity}». Consulta el punto de encuentro en tus mensajes con el organizador.`,
  ).catch(() => undefined);
  await notifyByEmail(ownerId, `Nueva persona apuntada · ${plan.activity}`, ownerNoticeMessage)
    .catch(() => undefined);
}

export async function notifySpontaneousPlanLeave(
  plan: NotifiablePlan,
  memberId: string,
  memberName: string,
): Promise<void> {
  const ownerId = ownerIdOf(plan);
  if (ownerId === memberId) return;
  const ownerNoticeId = new mongoose.Types.ObjectId();
  const ownerNoticeMessage = `${memberName} se ha dado de baja del plan «${plan.activity}».`.slice(0, 500);
  await Promise.all([
    SpontaneousPlanEnrollment.updateOne(
      { plan: plan._id, user: memberId },
      { $set: { ownerNoticeId, ownerNoticeMessage } },
    ),
    sendChatNotice(memberId, ownerId, ownerNoticeMessage, 'spontaneous-plan-left'),
  ]);
  await notifyByEmail(ownerId, `Baja en tu plan · ${plan.activity}`, ownerNoticeMessage)
    .catch(() => undefined);
}

/** Cancela las membresías activas, guarda el aviso en la campana y avisa por chat y correo. */
export async function notifySpontaneousPlanCancellation(
  plan: NotifiablePlan,
  senderId?: string,
): Promise<void> {
  const ownerId = ownerIdOf(plan);
  const sender = senderId ?? ownerId;
  const active = await SpontaneousPlanEnrollment.find({ plan: plan._id, status: 'active' })
    .select('user')
    .lean();
  const memberIds = active.map(row => String(row.user)).filter(id => id !== ownerId);
  const [people, blocked] = await Promise.all([
    memberIds.length
      ? User.find({ _id: { $in: memberIds }, deactivatedAt: null }).select('_id name email').lean()
      : Promise.resolve([]),
    memberIds.length ? getHiddenUserIdsForViewer(sender) : Promise.resolve(new Set<string>()),
  ]);

  const bulk = active.map(row => ({
    updateOne: {
      filter: { _id: row._id },
      update: {
        $set: {
          status: 'cancelled',
          ...(String(row.user) !== ownerId && { noticeId: new mongoose.Types.ObjectId() }),
        },
        $unset: { ownerNoticeId: 1, ownerNoticeMessage: 1 },
      },
    },
  }));
  if (bulk.length) await SpontaneousPlanEnrollment.bulkWrite(bulk);

  const message = `El plan espontáneo «${plan.activity}» ha sido cancelado.`;
  for (const person of people) {
    const id = String(person._id);
    if (blocked.has(id)) continue;
    await sendChatNotice(sender, id, message, 'spontaneous-plan-cancelled').catch(() => undefined);
    if (readSmtpConfig()) {
      await notifyByEmail(id, `Plan cancelado · ${plan.activity}`, message).catch(() => undefined);
    }
  }
}

export async function cancelOwnedSpontaneousPlansForDeactivation(userId: string): Promise<void> {
  const plans = await SpontaneousPlan.find({
    createdBy: userId,
    status: 'active',
    expiresAt: { $gt: new Date() },
  }).select('_id activity createdBy expiresAt status').lean<PlanDocument[]>();
  if (!plans.length) return;
  await SpontaneousPlan.updateMany(
    { _id: { $in: plans.map(plan => plan._id) } },
    { $set: { status: 'cancelled', cancelledByDeactivation: true } },
  );
  for (const plan of plans) {
    await notifySpontaneousPlanCancellation(plan, userId);
  }
}

export async function restoreOwnedSpontaneousPlansForReactivation(userId: string): Promise<void> {
  const now = new Date();
  const plans = await SpontaneousPlan.find({
    createdBy: userId,
    status: 'cancelled',
    cancelledByDeactivation: true,
    expiresAt: { $gt: now },
  }).select('_id').lean();
  if (!plans.length) return;
  const ids = plans.map(plan => plan._id);
  const activeMemberships = await SpontaneousPlanEnrollment.countDocuments({
    plan: { $in: ids },
    status: 'active',
  });
  await SpontaneousPlan.updateMany(
    { _id: { $in: ids } },
    { $set: { status: 'active', cancelledByDeactivation: false, enrolledCount: activeMemberships } },
  );
}

export async function spontaneousPlanNotices(userId: string) {
  const hidden = await getHiddenUserIdsForViewer(userId);
  const rows = await SpontaneousPlanEnrollment.find({
    $or: [{ user: userId, noticeId: { $exists: true } }, { ownerNoticeId: { $exists: true } }],
  })
    .select('user status noticeId ownerNoticeId ownerNoticeMessage plan')
    .populate<{ plan: { _id: Types.ObjectId; activity: string; createdBy: Types.ObjectId } | null }>({
      path: 'plan',
      select: 'activity createdBy',
    })
    .lean();
  return rows.flatMap(row => {
    const plan = row.plan;
    if (!plan || hidden.has(String(plan.createdBy))) return [];
    const memberNotice = String(row.user) === userId && row.noticeId
      ? [{
          id: row.noticeId,
          read: false,
          spontaneousPlan: true,
          title: 'Plan espontáneo cancelado · ' + plan.activity,
          message: `El plan espontáneo «${plan.activity}» ha sido cancelado.`,
        }]
      : [];
    const ownerNotice = String(plan.createdBy) === userId && row.ownerNoticeId
      ? [{
          id: row.ownerNoticeId,
          read: false,
          spontaneousPlan: true,
          title: 'Plan espontáneo · ' + plan.activity,
          message: row.ownerNoticeMessage ?? 'Hay novedades en tu plan espontáneo.',
        }]
      : [];
    return [...memberNotice, ...ownerNotice];
  });
}

export async function markSpontaneousPlanNoticeRead(userId: string, id: string): Promise<boolean> {
  const member = await SpontaneousPlanEnrollment.updateOne(
    { user: userId, noticeId: id },
    { $unset: { noticeId: 1 } },
    { timestamps: false },
  );
  if (member.modifiedCount) return true;

  const ownerRow = await SpontaneousPlanEnrollment.findOne({ ownerNoticeId: id })
    .select('plan')
    .populate<{ plan: { createdBy: Types.ObjectId } | null }>('plan', 'createdBy')
    .lean();
  if (!ownerRow?.plan || String(ownerRow.plan.createdBy) !== userId) return false;
  const owner = await SpontaneousPlanEnrollment.updateOne(
    { _id: ownerRow._id, ownerNoticeId: id },
    { $unset: { ownerNoticeId: 1, ownerNoticeMessage: 1 } },
    { timestamps: false },
  );
  return owner.modifiedCount > 0;
}
