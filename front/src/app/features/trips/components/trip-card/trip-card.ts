import { BookingBadge } from '../booking-badge/booking-badge';
import { TripsService } from '../../data-access/trips.service';
import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { departureLabel, isClosed, type TripItem } from '../../models/trip.model';

@Component({
  selector: 'app-trip-card',
  imports: [RouterLink, BookingBadge],
  templateUrl: './trip-card.html',
  styleUrl: './trip-card.scss',
})
export class TripCard {
  readonly departureLabel = departureLabel;
  readonly isClosed = isClosed;
  private readonly trips = inject(TripsService);
  readonly booking = computed(() => this.trips.bookingFor(this.trip()._id));
  readonly trip = input.required<TripItem>();
  readonly full = computed(() => {
    const { availableSeats, capacity, bookedCount } = this.trip();
    return (availableSeats ?? capacity - (bookedCount ?? 0)) <= 0;
  });
  readonly isFavorite = input(false);
  readonly favoriteDisabled = input(false);
  readonly favoriteToggleRequested = output<TripItem>();
  readonly shareRequested = output<TripItem>();

  readonly dateRange = computed(() => {
    const start = this.formatDate(this.trip().startsAt);
    const end = this.formatDate(this.trip().endsAt);
    return start && end ? `${start} - ${end}` : start || end;
  });

  readonly priceLabel = computed(() =>
    new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0,
    }).format(this.trip().price),
  );
  readonly hasBus = computed(() => this.trip().bus?.enabled ?? false);
  readonly attendeesLabel = computed(() => {
    const count = this.trip().bookedCount ?? 0;
    return count === 1 ? '1 persona apuntada' : `${count} personas apuntadas`;
  });
  readonly hasCoordinator = computed(() => this.trip().coordinator ?? false);

  private formatDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(date);
  }
}
