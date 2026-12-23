import { Schema, model } from 'mongoose';

const circleSchema = new Schema(
  {
    owner: { type: String, required: true, index: true },
    name: { type: String, required: true, maxlength: 60 },
    members: [
      {
        user: { type: String, required: true },
        accepted: { type: Boolean, default: false },
        expiresAt: { type: Date, required: true },
      },
    ],
    proposals: [
      {
        plan: { type: String, required: true },
        author: { type: String, required: true },
        expiresAt: { type: Date, required: true },
        votes: [
          {
            _id: false,
            user: { type: String, required: true },
            yes: { type: Boolean, required: true },
          },
        ],
      },
    ],
  },
  { optimisticConcurrency: true, timestamps: true },
);
circleSchema.index({ 'members.user': 1 });
export const Circle = model('Circle', circleSchema);
