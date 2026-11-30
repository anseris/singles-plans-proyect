import type { AppUser } from '../../../core/auth/auth.service';
import type { EventItem } from '../models/event.model';

function normalize(value: string | undefined | null): string {
  return (value ?? '')
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/** Calcula la edad a partir de `YYYY-MM-DD`, devolviendo null si la fecha no es válida. */
export function ageFromBirthDate(birthDate: string | undefined | null, now = new Date()): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate ?? '');
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const birth = new Date(year, month - 1, day);
  if (
    birth.getFullYear() !== year ||
    birth.getMonth() !== month - 1 ||
    birth.getDate() !== day ||
    birth.getTime() > now.getTime()
  ) {
    return null;
  }

  let age = now.getFullYear() - year;
  const beforeBirthday =
    now.getMonth() < month - 1 || (now.getMonth() === month - 1 && now.getDate() < day);
  if (beforeBirthday) age -= 1;
  return age >= 18 && age <= 120 ? age : null;
}

function eventLocationText(event: EventItem): string[] {
  return [event.location, event.meetingPoint?.name, event.meetingPoint?.address]
    .map((value) => normalize(value))
    .filter(Boolean);
}

function isUpcomingPublished(event: EventItem, now: Date): boolean {
  return (
    ['published', 'cancelled'].includes(event.status) &&
    new Date(event.startsAt).getTime() >= now.getTime()
  );
}

/**
 * Devuelve los eventos públicos que encajan con el perfil (intereses, ubicación y edad),
 * sin exigir pertenencia al grupo que los publica. Ordena primero los que coinciden
 * con más criterios y, a igualdad, por fecha de celebración.
 */
export function suggestEvents(
  events: readonly EventItem[],
  user: AppUser | null,
  now = new Date()
): EventItem[] {
  if (!user) return [];

  const userInterests = (user.interests ?? []).map(normalize).filter(Boolean);
  const userLocation = normalize(user.location);
  const userAge = ageFromBirthDate(user.birthDate, now);

  const scored = events.flatMap((event) => {
    if (!isUpcomingPublished(event, now)) return [];

    const ageRange = event.ageRange;
    if (userAge !== null && ageRange && (userAge < ageRange.min || userAge > ageRange.max)) {
      return [];
    }

    let score = 0;
    const interests = (event.interests ?? []).map(normalize);
    if (userInterests.some((interest) => interests.includes(interest))) score += 3;
    if (
      userLocation &&
      eventLocationText(event).some(
        (text) => text.includes(userLocation) || (userLocation.includes(text) && text.length >= 3)
      )
    ) {
      score += 2;
    }
    if (userAge !== null) score += 1;

    return score > 0 ? [{ event, score }] : [];
  });

  return scored
    .sort(
      (first, second) =>
        second.score - first.score ||
        new Date(first.event.startsAt).getTime() - new Date(second.event.startsAt).getTime()
    )
    .map(({ event }) => event);
}
