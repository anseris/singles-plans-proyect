import { passwordChecks } from '../auth/password-checks';
﻿import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { sanitizeRichText } from '../../shared/utils/rich-text';
import { AuthService } from '../auth/auth.service';
import { enrollInEvent } from '../../features/events/application/enroll-in-event';
import { EventsService } from '../../features/events/data-access/events.service';
import { GroupsService } from '../../features/groups/data-access/groups.service';
import { TripsService } from '../../features/trips/data-access/trips.service';
import type { TripItem } from '../../features/trips/models/trip.model';
import type {
  AttendanceOptions,
  EnrollmentAnswer,
  EventCreateInput,
  EventItem,
  EventMeetingPoint,
  EventStatus,
  EventTimeOfDay,
} from '../../features/events/models/event.model';
import { suggestEvents } from '../../features/events/utils/suggest-events';
import { suggestGroups } from '../../features/groups/utils/suggest-groups';
import type {
  CreateGroupInput,
  GroupItem,
  InterestItem,
  PlanSettings,
} from '../../features/groups/models/group.model';

export type AuthStep = 'login' | 'register-choice' | 'register-form' | 'forgot-password';
export type EventListView = 'groups' | 'suggested' | 'published' | 'pending' | 'joined' | 'attended' | 'waiting' | 'saved';

interface LoginFormState {
  email: string;
  password: string;
  rememberMe: boolean;
}

interface RegisterFormState {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
  location: string;
  adult: boolean;
}

function emptyLoginForm(): LoginFormState {
  return { email: '', password: '', rememberMe: false };
}

function emptyRegisterForm(): RegisterFormState {
  return { name: '', email: '', password: '', confirmPassword: '', location: '', adult: false };
}

function isUpcomingPublished(event: EventItem): boolean {
  return ['published', 'cancelled'].includes(event.status) && new Date(event.startsAt).getTime() >= Date.now();
}

interface UserEventData {
  myGroups: GroupItem[];
  interestGroups: GroupItem[];
  adminGroups: GroupItem[];
  created: EventItem[];
  enrolled: EventItem[];
  favoriteEvents: EventItem[];
}

@Injectable({ providedIn: 'root' })
export class SinglesPlansFacade {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly eventsApi = inject(EventsService);
  private readonly groupsApi = inject(GroupsService);
  private readonly tripsApi = inject(TripsService);
  private sessionPromise: Promise<void> | null = null;
  private initializationPromise: Promise<void> | null = null;
  private loadEventsGeneration = 0;
  private adminViewRequested = false;
  private organizerViewRequested = false;

  readonly initialized = signal(false);
  readonly events = signal<EventItem[]>([]);
  readonly trips = signal<TripItem[]>([]);
  readonly myEvents = signal<EventItem[]>([]);
  readonly savedEvents = signal<EventItem[]>([]);
  readonly savingFavoriteEventId = signal<string | null>(null);
  readonly eventListView = signal<EventListView>('groups');
  readonly joinedGroupEvents = computed(() => {
    const myGroupIds = this.userGroupIds();
    return this.events().filter((event) =>
      myGroupIds.has(event.group?._id ?? event.groupId ?? ''),
    );
  });
  readonly suggestedEvents = computed(() => {
    const matched = suggestEvents(this.events(), this.user());
    const myGroupIds = this.userGroupIds();
    const alwaysIncluded = this.events().filter(
      (event) =>
        event.featured === true || myGroupIds.has(event.group?._id ?? event.groupId ?? ''),
    );
    const unique = new Map<string, EventItem>();
    for (const event of [...matched, ...alwaysIncluded]) unique.set(event._id, event);
    return [...unique.values()];
  });
  readonly myPublishedEvents = computed(() =>
    this.myEvents().filter((event) => ['published', 'cancelled'].includes(event.status)),
  );
  readonly myPendingEvents = computed(() =>
    this.myEvents().filter((event) => event.status === 'pending'),
  );
  readonly waitingEvents = computed(() => this.events().filter((event) => event.isWaitlisted));
  readonly myEnrolledEvents = computed(() => this.enrolledEvents().filter(isUpcomingPublished));
  readonly attendedEvents = computed(() => {
    const now = Date.now();
    return this.enrolledEvents()
      .filter((event) => {
        const endsAt = new Date(event.endsAt).getTime();
        return event.status === 'published' && event.checkedIn && endsAt <= now;
      })
      .sort((a, b) => new Date(b.endsAt).getTime() - new Date(a.endsAt).getTime());
  });
  readonly visibleEvents = computed(() => {
    if (this.activeSection() !== 'events' || (this.isAdmin && this.adminView())) {
      return this.events();
    }
    switch (this.eventListView()) {
      case 'suggested':
        return this.suggestedEvents();
      case 'published':
        return this.myPublishedEvents();
      case 'pending':
        return this.myPendingEvents();
      case 'joined':
        return this.myEnrolledEvents();
      case 'attended':
        return this.attendedEvents();
      case 'waiting':
        return this.waitingEvents();
      case 'saved':
        return this.savedEvents();
      default:
        return this.joinedGroupEvents();
    }
  });
  readonly groups = signal<GroupItem[]>([]);
  readonly myGroups = signal<GroupItem[]>([]);
  readonly allGroups = signal<GroupItem[]>([]);
  readonly interestGroups = signal<GroupItem[]>([]);
  readonly suggestedGroups = computed(() =>
    suggestGroups(this.allGroups(), this.user(), this.interestGroups(), this.myGroups()),
  );
  readonly enrolledEvents = signal<EventItem[]>([]);
  readonly groupsNeedRefresh = signal(false);
  readonly availableGroupInterests = signal<InterestItem[]>([]);
  readonly planSettings = signal<PlanSettings>({
    standardPrice: 2,
    standardFreeEvents: 3,
    proMonthlyPrice: 15,
    proSemiannualMonthlyPrice: 12,
    proAnnualMonthlyPrice: 10,
  });
  readonly user = this.auth.user;
  readonly loading = signal(true);
  readonly error = signal('');
  readonly notice = signal('');
  readonly info = signal('');
  readonly groupJoinNotice = signal('');
  readonly unenrollingEventId = signal<string | null>(null);
  readonly dialogOpen = signal(false);
  readonly createOpen = signal(false);
  readonly groupOpen = signal(false);
  readonly selectedGroup = signal<GroupItem | null>(null);
  readonly editingId = signal<string | null>(null);
  readonly editingEventStatus = signal<EventStatus | null>(null);
  readonly duplicatingEvent = signal(false);
  readonly authMode = signal<'login' | 'register'>('login');
  readonly authStep = signal<AuthStep>('login');
  readonly loginForm = signal<LoginFormState>(emptyLoginForm());
  readonly registerForm = signal<RegisterFormState>(emptyRegisterForm());
  readonly captchaToken = signal('');
  readonly authSubmitting = signal(false);
  readonly forgotEmail = signal('');
  readonly resetRequested = signal(false);
  readonly loginTouched = signal<{ email: boolean; password: boolean }>({ email: false, password: false });
  readonly registerTouched = signal<Record<keyof RegisterFormState, boolean>>({
    name: false,
    email: false,
    password: false,
    confirmPassword: false,
    location: false,
    adult: false,
  });
  readonly isValidEmail = (value: string): boolean =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
  readonly loginFormValid = computed(() => {
    const form = this.loginForm();
    return this.isValidEmail(form.email) && form.password.trim().length > 0;
  });
  readonly registerPasswordChecks = computed(() => {
    const { password, confirmPassword } = this.registerForm();
    return passwordChecks(password, confirmPassword);
  });

