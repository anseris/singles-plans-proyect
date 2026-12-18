import { Schema, model } from 'mongoose';

const memberSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  role: { type: String, enum: ['owner', 'member', 'invited'], required: true },
  since: { type: Number, default: 0 },
  read: { type: Number, default: 0 },
}, { _id: false });

const chatConversationSchema = new Schema(
  {
    pairKey: { type: String, required: true, unique: true, immutable: true },
    participants: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
    // Los chats privados conservan participants y su clave histórica.
    group: { type: Schema.Types.ObjectId, ref: 'Group', immutable: true },
    members: { type: [memberSchema], default: undefined },
    sequence: Number,
    paymentAdmin: { type: Schema.Types.ObjectId, ref: 'User' },
    lastMessage: { type: Schema.Types.ObjectId, ref: 'ChatMessage', default: null },
    lastMessageAt: { type: Date, default: null },
  },
  { timestamps: true },
);

chatConversationSchema.index({ participants: 1, lastMessageAt: -1 });
chatConversationSchema.index({ 'members.user': 1 }, { sparse: true });
chatConversationSchema.index({ group: 1 }, { sparse: true, unique: true });

export const ChatConversation = model('ChatConversation', chatConversationSchema);
