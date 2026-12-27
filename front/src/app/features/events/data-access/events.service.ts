import type { OrganizerPerformance } from '../../organizer/models/performance.model';
import type { AgendaItem } from '../../account/pages/agenda/agenda-ics';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, Subject, tap } from 'rxjs';
import type { AttendanceOptions, EnrollmentAnswer, EventPermissions, EventTeam, EventAttendee, EventCreateInput, EventDetails, EventItem } from '../models/event.model';
import type { EventReviewItem, EventReviewsResponse } from '../../groups/models/group.model';

@Injectable({ providedIn: 'root' })
export class EventsService {
  private readonly http = inject(HttpClient);
  readonly invitationAccepted = new Subject<string>();

  publicEvents(section: 'events' | 'trips'): Observable<EventItem[]> {
    const params = new HttpParams().set('section', section);
    return this.http.get<EventItem[]>('/api/events', { params });
  }

  adminEvents(): Observable<EventItem[]> {
    return this.http.get<EventItem[]>('/api/admin/events');
  }

  organizerPerformance(from: string, until: string) {
    return this.http.get<OrganizerPerformance>('/api/events/mine/performance', { params: { from, until } });
  }

  myAgenda() {
    return this.http.get<AgendaItem[]>('/api/events/mine/agenda');
  }

  myEvents(): Observable<{ created: EventItem[]; enrolled: EventItem[] }> {
    return this.http.get<{ created: EventItem[]; enrolled: EventItem[] }>('/api/events/mine');
  }

  favoriteEvents(): Observable<EventItem[]> {
    return this.http.get<EventItem[]>('/api/events/favorites');
  }

  addFavoriteEvent(id: string): Observable<void> {
    return this.http.post<void>(`/api/events/${id}/favorite`, {});
  }

  removeFavoriteEvent(id: string): Observable<void> {
    return this.http.delete<void>(`/api/events/${id}/favorite`);
  }

  eventDetails(id: string): Observable<EventDetails> {
    return this.http.get<EventDetails>(`/api/events/${id}/details`);
  }

  announce(id: string, message: string) {
    return this.http.post<{ message: string }>(`/api/events/${id}/announcements`, { message });
  }

  checkIn(id: string, user: string, checkedIn: boolean, absent = false) {
    return this.http.patch<{ message: string }>(`/api/events/${id}/attendees/${user}`, { checkedIn, absent });
  }

  removeAttendee(id: string, user: string) {
    return this.http.delete<{ message: string }>(`/api/events/${id}/attendees/${user}`);
  }

  creationCandidates(q: string, page: number) {
    return this.http.get<Pick<EventTeam, 'candidates' | 'hasMore'>>(
      '/api/events/coorganizer-candidates', { params: { q, page } },
    );
  }

  private eventPayload(event: Partial<EventItem> | EventCreateInput) {
    if (!event.invitations) return event;
    return {
      ...event,
      invitations: event.invitations.map(({ id, attendees, announcements }) => ({
        id, attendees, announcements,
      })),
    };
  }

  eventTeam(id: string, q = '', page = 1) {
    return this.http.get<EventTeam | null>(`/api/events/${id}/coorganizers`, { params: { q, page } });
  }

  invite(id: string, user: string, permissions: EventPermissions) {
    return this.http.post<{ message: string }>(`/api/events/${id}/coorganizers/${user}`, permissions);
  }

  revoke(id: string, invitation: string) {
    return this.http.delete<{ message: string }>(`/api/events/${id}/coorganizers/${invitation}`);
  }

  decideInvitation(eventId: string, invitationId: string, accept: boolean) {
    return this.http.post<{ message: string }>(
      `/api/events/${eventId}/coorganizers/${invitationId}/decision`,
      { accept },
    ).pipe(tap(() => {
      if (accept) this.invitationAccepted.next(eventId);
    }));
  }

  eventAttendees(id: string): Observable<EventAttendee[]> {
    return this.http.get<EventAttendee[]>(`/api/events/${id}/attendees`);
  }

  pendingReviews(): Observable<EventItem[]> {
    return this.http.get<EventItem[]>('/api/events/pending-reviews');
  }

  eventReviews(id: string): Observable<EventReviewsResponse> {
    return this.http.get<EventReviewsResponse>(`/api/events/${id}/reviews`);
  }

  submitEventReview(id: string, payload: { rating: number; comment: string }): Observable<EventReviewItem> {
    return this.http.post<EventReviewItem>(`/api/events/${id}/reviews`, payload);
  }

  replyEventReview(eventId: string, reviewId: string, content: string): Observable<EventReviewItem> {
    return this.http.post<EventReviewItem>(`/api/events/${eventId}/reviews/${reviewId}/reply`, { content });
  }

  enroll(
    id: string,
    joinGroup = false,
    offerId?: string,
    answers?: EnrollmentAnswer[],
    options?: AttendanceOptions,
  ): Observable<{ message: string; joinedGroup: boolean }> {
    return this.http.post<{ message: string; joinedGroup: boolean }>(`/api/events/${id}/enroll`, { joinGroup, offerId, answers, ...options });
  }

  unenroll(id: string): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`/api/events/${id}/enroll`);
  }

  create(
    event: EventCreateInput,
    isAdmin: boolean
  ): Observable<EventItem> {
    return this.http.post<EventItem>(isAdmin ? '/api/admin/events' : '/api/events', this.eventPayload(event));
  }

  update(id: string, update: Partial<EventItem>, isAdmin = true): Observable<EventItem> {
    return this.http.patch<EventItem>(`${isAdmin ? '/api/admin/events' : '/api/events'}/${id}`, this.eventPayload(update));
  }

  archive(id: string): Observable<EventItem> {
    return this.http.patch<EventItem>(`/api/admin/events/${id}/archive`, {});
  }

  restore(id: string): Observable<EventItem> {
    return this.http.patch<EventItem>(`/api/admin/events/${id}/restore`, {});
  }

  cancel(id: string, isAdmin = false): Observable<EventItem> {
    return isAdmin
      ? this.http.patch<EventItem>(`/api/admin/events/${id}`, { status: 'cancelled' })
      : this.http.post<EventItem>(`/api/events/${id}/cancel`, {});
  }

  remove(id: string, isAdmin = true): Observable<void> {
    return this.http.delete<void>(`${isAdmin ? '/api/admin/events' : '/api/events'}/${id}`);
  }
}
