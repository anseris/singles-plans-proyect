import { reactionSchema } from './chat-reaction.js';
import { model, Schema } from 'mongoose';

const schema = new Schema({
  trip: { type: Schema.Types.ObjectId, ref: 'Trip', required: true },
  reactions: { type: [reactionSchema], default: undefined },
  replyTo: { type: Schema.Types.ObjectId, ref: 'TripChatMessage' },
  kind: { type: String, enum: ['user', 'plan'] },
  planRef: { type: String },
  sequence: { type: Number, required: true },
  sender: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  content: { type: String, required: true, maxlength: 2000 },
}, { timestamps: true });

schema.index({ trip: 1, createdAt: -1, _id: -1 });
export const TripChatMessage = model('TripChatMessage', schema);
