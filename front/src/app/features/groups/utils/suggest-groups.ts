import type { AppUser } from '../../../core/auth/auth.service';
import { ageFromBirthDate } from '../../events/utils/suggest-events';
import type { GroupItem } from '../models/group.model';

function normalize(value: string | undefined | null): string {
  return (value ?? '')
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function locationMatches(first: string, second: string): boolean {
  const left = normalize(first);
  const right = normalize(second);
  return !!left && !!right && (left.includes(right) || right.includes(left));
}

function ageRangesOverlap(first: GroupItem, second: GroupItem): boolean {
  if (!first.ageRange || !second.ageRange) return false;
  return first.ageRange.min <= second.ageRange.max && second.ageRange.min <= first.ageRange.max;
}

export function suggestGroups(
  groups: readonly GroupItem[],
  user: AppUser | null,
  memberGroups: readonly GroupItem[] = [],
  ownGroups: readonly GroupItem[] = [],
  now = new Date(),
): GroupItem[] {
  if (!user) return [];

  const excludedIds = new Set([
    ...memberGroups.map((group) => group._id),
    ...ownGroups.map((group) => group._id),
  ]);
  const interests = new Set((user.interests ?? []).map(normalize).filter(Boolean));
  const age = ageFromBirthDate(user.birthDate, now);
  const scored = groups.flatMap((group) => {
    if (group.status === 'cancelled' || excludedIds.has(group._id)) return [];
    if (
      age !== null &&
      group.ageRange &&
      (age < group.ageRange.min || age > group.ageRange.max)
    ) {
      return [];
    }

    let score = 0;
    const groupInterests = new Set((group.interests ?? []).map(normalize).filter(Boolean));
    if ([...interests].some((interest) => groupInterests.has(interest))) score += 4;
    if (user.location && locationMatches(user.location, group.city)) score += 3;
    if (age !== null && group.ageRange) score += 1;

    for (const memberGroup of memberGroups) {
      if (
        [...groupInterests].some((interest) =>
          (memberGroup.interests ?? []).some((item) => normalize(item) === interest),
        )
      ) {
        score += 2;
        break;
      }
    }
    if (memberGroups.some((memberGroup) => locationMatches(group.city, memberGroup.city))) {
      score += 2;
    }
    if (memberGroups.some((memberGroup) => ageRangesOverlap(group, memberGroup))) score += 1;

    return score > 0 ? [{ group, score }] : [];
  });

  return scored
    .sort(
      (first, second) =>
        second.score - first.score || first.group.name.localeCompare(second.group.name, 'es'),
    )
    .map(({ group }) => group);
}
