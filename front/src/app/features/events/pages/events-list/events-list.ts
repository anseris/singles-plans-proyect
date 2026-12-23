import { Component, computed, effect, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { EventsPage } from '../events-page/events-page';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { IpGeolocationService } from '../../data-access/ip-geolocation.service';
import { selectFeaturedEvents, selectNearbyEvents } from '../../utils/guest-home-events';
import { TripsService } from '../../../trips/data-access/trips.service';
import type { RecommendedTrip, TripItem } from '../../../trips/models/trip.model';
import { SpontaneousPlans } from '../../components/spontaneous-plans/spontaneous-plans';

@Component({
  selector: 'app-events-list',
  imports: [EventsPage, SpontaneousPlans],
  templateUrl: './events-list.html',
})
export class EventsList {
  readonly vm = inject(SinglesPlansFacade);
  readonly tripsApi = inject(TripsService);
  readonly favoriteTrips = rxResource({
    params: () => this.vm.activeSection() === 'trips' ? this.vm.user()?.id : undefined,
    stream: () => this.tripsApi.favoriteTrips(),
  });
  readonly savingFavoriteTripId = signal<string | null>(null);
  readonly favoriteTripError = signal('');
  readonly recommendedTrips = rxResource({
    params: () => this.vm.activeSection() === 'trips' ? this.vm.user()?.id : undefined,
    stream: () => this.tripsApi.recommended(),
  });
  readonly savingInterestTripId = signal<string | null>(null);
  readonly recommendationNotice = signal('');
  readonly ipLocation = inject(IpGeolocationService);
  readonly locationName = computed(() => {
    const location = this.ipLocation.location();
    return location?.city || location?.region || location?.country || '';
  });
  readonly nearbyEvents = computed(() => {
    const location = this.ipLocation.location();
    return location ? selectNearbyEvents(this.vm.events(), location) : [];
  });
  readonly featuredEvents = computed(() => selectFeaturedEvents(this.vm.events()));
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly guestLocationEffect = effect(() => {
    if (
      this.vm.initialized() &&
      this.vm.activeSection() === 'events' &&
      !this.vm.user()
    ) {
      void this.ipLocation.load();
    }
  });

  ngOnInit(): void {
    const section = this.route.snapshot.data['section'] as 'events' | 'trips';
    if (this.vm.activeSection() !== section || this.vm.adminView() || this.vm.organizerView()) {
      this.vm.switchSection(section);
    } else if (section === 'trips' || this.vm.user() || this.vm.groupsNeedRefresh()) void this.vm.loadEvents();
    else this.vm.normalizeEventListView();
  }

  openCreateGroup(): void {
    void this.router.navigate(['/grupos/crear']);
  }

  openCreateEvent(groupId?: string): void {
    void this.router.navigate(['/eventos/crear'], { queryParams: groupId ? { grupo: groupId } : undefined });
  }

  retryLocation(): void {
    void this.ipLocation.retry();
  }

  retryFavoriteTrips(): void {
    this.favoriteTripError.set('');
    this.favoriteTrips.reload();
  }

  retryRecommendations(): void {
    this.recommendationNotice.set('');
    this.recommendedTrips.reload();
  }

  async toggleTripInterest(trip: RecommendedTrip): Promise<void> {
    if (!this.vm.user()) {
      this.vm.openAuth('login');
      return;
    }
    if (this.savingInterestTripId() || !this.recommendedTrips.hasValue()) return;
    const userId = this.vm.user()?.id;
    const nextInterested = !trip.interested;
    this.savingInterestTripId.set(trip._id);
    this.recommendationNotice.set('');
    try {
      await firstValueFrom(
        nextInterested ? this.tripsApi.expressInterest(trip._id) : this.tripsApi.removeInterest(trip._id),
      );
      if (this.vm.user()?.id === userId && this.recommendedTrips.hasValue()) {
        this.recommendedTrips.update((items) =>
          items.map((item) => item._id === trip._id ? { ...item, interested: nextInterested } : item),
        );
      }
      this.recommendationNotice.set(nextInterested
        ? 'Guardamos tu interés. Te avisaremos cuando haya novedades del viaje.'
        : 'Has quitado tu interés en este viaje.');
    } catch {
      this.recommendationNotice.set('No se pudo actualizar tu interés. Inténtalo de nuevo.');
    } finally {
      this.savingInterestTripId.set(null);
    }
  }

  async toggleFavoriteTrip(trip: TripItem): Promise<void> {
    if (!this.vm.user()) {
      this.vm.openAuth('login');
      return;
    }
    if (this.savingFavoriteTripId() || !this.favoriteTrips.hasValue()) return;
    const userId = this.vm.user()?.id;
    const isSaved = this.favoriteTrips.value().some((item) => item._id === trip._id);
    this.savingFavoriteTripId.set(trip._id);
    this.favoriteTripError.set('');
    try {
      await firstValueFrom(
        isSaved ? this.tripsApi.removeFavoriteTrip(trip._id) : this.tripsApi.addFavoriteTrip(trip._id),
      );
      if (this.vm.user()?.id === userId && this.favoriteTrips.hasValue()) {
        this.favoriteTrips.update((items) =>
          isSaved
            ? items.filter((item) => item._id !== trip._id)
            : [...items.filter((item) => item._id !== trip._id), trip].sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
        );
      }
    } catch {
      this.favoriteTripError.set('No se pudo actualizar el viaje favorito. Inténtalo de nuevo.');
    } finally {
      this.savingFavoriteTripId.set(null);
    }
  }
}
