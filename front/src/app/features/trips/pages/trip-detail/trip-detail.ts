import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { RichText } from '../../../../shared/components/rich-text/rich-text';
import { UiButton } from '../../../../shared/design-system';
import { TripsService } from '../../data-access/trips.service';
import type { TripBusStop, TripInsurance, TripItem } from '../../models/trip.model';

type TripDetailTab = 'itinerary' | 'hotel' | 'insurances' | 'bus' | 'more-info' | 'cancellation';

interface TripTab {
  id: TripDetailTab;
  label: string;
  icon: string;
}

@Component({
  selector: 'app-trip-detail',
  imports: [RichText, RouterLink, UiButton],
  templateUrl: './trip-detail.html',
  styleUrl: './trip-detail.scss',
})
export class TripDetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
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
  readonly ageRangeLabel = computed(() => {
    const ageRange = this.trip()?.ageRange;
    return ageRange ? `${ageRange.min}–${ageRange.max} años` : 'Cualquier edad';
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
  readonly hasMoreInfo = computed(() => {
    const moreInfo = this.trip()?.moreInfo;
    return !!moreInfo && !!(moreInfo.offers || moreInfo.includes || moreInfo.excludes);
  });

  readonly tabs = computed<TripTab[]>(() => {
    const trip = this.trip();
    if (!trip) return [];
    const tabs: TripTab[] = [];
    if (this.hasItinerary()) tabs.push({ id: 'itinerary', label: 'Itinerario', icon: 'pi-map' });
    if (this.hasHotel()) tabs.push({ id: 'hotel', label: 'Hotel', icon: 'pi-briefcase' });
    if (this.insurances().length) {
      tabs.push({ id: 'insurances', label: 'Seguros', icon: 'pi-shield' });
    }
    if (this.hasBus()) tabs.push({ id: 'bus', label: 'Autobús', icon: 'pi-users' });
    if (this.hasMoreInfo()) {
      tabs.push({ id: 'more-info', label: 'Más información', icon: 'pi-info-circle' });
    }
    if (trip.cancellationPolicy) {
      tabs.push({ id: 'cancellation', label: 'Cancelación', icon: 'pi-ban' });
    }
    return tabs;
  });
  readonly activeTab = signal<TripDetailTab | null>(null);
  readonly selectedTab = computed<TripDetailTab | null>(() => {
    const tabs = this.tabs();
    const current = this.activeTab();
    return tabs.some((tab) => tab.id === current) ? current : (tabs[0]?.id ?? null);
  });

  readonly openDay = signal(0);
  readonly selectedInsuranceIds = signal<string[]>([]);
  readonly busEnabled = signal(false);
  readonly selectedBusStopIndex = signal<number | null>(null);

  readonly selectedInsurances = computed<TripInsurance[]>(() => {
    const ids = new Set(this.selectedInsuranceIds());
    return this.insurances().filter((insurance) => ids.has(insurance.id));
  });
  readonly selectedBusStop = computed<TripBusStop | null>(() => {
    if (!this.busEnabled()) return null;
    const index = this.selectedBusStopIndex();
    const stops = this.trip()?.bus.stops ?? [];
    return index === null ? null : (stops[index] ?? null);
  });
  readonly insuranceTotal = computed(() =>
    this.selectedInsurances().reduce((total, insurance) => total + insurance.price, 0),
  );
  readonly busTotal = computed(() => this.selectedBusStop()?.price ?? 0);
  readonly totalPrice = computed(
    () => (this.trip()?.price ?? 0) + this.insuranceTotal() + this.busTotal(),
  );
  readonly totalLabel = computed(() => this.formatPrice(this.totalPrice()));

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

  selectTab(tab: TripDetailTab): void {
    this.activeTab.set(tab);
  }

  toggleDay(index: number): void {
    this.openDay.update((current) => (current === index ? -1 : index));
  }

  isInsuranceSelected(id: string): boolean {
    return this.selectedInsuranceIds().includes(id);
  }

  toggleInsurance(id: string): void {
    this.selectedInsuranceIds.update((ids) =>
      ids.includes(id) ? ids.filter((selectedId) => selectedId !== id) : [...ids, id],
    );
  }

  removeInsurance(id: string): void {
    this.selectedInsuranceIds.update((ids) => ids.filter((selectedId) => selectedId !== id));
  }

  toggleBus(event: Event): void {
    const enabled = (event.target as HTMLInputElement).checked;
    this.busEnabled.set(enabled);
    this.selectedBusStopIndex.set(enabled ? 0 : null);
  }

  selectBusStop(index: number): void {
    this.busEnabled.set(true);
    this.selectedBusStopIndex.set(index);
  }

  startBooking(): void {
    const trip = this.trip();
    if (!trip) return;

    const insuranceIds = this.selectedInsuranceIds();
    const busStopIndex = this.selectedBusStopIndex();
    void this.router.navigate(['/viajes/detalles', trip._id, 'inscripcion'], {
      queryParams: {
        ...(insuranceIds.length ? { seguros: insuranceIds.join(',') } : {}),
        ...(this.busEnabled() && busStopIndex !== null ? { autobus: busStopIndex } : {}),
      },
    });
  }

  formatPrice(price: number): string {
    const hasCents = Math.round(price * 100) % 100 !== 0;
    return new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: hasCents ? 2 : 0,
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
