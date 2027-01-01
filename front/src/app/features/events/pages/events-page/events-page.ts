import { rxResource } from '@angular/core/rxjs-interop';
import { filterBounds, filterOptions } from '../../../../shared/utils/filter-options';
import { TripsService } from '../../../trips/data-access/trips.service';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, HostListener, computed, effect, inject, input, linkedSignal, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { UiButton, UiDialog } from '../../../../shared/design-system';
import type { EventListView } from '../../../../core/application/singles-plans.facade';
import type { EventItem } from '../../models/event.model';
import type { GroupItem } from '../../../groups/models/group.model';
import { EventCard } from '../../components/event-card/event-card';
import { PublicEventsHome } from '../../components/public-events-home/public-events-home';
import { GroupCollection } from '../../../groups/components/group-collection/group-collection';
import { TripCard } from '../../../trips/components/trip-card/trip-card';
import type { TripItem } from '../../../trips/models/trip.model';
import {
  reconcileTripRanges,
  tripRangeLimits,
  tripRangeKeys,
  cloneTripFilters,
  countActiveTripFilters,
  emptyTripFilters,
  filterTrips,
  matchingTrips,
  type TripFilters,
} from '../../../trips/utils/filter-trips';
import { groupEventsByDay } from '../../utils/group-events-by-day';

