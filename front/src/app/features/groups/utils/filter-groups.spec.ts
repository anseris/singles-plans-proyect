import type { GroupItem } from '../models/group.model';
import { countActiveGroupFilters, emptyGroupFilters, filterGroups } from './filter-groups';

function group(overrides: Partial<GroupItem> = {}): GroupItem {
  return {
    _id: 'group-1',
    name: 'Rutas por Móstoles',
    description: '<p>Senderismo y fotografía.</p>',
    city: 'Móstoles',
    ageRange: { min: 25, max: 45 },
    interests: ['Senderismo', 'Fotografía'],
    plan: 'standard',
    status: 'active',
    imageUrl: '',
    ...overrides,
  };
}

describe('filterGroups', () => {
  it('busca sin distinguir acentos en nombre, descripción, ciudad e intereses', () => {
    const filters = { ...emptyGroupFilters(), search: 'mostoles senderismo' };
    expect(filterGroups([group()], filters).map((item) => item._id)).toEqual(['group-1']);
    expect(filterGroups([group()], { ...filters, search: 'conciertos' })).toEqual([]);
  });

  it('busca también por plan, estado, edad e imagen', () => {
    const base = emptyGroupFilters();
    expect(filterGroups([group()], { ...base, search: 'estándar' }).length).toBe(1);
    expect(filterGroups([group()], { ...base, search: 'activo' }).length).toBe(1);
    expect(filterGroups([group()], { ...base, search: '25 45 años' }).length).toBe(1);
    expect(filterGroups([group({ imageUrl: 'data:image/png;base64,x' })], { ...base, search: 'con imagen' }).length).toBe(1);
  });

  it('filtra por ciudad, intereses, plan, estado y rango de edad', () => {
    const base = emptyGroupFilters();
    expect(filterGroups([group()], { ...base, city: 'Móstoles' }).length).toBe(1);
    expect(filterGroups([group()], { ...base, city: 'Madrid' }).length).toBe(0);
    expect(filterGroups([group()], { ...base, interests: ['fotografia'] }).length).toBe(1);
    expect(filterGroups([group()], { ...base, plan: 'pro' }).length).toBe(0);
    expect(filterGroups([group()], { ...base, status: 'cancelled' }).length).toBe(0);
    expect(filterGroups([group()], { ...base, minAge: 40, maxAge: 60 }).length).toBe(1);
    expect(filterGroups([group()], { ...base, minAge: 18, maxAge: 24 }).length).toBe(0);
    expect(filterGroups([group({ ageRange: undefined })], { ...base, minAge: 18, maxAge: 24 }).length).toBe(1);
  });

  it('cuenta las categorías de filtros activas', () => {
    const filters = {
      ...emptyGroupFilters(),
      search: 'rutas',
      city: 'Móstoles',
      interests: ['Senderismo'],
      minAge: 25,
    };
    expect(countActiveGroupFilters(filters)).toBe(4);
    expect(countActiveGroupFilters(emptyGroupFilters())).toBe(0);
  });
});
