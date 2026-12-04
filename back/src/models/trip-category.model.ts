import { Schema, model } from 'mongoose';

const tripCategorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    key: { type: String, required: true, trim: true, unique: true },
  },
  { timestamps: true },
);

tripCategorySchema.index({ name: 1 });

export const TripCategory = model('TripCategory', tripCategorySchema);
