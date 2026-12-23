import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateSpontaneousPlanPayload,
  SpontaneousPlan,
  SpontaneousPlansResponse,
} from '../models/spontaneous-plan.model';

@Injectable({ providedIn: 'root' })
export class SpontaneousPlansService {
  private readonly http = inject(HttpClient);

  list() {
    return this.http.get<SpontaneousPlansResponse>('/api/spontaneous-plans');
  }

  detail(id: string) {
    return this.http.get<SpontaneousPlan>(`/api/spontaneous-plans/${encodeURIComponent(id)}`);
  }

  create(payload: CreateSpontaneousPlanPayload) {
    return this.http.post<SpontaneousPlan>('/api/spontaneous-plans', payload);
  }

  enroll(id: string) {
    return this.http.post<SpontaneousPlan>(`/api/spontaneous-plans/${encodeURIComponent(id)}/enroll`, {});
  }

  leave(id: string) {
    return this.http.delete<{ message: string; plan?: SpontaneousPlan }>(
      `/api/spontaneous-plans/${encodeURIComponent(id)}/enroll`,
    );
  }

  cancel(id: string) {
    return this.http.post<{ message: string }>(`/api/spontaneous-plans/${encodeURIComponent(id)}/cancel`, {});
  }

  report(id: string, reason: string) {
    return this.http.post<{ message: string }>(`/api/spontaneous-plans/${encodeURIComponent(id)}/report`, { reason });
  }
}
