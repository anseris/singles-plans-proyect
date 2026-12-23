import { Schema, model } from 'mongoose';
import { reactionSchema } from './chat-reaction.js';

const chatMessageSchema = new Schema(
  {
    conversation: { type: Schema.Types.ObjectId, ref: 'ChatConversation', required: true },
    sender: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    recipient: {
      type: Schema.Types.ObjectId, ref: 'User',
      required(this: { sequence?: number }) { return this.sequence == null; },
    },
    sequence: Number,
    pinned: Boolean,
    reactions: { type: [reactionSchema], default: undefined },
    replyTo: { type: Schema.Types.ObjectId, ref: 'ChatMessage' },
    content: { type: String, required: true, trim: true, maxlength: 2000 },
    planRef: { type: String, match: /^(event|trip|spontaneous):[a-f0-9]{24}$/ },
    kind: {
      type: String,
      enum: [
        'user',
        'plan',
        'event-cancelled',
        'event-reactivated',
        'event-deleted',
        'block-notice',
        'event-review',
        'event-review-reply',
        'spontaneous-plan-joined',
        'spontaneous-plan-left',
        'spontaneous-plan-cancelled',
      ],
      default: 'user',
      required: true,
    },
    event: { type: Schema.Types.ObjectId, ref: 'Event', default: null },
    paymentReceiptKey: { type: String, select: false },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);

chatMessageSchema.index({ paymentReceiptKey: 1 }, { unique: true, sparse: true });
chatMessageSchema.index({ conversation: 1, createdAt: -1 });
chatMessageSchema.index({ conversation: 1, sequence: -1 }, {
  unique: true, partialFilterExpression: { sequence: { $exists: true } },
});
chatMessageSchema.index({ recipient: 1, readAt: 1, conversation: 1 });

export const ChatMessage = model('ChatMessage', chatMessageSchema);
