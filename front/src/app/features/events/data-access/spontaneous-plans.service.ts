import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CreateSpontaneousPlanPayload, SpontaneousPlan, SpontaneousPlansResponse } from '../models/spontaneous-plan.model';

@Injectable({ providedIn: 'root' })
export class SpontaneousPlansService {
  private readonly http = inject(HttpClient);

  list() {
    return this.http.get<SpontaneousPlansResponse>('/api/spontaneous-plans');
  }

  create(payload: CreateSpontaneousPlanPayload) {
    return this.http.post<SpontaneousPlan>('/api/spontaneous-plans', payload);
  }

  cancel(id: string) {
    return this.http.post<{ message: string }>(`/api/spontaneous-plans/${id}/cancel`, {});
  }

  report(id: string, reason: string) {
    return this.http.post<{ message: string }>(`/api/spontaneous-plans/${id}/report`, { reason });
  }
}
