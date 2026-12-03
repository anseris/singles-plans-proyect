import type { EventItem } from '../../events/models/event.model';

export interface InterestItem {
  _id: string;
  name: string;
}

export type GroupStatus = 'active' | 'cancelled';
export type ProBillingPeriod = 'monthly' | 'semiannual' | 'annual';

export interface ProBillingOption {
  id: ProBillingPeriod;
  label: string;
  months: number;
  pricePerMonth: number;
}

const PRO_BILLING_PERIODS: Array<Omit<ProBillingOption, 'pricePerMonth'>> = [
  { id: 'monthly', label: 'Mensual', months: 1 },
  { id: 'semiannual', label: 'Semestral', months: 6 },
  { id: 'annual', label: 'Anual', months: 12 },
];

export function getProBillingOptions(settings: PlanSettings): ProBillingOption[] {
  const prices: Record<ProBillingPeriod, number> = {
    monthly: settings.proMonthlyPrice,
    semiannual: settings.proSemiannualMonthlyPrice,
    annual: settings.proAnnualMonthlyPrice,
  };
  return PRO_BILLING_PERIODS.map((period) => ({ ...period, pricePerMonth: prices[period.id] }));
}

export function proBillingDiscount(period: ProBillingPeriod, settings: PlanSettings): number {
  if (period === 'monthly' || settings.proMonthlyPrice <= 0) return 0;
  const selected = getProBillingOptions(settings).find((o) => o.id === period)?.pricePerMonth ?? 0;
  return Math.round(((settings.proMonthlyPrice - selected) / settings.proMonthlyPrice) * 100);
}

export interface GroupItem {
  _id: string;
  name: string;
  description: string;
  city: string;
  ageRange?: { min: number; max: number };
  imageUrl?: string;
  interests?: string[];
  plan?: 'standard' | 'pro';
  proBillingPeriod?: ProBillingPeriod;
  status?: GroupStatus;
  subscriptionCancelAt?: string | null;
}

export interface CreateGroupInput extends Omit<GroupItem, '_id' | 'ageRange' | 'imageUrl' | 'interests' | 'status'> {
  imageUrl: string;
  interests: string[];
  plan: 'standard' | 'pro';
  proBillingPeriod?: ProBillingPeriod;
}

export interface PlanSettings {
  standardPrice: number;
  standardFreeEvents: number;
  proMonthlyPrice: number;
  proSemiannualMonthlyPrice: number;
  proAnnualMonthlyPrice: number;
}

export interface GroupMember {
  id: string;
  name: string;
  avatarUrl?: string;
  isBlockedByMe?: boolean;
}

export interface GroupDetails {
  group: GroupItem;
  createdById: string;
  createdByName: string;
  createdByAvatarUrl?: string;
  upcomingEvents: EventItem[];
  pastEvents: EventItem[];
  members: GroupMember[];
  memberCount: number;
}
