import { Schema, model } from 'mongoose';

const spontaneousPlanEnrollmentSchema = new Schema(
  {
    plan: { type: Schema.Types.ObjectId, ref: 'SpontaneousPlan', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['active', 'cancelled'], default: 'active', required: true },
    noticeId: { type: Schema.Types.ObjectId, select: false },
    ownerNoticeId: { type: Schema.Types.ObjectId, select: false },
    ownerNoticeMessage: { type: String, select: false, maxlength: 500 },
  },
  { timestamps: true },
);

spontaneousPlanEnrollmentSchema.index({ plan: 1, user: 1 }, { unique: true });
spontaneousPlanEnrollmentSchema.index({ user: 1, status: 1, plan: 1 });
spontaneousPlanEnrollmentSchema.index({ noticeId: 1 }, { sparse: true });
spontaneousPlanEnrollmentSchema.index({ ownerNoticeId: 1 }, { sparse: true });

export const SpontaneousPlanEnrollment = model('SpontaneousPlanEnrollment', spontaneousPlanEnrollmentSchema);
