import mongoose from 'mongoose';
import { validateEnrollmentAnswers } from '../services/event-input.js';

export const eventIdSchema = {
  parse(value: unknown): string | null {
    return typeof value === 'string' && mongoose.isValidObjectId(value) ? value : null;
  },
};

type Questions = Parameters<typeof validateEnrollmentAnswers>[0];

export const enrollmentBodySchema = {
  parse(value: unknown, questions: Questions) {
    const body = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    const parsed = validateEnrollmentAnswers(questions, body.answers);
    if ('error' in parsed) return parsed;
    // Solo la cola puede comprobar la oferta vigente dentro de la reserva.
    return { joinGroup: body.joinGroup === true, offerId: body.offerId, answers: parsed.answers };
  },
};
