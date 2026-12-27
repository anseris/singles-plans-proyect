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
    const guestCount = body.guestCount === undefined ? 0 : body.guestCount;
    if (typeof guestCount !== 'number' || !Number.isSafeInteger(guestCount) || guestCount < 0) {
      return { error: 'Indica un número entero de invitados igual o superior a cero.' };
    }
    if (body.chatOptIn !== undefined && typeof body.chatOptIn !== 'boolean') {
      return { error: 'Revisa la opción de participación en el chat.' };
    }
    return { guestCount, chatOptIn: body.chatOptIn !== false,
      joinGroup: body.joinGroup === true, offerId: body.offerId, answers: parsed.answers };
  },
};