@Component({
  selector: 'app-events-page',
  imports: [FormsModule, UiButton, UiDialog, DatePipe, DecimalPipe, EventCard, GroupCollection, PublicEventsHome, RouterLink, TripCard],
  templateUrl: './events-page.html',
  styleUrl: './events-page.scss'
})
export class EventsPage {
  readonly activeSection = input.required<'events' | 'trips'>();
  readonly myGroups = input.required<GroupItem[]>();
  readonly allGroups = input.required<GroupItem[]>();
  readonly interestGroups = input<GroupItem[]>([]);
  readonly suggestedGroups = input<GroupItem[]>([]);
  readonly canCreateAnyEvent = input(false);
  readonly authenticated = input.required<boolean>();
  readonly events = input.required<EventItem[]>();
  readonly filteredEvents = input.required<EventItem[]>();
  readonly trips = input<TripItem[]>([]);
  readonly filteredTrips = input<TripItem[]>();
  readonly favoriteTrips = input<TripItem[]>([]);
  readonly favoriteTripsLoading = input(false);
  readonly favoriteTripsError = input('');
  readonly savingFavoriteTripId = input<string | null>(null);
  readonly reservationCount = input(0);
  readonly reservationCountLoading = input(false);
  readonly reservationCountError = input(false);
  readonly travelerId = input<string>();
  private readonly tripCounts = rxResource({
    params: () => this.activeSection() === 'trips' && this.authenticated() ? this.travelerId() : undefined,
    stream: () => this.tripsApi.myTripCounts(),
  });
  readonly tripTabs = computed(() => {
    const counts = this.tripCounts.hasValue() ? this.tripCounts.value() : null;
    return [
      { view: 'all', label: 'Próximos viajes', count: this.loading() ? '…' : this.trips().length },
      { view: 'upcoming', label: 'Viajes a los que asistiré', count: counts?.upcoming ?? '—' },
      { view: 'past', label: 'Viajes a los que he asistido', count: counts?.past ?? '—' },
      { view: 'favorites', label: 'Viajes guardados', count: this.favoriteTrips().length },
    ] as const;
  });
  readonly tripView = signal<'all' | 'favorites' | 'upcoming' | 'past'>('all');
  private readonly tripsApi = inject(TripsService);
  readonly personalTrips = rxResource({
    params: () => {
      const period = this.tripView();
      const id = this.travelerId();
      if (!id || this.activeSection() !== 'trips' || period === 'all' || period === 'favorites') return undefined;
      return { id, period } as const;
    },
    stream: ({ params }) => this.tripsApi.myTrips(params.period),
  });
  readonly favoriteTripIds = computed(() => new Set(this.favoriteTrips().map((trip) => trip._id)));
  readonly loading = input.required<boolean>();
  readonly error = input.required<string>();
  readonly notice = input.required<string>();
  readonly groupJoinNotice = input('');
  readonly searchTerm = input.required<string>();
  readonly adminView = input.required<boolean>();
  readonly isSuperusuario = input(false);
  readonly myEvents = input<EventItem[]>([]);
  readonly suggestedEventsCount = input(0);
  readonly waitingEventsCount = input(0);
  readonly joinedEventsCount = input(0);
  readonly myPublishedCount = input(0);
  readonly myPendingCount = input(0);
  readonly upcomingPlans = input<EventItem[]>([]);
  readonly highlights = computed(() => {
    const next = [...this.upcomingPlans()].sort(
      (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
    )[0];
    const favorite = this.favoriteEvents().find((event) => event._id !== next?._id);
    return [
      { title: 'Tu próximo plan', event: next },
      { title: 'De tus favoritos', event: favorite },
    ].filter((item) => item.event !== undefined);
  });
  readonly myJoinedEventsCount = input(0);
  readonly attendedEventsCount = input(0);
  readonly favoriteEvents = input<EventItem[]>([]);
  readonly savingFavoriteEventId = input<string | null>(null);
  readonly eventListView = input<EventListView>('groups');
  readonly unenrollingEventId = input<string | null>(null);
  readonly nearbyEvents = input<EventItem[]>([]);
  readonly featuredEvents = input<EventItem[]>([]);
  readonly locationName = input('');
  readonly locationLoading = input(false);
  readonly locationError = input('');
  readonly eventsLoading = input(false);
  readonly shareEventItem = signal<EventItem | null>(null);
  readonly shareTripItem = signal<TripItem | null>(null);
  readonly shareItem = computed(() => this.shareEventItem() ?? this.shareTripItem());
  readonly shareNotice = signal('');
  readonly shareError = signal('');
  readonly shareEmailOpen = signal(false);
  readonly shareEmailAddress = signal('');
  readonly shareEmailSending = signal(false);
  readonly nativeShareSupported = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  readonly groupedEvents = computed(() => {
    const days = groupEventsByDay(this.filteredEvents());
    return this.eventListView() === 'attended' ? days.reverse() : days;
  });

  readonly tripFiltersOpen = signal(false);
  readonly tripCatalog = computed(() => {
    if (this.tripView() === 'all') return this.trips();
    if (this.tripView() === 'favorites') return this.favoriteTrips();
    return this.personalTrips.hasValue() ? this.personalTrips.value() : [];
  });
  readonly tripLimits = computed(() => tripRangeLimits(this.tripCatalog()));
  private rangeFilters() {
    return linkedSignal<ReturnType<typeof tripRangeLimits>, TripFilters>({
      source: this.tripLimits,
      computation: (limits, previous) =>
        reconcileTripRanges(previous?.value ?? emptyTripFilters(), limits),
    });
  }
  readonly tripFilters = this.rangeFilters();
  readonly tripDraftFilters = this.rangeFilters();
  readonly activeTripFilterCount = computed(() => countActiveTripFilters(this.tripFilters()));
  readonly draftTripFilterCount = computed(() => countActiveTripFilters(this.tripDraftFilters()));
  readonly searchedTrips = computed(() => {
    if (this.tripView() === 'all') return this.filteredTrips() ?? this.trips();
    const query = this.searchTerm().trim().toLocaleLowerCase('es');
    return this.tripCatalog().filter((trip) =>
      `${trip.title} ${trip.description} ${trip.destination}`.toLocaleLowerCase('es').includes(query),
    );
  });
  readonly visibleTrips = computed(() => {
    const trips = filterTrips(this.searchedTrips(), this.tripFilters());
    return this.tripView() === 'past' && this.tripFilters().sort === 'date' ? trips.reverse() : trips;
  });
  private readonly tripOptions = computed(() =>
    filterOptions(this.searchedTrips(), this.tripDraftFilters(), emptyTripFilters(), matchingTrips),
  );
  readonly draftTripResultCount = computed(() => this.tripOptions().matches.length);
  readonly tripFeatures = computed(() => {
    const { matches } = this.tripOptions();
    return {
      insurance: matches.some(t => t.insurances?.length),
      bus: matches.some(t => t.bus?.enabled),
      coordinator: matches.some(t => t.coordinator),
      anyAge: matches.some(t => !t.ageRange),
    };
  });

  readonly tripCategories = computed(() =>
    this.uniqueTripValues(this.tripOptions().except('category').map(trip => trip.category)),
  );
  readonly tripSeasons = computed(() =>
    this.uniqueTripValues(this.tripOptions().except('season').map(trip => trip.season)),
  );
  readonly tripDestinations = computed(() =>
    this.uniqueTripValues(this.tripOptions().except('destination').map(trip => trip.destination)),
  );
  readonly tripRanges = computed(() => {
    const { except, matches } = this.tripOptions();
    const limits = tripRangeLimits(matches);
    const draft = this.tripDraftFilters();
    const controls = [
      { kind: 'age', label: 'Rango de edad', low: 'Edad mínima', high: 'Edad máxima', unit: 'años' },
      { kind: 'price', label: 'Precio', low: 'Precio mínimo', high: 'Precio máximo', unit: '€' },
      { kind: 'days', label: 'Duración', low: 'Duración mínima en días', high: 'Duración máxima en días', unit: 'días' },
    ] as const;
    return controls.flatMap((control) => {
      const [low, high] = tripRangeKeys[control.kind];
      const active = draft[low] !== null || draft[high] !== null || (control.kind === 'age' && draft.anyAge);
      const candidates = active
        ? tripRangeLimits(control.kind === 'age' ? except(low, high, 'anyAge') : except(low, high))
        : limits;
      const bounds = candidates[control.kind] ?? (active ? this.tripLimits()[control.kind] : null);
      if (!bounds) return [];
      const range = filterBounds(bounds, draft[low], draft[high]);
      const min = draft[low] ?? range.min;
      const max = draft[high] ?? range.max;
      return [{
        ...control, range, min, max,
        start: this.rangePercent(min, range.min, range.max),
        end: this.rangePercent(max, range.min, range.max),
      }];
    });
  });

  readonly eventTabs = computed(() => {
    const signedIn = this.authenticated();
    const tabs: { view: EventListView; label: string; count: number }[] = [
      { view: 'groups', label: 'De mis grupos', count: this.joinedEventsCount() },
      { view: 'suggested', label: 'Eventos sugeridos', count: signedIn ? this.suggestedEventsCount() : 0 },
      { view: 'saved', label: 'Eventos guardados', count: signedIn ? this.favoriteEvents().length : 0 },
      { view: 'joined', label: 'Eventos que asistiré', count: this.myJoinedEventsCount() },
      { view: 'waiting', label: 'En lista de espera', count: signedIn ? this.waitingEventsCount() : 0 },
      { view: 'attended', label: 'Has asistido', count: this.attendedEventsCount() },
    ];
    return tabs.filter((tab) => tab.count > 0);
  });
  readonly emptyTitle = computed(() => {
    if (this.eventListView() === 'waiting') return 'No estás en ninguna lista de espera';
    if (this.eventListView() === 'saved') return 'No tienes eventos guardados';
    if (this.eventListView() === 'suggested') return 'No hay eventos sugeridos para tu perfil';
    if (this.eventListView() === 'attended') return 'Todavía no tienes asistencias registradas';
    return this.activeSection() === 'events' ? 'No hay eventos en esta vista' : 'Estamos preparando nuevos viajes';
  });
  readonly emptyMessage = computed(() => {
    if (this.eventListView() === 'waiting') {
      return 'Cuando un evento esté completo, podrás apuntarte a su lista de espera desde la ficha.';
    }
    if (this.eventListView() === 'saved') {
      return 'Pulsa el icono del corazón en un evento para guardarlo aquí.';
    }
    if (this.eventListView() === 'suggested') {
      return 'Actualiza tus intereses, tu ubicación o tu fecha de nacimiento para descubrir planes que encajen contigo.';
    }
    return this.activeSection() === 'events'
      ? 'Únete a un grupo para descubrir sus eventos o consulta todos los eventos.'
      : 'Vuelve pronto para descubrir los próximos viajes y excursiones.';
  });
  readonly createGroupRequested = output<void>();
  readonly loginRequested = output<void>();
  readonly groupSelected = output<GroupItem>();
  readonly eventRequested = output<GroupItem>();
  readonly joinRequested = output<GroupItem>();
  readonly enrollRequested = output<EventItem>();
  readonly statusChanged = output<{ event: EventItem; status: 'published' | 'rejected' }>();
  readonly editRequested = output<EventItem>();
  readonly deleteRequested = output<EventItem>();
  readonly searchChanged = output<Event>();
  readonly searchCleared = output<void>();
  readonly plansRequested = output<void>();
  readonly eventListViewSelected = output<EventListView>();
  readonly favoriteToggleRequested = output<EventItem>();
  readonly favoriteTripToggleRequested = output<TripItem>();
  readonly favoriteTripsRetryRequested = output<void>();
  readonly unenrollRequested = output<EventItem>();
  readonly locationRetryRequested = output<void>();

  constructor() {
    effect(() => {
      if (!this.authenticated() || (this.tripView() === 'favorites' && !this.favoriteTrips().length)) {
        this.tripView.set('all');
      }
    });
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.tripFiltersOpen()) this.closeTripFilters();
  }

