import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { PublicUserProfile } from '../models/public-user.model';

@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly http = inject(HttpClient);

  userById(id: string): Observable<PublicUserProfile> {
    return this.http.get<PublicUserProfile>(`/api/users/${encodeURIComponent(id)}`);
  }

  blockUser(id: string): Observable<void> {
    return this.http.post<void>(`/api/users/${encodeURIComponent(id)}/block`, {});
  }

  unblockUser(id: string): Observable<void> {
    return this.http.delete<void>(`/api/users/${encodeURIComponent(id)}/block`);
  }

  reportUser(id: string, reason: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`/api/users/${encodeURIComponent(id)}/report`, { reason });
  }
}
