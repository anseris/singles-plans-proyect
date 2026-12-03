import { Component, computed, inject, OnInit } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { EventCard } from '../../../events/components/event-card/event-card';
import type { EventStatus } from '../../../events/models/event.model';
import type { GroupStatus } from '../../../groups/models/group.model';

@Component({
  selector: 'app-organizer-page',
  imports: [RouterLink, EventCard],
  templateUrl: './organizer-page.html',
  styleUrl: './organizer-page.scss',
})
export class OrganizerPage implements OnInit {
  readonly vm = inject(SinglesPlansFacade);
  private readonly router = inject(Router);
  readonly scheduledCancellations = computed(() =>
    this.vm.myGroups().filter((group) => Boolean(group.subscriptionCancelAt)),
  );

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
      pending: 'Pendiente',
      published: 'Publicado',
      rejected: 'Rechazado',
      cancelled: 'Cancelado',
    }[status] ?? status;
  }
}
