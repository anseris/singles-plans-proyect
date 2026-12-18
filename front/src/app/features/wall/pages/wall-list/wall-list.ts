import { DatePipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { UiButton } from '../../../../shared/design-system';
import { EventsService } from '../../../events/data-access/events.service';

@Component({
  selector: 'app-wall-list',
  imports: [DatePipe, RouterLink, UiButton],
  templateUrl: './wall-list.html',
  styleUrl: './wall-list.scss',
})
export class WallListPage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly events = inject(EventsService);
  readonly agenda = rxResource({
    params: () => this.vm.user()?.id,
    stream: () => this.events.myAgenda(),
  });
  readonly walls = computed(() => {
    const now = Date.now();
    return (this.agenda.value() ?? [])
      .filter(
        (plan) =>
          plan.status === 'active' &&
          Date.parse(plan.endsAt) <= now &&
          (plan.kind === 'trip' || plan.checkedIn === true),
      )
      .sort((a, b) => Date.parse(b.endsAt) - Date.parse(a.endsAt));
  });
}
