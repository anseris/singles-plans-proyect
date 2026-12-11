import { Schema, model } from 'mongoose';

const organizerReplySchema = new Schema(
  {
    content: { type: String, required: true, trim: true, maxlength: 2000 },
    repliedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    repliedAt: { type: Date, required: true }
  },
  { _id: false }
);

const eventReviewSchema = new Schema(
  {
    event: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, maxlength: 2000, default: '' },
    organizerReply: { type: organizerReplySchema, default: null }
  },
  { timestamps: true }
);

eventReviewSchema.index({ event: 1, user: 1 }, { unique: true });
eventReviewSchema.index({ event: 1, createdAt: -1 });

export const EventReview = model('EventReview', eventReviewSchema);
