export type PaymentKind = 'trips' | 'events';

export interface AdminPayment {
  _id: string;
  date: string;
  startsAt?: string;
  past?: boolean;
  archived?: boolean;
  approximateDate?: boolean;
  payer?: string;
  checked: boolean;
  canContact: boolean;
  title?: string;
  group?: string;
  method: 'simulated_card' | 'simulated_bizum' | 'form' | 'estimated';
  cancelled?: boolean;
  amount: number;
}

export interface AdminPaymentList {
  items: AdminPayment[];
  total: number;
  pages: number;
}
