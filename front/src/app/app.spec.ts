import { EventDetailView } from './shared/components/event-detail-view/event-detail-view';
import { WaitlistApi } from './shared/components/waitlist/waitlist.service';
import { UsersService } from './features/account/data-access/users.service';
import { LOCALE_ID, signal } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Subject, of } from 'rxjs';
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
import { PostsService } from './features/wall/data-access/posts.service';
import type { TripItem } from './features/trips/models/trip.model';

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
  let publicTripsResponse: TripItem[];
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
    publicTripsResponse = [];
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
      pendingReviews: () => of([]),
      adminEvents: () => of([]),
      myEvents: () => of({ created: [], enrolled: [] }),
      favoriteEvents: () => of([]),
      addFavoriteEvent: () => of(undefined),
      removeFavoriteEvent: () => of(undefined),
      eventDetails: () => of(eventDetailsResponse),
      eventReviews: () => of({ reviews: [], reviewCount: 0, averageRating: 0, canReview: true }),
      eventAttendees: () => of([]),
      eventTeam: () => of(null),
      invitationAccepted: new Subject<string>(),
      decideInvitation: vi.fn(() => of({ message: 'Respuesta guardada.' })),
      enroll: () => of({ message: 'ok', joinedGroup: false }),
      unenroll: () => of({ message: 'ok' }),
      create: () => of({}),
      update: () => of({}),
      remove: () => of(undefined)
    };

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        { provide: WaitlistApi, useValue: { request: () => of({ available: true, full: false }) } },
        { provide: LOCALE_ID, useValue: 'es-ES' },
        { provide: AuthService, useValue: auth },
        { provide: PostsService, useValue: { list: vi.fn(() => of({
          plan: { title: 'Encuentro', startsAt: '2020-01-01' }, items: [], next: null,
        })) } },
        { provide: UsersService, useValue: {
          followChanges: new Subject<void>(),
          follows: vi.fn(() => of([])),
          decideFollow: vi.fn(() => of({ ok: true })),
        } },
        { provide: EventsService, useValue: events },
        { provide: TripsService, useValue: {
          bookingFor: () => undefined,
          mine: { hasValue: () => true, value: () => [], isLoading: () => false, error: () => undefined },
          favoriteTrips: () => of([]),
          myTripCounts: () => of({ upcoming: 0, past: 0 }),
          changes: new Subject<void>(),
          receipts: vi.fn(() => of([])),
          receiptAction: vi.fn(() => of({})),
          listPublic: () => {
            tripsRequested = true;
            return of(publicTripsResponse);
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
          pendingNotificationCount: vi.fn(() => of({ total: 1 })),
          listReports: () => of([]),
          contactUser: vi.fn(() => of({})),
          checkPayment: vi.fn(() => of({ checked: true })),
          openPaymentChat: vi.fn(() => of({ id: 'chat-1' })),
          listPayments: vi.fn((kind: string) => of({
            total: 1, pages: 1, items: [{
              _id: 'p1', title: kind === 'trips' ? 'Viaje de prueba' : 'Evento de prueba',
              payer: 'Ana', checked: false, canContact: true, amount: 25, method: 'simulated_card', date: '2026-01-01',
            }],
          })),
          listBookings: vi.fn(() => of({ items: [{
            _id: 'booking-1', trip: { title: 'Viaje de prueba' }, status: 'pre_reserved',
            paymentMethod: 'form', personalData: { fullName: 'Ana' }, totalPrice: 90, adminPending: true,
          }], total: 1, pages: 1 })),
          bookingDetails: () => of({
            _id: 'booking-1', trip: { title: 'Viaje de prueba' }, status: 'pre_reserved',
            paymentMethod: 'form', personalData: { fullName: 'Ana', email: 'ana@example.test' },
            totalPrice: 90, adminPending: true, insurances: [],
          }),
          contactBooking: vi.fn(() => of({message: 'Enviado'})),
          updateBooking: vi.fn(() => of({})),
          listUsers: vi.fn(({ role }) => of({ items: [{ _id: '1', name: 'Usuario de prueba', role: 'user',
            email: 'usuario@example.test', superusuario: role === 'organizer' }], total: 1, pages: 1 })),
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

  it('muestra las tres secciones públicas en la cabecera', async () => {
    const fixture = await renderApp();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.brand')?.textContent).toContain('Plandeando');
    expect(compiled.querySelector('.brand-mark img')?.getAttribute('src')).toBe('logo-mark.svg');
    expect(compiled.querySelector('.footer-brand')?.textContent).toContain('Plandeando');
    expect(compiled.querySelector('.public-home-intro h1')?.textContent).toContain('Encuentra tu gente.');
    expect(compiled.querySelector('#nearby-events-title')?.textContent).toBe('Eventos cerca de ti');
    expect(compiled.querySelector('#featured-events-title')?.textContent).toBe('Eventos destacados');
    expect(compiled.querySelector('.public-home-intro p-button')?.textContent).toContain('Regístrate gratis');
    expect(Array.from(compiled.querySelectorAll('.main-nav a')).map((link) => link.textContent?.trim())).toEqual(['Eventos', 'Viajes', 'Plandeamigos', 'Buscar']);

    const tripsLink = Array.from(compiled.querySelectorAll('.main-nav a')).find((link) => link.textContent?.trim() === 'Viajes');
    tripsLink?.dispatchEvent(new MouseEvent('click'));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.vm.activeSection()).toBe('trips');
    expect(tripsRequested).toBe(true);
  });

  it('aplica filtros a los viajes de /viajes', async () => {
    const buildTrip = (
      _id: string,
      title: string,
      category: string,
      destination: string,
      insurances: TripItem['insurances'] = [],
    ): TripItem => ({
      _id,
      title,
      description: 'Un viaje para conocer el destino.',
      category,
      season: '',
      destination,
      startsAt: '2026-12-20T09:00:00Z',
      endsAt: '2026-12-22T18:00:00Z',
      days: 3,
      price: 120,
      capacity: 20,
      imageUrl: '',
      detailImageUrl: '',
      itinerary: [],
      moreInfo: { offers: '', includes: '', excludes: '' },
      hotel: {
        name: 'Hotel Central',
        description: '',
        imageUrl: '',
        location: destination,
        latitude: null,
        longitude: null,
        website: '',
      },
      insurances,
      ageRange: null,
      cancellationPolicy: '',
      bus: { enabled: false, stops: [] },
      coordinator: false,
      createdAt: '2026-11-01T09:00:00Z',
    });
    publicTripsResponse = [
      {
        ...buildTrip('trip-1', 'Costa del Sol', 'Playa', 'Málaga'),
        price: 119.95, days: 2, ageRange: { min: 25, max: 40 },
      },
      {
        ...buildTrip('trip-2', 'Sierra Nevada', 'Montaña', 'Granada', [
          { id: 'i1', name: 'Asistencia', price: 10, coverage: [] },
        ]),
        price: 289.5, days: 7, ageRange: { min: 38, max: 65 },
      },
    ];

    const fixture = await renderApp('/viajes');
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('app-trip-card')).toHaveLength(2);

    const filterButton = root.querySelector<HTMLButtonElement>('.all-events-filter-button');
    expect(filterButton?.getAttribute('aria-label')).toBe('Filtrar viajes');
    filterButton!.click();
    fixture.detectChanges();

    const drawer = root.querySelector<HTMLElement>('.all-events-filter-drawer');
    expect(drawer).not.toBeNull();
    const ranges = Array.from(drawer!.querySelectorAll<HTMLInputElement>('input[type="range"]'));
    expect(ranges.map(({ min, max }) => [min, max])).toEqual([
      ['25', '65'], ['25', '65'],
      ['119.95', '289.5'], ['119.95', '289.5'],
      ['2', '7'], ['2', '7'],
    ]);
    ranges[2].value = '150';
    ranges[2].dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(drawer!.querySelector('.all-events-live-count')?.textContent).toContain('1 resultado');
    ranges[2].value = ranges[2].min;
    ranges[2].dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const category = Array.from(drawer!.querySelectorAll<HTMLSelectElement>('select')).find((select) =>
      Array.from(select.options).some((option) => option.textContent?.trim() === 'Montaña'),
    )!;
    category.value = 'Montaña';
    category.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(drawer!.querySelector('.all-events-live-count')?.textContent).toContain('1 resultado');

    const insuranceSwitch = Array.from(drawer!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find(
      (input) => input.closest('label')?.textContent?.includes('Oferta de seguros'),
    )!;
    insuranceSwitch.checked = true;
    insuranceSwitch.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(drawer!.querySelector('.all-events-live-count')?.textContent).toContain('1 resultado');
    expect(root.querySelectorAll('app-trip-card')).toHaveLength(2);

    drawer!.querySelector<HTMLButtonElement>('.all-events-filter-drawer-actions .sp-button')!.click();
    await settle(fixture);
    expect(root.querySelectorAll('app-trip-card')).toHaveLength(1);
    expect(root.querySelector('app-trip-card h3')?.textContent).toContain('Sierra Nevada');
  });

  it('abre administración desde la raíz y permite volver a la vista pública', async () => {
    currentUser.set({ id: 'a', name: 'Ana', email: 'ana@example.test', role: 'admin' });
    const fixture = await renderApp('/');
    const router = TestBed.inject(Router);
    expect(router.url).toBe('/administracion');
    const sections = fixture.nativeElement.querySelectorAll('#member-nav > details');
    expect(sections[0].open).toBe(true);
    expect(sections[1].open).toBe(false);
    await router.navigateByUrl('/eventos');
    await settle(fixture);
    expect(router.url).toBe('/eventos');
  });

  it('muestra en Seguidos las cuatro listas privadas y permite decidir solicitudes', async () => {
    currentUser.set({ id: 'me', name: 'Ana', email: 'ana@example.test', role: 'user' });
    const users = TestBed.inject(UsersService);
    const data = { avatarUrl: '', createdAt: '2026-12-01T10:00:00Z' };
    vi.mocked(users.follows).mockReturnValue(of([
      { ...data, id: 'a', userId: '1', name: 'Leo', sent: true, status: 'pending' },
      { ...data, id: 'b', userId: '2', name: 'Eva', sent: true, status: 'accepted' },
      { ...data, id: 'c', userId: '3', name: 'Inés', sent: false, status: 'pending' },
      { ...data, id: 'd', userId: '4', name: 'Juan', sent: false, status: 'accepted' },
    ]));
    const fixture = await renderApp('/seguidos');
    const root = fixture.nativeElement as HTMLElement;
    const router = TestBed.inject(Router);
    expect(router.url).toBe('/seguidos/recibidas');
    const links = root.querySelectorAll<HTMLAnchorElement>('#member-nav details > a[href^="/seguidos/"]');
    expect(links.length).toBe(4);
    const names = ['Eva', 'Juan', 'Leo', 'Inés'];
    for (const [index, link] of Array.from(links).entries()) {
      await router.navigateByUrl(link.pathname);
      await settle(fixture);
      expect(link.classList.contains('active')).toBe(true);
      expect(root.querySelector('app-follows h2')?.textContent).toBe(link.textContent);
      expect(root.querySelector('app-follows .person strong')?.textContent).toBe(names[index]);
      if (link.pathname === '/seguidos/recibidas') {
        root.querySelector<HTMLButtonElement>('app-follows .actions button')!.click();
        await settle(fixture);
        expect(users.decideFollow).toHaveBeenCalledWith('c', 'accept');
      }
    }
  });

  it('destaca a los coorganizadores sin sumar las plazas pendientes al aforo', async () => {
    currentUser.set({ id: 'm', name: 'Ana', email: 'ana@example.test', role: 'user' });
    vi.spyOn(TestBed.inject(EventsService), 'eventAttendees').mockReturnValue(
      of([
        { id: 'a', name: 'Ana', status: 'active' as const },
        { id: 'b', name: 'Eva', status: 'active' as const, isCoorganizer: true },
        { id: 'c', name: 'Luis', status: 'unseated' as const, isCoorganizer: true },
      ]),
    );
    const fixture = await renderApp('/eventos/detalles/event-1/asistentes');
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('#attendees-active-tab span')?.textContent).toBe('2');
    expect(root.querySelector('.attendee-name')?.textContent).toContain('Eva');
    expect(root.querySelectorAll('.coorganizer')).toHaveLength(2);
    expect(root.textContent).toContain('Sin plaza confirmada');
  });

  it('muestra la confirmación de baja sin conceder anuncios ni invitaciones', async () => {
    currentUser.set({ id: 'm', name: 'Ana', email: 'ana@example.test', role: 'user' });
    const events = TestBed.inject(EventsService);
    vi.spyOn(events, 'eventTeam').mockReturnValue(
      of({ owner: false, attendees: true, announcements: false, checkedIn: ['b'] }),
    );
    vi.spyOn(events, 'eventAttendees').mockReturnValue(
      of([{ id: 'b', name: 'Eva', status: 'active' as const, isCoorganizer: true }]),
    );
    const fixture = await renderApp('/eventos/detalles/event-1/asistentes');
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.team textarea')).toBeNull();
    expect(root.querySelector('.team input[type=search]')).toBeNull();
    expect(root.textContent).toContain('Desmarcar asistencia');
    expect(root.querySelector('.organizer-attendee')?.textContent).toContain('Coorganizador');
    const buttons = root.querySelectorAll<HTMLButtonElement>('.attendee-actions button');
    buttons[1].click();
    fixture.detectChanges();
    expect(root.textContent).toContain('Confirmar baja');
  });

  it('pliega valoraciones y muro, y abre este último dentro de la ficha desde su enlace', async () => {
    currentUser.set({ id: 'm', name: 'Ana', email: 'ana@example.test', role: 'user' });
    eventDetailsResponse = {
      ...eventDetailsResponse, startsAt: '2020-01-01T10:00Z', endsAt: '2020-01-01T12:00Z',
      isEnrolled: true, checkedIn: true,
    };
    const path = '/eventos/detalles/event-1';
    const fixture = await renderApp(path);
    const root = fixture.nativeElement as HTMLElement;
    const panels = Array.from(root.querySelectorAll<HTMLDetailsElement>('details.event-panel'));
    expect(panels.map(panel => panel.id)).toEqual(['event-reviews', 'event-wall']);
    expect(panels.every(panel => !panel.open)).toBe(true);
    expect(panels[0].querySelector('summary')?.textContent).toContain('Puntúa el evento');
    expect(panels[1].querySelector('summary')?.textContent).toContain('Comparte fotos');
    expect(TestBed.inject(PostsService).list).not.toHaveBeenCalled();
    expect(root.textContent).not.toContain('Evento no encontrado');
    panels[0].querySelector('summary')!.click();
    expect(panels[0].open).toBe(true);
    expect(panels[1].open).toBe(false);
    await TestBed.inject(Router).navigateByUrl(path + '/muro');
    await settle(fixture);
    expect(root.querySelector<HTMLDetailsElement>('#event-wall')?.open).toBe(true);
    expect(root.querySelector<HTMLDetailsElement>('#event-reviews')?.open).toBe(false);
    expect(root.querySelector('app-event-detail-view')).not.toBeNull();
  });

  it('respeta el enlace directo a valoraciones sin dar acceso al muro a visitantes', async () => {
    const fixture = await renderApp('/eventos/detalles/event-1#event-reviews');
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector<HTMLDetailsElement>('#event-reviews')?.open).toBe(true);
    expect(root.querySelector('#event-wall')).toBeNull();
  });

  it('distingue ausencias confirmadas de inscripciones sin registrar', async () => {
    currentUser.set({ id: 'm', name: 'Ana', email: 'ana@example.test', role: 'user' });
    eventDetailsResponse = { ...eventDetailsResponse, endsAt: '2020-01-01T12:00Z' };
    const events = TestBed.inject(EventsService);
    vi.spyOn(events, 'eventTeam').mockReturnValue(
      of({ owner: false, attendees: true, announcements: false, checkedIn: ['a'], absent: ['b'] }),
    );
    vi.spyOn(events, 'eventAttendees').mockReturnValue(
      of(['a', 'b', 'c'].map(id => ({ id, name: 'Persona ' + id, status: 'active' as const }))),
    );
    const fixture = await renderApp('/eventos/detalles/event-1/asistentes');
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('1 de 3 inscritos');
    root.querySelector<HTMLButtonElement>('#attendees-absent-tab')!.click();
    fixture.detectChanges();
    expect(root.querySelectorAll('.attendee-name')).toHaveLength(1);
    expect(root.querySelector('.attendee-name')?.textContent).toContain('Persona b');
  });

  it('limita el panel de anuncios al permiso concedido y a la sesión actual', async () => {
    currentUser.set({ id: 'm', name: 'Ana', email: 'ana@example.test', role: 'user' });
    vi.spyOn(TestBed.inject(EventsService), 'eventTeam').mockReturnValue(
      of({ owner: false, attendees: false, announcements: true }),
    );
    const fixture = await renderApp('/eventos/detalles/event-1/asistentes');
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.team textarea')).toBeTruthy();
    expect(root.querySelector('.team select')).toBeNull();
    currentUser.set(null);
    fixture.detectChanges();
    expect(root.querySelector('.team')).toBeNull();
  });

  it('abre el perfil de cada organizador y pide sesión a visitantes', () => {
    const fixture = TestBed.createComponent(EventDetailView);
    fixture.componentRef.setInput('event', {
      ...eventDetailsResponse, createdBy: { _id: 'owner', name: 'Ana' },
      coorganizerProfiles: [{ _id: 'guest', name: 'Eva' }],
    });
    const selected = vi.fn();
    const login = vi.fn();
    fixture.componentInstance.organizerSelected.subscribe(selected);
    fixture.componentInstance.authenticationRequested.subscribe(login);
    fixture.detectChanges();
    const buttons = fixture.nativeElement.querySelectorAll('button.detail-organizer');
    expect(buttons[1].textContent).toContain('Coorganizador');
    buttons[0].click();
    buttons[1].click();
    expect(selected.mock.calls).toEqual([['owner'], ['guest']]);
    fixture.componentRef.setInput('authenticated', false);
    fixture.detectChanges();
    buttons[1].click();
    expect(login).toHaveBeenCalledOnce();
    expect(selected).toHaveBeenCalledTimes(2);
  });

  it('mantiene la invitación pendiente al abrirla y permite rechazarla', async () => {
    currentUser.set({ id: 'm', name: 'Ana', email: 'ana@example.test', role: 'user' });
    const fixture = await renderApp('/eventos');
    const app = fixture.componentInstance;
    const invitation = {
      id: 'inv-1', eventId: 'event-1', title: 'Evento de prueba', read: false,
      message: 'Invitación para coorganizar', coorganizerInvite: true,
    };
    app.notices.set([invitation]);
    app.openNotice(invitation);
    fixture.detectChanges();
    expect(app.unread()).toBe(1);
    expect(TestBed.inject(TripsService).receiptAction).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Aceptar invitación');
    await app.decideInvitation(invitation, false);
    expect(TestBed.inject(EventsService).decideInvitation).toHaveBeenCalledWith('event-1', 'inv-1', false);
    expect(app.unread()).toBe(0);
  });

  it('protege el acceso directo a Seguidos sin sesión', async () => {
    const fixture = await renderApp('/seguidos/enviadas');
    expect(fixture.nativeElement.textContent).toContain('Inicia sesión para consultar');
    expect(TestBed.inject(UsersService).follows).not.toHaveBeenCalled();
  });

  it.each([false, true])('muestra la pestaña de espera solo con solicitudes visibles (%s)', async (waiting) => {
    currentUser.set({ id: 'm', name: 'Ana', email: 'ana@example.test', role: 'user' });
    vi.spyOn(TestBed.inject(EventsService), 'eventAttendees').mockReturnValue(
      of([
        { id: 'm', name: 'Ana', status: 'active' as const },
        ...(waiting ? [{ id: 'b', name: 'Eva', status: 'waiting' as const }] : []),
      ]),
    );
    const fixture = await renderApp('/eventos/detalles/event-1/asistentes');
    const root = fixture.nativeElement as HTMLElement;
    const tab = root.querySelector<HTMLButtonElement>('#attendees-waiting-tab');
    expect(!!tab).toBe(waiting);
    expect(root.querySelector('#attendees-active-tab span')?.textContent).toBe('1');
    if (tab) {
      expect(tab.textContent).toContain('En lista de espera');
      tab.click();
      fixture.detectChanges();
      expect(root.querySelector('#attendees-waiting-panel .attendee-name')?.textContent).toContain('Eva');
    }
  });

  it('abre eventos desde la raíz sin sesión', async () => {
    await renderApp('/');
    expect(TestBed.inject(Router).url).toBe('/eventos');
  });

  it('solo ofrece la bienvenida automática mientras la cuenta la tiene pendiente', async () => {
    const account: AppUser = {
      id: 'existing', name: 'Demo', email: 'demo@example.test', role: 'user', welcomePending: true,
    };
    currentUser.set(account);
    const fixture = await renderApp('/eventos');
    expect(fixture.nativeElement.querySelector('app-welcome')).toBeTruthy();
    currentUser.set({ ...account, welcomePending: false });
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('app-welcome')).toBeNull();
  });

  it.each([false, true])('ofrece viajes y seguidores desde Eventos con sesión %s', async (member) => {
    if (member) {
      currentUser.set({ id: 'me', name: 'Ana', email: 'ana@example.test', role: 'user' });
    }
    const fixture = await renderApp('/eventos');
    const actions = fixture.nativeElement.querySelector(member ? '.hero-actions' : '.intro-links');
    expect(actions.querySelector('a[href="/viajes"]').textContent).toContain('Descubrir viajes');
    expect(actions.querySelector('a[href="/seguidos/recibidas/aceptadas"]').textContent).toContain(
      'Ver seguidores',
    );
  });

  it('agrupa por muro y mantiene el contador y la lectura individual', async () => {
    currentUser.set({ id: 'm', name: 'Ana', email: 'ana@example.test', role: 'user' });
    const trips = TestBed.inject(TripsService);
    const first = { id: 'p1', title: 'Muro', read: false, wallPost: true, eventId: 'uno', message: 'Publicación' };
    vi.mocked(trips.receipts).mockReturnValue(of([
      first, { ...first, id: 'p2' }, { ...first, id: 'p3', eventId: 'dos' },
      { ...first, id: 'p4', wallPost: false, announcement: true },
    ]));
    const fixture = await renderApp('/eventos');
    const app = fixture.componentInstance;
    app.reviewListOpen.set(true);
    await settle(fixture);
    expect(app.unread()).toBe(4);
    expect(app.noticeGroups()).toHaveLength(3);
    expect(fixture.nativeElement.querySelector('.notice-group summary').textContent).toContain('2 avisos');
    app.openNotice(first);
    expect(app.unread()).toBe(3);
    expect(app.noticeGroups()[0].items[0].id).toBe('p2');
  });

  it('muestra el modal de notificaciones más ancho con aviso, título y extracto separados', async () => {
    currentUser.set({ id: 'm', name: 'Ana', email: 'ana@example.test', role: 'user' });
    const trips = TestBed.inject(TripsService);
    vi.mocked(trips.receipts).mockReturnValue(of([
      { id: 'n1', title: 'Cena de viernes', read: false, message: 'Leo ha publicado una foto del grupo.' },
    ]));
    const fixture = await renderApp('/eventos');
    fixture.componentInstance.reviewListOpen.set(true);
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;

    expect(root.querySelector('.sp-dialog.notifications-dialog h2')?.textContent?.trim()).toBe('Notificaciones');
    expect(root.querySelector('.notifications-dialog .notices-section-title')?.textContent?.trim()).toBe('Avisos');
    const notice = root.querySelector<HTMLButtonElement>('.notifications-dialog .payment-notice')!;
    expect(notice.classList.contains('unread')).toBe(true);
    expect(notice.querySelector('.payment-notice-badge')?.textContent?.trim()).toBe('Nueva');
    expect(notice.querySelector('.payment-notice-title')?.textContent?.trim()).toBe('Cena de viernes');
    expect(notice.querySelector('.payment-notice-excerpt')?.textContent?.trim()).toBe('Leo ha publicado una foto del grupo.');
  });

  it.each(['event', 'trip'])('abre la notificación de muro de %s y marca su lectura', async (kind) => {
    currentUser.set({ id: 'm', name: 'Ana', email: 'ana@example.test', role: 'user' });
    const trips = TestBed.inject(TripsService);
    const notice = {
      id: 'post1', title: 'Muro · Excursión', read: false, wallPost: true,
      message: 'Leo ha publicado en el muro.',
      ...(kind === 'event' ? { eventId: 'plan' } : { tripId: 'plan' }),
    };
    vi.mocked(trips.receipts).mockReturnValue(of([notice]));
    const fixture = await renderApp('/eventos');
    const app = fixture.componentInstance;
    expect(app.unread()).toBe(1);
    app.openNotice(notice);
    await settle(fixture);
    expect(trips.receiptAction).toHaveBeenCalledWith('post1', 'read');
    expect(app.unread()).toBe(0);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
    buttons.find(button => button.textContent.trim() === 'Abrir muro')!.click();
    expect(navigate).toHaveBeenCalledWith(
      [kind === 'event' ? '/eventos/detalles' : '/viajes/detalles', 'plan', 'muro'],
      { queryParams: { aviso: 'post1' } },
    );
    expect(app.selected()).toBeNull();
  });

  it('mantiene la solicitud al cerrarla y permite aceptar o denegar desde la campana', async () => {
    currentUser.set({ id: 'member', name: 'Ana', email: 'ana@example.test', role: 'user' });
    const trips = TestBed.inject(TripsService);
    const users = TestBed.inject(UsersService);
    const notice = {
      id: 'f1', title: 'Solicitud de seguimiento', read: false,
      message: 'Leo solicita seguirte.', followRequest: true,
    };
    vi.mocked(trips.receipts).mockReturnValue(of([notice]));
    const fixture = await renderApp();
    const app = fixture.componentInstance;
    const root = fixture.nativeElement as HTMLElement;
    app.openNotice(notice);
    app.closeNotice();
    expect(app.unread()).toBe(1);
    expect(trips.receiptAction).not.toHaveBeenCalled();
    root.querySelector('.pi-bell')!.closest('button')!.click();
    await settle(fixture);
    root.querySelector<HTMLButtonElement>('.payment-notice')!.click();
    await settle(fixture);
    const buttons = Array.from(root.querySelectorAll('.receipt-actions button'));
    expect(buttons.map(b => b.textContent.trim())).toEqual(['Aceptar', 'Denegar']);
    vi.mocked(trips.receipts).mockReturnValue(of([]));
    (buttons[0] as HTMLButtonElement).click();
    await settle(fixture);
    expect(users.decideFollow).toHaveBeenCalledWith('f1', 'accept');
    expect(app.unread()).toBe(0);
  });

  it('abre el aviso de pago y exige confirmar la cancelación', async () => {
    currentUser.set({ id: 'member', name: 'Ana', email: 'ana@example.test', role: 'user' });
    const trips = TestBed.inject(TripsService);
    vi.mocked(trips.receipts).mockReturnValue(of([{
      id: 'r1', title: 'Lisboa', read: false,
      booking: { name: 'Ana', total: 90, insurances: [] },
    }]));
    const fixture = await renderApp();
    const root = fixture.nativeElement as HTMLElement;
    const click = async (label: string) => {
      Array.from(root.querySelectorAll('button')).find(b => b.textContent.trim() === label)!.click();
      await settle(fixture);
    };
    root.querySelector('.pi-bell')!.closest('button')!.click();
    await settle(fixture);
    root.querySelector<HTMLButtonElement>('.payment-notice')!.click();
    await settle(fixture);
    expect(trips.receiptAction).toHaveBeenCalledWith('r1', 'read');
    expect(root.textContent).toContain('La reserva está hecha correctamente y ya hemos recibido el pago');
    await click('Ver reserva');
    expect(root.textContent).toContain('Titular · Ana');
    await click('Cancelar reserva');
    expect(trips.receiptAction).not.toHaveBeenCalledWith('r1', 'cancel');
    await click('Confirmar cancelación');
    expect(trips.receiptAction).toHaveBeenCalledWith('r1', 'cancel');
    expect(root.textContent).toContain('Tu reserva se ha cancelado');
  });

  it('abre el evento de cada aviso y no vuelve a mostrar el aviso ya abierto', async () => {
    currentUser.set({ id: 'member', name: 'Ana', email: 'ana@example.test', role: 'user' });
    const trips = TestBed.inject(TripsService);
    vi.mocked(trips.receipts).mockReturnValue(of([
      { id: 'e1', title: 'Evento uno', read: false, eventId: 'event-1' },
      { id: 'e2', title: 'Evento dos', read: false, eventId: 'event-2' },
    ]));
    const fixture = await renderApp();
    const root = fixture.nativeElement as HTMLElement;
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    const openBell = async () => {
      root.querySelector('.pi-bell')!.closest('button')!.click();
      await settle(fixture);
    };
    const clickDialogButton = async (label: string) => {
      Array.from(root.querySelectorAll('button'))
        .find((button) => button.textContent!.trim() === label)!
        .click();
      await settle(fixture);
    };

    await openBell();
    expect(root.querySelectorAll('.payment-notice')).toHaveLength(2);
    root.querySelector<HTMLButtonElement>('.payment-notice')!.click();
    await settle(fixture);
    expect(Array.from(root.querySelectorAll('button')).some((button) => button.textContent!.trim() === 'Cerrar')).toBe(true);
    expect(trips.receiptAction).toHaveBeenCalledWith('e1', 'read');

    await clickDialogButton('Ver evento');
    expect(navigate).toHaveBeenCalledWith(['/eventos/detalles', 'event-1']);
    expect(fixture.componentInstance.selected()).toBeNull();

    await openBell();
    expect(root.querySelectorAll('.payment-notice')).toHaveLength(1);
    expect(root.querySelector('.payment-notice')!.textContent).toContain('Evento dos');
    root.querySelector<HTMLButtonElement>('.payment-notice')!.click();
    await settle(fixture);

    await clickDialogButton('Ver evento');
    expect(navigate).toHaveBeenCalledWith(['/eventos/detalles', 'event-2']);
  });

  it('muestra las valoraciones pendientes en la campana y oculta el cero', async () => {
    currentUser.set({ id: 'member', name: 'Ana', email: 'ana@example.test', role: 'user' });
    const fixture = await renderApp();
    const root = fixture.nativeElement as HTMLElement;
    const bell = root.querySelector('.pi-bell')!.closest('button')!;
    expect(bell.querySelector('.messages-badge')).toBeNull();
    fixture.componentInstance.pendingReviewEvents.set(Array(100).fill(eventDetailsResponse));
    fixture.detectChanges();
    expect(bell.querySelector('.messages-badge')?.textContent?.trim()).toBe('99+');
    expect(bell.getAttribute('aria-label')).toContain('100 pendientes');
    currentUser.set(null);
    await settle(fixture);
    expect(fixture.componentInstance.pendingReviewEvents()).toHaveLength(0);
    expect(TestBed.inject(AdminService).pendingNotificationCount).not.toHaveBeenCalled();
  });

  it('abre una reserva desde el aviso, combina filtros y permite contactar y confirmar', async () => {
    currentUser.set({ id: 'a', name: 'Admin', email: 'admin@example.test', role: 'admin' });
    const fixture = await renderApp('/administracion/notificaciones');
    const root = fixture.nativeElement as HTMLElement;
    const api = TestBed.inject(AdminService);
    const link = root.querySelector<HTMLAnchorElement>('a[aria-label="Ver reserva"]')!;
    expect(link.href).toContain('reservas?reserva=booking-1');
    const bell = root.querySelector('.pi-bell')!.closest('a')!;
    expect(bell.querySelector('.messages-badge')?.textContent?.trim()).toBe('1');
    vi.mocked(api.pendingNotificationCount).mockReturnValue(of({ total: 0 }));
    link.click();
    await settle(fixture);
    const click = async (label: string) => {
      const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('app-admin-bookings button'));
      buttons.find(button => button.textContent?.trim() === label)!.click();
      await settle(fixture);
    };
    await click('Correo');
    const textarea = root.querySelector('app-admin-bookings textarea') as HTMLTextAreaElement;
    textarea.value = 'Prueba';
    textarea.dispatchEvent(new Event('input'));
    await settle(fixture);
    await click('Enviar');
    expect(api.contactBooking).toHaveBeenCalledWith('booking-1', 'email', 'Prueba');
    const [status, method] = Array.from(root.querySelectorAll<HTMLSelectElement>('app-admin-bookings .filters select'));
    status.value = 'pre_reserved';
    method.value = 'form';
    method.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    expect(api.listBookings).toHaveBeenLastCalledWith({
      status: 'pre_reserved', paymentMethod: 'form', page: 1,
    });
    root.querySelector<HTMLButtonElement>('button[title="Gestionar reserva"]')!.click();
    await settle(fixture);
    await click('Confirmar pago recibido');
    await click('Confirmar reserva');
    expect(bell.querySelector('.messages-badge')).toBeNull();
    expect(api.updateBooking).toHaveBeenCalledWith(expect.objectContaining({ _id: 'booking-1' }), 'confirm');
  });

  it('sustituye Avatares por Pagos recibidos y abre ambos historiales', async () => {
    currentUser.set({ id: 'a', name: 'Admin', email: 'admin@example.test', role: 'admin' });
    const fixture = await renderApp('/administracion');
    const root = fixture.nativeElement as HTMLElement;
    const cards = () => Array.from(root.querySelectorAll<HTMLAnchorElement>('.admin-navigation-card'));
    expect(cards().some(card => card.textContent?.includes('Avatares'))).toBe(false);
    cards().find(card => card.textContent?.includes('Pagos recibidos'))!.click();
    await settle(fixture);
    expect(cards().map(card => card.pathname)).toEqual([
      '/administracion/pagos/viajes', '/administracion/pagos/eventos',
    ]);
    for (const [index, title] of ['Viaje de prueba', 'Evento de prueba'].entries()) {
      cards()[index].click();
      await settle(fixture);
      expect(root.querySelector('app-admin-payments tbody')?.textContent).toContain(title);
      const check = root.querySelector<HTMLButtonElement>('.check-payment button')!;
      check.click();
      await settle(fixture);
      expect(root.querySelector('.check-payment')).toBeNull();
      expect(root.querySelector('app-admin-payments tbody')?.textContent).toContain('Comprobado');
      expect(root.querySelector('.amount.checked')).toBeTruthy();
      const router = TestBed.inject(Router);
      const origin = router.url;
      const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
      root.querySelector<HTMLButtonElement>('button[title="Enviar mensaje"]')!.click();
      await settle(fixture);
      expect(navigate).toHaveBeenCalledWith(['/mensajes'], {
        queryParams: { conversacion: 'chat-1', origen: origin },
      });
      navigate.mockRestore();
      root.querySelector<HTMLAnchorElement>('app-admin-payments .admin-back-link')!.click();
      await settle(fixture);
    }
  });

  it('navigates through the admin event and trip areas', async () => {
    currentUser.set({
      id: 'admin-1',
      name: 'Administración',
      email: 'admin@test.local',
      role: 'admin',
    });
    const fixture = await renderApp('/administracion');
    const nav = fixture.nativeElement.querySelector('#member-nav') as HTMLElement;
    const alerts = fixture.nativeElement.querySelector('a[href="/administracion/notificaciones"].inbox-trigger');
    expect(alerts?.querySelector('.pi-bell')).toBeTruthy();
    const toggle = fixture.nativeElement.querySelector('.nav-toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    fixture.detectChanges();
    expect(nav.classList.contains('open')).toBe(true);
    expect(document.activeElement).toBe(nav.querySelector('.close-nav'));
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
    toggle.click();
    fixture.detectChanges();
    nav.querySelector<HTMLButtonElement>('.close-nav')!.click();
    fixture.detectChanges();
    expect(nav.classList.contains('open')).toBe(false);
    expect(document.activeElement).toBe(toggle);
    expect(fixture.nativeElement.querySelectorAll('.overview a strong')).toHaveLength(4);
    const rail = fixture.nativeElement.querySelector('.rail') as HTMLElement;
    expect(Array.from(rail.children, (item) =>
      item.matches('hr') ? 'divisor' : item.matches('.user-menu') ? 'usuario'
        : item.querySelector('.pi')?.classList.item(1),
    )).toEqual([
      'pi-bars', 'divisor', 'usuario', 'pi-comments', 'pi-bell', 'pi-cog',
      'divisor', 'pi-calendar', 'pi-communities', 'pi-agenda', 'divisor', 'pi-send', 'pi-ticket',
    ]);
    expect(rail.querySelector('a[href="/eventos"] .pi-calendar')).toBeTruthy();
    expect(rail.querySelector('a[href="/administracion/notificaciones"] .pi-bell')).toBeTruthy();
    rail.querySelector<HTMLButtonElement>('.user-menu-trigger')!.click();
    fixture.detectChanges();
    expect(rail.querySelector('.user-menu-panel a[href="/cuenta/perfil"]')).toBeTruthy();
    expect(nav.querySelector('a')?.textContent?.trim()).toBe('Administrador');
    expect(nav.querySelector('a[href="/administracion/usuarios/listado"]')).toBeTruthy();
    expect(nav.querySelector('a[href="/administracion/viajes/seguros/anadir"]')).toBeTruthy();
    expect(nav.querySelector('details details a[href="/cuenta/reservas"]')?.textContent).toContain('Mis reservas');
    expect(nav.querySelector('a[href="/organizador"]')).toBeNull();

    expect(fixture.nativeElement.querySelectorAll('.admin-navigation-card').length).toBe(5);
    expect(fixture.nativeElement.querySelector('.admin-navigation-card[href="/administracion/incidencias"]')).toBeTruthy();
    await TestBed.inject(Router).navigateByUrl('/administracion/eventos');
    await settle(fixture);
    expect(fixture.nativeElement.textContent).toContain('Gestionar eventos');
    expect(fixture.nativeElement.querySelectorAll('.admin-navigation-card').length).toBe(5);

    await TestBed.inject(Router).navigateByUrl('/administracion/eventos/lista');
    await settle(fixture);
    expect(fixture.nativeElement.querySelectorAll('.admin-event-tabs [role="tab"]').length).toBe(6);

    await TestBed.inject(Router).navigateByUrl('/administracion/viajes');
    await settle(fixture);
    expect(fixture.nativeElement.querySelectorAll('.admin-navigation-card').length).toBe(4);
    expect(fixture.nativeElement.textContent).toContain('Viajes');
    expect(fixture.nativeElement.textContent).toContain('Categorías');
    expect(fixture.nativeElement.textContent).toContain('Época del año');
    expect(fixture.nativeElement.textContent).toContain('Seguros');

    await TestBed.inject(Router).navigateByUrl('/administracion/usuarios/listado');
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('app-admin-users tbody')?.textContent)
      .toContain('usuario@example.test');
    const table = fixture.nativeElement.querySelector('app-admin-users table') as HTMLElement;
    expect(table.querySelector('a[href="mailto:usuario@example.test"] .pi-envelope')).toBeTruthy();
    const preview = table.querySelector('button[aria-expanded]') as HTMLButtonElement;
    expect(preview.querySelector('.pi-eye')).toBeTruthy();
    preview.click();
    fixture.detectChanges();
    expect(table.querySelector('.preview')).toBeTruthy();
    expect(preview.querySelector('.pi-eye-slash')).toBeTruthy();
    preview.click();
    fixture.detectChanges();
    expect(table.querySelector('.preview')).toBeNull();

    table.querySelector<HTMLButtonElement>('button[title="Enviar mensaje o notificación"]')!.click();
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('app-admin-users [role="dialog"]') as HTMLElement;
    dialog.querySelector('select')!.value = 'notification';
    const message = dialog.querySelector('textarea')!;
    message.value = 'Aviso de prueba';
    message.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    dialog.querySelector<HTMLButtonElement>('p-button button')!.click();
    await settle(fixture);
    expect(TestBed.inject(AdminService).contactUser).toHaveBeenCalledWith(
      expect.any(String), 'notification', 'Aviso de prueba',
    );

    const users = fixture.nativeElement.querySelector('app-admin-users') as HTMLElement;
    const [role, status] = Array.from(users.querySelectorAll('select'));
    role.value = 'organizer';
    role.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(users.querySelector('tbody')?.textContent).toContain('Organizador');
    status.value = 'active';
    status.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(TestBed.inject(AdminService).listUsers).toHaveBeenLastCalledWith({
      role: 'organizer', status: 'active', q: '', page: 1,
    });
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
    expect(fixture.nativeElement.querySelectorAll('.event-wizard-progress li')).toHaveLength(12);
    const stepIndicator = fixture.nativeElement.querySelector('.event-wizard-progress') as HTMLOListElement;
    expect(stepIndicator.querySelectorAll('li small').length).toBe(12);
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
    detail.querySelector<HTMLButtonElement>('.group-actions-trigger')!.click();
    fixture.detectChanges();
    expect(detail.textContent).toContain('Crear evento');
  });

  it('enlaza Plandeamigos desde el resumen y comparte el menú de cuenta y los avisos', async () => {
    currentUser.set({ id: 'm', name: 'Ana', email: 'ana@example.test', role: 'user' });
    const fixture = await renderApp('/eventos');
    const root = fixture.nativeElement as HTMLElement;
    fixture.componentInstance.vm.interestGroups.set([
      { _id: 'g1', name: 'Grupo de prueba', city: 'Madrid', description: 'Prueba' },
    ]);
    fixture.detectChanges();
    expect(root.querySelector('.plan-summary a[href="/cuenta/agenda"]')?.textContent).toContain('Mi agenda');
    expect(root.querySelector('.plan-summary a[href="/seguidos"]')?.textContent).toContain(
      'Plandeamigos',
    );
    const wall = root.querySelector('.main-nav a[href="/muro"]');
    expect(wall?.textContent?.trim()).toBe('Muro');
    expect(
      Array.from(root.querySelectorAll('.main-nav a')).map((link) => link.getAttribute('href')),
    ).toEqual([
      '/eventos',
      '/viajes',
      '/seguidos',
      '/cuenta/agenda',
      '/cuenta/reservas',
      '/muro',
      '/buscar',
    ]);
    expect(root.querySelector('#member-nav a[href="/muro"]')?.textContent?.trim()).toBe('Muro');
    for (const menu of ['.main-nav', '.rail', '#member-nav']) {
      const agenda = root.querySelector(menu + ' a[href="/cuenta/agenda"]');
      expect(agenda?.getAttribute('aria-label') ?? agenda?.textContent?.trim()).toBe('Mi agenda');
      const reservations = root.querySelector(menu + ' a[href="/cuenta/reservas"]');
      expect(reservations?.getAttribute('aria-label') ?? reservations?.textContent?.trim()).toBe('Mis reservas');
    }
    expect(root.querySelectorAll('.site-header .pi-bell')).toHaveLength(2);
    for (const selector of ['.rail', '.header-actions']) {
      root.querySelector<HTMLButtonElement>(selector + ' > .user-menu .user-menu-trigger')!.click();
      fixture.detectChanges();
      const groups = root.querySelector('.user-menu-panel a[href="/grupos/mios"]');
      expect(groups?.textContent).toContain('Mis grupos (1)');
      expect(groups?.querySelector('.pi-communities')).toBeTruthy();
      expect(root.querySelectorAll('.user-menu-panel')).toHaveLength(1);
      expect(root.querySelector(selector + ' > .user-menu .user-menu-panel')).toBeTruthy();
    }
    currentUser.set(null);
    fixture.detectChanges();
    expect(root.querySelector('.main-nav a[href="/cuenta/reservas"]')).toBeNull();
    expect(root.querySelector('.main-nav a[href="/muro"]')).toBeNull();
    expect(root.querySelector('.rail')).toBeNull();
    expect(root.querySelector('#member-nav')).toBeNull();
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

    const tabs = Array.from(fixture.nativeElement.querySelectorAll('.group-tabs button[aria-pressed]')) as HTMLButtonElement[];
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(['Grupos sugeridos 1', 'Mis grupos 3']);
    expect(tabs[1].getAttribute('aria-pressed')).toBe('true');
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
    const remainingTabs = Array.from(fixture.nativeElement.querySelectorAll('.group-tabs button[aria-pressed]')) as HTMLButtonElement[];
    expect(remainingTabs.map((tab) => tab.textContent?.trim())).toEqual(['Grupos sugeridos 4']);

    (fixture.nativeElement.querySelector('.all-groups-link') as HTMLAnchorElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.all-groups-page')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.community-group-card').length).toBe(4);
  });

  it('muestra únicamente las membresías en Mis grupos', async () => {
    currentUser.set({ id: 'm', name: 'Ana', email: 'ana@example.test', role: 'user' });
    const fixture = await renderApp('/grupos/mios');
    const vm = fixture.componentInstance.vm;
    const member = { _id: 'g1', name: 'Grupo personal', city: 'Madrid', description: 'Prueba' };
    vm.interestGroups.set([member]);
    vm.allGroups.set([member, { ...member, _id: 'g2', name: 'Otro grupo' }]);
    fixture.detectChanges();
    const cards = fixture.nativeElement.querySelectorAll('.community-group-card');
    expect(cards).toHaveLength(1);
    expect(cards[0].textContent).toContain('Grupo personal');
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

    const tabs = Array.from(fixture.nativeElement.querySelectorAll('.group-tabs button[aria-pressed]')) as HTMLButtonElement[];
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
    expect(app.registerFormValid()).toBe(false);
    const checks = () => {
      fixture.detectChanges();
      return fixture.nativeElement.querySelectorAll('#register-password-checks .met').length;
    };
    app.setRegisterField('confirmPassword', '');
    expect(checks()).toBe(1);
    app.setRegisterField('password', 'Ábcdefgh');
    expect(checks()).toBe(2);
    app.setRegisterField('password', 'Ábcdefg1');
    expect(checks()).toBe(3);
    app.setRegisterField('confirmPassword', 'Ábcdefg1');
    expect(checks()).toBe(4);
    expect(app.registerFormValid()).toBe(true);

    app.setRegisterField('confirmPassword', 'otra-contraseña');
    expect(checks()).toBe(3);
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
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const resend = root.querySelector<HTMLButtonElement>('.resend')!;
    expect(resend.textContent.trim()).toBe('Enviar de nuevo');
    expect(resend.disabled).toBe(true);
    app.setCaptchaToken('nuevo-token');
    fixture.detectChanges();
    resend.click();
    await fixture.whenStable();
    expect(resetRequest).toEqual({ email: 'ana@example.com', captchaToken: 'nuevo-token' });
    expect(app.captchaToken()).toBe('');
    app.setForgotEmail('otro@example.com');
    fixture.detectChanges();
    expect(root.querySelector('.resend')).toBeNull();
    expect(app.notice()).toBe('');
  });

});
