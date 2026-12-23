import type {
  BookingAction, BookingChannel, BookingDetails, BookingList,
} from '../models/admin-booking.model';
import type { AdminPayment, AdminPaymentList, PaymentKind } from '../models/admin-payment.model';
import type { CohortReport } from '../models/cohorts.model';
import { HttpClient } from '@angular/common/http';
import type { DepartureChecklist } from '../../trips/models/trip.model';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { AvatarOption } from '../../account/models/avatar-option.model';
import type { AdminReport, ReportedComment, ReportedPost } from '../models/admin-report.model';
import type {
  AdminTrip,
  AdminTripCategory,
  AdminTripInsurancePlan,
  AdminTripSeason,
  CreateAdminTripInput,
} from '../models/admin-trip.model';
import type { TripConversion } from '../../trips/models/trip.model';

export interface AdminUser {
  _id: string;
  name: string;
  email: string;
  location: string;
  role: 'user' | 'admin';
  superusuario: boolean;
  createdAt: string;
  deactivatedAt: string | null;
}

export interface UserList {
  items: AdminUser[];
  pages: number;
  total: number;
}

export interface AdminTripInsuranceInput {
  name: string;
  coverage: string[];
  price: number;
}

@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly http = inject(HttpClient);

  listPayments(kind: PaymentKind, page: number, filters: Record<string, string> = {}) {
    return this.http.get<AdminPaymentList>('/api/admin/payments/' + kind, { params: { page, ...filters } });
  }

  changePayment(kind: PaymentKind, item: AdminPayment, action: 'cancel' | 'archive' | 'restore' | 'delete') {
    return this.http.post('/api/admin/payments/' + kind + '/' + encodeURIComponent(item._id),
      { action, date: item.date });
  }

  checkPayment(kind: PaymentKind, item: AdminPayment) {
    return this.http.post<{ checked: boolean }>(
      '/api/admin/payments/' + kind + '/' + encodeURIComponent(item._id),
      { action: 'check', date: item.date },
    );
  }

  openPaymentChat(kind: PaymentKind, item: AdminPayment) {
    return this.http.post<{ id: string }>(
      '/api/admin/payments/' + kind + '/' + encodeURIComponent(item._id),
      { action: 'chat', date: item.date },
    );
  }

  contactUser(id: string, channel: 'app' | 'notification', message: string) {
    return this.http.post('/api/admin/users/' + encodeURIComponent(id) + '/contact', { channel, message });
  }

  pendingNotificationCount() {
    return this.http.get<{ total: number; support?: number; payments?: { trips: number; events: number } }>('/api/admin/notifications/count');
  }

  listBookings(params: { page?: number; status?: string; paymentMethod?: string; pending?: boolean }) {
    return this.http.get<BookingList>('/api/admin/bookings', { params });
  }

  bookingDetails(id: string) {
    return this.http.get<BookingDetails>('/api/admin/bookings/' + encodeURIComponent(id));
  }

  updateBooking(booking: BookingDetails, action: BookingAction) {
    return this.http.patch('/api/admin/bookings/' + encodeURIComponent(booking._id), {
      action, updatedAt: booking.updatedAt,
    });
  }

  uploadBookingDocument(id: string, file: File, kind: string, name: string) {
    const form = new FormData();
    form.append('kind', kind);
    form.append('name', name);
    form.append('file', file);
    return this.http.post('/api/admin/bookings/' + encodeURIComponent(id) + '/documents', form);
  }

  removeBookingDocument(id: string, documentId: string) {
    return this.http.delete(
      '/api/admin/bookings/' + encodeURIComponent(id) + '/documents/' + encodeURIComponent(documentId),
    );
  }

  contactBooking(id: string, channel: BookingChannel, message: string) {
    return this.http.post<{ message: string }>(
      '/api/admin/bookings/' + encodeURIComponent(id) + '/message',
      { channel, message },
    );
  }

  listUsers(params: { q: string; role: string; status: string; page: number }): Observable<UserList> {
    return this.http.get<UserList>('/api/admin/users', { params });
  }

  reportedPosts() {
    return this.http.get<ReportedPost[]>('/api/admin/posts/reports');
  }

  reviewPost(post: ReportedPost, action: 'keep' | 'remove') {
    return this.http.post<void>('/api/admin/posts/' + post._id + '/review', {
      action, updatedAt: post.updatedAt, reports: post.reports.length,
    });
  }

  reportedComments() {
    return this.http.get<ReportedComment[]>('/api/admin/post-comments/reports');
  }

  reviewComment(comment: ReportedComment, action: 'keep' | 'remove') {
    return this.http.post<void>(
      '/api/admin/posts/' + comment.postId + '/comments/' + comment._id + '/review',
      { action, reports: comment.reports.length, revision: comment.revision },
    );
  }

  listReports(): Observable<AdminReport[]> {
    return this.http.get<AdminReport[]>('/api/admin/reports');
  }

  dismissReport(id: string, adminNote: string): Observable<AdminReport> {
    return this.http.post<AdminReport>(`/api/admin/reports/${encodeURIComponent(id)}/dismiss`, { adminNote });
  }

  messageReportedUser(id: string, message: string): Observable<AdminReport> {
    return this.http.post<AdminReport>(`/api/admin/reports/${encodeURIComponent(id)}/message`, { message });
  }

  deleteReportedUser(id: string): Observable<void> {
    return this.http.post<void>(`/api/admin/reports/${encodeURIComponent(id)}/delete-user`, {});
  }

  listAvatars(): Observable<AvatarOption[]> {
    return this.http.get<AvatarOption[]>('/api/admin/avatars');
  }

  createAvatar(name: string, image: File): Observable<AvatarOption> {
    const body = new FormData();
    body.append('name', name);
    body.append('avatar', image, image.name);
    return this.http.post<AvatarOption>('/api/admin/avatars', body);
  }

  deleteAvatar(id: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/avatars/${encodeURIComponent(id)}`);
  }

  departureOptions() {
    return this.http.get<Pick<AdminTrip, '_id' | 'title' | 'startsAt' | 'seriesId'>[]>('/api/admin/trips?summary=1');
  }

  departureChecklist(id: string) {
    return this.http.get<DepartureChecklist>('/api/admin/trips/' + encodeURIComponent(id) + '/checklist');
  }

  saveChecklist(id: string, checklist: DepartureChecklist) {
    return this.http.put<DepartureChecklist>('/api/admin/trips/' + encodeURIComponent(id) + '/checklist', checklist);
  }

  listTrips(): Observable<AdminTrip[]> {
    return this.http.get<AdminTrip[]>('/api/admin/trips');
  }

  createTrip(input: CreateAdminTripInput): Observable<AdminTrip> {
    return this.http.post<AdminTrip>('/api/admin/trips', input);
  }

  updateTrip(id: string, input: CreateAdminTripInput): Observable<AdminTrip> {
    return this.http.put<AdminTrip>(`/api/admin/trips/${encodeURIComponent(id)}`, input);
  }

  deleteTrip(id: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/trips/${encodeURIComponent(id)}`);
  }

  cohorts() {
    return this.http.get<CohortReport>('/api/admin/cohorts');
  }

  listTripConversions(): Observable<TripConversion[]> {
    return this.http.get<TripConversion[]>('/api/admin/trips/conversions');
  }

  listTripCategories(): Observable<AdminTripCategory[]> {
    return this.http.get<AdminTripCategory[]>('/api/admin/trip-categories');
  }

  createTripCategory(name: string): Observable<AdminTripCategory> {
    return this.http.post<AdminTripCategory>('/api/admin/trip-categories', { name });
  }

  updateTripCategory(id: string, name: string): Observable<AdminTripCategory> {
    return this.http.put<AdminTripCategory>(
      `/api/admin/trip-categories/${encodeURIComponent(id)}`,
      { name },
    );
  }

  deleteTripCategory(id: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/trip-categories/${encodeURIComponent(id)}`);
  }

  listTripSeasons(): Observable<AdminTripSeason[]> {
    return this.http.get<AdminTripSeason[]>('/api/admin/trip-seasons');
  }

  createTripSeason(name: string): Observable<AdminTripSeason> {
    return this.http.post<AdminTripSeason>('/api/admin/trip-seasons', { name });
  }

  updateTripSeason(id: string, name: string): Observable<AdminTripSeason> {
    return this.http.put<AdminTripSeason>(
      `/api/admin/trip-seasons/${encodeURIComponent(id)}`,
      { name },
    );
  }

  deleteTripSeason(id: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/trip-seasons/${encodeURIComponent(id)}`);
  }

  listTripInsurances(): Observable<AdminTripInsurancePlan[]> {
    return this.http.get<AdminTripInsurancePlan[]>('/api/admin/trip-insurances');
  }

  createTripInsurance(input: AdminTripInsuranceInput): Observable<AdminTripInsurancePlan> {
    return this.http.post<AdminTripInsurancePlan>('/api/admin/trip-insurances', input);
  }

  updateTripInsurance(
    id: string,
    input: AdminTripInsuranceInput,
  ): Observable<AdminTripInsurancePlan> {
    return this.http.put<AdminTripInsurancePlan>(
      `/api/admin/trip-insurances/${encodeURIComponent(id)}`,
      input,
    );
  }

  deleteTripInsurance(id: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/trip-insurances/${encodeURIComponent(id)}`);
  }
}
