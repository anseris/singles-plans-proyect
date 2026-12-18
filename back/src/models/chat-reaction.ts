import { Schema } from 'mongoose';

export const emojis = ['👍', '❤️', '😂', '😮', '😢', '👏'];

export const reactionSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  emoji: { type: String, enum: emojis, required: true },
}, { _id: false });
