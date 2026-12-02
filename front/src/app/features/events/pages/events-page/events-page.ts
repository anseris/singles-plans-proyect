import { DatePipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UiButton } from '../../../../shared/design-system';
import type { EventListView } from '../../../../core/application/singles-plans.facade';
import type { EventItem } from '../../models/event.model';
import type { GroupItem } from '../../../groups/models/group.model';
import { EventCard } from '../../components/event-card/event-card';
import { PublicEventsHome } from '../../components/public-events-home/public-events-home';
import { GroupCollection } from '../../../groups/components/group-collection/group-collection';
import { groupEventsByDay } from '../../utils/group-events-by-day';

@Component({
  selector: 'app-events-page',
  imports: [UiButton, DatePipe, EventCard, GroupCollection, PublicEventsHome, RouterLink],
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
  readonly myJoinedEventsCount = input(0);
  readonly eventListView = input<EventListView>('groups');
  readonly unenrollingEventId = input<string | null>(null);
  readonly nearbyEvents = input<EventItem[]>([]);
  readonly featuredEvents = input<EventItem[]>([]);
  readonly locationName = input('');
  readonly locationLoading = input(false);
  readonly locationError = input('');
  readonly eventsLoading = input(false);
  readonly groupedEvents = computed(() => groupEventsByDay(this.filteredEvents()));
  readonly showEventViewTabs = computed(
    () =>
      this.joinedEventsCount() > 0 ||
      this.myJoinedEventsCount() > 0 ||
      (this.authenticated() && this.suggestedEventsCount() > 0),
  );
  readonly emptyTitle = computed(() => {
    if (this.eventListView() === 'suggested') return 'No hay eventos sugeridos para tu perfil';
    return this.activeSection() === 'events' ? 'No hay eventos en esta vista' : 'Estamos preparando nuevos viajes';
  });
  readonly emptyMessage = computed(() => {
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
  readonly unenrollRequested = output<EventItem>();
  readonly locationRetryRequested = output<void>();

  ownsEvent(event: EventItem): boolean {
    return this.myEvents().some((ownedEvent) => ownedEvent._id === event._id);
  }
}
