import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';
import { SearchService } from '../../data-access/search.service';
import type { SearchFilters, SearchKind, SearchResultItem } from '../../models/search.model';

const SEARCH_KINDS: SearchKind[] = ['all', 'events', 'groups', 'trips'];

function parseKind(value: string | null): SearchKind {
  return SEARCH_KINDS.includes((value as SearchKind) ?? 'all') ? (value as SearchKind) : 'all';
}

function parsePage(value: string | null): number {
  const page = Number(value ?? '1');
  return Number.isInteger(page) && page > 0 ? page : 1;
}

@Component({
  selector: 'app-search-page',
  imports: [RouterLink],
  templateUrl: './search-page.html',
  styleUrl: './search-page.scss',
})
export class SearchPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly searchService = inject(SearchService);

  readonly filters = toSignal(
    this.route.queryParamMap.pipe(
      map((params): SearchFilters => ({
        q: params.get('q') ?? '',
        type: parseKind(params.get('type')),
        city: params.get('city') ?? '',
        dateFrom: params.get('dateFrom') ?? '',
        dateTo: params.get('dateTo') ?? '',
        page: parsePage(params.get('page')),
      })),
    ),
    {
      initialValue: { q: '', type: 'all', city: '', dateFrom: '', dateTo: '', page: 1 } as SearchFilters,
    },
  );

  readonly results = rxResource({
    params: () => this.filters(),
    stream: ({ params }) => this.searchService.search(params),
  });

  readonly items = computed(() => this.results.value()?.items ?? []);
  readonly total = computed(() => this.results.value()?.total ?? 0);
  readonly pages = computed(() => this.results.value()?.pages ?? 0);
  readonly page = computed(() => this.results.value()?.page ?? this.filters().page);

  submit(form: HTMLFormElement): void {
    const data = new FormData(form);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        q: String(data.get('q') ?? '').trim() || null,
        type: String(data.get('type') ?? 'all'),
        city: String(data.get('city') ?? '').trim() || null,
        dateFrom: String(data.get('dateFrom') ?? '') || null,
        dateTo: String(data.get('dateTo') ?? '') || null,
        page: 1,
      },
    });
  }

  goToPage(page: number): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ...this.route.snapshot.queryParams, page },
      queryParamsHandling: 'merge',
    });
  }

  clear(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { type: 'all', page: 1 } });
  }

  kindLabel(kind: SearchResultItem['kind']): string {
    if (kind === 'event') return 'Evento';
    if (kind === 'trip') return 'Viaje';
    return 'Grupo';
  }

  linkFor(item: SearchResultItem): any[] {
    if (item.kind === 'event') return ['/eventos/detalles', item._id];
    if (item.kind === 'trip') return ['/viajes/detalles', item._id];
    return ['/grupos', item._id];
  }

  titleFor(item: SearchResultItem): string {
    return item.kind === 'group' ? item.name : item.title;
  }

  locationFor(item: SearchResultItem): string {
    if (item.kind === 'group') return item.city || 'Sin ciudad';
    if (item.kind === 'trip') return item.destination || 'Sin destino';
    return item.location || 'Sin ubicación';
  }

  dateFor(item: SearchResultItem): string | null {
    if (item.kind === 'group') return null;
    const value = item.startsAt;
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(date);
  }

  descriptionFor(item: SearchResultItem): string {
    const raw = item.description ?? '';
    return raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
  }
}
