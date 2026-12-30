import { Schema, Types, model } from 'mongoose';

const imageField = { type: String, trim: true, maxlength: 8_000_000, default: '' };
const richTextField = { type: String, trim: true, maxlength: 20_000, default: '' };

const itineraryDaySchema = new Schema(
  {
    title: { type: String, trim: true, maxlength: 160, default: '' },
    description: richTextField,
    imageUrl: imageField,
  },
  { _id: false },
);

const moreInfoSchema = new Schema(
  {
    offers: richTextField,
    includes: richTextField,
    excludes: richTextField,
  },
  { _id: false },
);

const hotelSchema = new Schema(
  {
    name: { type: String, trim: true, maxlength: 160, default: '' },
    description: richTextField,
    imageUrl: imageField,
    location: { type: String, trim: true, maxlength: 300, default: '' },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    website: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { _id: false },
);

const insuranceSchema = new Schema(
  {
    id: { type: String, trim: true, maxlength: 60, required: true },
    name: { type: String, trim: true, maxlength: 120, required: true },
    price: { type: Number, min: 0, default: 0 },
    coverage: [{ type: String, trim: true, maxlength: 20_000 }],
  },
  { _id: false },
);

const busStopSchema = new Schema(
  {
    province: { type: String, trim: true, maxlength: 120, required: true },
    locality: { type: String, trim: true, maxlength: 160, required: true },
    location: { type: String, trim: true, maxlength: 300, required: true },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    price: { type: Number, min: 0, default: 0 },
  },
  { _id: false },
);

const busSchema = new Schema(
  {
    enabled: { type: Boolean, default: false },
    stops: { type: [busStopSchema], default: [] },
  },
  { _id: false },
);

const coordinatorContactSchema = new Schema(
  {
    name: { type: String, trim: true, maxlength: 120, default: '' },
    phone: { type: String, trim: true, maxlength: 30, default: '' },
    email: { type: String, trim: true, lowercase: true, maxlength: 160, default: '' },
  },
  { _id: false },
);

const roomOptionSchema = new Schema(
  {
    supplement: { type: Number, min: 0, default: 0 },
    available: { type: Number, min: 0, max: 10_000, default: 0 },
  },
  { _id: false },
);

const roomingSchema = new Schema(
  {
    enabled: { type: Boolean, default: false },
    single: { type: roomOptionSchema, default: () => ({}) },
    shared: { type: roomOptionSchema, default: () => ({}) },
  },
  { _id: false },
);

const ageRangeSchema = new Schema(
  {
    min: { type: Number, min: 18, max: 100, required: true },
    max: { type: Number, min: 18, max: 100, required: true },
  },
  { _id: false },
);

export const publications = ['draft', 'published', 'archived'] as const;
export const operations = ['pending', 'confirmed', 'waitlist', 'closed', 'cancelled'] as const;

const tripSchema = new Schema(
  {
    checklistRevision: { type: Schema.Types.ObjectId, select: false },
    checklist: {
      type: [{
        title: { type: String, required: true, maxlength: 120 },
        dueDate: { type: String, required: true },
        documentKind: { type: String, enum: ['', 'voucher', 'document'], default: '' },
        revision: { type: Schema.Types.ObjectId, required: true },
      }],
      select: false, default: undefined,
    },
    publication: { type: String, enum: publications, default: 'published', required: true },
    chatSequence: { type: Number, select: false },
    operation: { type: String, enum: operations },
    modality: { type: String, trim: true, maxlength: 100 },
    origin: { type: String, trim: true, maxlength: 160 },
    seriesId: { type: Schema.Types.ObjectId, default: () => new Types.ObjectId() },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 20_000 },
    category: { type: String, trim: true, maxlength: 80, default: '' },
    season: { type: String, trim: true, maxlength: 80, default: '' },
    destination: { type: String, required: true, trim: true, maxlength: 160 },
    interests: { type: [String], default: [] },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    days: { type: Number, min: 1, max: 60, required: true },
    price: { type: Number, min: 0, required: true },
    capacity: { type: Number, min: 1, max: 10000, required: true },
    imageUrl: imageField,
    detailImageUrl: imageField,
    itinerary: { type: [itineraryDaySchema], default: [] },
    moreInfo: { type: moreInfoSchema, default: () => ({}) },
    hotel: { type: hotelSchema, default: () => ({}) },
    insurances: { type: [insuranceSchema], default: [] },
    ageRange: { type: ageRangeSchema, default: null },
    cancellationPolicy: richTextField,
    bus: { type: busSchema, default: () => ({ enabled: false, stops: [] }) },
    rooming: { type: roomingSchema, default: () => ({ enabled: false, single: {}, shared: {} }) },
    coordinator: { type: Boolean, default: false },
    coordinatorContact: { type: coordinatorContactSchema, default: () => ({}), select: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

tripSchema.index({ startsAt: 1 });
tripSchema.index({ seriesId: 1, startsAt: 1 }, {
  unique: true, partialFilterExpression: { seriesId: { $type: 'objectId' } },
});

export const Trip = model('Trip', tripSchema);
