import { DatePipe } from '@angular/common';
import { Component, computed, input, output, signal } from '@angular/core';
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
import { groupEventsByDay } from '../../utils/group-events-by-day';

@Component({
  selector: 'app-events-page',
  imports: [UiButton, UiDialog, DatePipe, EventCard, GroupCollection, PublicEventsHome, RouterLink, TripCard],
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
}
