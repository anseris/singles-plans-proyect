import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { SearchFilters, SearchResponse } from '../models/search.model';

@Injectable({ providedIn: 'root' })
export class SearchService {
  private readonly http = inject(HttpClient);

  search(filters: SearchFilters): Observable<SearchResponse> {
    let params = new HttpParams()
      .set('type', filters.type)
      .set('page', String(filters.page))
      .set('limit', '12');

    const q = filters.q.trim();
    const city = filters.city.trim();
    if (q) params = params.set('q', q);
    if (city) params = params.set('city', city);
    if (filters.dateFrom) params = params.set('dateFrom', filters.dateFrom);
    if (filters.dateTo) params = params.set('dateTo', filters.dateTo);

    return this.http.get<SearchResponse>('/api/search', { params });
  }
}
