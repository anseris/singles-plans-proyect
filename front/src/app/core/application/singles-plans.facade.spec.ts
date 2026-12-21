import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { AuthService, type AppUser } from '../auth/auth.service';
import { EventsService } from '../../features/events/data-access/events.service';
import { GroupsService } from '../../features/groups/data-access/groups.service';
import type { EventItem } from '../../features/events/models/event.model';
import type { GroupItem } from '../../features/groups/models/group.model';
import { SinglesPlansFacade } from './singles-plans.facade';

function event(id: string, status: EventItem['status'], groupId = 'group-1'): EventItem {
  return {
    _id: id,
    title: id,
    description: '',
    type: 'event',
    location: 'Madrid',
    startsAt: new Date(Date.now() + 86400000).toISOString(),
    endsAt: new Date(Date.now() + 90000000).toISOString(),
    price: 0,
    capacity: 10,
    imageUrl: '',
    status,
    group: { _id: groupId, name: groupId, description: '', city: '' },
  };
}

const group: GroupItem = { _id: 'group-1', name: 'Mis rutas', description: '', city: 'Madrid' };

describe('SinglesPlansFacade event views', () => {
  let user: ReturnType<typeof signal<AppUser | null>>;
  let restoreCalls: number;
  let publicEventsCalls: number;
  let adminEventsCalls: number;
  let navigations: string[][];
  let restoredUser: AppUser;

  beforeEach(async () => {
    user = signal<AppUser | null>(null);
    restoreCalls = 0;
    publicEventsCalls = 0;
    adminEventsCalls = 0;
    navigations = [];
    restoredUser = {
      id: 'admin-1',
      name: 'Admin',
      email: 'admin@example.com',
      role: 'admin',
      superusuario: true,
    };

    const auth = {
      user,
      restoreSession: async () => {
        restoreCalls += 1;
        user.set(restoredUser);
      },
      logout: () => user.set(null),
      oauthUrl: () => '/api/auth/oauth/google',
    };
    const events = {
      publicEvents: () => {
        publicEventsCalls += 1;
        return of([event('public-1', 'published')]);
      },
      adminEvents: () => {
        adminEventsCalls += 1;
        return of([event('admin-1', 'pending')]);
      },
      myEvents: () =>
        of({ created: [event('own-1', 'published'), event('own-2', 'pending')], enrolled: [] }),
      favoriteEvents: () => of([]),
      addFavoriteEvent: () => of(undefined),
      removeFavoriteEvent: () => of(undefined),
      enroll: () => of({ message: 'ok', joinedGroup: false }),
      unenroll: () => of({ message: 'ok' }),
      create: () => of(event('new-1', 'pending')),
      update: () => of(event('new-1', 'published')),
      remove: () => of(undefined),
    };
    const groups = {
      allGroups: () => of([group]),
      allInterests: () => of([]),
      adminInterests: () => of([]),
      myGroups: () => of([group]),
      interestGroups: () => of([group]),
      adminGroups: () => of([group]),
      joinGroup: () => of({ message: 'ok' }),
      createGroup: () => of(group),
      createInterest: (name: string) => of({ _id: 'interest-1', name }),
      planSettings: () => of({ standardPrice: 2, standardFreeEvents: 3, proMonthlyPrice: 15, proSemiannualMonthlyPrice: 12, proAnnualMonthlyPrice: 10 }),
      updatePlanSettings: () => of({ standardPrice: 2, standardFreeEvents: 3, proMonthlyPrice: 15, proSemiannualMonthlyPrice: 12, proAnnualMonthlyPrice: 10 }),
    };

    await TestBed.configureTestingModule({
      providers: [
        SinglesPlansFacade,
        { provide: AuthService, useValue: auth },
        { provide: EventsService, useValue: events },
        { provide: GroupsService, useValue: groups },
        {
          provide: Router,
          useValue: { navigate: async (commands: string[]) => (navigations.push(commands), true) },
        },
        provideRouter([]),
      ],
    }).compileComponents();
  });

  it('mantiene los eventos de los grupos aunque el usuario tenga eventos propios', () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    facade.events.set([event('joined-1', 'published'), event('other-1', 'published', 'group-2')]);
    facade.interestGroups.set([group]);
    facade.myEvents.set([event('own-1', 'published')]);

    expect(facade.eventListView()).toBe('groups');
    expect(facade.visibleEvents().map((item) => item._id)).toEqual(['joined-1']);

    facade.setEventListView('published');
    expect(facade.visibleEvents().map((item) => item._id)).toEqual(['own-1']);
  });

  it('incluye también los eventos de los grupos creados por el usuario', () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    const ownedGroup: GroupItem = {
      _id: 'owned-group',
      name: 'Mi grupo',
      description: '',
      city: 'Madrid',
    };
    facade.events.set([
      event('owned-event', 'published', 'owned-group'),
      event('other-event', 'published', 'other-group'),
    ]);
    facade.myGroups.set([ownedGroup]);
    facade.interestGroups.set([]);

    expect(facade.joinedGroupEvents().map((item) => item._id)).toEqual(['owned-event']);
  });

  it('muestra eventos sugeridos por defecto si no hay eventos en los grupos del usuario', () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    const featured = { ...event('featured', 'published', 'other-group'), featured: true };
    facade.events.set([featured, event('other', 'published', 'another-group')]);
    facade.myGroups.set([]);
    facade.interestGroups.set([]);

    facade.normalizeEventListView();

    expect(facade.eventListView()).toBe('suggested');
    expect(facade.visibleEvents().map((item) => item._id)).toEqual(['featured']);
  });

  it('selecciona la primera pestaña con eventos cuando la actual queda vacía', () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    user.set({ id: 'user-1', name: 'Ana', email: 'ana@example.test', role: 'user' });
    facade.savedEvents.set([event('saved', 'published')]);
    facade.normalizeEventListView();
    expect(facade.eventListView()).toBe('saved');
    facade.events.set([{ ...event('waiting', 'published'), isWaitlisted: true }]);
    facade.savedEvents.set([]);
    facade.normalizeEventListView();
    expect(facade.eventListView()).toBe('waiting');
  });

  it('incluye asistencias antiguas y excluye eventos pendientes de terminar, cancelados o sin registro', () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    const old = { ...event('old', 'published'), checkedIn: true, isEnrolled: true,
      startsAt: '2020-01-01T10:00Z', endsAt: '2020-01-01T12:00Z' };
    facade.enrolledEvents.set([
      old,
      { ...old, _id: 'missing', checkedIn: false },
      { ...old, _id: 'cancelled', status: 'cancelled' },
      { ...event('future', 'published'), checkedIn: true },
    ]);
    facade.setEventListView('attended');
    expect(facade.eventListView()).toBe('attended');
    expect(facade.visibleEvents()).toEqual([old]);
  });

  it('guarda y elimina eventos favoritos en la pestaña correspondiente', async () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    user.set({ id: 'user-1', name: 'Ana', email: 'ana@example.com', role: 'user' });
    const favorite = event('favorite-1', 'published');

    await facade.toggleFavoriteEvent(favorite);
    facade.setEventListView('saved');
    expect(facade.visibleEvents().map((item) => item._id)).toEqual(['favorite-1']);

    await facade.toggleFavoriteEvent(favorite);
    expect(facade.savedEvents()).toEqual([]);
    expect(facade.eventListView()).toBe('groups');
  });

  it('sugiere eventos de todos los grupos según el perfil del usuario', () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    user.set({
      id: 'user-1',
      name: 'Ana',
      email: 'ana@example.com',
      role: 'user',
      birthDate: '1990-06-15',
      location: 'Madrid',
      interests: ['Senderismo'],
    });
    const suggested = {
      ...event('suggested', 'published', 'group-2'),
      interests: ['senderismo'],
      ageRange: { min: 25, max: 45 },
    };
    const notSuggested = {
      ...event('otro-grupo', 'published', 'group-3'),
      interests: ['Cine'],
      ageRange: { min: 18, max: 25 },
    };
    facade.events.set([suggested, notSuggested]);
    facade.interestGroups.set([]);

    facade.setEventListView('suggested');

    expect(facade.eventListView()).toBe('suggested');
    expect(facade.suggestedEvents().map((item) => item._id)).toEqual(['suggested']);
    expect(facade.visibleEvents().map((item) => item._id)).toEqual(['suggested']);
  });

  it('incluye siempre los eventos destacados y los de los grupos del usuario', () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    user.set({ id: 'user-1', name: 'Ana', email: 'ana@example.com', role: 'user' });
    const joinedGroup: GroupItem = { _id: 'group-3', name: 'Mis rutas', description: '', city: '' };
    const featured = { ...event('featured', 'published', 'group-2'), featured: true };
    const joined = event('joined', 'published', 'group-3');
    const other = event('other', 'published', 'group-4');
    facade.events.set([featured, joined, other]);
    facade.interestGroups.set([joinedGroup]);

    expect(facade.suggestedEvents().map((item) => item._id)).toEqual(['featured', 'joined']);
  });

  it('mantiene visibles los eventos cancelados propios y de los grupos', () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    facade.events.set([event('joined-cancelled', 'cancelled')]);
    facade.interestGroups.set([group]);
    facade.myEvents.set([event('own-cancelled', 'cancelled')]);

    expect(facade.joinedGroupEvents().map((item) => item._id)).toEqual(['joined-cancelled']);
    expect(facade.myPublishedEvents().map((item) => item._id)).toEqual(['own-cancelled']);
  });

  it('precarga la quedada sin fechas ni coorganizadores y separa la duplicación normal', () => {
    const vm = TestBed.inject(SinglesPlansFacade);
    const source = event('paseo', 'published');
    source.invitations = [{ id: 'otro', name: 'Prueba', attendees: true, announcements: true }];
    vm.prepareEventDuplicate(source, true);
    expect(vm.newEvent).toMatchObject({
      reunionOf: source._id, title: source.title, location: source.location, groupId: 'group-1',
      capacity: source.capacity, startsAt: '', endsAt: '', invitations: [],
    });
    vm.prepareEventDuplicate(source);
    expect(vm.newEvent.reunionOf).toBeUndefined();
  });

  it('separa las propuestas pendientes de los eventos propios publicados', () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    facade.myEvents.set([event('own-1', 'published'), event('own-2', 'pending')]);

    expect(facade.myPublishedEvents().map((item) => item._id)).toEqual(['own-1']);
    expect(facade.myPendingEvents().map((item) => item._id)).toEqual(['own-2']);

    facade.setEventListView('pending');
    expect(facade.visibleEvents().map((item) => item._id)).toEqual(['own-2']);
  });

  it('entra en administración con una sola restauración de sesión y eventos de administración', async () => {
    const facade = TestBed.inject(SinglesPlansFacade);

    const allowed = await facade.enterAdminView();

    expect(allowed).toBe(true);
    expect(restoreCalls).toBe(1);
    expect(adminEventsCalls).toBe(1);
    expect(publicEventsCalls).toBe(0);
    expect(facade.adminView()).toBe(true);
    expect(facade.events().map((item) => item._id)).toEqual(['admin-1']);
  });

  it('vuelve a la vista pública y navega a /eventos al salir de administración', async () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    await facade.enterAdminView();

    facade.switchView(false);

    expect(facade.adminView()).toBe(false);
    expect(navigations).toContainEqual(['/eventos']);
  });

  it('permite a un superusuario usar su espacio organizador sin entrar en administración', async () => {
    restoredUser = {
      id: 'organizer-1',
      name: 'Organizador',
      email: 'organizer@example.com',
      role: 'user',
      superusuario: true,
    };
    const facade = TestBed.inject(SinglesPlansFacade);

    const allowed = await facade.enterOrganizerView();

    expect(allowed).toBe(true);
    expect(facade.organizerView()).toBe(true);
    expect(facade.adminView()).toBe(false);
    expect(facade.myGroups().map((item) => item._id)).toEqual(['group-1']);
    expect(facade.myEvents().map((item) => item._id)).toEqual(['own-1', 'own-2']);
    expect(adminEventsCalls).toBe(0);
    expect(publicEventsCalls).toBe(1);
  });

  it('rechaza la vista de organizador para usuarios que no son superusuarios', async () => {
    restoredUser = {
      id: 'user-1',
      name: 'Usuario',
      email: 'user@example.com',
      role: 'user',
    };
    const facade = TestBed.inject(SinglesPlansFacade);

    const allowed = await facade.enterOrganizerView();

    expect(allowed).toBe(false);
    expect(facade.organizerView()).toBe(false);
  });

  it('vuelve a la sección pública activa al salir del espacio organizador', async () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    await facade.enterOrganizerView();
    facade.activeSection.set('trips');

    facade.switchOrganizerView(false);

    expect(facade.organizerView()).toBe(false);
    expect(navigations).toContainEqual(['/viajes']);
  });
});
