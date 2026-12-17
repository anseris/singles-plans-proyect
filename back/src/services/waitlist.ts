import { Types } from 'mongoose';

export interface WaitlistEntry {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  expiresAt?: Date | null;
}

// La entrada ya viene ordenada. Una oferta vigente ocupa una sola plaza
// y nunca se prorroga por volver a ejecutar el proceso.
export function advanceWaitlist(
  entries: readonly WaitlistEntry[],
  vacancies: number,
  now: Date,
  deadline: Date,
) {
  const queue = entries.filter(entry => !entry.expiresAt || entry.expiresAt > now);
  const offers: WaitlistEntry[] = [];
  let available = vacancies - queue.filter(entry => entry.expiresAt).length;
  for (const [index, entry] of queue.entries()) {
    if (available <= 0 || deadline <= now) break;
    if (entry.expiresAt) continue;
    const offer = { ...entry, expiresAt: deadline };
    queue[index] = offer;
    offers.push(offer);
    available--;
  }
  return { queue, offers };
}
