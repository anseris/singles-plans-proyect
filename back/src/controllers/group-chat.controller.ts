import { messageInput, planPreviews } from '../services/chat-plans.js';
import type { Response } from 'express';
import { Types, isObjectIdOrHexString } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { User } from '../models/user.model.js';
import { Group } from '../models/group.model.js';
import { GroupMembership } from '../models/group-membership.model.js';
import { isBlockedBetween } from '../services/user-blocks.js';
import { quotes, resolveReply } from '../services/chat-replies.js';
import { visibility, visibleReactions, type VisibleMessage } from '../services/chat-visibility.js';

type GroupMessage = VisibleMessage & { pinned?: boolean };

function present(message: GroupMessage) {
  return {
    id: String(message._id), senderId: String(message.sender), senderName: message.senderName,
    content: message.content, createdAt: message.createdAt, readAt: null, pinned: !!message.pinned,
  };
}

function summary(id: string, name: string) {
  return {
    id: 'group-' + id, groupChat: true, otherUser: { id, name, avatarUrl: '' },
    canSend: true, blockedReason: '',
  };
}

export async function groupInbox(user: string) {
  const rooms = await ChatConversation.find({ 'members.user': user }).lean();
  if (!rooms.length || !await User.exists({ _id: user, deactivatedAt: null })) return [];
  const { sender, author } = await visibility(user);
  const viewer = new Types.ObjectId(user);
  const [groups, joined] = await Promise.all([
    Group.find({ _id: { $in: rooms.map(r => r.group) }, status: 'active' }).select('name createdBy').lean(),
    GroupMembership.distinct('group', { user }),
  ]);
  const byId = new Map(groups.map(g => [String(g._id), g]));
  const memberships = new Set(joined.map(String));
  const entries = await Promise.all(rooms.map(async room => {
    const member = room.members!.find(m => m.user.equals(viewer))!;
    const group = byId.get(String(room.group));
    if (!group || (member.role === 'owner' ? !group.createdBy.equals(viewer) :
        !memberships.has(String(group._id)))) return null;
    const base = summary(String(room._id), group.name);
    if (member.role === 'invited') {
      if (sender.$nin.some(id => id.equals(group.createdBy))) return null;
      return { ...base, invited: true, canSend: false, unreadCount: 1, lastMessage: null };
    }
    const [last, counts] = await Promise.all([
      ChatMessage.aggregate<GroupMessage>([
        { $match: { conversation: room._id, sender, sequence: { $gt: member.since } } },
        { $sort: { sequence: -1 } }, ...author, { $limit: 1 },
      ]),
      ChatMessage.aggregate<{ total: number }>([
        { $match: {
          conversation: room._id, sender: { ...sender, $ne: viewer },
          sequence: { $gt: member.read },
        } },
        ...author, { $count: 'total' },
      ]),
    ]);
    return { ...base, unreadCount: counts[0]?.total ?? 0, lastMessage: last[0] ? present(last[0]) : null };
  }));
  return entries.filter(item => item !== null);
}

function denied(res: Response) {
  res.status(403).json({ message: 'No tienes permiso para esta acción en el chat.' });
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && isObjectIdOrHexString(value);
}

export async function openGroup(req: AuthenticatedRequest, res: Response) {
  const user = req.auth!.userId;
  const id = req.body?.groupId;
  if (!validId(id) || !await User.exists({ _id: user, deactivatedAt: null })) return denied(res);
  const group = await Group.findOne({ _id: id, createdBy: user, status: 'active' }).select('_id').lean();
  if (!group) return denied(res);
  const pairKey = 'group:' + group._id;
  const room = await ChatConversation.findOneAndUpdate({ pairKey }, {
    $setOnInsert: { group: group._id, members: [{ user, role: 'owner' }], sequence: 0 },
  }, { upsert: true, returnDocument: 'after' });
  res.json({ id: 'group-' + room!.id });
}

export async function manageGroup(req: AuthenticatedRequest, res: Response) {
  const { action, target } = req.body ?? {};
  const decision = action === 'accept' || action === 'decline';
  const context = await access(req, decision);
  if (!context) return denied(res);
  const { room, me, group, user } = context;
  const _id = room._id;
  if (decision) {
    const filter = { _id, members: { $elemMatch: { user, role: 'invited' } } };
    if (action === 'accept' && await isBlockedBetween(user, String(group.createdBy))) return denied(res);
    // Leer la secuencia y activar la plaza en la misma escritura, incluso con envíos simultáneos.
    const result = action === 'decline'
      ? await ChatConversation.updateOne(filter, { $pull: { members: { user } } })
      : await ChatConversation.updateOne(filter, [
          { $set: { members: { $map: { input: '$members', as: 'm', in: {
            $cond: [
              { $eq: ['$$m.user', me.user] },
              { user: me.user, role: 'member', since: '$sequence', read: '$sequence' },
              '$$m',
            ],
          } } } } },
        ], { updatePipeline: true });
    if (!result.matchedCount) return denied(res);
  } else {
    if (me.role !== 'owner' || !validId(target)) return denied(res);
    const targetId = new Types.ObjectId(target);
    if (action === 'pin' || action === 'unpin') {
      const { sender } = await visibility(user);
      const message = await ChatMessage.findOne({ _id: targetId, conversation: _id, sender })
        .select('sender').lean();
      if (!message || !await User.exists({ _id: message.sender, deactivatedAt: null })) return denied(res);
      await ChatMessage.updateOne({ _id: targetId, conversation: _id }, { $set: { pinned: action === 'pin' } });
    } else if (action === 'invite' && !targetId.equals(user)) {
      if (!await GroupMembership.exists({ group: group._id, user: targetId }) ||
          !await User.exists({ _id: targetId, deactivatedAt: null }) ||
          await isBlockedBetween(user, String(targetId))) return denied(res);
      const result = await ChatConversation.updateOne(
        { _id, 'members.user': { $ne: targetId } },
        { $push: { members: { user: targetId, role: 'invited' } } },
      );
      if (!result.matchedCount) {
        res.status(409).json({ message: 'Esta persona ya pertenece al chat o tiene una invitación.' });
        return;
      }
    } else if (action === 'remove' && !targetId.equals(user)) {
      await ChatConversation.updateOne({ _id }, { $pull: { members: { user: targetId } } });
    } else return denied(res);
  }
  res.sendStatus(204);
}

