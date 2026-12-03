import { Component, ElementRef, input, output, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UiButton } from '../../../../shared/design-system';
import type { EventItem } from '../../models/event.model';
import { EventCard } from '../event-card/event-card';

@Component({
  selector: 'app-public-events-home',
  imports: [RouterLink, UiButton, EventCard],
  templateUrl: './public-events-home.html',
  styleUrl: './public-events-home.scss',
})
export class PublicEventsHome {
  private readonly nearbyCarousel = viewChild<ElementRef<HTMLElement>>('nearbyCarousel');
  private readonly featuredCarousel = viewChild<ElementRef<HTMLElement>>('featuredCarousel');
  readonly nearbyEvents = input.required<EventItem[]>();
  readonly featuredEvents = input.required<EventItem[]>();
  readonly locationName = input.required<string>();
  readonly locationLoading = input.required<boolean>();
  readonly locationError = input.required<string>();
  readonly eventsLoading = input.required<boolean>();
  readonly favoriteEvents = input<EventItem[]>([]);
  readonly savingFavoriteEventId = input<string | null>(null);
  readonly favoriteError = input('');
  readonly registerRequested = output<void>();
  readonly locationRetryRequested = output<void>();
  readonly favoriteToggleRequested = output<EventItem>();
  readonly shareRequested = output<EventItem>();

  isFavorite(event: EventItem): boolean {
    return this.favoriteEvents().some((favorite) => favorite._id === event._id);
  }

  scrollCarousel(carousel: 'nearby' | 'featured', direction: -1 | 1): void {
    const element =
      carousel === 'nearby'
        ? this.nearbyCarousel()?.nativeElement
        : this.featuredCarousel()?.nativeElement;
    if (element) {
      element.scrollBy({ left: direction * element.clientWidth * 0.8, behavior: 'smooth' });
    }
  }
}
