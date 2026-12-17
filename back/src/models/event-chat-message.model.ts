import { Schema, model } from 'mongoose';

// El evento identifica la conversación. La pertenencia se consulta en Enrollment.
const schema = new Schema({
  event: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
  sequence: { type: Number, required: true },
  sender: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  content: { type: String, trim: true, required: true, maxlength: 2000 },
}, { timestamps: true });

schema.index({ event: 1, sequence: -1 }, { unique: true });

export const EventChatMessage = model('EventChatMessage', schema);
