import mongoose from 'mongoose';
import type { EventTimeOfDay, EventType } from '../models/event.model.js';
import { EVENT_DESCRIPTION_MAX, isValidDescription, sanitizeDescription } from './description.js';

const eventTypes: readonly EventType[] = ['excursion', 'trip', 'event'];

interface MeetingPointInput {
  name: string;
  address: string;
  placeId: string;
  latitude: number | null;
  longitude: number | null;
}

interface AgeRangeInput {
  min: number;
  max: number;
}

function parseOptionalDate(value: unknown): Date | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(String(value));
  return Number.isFinite(date.getTime()) ? date : undefined;
}

export function isValidRegistrationWindow(input: Record<string, unknown>, startsAt: Date): boolean {
  const opensAt = parseOptionalDate(input['registrationOpensAt']);
  const closesAt = parseOptionalDate(input['registrationClosesAt']);
  if (opensAt === undefined || closesAt === undefined) return false;
  if (opensAt && closesAt && opensAt > closesAt) return false;
  // El cierre no puede ser posterior al inicio del evento.
  if (closesAt && closesAt > startsAt) return false;
  return true;
}

export function areValidEnrollmentQuestions(input: Record<string, unknown>): boolean {
  const questions = input['enrollmentQuestions'];
  if (questions === undefined || questions === null) return true;
  if (!Array.isArray(questions) || questions.length > 5) return false;
  return questions.every((q) => {
    if (!q || typeof q !== 'object' || Array.isArray(q)) return false;
    const item = q as Record<string, unknown>;
    const label = item['label'];
    const type = item['type'] ?? 'text';
    const required = item['required'] ?? false;
    // Solo texto no sensible por defecto.
    if (type !== 'text') return false;
    if (typeof label !== 'string' || label.trim().length === 0 || label.trim().length > 120) return false;
    if (typeof required !== 'boolean') return false;
    // Rechaza claves inesperadas que puedan introducir datos sensibles/configuración no soportada.
    const allowed = new Set(['label', 'required', 'type', '_id', 'id']);
    return Object.keys(item).every((k) => allowed.has(k));
  });
}

export function isValidEventInput(input: Record<string, unknown>, allowedTypes: readonly EventType[]): boolean {
  const startsAt = new Date(String(input['startsAt']));
  const endsAt = new Date(String(input['endsAt']));
  const meetingPoint = input['meetingPoint'];
  const ageRange = input['ageRange'];
  const validAgeRange = ageRange === null || ageRange === undefined || (
    typeof ageRange === 'object' &&
    ageRange !== null &&
    'min' in ageRange &&
    'max' in ageRange &&
    Number.isInteger(ageRange.min) &&
    Number.isInteger(ageRange.max) &&
    Number(ageRange.min) >= 18 &&
    Number(ageRange.max) <= 100 &&
    Number(ageRange.min) <= Number(ageRange.max)
  );
  const validMeetingPoint = typeof meetingPoint === 'object' &&
    meetingPoint !== null &&
    'name' in meetingPoint &&
    typeof meetingPoint.name === 'string' &&
    meetingPoint.name.trim().length > 0 &&
    meetingPoint.name.length <= 160 &&
    'address' in meetingPoint &&
    typeof meetingPoint.address === 'string' &&
    meetingPoint.address.trim().length > 0 &&
    meetingPoint.address.length <= 300 &&
    'placeId' in meetingPoint &&
    typeof meetingPoint.placeId === 'string' &&
    meetingPoint.placeId.length <= 200 &&
    'latitude' in meetingPoint &&
    (meetingPoint.latitude === null || (typeof meetingPoint.latitude === 'number' && Number.isFinite(meetingPoint.latitude) && meetingPoint.latitude >= -90 && meetingPoint.latitude <= 90)) &&
    'longitude' in meetingPoint &&
    (meetingPoint.longitude === null || (typeof meetingPoint.longitude === 'number' && Number.isFinite(meetingPoint.longitude) && meetingPoint.longitude >= -180 && meetingPoint.longitude <= 180));
  const interests = input['interests'] ?? [];
  return (
    typeof input['title'] === 'string' &&
    input['title'].trim().length > 0 &&
    isValidDescription(input['description'], EVENT_DESCRIPTION_MAX) &&
    eventTypes.includes(input['type'] as EventType) &&
    allowedTypes.includes(input['type'] as EventType) &&
    typeof input['location'] === 'string' &&
    input['location'].trim().length > 0 &&
    validMeetingPoint &&
    validAgeRange &&
    Array.isArray(interests) &&
    interests.every((interest) => typeof interest === 'string' && interest.length <= 40) &&
    (input['timeOfDay'] === undefined || ['afternoon', 'night', 'all-day'].includes(String(input['timeOfDay']))) &&
    mongoose.isValidObjectId(input['groupId']) &&
    Number.isFinite(startsAt.getTime()) &&
    Number.isFinite(endsAt.getTime()) &&
    startsAt > new Date() &&
    endsAt >= startsAt &&
    isValidRegistrationWindow(input, startsAt) &&
    areValidEnrollmentQuestions(input) &&
    Number.isFinite(Number(input['price'])) &&
    Number(input['price']) >= 0 &&
    Number.isInteger(Number(input['capacity'])) &&
    Number(input['capacity']) > 0 &&
    (input['imageUrl'] === undefined || typeof input['imageUrl'] === 'string')
  );
}

