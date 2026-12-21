import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { PerformancePanel } from './performance-panel';
import { EventCard } from '../../../events/components/event-card/event-card';
import type { EventStatus } from '../../../events/models/event.model';
import type { GroupStatus } from '../../../groups/models/group.model';

type OrganizerEventsTab = 'upcoming' | 'past' | 'drafts' | 'rejected';

@Component({
  selector: 'app-organizer-page',
  imports: [RouterLink, EventCard, PerformancePanel],
  templateUrl: './organizer-page.html',
  styleUrl: './organizer-page.scss',
})
export class OrganizerPage implements OnInit {
  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap);
  readonly section = computed(() => this.params()?.get('seccion'));
  readonly vm = inject(SinglesPlansFacade);
  private readonly router = inject(Router);
  readonly scheduledCancellations = computed(() =>
    this.vm.myGroups().filter((group) => Boolean(group.subscriptionCancelAt)),
  );
  readonly eventsTab = signal<OrganizerEventsTab>('upcoming');
  readonly upcomingEvents = computed(() => {
    const now = Date.now();
    return this.vm
      .myEvents()
      .filter((event) => Date.parse(event.endsAt) >= now)
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  });
  readonly pastEvents = computed(() => {
    const now = Date.now();
    return this.vm
      .myEvents()
      .filter((event) => Date.parse(event.endsAt) < now)
      .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  });
  readonly draftEvents = computed(() =>
    this.vm
      .myEvents()
      .filter((event) => event.status === 'draft')
      .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt)),
  );
  readonly rejectedEvents = computed(() =>
    this.vm
      .myEvents()
      .filter((event) => event.status === 'rejected')
      .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt)),
  );
  readonly visibleEvents = computed(() => {
    switch (this.eventsTab()) {
      case 'past':
        return this.pastEvents();
      case 'drafts':
        return this.draftEvents();
      case 'rejected':
        return this.rejectedEvents();
      default:
        return this.upcomingEvents();
    }
  });

  async ngOnInit(): Promise<void> {
    if (!(await this.vm.enterOrganizerView())) {
      await this.router.navigate(['/eventos']);
    }
  }

  createEvent(): void {
    if (!this.vm.myGroups().length) {
      void this.router.navigate(['/grupos/crear']);
      return;
    }
    this.vm.openCreateEvent();
    void this.router.navigate(['/eventos/crear']);
  }

  groupStatus(status?: GroupStatus): string {
    return status === 'cancelled' ? 'Cancelado' : 'Activo';
  }

  formatCancellationDate(value: string | null | undefined): string {
    const date = new Date(value ?? '');
    if (Number.isNaN(date.getTime())) return 'fecha no disponible';
    return new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }

  eventStatus(status: EventStatus): string {
    return {
      draft: 'Borrador',
      pending: 'Pendiente',
      published: 'Publicado',
      rejected: 'Rechazado',
      cancelled: 'Cancelado',
      archived: 'Archivado',
    }[status] ?? status;
  }
}
