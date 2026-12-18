import { Types, isObjectIdOrHexString, type PipelineStage } from 'mongoose';
import { ChatMessage } from '../models/chat-message.model.js';
import { EventChatMessage } from '../models/event-chat-message.model.js';
import { visibility, type VisibleMessage } from './chat-visibility.js';

type Scope = { event: Types.ObjectId; since: number } |
  { conversation: Types.ObjectId; since?: number };

// Resolver las citas al leer, incluso fuera de la página actual, sin guardar copias del texto.
export async function quotes(user: string, scope: Scope, rows: { replyTo?: Types.ObjectId | null }[]) {
  const ids = rows.flatMap(row => row.replyTo ? [row.replyTo] : []);
  if (!ids.length) return new Map<string, { id: string; senderName: string; content: string }>();
  const { sender, author } = await visibility(user);
  const channel = 'event' in scope ? { event: scope.event } : { conversation: scope.conversation };
  const pipeline: PipelineStage[] = [
    { $match: { ...channel, _id: { $in: ids }, sender,
      ...(scope.since !== undefined && { sequence: { $gt: scope.since } }),
    } },
    ...author,
  ];
  const originals = 'event' in scope
    ? await EventChatMessage.aggregate<VisibleMessage>(pipeline)
    : await ChatMessage.aggregate<VisibleMessage>(pipeline);
  return new Map(originals.map(row => [String(row._id), {
    id: String(row._id), senderName: row.senderName, content: row.content.slice(0, 180),
  }]));
}

export async function resolveReply(user: string, scope: Scope, id: unknown) {
  if (id === undefined) return undefined;
  if (typeof id !== 'string' || !isObjectIdOrHexString(id)) return null;
  const replyTo = new Types.ObjectId(id);
  return (await quotes(user, scope, [{ replyTo }])).get(String(replyTo)) ?? null;
}
