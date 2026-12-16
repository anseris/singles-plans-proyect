import { Schema, model } from 'mongoose';

const followSchema = new Schema({
  follower: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  followed: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['pending', 'accepted'], default: 'pending', required: true },
  notices: [{
    kind: { type: String, enum: ['event', 'trip'], required: true },
    plan: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, required: true },
  }],
}, { timestamps: true });

followSchema.index({ follower: 1, followed: 1 }, { unique: true });
followSchema.index({ followed: 1, status: 1 });
export const Follow = model('Follow', followSchema);
