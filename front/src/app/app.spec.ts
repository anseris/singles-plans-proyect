import { LOCALE_ID, signal } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { App } from './app';
import { routes } from './app.routes';
import { AuthService, type AppUser } from './core/auth/auth.service';
import { EventsService } from './features/events/data-access/events.service';
import { IpGeolocationService } from './features/events/data-access/ip-geolocation.service';
import type { EventDetails, EventItem } from './features/events/models/event.model';
import { GroupsService } from './features/groups/data-access/groups.service';
import type { GroupDetails } from './features/groups/models/group.model';
import { AdminService } from './features/admin/data-access/admin.service';
import { TripsService } from './features/trips/data-access/trips.service';

registerLocaleData(localeEs, 'es-ES');

async function renderApp(
  path = '/eventos',
  setup?: (vm: App['vm']) => void,
): Promise<ComponentFixture<App>> {
  const fixture = TestBed.createComponent(App);
  setup?.(fixture.componentInstance.vm);
  fixture.detectChanges();
  await TestBed.inject(Router).navigateByUrl(path);
  fixture.detectChanges();
  await fixture.whenStable();
  await Promise.resolve();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

async function settle(fixture: ComponentFixture<App>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  await Promise.resolve();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('App', () => {
  let requestedSection: 'events' | 'trips' | null;
  let tripsRequested: boolean;
  let currentUser: ReturnType<typeof signal<AppUser | null>>;
  let joinedGroupId: string | null;
  let resetRequest: { email: string; captchaToken: string } | null;
  let resetResponse: { message: string };
  let interests: { _id: string; name: string }[];
  let loginRequest: {
    email: string;
    password: string;
    rememberMe: boolean;
  } | null;
  let eventDetailsResponse: EventDetails;
  let publicEventsResponse: EventItem[];
  let groupDetailsResponse: GroupDetails;

  beforeEach(async () => {
    Object.defineProperty(Element.prototype, 'scrollTo', { configurable: true, value: () => {} });
    Object.defineProperty(window, 'scrollTo', { configurable: true, value: () => {} });
    requestedSection = null;
    tripsRequested = false;
    joinedGroupId = null;
    resetRequest = null;
    resetResponse = { message: 'Si existe una cuenta con ese email, recibirás instrucciones.' };
    loginRequest = null;
    publicEventsResponse = [];
    eventDetailsResponse = {
      _id: 'event-1',
      title: 'Encuentro en Madrid',
      description: 'Una tarde para conocernos.',
      type: 'event',
      location: 'Madrid',
      startsAt: new Date(Date.now() + 86400000).toISOString(),
      endsAt: new Date(Date.now() + 90000000).toISOString(),
      price: 0,
      capacity: 10,
      imageUrl: '',
      status: 'published',
      isCreator: false,
      isEnrolled: false,
    };
    groupDetailsResponse = {
      group: { _id: 'group-1', name: 'Senderismo', description: 'Rutas para descubrir la sierra.', city: 'Madrid' },
      createdById: 'user-1',
      createdByName: 'Ana',
      upcomingEvents: [],
      pastEvents: [],
      members: [],
      memberCount: 0,
    };
    currentUser = signal<AppUser | null>(null);
    interests = [
      { _id: 'interest-1', name: 'Senderismo' },
      { _id: 'interest-2', name: 'Salir' },
      { _id: 'interest-3', name: 'Aperitivo' },
      { _id: 'interest-4', name: 'Tardeo' },
      { _id: 'interest-5', name: 'Conciertos' },
      { _id: 'interest-6', name: 'Deportes' },
    ];
    const auth = {
      user: currentUser,
      restoreSession: async () => {},
      login: async (email: string, password: string, rememberMe: boolean) => {
        loginRequest = { email, password, rememberMe };
      },
      register: async () => {},
      logout: () => {},
      requestPasswordReset: async (email: string, captchaToken: string) => {
        resetRequest = { email, captchaToken };
        return resetResponse;
      },
      resetPassword: async () => ({ message: 'Contraseña actualizada.' })
    };
    const events = {
      publicEvents: (section: 'events' | 'trips') => {
        requestedSection = section;
        return of(publicEventsResponse);
      },
      adminEvents: () => of([]),
      myEvents: () => of({ created: [], enrolled: [] }),
      favoriteEvents: () => of([]),
      addFavoriteEvent: () => of(undefined),
      removeFavoriteEvent: () => of(undefined),
      eventDetails: () => of(eventDetailsResponse),
      eventAttendees: () => of([]),
      enroll: () => of({ message: 'ok', joinedGroup: false }),
      unenroll: () => of({ message: 'ok' }),
      create: () => of({}),
      update: () => of({}),
      remove: () => of(undefined)
    };

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        { provide: LOCALE_ID, useValue: 'es-ES' },
        { provide: AuthService, useValue: auth },
        { provide: EventsService, useValue: events },
        { provide: TripsService, useValue: {
          listPublic: () => {
            tripsRequested = true;
            return of([]);
          },
          getPublic: () => of({}),
        } },
        {
          provide: IpGeolocationService,
          useValue: {
            location: signal(null),
            loading: signal(false),
            error: signal(''),
            load: vi.fn(async () => {}),
            retry: vi.fn(async () => {}),
          },
        },
        { provide: GroupsService, useValue: {
          allGroups: () => of([]),
          groupDetails: () => of(groupDetailsResponse),
          allInterests: () => of(interests),
          adminInterests: () => of(interests),
          planSettings: () => of({ standardPrice: 2, standardFreeEvents: 3, proMonthlyPrice: 15, proSemiannualMonthlyPrice: 12, proAnnualMonthlyPrice: 10 }),
          myGroups: () => of([]),
          interestGroups: () => of([]),
          joinGroup: (id: string) => {
            joinedGroupId = id;
            return of({ message: 'Ya formas parte de «Grupo público».' });
          },
          adminGroups: () => of([]),
          createGroup: () => of({}),
          createInterest: (name: string) => {
            const created = { _id: 'interest-new', name };
            interests = [...interests, created];
            return of(created);
          }
        } },
        { provide: AdminService, useValue: {
          listReports: () => of([]),
          dismissReport: () => of({}),
          messageReportedUser: () => of({}),
          deleteReportedUser: () => of(undefined),
          listTrips: () => of([]),
          createTrip: () => of({}),
          deleteTrip: () => of(undefined),
          listTripCategories: () => of([]),
          createTripCategory: () => of({}),
        } },
        provideRouter(routes)
      ]
    }).compileComponents();
  });

  it('shows only the Events and Trips public sections', async () => {
    const fixture = await renderApp();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.brand')?.textContent).toContain('Plandeando');
    expect(compiled.querySelector('.brand-mark img')?.getAttribute('src')).toBe('logo-mark.svg');
    expect(compiled.querySelector('.footer-brand')?.textContent).toContain('Plandeando');
    expect(compiled.querySelector('.public-home-intro h1')?.textContent).toContain('Encuentra tu gente.');
    expect(compiled.querySelector('#nearby-events-title')?.textContent).toBe('Eventos cerca de ti');
    expect(compiled.querySelector('#featured-events-title')?.textContent).toBe('Eventos destacados');
    expect(compiled.querySelector('.public-home-intro p-button')?.textContent).toContain('Regístrate gratis');
    expect(Array.from(compiled.querySelectorAll('.main-nav a')).map((link) => link.textContent?.trim())).toEqual(['Eventos', 'Viajes']);

    const tripsLink = Array.from(compiled.querySelectorAll('.main-nav a')).find((link) => link.textContent?.trim() === 'Viajes');
    tripsLink?.dispatchEvent(new MouseEvent('click'));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.vm.activeSection()).toBe('trips');
    expect(tripsRequested).toBe(true);
  });

  it('navigates through the admin event and trip areas', async () => {
    currentUser.set({
      id: 'admin-1',
      name: 'Administración',
      email: 'admin@test.local',
      role: 'admin',
    });
    const fixture = await renderApp('/administracion');

    expect(fixture.nativeElement.querySelectorAll('.admin-navigation-card').length).toBe(2);
    await TestBed.inject(Router).navigateByUrl('/administracion/eventos');
    await settle(fixture);
    expect(fixture.nativeElement.textContent).toContain('Gestionar eventos');
    expect(fixture.nativeElement.querySelectorAll('.admin-navigation-card').length).toBe(5);

    await TestBed.inject(Router).navigateByUrl('/administracion/eventos/lista');
    await settle(fixture);
    expect(fixture.nativeElement.querySelectorAll('.admin-event-tabs [role="tab"]').length).toBe(6);

    await TestBed.inject(Router).navigateByUrl('/administracion/viajes');
    await settle(fixture);
    expect(fixture.nativeElement.querySelectorAll('.admin-navigation-card').length).toBe(3);
    expect(fixture.nativeElement.textContent).toContain('Viajes');
    expect(fixture.nativeElement.textContent).toContain('Categorías');
    expect(fixture.nativeElement.textContent).toContain('Seguros');
  });

  it('shows a fixed return-to-top control after scrolling', async () => {
    const fixture = await renderApp();
    const scrollYDescriptor = Object.getOwnPropertyDescriptor(window, 'scrollY');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    try {
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 500 });
      fixture.componentInstance.updateBackToTopVisibility();
      fixture.detectChanges();

      const button = fixture.nativeElement.querySelector('.back-to-top') as HTMLButtonElement;
      expect(button).not.toBeNull();
      button.click();
      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    } finally {
      scrollTo.mockRestore();
      Object.defineProperty(window, 'scrollY', scrollYDescriptor ?? { configurable: true, value: 0 });
      fixture.destroy();
    }
  });

  it('requires an account before opening group creation', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance.vm;

    app.openCreateGroup();

    expect(app.groupOpen()).toBe(false);
    expect(app.dialogOpen()).toBe(true);
    expect(app.authMode()).toBe('register');
  });

  it('shows the first required step of the group creation wizard', async () => {
    currentUser.set({
      id: 'user-1',
      name: 'Ana',
      email: 'ana@example.com',
      role: 'user',
      location: 'Madrid',
      interests: ['Senderismo'],
    });
    const fixture = await renderApp('/grupos/crear');
    const app = fixture.componentInstance.vm;


    expect(app.groupStep()).toBe(1);
    expect(fixture.nativeElement.querySelector('.wizard-progress')?.textContent).toContain('Nombre');
    expect(fixture.nativeElement.querySelector('[name="name"]')?.required).toBe(true);
    expect(fixture.nativeElement.querySelector('.wizard-card [aria-current="step"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('.wizard-progress li.current')?.textContent).toContain('Nombre');
  });

  it('allows skipping optional group steps and selecting interests loaded from the API', async () => {
    currentUser.set({
      id: 'user-1',
      name: 'Ana',
      email: 'ana@example.com',
      role: 'user',
      location: 'Madrid',
      interests: ['Senderismo'],
    });
    const fixture = await renderApp('/grupos/crear');
    const app = fixture.componentInstance.vm;
    const nameInput = fixture.nativeElement.querySelector('[name="name"]') as HTMLInputElement;
    nameInput.value = 'Rutas con amigos';
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.wizard-actions p-button button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[name="city"]')?.required).toBe(false);
    expect(app.groupStep()).toBe(2);
    app.newGroup.city = 'Madrid';
    app.skipGroupStep();
    expect(app.groupStep()).toBe(3);
    expect(app.newGroup.city).toBe('');
    app.skipGroupStep();
    expect(app.groupStep()).toBe(4);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.wizard-interests button').length).toBe(6);
    const interestTags = Array.from(fixture.nativeElement.querySelectorAll('.wizard-interests button')) as HTMLButtonElement[];
    expect(interestTags.length).toBe(6);
    interestTags[0].click();
    interestTags[4].click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.wizard-interests button.selected').length).toBe(2);
    app.nextGroupStep();
    expect(app.groupStep()).toBe(5);
    expect(app.newGroup.interests).toEqual(['Senderismo', 'Conciertos']);

    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.wizard-card .rte-content[contenteditable="true"]')).not.toBeNull();
  });

  it('requires a group name before advancing and a description before submission', async () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance.vm;
    currentUser.set({ id: 'user-1', name: 'Ana', email: 'ana@example.com', role: 'user' });
    app.openCreateGroup();

    app.nextGroupStep();
    expect(app.groupStep()).toBe(1);
    expect(app.error()).toContain('nombre');
    app.newGroup.name = 'Rutas con amigos';
    app.groupStep.set(5);
    await app.submitGroup();

    expect(app.groupStep()).toBe(5);
    expect(app.error()).toContain('descripción');
  });

  it('adds newly created interests to the catalog', async () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance.vm;

    await app.createInterest('Aperitivo');

    expect(app.availableGroupInterests().some((interest) => interest._id === 'interest-new' && interest.name === 'Aperitivo')).toBe(true);
    expect(app.notice()).toContain('Aperitivo');
  });

  it('walks through the event steps and validates required fields', async () => {
    currentUser.set({ id: 'admin-1', name: 'Admin', email: 'admin@example.com', role: 'admin' });
    const fixture = await renderApp('/eventos/crear', (app) => app.groups.set([{
      _id: 'group-1',
      name: 'Planes de Madrid',
      description: 'Planes en Madrid.',
      city: 'Madrid'
    }]));
    const app = fixture.componentInstance.vm;

    fixture.detectChanges();
    expect(app.eventStep()).toBe(1);
    expect(fixture.nativeElement.querySelectorAll('.event-wizard-progress li')).toHaveLength(10);
    const stepIndicator = fixture.nativeElement.querySelector('.event-wizard-progress') as HTMLOListElement;
    expect(stepIndicator.querySelectorAll('li small').length).toBe(10);
    expect(stepIndicator.classList.contains('wizard-progress')).toBe(false);
    expect(window.getComputedStyle(stepIndicator).display).toBe('grid');
    expect(fixture.nativeElement.querySelector('.event-wizard-progress li.current')?.textContent).toContain('Nombre');
    expect(fixture.nativeElement.querySelector('.event-context-fields')).toBeNull();
    expect(fixture.nativeElement.querySelector('[name="type"]')).toBeNull();
    expect(app.eventAnyAge()).toBe(false);
    expect(app.eventIsFree()).toBe(false);
    app.nextEventStep();
    expect(app.eventStep()).toBe(1);
    expect(app.error()).toContain('nombre');

    app.newEvent.title = 'Quedada en el centro';
    app.nextEventStep();
    expect(app.eventStep()).toBe(2);
    app.newEvent.location = 'Madrid';
    app.nextEventStep();
    expect(app.eventStep()).toBe(3);
    app.setManualEventMeetingPoint('Café Central');
    app.nextEventStep();
    expect(app.eventStep()).toBe(4);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.event-image-attach .pi-paperclip')).not.toBeNull();
    app.skipEventStep();
    expect(app.eventStep()).toBe(5);
    app.skipEventStep();
    expect(app.eventStep()).toBe(6);
    expect(app.eventAnyAge()).toBe(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.event-age-fields .event-switch')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.event-age-fields [name="minAge"]')).not.toBeNull();
    expect((fixture.nativeElement.querySelector('.event-switch input[name="anyAge"]') as HTMLInputElement).checked).toBe(false);
    expect((fixture.nativeElement.querySelector('[name="minAge"]') as HTMLInputElement).disabled).toBe(false);
    app.toggleEventAnyAge(true);
    await settle(fixture);
    expect((fixture.nativeElement.querySelector('[name="minAge"]') as HTMLInputElement).disabled).toBe(true);
    app.toggleEventAnyAge(false);
    await settle(fixture);
    expect((fixture.nativeElement.querySelector('[name="minAge"]') as HTMLInputElement).disabled).toBe(false);
    app.eventMinimumAge = 17;
    app.nextEventStep();
    expect(app.eventStep()).toBe(6);
    app.eventMinimumAge = 25;
    app.eventMaximumAge = 45;
    app.nextEventStep();
    expect(app.eventStep()).toBe(7);
    expect(app.newEvent.ageRange).toEqual({ min: 25, max: 45 });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[name="startsAt"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[name="endsAt"]')).not.toBeNull();
    app.setEventTimeOfDay('all-day');
    expect(app.newEvent.startsAt.endsWith('T00:00')).toBe(true);
    expect(app.newEvent.endsAt.endsWith('T23:59')).toBe(true);
    app.nextEventStep();
    expect(app.eventStep()).toBe(8);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[name="capacity"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[name="price"]')).not.toBeNull();
    expect((fixture.nativeElement.querySelector('[name="isFree"]') as HTMLInputElement).checked).toBe(false);
    expect((fixture.nativeElement.querySelector('[name="price"]') as HTMLInputElement).disabled).toBe(false);
    app.toggleEventFree(true);
    await settle(fixture);
    expect((fixture.nativeElement.querySelector('[name="price"]') as HTMLInputElement).disabled).toBe(true);
    app.toggleEventFree(false);
    await settle(fixture);
    expect((fixture.nativeElement.querySelector('[name="price"]') as HTMLInputElement).disabled).toBe(false);
    app.newEvent.price = 12.5;
    app.nextEventStep();
    expect(app.eventStep()).toBe(9);
    expect(app.newEvent.price).toBe(12.5);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.event-wizard-card .rte-content[contenteditable="true"]')).not.toBeNull();
  });

  it('searches and selects OpenStreetMap place suggestions in the meeting-point input', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          features: [
            {
              properties: {
                name: 'Café Central',
                street: 'Calle Córdoba',
                city: 'Madrid',
                country: 'España',
                osm_type: 'node',
                osm_id: 456,
              },
              geometry: { coordinates: [-3.7, 40.41] },
            },
          ],
        }),
        { headers: { 'Content-Type': 'application/json' } },
      ),
    );
    let fixture: ComponentFixture<App> | undefined;
    try {
      currentUser.set({ id: 'admin-1', name: 'Admin', email: 'admin@example.com', role: 'admin' });
      fixture = await renderApp('/eventos/crear', (vm) => vm.groups.set([{
        _id: 'group-1',
        name: 'Planes de Madrid',
        description: 'Planes en Madrid.',
        city: 'Madrid'
      }]));
      const app = fixture.componentInstance.vm;
      app.newEvent.location = 'Madrid';
      app.eventStep.set(3);
      await settle(fixture);

      const input = fixture.nativeElement.querySelector('[name="meetingPoint"]') as HTMLInputElement;
      input.value = 'Calle Córdoba';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 450));
      fixture.detectChanges();

      const requestUrl = new URL(String(fetchSpy.mock.calls[0]?.[0]));
      expect(requestUrl.searchParams.get('q')).toBe('Calle Córdoba, Madrid');
      expect(requestUrl.searchParams.get('limit')).toBe('5');
      const suggestion = fixture.nativeElement.querySelector('.place-suggestion') as HTMLButtonElement;
      expect(suggestion).not.toBeNull();
      suggestion.click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(input.value).toBe('Café Central');
      expect(app.newEvent.meetingPoint).toEqual({
        name: 'Café Central',
        address: 'Calle Córdoba, Madrid, España',
        placeId: 'osm:node:456',
        latitude: 40.41,
        longitude: -3.7
      });
    } finally {
      fixture?.destroy();
      fetchSpy.mockRestore();
    }
  });

  it('asks a guest to register before taking an event detail action', async () => {
    const fixture = await renderApp('/eventos/detalles/event-1');
    const buttons = fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>;
    const attendanceButton = Array.from(buttons).find((button) =>
      button.textContent?.includes('Asistiré'),
    );
    expect(attendanceButton).toBeDefined();

    attendanceButton?.click();
    await settle(fixture);
    expect(fixture.componentInstance.vm.dialogOpen()).toBe(true);
    expect(fixture.componentInstance.vm.authStep()).toBe('login');

    fixture.componentInstance.vm.dialogOpen.set(false);
    fixture.detectChanges();
    const attendeesLink = fixture.nativeElement.querySelector('.detail-attendees') as HTMLAnchorElement;
    attendeesLink.click();
    await settle(fixture);

    expect(fixture.componentInstance.vm.dialogOpen()).toBe(true);
    expect(fixture.componentInstance.vm.authStep()).toBe('register-choice');
    expect(TestBed.inject(Router).url).toBe('/eventos/detalles/event-1');
  });

  it('shows the event initial and an OpenStreetMap link for the meeting point', async () => {
    currentUser.set({ id: 'user-1', name: 'Ana', email: 'ana@example.com', role: 'user' });
    const fixture = await renderApp();
    const start = new Date(Date.now() + 86400000).toISOString();
    const event = {
      _id: 'event-1',
      title: '  Encuentro en Madrid',
      description: 'Una tarde para conocernos.',
      type: 'event' as const,
      location: 'Madrid',
      meetingPoint: {
        name: 'Café Central',
        address: 'Plaza Mayor, Madrid',
        placeId: 'place-123',
        latitude: 40.415,
        longitude: -3.707
      },
      interests: ['Aperitivo'],
      ageRange: null,
      timeOfDay: 'afternoon' as const,
      startsAt: start,
      endsAt: new Date(Date.now() + 90000000).toISOString(),
      price: 0,
      capacity: 10,
      imageUrl: '',
      groupId: 'group-1',
      group: { _id: 'group-1', name: 'Planes de Madrid', description: '', city: 'Madrid' },
      status: 'published' as const
    };
    fixture.componentInstance.vm.interestGroups.set([event.group!]);
    fixture.componentInstance.vm.events.set([event]);
    fixture.componentInstance.vm.loading.set(false);
    fixture.detectChanges();

    expect((fixture.nativeElement.querySelector('.event-image-placeholder') as HTMLElement).textContent?.trim()).toBe('E');

    eventDetailsResponse = { ...event, isCreator: false, isEnrolled: false };
    await TestBed.inject(Router).navigateByUrl('/eventos/detalles/event-1');
    await settle(fixture);

    const meetingLink = fixture.nativeElement.querySelector('.detail-meeting-point') as HTMLAnchorElement;
    expect(meetingLink).not.toBeNull();
    expect(meetingLink.href).toContain('https://www.openstreetmap.org/');
    expect(meetingLink.href).toContain('mlat=40.415');
    expect(meetingLink.href).toContain('mlon=-3.707');
    expect(meetingLink.textContent).toContain('Café Central');
  });

  it('muestra los eventos destacados y los de los grupos del usuario en la pestaña sugeridos', async () => {
    const fixture = await renderApp();
    const vm = fixture.componentInstance.vm;
    currentUser.set({ id: 'user-1', name: 'Ana', email: 'ana@example.com', role: 'user' });
    const joinedGroup = { _id: 'group-1', name: 'Mi grupo', description: '', city: 'Madrid' };
    const featured = {
      ...eventDetailsResponse,
      _id: 'event-featured',
      title: 'Evento de prueba destacado',
      group: { _id: 'group-2', name: 'Otro grupo', description: '', city: 'Madrid' },
      featured: true,
    };
    const joined = {
      ...eventDetailsResponse,
      _id: 'event-joined',
      title: 'Evento de mi grupo',
      group: joinedGroup,
    };
    const other = {
      ...eventDetailsResponse,
      _id: 'event-other',
      title: 'Evento ajeno',
      group: { _id: 'group-3', name: 'Grupo ajeno', description: '', city: 'Madrid' },
    };
    vm.events.set([featured, joined, other]);
    vm.interestGroups.set([joinedGroup]);
    vm.loading.set(false);
    fixture.detectChanges();

    const tabs = Array.from(fixture.nativeElement.querySelectorAll('.event-view-tabs [role="tab"]')) as HTMLButtonElement[];
    const suggestedTab = tabs.find((tab) => tab.textContent?.includes('Eventos sugeridos'));
    expect(suggestedTab).toBeDefined();
    expect(suggestedTab!.textContent).toContain('2');
    suggestedTab!.click();
    await settle(fixture);

    expect(vm.eventListView()).toBe('suggested');
    const titles = Array.from(
      fixture.nativeElement.querySelectorAll('.event-card h3') as NodeListOf<HTMLElement>,
    ).map((title) => title.textContent);
    expect(titles).toContain('Evento de prueba destacado');
    expect(titles).toContain('Evento de mi grupo');
    expect(titles).not.toContain('Evento ajeno');
  });

  it('busca en cualquier campo y muestra resultados en vivo desde el drawer', async () => {
    const madrid = {
      ...eventDetailsResponse,
      _id: 'event-madrid',
      title: 'Plan en Madrid',
      location: 'Madrid',
    };
    const mostoles = {
      ...eventDetailsResponse,
      _id: 'event-mostoles',
      title: 'Plan en Móstoles',
      location: 'Móstoles',
    };
    publicEventsResponse = [madrid, mostoles];
    const fixture = await renderApp('/eventos/todos');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.event-card').length).toBe(2);

    const search = fixture.nativeElement.querySelector('.all-events-search input') as HTMLInputElement;
    search.value = 'mostoles';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.event-card').length).toBe(1);
    expect(fixture.nativeElement.querySelector('.all-events-live-count')).toBeNull();

    (fixture.nativeElement.querySelector('.all-events-search-clear') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.event-card').length).toBe(2);
    expect(fixture.nativeElement.querySelector('.all-events-live-count')).toBeNull();

    const filterButton = fixture.nativeElement.querySelector('.all-events-filter-button') as HTMLButtonElement;
    expect(filterButton.textContent?.trim()).toBe('');
    expect(filterButton.querySelector('.pi-filter')).not.toBeNull();
    filterButton.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.all-events-filter-dialog')).toBeNull();
    expect(fixture.nativeElement.querySelector('.all-events-filter-drawer')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.all-events-filter-drawer input[pInputText]')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.all-events-range input[type="range"]').length).toBe(4);

    const location = fixture.nativeElement.querySelector('.all-events-filter-drawer select') as HTMLSelectElement;
    location.value = 'Móstoles';
    location.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('.all-events-filter-drawer-actions .all-events-live-count')?.textContent,
    ).toContain('1 resultado');
    expect(fixture.nativeElement.querySelectorAll('.event-card').length).toBe(2);

    (fixture.nativeElement.querySelector('.all-events-filter-drawer-actions .sp-button') as HTMLButtonElement).click();
    await settle(fixture);
    expect(fixture.nativeElement.querySelectorAll('.event-card').length).toBe(1);
    expect(fixture.nativeElement.querySelector('.event-card h3')?.textContent).toContain('Plan en Móstoles');
  });

  it('ajusta los sliders de edad y precio del drawer', async () => {
    const joven = {
      ...eventDetailsResponse,
      _id: 'event-joven',
      title: 'Plan joven',
      ageRange: { min: 25, max: 35 },
      price: 10,
    };
    const adulto = {
      ...eventDetailsResponse,
      _id: 'event-adulto',
      title: 'Plan adulto',
      ageRange: { min: 50, max: 60 },
      price: 40,
    };
    publicEventsResponse = [joven, adulto];
    const fixture = await renderApp('/eventos/todos');
    fixture.detectChanges();
    const titles = () =>
      Array.from(
        fixture.nativeElement.querySelectorAll('.event-card h3') as NodeListOf<HTMLElement>,
      ).map((title) => title.textContent);

    (fixture.nativeElement.querySelector('.all-events-filter-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    const ageMin = fixture.nativeElement.querySelector('input[aria-label="Edad mínima"]') as HTMLInputElement;
    ageMin.value = '45';
    ageMin.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.all-events-filter-drawer-actions .sp-button') as HTMLButtonElement).click();
    await settle(fixture);
    expect(titles()).toEqual(['Plan adulto']);

    (fixture.nativeElement.querySelector('.all-events-filter-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    const priceMax = fixture.nativeElement.querySelector('input[aria-label="Precio máximo"]') as HTMLInputElement;
    priceMax.value = '20';
    priceMax.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.all-events-filter-drawer-actions .sp-button') as HTMLButtonElement).click();
    await settle(fixture);
    expect(titles()).toEqual([]);
  });

  it('opens the group detail view from a compact group card', async () => {
    const fixture = await renderApp();
    const app = fixture.componentInstance.vm;
    currentUser.set({ id: 'user-1', name: 'Ana', email: 'ana@example.com', role: 'user' });
    const group = {
      _id: 'group-1',
      name: 'Senderismo',
      description: 'Rutas para descubrir la sierra.',
      city: 'Madrid',
      ageRange: { min: 25, max: 45 },
      imageUrl: 'data:image/png;base64,aGVsbG8='
    };
    app.groups.set([group]);
    app.myGroups.set([group]);
    app.interestGroups.set([group]);
    app.allGroups.set([group]);
    groupDetailsResponse = {
      ...groupDetailsResponse,
      group,
      createdById: 'user-1',
    };
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('.group-card-main') as HTMLButtonElement).click();
    await settle(fixture);

    const detail = fixture.nativeElement.querySelector('.group-detail-card') as HTMLElement;
    expect(detail.textContent).toContain('Senderismo');
    expect(detail.textContent).toContain('Madrid');
    expect(fixture.nativeElement.querySelector('#group-about-panel')?.textContent).toContain(
      'Rutas para descubrir la sierra.'
    );
    expect(detail.querySelector('.group-detail-image')?.getAttribute('src')).toBe('data:image/png;base64,aGVsbG8=');
    expect(detail.textContent).toContain('Crear evento');
  });

  it('defaults to personal groups, supports suggested groups, and links to the catalog', async () => {
    const fixture = await renderApp();

    const app = fixture.componentInstance.vm;
    currentUser.set({
      id: 'user-1',
      name: 'Ana',
      email: 'ana@example.com',
      role: 'user',
      location: 'Madrid',
      birthDate: '1990-06-15',
      interests: ['Senderismo'],
    });
    const ownGroup = {
      _id: 'group-1',
      name: 'Mis rutas',
      description: 'Grupo propio.',
      city: 'Madrid'
    };
    const otherGroup = {
      _id: 'group-2',
      name: 'Grupo público',
      description: 'Grupo de otra persona.',
      city: 'Valencia',
      interests: ['Senderismo'],
    };
    app.groups.set([ownGroup]);
    app.myGroups.set([
      ownGroup,
      { ...ownGroup, _id: 'group-3', name: 'Rutas del norte' },
      { ...ownGroup, _id: 'group-4', name: 'Escapadas' }
    ]);
    app.interestGroups.set([ownGroup, { ...ownGroup, _id: 'group-3', name: 'Rutas del norte' }, { ...ownGroup, _id: 'group-4', name: 'Escapadas' }]);
    app.allGroups.set([...app.myGroups(), otherGroup]);
    fixture.detectChanges();

    const tabs = Array.from(fixture.nativeElement.querySelectorAll('.group-tabs [role="tab"]')) as HTMLButtonElement[];
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(['Grupos sugeridos 1', 'Mis grupos 3']);
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect((fixture.nativeElement.querySelector('.all-groups-link') as HTMLAnchorElement).getAttribute('href')).toBe('/grupos/todos');
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(3);
    expect(fixture.nativeElement.querySelector('.community-group-card')?.textContent).toContain('Mis rutas');

    tabs[0].click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(1);
    expect(fixture.nativeElement.querySelector('.community-group-card')?.textContent).toContain('Grupo público');

    tabs[1].click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(3);
    expect(fixture.nativeElement.querySelectorAll('.group-carousel-control').length).toBe(2);

    currentUser.set({
      id: 'user-1',
      name: 'Ana',
      email: 'ana@example.com',
      role: 'user',
      location: 'Madrid',
      interests: ['Senderismo'],
    });
    app.interestGroups.set([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(3);
    app.myGroups.set([]);
    fixture.detectChanges();
    const remainingTabs = Array.from(fixture.nativeElement.querySelectorAll('.group-tabs [role="tab"]')) as HTMLButtonElement[];
    expect(remainingTabs.map((tab) => tab.textContent?.trim())).toEqual(['Grupos sugeridos 4']);

    (fixture.nativeElement.querySelector('.all-groups-link') as HTMLAnchorElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.all-groups-page')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(4);
  });

  it('shows all public groups in the separate view when logged out', async () => {
    const fixture = await renderApp('/grupos/todos');

    fixture.componentInstance.vm.allGroups.set([{
      _id: 'group-2',
      name: 'Grupo público',
      description: 'Grupo de otra persona.',
      city: 'Valencia'
    }]);
    fixture.detectChanges();

    const tabs = Array.from(fixture.nativeElement.querySelectorAll('.group-tabs [role="tab"]')) as HTMLButtonElement[];
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([]);
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(1);
    expect(fixture.nativeElement.querySelector('.community-group-card')?.textContent).toContain('Grupo público');
    const joinButton = fixture.nativeElement.querySelector('.community-group-card p-button button') as HTMLButtonElement;
    expect(joinButton.textContent).toContain('Unirme al grupo');
    joinButton.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.vm.dialogOpen()).toBe(true);
    expect(fixture.componentInstance.vm.authMode()).toBe('login');
  });

  it('busca y filtra grupos con contador en vivo en el drawer del catálogo', async () => {
    const madrid = {
      _id: 'group-madrid',
      name: 'Rutas por Madrid',
      description: 'Senderismo cerca de la ciudad.',
      city: 'Madrid',
      interests: ['Senderismo'],
      plan: 'standard' as const,
      status: 'active' as const,
      ageRange: { min: 25, max: 45 },
    };
    const valencia = {
      _id: 'group-valencia',
      name: 'Grupo de Valencia',
      description: 'Caminatas por la costa.',
      city: 'Valencia',
      interests: ['Conciertos'],
      plan: 'pro' as const,
      status: 'active' as const,
      ageRange: { min: 30, max: 50 },
    };
    const fixture = await renderApp('/grupos/todos');
    fixture.componentInstance.vm.allGroups.set([madrid, valencia]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(2);

    const search = fixture.nativeElement.querySelector('.all-events-search input') as HTMLInputElement;
    search.value = 'valencia';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(1);
    expect(fixture.nativeElement.querySelector('.community-group-card h3')?.textContent).toContain(
      'Grupo de Valencia',
    );
    expect(fixture.nativeElement.querySelector('.all-events-live-count')).toBeNull();

    (fixture.nativeElement.querySelector('.all-events-search-clear') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(2);

    const filterButton = fixture.nativeElement.querySelector('.all-events-filter-button') as HTMLButtonElement;
    expect(filterButton.textContent?.trim()).toBe('');
    expect(filterButton.querySelector('.pi-filter')).not.toBeNull();
    filterButton.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.all-events-filter-dialog')).toBeNull();
    expect(fixture.nativeElement.querySelector('.all-events-filter-drawer')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.all-events-range input[type="range"]').length).toBe(2);

    const city = fixture.nativeElement.querySelector('.all-events-filter-drawer select') as HTMLSelectElement;
    city.value = 'Valencia';
    city.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('.all-events-filter-drawer-actions .all-events-live-count')?.textContent,
    ).toContain('1 resultado');
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(2);

    (fixture.nativeElement.querySelector('.all-events-filter-drawer-actions .sp-button') as HTMLButtonElement).click();
    await settle(fixture);
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(1);
    expect(fixture.nativeElement.querySelector('.community-group-card h3')?.textContent).toContain(
      'Grupo de Valencia',
    );
    expect(filterButton.textContent?.trim()).toBe('1');

    filterButton.click();
    fixture.detectChanges();
    const interest = (
      Array.from(fixture.nativeElement.querySelectorAll('.all-events-filter-chips button')) as HTMLButtonElement[]
    ).find((button) => button.textContent?.trim() === 'Senderismo');
    interest?.click();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('.all-events-filter-drawer-actions .all-events-live-count')?.textContent,
    ).toContain('0 resultados');
    (fixture.nativeElement.querySelector('.all-events-filter-drawer-actions .outline-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(2);
    expect(fixture.nativeElement.querySelector('.all-events-filter-drawer')).not.toBeNull();
  });

  it('uses the uppercase first letter as a group card image fallback', async () => {
    const fixture = await renderApp('/grupos/todos');
    fixture.componentInstance.vm.allGroups.set([{
      _id: 'group-3',
      name: '  conciertos locales',
      description: 'Música en directo.',
      city: ''
    }]);
    fixture.detectChanges();

    const placeholder = fixture.nativeElement.querySelector('.group-image-placeholder') as HTMLElement;
    expect(placeholder.textContent?.trim()).toBe('C');
  });

  it('lets an authenticated user join a group and adds it to their interests', async () => {
    const fixture = await renderApp();
    const app = fixture.componentInstance.vm;
    currentUser.set({ id: 'user-1', name: 'Ana', email: 'ana@example.com', role: 'user' });
    const group = {
      _id: 'group-2',
      name: 'Grupo público',
      description: 'Grupo de otra persona.',
      city: 'Valencia'
    };

    await app.joinGroup(group);

    expect(joinedGroupId).toBe('group-2');
    expect(app.interestGroups()).toEqual([group]);
    expect(app.groupJoinNotice()).toBe('Te has unido al grupo «Grupo público».');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.community-groups [role="status"]')?.textContent).toContain('Grupo público');
  });

  it('shows the login form with all the requested authentication options', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance.vm;

    app.openAuth('login');
    fixture.detectChanges();

    expect(app.authStep()).toBe('login');
    expect(app.dialogOpen()).toBe(true);
    expect(app.loginFormValid()).toBe(false);
    expect(app.loginFieldError('email')).toBe('');
    app.markLoginTouched('email');
    expect(app.loginFieldError('email')).toBe('Escribe tu correo electrónico.');

    app.setLoginField('email', 'ana@example.com');
    app.setLoginField('password', 'contraseña');
    expect(app.loginFormValid()).toBe(true);
  });

  it('shows the provider choice before the email registration form', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance.vm;

    app.openAuth('register');
    expect(app.authStep()).toBe('register-choice');

    app.goToRegisterForm();
    expect(app.authStep()).toBe('register-form');
    expect(app.registerFormValid()).toBe(false);
  });

  it('keeps registration disabled until every field is valid', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance.vm;

    app.openAuth('register');
    app.goToRegisterForm();
    app.setRegisterField('name', 'Ana');
    app.setRegisterField('email', 'ana@example.com');
    app.setRegisterField('password', 'contraseña-segura');
    app.setRegisterField('confirmPassword', 'contraseña-segura');
    app.setRegisterField('location', 'Madrid');
    expect(app.registerFormValid()).toBe(false);

    app.setAdultConfirmed(true);
    expect(app.registerFormValid()).toBe(false);

    app.setCaptchaToken('test-token');
    expect(app.registerFormValid()).toBe(true);

    app.setRegisterField('confirmPassword', 'otra-contraseña');
    expect(app.registerFormValid()).toBe(false);
  });

  it('logs in without a Turnstile token', async () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance.vm;

    app.openAuth('login');
    app.setLoginField('email', 'ana@example.com');
    app.setLoginField('password', 'contraseña');
    await app.submitAuth();

    expect(loginRequest).toEqual({
      email: 'ana@example.com',
      password: 'contraseña',
      rememberMe: false
    });
    expect(app.dialogOpen()).toBe(false);
  });

  it('sends the Turnstile token when requesting password instructions', async () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance.vm;

    app.openAuth('login');
    app.forgotPassword();
    app.forgotEmail.set('ana@example.com');
    await app.requestPasswordReset();
    expect(app.error()).toContain('Soy humano');
    expect(resetRequest).toBeNull();

    app.setCaptchaToken('turnstile-token');
    await app.requestPasswordReset();

    expect(resetRequest).toEqual({
      email: 'ana@example.com',
      captchaToken: 'turnstile-token'
    });
    expect(app.notice()).toContain('instrucciones');
  });

});
