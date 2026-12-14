import { Schema, model } from 'mongoose';

const avatarOptionSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    key: { type: String, required: true, trim: true, unique: true },
    imageUrl: { type: String, required: true, trim: true },
    active: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
  },
  { timestamps: true },
);

avatarOptionSchema.index({ active: 1, order: 1 });

export const AvatarOption = model('AvatarOption', avatarOptionSchema);