  scrollDayCarousel(trigger: Event, direction: -1 | 1): void {
    const button = trigger.currentTarget as HTMLElement | null;
    const track = button
      ?.closest('.event-day-carousel')
      ?.querySelector<HTMLElement>('.event-day-carousel-track');
    if (!track) return;
    track.scrollBy({ left: direction * track.clientWidth * 0.8, behavior: 'smooth' });
  }

  toggleTripFilters(): void {
    if (this.tripFiltersOpen()) {
      this.closeTripFilters();
      return;
    }
    this.tripDraftFilters.set(cloneTripFilters(this.tripFilters()));
    this.tripFiltersOpen.set(true);
  }

  closeTripFilters(): void {
    this.tripDraftFilters.set(cloneTripFilters(this.tripFilters()));
    this.tripFiltersOpen.set(false);
  }

  setTripDraft<K extends keyof TripFilters>(key: K, value: TripFilters[K]): void {
    this.tripDraftFilters.update((filters) => {
      const next: TripFilters = { ...filters, [key]: value };
      if (key === 'anyAge' && value === true) {
        next.minAge = null;
        next.maxAge = null;
      }
      if (key === 'minAge' || key === 'maxAge') next.anyAge = false;
      return next;
    });
  }


  setTripRangeBound(kind: keyof typeof tripRangeKeys, bound: 'min' | 'max', value: number): void {
    const range = this.tripRanges().find(slider => slider.kind === kind)?.range;
    if (!range || !Number.isFinite(value)) return;
    const [low, high] = tripRangeKeys[kind];
    this.tripDraftFilters.update((filters) => {
      const next = { ...filters };
      if (bound === 'min') {
        const min = Math.min(value, filters[high] ?? range.max);
        next[low] = min <= range.min ? null : min;
      } else {
        const max = Math.max(value, filters[low] ?? range.min);
        next[high] = max >= range.max ? null : max;
      }
      if (kind === 'age') next.anyAge = false;
      return next;
    });
  }

