import type { AppUser } from '../../../core/auth/auth.service';
import type { GroupItem } from '../models/group.model';
import { suggestGroups } from './suggest-groups';

const user: AppUser = {
  id: 'user-1',
  name: 'Ana',
  email: 'ana@example.com',
  role: 'user',
  location: 'Madrid',
  birthDate: '1990-06-15',
  interests: ['Senderismo'],
};

function group(id: string, overrides: Partial<GroupItem> = {}): GroupItem {
  return {
    _id: id,
    name: id,
    description: '',
    city: '',
    interests: [],
    ...overrides,
  };
}

describe('suggestGroups', () => {
  it('orders suggested groups by interests, location and age suitability', () => {
    const result = suggestGroups(
      [
        group('interests', { interests: ['senderismo'] }),
        group('location', { city: 'Madrid' }),
        group('best-match', {
          city: 'Madrid',
          ageRange: { min: 30, max: 45 },
          interests: ['Senderismo'],
        }),
        group('outside-age', {
          ageRange: { min: 18, max: 25 },
          interests: ['Senderismo'],
        }),
      ],
      user,
      [],
      [],
      new Date('2026-12-01T12:00:00Z'),
    );

    expect(result.map((item) => item._id)).toEqual(['best-match', 'interests', 'location']);
  });

  it('uses the characteristics of member groups and excludes joined or owned groups', () => {
    const member = group('member', {
      city: 'Sevilla',
      ageRange: { min: 25, max: 45 },
      interests: ['Cine'],
    });
    const result = suggestGroups(
      [
        member,
        group('similar', {
          city: 'Sevilla',
          ageRange: { min: 30, max: 50 },
          interests: ['Cine'],
        }),
        group('owned', { interests: ['Cine'] }),
        group('unrelated', { city: 'Bilbao', interests: ['Pintura'] }),
      ],
      { ...user, interests: [], location: '' },
      [member],
      [group('owned')],
      new Date('2026-12-01T12:00:00Z'),
    );

    expect(result.map((item) => item._id)).toEqual(['similar']);
  });

  it('does not suggest groups to a visitor without a profile', () => {
    expect(suggestGroups([group('group', { interests: ['Senderismo'] })], null)).toEqual([]);
  });
});
