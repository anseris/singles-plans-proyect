import { DatePipe } from '@angular/common';
import { afterRenderEffect, Component, computed, ElementRef, HostListener, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { EventCard } from '../../components/event-card/event-card';
import { EventsService } from '../../data-access/events.service';
import type { EventItem } from '../../models/event.model';
import {
  countActiveEventFilters,
  emptyEventFilters,
  filterEvents,
  type EventFilters,
} from '../../utils/filter-events';
import { groupEventsByDay } from '../../utils/group-events-by-day';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { UiButton } from '../../../../shared/design-system';

type RangeBound = 'min' | 'max';

@Component({
  selector: 'app-all-events',
  imports: [DatePipe, FormsModule, EventCard, RouterLink, UiButton],
  templateUrl: './all-events.html',
  styleUrl: './all-events.scss',
})
export class AllEventsPage {
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('filterTrigger');
  private readonly closeButton = viewChild<ElementRef<HTMLButtonElement>>('filterClose');

  private readonly eventsApi = inject(EventsService);
  readonly vm = inject(SinglesPlansFacade);
  readonly events = signal<EventItem[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly actionError = signal('');
  readonly actionNotice = signal('');

  readonly filtersOpen = signal(false);
  readonly filters = signal<EventFilters>(emptyEventFilters());
  readonly draftFilters = signal<EventFilters>(emptyEventFilters());
  readonly activeFilterCount = computed(() => countActiveEventFilters(this.filters()));
  readonly draftActiveFilterCount = computed(() => countActiveEventFilters(this.draftFilters()));
  readonly draftResultCount = computed(
    () => filterEvents(this.events(), this.draftFilters()).length,
  );
  readonly filteredEvents = computed(() => filterEvents(this.events(), this.filters()));
  readonly groupedEvents = computed(() => groupEventsByDay(this.filteredEvents()));

  readonly ageMinBound = 18;
  readonly ageMaxBound = 100;
  readonly ageMinValue = computed(() => this.draftFilters().minAge ?? this.ageMinBound);
  readonly ageMaxValue = computed(() => this.draftFilters().maxAge ?? this.ageMaxBound);
  readonly ageStartPercent = computed(() =>
    this.rangePercent(this.ageMinValue(), this.ageMinBound, this.ageMaxBound),
  );
  readonly ageEndPercent = computed(() =>
    this.rangePercent(this.ageMaxValue(), this.ageMinBound, this.ageMaxBound),
  );

  readonly priceCeiling = computed(() => {
    const highest = Math.max(0, ...this.events().map((event) => event.price));
    return Math.max(10, Math.ceil(highest / 10) * 10);
  });
  readonly priceMinValue = computed(() => this.draftFilters().minPrice ?? 0);
  readonly priceMaxValue = computed(() => this.draftFilters().maxPrice ?? this.priceCeiling());
  readonly priceStartPercent = computed(() =>
    this.rangePercent(this.priceMinValue(), 0, this.priceCeiling()),
  );
  readonly priceEndPercent = computed(() =>
    this.rangePercent(this.priceMaxValue(), 0, this.priceCeiling()),
  );

  readonly availableLocations = computed(() =>
    this.uniqueValues(this.events().map((event) => event.location)),
  );
  readonly availableMeetingPoints = computed(() =>
    this.uniqueValues(this.events().map((event) => event.meetingPoint?.name)),
  );
  readonly availableGroups = computed(() =>
    this.uniqueValues(this.events().map((event) => event.group?.name)),
  );
  readonly availableInterests = computed(() =>
    this.uniqueValues(this.events().flatMap((event) => event.interests ?? [])),
  );

  constructor() {
    afterRenderEffect((onCleanup) => {
      const close = this.closeButton();
      if (!close) return;
      close.nativeElement.focus();
      onCleanup(() => this.trigger()?.nativeElement.focus());
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      this.events.set(await firstValueFrom(this.eventsApi.publicEvents('events')));
    } catch {
      this.error.set('No se pudieron cargar los eventos. Inténtalo de nuevo.');
    } finally {
      this.loading.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.filtersOpen()) this.closeFilters();
  }

  openFilters(): void {
    if (!this.filtersOpen()) {
      this.draftFilters.set({ ...this.filters(), interests: [...this.filters().interests] });
      this.filtersOpen.set(true);
    } else {
      this.closeFilters();
    }
  }

  closeFilters(): void {
    this.draftFilters.set({ ...this.filters(), interests: [...this.filters().interests] });
    this.filtersOpen.set(false);
  }

  setSearch(value: string): void {
    this.filters.update((filters) => ({ ...filters, search: value }));
    this.draftFilters.update((filters) => ({ ...filters, search: value }));
  }

  setDraft<K extends keyof EventFilters>(key: K, value: EventFilters[K]): void {
    this.draftFilters.update((filters) => ({ ...filters, [key]: value }));
  }

  toggleInterest(interest: string): void {
    this.draftFilters.update((filters) => ({
      ...filters,
      interests: filters.interests.includes(interest)
        ? filters.interests.filter((item) => item !== interest)
        : [...filters.interests, interest],
    }));
  }

  setAgeBound(bound: RangeBound, rawValue: number): void {
    const value = Number(rawValue);
    this.draftFilters.update((filters) => {
      const currentMin = filters.minAge ?? this.ageMinBound;
      const currentMax = filters.maxAge ?? this.ageMaxBound;
      const nextMin = bound === 'min' ? Math.min(value, currentMax) : currentMin;
      const nextMax = bound === 'min' ? currentMax : Math.max(value, currentMin);
      return {
        ...filters,
        minAge: nextMin === this.ageMinBound ? null : nextMin,
        maxAge: nextMax === this.ageMaxBound ? null : nextMax,
      };
    });
  }

  setPriceBound(bound: RangeBound, rawValue: number): void {
    const value = Number(rawValue);
    const ceiling = this.priceCeiling();
    this.draftFilters.update((filters) => {
      const currentMin = filters.minPrice ?? 0;
      const currentMax = filters.maxPrice ?? ceiling;
      const nextMin = bound === 'min' ? Math.min(value, currentMax) : currentMin;
      const nextMax = bound === 'min' ? currentMax : Math.max(value, currentMin);
      return {
        ...filters,
        minPrice: nextMin === 0 ? null : nextMin,
        maxPrice: nextMax >= ceiling ? null : nextMax,
      };
    });
  }

  applyFilters(): void {
    this.filters.set({ ...this.draftFilters(), interests: [...this.draftFilters().interests] });
    this.filtersOpen.set(false);
  }

  clearFilters(): void {
    const empty = emptyEventFilters();
    this.filters.set(empty);
    this.draftFilters.set(empty);
  }

  async unenroll(event: EventItem): Promise<void> {
    this.actionError.set('');
    this.actionNotice.set('');
    const success = await this.vm.unenroll(event);
    if (!success) {
      this.actionError.set(this.vm.error());
      return;
    }
    this.events.update((events) =>
      events.map((item) =>
        item._id === event._id
          ? {
              ...item,
              isEnrolled: false,
              enrolledCount: this.vm.events().find(current => current._id === event._id)?.enrolledCount ?? 0,
            }
          : item,
      ),
    );
    this.actionNotice.set(this.vm.notice());
  }

  private uniqueValues(values: Array<string | undefined | null>): string[] {
    return [...new Set(values.filter((value): value is string => !!value?.trim()))].sort(
      (first, second) => first.localeCompare(second, 'es'),
    );
  }

  private rangePercent(value: number, min: number, max: number): number {
    if (max <= min) return 0;
    return Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  }
}