  readonly registerFormValid = computed(() => {
    const form = this.registerForm();
    return (
      form.name.trim().length >= 2 &&
      this.isValidEmail(form.email) &&
      this.registerPasswordChecks().every(check => check.met) &&
      form.location.trim().length >= 2 &&
      form.adult &&
      !!this.captchaToken()
    );
  });
  readonly adminView = signal(false);
  readonly organizerView = signal(false);
  readonly activeSection = signal<'events' | 'trips'>('events');
  readonly searchTerm = signal('');
  readonly filteredTrips = computed(() => {
    const query = this.searchTerm().trim().toLocaleLowerCase('es');
    return this.trips().filter((trip) => {
      const searchableText =
        `${trip.title} ${trip.description} ${trip.destination}`.toLocaleLowerCase('es');
      return !query || searchableText.includes(query);
    });
  });
  readonly pendingCount = computed(
    () => this.events().filter((event) => event.status === 'pending').length,
  );
  readonly publishedCount = computed(
    () => this.events().filter((event) => event.status === 'published').length,
  );
  readonly filteredEvents = computed(() => {
    const query = this.searchTerm().trim().toLocaleLowerCase('es');
    return this.visibleEvents().filter((event) => {
      const searchableText =
        `${event.title} ${event.description} ${event.location} ${event.meetingPoint?.name ?? ''}`.toLocaleLowerCase(
          'es',
        );
      return !query || searchableText.includes(query);
    });
  });

  newEvent: EventCreateInput = this.emptyEvent();
  get configuringNewEvent(): boolean {
    return !this.editingId() || this.editingEventStatus() === 'draft';
  }

  get eventStepLabels() {
    return [
    'Nombre',
    'Zona o ciudad',
    'Punto de encuentro',
    'Imagen',
    'Intereses',
    'Rango de edad',
    'Empieza / Termina',
    'Plazas y precio',
    'Descripción',
    ...(this.configuringNewEvent ? ['Chat del evento', 'Coorganizadores'] : []),
    'Vista previa',
    ];
  }
  readonly eventStep = signal(1);
  readonly newEventInterestOptions = signal<string[]>([]);
  readonly eventAnyAge = signal(false);
  eventMinimumAge = 18;
  eventMaximumAge = 100;
  readonly eventIsFree = signal(false);
  private eventPriceBeforeFree = 0;
  readonly groupStepLabels = [
    'Nombre',
    'Zona o ciudad',
    'Imagen',
    'Intereses',
    'Descripción',
    'Plan',
    'Vista previa',
  ] as const;
  readonly groupStep = signal(1);
  readonly newGroupInterestOptions = signal<string[]>([]);
  newGroup: CreateGroupInput = this.emptyGroup();
  newInterestName = '';

  ensureSession(): Promise<void> {
    if (!this.sessionPromise) {
      this.sessionPromise = this.auth
        .restoreSession()
        .catch((error: unknown) => this.error.set(this.errorMessage(error)))
        .then(() => undefined);
    }
    return this.sessionPromise;
  }

  initialize(): Promise<void> {
    if (!this.initializationPromise) {
      this.initializationPromise = (async () => {
        await this.ensureSession();
        if (this.adminViewRequested && this.isAdmin) this.adminView.set(true);
        if (this.organizerViewRequested && this.isSuperusuario) {
          this.organizerView.set(true);
          this.eventListView.set('groups');
        }
        await Promise.all([this.loadPlanSettings(), this.loadEvents()]);
        this.initialized.set(true);
      })();
    }
    return this.initializationPromise;
  }

  requestAdminView(): void {
    this.adminViewRequested = true;
    this.organizerViewRequested = false;
  }

  requestOrganizerView(): void {
    this.organizerViewRequested = true;
    this.adminViewRequested = false;
  }

  async enterAdminView(): Promise<boolean> {
    this.requestAdminView();
    await this.initialize();
    if (!this.isAdmin) {
      this.adminView.set(false);
      this.organizerView.set(false);
      this.adminViewRequested = false;
      return false;
    }
    this.organizerViewRequested = false;
    this.organizerView.set(false);
    const wasAdminView = this.adminView();
    this.adminView.set(true);
    if (!wasAdminView) await this.loadEvents();
    return true;
  }

  async enterOrganizerView(): Promise<boolean> {
    this.requestOrganizerView();
    await this.initialize();
    if (!this.isSuperusuario) {
      this.organizerViewRequested = false;
      this.organizerView.set(false);
      return false;
    }
    const wasOrganizerView = this.organizerView();
    this.adminViewRequested = false;
    this.adminView.set(false);
    this.organizerView.set(true);
    this.eventListView.set('groups');
    this.selectedGroup.set(null);
    if (!wasOrganizerView) await this.loadEvents();
    return true;
  }

  addEventInterest(name: string): boolean {
    const normalizedName = name.trim();
    if (!normalizedName || normalizedName.length > 40) return false;
    const existing = [
      ...this.availableGroupInterests().map((item) => item.name),
      ...this.newEventInterestOptions(),
    ].find((item) => item.toLocaleLowerCase('es') === normalizedName.toLocaleLowerCase('es'));
    const interestName = existing ?? normalizedName;
    if (!existing) this.newEventInterestOptions.update((items) => [...items, interestName]);
    if (!this.newEvent.interests.includes(interestName)) this.toggleEventInterest(interestName);
    return true;
  }

  private resetEventOptions(): void {
    this.eventStep.set(1);
    this.newEventInterestOptions.set([]);
    this.eventAnyAge.set(false);
    this.eventMinimumAge = 18;
    this.eventMaximumAge = 100;
    this.eventIsFree.set(false);
    this.eventPriceBeforeFree = 0;
  }