  applyTripFilters(): void {
    this.tripFilters.set(cloneTripFilters(this.tripDraftFilters()));
    this.tripFiltersOpen.set(false);
  }

  clearTripFilters(): void {
    const empty = emptyTripFilters();
    this.tripFilters.set(empty);
    this.tripDraftFilters.set(empty);
    this.searchCleared.emit();
  }

  ownsEvent(event: EventItem): boolean {
    return this.myEvents().some((ownedEvent) => ownedEvent._id === event._id);
  }

  isFavorite(event: EventItem): boolean {
    return this.favoriteEvents().some((favorite) => favorite._id === event._id);
  }

  openShareDialog(event: EventItem): void {
    this.shareNotice.set('');
    this.shareError.set('');
    this.shareEmailOpen.set(false);
    this.shareEmailAddress.set('');
    this.shareEmailSending.set(false);
    this.shareEventItem.set(event);
    this.shareTripItem.set(null);
  }

  openTripShareDialog(trip: TripItem): void {
    this.shareNotice.set('');
    this.shareError.set('');
    this.shareEmailOpen.set(false);
    this.shareEmailAddress.set('');
    this.shareEmailSending.set(false);
    this.shareEventItem.set(null);
    this.shareTripItem.set(trip);
  }

  closeShareDialog(): void {
    this.shareEventItem.set(null);
    this.shareTripItem.set(null);
    this.shareEmailOpen.set(false);
    this.shareEmailAddress.set('');
    this.shareEmailSending.set(false);
  }

