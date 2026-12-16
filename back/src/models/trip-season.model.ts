import { Schema, model } from 'mongoose';

const tripSeasonSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    key: { type: String, required: true, trim: true, unique: true },
  },
  { timestamps: true },
);

tripSeasonSchema.index({ name: 1 });

export const TripSeason = model('TripSeason', tripSeasonSchema);
