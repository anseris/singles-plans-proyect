import { Schema, model } from 'mongoose';

const answerSchema = new Schema(
  {
    questionId: { type: Schema.Types.ObjectId, required: true },
    answer: { type: String, required: true, trim: true, maxlength: 500 },
  },
  { _id: false },
);

const enrollmentSchema = new Schema(
  {
    event: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['active', 'cancelled'], default: 'active' },
    absent: { type: Boolean, select: false },
    guestCount: { type: Number, min: 0, default: 0, select: false },
    chatOptIn: { type: Boolean, default: true, select: false },
    chatSince: { type: Number, select: false },
    chatRead: { type: Number, select: false },
    checkedIn: { type: Boolean, select: false },
    firstTimeGuide: { type: Boolean, select: false },
    introductionOptIn: { type: Boolean, select: false },
    reunionOptIn: { type: Boolean, select: false },
    answers: { type: [answerSchema], default: undefined, select: false },
    announcements: {
      type: [{ message: { type: String, required: true, maxlength: 1000 } }],
      default: undefined,
      select: false,
    },
    promotionNoticeId: { type: Schema.Types.ObjectId, select: false },
    reviewEmailSentAt: { type: Date, select: false },
    activeSince: { type: Date, select: false },
    eventReminderRead: { type: String, select: false },
    eventReminderSent: { type: String, select: false },
    eventChangeRead: { type: String, select: false },
    eventChangeSent: { type: String, select: false },
    reviewEmailRetryAt: { type: Date, select: false }
  },
  { timestamps: true }
);

enrollmentSchema.index({ event: 1, user: 1 }, { unique: true });

enrollmentSchema.index({ user: 1, status: 1, event: 1 });

// Cada inscripción ocupa la plaza del titular y las de sus invitados.
export const occupiedSeats = { $sum: { $add: [1, { $ifNull: ['$guestCount', 0] }] } };

export const Enrollment = model('Enrollment', enrollmentSchema);
