import { Schema, model } from 'mongoose';

const personalDataSchema = new Schema(
  {
    fullName: { type: String, trim: true, maxlength: 120, required: true },
    email: { type: String, trim: true, lowercase: true, maxlength: 160, required: true },
    phone: { type: String, trim: true, maxlength: 30, required: true },
    documentId: { type: String, trim: true, maxlength: 40, required: true },
    birthDate: { type: Date, required: true },
    address: { type: String, trim: true, maxlength: 200, default: '' },
    city: { type: String, trim: true, maxlength: 120, default: '' },
    postalCode: { type: String, trim: true, maxlength: 20, default: '' },
    emergencyContactName: { type: String, trim: true, maxlength: 120, default: '' },
    emergencyContactPhone: { type: String, trim: true, maxlength: 30, default: '' },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
  },
  { _id: false },
);

const bookingInsuranceSchema = new Schema(
  {
    id: { type: String, trim: true, maxlength: 60, required: true },
    name: { type: String, trim: true, maxlength: 120, required: true },
    price: { type: Number, min: 0, required: true },
  },
  { _id: false },
);

const bookingBusStopSchema = new Schema(
  {
    province: { type: String, trim: true, maxlength: 120, required: true },
    locality: { type: String, trim: true, maxlength: 160, required: true },
    location: { type: String, trim: true, maxlength: 300, required: true },
    price: { type: Number, min: 0, required: true },
  },
  { _id: false },
);

const bookingRoomSchema = new Schema(
  {
    type: { type: String, enum: ['single', 'shared'], required: true },
    preference: { type: String, trim: true, maxlength: 500, default: '' },
    supplement: { type: Number, min: 0, required: true },
  },
  { _id: false },
);

const bookingDocumentSchema = new Schema({
  kind: { type: String, enum: ['voucher', 'document'], required: true },
  name: { type: String, trim: true, maxlength: 120, required: true },
  fileName: { type: String, required: true },
  mimeType: { type: String, required: true },
  size: { type: Number, min: 0, required: true },
  uploadedAt: { type: Date, default: Date.now },
});

const tripBookingSchema = new Schema(
  {
    completedTasks: { type: [Schema.Types.ObjectId], select: false, default: undefined },
    taskReads: { type: [String], select: false, default: undefined },
    trip: { type: Schema.Types.ObjectId, ref: 'Trip', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      enum: ['active', 'pre_reserved', 'cancelled'],
      default: 'active',
      required: true,
    },
    activeSince: { type: Date, select: false },
    firstTimeGuide: { type: Boolean, select: false },
    introductionOptIn: { type: Boolean, select: false },
    personalData: { type: personalDataSchema, required: true },
    insurances: { type: [bookingInsuranceSchema], default: [] },
    busStop: { type: bookingBusStopSchema, default: null },
    room: { type: bookingRoomSchema, default: null },
    basePrice: { type: Number, min: 0, required: true },
    insuranceTotal: { type: Number, min: 0, required: true },
    busTotal: { type: Number, min: 0, required: true },
    roomTotal: { type: Number, min: 0, default: 0 },
    totalPrice: { type: Number, min: 0, required: true },
    paymentCancelled: { type: Boolean, select: false },
    departureNoticeId: { type: Schema.Types.ObjectId, select: false },
    paymentChecked: { type: Boolean, select: false },
    paymentArchived: { type: Boolean, select: false },
    receiptId: { type: Schema.Types.ObjectId, select: false },
    receiptRecipient: { type: Schema.Types.ObjectId, select: false, index: true },
    receiptRead: { type: Boolean, select: false },
    paidAt: { type: Date, default: null },
    documents: { type: [bookingDocumentSchema], default: [] },
    adminPending: { type: Boolean, default: false },
    paymentMethod: {
      type: String,
      enum: ['simulated_card', 'simulated_bizum', 'form'],
      required: true,
    },
    chatOptIn: { type: Boolean, default: false },
    organizerContactAt: { type: Date, select: false },
    acceptedTerms: { type: Boolean, required: true },
  },
  { timestamps: true },
);

tripBookingSchema.index({ trip: 1, user: 1 }, { unique: true });
tripBookingSchema.index({ adminPending: 1, updatedAt: -1 });
tripBookingSchema.index({ trip: 1, status: 1 });
tripBookingSchema.index({ user: 1, createdAt: -1 });

export const TripBooking = model('TripBooking', tripBookingSchema);
