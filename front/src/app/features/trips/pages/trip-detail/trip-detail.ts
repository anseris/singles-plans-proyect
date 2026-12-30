import { TripChat } from '../../components/trip-chat/trip-chat';
import { BookingActions } from '../../components/booking-actions/booking-actions';
import { Waitlist } from '../../../../shared/components/waitlist/waitlist';
import { WaitlistService } from '../../../../shared/components/waitlist/waitlist.service';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { departureLabel, isTripFull, isClosed } from '../../models/trip.model';
import { RichText } from '../../../../shared/components/rich-text/rich-text';
import { UiButton, UiDialog } from '../../../../shared/design-system';
import { BookingBadge } from '../../components/booking-badge/booking-badge';
import { TripsService } from '../../data-access/trips.service';
import type {
  TripBusStop,
  TripInsurance,
  TripItem,
  TripRoomOption,
  TripRoomType,
} from '../../models/trip.model';

type TripDetailTab =
  'itinerary' | 'hotel' | 'rooming' | 'insurances' | 'bus' | 'more-info' | 'cancellation';
type TripMoreInfoTab = 'offers' | 'includes' | 'excludes';

interface TripTab {
  id: TripDetailTab;
  label: string;
  icon: string;
}

interface TripInfoTab {
  id: TripMoreInfoTab;
  label: string;
}

interface TripRoomOptionView extends TripRoomOption {
  type: TripRoomType;
  label: string;
}

@Component({
  selector: 'app-trip-detail',
  providers: [WaitlistService],
  imports: [TripChat, BookingActions, DatePipe, Waitlist, RichText, RouterLink, UiButton, UiDialog, BookingBadge],
  templateUrl: './trip-detail.html',
  styleUrl: './trip-detail.scss',
})
export class TripDetailPage {
  readonly departureLabel = departureLabel;
  readonly isClosed = isClosed;
  readonly isTripFull = isTripFull;
  private revision = 0;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly tripsApi = inject(TripsService);

  readonly trip = signal<TripItem | null>(null);
  readonly booking = computed(() => this.tripsApi.bookingFor(this.trip()?._id ?? ''));
  readonly canOpenWall = computed(() =>
    this.booking()?.status === 'active' && Date.parse(this.trip()?.endsAt ?? '') <= Date.now(),
  );
  readonly mine = this.tripsApi.mine;
  readonly cancelOpen = signal(false);
  readonly cancelling = signal(false);
  readonly cancelError = signal('');
  readonly cancelled = signal(false);

  async cancelBooking(): Promise<void> {
    const booking = this.booking();
    if (!booking || this.cancelling()) return;
    this.cancelling.set(true);
    this.cancelError.set('');
    try {
      await firstValueFrom(this.tripsApi.cancel(booking));
      this.cancelOpen.set(false);
      this.cancelled.set(true);
    } catch (error) {
      this.cancelError.set(
        error instanceof HttpErrorResponse && error.status === 401
          ? 'Vuelve a iniciar sesión para cancelar.'
          : 'No se pudo cancelar la reserva. Revisa su estado e inténtalo de nuevo.',
      );
    } finally {
      this.cancelling.set(false);
    }
  }

  readonly loading = signal(true);
  readonly error = signal('');
  readonly interested = signal(false);
  readonly interestLoading = signal(false);
  readonly interestNotice = signal('');

