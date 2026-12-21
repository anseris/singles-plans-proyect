import { Schema, model } from 'mongoose';

const tripInterestSchema = new Schema(
  {
    trip: { type: Schema.Types.ObjectId, ref: 'Trip', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

tripInterestSchema.index({ trip: 1, user: 1 }, { unique: true });
tripInterestSchema.index({ user: 1, createdAt: -1 });

export const TripInterest = model('TripInterest', tripInterestSchema);
