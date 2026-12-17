import { Component, computed, effect, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { EventsPage } from '../events-page/events-page';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { IpGeolocationService } from '../../data-access/ip-geolocation.service';
import { selectFeaturedEvents, selectNearbyEvents } from '../../utils/guest-home-events';

@Component({
  selector: 'app-events-list',
  imports: [EventsPage],
  templateUrl: './events-list.html',
})
export class EventsList {
  readonly vm = inject(SinglesPlansFacade);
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
}
