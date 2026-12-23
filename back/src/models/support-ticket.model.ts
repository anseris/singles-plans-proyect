import { Schema, model, type Types } from 'mongoose';

export const helpTopics = ['account', 'events', 'groups', 'trips', 'payments', 'social', 'other'] as const;
export const ticketStates = ['open', 'assigned', 'resolved'] as const;
export const ticketPriorities = ['low', 'normal', 'high', 'urgent'] as const;

const noteSchema = new Schema({
  author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, maxlength: 2000, required: true },
  createdAt: { type: Date, default: Date.now, required: true },
}, { _id: false });

const auditSchema = new Schema({
  action: { type: String, enum: ['reopened', 'assigned', 'resolved', 'priority', 'due', 'note'], required: true },
  by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  at: { type: Date, default: Date.now, required: true },
  meta: { type: String, maxlength: 500, default: '' },
}, { _id: false });

const ticketSchema = new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  topic: { type: String, enum: helpTopics, required: true },
  subject: { type: String, maxlength: 120, required: true },
  description: { type: String, maxlength: 2000, required: true },
  status: { type: String, enum: ticketStates, default: 'open', required: true },
  priority: { type: String, enum: ticketPriorities, default: 'normal', required: true },
  dueAt: Date,
  assignee: { type: Schema.Types.ObjectId, ref: 'User' },
  response: { type: String, maxlength: 2000 },
  resolvedAt: Date,
  unread: Boolean,
  managementNotes: { type: [noteSchema], default: [] },
  audit: { type: [auditSchema], default: [] },
}, { timestamps: true, versionKey: 'revision' });

ticketSchema.index({ owner: 1, updatedAt: -1 });
ticketSchema.index({ status: 1, updatedAt: -1 });
ticketSchema.index({ priority: 1, updatedAt: -1 });
ticketSchema.index({ dueAt: 1, status: 1 });
export const SupportTicket = model('SupportTicket', ticketSchema);

export async function removeSupportData(user: Types.ObjectId) {
  await SupportTicket.deleteMany({ owner: user });
  await SupportTicket.updateMany({ assignee: user, status: 'assigned' },
    { $unset: { assignee: 1 }, $set: { status: 'open' }, $inc: { revision: 1 } });
  await SupportTicket.updateMany({ assignee: user }, { $unset: { assignee: 1 } });
}