export function areValidInterests(input: Record<string, unknown>): boolean {
  const interests = input['interests'] ?? [];
  return Array.isArray(interests) &&
    interests.every((interest) =>
      typeof interest === 'string' && interest.trim().length > 0 && interest.trim().length <= 40
    );
}

function normalizeQuestions(input: Record<string, unknown>) {
  const raw = input['enrollmentQuestions'];
  if (!Array.isArray(raw)) return [];
  return raw.map((q) => {
    const item = q as Record<string, unknown>;
    const normalized: Record<string, unknown> = {
      label: String(item['label']).trim(),
      required: item['required'] === true,
      type: 'text',
    };
    // Preserva _id si viene para no romper preguntas existentes en ediciones.
    const id = item['_id'] ?? item['id'];
    if (mongoose.isValidObjectId(id)) normalized['_id'] = new mongoose.Types.ObjectId(String(id));
    return normalized;
  });
}

export function eventFields(input: Record<string, unknown>) {
  const interests = Array.isArray(input['interests'])
    ? input['interests'].filter((interest): interest is string => typeof interest === 'string')
    : [];
  const opensAt = parseOptionalDate(input['registrationOpensAt']);
  const closesAt = parseOptionalDate(input['registrationClosesAt']);
  return {
    title: String(input['title']).trim(),
    description: sanitizeDescription(String(input['description'])),
    type: input['type'] as EventType,
    location: String(input['location']).trim(),
    meetingPoint: input['meetingPoint'] as MeetingPointInput,
    interests,
    ageRange: (input['ageRange'] as AgeRangeInput | null | undefined) ?? null,
    timeOfDay: (input['timeOfDay'] as EventTimeOfDay | undefined) ?? 'afternoon',
    startsAt: new Date(String(input['startsAt'])),
    endsAt: new Date(String(input['endsAt'])),
    registrationOpensAt: opensAt ?? null,
    registrationClosesAt: closesAt ?? null,
    enrollmentQuestions: normalizeQuestions(input),
    price: Number(input['price']),
    capacity: Number(input['capacity']),
    group: new mongoose.Types.ObjectId(String(input['groupId'])),
    imageUrl: typeof input['imageUrl'] === 'string' ? input['imageUrl'].trim() : ''
  };
}

export function isRegistrationOpen(event: { registrationOpensAt?: Date | null; registrationClosesAt?: Date | null; startsAt: Date }, now = new Date()): boolean {
  if (event.registrationOpensAt && now < new Date(event.registrationOpensAt)) return false;
  if (event.registrationClosesAt && now > new Date(event.registrationClosesAt)) return false;
  return now < new Date(event.startsAt);
}

export function validateEnrollmentAnswers(
  questions: Array<{ _id?: unknown; id?: unknown; label: string; required?: boolean }>,
  raw: unknown,
): { answers: Array<{ questionId: mongoose.Types.ObjectId; answer: string }> } | { error: string } {
  const list = Array.isArray(raw) ? raw : [];
  if (!Array.isArray(raw) && raw !== undefined && raw !== null) {
    return { error: 'Las respuestas no son válidas.' };
  }
  const byId = new Map<string, { _id: mongoose.Types.ObjectId; required: boolean }>();
  for (const q of questions) {
    const id = String((q as any)._id ?? (q as any).id ?? '');
    if (mongoose.isValidObjectId(id)) byId.set(id, { _id: new mongoose.Types.ObjectId(id), required: q.required === true });
  }
  const seen = new Set<string>();
  const answers: Array<{ questionId: mongoose.Types.ObjectId; answer: string }> = [];
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { error: 'Las respuestas no son válidas.' };
    const entry = item as Record<string, unknown>;
    const qid = String(entry['questionId'] ?? '');
    if (!mongoose.isValidObjectId(qid) || !byId.has(qid)) return { error: 'La respuesta no corresponde a una pregunta del evento.' };
    if (seen.has(qid)) return { error: 'La respuesta no corresponde a una pregunta del evento.' };
    seen.add(qid);
    const answer = typeof entry['answer'] === 'string' ? entry['answer'].trim() : '';
    if (answer.length > 500) return { error: 'La respuesta es demasiado larga.' };
    if (answer) answers.push({ questionId: byId.get(qid)!._id, answer });
  }
  for (const [qid, q] of byId) {
    if (q.required && !answers.some((a) => String(a.questionId) === qid)) {
      return { error: 'Responde a las preguntas obligatorias antes de inscribirte.' };
    }
  }
  return { answers };
}
