import {
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { UiButton } from '../../../../shared/design-system';
import type { GroupItem } from '../../models/group.model';
import {
  countActiveGroupFilters,
  emptyGroupFilters,
  filterGroups,
  type GroupFilters,
} from '../../utils/filter-groups';

@Component({
  selector: 'app-group-collection',
  imports: [FormsModule, UiButton, RouterLink],
  templateUrl: './group-collection.html',
  styleUrl: './group-collection.scss',
})
export class GroupCollection {
  private readonly router = inject(Router);
  readonly myGroups = input.required<GroupItem[]>();
  readonly allGroups = input.required<GroupItem[]>();
  readonly authenticated = input.required<boolean>();
  readonly canCreateAnyEvent = input(false);
  readonly loading = input(false);
  readonly error = input('');
  readonly joinNotice = input('');
  readonly membershipsOnly = input(false);
  readonly displayMode = input<'carousel' | 'all'>('carousel');
  readonly activeSection = input<'events' | 'trips'>('events');
  readonly interestGroups = input<GroupItem[]>([]);
  readonly suggestedGroups = input<GroupItem[]>([]);
  readonly selectedTab = signal<'suggested' | 'mine' | null>(null);
  readonly personalGroups = computed(() => {
    const groups = new Map(
      [...this.myGroups(), ...this.interestGroups()].map((group) => [group._id, group]),
    );
    return [...groups.values()];
  });
  readonly visibleTab = computed(() => {
    const selected = this.selectedTab();
    if (selected === 'suggested' && this.suggestedGroups().length > 0) return 'suggested';
    if (selected === 'mine' && this.personalGroups().length > 0) return 'mine';
    return this.personalGroups().length > 0 ? 'mine' : 'suggested';
  });

  readonly filtersOpen = signal(false);
  readonly filters = signal<GroupFilters>(emptyGroupFilters());
  readonly draftFilters = signal<GroupFilters>(emptyGroupFilters());
  readonly activeFilterCount = computed(() => countActiveGroupFilters(this.filters()));
  readonly draftActiveFilterCount = computed(() => countActiveGroupFilters(this.draftFilters()));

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

  private readonly sourceGroups = computed(() => {
    if (this.displayMode() === 'all') return this.allGroups();
    if (!this.authenticated()) return this.allGroups();
    return this.visibleTab() === 'suggested' ? this.suggestedGroups() : this.personalGroups();
  });
  readonly visibleGroups = computed(() =>
    this.displayMode() === 'all' || this.filters().search
      ? filterGroups(this.sourceGroups(), this.filters())
      : this.sourceGroups(),
  );
  readonly draftResultCount = computed(
    () => filterGroups(this.sourceGroups(), this.draftFilters()).length,
  );
  readonly availableCities = computed(() =>
    this.uniqueValues(this.allGroups().map((group) => group.city)),
  );
  readonly availableInterests = computed(() =>
    this.uniqueValues(this.allGroups().flatMap((group) => group.interests ?? [])),
  );

  readonly showCarouselControls = computed(
    () => this.displayMode() === 'carousel' && this.visibleGroups().length > 2,
  );
  readonly carousel = viewChild<ElementRef<HTMLDivElement>>('groupCarousel');
  readonly createRequested = output<void>();
  readonly loginRequested = output<void>();
  readonly groupSelected = output<GroupItem>();
  readonly eventRequested = output<GroupItem>();
  readonly joinRequested = output<GroupItem>();

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.filtersOpen()) this.closeFilters();
  }

  openFilters(): void {
    this.draftFilters.set({ ...this.filters(), interests: [...this.filters().interests] });
    this.filtersOpen.set(true);
  }

  closeFilters(): void {
    this.draftFilters.set({ ...this.filters(), interests: [...this.filters().interests] });
    this.filtersOpen.set(false);
  }

  setSearch(value: string): void {
    this.filters.update((filters) => ({ ...filters, search: value }));
    this.draftFilters.update((filters) => ({ ...filters, search: value }));
  }

  setDraft<K extends keyof GroupFilters>(key: K, value: GroupFilters[K]): void {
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

  setAgeBound(bound: 'min' | 'max', rawValue: number): void {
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

  applyFilters(): void {
    this.filters.set({ ...this.draftFilters(), interests: [...this.draftFilters().interests] });
    this.filtersOpen.set(false);
  }

  clearFilters(): void {
    const empty = emptyGroupFilters();
    this.filters.set(empty);
    this.draftFilters.set(empty);
  }

  isOwnGroup(group: GroupItem): boolean {
    return (
      this.canCreateAnyEvent() || this.myGroups().some((ownGroup) => ownGroup._id === group._id)
    );
  }

  isInterestGroup(group: GroupItem): boolean {
    return this.interestGroups().some((interestGroup) => interestGroup._id === group._id);
  }

  selectTab(tab: 'suggested' | 'mine'): void {
    this.selectedTab.set(tab);
    this.carousel()?.nativeElement.scrollTo({ left: 0, behavior: 'smooth' });
  }

  scrollGroups(direction: -1 | 1): void {
    const carousel = this.carousel()?.nativeElement;
    if (!carousel) return;
    carousel.scrollBy({ left: direction * carousel.clientWidth * 0.8, behavior: 'smooth' });
  }

  groupInitial(name: string): string {
    return name.trim().charAt(0).toLocaleUpperCase('es-ES') || '?';
  }

  stars(rating: number): string {
    const rounded = Math.round(rating);
    return '★★★★★'.slice(0, rounded) + '☆☆☆☆☆'.slice(0, 5 - rounded);
  }

  ratingAverageLabel(group: GroupItem): string {
    return (group.ratingAverage ?? 0).toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }

  openReviews(group: GroupItem, event: MouseEvent): void {
    event.stopPropagation();
    void this.router.navigate(['/grupos', group._id, 'resenas']);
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
