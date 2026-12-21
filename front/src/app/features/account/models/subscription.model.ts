import type { PlanSettings, ProBillingPeriod } from '../../groups/models/group.model';

export type OrganizerPlan = 'standard' | 'pro';

export interface OrganizerSubscription {
  groupId: string;
  groupName: string;
  plan: OrganizerPlan;
  proBillingPeriod?: ProBillingPeriod;
  planLabel: string;
  status: 'active' | 'cancelling';
  billingCycle: 'month' | 'event';
  price: number;
  freeEvents: number;
  eventsCount: number;
  startedAt: string;
  cancelAt: string | null;
}

export interface PaymentMethod {
  id: string;
  brand: string;
  last4: string;
  holder: string;
  expiry: string;
  isDefault: boolean;
  simulated: boolean;
}

export interface PaymentRecord {
  id: string;
  date: string;
  concept: string;
  amount: number;
  status: 'paid' | 'received';
  groupName: string;
}

export interface SubscriptionOverview {
  subscriptions: OrganizerSubscription[];
  planSettings: PlanSettings;
  paymentMethods: PaymentMethod[];
  paymentsMade: PaymentRecord[];
  paymentsReceived: PaymentRecord[];
}

export interface CancelSubscriptionResponse {
  message: string;
  cancelAt: string;
}

export interface ChangeSubscriptionPlanResponse {
  message: string;
  plan: OrganizerPlan;
}
