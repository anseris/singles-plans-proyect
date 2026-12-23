import { Schema, model } from 'mongoose';

const spontaneousPlanSchema = new Schema(
  {
    activity: { type: String, required: true, trim: true, maxlength: 120 },
    zone: { type: String, required: true, trim: true, maxlength: 120 },
    meetingPoint: { type: String, required: true, trim: true, maxlength: 200, select: false },
    startsAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    capacity: { type: Number, min: 1, max: 500, required: true },
    enrolledCount: { type: Number, min: 0, default: 0, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['active', 'cancelled'], default: 'active', required: true },
  },
  { timestamps: true },
);

spontaneousPlanSchema.index({ status: 1, expiresAt: 1 });
spontaneousPlanSchema.index({ createdBy: 1, startsAt: -1 });

export const SpontaneousPlan = model('SpontaneousPlan', spontaneousPlanSchema);
