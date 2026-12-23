import { EventChatMessage } from '../src/models/event-chat-message.model.js';
import { SupportTicket } from '../src/models/support-ticket.model.js';
import { Waitlist } from '../src/models/waitlist.model.js';
import { Circle } from '../src/models/circle.model.js';
import { Follow } from '../src/models/follow.model.js';
import { Post } from '../src/models/post.model.js';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import app from '../src/app.js';
import { AvatarOption } from '../src/models/avatar-option.model.js';
import { ChatConversation } from '../src/models/chat-conversation.model.js';
import { ChatMessage } from '../src/models/chat-message.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Event } from '../src/models/event.model.js';
import { EventReview } from '../src/models/event-review.model.js';
import { Group } from '../src/models/group.model.js';
import { GroupInterest } from '../src/models/group-interest.model.js';
import { GroupMembership } from '../src/models/group-membership.model.js';
import { User } from '../src/models/user.model.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';
import { TripInterest } from '../src/models/trip-interest.model.js';
import { TripCategory } from '../src/models/trip-category.model.js';
import { TripInsurancePlan } from '../src/models/trip-insurance.model.js';
import { SpontaneousPlan } from '../src/models/spontaneous-plan.model.js';
import { SpontaneousPlanEnrollment } from '../src/models/spontaneous-plan-enrollment.model.js';
import { createAppToken } from '../src/services/auth-token.js';

export const TEST_PASSWORD = 'Password123!';

const MODELS = [
  SupportTicket,
  User,
  Circle,
  Follow,
  Post,
  Waitlist,
  Group,
  GroupInterest,
  AvatarOption,
  GroupMembership,
  Event,
  EventReview,
  Trip,
  TripBooking,
  TripInterest,
  TripCategory,
  TripInsurancePlan,
  Enrollment,
  ChatConversation,
  ChatMessage,
  EventChatMessage,
  SpontaneousPlan,
  SpontaneousPlanEnrollment,
];

let mongo: MongoMemoryServer | undefined;
let server: Server | undefined;
let baseUrl = '';
let userCounter = 0;

export async function setupTestApi(): Promise<void> {
  process.env['JWT_SECRET'] = 'integration-test-secret-with-enough-length';
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server?.once('listening', resolve);
    server?.once('error', reject);
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
}

export async function teardownTestApi(): Promise<void> {
  if (server) {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = undefined;
  }
  await mongoose.disconnect();
  if (mongo) {
    await mongo.stop();
    mongo = undefined;
  }
}

export async function resetDatabase(): Promise<void> {
  await Promise.all(MODELS.map((model) => model.deleteMany({})));
}

interface TestUserOverrides {
  name?: string;
  email?: string;
  passwordHash?: string;
  role?: 'user' | 'admin';
  superusuario?: boolean;
  [key: string]: unknown;
}

export async function createTestUser(overrides: TestUserOverrides = {}) {
  userCounter += 1;
  const email = overrides.email ?? `user${userCounter}-${Date.now()}@test.local`;
  return User.create({
    name: 'Usuario de prueba',
    adultConfirmed: true,
    ...overrides,
    email,
    passwordHash: overrides.passwordHash ?? (await bcrypt.hash(TEST_PASSWORD, 4)),
  });
}

export function tokenFor(user: { _id: unknown; role: string }): string {
  return createAppToken(String(user._id), user.role as 'user' | 'admin');
}

interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  token?: string;
  body?: unknown;
  form?: FormData;
}

export interface ApiResponse {
  status: number;
  body: any;
}

export function stream(path: string, token: string, signal: AbortSignal) {
  return fetch(baseUrl + path + '/stream', {
    headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' }, signal,
  });
}

export async function api(path: string, options: ApiOptions = {}): Promise<ApiResponse> {
  const headers: Record<string, string> = {};
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;

  let body: string | FormData | undefined;
  if (options.form !== undefined) {
    body = options.form;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body,
  });
  const text = await response.text();
  let parsed: unknown = text;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { status: response.status, body: parsed };
}
