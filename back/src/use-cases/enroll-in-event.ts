import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { enrollmentBodySchema } from '../schemas/event-enrollment.js';
import { isRegistrationOpen } from '../services/event-input.js';
import { activateEventSeat, notifyEventEnrollment, SeatConflict } from '../services/event-enrollment.js';
import { reservePlace } from '../services/plan-availability.js';

type EnrollmentResult =
  | { kind: 'unavailable' }
  | { kind: 'invalid-answers'; message: string }
  | { kind: 'enrolled'; joinedGroup: boolean };

export async function enrollInEvent(id: string, user: string, body: unknown): Promise<EnrollmentResult> {
  const event = await Event.findOne({
    _id: id, status: 'published', startsAt: { $gt: new Date() },
  }).select('+enrollmentQuestions');
  if (!event) return { kind: 'unavailable' };
  if (!isRegistrationOpen(event)) {
    throw new SeatConflict('La inscripciÃ³n no estÃ¡ abierta en este momento.');
  }

  const input = enrollmentBodySchema.parse(body, event.enrollmentQuestions ?? []);
  if ('error' in input) return { kind: 'invalid-answers', message: input.error };
  if (await Enrollment.exists({ event: event._id, user, status: { $ne: 'cancelled' } })) {
    throw new SeatConflict('Ya tienes una plaza en este plan.');
  }

  const eventId = String(event._id);
  await reservePlace('events', eventId, user, input.offerId, () =>
    activateEventSeat(eventId, user, input.joinGroup, undefined, input.answers,
      input.guestCount, event.chatEnabled !== false && input.chatOptIn),
    input.guestCount,
  );
  await notifyEventEnrollment(eventId, event.title, user);
  return { kind: 'enrolled', joinedGroup: input.joinGroup };
}
