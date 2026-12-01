import { normalizeText } from '../../../shared/utils/text';
import type { GroupItem, GroupStatus } from '../models/group.model';

export interface GroupFilters {
  search: string;
  city: string;
  interests: string[];
  plan: '' | 'standard' | 'pro';
  status: '' | GroupStatus;
  minAge: number | null;
  maxAge: number | null;
}

export function emptyGroupFilters(): GroupFilters {
  return {
    search: '',
    city: '',
    interests: [],
    plan: '',
    status: '',
    minAge: null,
    maxAge: null,
  };
}

const planLabels: Record<'standard' | 'pro', string> = {
  standard: 'estándar',
  pro: 'pro',
};

const statusLabels: Record<GroupStatus, string> = {
  active: 'activo',
  cancelled: 'cancelado',
};

function searchableText(group: GroupItem): string {
  const age = group.ageRange;
  return normalizeText(
    [
      group.name,
      group.description.replace(/<[^>]*>/g, ' '),
      group.city,
      ...(group.interests ?? []),
      age ? `${age.min} ${age.max} años` : '',
      group.plan ?? '',
      group.plan ? planLabels[group.plan] : '',
      group.status ?? '',
      group.status ? statusLabels[group.status] : '',
      group.imageUrl ? 'con imagen' : '',
    ].join(' '),
  );
}

function matchesAge(group: GroupItem, minAge: number | null, maxAge: number | null): boolean {
  const range = group.ageRange;
  if (!range) return true;
  const from = minAge ?? 18;
  const to = maxAge ?? 100;
  return range.max >= from && range.min <= to;
}

export function countActiveGroupFilters(filters: GroupFilters): number {
  let count = 0;
  if (filters.search.trim()) count += 1;
  if (filters.city) count += 1;
  if (filters.interests.length > 0) count += 1;
  if (filters.plan) count += 1;
  if (filters.status) count += 1;
  if (filters.minAge !== null || filters.maxAge !== null) count += 1;
  return count;
}

/** Aplica a los grupos los mismos campos que se usan al crearlos. */
export function filterGroups(
  groups: readonly GroupItem[],
  filters: GroupFilters,
): GroupItem[] {
  const tokens = normalizeText(filters.search).split(/\s+/).filter(Boolean);
  const city = normalizeText(filters.city);
  const interests = filters.interests.map(normalizeText);

  return groups.filter((group) => {
    const text = searchableText(group);
    if (!tokens.every((token) => text.includes(token))) return false;
    if (city && normalizeText(group.city) !== city) return false;
    if (
      interests.length > 0 &&
      !interests.some((interest) =>
        (group.interests ?? []).some((item) => normalizeText(item) === interest),
      )
    ) {
      return false;
    }
    if (filters.plan && group.plan !== filters.plan) return false;
    if (filters.status && group.status !== filters.status) return false;
    if (!matchesAge(group, filters.minAge, filters.maxAge)) return false;
    return true;
  });
}
