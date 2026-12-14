import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { AvatarOption } from '../models/avatar-option.model';

@Injectable({ providedIn: 'root' })
export class AvatarsService {
  private readonly http = inject(HttpClient);

  list(): Observable<AvatarOption[]> {
    return this.http.get<AvatarOption[]>('/api/avatars');
  }
}
