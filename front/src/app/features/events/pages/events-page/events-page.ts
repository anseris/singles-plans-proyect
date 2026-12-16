import { DatePipe } from '@angular/common';
import { Component, HostListener, computed, input, output, signal } from '@angular/core';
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
  cloneTripFilters,
  countActiveTripFilters,
  emptyTripFilters,
  filterTrips,
  type TripFilters,
} from '../../../trips/utils/filter-trips';
import { groupEventsByDay } from '../../utils/group-events-by-day';

@Component({
  selector: 'app-events-page',
  imports: [FormsModule, UiButton, UiDialog, DatePipe, EventCard, GroupCollection, PublicEventsHome, RouterLink, TripCard],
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
  readonly filteredTrips = input<TripItem[]>([]);
  readonly loading = input.required<boolean>();
  readonly error = input.required<string>();
  readonly notice = input.required<string>();
  readonly groupJoinNotice = input('');
  readonly searchTerm = input.required<string>();
  readonly adminView = input.required<boolean>();
  readonly isSuperusuario = input(false);
  readonly myEvents = input<EventItem[]>([]);
  readonly suggestedEventsCount = input(0);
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
  readonly shareNotice = signal('');
  readonly shareError = signal('');
  readonly shareEmailOpen = signal(false);
  readonly shareEmailAddress = signal('');
  readonly shareEmailSending = signal(false);
  readonly nativeShareSupported = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  readonly groupedEvents = computed(() => groupEventsByDay(this.filteredEvents()));

  readonly tripFiltersOpen = signal(false);
  readonly tripFilters = signal<TripFilters>(emptyTripFilters());
  readonly tripDraftFilters = signal<TripFilters>(emptyTripFilters());
  readonly activeTripFilterCount = computed(() => countActiveTripFilters(this.tripFilters()));
  readonly draftTripFilterCount = computed(() => countActiveTripFilters(this.tripDraftFilters()));
  readonly visibleTrips = computed(() => filterTrips(this.filteredTrips(), this.tripFilters()));
  readonly draftTripResultCount = computed(() =>
    filterTrips(this.filteredTrips(), this.tripDraftFilters()).length,
  );

  readonly tripCategories = computed(() =>
    this.uniqueTripValues(this.trips().map((trip) => trip.category)),
  );
  readonly tripSeasons = computed(() =>
    this.uniqueTripValues(this.trips().map((trip) => trip.season)),
  );
  readonly tripDestinations = computed(() =>
    this.uniqueTripValues(this.trips().map((trip) => trip.destination)),
  );
  readonly tripHotels = computed(() =>
    this.uniqueTripValues(this.trips().map((trip) => trip.hotel?.name)),
  );
  readonly tripBusProvinces = computed(() =>
    this.uniqueTripValues(this.trips().flatMap((trip) => trip.bus?.stops?.map((stop) => stop.province) ?? [])),
  );
  readonly tripBusLocalities = computed(() =>
    this.uniqueTripValues(this.trips().flatMap((trip) => trip.bus?.stops?.map((stop) => stop.locality) ?? [])),
  );
  readonly tripBusStops = computed(() =>
    this.uniqueTripValues(this.trips().flatMap((trip) => trip.bus?.stops?.map((stop) => stop.location) ?? [])),
  );
  readonly tripInsurances = computed(() =>
    this.uniqueTripValues(this.trips().flatMap((trip) => trip.insurances?.map((insurance) => insurance.name) ?? [])),
  );
  readonly tripPriceCeiling = computed(() => {
    const highest = Math.max(0, ...this.trips().map((trip) => trip.price));
    return Math.max(100, Math.ceil(highest / 50) * 50);
  });
  readonly tripAgeMinValue = computed(() => this.tripDraftFilters().minAge ?? 18);
  readonly tripAgeMaxValue = computed(() => this.tripDraftFilters().maxAge ?? 100);
  readonly tripPriceMinValue = computed(() => this.tripDraftFilters().minPrice ?? 0);
  readonly tripPriceMaxValue = computed(() => this.tripDraftFilters().maxPrice ?? this.tripPriceCeiling());
  readonly tripDaysMinValue = computed(() => this.tripDraftFilters().minDays ?? 1);
  readonly tripDaysMaxValue = computed(() => this.tripDraftFilters().maxDays ?? 60);
  readonly tripAgeStartPercent = computed(() => this.rangePercent(this.tripAgeMinValue(), 18, 100));
  readonly tripAgeEndPercent = computed(() => this.rangePercent(this.tripAgeMaxValue(), 18, 100));
  readonly tripPriceStartPercent = computed(() => this.rangePercent(this.tripPriceMinValue(), 0, this.tripPriceCeiling()));
  readonly tripPriceEndPercent = computed(() => this.rangePercent(this.tripPriceMaxValue(), 0, this.tripPriceCeiling()));
  readonly tripDaysStartPercent = computed(() => this.rangePercent(this.tripDaysMinValue(), 1, 60));
  readonly tripDaysEndPercent = computed(() => this.rangePercent(this.tripDaysMaxValue(), 1, 60));

  readonly showEventViewTabs = computed(
    () =>
      this.authenticated() ||
      this.joinedEventsCount() > 0 ||
      this.myJoinedEventsCount() > 0 ||
      this.suggestedEventsCount() > 0,
  );
  readonly emptyTitle = computed(() => {
    if (this.eventListView() === 'saved') return 'No tienes eventos guardados';
    if (this.eventListView() === 'suggested') return 'No hay eventos sugeridos para tu perfil';
    if (this.eventListView() === 'attended') return 'No tienes eventos asistidos recientes';
    return this.activeSection() === 'events' ? 'No hay eventos en esta vista' : 'Estamos preparando nuevos viajes';
  });
  readonly emptyMessage = computed(() => {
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
  readonly unenrollRequested = output<EventItem>();
  readonly locationRetryRequested = output<void>();

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.tripFiltersOpen()) this.closeTripFilters();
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

  toggleTripInsurance(name: string): void {
    this.tripDraftFilters.update((filters) => ({
      ...filters,
      insurances: filters.insurances.includes(name)
        ? filters.insurances.filter((item) => item !== name)
        : [...filters.insurances, name],
    }));
  }

  setTripRangeBound(kind: 'age' | 'price' | 'days', bound: 'min' | 'max', rawValue: number): void {
    const value = Number(rawValue);
    this.tripDraftFilters.update((filters) => {
      if (kind === 'age') {
        const currentMin = filters.minAge ?? 18;
        const currentMax = filters.maxAge ?? 100;
        const nextMin = bound === 'min' ? Math.min(value, currentMax) : currentMin;
        const nextMax = bound === 'min' ? currentMax : Math.max(value, currentMin);
        return {
          ...filters,
          minAge: nextMin === 18 ? null : nextMin,
          maxAge: nextMax === 100 ? null : nextMax,
          anyAge: false,
        };
      }
      if (kind === 'days') {
        const currentMin = filters.minDays ?? 1;
        const currentMax = filters.maxDays ?? 60;
        const nextMin = bound === 'min' ? Math.min(value, currentMax) : currentMin;
        const nextMax = bound === 'min' ? currentMax : Math.max(value, currentMin);
        return {
          ...filters,
          minDays: nextMin === 1 ? null : nextMin,
          maxDays: nextMax === 60 ? null : nextMax,
        };
      }
      const ceiling = this.tripPriceCeiling();
      const currentMin = filters.minPrice ?? 0;
      const currentMax = filters.maxPrice ?? ceiling;
      const nextMin = bound === 'min' ? Math.min(value, currentMax) : currentMin;
      const nextMax = bound === 'min' ? currentMax : Math.max(value, currentMin);
      return {
        ...filters,
        minPrice: nextMin === 0 ? null : nextMin,
        maxPrice: nextMax >= ceiling ? null : nextMax,
      };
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
  }

  closeShareDialog(): void {
    this.shareEventItem.set(null);
    this.shareEmailOpen.set(false);
    this.shareEmailAddress.set('');
    this.shareEmailSending.set(false);
  }

  shareUrl(): string {
    const event = this.shareEventItem();
    if (!event) return '';
    const path = `/eventos/detalles/${encodeURIComponent(event._id)}`;
    return typeof window === 'undefined' ? path : new URL(path, window.location.origin).toString();
  }

  shareTarget(target: 'whatsapp' | 'telegram' | 'email'): string {
    const title = this.shareEventItem()?.title ?? 'Evento de Plandeando';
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
    const event = this.shareEventItem();
    if (!event || this.shareEmailSending()) return;

    const email = this.shareEmailAddress().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.shareError.set('Escribe una dirección de correo válida.');
      return;
    }

    this.shareEmailSending.set(true);
    this.shareError.set('');
    this.shareNotice.set('');
    try {
      const response = await fetch(`/api/events/${encodeURIComponent(event._id)}/share`, {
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
    const event = this.shareEventItem();
    if (!event || !this.nativeShareSupported) return;
    try {
      await navigator.share({
        title: event.title,
        text: `Descubre este evento en Plandeando: ${event.title}`,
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
