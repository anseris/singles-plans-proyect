import { Schema, model } from 'mongoose';

const chatMessageSchema = new Schema(
  {
    conversation: { type: Schema.Types.ObjectId, ref: 'ChatConversation', required: true },
    sender: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    content: { type: String, required: true, trim: true, maxlength: 2000 },
    kind: {
      type: String,
      enum: [
        'user',
        'event-cancelled',
        'event-reactivated',
        'event-deleted',
        'block-notice',
        'event-review',
        'event-review-reply',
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
chatMessageSchema.index({ recipient: 1, readAt: 1, conversation: 1 });

export const ChatMessage = model('ChatMessage', chatMessageSchema);
