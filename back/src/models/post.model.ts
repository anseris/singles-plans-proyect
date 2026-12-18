import { Schema, model, type Types } from 'mongoose';
import { validPhotos } from '../services/post-photos.js';

const postSchema = new Schema({
  author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, trim: true, default: '', maxlength: 20000 },
  photos: { type: [String], default: [], validate: validPhotos },
  audience: { type: String, required: true, enum: ['private', 'followers', 'attendees'] },
  event: { type: Schema.Types.ObjectId, ref: 'Event' },
  trip: { type: Schema.Types.ObjectId, ref: 'Trip' },
  unreadBy: { type: [Schema.Types.ObjectId], ref: 'User', select: false, default: undefined },
  reports: [{
    reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, required: true, maxlength: 2000 },
    createdAt: { type: Date, default: Date.now },
  }],
  comments: [{
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    requestId: { type: String, required: true },
    text: { type: String, required: true, maxlength: 2000 },
    createdAt: { type: Date, default: Date.now },
    revision: { type: Number, default: 0 },
    reports: [{
      reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
      reason: { type: String, required: true, maxlength: 2000 },
      createdAt: { type: Date, default: Date.now },
    }],
  }],
  commentRequests: [{
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    requestId: { type: String, required: true },
    hash: { type: String, required: true },
  }],
  reactions: [{
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: ['like', 'love', 'funny'], required: true },
  }],
}, { timestamps: true });

postSchema.index({ author: 1, _id: -1 });
postSchema.index({ event: 1, _id: -1 });
postSchema.index({ trip: 1, _id: -1 });
postSchema.index({ audience: 1, _id: -1 });
postSchema.index({ 'reports.reporter': 1 });
postSchema.index({ unreadBy: 1 }, { sparse: true });

export const Post = model('Post', postSchema);

export async function removeAccountPosts(user: Types.ObjectId) {
  await Post.deleteMany({ author: user });
  await Post.updateMany({ unreadBy: user }, { $pull: { unreadBy: user } }, { timestamps: false });
  await Post.updateMany({ 'reports.reporter': user }, { $pull: { reports: { reporter: user } } }, { timestamps: false });
  await Post.updateMany({ $or: [{ 'comments.author': user }, { 'reactions.user': user }, { 'commentRequests.author': user }] }, {
    $pull: { comments: { author: user }, reactions: { user }, commentRequests: { author: user } },
  }, { timestamps: false });
  await Post.updateMany({ 'comments.reports.reporter': user }, {
    $pull: { 'comments.$[].reports': { reporter: user } },
    $inc: { 'comments.$[].revision': 1 },
  }, { timestamps: false });
}
