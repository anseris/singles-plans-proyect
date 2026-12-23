import { Schema, model } from 'mongoose';
import { reactionSchema } from './chat-reaction.js';

// El evento identifica la conversación. La pertenencia se consulta en Enrollment.
const schema = new Schema({
  event: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
  kind: { type: String, enum: ['user', 'plan'] },
  planRef: { type: String, match: /^(event|trip|spontaneous):[a-f0-9]{24}$/ },
  sequence: { type: Number, required: true },
  reactions: { type: [reactionSchema], default: undefined },
  replyTo: { type: Schema.Types.ObjectId, ref: 'EventChatMessage' },
  sender: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  content: { type: String, trim: true, required: true, maxlength: 2000 },
}, { timestamps: true });

schema.index({ event: 1, sequence: -1 }, { unique: true });

export const EventChatMessage = model('EventChatMessage', schema);