  get isAdmin(): boolean {
    return this.user()?.role === 'admin';
  }

  get isSuperusuario(): boolean {
    return this.user()?.superusuario === true;
  }

  async loadPlanSettings(): Promise<void> {
    try {
      const settings = await firstValueFrom(this.groupsApi.planSettings());
      this.planSettings.set({
        standardPrice: Number.isFinite(settings.standardPrice) ? settings.standardPrice : 2,
        standardFreeEvents: Number.isInteger(settings.standardFreeEvents)
          ? settings.standardFreeEvents
          : 3,
        proMonthlyPrice: Number.isFinite(settings.proMonthlyPrice) ? settings.proMonthlyPrice : 15,
        proSemiannualMonthlyPrice: Number.isFinite(settings.proSemiannualMonthlyPrice)
          ? settings.proSemiannualMonthlyPrice
          : 12,
        proAnnualMonthlyPrice: Number.isFinite(settings.proAnnualMonthlyPrice)
          ? settings.proAnnualMonthlyPrice
          : 10,
      });
    } catch {
      // Los valores predeterminados se mantienen si el API no está disponible.
    }
  }

  async updatePlanSettings(settings: PlanSettings): Promise<void> {
    this.error.set('');
    try {
      this.planSettings.set(await firstValueFrom(this.groupsApi.updatePlanSettings(settings)));
      this.notice.set('Condiciones de los planes actualizadas.');
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  get canCreateEventInSelectedGroup(): boolean {
    const groupId = this.selectedGroup()?._id;
    return !!groupId && (this.isAdmin || this.myGroups().some((group) => group._id === groupId));
  }

  openAuth(mode: 'login' | 'register'): void {
    this.authMode.set(mode);
    this.authStep.set(mode === 'login' ? 'login' : 'register-choice');
    this.loginForm.set(emptyLoginForm());
    this.registerForm.set(emptyRegisterForm());
    this.loginTouched.set({ email: false, password: false });
    this.registerTouched.set({
      name: false,
      email: false,
      password: false,
      confirmPassword: false,
      location: false,
      adult: false,
    });
    this.captchaToken.set('');
    this.setForgotEmail('');
    this.error.set('');
    this.notice.set('');
    this.info.set('');
    this.dialogOpen.set(true);
  }

  goToRegisterForm(): void {
    this.authStep.set('register-form');
    this.captchaToken.set('');
    this.error.set('');
    this.notice.set('');
    this.info.set('');
  }

  setCaptchaToken(token: string): void {
    this.captchaToken.set(token);
    if (token) this.error.set('');
  }

  setLoginField(field: 'email' | 'password', value: string): void {
    this.loginForm.update((form) => ({ ...form, [field]: value }));
  }

  setRememberMe(value: boolean): void {
    this.loginForm.update((form) => ({ ...form, rememberMe: value }));
  }

  setRegisterField(
    field: 'name' | 'email' | 'password' | 'confirmPassword' | 'location',
    value: string,
  ): void {
    this.registerForm.update((form) => ({ ...form, [field]: value }));
  }

  setAdultConfirmed(value: boolean): void {
    this.registerForm.update((form) => ({ ...form, adult: value }));
    this.registerTouched.update((touched) => ({ ...touched, adult: true }));
  }

  markLoginTouched(field: 'email' | 'password'): void {
    this.loginTouched.update((touched) => ({ ...touched, [field]: true }));
  }

  markRegisterTouched(field: keyof RegisterFormState): void {
    this.registerTouched.update((touched) => ({ ...touched, [field]: true }));
  }

  loginFieldError(field: 'email' | 'password'): string {
    if (!this.loginTouched()[field]) return '';
    const value = this.loginForm()[field].trim();
    if (!value) return field === 'email' ? 'Escribe tu correo electrónico.' : 'Escribe tu contraseña.';
    return field === 'email' && !this.isValidEmail(value)
      ? 'Introduce un correo electrónico válido.'
      : '';
  }

  registerFieldError(field: keyof RegisterFormState): string {
    if (!this.registerTouched()[field]) return '';
    const form = this.registerForm();
    if (field === 'adult') return form.adult ? '' : 'Debes tener 18 años o más para registrarte.';
    const value = form[field] as string;
    if (field === 'name') {
      if (!value.trim()) return 'Escribe tu nombre.';
      return value.trim().length < 2 ? 'El nombre debe tener al menos 2 caracteres.' : '';
    }
    if (field === 'email') {
      if (!value.trim()) return 'Escribe tu correo electrónico.';
      return this.isValidEmail(value) ? '' : 'Introduce un correo electrónico válido.';
    }
    if (field === 'password') {
      if (!value) return 'Crea una contraseña.';
      return this.registerPasswordChecks().slice(0, 3).every(check => check.met)
        ? '' : 'Completa los requisitos de la contraseña.';
    }
    if (field === 'confirmPassword') {
      if (!value) return 'Repite la contraseña.';
      return value === form.password ? '' : 'Las contraseñas no coinciden.';
    }
    if (!value.trim()) return 'Indica tu ubicación.';
    return value.trim().length < 2 ? 'Indica una ubicación válida.' : '';
  }

  socialLogin(provider: 'google' | 'apple' | 'facebook'): void {
    this.error.set('');
    this.info.set('');
    window.location.assign(this.auth.oauthUrl(provider));
  }

  setForgotEmail(email: string): void {
    this.forgotEmail.set(email);
    this.resetRequested.set(false);
    this.notice.set('');
    this.error.set('');
  }

  forgotPassword(): void {
    this.authStep.set('forgot-password');
    this.setForgotEmail('');
    this.captchaToken.set('');
    this.error.set('');
    this.notice.set('');
    this.info.set('');
  }

  getHelp(): void {
    this.error.set('');
    this.info.set('¿Necesitas ayuda? Escríbenos a hola@singlesplans.com y te ayudaremos a entrar.');
  }

  async requestPasswordReset(): Promise<void> {
    if (this.authSubmitting()) return;
    this.error.set('');
    this.info.set('');
    if (!this.isValidEmail(this.forgotEmail())) {
      this.error.set('Introduce un correo electrónico válido.');
      return;
    }
    if (!this.captchaToken()) {
      this.error.set('Marca la casilla «Soy humano» para continuar.');
      return;
    }
    this.authSubmitting.set(true);
    try {
      this.notice.set('');
      const response = await this.auth.requestPasswordReset(
        this.forgotEmail().trim().toLowerCase(),
        this.captchaToken(),
      );
      this.resetRequested.set(true);
      this.notice.set(response.message);
      this.captchaToken.set('');
    } catch (error) {
      this.error.set(this.errorMessage(error));
      this.captchaToken.set('');
    } finally {
      this.authSubmitting.set(false);
    }
  }

  async submitAuth(): Promise<void> {
    if (this.authSubmitting()) return;
    this.error.set('');
    this.info.set('');
    this.authSubmitting.set(true);
    try {
      if (this.authStep() === 'register-form') {
        const captchaToken = this.captchaToken();
        if (!captchaToken) {
          this.error.set('Marca la casilla «Soy humano» para continuar.');
          return;
        }
        if (!this.registerFormValid()) {
          this.registerTouched.set({
            name: true,
            email: true,
            password: true,
            confirmPassword: true,
            location: true,
            adult: true,
          });
          this.error.set('Revisa los datos del formulario antes de continuar.');
          return;
        }
        const form = this.registerForm();
        await this.auth.register({
          name: form.name.trim(),
          email: form.email.trim().toLowerCase(),
          password: form.password,
          location: form.location.trim(),
          adultConfirmed: form.adult,
          captchaToken,
        });
      } else {
        if (!this.loginFormValid()) {
          this.loginTouched.set({ email: true, password: true });
          this.error.set('Introduce un correo y una contraseña válidos.');
          return;
        }
        const form = this.loginForm();
        await this.auth.login(
          form.email.trim().toLowerCase(),
          form.password,
          form.rememberMe,
        );
      }
      this.adminViewRequested = false;
      this.organizerViewRequested = false;
      this.adminView.set(false);
      this.organizerView.set(false);
      this.eventListView.set('groups');
      this.dialogOpen.set(false);
      this.notice.set(`¡Hola, ${this.user()?.name}!`);
      await this.loadEvents();
      if (this.isAdmin) void this.router.navigate(['/administracion']);
      else if (this.isSuperusuario) void this.router.navigate(['/organizador']);
    } catch (error) {
      this.error.set(this.errorMessage(error));
      this.captchaToken.set('');
    } finally {
      this.authSubmitting.set(false);
    }
  }

  async logout(): Promise<void> {
    this.auth.logout();
    this.savedEvents.set([]);
    this.adminViewRequested = false;
    this.organizerViewRequested = false;
    this.adminView.set(false);
    this.organizerView.set(false);
    this.eventListView.set('groups');
    this.groupJoinNotice.set('');
    this.notice.set('Has cerrado sesión.');
    await this.loadEvents();
  }

  async loadEvents(): Promise<void> {
    const generation = ++this.loadEventsGeneration;
    this.loading.set(true);
    this.error.set('');
    try {
      const admin = this.isAdmin && this.adminView();
      const showTrips = !admin && this.activeSection() === 'trips';
      const publicDataPromise = admin
        ? firstValueFrom(this.eventsApi.adminEvents()).then((events) => ({ events, trips: null }))
        : showTrips
          ? firstValueFrom(this.tripsApi.listPublic()).then((trips) => ({
              events: [] as EventItem[],
              trips,
            }))
          : firstValueFrom(this.eventsApi.publicEvents('events')).then((events) => ({
              events,
              trips: null,
            }));
      const userDataPromise = this.user() ? this.loadUserEventData() : Promise.resolve(null);
      const [publicData, allGroups, interests, userData] = await Promise.all([
        publicDataPromise,
        firstValueFrom(this.groupsApi.allGroups()),
        firstValueFrom(admin ? this.groupsApi.adminInterests() : this.groupsApi.allInterests()),
        userDataPromise,
      ]);

      if (generation !== this.loadEventsGeneration) return;

      this.events.set(publicData.events);
      this.trips.set(publicData.trips ?? []);
      this.allGroups.set(allGroups);
      this.availableGroupInterests.set(interests);
      if (userData) {
        this.myGroups.set(userData.myGroups);
        this.interestGroups.set(userData.interestGroups);
        this.groups.set(this.isAdmin ? userData.adminGroups : userData.myGroups);
        this.myEvents.set(userData.created);
        this.enrolledEvents.set(userData.enrolled);
        this.savedEvents.set(userData.favoriteEvents);
      } else {
        this.myGroups.set([]);
        this.interestGroups.set([]);
        this.groups.set([]);
        this.myEvents.set([]);
        this.enrolledEvents.set([]);
        this.savedEvents.set([]);
      }
      this.groupsNeedRefresh.set(false);
      this.normalizeEventListView();
    } catch (error) {
      if (generation === this.loadEventsGeneration) this.error.set(this.errorMessage(error));
    } finally {
      if (generation === this.loadEventsGeneration) this.loading.set(false);
    }
  }

  private async loadUserEventData(): Promise<UserEventData> {
    const [myGroups, interestGroups, adminGroups, myEvents, favoriteEvents] = await Promise.all([
      firstValueFrom(this.groupsApi.myGroups()),
      firstValueFrom(this.groupsApi.interestGroups()),
      this.isAdmin
        ? firstValueFrom(this.groupsApi.adminGroups())
        : Promise.resolve<GroupItem[]>([]),
      firstValueFrom(this.eventsApi.myEvents()),
      firstValueFrom(this.eventsApi.favoriteEvents()),
    ]);
    return {
      myGroups,
      interestGroups,
      adminGroups,
      created: myEvents.created,
      enrolled: myEvents.enrolled,
      favoriteEvents,
    };
  }

  private userGroupIds(): Set<string> {
    return new Set([...this.myGroups(), ...this.interestGroups()].map((group) => group._id));
  }

  normalizeEventListView(): void {
    if (this.activeSection() !== 'events' || (this.isAdmin && this.adminView())) return;
    if (this.hasEventListViewItems(this.eventListView())) return;
    const views: EventListView[] = ['groups', 'suggested', 'saved', 'joined', 'waiting', 'attended'];
    this.eventListView.set(views.find((view) => this.hasEventListViewItems(view)) ?? 'groups');
  }

  private hasEventListViewItems(view: EventListView): boolean {
    switch (view) {
      case 'groups':
        return this.joinedGroupEvents().length > 0;
      case 'suggested':
        return this.suggestedEvents().length > 0;
      case 'published':
        return this.myPublishedEvents().length > 0;
      case 'pending':
        return this.myPendingEvents().length > 0;
      case 'joined':
        return this.myEnrolledEvents().length > 0;
      case 'attended':
        return this.attendedEvents().length > 0;
      case 'waiting':
        return this.waitingEvents().length > 0;
      case 'saved':
        return this.savedEvents().length > 0;
    }
  }

  async enroll(
    event: EventItem,
    joinGroup = false,
    offerId?: string,
    answers?: EnrollmentAnswer[],
    options?: AttendanceOptions,
  ): Promise<boolean> {
    try {
      return await enrollInEvent({ eventId: event._id, joinGroup, offerId, answers, options }, this.eventsApi, this);
    } catch (error) {
      this.error.set(this.errorMessage(error));
      return false;
    }
  }

  async unenroll(event: EventItem): Promise<boolean> {
    if (!this.user()) {
      this.openAuth('login');
      return false;
    }
    if (!event.isEnrolled || this.unenrollingEventId()) return false;

    this.unenrollingEventId.set(event._id);
    this.error.set('');
    this.notice.set('');
    try {
      const result = await firstValueFrom(this.eventsApi.unenroll(event._id));
      this.notice.set(result.message);
      await this.loadEvents();
      return true;
    } catch (error) {
      this.error.set(this.errorMessage(error));
      return false;
    } finally {
      this.unenrollingEventId.set(null);
    }
  }

  async joinGroup(group: GroupItem): Promise<void> {
    if (!this.user()) {
      this.openAuth('login');
      return;
    }
    if (group.status === 'cancelled') {
      this.error.set('Este grupo está cancelado y ya no admite nuevos miembros.');
      return;
    }
    this.error.set('');
    this.notice.set('');
    this.groupJoinNotice.set('');
    try {
      await firstValueFrom(this.groupsApi.joinGroup(group._id));
      this.groupJoinNotice.set(`Te has unido al grupo «${group.name}».`);
      this.interestGroups.update((groups) =>
        groups.some((item) => item._id === group._id) ? groups : [...groups, group],
      );
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  async createInterest(name: string): Promise<void> {
    this.error.set('');
    this.notice.set('');
    try {
      const interest = await firstValueFrom(this.groupsApi.createInterest(name));
      let persisted: InterestItem[] | null = null;
      try {
        persisted = await firstValueFrom(this.groupsApi.adminInterests());
      } catch {
        // Si la comprobación falla, se mantiene la actualización local del alta.
      }
      if (persisted && !persisted.some((item) => item._id === interest._id)) {
        this.error.set('El interés no se ha guardado. Vuelve a intentarlo.');
        return;
      }
      this.availableGroupInterests.set(
        persisted ??
          [...this.availableGroupInterests(), interest].sort((first, second) =>
            first.name.localeCompare(second.name, 'es'),
          ),
      );
      this.newInterestName = '';
      this.notice.set(`Interés «${interest.name}» añadido.`);
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  addGroupInterest(name: string): void {
    const normalizedName = name.trim();
    if (!normalizedName || normalizedName.length > 40) return;
    const existingName = [
      ...this.availableGroupInterests().map((item) => item.name),
      ...this.newGroupInterestOptions(),
    ].find((item) => item.toLocaleLowerCase('es') === normalizedName.toLocaleLowerCase('es'));
    const interestName = existingName ?? normalizedName;
    if (!existingName) this.newGroupInterestOptions.update((items) => [...items, interestName]);
    if (!this.newGroup.interests.includes(interestName)) this.toggleGroupInterest(interestName);
  }

  setEventListView(view: EventListView): void {
    this.eventListView.set(view);
    this.searchTerm.set('');
    this.normalizeEventListView();
  }

  async toggleFavoriteEvent(event: EventItem): Promise<void> {
    if (!this.user()) {
      this.openAuth('login');
      return;
    }
    if (this.savingFavoriteEventId()) return;

    const isSaved = this.savedEvents().some((savedEvent) => savedEvent._id === event._id);
    this.savingFavoriteEventId.set(event._id);
    this.error.set('');
    try {
      if (isSaved) {
        await firstValueFrom(this.eventsApi.removeFavoriteEvent(event._id));
        this.savedEvents.update((events) => events.filter((savedEvent) => savedEvent._id !== event._id));
        if (this.eventListView() === 'saved') this.normalizeEventListView();
      } else {
        await firstValueFrom(this.eventsApi.addFavoriteEvent(event._id));
        this.savedEvents.update((events) =>
          [...events.filter((savedEvent) => savedEvent._id !== event._id), event].sort(
            (first, second) => first.startsAt.localeCompare(second.startsAt),
          ),
        );
      }
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.savingFavoriteEventId.set(null);
    }
  }

  standardFreeEventsRemaining(groupId: string): number {
    const group = this.groups().find((item) => item._id === groupId);
    if (group?.plan !== 'standard') return 0;

    const eventCount = this.myEvents().filter(
      (event) => (event.group?._id ?? event.groupId) === groupId,
    ).length;
    return Math.max(0, this.planSettings().standardFreeEvents - eventCount);
  }

  async submitEvent(
    options: boolean | { simulatedCreationPayment?: boolean; saveAsDraft?: boolean } = false,
  ): Promise<EventItem | null> {
    const opts = typeof options === 'boolean' ? { simulatedCreationPayment: options } : options;
    const simulatedCreationPayment = opts.simulatedCreationPayment === true;
    const saveAsDraft = opts.saveAsDraft === true;
    this.error.set('');
    this.notice.set('');
    if (!this.newEvent.description.trim()) {
      this.eventStep.set(9);
      this.error.set('La descripción es obligatoria.');
      return null;
    }
    if (!this.validEventDates()) {
      this.eventStep.set(7);
      this.error.set('Revisa las fechas del evento y la ventana de inscripción.');
      return null;
    }
    const questions = this.newEvent.enrollmentQuestions ?? [];
    if (questions.length > 5 || questions.some((question) => !question.label.trim())) {
      this.eventStep.set(10);
      this.error.set('Revisa las preguntas: máximo 5 y todas deben tener texto.');
      return null;
    }
    try {
      const editingId = this.editingId();
      const editingStatus = this.editingEventStatus();
      const payload: EventCreateInput = {
        ...this.newEvent,
        description: sanitizeRichText(this.newEvent.description),
        ...(simulatedCreationPayment && { simulatedCreationPayment: true }),
      };
      if (!this.configuringNewEvent) {
        delete payload.invitations;
        delete payload.chatEnabled;
      }
      if (saveAsDraft) {
        payload.status = 'draft';
      } else if (editingId && editingStatus === 'draft') {
        payload.status = 'pending';
      }

      let savedEvent: EventItem;
      if (editingId) {
        savedEvent = await firstValueFrom(this.eventsApi.update(editingId, payload, this.isAdmin));
        this.notice.set(
          saveAsDraft
            ? 'Borrador guardado.'
            : editingStatus === 'draft'
              ? (this.isAdmin ? 'La experiencia ya está publicada en Plandeando.' : 'Tu evento se ha enviado y está pendiente de aprobación por Plandeando.')
              : 'Cambios guardados.',
        );
      } else {
        savedEvent = await firstValueFrom(this.eventsApi.create(payload, this.isAdmin));
        this.notice.set(
          saveAsDraft
            ? 'Borrador guardado.'
            : this.isAdmin
              ? 'La experiencia ya está publicada en Plandeando.'
              : 'Tu evento se ha enviado y está pendiente de aprobación por Plandeando.',
        );
      }
      this.createOpen.set(false);
      this.editingId.set(null);
      this.editingEventStatus.set(null);
      this.duplicatingEvent.set(false);
      this.newEvent = this.emptyEvent();
      this.newEventInterestOptions.set([]);
      this.eventStep.set(1);
      await this.loadEvents();
      if (!editingId && this.isSuperusuario && savedEvent.status !== 'draft') {
        this.eventListView.set(savedEvent.status === 'pending' ? 'pending' : 'published');
      }
      return savedEvent;
    } catch (error) {
      this.error.set(this.errorMessage(error));
      return null;
    }
  }

  openCreateEvent(): void {
    if (!this.user()) {
      this.openAuth('register');
      return;
    }
    this.error.set('');
    if (this.groups().length === 0) {
      this.openCreateGroup();
      return;
    }
    this.editingId.set(null);
    this.editingEventStatus.set(null);
    this.duplicatingEvent.set(false);
    this.newEvent = { ...this.emptyEvent(), groupId: this.groups()[0]._id };
    this.resetEventOptions();
    this.createOpen.set(true);
  }

  openCreateGroup(): void {
    if (!this.user()) {
      this.openAuth('register');
      return;
    }
    this.error.set('');
    this.newGroup = this.emptyGroup();
    this.newGroupInterestOptions.set([]);
    this.groupStep.set(1);
    this.groupOpen.set(true);
  }

  nextGroupStep(): void {
    if (this.groupStep() === 1 && !this.newGroup.name.trim()) {
      this.error.set('Escribe el nombre del grupo para continuar.');
      return;
    }
    this.error.set('');
    this.groupStep.update((step) => Math.min(step + 1, this.groupStepLabels.length));
  }

  previousGroupStep(): void {
    this.error.set('');
    this.groupStep.update((step) => Math.max(step - 1, 1));
  }

  skipGroupStep(): void {
    if (this.groupStep() === 2) this.newGroup.city = '';
    if (this.groupStep() === 3) this.newGroup.imageUrl = '';
    if (this.groupStep() === 4) this.newGroup.interests = [];
    this.nextGroupStep();
  }

  toggleGroupInterest(interest: string): void {
    this.newGroup.interests = this.newGroup.interests.includes(interest)
      ? this.newGroup.interests.filter((item) => item !== interest)
      : [...this.newGroup.interests, interest];
  }

  onGroupImageSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      file.size > 2 * 1024 * 1024
    ) {
      this.error.set('Selecciona una imagen JPG, PNG o WebP de máximo 2 MB.');
      input.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        this.error.set('No se pudo leer la imagen seleccionada.');
        return;
      }
      this.newGroup.imageUrl = reader.result;
      this.error.set('');
    };
    reader.onerror = () => this.error.set('No se pudo leer la imagen seleccionada.');
    reader.readAsDataURL(file);
  }

  openGroupDetails(group: GroupItem): void {
    this.selectedGroup.set(group);
    this.error.set('');
    this.notice.set('');
    void this.router.navigate(['/grupos', group._id]);
  }

  closeGroupDetails(): void {
    this.selectedGroup.set(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async submitGroup(): Promise<GroupItem | null> {
    this.error.set('');
    if (!this.newGroup.name.trim()) {
      this.groupStep.set(1);
      this.error.set('El nombre del grupo es obligatorio.');
      return null;
    }
    if (!this.newGroup.description.trim()) {
      this.error.set('La descripción es obligatoria.');
      return null;
    }
    try {
      const group = await firstValueFrom(
        this.groupsApi.createGroup({
          ...this.newGroup,
          name: this.newGroup.name.trim(),
          description: sanitizeRichText(this.newGroup.description),
          city: this.newGroup.city.trim(),
        }),
      );
      this.auth.setSuperusuario(true);
      this.eventListView.set('groups');
      this.groups.update((groups) => [...groups, group]);
      this.myGroups.update((groups) => [...groups, group]);
      this.allGroups.update((groups) => [...groups, group]);
      this.groupsNeedRefresh.set(true);
      this.groupOpen.set(false);
      this.notice.set(`Grupo «${group.name}» creado. Añade ahora un evento para el grupo.`);
      this.editingId.set(null);
      this.newEvent = { ...this.emptyEvent(), groupId: group._id };
      this.resetEventOptions();
      return group;
    } catch (error) {
      this.error.set(this.errorMessage(error));
      return null;
    }
  }

  openEditEvent(event: EventItem): void {
    this.prepareEventEdit(event);
    void this.router.navigate(['/eventos/crear'], { queryParams: { editar: event._id } });
  }

  openDuplicateEvent(event: EventItem): void {
    this.prepareEventDuplicate(event);
    void this.router.navigate(['/eventos/crear'], { queryParams: { duplicar: event._id } });
  }

  prepareEventDuplicate(event: EventItem, reunion = false): void {
    this.error.set('');
    this.editingId.set(null);
    this.editingEventStatus.set(null);
    this.duplicatingEvent.set(true);
    this.newEvent = {
      ...(reunion && { reunionOf: event._id }),
      chatEnabled: event.chatEnabled !== false,
      invitations: [],
      title: event.title,
      description: event.description,
      type: event.type,
      location: event.location,
      meetingPoint: event.meetingPoint ?? this.emptyMeetingPoint(),
      interests: event.interests ?? [],
      ageRange: event.ageRange ?? null,
      timeOfDay: event.timeOfDay ?? 'afternoon',
      startsAt: '',
      endsAt: '',
      registrationOpensAt: event.registrationOpensAt ? this.toLocalInput(new Date(event.registrationOpensAt)) : '',
      registrationClosesAt: event.registrationClosesAt ? this.toLocalInput(new Date(event.registrationClosesAt)) : '',
      enrollmentQuestions: (event.enrollmentQuestions ?? []).map((q) => ({ ...q, type: 'text' as const })),
      price: event.price,
      capacity: event.capacity,
      imageUrl: event.imageUrl ?? '',
      groupId: event.group?._id ?? '',
    };
    this.eventAnyAge.set(!event.ageRange);
    this.eventMinimumAge = event.ageRange?.min ?? 18;
    this.eventMaximumAge = event.ageRange?.max ?? 100;
    this.eventIsFree.set(event.price === 0);
    this.eventPriceBeforeFree = event.price;
    this.eventStep.set(1);
    this.newEventInterestOptions.set(
      (event.interests ?? []).filter(
        (interest) =>
          !this.availableGroupInterests().some((available) => available.name === interest),
      ),
    );
    this.createOpen.set(true);
  }

  prepareEventEdit(event: EventItem): void {
    this.error.set('');
    this.editingId.set(event._id);
    this.editingEventStatus.set(event.status);
    this.duplicatingEvent.set(false);
    this.newEvent = {
      ...(event.status === 'draft' && event.reunionOf && { reunionOf: event.reunionOf }),
      chatEnabled: event.chatEnabled !== false,
      invitations: this.editingEventStatus() === 'draft' ? event.invitations ?? [] : [],
      title: event.title,
      description: event.description,
      type: event.type,
      location: event.location,
      meetingPoint: event.meetingPoint ?? this.emptyMeetingPoint(),
      interests: event.interests ?? [],
      ageRange: event.ageRange ?? null,
      timeOfDay: event.timeOfDay ?? 'afternoon',
      startsAt: this.toLocalInput(new Date(event.startsAt)),
      endsAt: this.toLocalInput(new Date(event.endsAt)),
      registrationOpensAt: event.registrationOpensAt ? this.toLocalInput(new Date(event.registrationOpensAt)) : '',
      registrationClosesAt: event.registrationClosesAt ? this.toLocalInput(new Date(event.registrationClosesAt)) : '',
      enrollmentQuestions: (event.enrollmentQuestions ?? []).map((q) => ({ ...q, type: 'text' as const })),
      price: event.price,
      capacity: event.capacity,
      imageUrl: event.imageUrl ?? '',
      groupId: this.groups().some((g) => g._id === (event.group?._id ?? '')) ? (event.group?._id ?? '') : (this.groups()[0]?._id ?? event.group?._id ?? ''),
    };
    this.eventAnyAge.set(!event.ageRange);
    this.eventMinimumAge = event.ageRange?.min ?? 18;
    this.eventMaximumAge = event.ageRange?.max ?? 100;
    this.eventIsFree.set(event.price === 0);
    this.eventPriceBeforeFree = event.price;
    this.eventStep.set(1);
    this.newEventInterestOptions.set(
      (event.interests ?? []).filter(
        (interest) =>
          !this.availableGroupInterests().some((available) => available.name === interest),
      ),
    );
    this.createOpen.set(true);
  }

  createEventInGroup(group: GroupItem): void {
    this.createEventForGroupId(group._id);
  }

  createEventForGroupId(groupId: string): void {
    this.error.set('');
    this.editingId.set(null);
    this.editingEventStatus.set(null);
    this.duplicatingEvent.set(false);
    this.newEvent = { ...this.emptyEvent(), groupId, type: 'event' };
    this.resetEventOptions();
    this.createOpen.set(true);
  }

  nextEventStep(): void {
    const step = this.eventStep();
    const valid =
      step === 1
        ? !!this.newEvent.title.trim()
        : step === 2
          ? !!this.newEvent.location.trim()
          : step === 3
            ? !!this.newEvent.meetingPoint.name.trim() &&
              !!this.newEvent.meetingPoint.address.trim()
            : step === 6
              ? this.eventAnyAge() ||
                (Number.isInteger(this.eventMinimumAge) &&
                  Number.isInteger(this.eventMaximumAge) &&
                  this.eventMinimumAge >= 18 &&
                  this.eventMaximumAge <= 100 &&
                  this.eventMinimumAge <= this.eventMaximumAge)
              : step === 7
                ? this.validEventDates()
                : step === 8
                  ? Number.isInteger(this.newEvent.capacity) &&
                    this.newEvent.capacity > 0 &&
                    (this.eventIsFree() ||
                      (Number.isFinite(this.newEvent.price) && this.newEvent.price >= 0))
                  : step === 9
                    ? !!this.newEvent.description.trim()
                    : true;
    if (!valid) {
      this.error.set(this.eventStepError(step));
      return;
    }
    this.error.set('');
    if (step === 6)
      this.newEvent.ageRange = this.eventAnyAge()
        ? null
        : { min: this.eventMinimumAge, max: this.eventMaximumAge };
    if (step === 8 && this.eventIsFree()) this.newEvent.price = 0;
    this.eventStep.update((current) => Math.min(current + 1, this.eventStepLabels.length));
  }

  previousEventStep(): void {
    this.error.set('');
    this.eventStep.update((step) => Math.max(step - 1, 1));
  }

  skipEventStep(): void {
    if (this.eventStep() === 4) this.newEvent.imageUrl = '';
    if (this.eventStep() === 5) this.newEvent.interests = [];
    this.nextEventStep();
  }

  toggleEventInterest(interest: string): void {
    this.newEvent.interests = this.newEvent.interests.includes(interest)
      ? this.newEvent.interests.filter((item) => item !== interest)
      : [...this.newEvent.interests, interest];
  }

  setEventMeetingPoint(place: EventMeetingPoint): void {
    this.newEvent.meetingPoint = place;
    this.error.set('');
  }

  setManualEventMeetingPoint(name: string): void {
    this.newEvent.meetingPoint = {
      name,
      address: name ? `${name}, ${this.newEvent.location}` : '',
      placeId: '',
      latitude: null,
      longitude: null,
    };
  }

  setEventPlaceError(message: string): void {
    this.error.set(message);
  }

  setEventTimeOfDay(timeOfDay: EventTimeOfDay): void {
    this.newEvent.timeOfDay = timeOfDay;
    const startDate = this.newEvent.startsAt.slice(0, 10);
    const endDate = this.newEvent.endsAt.slice(0, 10) || startDate;
    const times = {
      afternoon: ['16:00', '20:00'],
      night: ['20:00', '23:59'],
      'all-day': ['00:00', '23:59'],
    } satisfies Record<EventTimeOfDay, [string, string]>;
    this.newEvent.startsAt = `${startDate}T${times[timeOfDay][0]}`;
    this.newEvent.endsAt = `${endDate}T${times[timeOfDay][1]}`;
  }

  toggleEventAnyAge(anyAge: boolean): void {
    this.eventAnyAge.set(anyAge);
    if (anyAge) this.newEvent.ageRange = null;
  }

  toggleEventFree(isFree: boolean): void {
    if (isFree === this.eventIsFree()) return;
    this.eventIsFree.set(isFree);
    if (isFree) {
      if (this.newEvent.price > 0) this.eventPriceBeforeFree = this.newEvent.price;
      this.newEvent.price = 0;
    } else if (this.eventPriceBeforeFree > 0) {
      this.newEvent.price = this.eventPriceBeforeFree;
    }
  }

  onEventImageSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      file.size > 2 * 1024 * 1024
    ) {
      this.error.set('Selecciona una imagen JPG, PNG o WebP de máximo 2 MB.');
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        this.error.set('No se pudo leer la imagen seleccionada.');
        return;
      }
      this.newEvent.imageUrl = reader.result;
      this.error.set('');
    };
    reader.onerror = () => this.error.set('No se pudo leer la imagen seleccionada.');
    reader.readAsDataURL(file);
  }

  async setStatus(event: EventItem, status: 'published' | 'rejected'): Promise<void> {
    this.error.set('');
    try {
      await firstValueFrom(this.eventsApi.update(event._id, { status }));
      this.notice.set(status === 'published' ? 'Plan publicado.' : 'Propuesta rechazada.');
      await this.loadEvents();
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  async setArchived(event: EventItem, archived: boolean): Promise<void> {
    this.error.set('');
    try {
      if (archived) await firstValueFrom(this.eventsApi.archive(event._id));
      else await firstValueFrom(this.eventsApi.restore(event._id));
      this.notice.set(archived ? 'Evento archivado.' : 'Evento restaurado.');
      await this.loadEvents();
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  async deleteEvent(event: EventItem): Promise<void> {
    if (!window.confirm(`¿Eliminar «${event.title}» y sus reservas?`)) return;
    this.error.set('');
    try {
      await firstValueFrom(this.eventsApi.remove(event._id));
      this.notice.set('Plan eliminado.');
      await this.loadEvents();
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  switchView(admin: boolean): void {
    const nextAdminView = admin && this.isAdmin;
    this.selectedGroup.set(null);
    this.adminViewRequested = nextAdminView;
    this.organizerViewRequested = false;
    this.adminView.set(nextAdminView);
    this.organizerView.set(false);
    this.notice.set('');
    void this.loadEvents();
    void this.router.navigate([nextAdminView ? '/administracion' : '/eventos']);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  switchOrganizerView(organizer: boolean): void {
    const nextOrganizerView = organizer && this.isSuperusuario;
    this.selectedGroup.set(null);
    this.adminViewRequested = false;
    this.organizerViewRequested = nextOrganizerView;
    this.adminView.set(false);
    this.organizerView.set(nextOrganizerView);
    this.eventListView.set('groups');
    this.notice.set('');
    void this.loadEvents();
    void this.router.navigate(
      nextOrganizerView
        ? ['/organizador']
        : [this.activeSection() === 'trips' ? '/viajes' : '/eventos'],
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  switchSection(section: 'events' | 'trips'): void {
    this.selectedGroup.set(null);
    this.activeSection.set(section);
    this.adminViewRequested = false;
    this.organizerViewRequested = false;
    this.adminView.set(false);
    this.organizerView.set(false);
    this.searchTerm.set('');
    this.notice.set('');
    void this.loadEvents();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  scrollToPlans(): void {
    document.getElementById('planes')?.scrollIntoView({ behavior: 'smooth' });
  }

  updateSearch(event: Event): void {
    this.searchTerm.set((event.target as HTMLInputElement).value);
  }

  clearFilters(): void {
    this.searchTerm.set('');
  }

  private emptyEvent() {
    const tomorrow = new Date(Date.now() + 86400000);
    tomorrow.setHours(16, 0, 0, 0);
    const following = new Date(tomorrow);
    following.setHours(20, 0, 0, 0);
    return {
      chatEnabled: true,
      invitations: [],
      title: '',
      description: '',
      type: 'event' as const,
      location: '',
      meetingPoint: this.emptyMeetingPoint(),
      interests: [],
      ageRange: null,
      timeOfDay: 'afternoon' as const,
      startsAt: this.toLocalInput(tomorrow),
      endsAt: this.toLocalInput(following),
      registrationOpensAt: '',
      registrationClosesAt: '',
      enrollmentQuestions: [],
      price: 0,
      capacity: 10,
      imageUrl: '',
      groupId: '',
    };
  }

  private emptyMeetingPoint(): EventMeetingPoint {
    return { name: '', address: '', placeId: '', latitude: null, longitude: null };
  }

  private validEventDates(): boolean {
    const startsAt = new Date(this.newEvent.startsAt);
    const endsAt = new Date(this.newEvent.endsAt);
    const opensAt = this.newEvent.registrationOpensAt ? new Date(this.newEvent.registrationOpensAt) : null;
    const closesAt = this.newEvent.registrationClosesAt ? new Date(this.newEvent.registrationClosesAt) : null;
    const opensValid = !opensAt || Number.isFinite(opensAt.getTime());
    const closesValid = !closesAt || Number.isFinite(closesAt.getTime());
    const windowValid = !(opensAt && closesAt && opensAt.getTime() > closesAt.getTime())
      && !(closesAt && Number.isFinite(startsAt.getTime()) && closesAt.getTime() > startsAt.getTime());
    return (
      Number.isFinite(startsAt.getTime()) &&
      Number.isFinite(endsAt.getTime()) &&
      startsAt.getTime() > Date.now() &&
      endsAt.getTime() >= startsAt.getTime() &&
      opensValid && closesValid && windowValid
    );
  }

  private eventStepError(step: number): string {
    const messages: Record<number, string> = {
      1: 'El nombre del evento es obligatorio.',
      2: 'La zona o ciudad es obligatoria.',
      3: 'Selecciona un punto de encuentro válido.',
      6: 'Indica un rango de edad válido entre 18 y 100 años, o elige cualquier edad.',
      7: 'Selecciona una fecha futura y comprueba que la fecha de fin no sea anterior.',
      8: 'Indica al menos una plaza y un precio válido.',
      9: 'La descripción es obligatoria.',
    };
    return messages[step] ?? 'Revisa los datos de este paso.';
  }

  private emptyGroup(): CreateGroupInput {
    return { name: '', description: '', city: '', imageUrl: '', interests: [], plan: 'standard', proBillingPeriod: 'monthly' };
  }

  private toLocalInput(date: Date): string {
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 16);
  }

  private errorMessage(error: unknown): string {
    if (typeof error === 'object' && error !== null && 'error' in error) {
      const body = error['error'];
      if (
        typeof body === 'object' &&
        body !== null &&
        'message' in body &&
        typeof body['message'] === 'string'
      ) {
        return body['message'];
      }
    }
    return 'No se pudo completar la operación. Comprueba que la API está disponible.';
  }
}

