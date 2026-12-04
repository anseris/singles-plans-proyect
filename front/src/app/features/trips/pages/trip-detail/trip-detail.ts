import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { RichText } from '../../../../shared/components/rich-text/rich-text';
import { TripsService } from '../../data-access/trips.service';
import type { TripItem } from '../../models/trip.model';

@Component({
  selector: 'app-trip-detail',
  imports: [RichText, RouterLink],
  templateUrl: './trip-detail.html',
  styleUrl: './trip-detail.scss',
})
export class TripDetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly tripsApi = inject(TripsService);

  readonly trip = signal<TripItem | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');

  readonly heroImage = computed(() => this.trip()?.detailImageUrl || this.trip()?.imageUrl || '');
  readonly insurances = computed(() => {
    const trip = this.trip();
    if (trip?.insurances.length) return trip.insurances;
    return trip?.insurance ? [trip.insurance] : [];
  });
  readonly dateRange = computed(() => {
    const trip = this.trip();
    if (!trip) return '';
    const start = this.formatDate(trip.startsAt);
    const end = this.formatDate(trip.endsAt);
    return start && end ? `${start} - ${end}` : start || end;
  });
  readonly priceLabel = computed(() => this.formatPrice(this.trip()?.price ?? 0));
  readonly hasItinerary = computed(() => (this.trip()?.itinerary.length ?? 0) > 0);
  readonly hasHotel = computed(() => {
    const hotel = this.trip()?.hotel;
    return !!hotel && !!(hotel.name || hotel.location || hotel.description || hotel.imageUrl);
  });
  readonly hasBus = computed(() => {
    const bus = this.trip()?.bus;
    return !!bus?.enabled && bus.stops.length > 0;
  });

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.error.set('No se encontró el viaje.');
      this.loading.set(false);
      return;
    }

    try {
      this.trip.set(await firstValueFrom(this.tripsApi.getPublic(id)));
    } catch (error) {
      this.error.set(
        error instanceof HttpErrorResponse && error.status === 404
          ? 'No se encontró el viaje.'
          : 'No se pudo cargar el viaje. Inténtalo de nuevo más tarde.',
      );
    } finally {
      this.loading.set(false);
    }
  }

  formatPrice(price: number): string {
    return new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0,
    }).format(price);
  }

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
