import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Subject, tap, type Observable } from 'rxjs';
import type { Follow } from '../models/follow.model';
import type { PublicUserProfile } from '../models/public-user.model';

@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly http = inject(HttpClient);
  readonly followChanges = new Subject<void>();

  follows() {
    return this.http.get<Follow[]>('/api/users/follows');
  }

  removeFollow(row: Follow) {
    return this.http.delete<void>('/api/users/follows/' + encodeURIComponent(row.id), {
      params: { status: row.status },
    }).pipe(tap(() => this.followChanges.next()));
  }

  userById(id: string): Observable<PublicUserProfile> {
    return this.http.get<PublicUserProfile>(`/api/users/${encodeURIComponent(id)}`);
  }

  requestFollow(id: string) {
    return this.http.post<{ status: 'pending' }>(`/api/users/${encodeURIComponent(id)}/follow`, {})
      .pipe(tap(() => this.followChanges.next()));
  }

  decideFollow(id: string, action: 'accept' | 'deny') {
    return this.http.post('/api/users/follow-requests/' + encodeURIComponent(id), { action })
      .pipe(tap(() => this.followChanges.next()));
  }

  blockUser(id: string): Observable<void> {
    return this.http.post<void>(`/api/users/${encodeURIComponent(id)}/block`, {})
      .pipe(tap(() => this.followChanges.next()));
  }

  unblockUser(id: string): Observable<void> {
    return this.http.delete<void>(`/api/users/${encodeURIComponent(id)}/block`);
  }

  reportUser(id: string, reason: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`/api/users/${encodeURIComponent(id)}/report`, { reason })
      .pipe(tap(() => this.followChanges.next()));
  }
}
