import { Schema, model } from 'mongoose';

export type UserReportStatus = 'pending' | 'reviewed' | 'dismissed';

const userReportSchema = new Schema(
  {
    reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reported: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, required: true, trim: true, maxlength: 2000 },
    status: {
      type: String,
      enum: ['pending', 'reviewed', 'dismissed'],
      default: 'pending',
      required: true,
    },
    adminNote: { type: String, trim: true, maxlength: 2000, default: '' },
    resolvedAt: { type: Date, default: null },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

userReportSchema.index({ status: 1, createdAt: -1 });
userReportSchema.index({ reported: 1, createdAt: -1 });

export const UserReport = model('UserReport', userReportSchema);
