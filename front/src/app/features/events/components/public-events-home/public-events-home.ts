import { Component, input, output } from '@angular/core';
import { UiButton } from '../../../../shared/design-system';
import type { EventItem } from '../../models/event.model';
import { EventCard } from '../event-card/event-card';

@Component({
  selector: 'app-public-events-home',
  imports: [UiButton, EventCard],
  templateUrl: './public-events-home.html',
  styleUrl: './public-events-home.scss',
})
export class PublicEventsHome {
  readonly nearbyEvents = input.required<EventItem[]>();
  readonly featuredEvents = input.required<EventItem[]>();
  readonly locationName = input.required<string>();
  readonly locationLoading = input.required<boolean>();
  readonly locationError = input.required<string>();
  readonly eventsLoading = input.required<boolean>();
  readonly registerRequested = output<void>();
  readonly locationRetryRequested = output<void>();
}