  readonly heroImage = computed(() => this.trip()?.detailImageUrl || this.trip()?.imageUrl || '');
  readonly insurances = computed(() => {
    const trip = this.trip();
    const items = trip?.insurances.length
      ? trip.insurances
      : trip?.insurance
        ? [trip.insurance]
        : [];
    return items.filter((insurance) => !this.isNoInsuranceOption(insurance));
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
  readonly seatsLabel = computed(() => {
    const trip = this.trip();
    if (!trip) return '';
    const left = trip.availableSeats;
    if (isClosed(trip) || trip.operation === 'waitlist') return departureLabel(trip);
    if (left === undefined) return `${trip.capacity} plazas`;
    return left > 0
      ? `${left} de ${trip.capacity} plazas disponibles`
      : `Completo · ${trip.capacity} plazas`;
  });
  readonly transportLabel = computed(() => {
    const trip = this.trip();
    if (!trip) return '';
    const parts: string[] = [];
    if (this.hasBus()) {
      parts.push(
        `Autobús con ${trip.bus.stops.length} ${trip.bus.stops.length === 1 ? 'parada' : 'paradas'}`,
      );
    }
    if (trip.coordinator) parts.push('con coordinador');
    return parts.length ? parts.join(' · ') : 'Transporte no incluido';
  });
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
  readonly roomingEnabled = computed(() => this.trip()?.rooming?.enabled === true);
  readonly singleRoomSupplement = computed(() => this.trip()?.rooming?.single.supplement ?? 0);
  readonly roomOptions = computed<TripRoomOptionView[]>(() => {
    const rooming = this.trip()?.rooming;
    if (!rooming?.enabled) return [];
    return [
      { type: 'shared', label: 'Compartida', ...rooming.shared },
      { type: 'single', label: 'Individual', ...rooming.single },
    ];
  });

  readonly tabs = computed<TripTab[]>(() => {
    const trip = this.trip();
    if (!trip) return [];
    const tabs: TripTab[] = [];
    if (this.hasItinerary()) tabs.push({ id: 'itinerary', label: 'Itinerario', icon: 'pi-map' });
    if (this.hasHotel()) tabs.push({ id: 'hotel', label: 'Hotel', icon: 'pi-briefcase' });
    if (this.roomingEnabled()) {
      tabs.push({ id: 'rooming', label: 'Habitación', icon: 'pi-home' });
    }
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

  readonly moreInfoTabs = computed<TripInfoTab[]>(() => {
    const moreInfo = this.trip()?.moreInfo;
    if (!moreInfo) return [];
    const tabs: TripInfoTab[] = [];
    if (moreInfo.offers) tabs.push({ id: 'offers', label: 'Qué ofrecemos' });
    if (moreInfo.includes) tabs.push({ id: 'includes', label: 'Incluye' });
    if (moreInfo.excludes) tabs.push({ id: 'excludes', label: 'No incluye' });
    return tabs;
  });
  readonly activeMoreInfo = signal<TripMoreInfoTab | null>(null);
  readonly selectedMoreInfo = computed<TripMoreInfoTab | null>(() => {
    const tabs = this.moreInfoTabs();
    const current = this.activeMoreInfo();
    return tabs.some((tab) => tab.id === current) ? current : (tabs[0]?.id ?? null);
  });

  readonly openDay = signal(0);
  readonly selectedInsuranceId = signal<string | null>(null);
  readonly busEnabled = signal(false);
  readonly selectedBusStopIndex = signal<number | null>(null);
  readonly selectedRoomType = signal<TripRoomType | null>(null);

  readonly selectedInsurances = computed<TripInsurance[]>(() => {
    const id = this.selectedInsuranceId();
    if (!id) return [];
    const insurance = this.insurances().find((item) => item.id === id);
    return insurance ? [insurance] : [];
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
  readonly selectedRoomOption = computed(
    () => this.roomOptions().find((option) => option.type === this.selectedRoomType()) ?? null,
  );
  readonly roomTotal = computed(() => this.selectedRoomOption()?.supplement ?? 0);
  readonly totalPrice = computed(
    () => (this.trip()?.price ?? 0) + this.insuranceTotal() + this.busTotal() + this.roomTotal(),
  );
  readonly totalLabel = computed(() => this.formatPrice(this.totalPrice()));

  constructor() {
    (this.route.paramMap ?? of(this.route.snapshot.paramMap)).pipe(takeUntilDestroyed())
      .subscribe(params => void this.loadDeparture(params.get('id')));
  }

  private async loadDeparture(id: string | null) {
    const revision = ++this.revision;
    this.loading.set(true);
    this.trip.set(null);
    this.error.set('');
    this.cancelOpen.set(false);
    this.cancelError.set('');
    this.cancelled.set(false);
    this.interested.set(false);
    this.interestNotice.set('');
    this.activeTab.set(null);
    this.activeMoreInfo.set(null);
    this.openDay.set(0);
    this.selectedInsuranceId.set(null);
    this.selectedBusStopIndex.set(null);
    this.busEnabled.set(false);
    this.selectedRoomType.set(null);
    if (!id) {
      this.error.set('No se encontró el viaje.');
      this.loading.set(false);
      return;
    }

    try {
      const trip = await firstValueFrom(this.tripsApi.getPublic(id));
      if (revision !== this.revision) return;
      this.trip.set(trip);
      void firstValueFrom(this.tripsApi.myInterests())
        .then((ids) => { if (revision === this.revision) this.interested.set(ids.includes(trip._id)); })
        .catch(() => undefined);
    } catch (error) {
      if (revision !== this.revision) return;
      this.error.set(
        error instanceof HttpErrorResponse && error.status === 404
          ? 'No se encontró el viaje.'
          : 'No se pudo cargar el viaje. Inténtalo de nuevo más tarde.',
      );
    } finally {
      if (revision === this.revision) this.loading.set(false);
    }
  }

  selectTab(tab: TripDetailTab): void {
    this.activeTab.set(tab);
  }

  selectMoreInfo(tab: TripMoreInfoTab): void {
    this.activeMoreInfo.set(tab);
  }

  toggleDay(index: number): void {
    this.openDay.update((current) => (current === index ? -1 : index));
  }

  isInsuranceSelected(id: string): boolean {
    return this.selectedInsuranceId() === id;
  }

  selectInsurance(id: string | null): void {
    this.selectedInsuranceId.set(id);
  }

  removeInsurance(id: string): void {
    if (this.selectedInsuranceId() === id) {
      this.selectedInsuranceId.set(null);
    }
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

  selectRoom(type: TripRoomType): void {
    this.selectedRoomType.set(type);
  }

  async toggleInterest(): Promise<void> {
    const trip = this.trip();
    if (!trip || this.interestLoading()) return;
    this.interestLoading.set(true);
    this.interestNotice.set('');
    try {
      if (this.interested()) {
        await firstValueFrom(this.tripsApi.removeInterest(trip._id));
        this.interested.set(false);
        this.interestNotice.set('Has quitado tu interés en esta escapada.');
      } else {
        await firstValueFrom(this.tripsApi.expressInterest(trip._id));
        this.interested.set(true);
        this.interestNotice.set('Interés guardado. Así podremos medir qué escapadas gustan más, sin enviarte spam.');
      }
    } catch (error) {
      this.interestNotice.set(error instanceof HttpErrorResponse && error.status === 401
        ? 'Inicia sesión para guardar tu interés.'
        : 'No se pudo guardar tu interés. Inténtalo de nuevo.');
    } finally {
      this.interestLoading.set(false);
    }
  }

  startBooking(offerId?: string): void {
    const trip = this.trip();
    if (!trip || isClosed(trip) || (trip.operation === 'waitlist' && !offerId)) return;

    const insuranceIds = this.selectedInsurances().map((insurance) => insurance.id);
    const busStopIndex = this.selectedBusStopIndex();
    void this.router.navigate(['/viajes/detalles', trip._id, 'inscripcion'], {
      queryParams: {
        ...(offerId ? { oferta: offerId } : {}),
        ...(insuranceIds.length ? { seguros: insuranceIds.join(',') } : {}),
        ...(this.busEnabled() && busStopIndex !== null ? { autobus: busStopIndex } : {}),
        ...(this.roomingEnabled() && this.selectedRoomType()
          ? { habitacion: this.selectedRoomType() }
          : {}),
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

  private isNoInsuranceOption(insurance: TripInsurance): boolean {
    const name = insurance.name
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return name === 'sin seguro';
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
