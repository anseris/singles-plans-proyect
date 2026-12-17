import { Schema, model } from 'mongoose';

// Una cola privada por plan. El orden del array es el orden de admisión.
const waitlistSchema = new Schema({
  _id: { type: String, required: true },
  lock: Schema.Types.ObjectId,
  lockedUntil: Date,
  entries: [{
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    expiresAt: Date,
  }],
});
waitlistSchema.index({ 'entries.user': 1 });

export const Waitlist = model('Waitlist', waitlistSchema);