  shareUrl(): string {
    const item = this.shareItem();
    if (!item) return '';
    const path = `/${this.shareTripItem() ? 'viajes' : 'eventos'}/detalles/${encodeURIComponent(item._id)}`;
    return typeof window === 'undefined' ? path : new URL(path, window.location.origin).toString();
  }

  shareTarget(target: 'whatsapp' | 'telegram' | 'email'): string {
    const title = this.shareItem()?.title ?? 'Plan de Plandeando';
    const url = this.shareUrl();
    if (target === 'whatsapp') {
      return `https://wa.me/?text=${encodeURIComponent(`${title} - ${url}`)}`;
    }
    if (target === 'telegram') {
      return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`;
    }
    return `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(url)}`;
  }

  toggleShareEmail(): void {
    this.shareError.set('');
    this.shareNotice.set('');
    this.shareEmailOpen.update((open) => !open);
  }

  async sendShareEmail(submitEvent: Event): Promise<void> {
    submitEvent.preventDefault();
    const item = this.shareItem();
    if (!item || this.shareEmailSending()) return;

    const email = this.shareEmailAddress().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.shareError.set('Escribe una dirección de correo válida.');
      return;
    }

    this.shareEmailSending.set(true);
    this.shareError.set('');
    this.shareNotice.set('');
    try {
      const kind = this.shareTripItem() ? 'trips' : 'events';
      const response = await fetch(`/api/${kind}/${encodeURIComponent(item._id)}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const payload = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) {
        throw new Error(payload.message ?? 'No se pudo enviar el correo.');
      }
      this.shareNotice.set(`Correo enviado a ${email}.`);
      this.shareEmailAddress.set('');
      this.shareEmailOpen.set(false);
    } catch (error) {
      this.shareError.set(
        error instanceof Error ? error.message : 'No se pudo enviar el correo.',
      );
    } finally {
      this.shareEmailSending.set(false);
    }
  }

  async copyShareLink(): Promise<void> {
    if (!this.shareUrl()) return;
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      this.shareError.set('No se pudo copiar automáticamente. Selecciona y copia el enlace.');
      return;
    }
    try {
      await navigator.clipboard.writeText(this.shareUrl());
      this.shareError.set('');
      this.shareNotice.set('Enlace copiado.');
    } catch {
      this.shareError.set('No se pudo copiar automáticamente. Selecciona y copia el enlace.');
    }
  }

  async shareWithDevice(): Promise<void> {
    const item = this.shareItem();
    if (!item || !this.nativeShareSupported) return;
    try {
      await navigator.share({
        title: item.title,
        text: `Descubre este ${this.shareTripItem() ? 'viaje' : 'evento'} en Plandeando: ${item.title}`,
        url: this.shareUrl(),
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      this.shareError.set('No se pudo abrir el menú para compartir. Usa otra opción o copia el enlace.');
    }
  }

  private uniqueTripValues(values: Array<string | undefined | null>): string[] {
    return [...new Set(values.filter((value): value is string => !!value?.trim()))].sort(
      (first, second) => first.localeCompare(second, 'es'),
    );
  }

  private rangePercent(value: number, min: number, max: number): number {
    if (max <= min) return 0;
    return Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  }
}
