import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { TripBookingInput, TripBookingResult, TripItem } from '../models/trip.model';

@Injectable({ providedIn: 'root' })
export class TripsService {
  private readonly http = inject(HttpClient);

  listPublic(): Observable<TripItem[]> {
    return this.http.get<TripItem[]>('/api/trips');
  }

  getPublic(id: string): Observable<TripItem> {
    return this.http.get<TripItem>(`/api/trips/${encodeURIComponent(id)}`);
  }

  book(id: string, input: TripBookingInput): Observable<TripBookingResult> {
    return this.http.post<TripBookingResult>(
      `/api/trips/${encodeURIComponent(id)}/bookings`,
      input,
    );
  }
}
