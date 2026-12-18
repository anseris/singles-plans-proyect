import type { Types } from 'mongoose';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';

export async function removeChatMember(user: string | Types.ObjectId, group?: Types.ObjectId) {
  await ChatConversation.updateMany(
    { 'members.user': user, ...(group && { group }) },
    { $pull: { members: { user, role: { $ne: 'owner' } } } },
  );
}

export async function deleteGroupChats(groups: Types.ObjectId[]) {
  if (!groups.length) return;
  const rooms = await ChatConversation.find({ group: { $in: groups } }).select('_id').lean();
  const ids = rooms.map(room => room._id);
  if (!ids.length) return;
  await ChatConversation.deleteMany({ _id: { $in: ids } });
  await ChatMessage.deleteMany({ conversation: { $in: ids } });
}
