import { Schema, model } from 'mongoose';

const chatConversationSchema = new Schema(
  {
    pairKey: { type: String, required: true, unique: true, immutable: true },
    participants: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
    lastMessage: { type: Schema.Types.ObjectId, ref: 'ChatMessage', default: null },
    lastMessageAt: { type: Date, default: null },
  },
  { timestamps: true },
);

chatConversationSchema.index({ participants: 1, lastMessageAt: -1 });

export const ChatConversation = model('ChatConversation', chatConversationSchema);
