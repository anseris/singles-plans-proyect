import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  CancelSubscriptionResponse,
  ChangeSubscriptionPlanResponse,
  OrganizerPlan,
  SubscriptionOverview,
} from '../models/subscription.model';

@Injectable({ providedIn: 'root' })
export class SubscriptionsService {
  private readonly http = inject(HttpClient);

  overview(): Observable<SubscriptionOverview> {
    return this.http.get<SubscriptionOverview>('/api/subscriptions');
  }

  cancel(groupId: string): Observable<CancelSubscriptionResponse> {
    return this.http.post<CancelSubscriptionResponse>(
      `/api/subscriptions/${encodeURIComponent(groupId)}/cancel`,
      {},
    );
  }

  changePlan(groupId: string, plan: OrganizerPlan): Observable<ChangeSubscriptionPlanResponse> {
    return this.http.patch<ChangeSubscriptionPlanResponse>(
      `/api/subscriptions/${encodeURIComponent(groupId)}`,
      { plan },
    );
  }
}
