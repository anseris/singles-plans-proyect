import { TripChatMessage } from '../models/trip-chat-message.model.js';
import { EventChatMessage } from '../models/event-chat-message.model.js';
import { SupportTicket } from '../models/support-ticket.model.js';
import { Waitlist } from '../models/waitlist.model.js';
import { Circle } from '../models/circle.model.js';
import { Follow } from '../models/follow.model.js';
import { Post } from '../models/post.model.js';
import mongoose from 'mongoose';
import { AvatarOption } from '../models/avatar-option.model.js';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { EventReview } from '../models/event-review.model.js';
import { Group } from '../models/group.model.js';
import { GroupMembership } from '../models/group-membership.model.js';
import { GroupInterest } from '../models/group-interest.model.js';
import { SpontaneousPlan } from '../models/spontaneous-plan.model.js';
import { SpontaneousPlanEnrollment } from '../models/spontaneous-plan-enrollment.model.js';
import { Trip } from '../models/trip.model.js';
import { migrateTrips } from '../services/trip-departures.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { TripCategory } from '../models/trip-category.model.js';
import { TripSeason } from '../models/trip-season.model.js';
import { TripInsurancePlan } from '../models/trip-insurance.model.js';
import { User } from '../models/user.model.js';
import { UserBlock } from '../models/user-block.model.js';
import { UserReport } from '../models/user-report.model.js';

export async function connectDatabase(): Promise<void> {
  const uri = process.env['MONGODB_URI'];
  if (!uri) {
    throw new Error('Falta la variable obligatoria MONGODB_URI.');
  }

  await mongoose.connect(uri);
  const database = mongoose.connection.db;
  if (!database) {
    throw new Error('MongoDB conectó, pero no se pudo abrir la base de datos configurada.');
  }

  const existingCollections = new Set(
    (await database.listCollections({}, { nameOnly: true }).toArray()).map((collection) => collection.name)
  );
  for (const collectionName of [
    'users',
    'supporttickets',
    'circles',
    'follows',
    'posts',
    'waitlists',
    'groups',
    'groupmemberships',
    'groupinterests',
    'avataroptions',
    'events',
    'eventreviews',
    'trips',
    'tripbookings',
    'tripcategories',
    'tripinsuranceplans',
    'enrollments',
    'chatconversations',
    'chatmessages',
    'tripchatmessages',
    'eventchatmessages',
    'spontaneousplans',
    'spontaneousplanenrollments',
    'userblocks',
    'userreports',
  ]) {
    if (!existingCollections.has(collectionName)) {
      await database.createCollection(collectionName);
    }
  }

  await Promise.all([
    User.createIndexes(),
    SupportTicket.createIndexes(),
    Circle.createIndexes(),
    Follow.createIndexes(),
    Post.createIndexes(),
    Waitlist.createIndexes(),
    Group.createIndexes(),
    GroupInterest.createIndexes(),
    AvatarOption.createIndexes(),
    GroupMembership.createIndexes(),
    Event.createIndexes(),
    EventReview.createIndexes(),
    Trip.createIndexes(),
    TripBooking.createIndexes(),
    TripCategory.createIndexes(),
    TripSeason.createIndexes(),
    TripInsurancePlan.createIndexes(),
    Enrollment.createIndexes(),
    ChatConversation.createIndexes(),
    ChatMessage.createIndexes(),
    TripChatMessage.createIndexes(),
    EventChatMessage.createIndexes(),
    SpontaneousPlan.createIndexes(),
    SpontaneousPlanEnrollment.createIndexes(),
    UserBlock.createIndexes(),
    UserReport.createIndexes(),
  ]);
  // Las reservas y los grupos anteriores al estado de cancelación se consideran activos.
  await Promise.all([
    Enrollment.updateMany({ status: { $exists: false } }, { $set: { status: 'active' } }),
    migrateTrips(),
    Group.updateMany({ status: { $exists: false } }, { $set: { status: 'active' } })
  ]);
  console.log('Conectado a MongoDB.');
}
