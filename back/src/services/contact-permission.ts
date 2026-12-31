import mongoose from 'mongoose';
import { Follow } from '../models/follow.model.js';
import { Group } from '../models/group.model.js';
import { GroupMembership } from '../models/group-membership.model.js';
import type { ContactPermission } from '../models/user.model.js';
import { User } from '../models/user.model.js';
import { isBlockedBetween } from './user-blocks.js';

interface ContactTarget {
  _id: mongoose.Types.ObjectId;
  contactPermission?: ContactPermission;
}

export interface ContactDecision {
  allowed: boolean;
  reason: string;
}

export async function getContactDecision(
  senderId: string,
  recipient: ContactTarget,
  isAdmin = false,
): Promise<ContactDecision> {
  if (senderId === String(recipient._id)) {
    return { allowed: false, reason: 'No puedes enviarte mensajes a ti mismo.' };
  }

  if (isAdmin) return { allowed: true, reason: '' };

  if (await isBlockedBetween(senderId, String(recipient._id))) {
    return { allowed: false, reason: 'No puedes contactar con esta persona.' };
  }

  const permission = recipient.contactPermission ?? 'organizadores';
  if (permission === 'nadie') {
    return { allowed: false, reason: 'Esta persona ha desactivado los mensajes.' };
  }

  if (permission === 'cualquiera') {
    return { allowed: true, reason: '' };
  }

  if (!mongoose.isValidObjectId(senderId)) {
    return { allowed: false, reason: 'No tienes permiso para contactar con esta persona.' };
  }

  // El seguimiento es direccional, pero el chat permite responder a ambas personas.
  const accepted = await Follow.exists({
    status: 'accepted',
    $or: [
      { follower: senderId, followed: recipient._id },
      { follower: recipient._id, followed: senderId },
    ],
  });
  if (accepted) return { allowed: true, reason: '' };

  if (permission === 'organizadores') {
    const organizer = await User.exists({ _id: senderId, superusuario: true });
    return organizer
      ? { allowed: true, reason: '' }
      : { allowed: false, reason: 'Solo los organizadores pueden contactar con esta persona.' };
  }
  if (permission !== 'miembros-grupos') {
    return { allowed: false, reason: 'No tienes permiso para contactar con esta persona.' };
  }

  const memberGroups = await GroupMembership.distinct('group', { user: recipient._id });
  const recipientGroups = await Group.find({
    status: 'active',
    $or: [{ _id: { $in: memberGroups } }, { createdBy: recipient._id }],
  }).distinct('_id');
  if (!recipientGroups.length) {
    return { allowed: false, reason: 'Solo los miembros de sus grupos pueden contactar con esta persona.' };
  }

  const [sharedMembership, ownsGroup] = await Promise.all([
    GroupMembership.exists({ user: senderId, group: { $in: recipientGroups } }),
    Group.exists({ _id: { $in: recipientGroups }, createdBy: senderId }),
  ]);
  return sharedMembership || ownsGroup
    ? { allowed: true, reason: '' }
    : { allowed: false, reason: 'Solo los miembros de sus grupos pueden contactar con esta persona.' };
}
