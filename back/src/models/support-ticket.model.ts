import { Schema, model, type Types } from 'mongoose';

export const helpTopics = ['account', 'events', 'groups', 'trips', 'payments', 'social', 'other'] as const;
export const ticketStates = ['open', 'assigned', 'resolved'] as const;

const ticketSchema = new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  topic: { type: String, enum: helpTopics, required: true },
  subject: { type: String, maxlength: 120, required: true },
  description: { type: String, maxlength: 2000, required: true },
  status: { type: String, enum: ticketStates, default: 'open', required: true },
  assignee: { type: Schema.Types.ObjectId, ref: 'User' },
  response: { type: String, maxlength: 2000 },
  resolvedAt: Date,
  unread: Boolean,
}, { timestamps: true, versionKey: 'revision' });

ticketSchema.index({ owner: 1, updatedAt: -1 });
ticketSchema.index({ status: 1, updatedAt: -1 });
export const SupportTicket = model('SupportTicket', ticketSchema);

export async function removeSupportData(user: Types.ObjectId) {
  await SupportTicket.deleteMany({ owner: user });
  await SupportTicket.updateMany({ assignee: user, status: 'assigned' },
    { $unset: { assignee: 1 }, $set: { status: 'open' }, $inc: { revision: 1 } });
  await SupportTicket.updateMany({ assignee: user }, { $unset: { assignee: 1 } });
}
