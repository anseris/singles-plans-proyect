import type { Signal, WritableSignal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { EventsService } from '../data-access/events.service';
import type { AttendanceOptions, EnrollmentAnswer } from '../models/event.model';

interface EnrollmentCommand {
  eventId: string;
  joinGroup: boolean;
  offerId?: string;
  answers?: EnrollmentAnswer[];
  options?: AttendanceOptions;
}

interface EnrollmentContext {
  user: Signal<unknown>;
  error: WritableSignal<string>;
  notice: WritableSignal<string>;
  openAuth(step: 'login'): void;
  loadEvents(): Promise<void>;
}

export async function enrollInEvent(
  command: EnrollmentCommand,
  api: Pick<EventsService, 'enroll'>,
  context: EnrollmentContext,
): Promise<boolean> {
  if (!context.user()) {
    context.openAuth('login');
    return false;
  }
  context.error.set('');
  context.notice.set('');
  const { eventId, joinGroup, offerId, answers } = command;
  const result = await firstValueFrom(api.enroll(eventId, joinGroup, offerId, answers, command.options));
  context.notice.set(result.message);
  await context.loadEvents();
  return true;
}