export async function access(req: AuthenticatedRequest, invitation = false) {
  const id = req.params['id'];
  const user = req.auth!.userId;
  if (!validId(id) || !await User.exists({ _id: user, deactivatedAt: null })) return;
  const room = await ChatConversation.findOne({ _id: id, 'members.user': user }).lean();
  const me = room?.members?.find(member => member.user.equals(user));
  if (!room || !me || (me.role === 'invited') !== invitation) return;
  const group = await Group.findOne({ _id: room.group, status: 'active' }).select('name createdBy').lean();
  if (!group || (me.role === 'owner' ? !group.createdBy.equals(user) :
      !await GroupMembership.exists({ group: group._id, user }))) return;
  return { room, me, user, group };
}

export async function groupThread(req: AuthenticatedRequest, res: Response) {
  const context = await access(req);
  if (!context) return denied(res);
  const { room, me, user, group } = context;
  const { sender, author } = await visibility(user);
  const visible = { conversation: room._id, sender, sequence: { $gt: me.since } };
  const members = room.members!.filter(m => me.role !== 'member' || m.role !== 'invited');
  const candidates = me.role === 'owner'
    ? await GroupMembership.distinct('user', { group: group._id }) : [];
  const [messages, pins, profiles] = await Promise.all([
    ChatMessage.aggregate<GroupMessage>([
      { $match: visible }, { $sort: { sequence: -1 } }, ...author, { $limit: 100 },
    ]),
    ChatMessage.aggregate<GroupMessage>([
      { $match: { ...visible, pinned: true } }, { $sort: { sequence: -1 } }, ...author,
    ]),
    User.find({ _id: { $in: [...members.map(m => m.user), ...candidates], ...sender }, deactivatedAt: null })
      .select('name').lean(),
  ]);
  const names = new Map(profiles.map(p => [String(p._id), p.name]));
  const replies = await quotes(user, { conversation: room._id, since: me.since }, [...messages, ...pins]);
  const reactions = await visibleReactions(user, [...messages, ...pins]);
  const preview = await planPreviews(user, [...messages, ...pins]);
  const withReply = (message: GroupMessage) => ({
    ...preview(message),
    reactions: reactions(message),
    ...present(message), reply: replies.get(String(message.replyTo)),
  });
  res.json({
    ...summary(String(room._id), group.name), role: me.role,
    candidates: profiles.filter(p => !members.some(m => m.user.equals(p._id)))
      .map(p => ({ id: String(p._id), name: p.name })),
    members: members.filter(m => names.has(String(m.user))).map(m => ({
      id: String(m.user), name: names.get(String(m.user)), role: m.role,
    })),
    messages: messages.reverse().map(withReply), pins: pins.map(withReply),
  });
}

export async function readGroup(req: AuthenticatedRequest, res: Response) {
  const context = await access(req);
  if (!context) return denied(res);
  const { room, me, user } = context;
  if (me.read < room.sequence!) {
    await ChatConversation.updateOne(
      { _id: room._id, members: { $elemMatch: { user, role: { $ne: 'invited' }, since: me.since } } },
      { $max: { 'members.$.read': room.sequence } }, { timestamps: false },
    );
  }
  res.sendStatus(204);
}

export async function sendGroup(req: AuthenticatedRequest, res: Response) {
  const context = await access(req);
  if (!context) return denied(res);
  const input = await messageInput(req, res);
  if (!input) return;
  const { content } = input.fields;
  const { room, user, me } = context;
  const reply = await resolveReply(user, { conversation: room._id, since: me.since }, req.body?.replyTo);
  if (reply === null) {
    res.status(400).json({ message: 'El mensaje original no está disponible.' });
    return;
  }
  const updated = await ChatConversation.findOneAndUpdate(
    { _id: room._id, members: { $elemMatch: { user, role: me.role, since: me.since } } },
    { $inc: { sequence: 1 } }, { returnDocument: 'after' },
  );
  if (!updated) return denied(res);
  const message = await ChatMessage.create({
    conversation: room._id, sender: user, sequence: updated.sequence, ...input.fields, replyTo: reply?.id,
  });
  res.status(201).json({ ...input.preview, id: message.id, senderId: user, content, reply, createdAt: message.createdAt, readAt: null });
}
