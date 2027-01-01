import { filterBounds, filterOptions } from '../../../../shared/utils/filter-options';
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
  private readonly options = computed(() =>
    filterOptions(this.events(), this.draftFilters(), emptyEventFilters(), filterEvents),
  );
  readonly draftResultCount = computed(() => this.options().matches.length);
  readonly hasAvailable = computed(() =>
    this.options().matches.some(event => event.capacity > (event.enrolledCount ?? 0)),
  );
  readonly availableTimes = computed(() =>
    new Set(this.options().except('timeOfDay').map(event => event.timeOfDay ?? 'afternoon')),
  );
  readonly dateBounds = computed(() => {
    const dates = this.options().except('fromDate', 'toDate')
      .map(event => new Date(event.startsAt).toISOString().slice(0, 10)).sort();
    return { min: dates[0] ?? null, max: dates.at(-1) ?? null };
  });
  readonly filteredEvents = computed(() => filterEvents(this.events(), this.filters()));
  readonly groupedEvents = computed(() => groupEventsByDay(this.filteredEvents()));

  readonly ageBounds = computed(() => {
    const events = this.options().except('minAge', 'maxAge');
    const { minAge, maxAge } = this.draftFilters();
    return filterBounds({
      min: events.length ? Math.min(...events.map(e => e.ageRange?.min ?? 18)) : 18,
      max: events.length ? Math.max(...events.map(e => e.ageRange?.max ?? 100)) : 100,
    }, minAge, maxAge);
  });
  readonly priceBounds = computed(() => {
    const prices = this.options().except('minPrice', 'maxPrice').map(e => e.price);
    const { minPrice, maxPrice } = this.draftFilters();
    return filterBounds({
      min: prices.length ? Math.min(...prices) : 0,
      max: prices.length ? Math.max(...prices) : 0,
    }, minPrice, maxPrice);
  });
  readonly ageMinValue = computed(() => this.draftFilters().minAge ?? this.ageBounds().min);
  readonly ageMaxValue = computed(() => this.draftFilters().maxAge ?? this.ageBounds().max);
  readonly ageStartPercent = computed(() => this.rangePercent(this.ageMinValue(), this.ageBounds()));
  readonly ageEndPercent = computed(() => this.rangePercent(this.ageMaxValue(), this.ageBounds()));
  readonly priceMinValue = computed(() => this.draftFilters().minPrice ?? this.priceBounds().min);
  readonly priceMaxValue = computed(() => this.draftFilters().maxPrice ?? this.priceBounds().max);
  readonly priceStartPercent = computed(() => this.rangePercent(this.priceMinValue(), this.priceBounds()));
  readonly priceEndPercent = computed(() => this.rangePercent(this.priceMaxValue(), this.priceBounds()));

  readonly availableLocations = computed(() =>
    this.uniqueValues(this.options().except('location').map(event => event.location)),
  );
  readonly availableMeetingPoints = computed(() =>
    this.uniqueValues(this.options().except('meetingPoint').map(event => event.meetingPoint?.name)),
  );
  readonly availableGroups = computed(() =>
    this.uniqueValues(this.options().except('group').map(event => event.group?.name)),
  );
  readonly availableInterests = computed(() =>
    this.uniqueValues([
      ...this.draftFilters().interests,
      ...this.options().except('interests').flatMap(event => event.interests ?? []),
    ]),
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

  setRange(kind: 'age' | 'price', bound: RangeBound, value: number): void {
    const [low, high] = kind === 'age' ? ['minAge', 'maxAge'] as const : ['minPrice', 'maxPrice'] as const;
    const range = kind === 'age' ? this.ageBounds() : this.priceBounds();
    this.draftFilters.update(filters => {
      if (bound === 'min') {
        const min = Math.min(value, filters[high] ?? range.max);
        return { ...filters, [low]: min <= range.min ? null : min };
      }
      const max = Math.max(value, filters[low] ?? range.min);
      return { ...filters, [high]: max >= range.max ? null : max };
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

  private rangePercent(value: number, { min, max }: { min: number; max: number }): number {
    if (max <= min) return 0;
    return Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  }
}
