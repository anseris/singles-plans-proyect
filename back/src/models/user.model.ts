import { Schema, model } from 'mongoose';

export type UserRole = 'user' | 'admin';
export const availabilityOptions = ['any-day', 'weekends', 'morning', 'afternoon', 'evening'];
export const availabilitySlots = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].flatMap(day =>
  ['morning', 'afternoon', 'evening'].map(period => day + '-' + period),
);
export type ContactPermission = 'organizadores' | 'miembros-grupos' | 'cualquiera' | 'nadie';

const notificationSchema = new Schema({
  eventReminderBell: Boolean, eventReminderEmail: Boolean, eventChangeBell: Boolean, eventChangeEmail: Boolean,
  requestsBell: Boolean, requestsEmail: Boolean,
  activityBell: Boolean, activityEmail: Boolean,
  wallBell: Boolean, reunionsBell: Boolean,
  remindersBell: Boolean, remindersEmail: Boolean, reviewsEmail: Boolean,
  quiet: Boolean, start: String, end: String,
  weekly: Boolean, weekday: Number, time: String,
}, { _id: false });

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    location: { type: String, trim: true, maxlength: 120, default: '' },
    avatarUrl: { type: String, trim: true, default: '' },
    aboutMe: { type: String, trim: true, maxlength: 1000, default: '' },
    showGroups: { type: Boolean, default: false },
    showMaritalStatus: { type: Boolean, default: false },
    showSocialLinks: { type: Boolean, default: false },
    phone: { type: String, trim: true, maxlength: 30, select: false },
    showPhone: { type: Boolean, default: false, select: false },
    showOccupation: { type: Boolean, default: false },
    showInterests: { type: Boolean, default: true },
    birthDate: { type: Date, default: null },
    gender: { type: String, default: '' },
    interests: { type: [String], default: [] },
    radiusKm: { type: Number, min: 1, select: false },
    availability: { type: [{ type: String, enum: [...availabilitySlots, ...availabilityOptions] }], default: undefined, select: false },
    welcomeDone: { type: Boolean, select: false },
    notifications: { type: notificationSchema, select: false },
    notificationQueue: {
      type: new Schema({ requests: Number, activity: Number, reviews: Number }, { _id: false }),
      select: false,
    },
    notificationSlot: { type: String, select: false },
    notificationLease: { type: Date, select: false },
    favoriteEvents: { type: [{ type: Schema.Types.ObjectId, ref: 'Event' }], default: [] },
    favoriteTrips: { type: [{ type: Schema.Types.ObjectId, ref: 'Trip' }], default: [], select: false },
    maritalStatus: { type: String, default: '' },
    occupation: { type: String, default: '' },
    adminNotices: {
      type: [{ title: String, message: { type: String, required: true, maxlength: 1800 }, read: Boolean }],
      select: false, default: undefined,
    },
    contactPermission: {
      type: String,
      enum: ['organizadores', 'miembros-grupos', 'cualquiera', 'nadie'],
      default: 'organizadores',
    },
    language: { type: String, trim: true, default: 'es' },
    timezone: { type: String, trim: true, default: 'Europe/Madrid' },
    facebookUrl: { type: String, trim: true, maxlength: 300, default: '' },
    instagramUrl: { type: String, trim: true, maxlength: 300, default: '' },
    twitterUrl: { type: String, trim: true, maxlength: 300, default: '' },
    linkedinUrl: { type: String, trim: true, maxlength: 300, default: '' },
    deactivatedAt: { type: Date, default: null },
    adultConfirmed: { type: Boolean, default: false, required: true },
    role: { type: String, enum: ['user', 'admin'], default: 'user', required: true },
    superusuario: { type: Boolean, default: false, required: true },
    googleId: { type: String, select: false },
    appleId: { type: String, select: false },
    facebookId: { type: String, select: false },
    passwordResetTokenHash: { type: String, select: false },
    passwordResetExpiresAt: { type: Date, select: false }
  },
  { timestamps: true }
);

userSchema.index({ role: 1, deactivatedAt: 1, createdAt: 1 });
export const User = model('User', userSchema);
