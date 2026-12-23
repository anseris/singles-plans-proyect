import { Types, type PipelineStage } from 'mongoose';
import { User } from '../models/user.model.js';
import { getBlockedUserIdsForViewer } from './user-blocks.js';

export interface VisibleMessage {
  planRef?: string;
  reactions?: { user: Types.ObjectId; emoji: string }[] | null;
  replyTo?: Types.ObjectId;
  _id: Types.ObjectId;
  sender: Types.ObjectId;
  senderName: string;
  content: string;
  createdAt: Date;
}

export async function visibleReactions(user: string, rows: Pick<VisibleMessage, 'reactions'>[]) {
  const ids = rows.flatMap(row => row.reactions?.map(r => r.user) ?? []);
  const excluded = ids.length ? await getBlockedUserIdsForViewer(user) : new Set<string>();
  const active = ids.length ? await User.find({ _id: { $in: ids }, deactivatedAt: null }).select('_id').lean() : [];
  const visible = new Set(active.map(row => String(row._id)).filter(id => !excluded.has(id)));
  return (row: Pick<VisibleMessage, 'reactions'>) => {
    const counts = new Map<string, { emoji: string; count: number; mine: boolean }>();
    for (const { emoji, user: author } of row.reactions ?? []) {
      if (!visible.has(String(author))) continue;
      const item = counts.get(emoji) ?? { emoji, count: 0, mine: false };
      item.count++;
      if (String(author) === user) item.mine = true;
      counts.set(emoji, item);
    }
    return [...counts.values()];
  };
}

// Aplicar visibilidad antes de elegir la última intervención o limitar el historial.
export async function visibility(user: string) {
  const excluded = await getBlockedUserIdsForViewer(user);
  const sender = { $nin: [...excluded].map(id => new Types.ObjectId(id)) };
  const author: PipelineStage.Lookup['$lookup']['pipeline'] = [
    { $lookup: {
      from: User.collection.name, localField: 'sender', foreignField: '_id', as: 'author',
      pipeline: [{ $match: { deactivatedAt: null } }, { $project: { name: 1 } }],
    } },
    { $unwind: '$author' },
    { $set: { senderName: '$author.name' } },
  ];
  return { sender, author };
}
