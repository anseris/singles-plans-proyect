import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { whileVisible } from '../../../core/visible-polling';
import { Subject, merge, switchMap, tap, timer } from 'rxjs';
import type { Observable } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';

interface TripRoom {
  participants: { id: string; name: string; avatarUrl: string; mine: boolean }[];
  messages: { _id: string; content: string; createdAt: string; sender: string }[];
}

export interface ReservationCopy {
  title: string;
  sections: { title: string; rows: { label: string; value: string }[] }[];
}

interface MyBooking {
  _id: string;
  chatOptIn?: boolean;
  trip: string;
  status: 'active' | 'pre_reserved';
  updatedAt: string;
  totalPrice: number;
}
import type {
  TravelerReservation,
  TravelerReservationSummary,
  TripBookingInput,
  TripBookingResult,
  TripConversion,
  TripItem,
} from '../models/trip.model';

export interface PaymentNotice {
  id: string;
  title: string;
  read: boolean;
  message?: string;
  coorganizerInvite?: boolean;
  followRequest?: boolean;
  followActivity?: boolean;
  announcement?: boolean;
  waitlist?: boolean;
  wallPost?: boolean;
  support?: boolean;
  reservationId?: string;
  tripId?: string;
  cancelled?: boolean;
  eventId?: string;
  booking?: {
    policy?: string;
    name: string;
    startsAt?: string;
    total: number;
    stop?: string;
    insurances: string[];
  };
}

@Injectable({ providedIn: 'root' })
export class TripsService {
  private readonly http = inject(HttpClient);

  private readonly auth = inject(AuthService);
  readonly changes = new Subject<void>();
  readonly mine = rxResource({
    params: () => this.auth.user()?.id,
    stream: () =>
      whileVisible(merge(timer(0, 30000), this.changes).pipe(
        switchMap(() => this.http.get<MyBooking[]>('/api/trips/mine/bookings')),
      )),
  });

  tripChat(id: string, messages: boolean) {
    return this.http.get<TripRoom>('/api/trips/' + encodeURIComponent(id) + '/chat', {
      params: { messages: messages ? '1' : '0' },
    });
  }

  contactOrganizer(id: string, message: string) {
    return this.http.post('/api/trips/' + encodeURIComponent(id) + '/contact', { message });
  }

  bookingFor(id: string) {
    return this.mine.hasValue() ? this.mine.value().find((b) => b.trip === id) : undefined;
  }

  private removeBooking(id: string) {
    if (this.mine.hasValue()) {
      this.mine.update((items) => items?.filter((item) => item.trip !== id));
    }
    this.changes.next();
  }

  cancel(booking: MyBooking) {
    return this.http
      .post('/api/trips/' + encodeURIComponent(booking.trip) + '/bookings/cancel', {
        updatedAt: booking.updatedAt,
      })
      .pipe(tap(() => this.removeBooking(booking.trip)));
  }

  receipts() {
    return this.http.get<PaymentNotice[]>('/api/receipts');
  }

  receiptAction(id: string, action: 'read' | 'cancel') {
    return this.http.post(`/api/receipts/${encodeURIComponent(id)}/${action}`, {}).pipe(
      tap(() => {
        if (action === 'cancel') this.changes.next();
      }),
    );
  }

  reservations(): Observable<TravelerReservationSummary[]> {
    return this.http.get<TravelerReservationSummary[]>('/api/trips/mine/reservations');
  }

  favoriteTrips(): Observable<TripItem[]> {
    return this.http.get<TripItem[]>('/api/trips/favorites');
  }

  addFavoriteTrip(id: string): Observable<void> {
    return this.http.post<void>(`/api/trips/${encodeURIComponent(id)}/favorite`, {});
  }

  removeFavoriteTrip(id: string): Observable<void> {
    return this.http.delete<void>(`/api/trips/${encodeURIComponent(id)}/favorite`);
  }

  setTask(id: string, taskId: string, done: boolean) {
    return this.http.patch('/api/trips/mine/reservations/' + encodeURIComponent(id) +
      '/tasks/' + encodeURIComponent(taskId), { done });
  }

  reservationDetails(id: string) {
    return this.http.get<ReservationCopy>('/api/trips/mine/reservations/' + encodeURIComponent(id) + '/details');
  }

  reservationPdf(id: string) {
    return this.http.get('/api/trips/mine/reservations/' + encodeURIComponent(id) + '/pdf', { responseType: 'blob' });
  }

  emailReservation(id: string) {
    return this.http.post<void>('/api/trips/mine/reservations/' + encodeURIComponent(id) + '/email', {});
  }

  reservation(id: string): Observable<TravelerReservation> {
    return this.http.get<TravelerReservation>(
      '/api/trips/mine/reservations/' + encodeURIComponent(id),
    );
  }

  reservationDocument(id: string, documentId: string): Observable<Blob> {
    return this.http.get(
      '/api/trips/mine/reservations/' +
        encodeURIComponent(id) +
        '/documents/' +
        encodeURIComponent(documentId),
      { responseType: 'blob' },
    );
  }

  myTripCounts() {
    return this.http.get<{ upcoming: number; past: number }>('/api/trips/mine/trips', {
      params: { period: 'counts' },
    });
  }

  myTrips(period: 'upcoming' | 'past'): Observable<TripItem[]> {
    return this.http.get<TripItem[]>('/api/trips/mine/trips', { params: { period } });
  }

  listPublic(): Observable<TripItem[]> {
    return this.http.get<TripItem[]>('/api/trips');
  }

  getPublic(id: string): Observable<TripItem> {
    return this.http.get<TripItem>(`/api/trips/${encodeURIComponent(id)}`);
  }

  book(id: string, input: TripBookingInput): Observable<TripBookingResult> {
    return this.http
      .post<TripBookingResult>(`/api/trips/${encodeURIComponent(id)}/bookings`, input)
      .pipe(tap(() => this.changes.next()));
  }

  myInterests(): Observable<string[]> {
    return this.http.get<string[]>('/api/trips/interests');
  }

  expressInterest(id: string): Observable<void> {
    return this.http.post<void>(`/api/trips/${encodeURIComponent(id)}/interest`, {});
  }

  removeInterest(id: string): Observable<void> {
    return this.http.delete<void>(`/api/trips/${encodeURIComponent(id)}/interest`);
  }

  conversions(): Observable<TripConversion[]> {
    return this.http.get<TripConversion[]>('/api/admin/trips/conversions');
  }
}
