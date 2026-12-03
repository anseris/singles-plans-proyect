import { Schema, model } from 'mongoose';

const ageRangeSchema = new Schema(
  {
    min: { type: Number, min: 18, max: 100, required: true },
    max: { type: Number, min: 18, max: 100, required: true }
  },
  { _id: false }
);

const groupSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, required: true, trim: true, maxlength: 10000 },
    city: { type: String, trim: true, maxlength: 120, default: '' },
    ageRange: { type: ageRangeSchema, required: false },
    imageUrl: { type: String, maxlength: 3_000_000, default: '' },
    interests: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
    plan: { type: String, enum: ['standard', 'pro'], default: 'standard', required: true },
    proBillingPeriod: { type: String, enum: ['monthly', 'semiannual', 'annual'], default: 'monthly' },
    status: { type: String, enum: ['active', 'cancelled'], default: 'active', required: true },
    cancelledByDeactivation: { type: Boolean, default: false },
    subscriptionCancelAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
  },
  { timestamps: true }
);

groupSchema.index({ name: 1 }, { unique: true });
groupSchema.index({ subscriptionCancelAt: 1 });

export const Group = model('Group', groupSchema);
