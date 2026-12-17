import { Schema, model } from 'mongoose';

const enrollmentSchema = new Schema(
  {
    event: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['active', 'cancelled'], default: 'active' },
    absent: { type: Boolean, select: false },
    checkedIn: { type: Boolean, select: false },
    announcements: {
      type: [{ message: { type: String, required: true, maxlength: 1000 } }],
      default: undefined,
      select: false,
    },
    promotionNoticeId: { type: Schema.Types.ObjectId, select: false },
    reviewEmailSentAt: { type: Date, select: false },
    reviewEmailRetryAt: { type: Date, select: false }
  },
  { timestamps: true }
);

enrollmentSchema.index({ event: 1, user: 1 }, { unique: true });

export const Enrollment = model('Enrollment', enrollmentSchema);
