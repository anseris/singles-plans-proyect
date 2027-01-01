import { Schema, model } from 'mongoose';

export type EventType = 'excursion' | 'trip' | 'event';
export type EventStatus = 'draft' | 'pending' | 'published' | 'rejected' | 'cancelled' | 'archived';
export type EventTimeOfDay = 'afternoon' | 'night' | 'all-day';

const meetingPointSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    address: { type: String, required: true, trim: true, maxlength: 300 },
    placeId: { type: String, trim: true, maxlength: 200, default: '' },
    latitude: { type: Number, min: -90, max: 90, default: null },
    longitude: { type: Number, min: -180, max: 180, default: null }
  },
  { _id: false }
);

const ageRangeSchema = new Schema(
  {
    min: { type: Number, min: 18, max: 100, required: true },
    max: { type: Number, min: 18, max: 100, required: true }
  },
  { _id: false }
);

const recurrenceSchema = new Schema(
  {
    frequency: { type: String, enum: ['weekly', 'monthly'], required: true },
    interval: { type: Number, min: 1, max: 4, default: 1 },
    count: { type: Number, min: 2, max: 12, required: true },
  },
  { _id: false },
);

const enrollmentQuestionSchema = new Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 120 },
    required: { type: Boolean, default: false },
    type: { type: String, enum: ['text'], default: 'text' },
  },
  { _id: true },
);

const eventSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 30000 },
    type: { type: String, enum: ['excursion', 'trip', 'event'], required: true },
    location: { type: String, required: true, trim: true, maxlength: 160 },
    meetingPoint: { type: meetingPointSchema, required: false },
    interests: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
    ageRange: { type: ageRangeSchema, required: false, default: null },
    timeOfDay: { type: String, enum: ['afternoon', 'night', 'all-day'], default: 'afternoon' },
    startsAt: { type: Date, required: true },
    scheduleChangedAt: { type: Date, select: false },
    endsAt: { type: Date, required: true },
    registrationOpensAt: { type: Date, default: null },
    registrationClosesAt: { type: Date, default: null },
    enrollmentQuestions: { type: [enrollmentQuestionSchema], default: [] },
    price: { type: Number, min: 0, default: 0 },
    capacity: { type: Number, min: 1, required: true },
    chatEnabled: { type: Boolean, default: true },
    chatSequence: { type: Number, select: false },
    creatorChatRead: { type: Number, select: false },
    reunionOf: { type: Schema.Types.ObjectId, ref: 'Event', select: false },
    reunionUnreadBy: { type: [Schema.Types.ObjectId], default: undefined, select: false },
    seriesId: { type: Schema.Types.ObjectId, ref: 'Event', default: null, index: true },
    recurrence: { type: recurrenceSchema, default: null },
    coorganizers: {
      type: [{
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        accepted: { type: Boolean, default: false },
        attendees: { type: Boolean, required: true },
        announcements: { type: Boolean, required: true },
      }],
      select: false,
      default: undefined,
    },
    paymentCancelled: { type: Boolean, select: false },
    paymentChecked: { type: Boolean, select: false },
    receiptId: { type: Schema.Types.ObjectId, select: false },
    receiptRecipient: { type: Schema.Types.ObjectId, select: false, index: true },
    receiptRead: { type: Boolean, select: false },
    simulatedCreationFee: { type: Number, min: 0, select: false },
    enrolledCount: { type: Number, min: 0, default: 0 },
    imageUrl: { type: String, trim: true, default: '' },
    featured: { type: Boolean, default: false },
    group: { type: Schema.Types.ObjectId, ref: 'Group', required: true },
    status: {
      type: String,
      enum: ['draft', 'pending', 'published', 'rejected', 'cancelled', 'archived'],
      default: 'pending',
      required: true
    },
    statusBeforeArchive: {
      type: String,
      enum: ['draft', 'pending', 'published', 'rejected', 'cancelled', null],
      default: null,
    },
    statusBeforeGroupCancellation: { type: String, enum: ['published', 'pending'], select: false },
    cancelledByDeactivation: { type: Boolean, default: false },
    statusBeforeDeactivation: { type: String, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
  },
  { timestamps: true }
);

eventSchema.index({ 'coorganizers.user': 1 }, { sparse: true });
eventSchema.index({ reunionUnreadBy: 1 }, { sparse: true });
eventSchema.index({ createdBy: 1, status: 1 });
eventSchema.index({ status: 1, startsAt: 1 });

export const Event = model('Event', eventSchema);
