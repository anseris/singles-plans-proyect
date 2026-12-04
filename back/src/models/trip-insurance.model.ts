import { Schema, model } from 'mongoose';

const tripInsurancePlanSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    coverage: [{ type: String, trim: true, maxlength: 20_000 }],
    price: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true },
);

tripInsurancePlanSchema.index({ name: 1 });

export const TripInsurancePlan = model('TripInsurancePlan', tripInsurancePlanSchema);
