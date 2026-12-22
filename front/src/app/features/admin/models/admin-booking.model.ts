import type { TripBookingPersonalData, TripPaymentMethod } from '../../trips/models/trip.model';

export type BookingStatus = 'active' | 'pre_reserved' | 'cancelled';
export type BookingAction = 'confirm' | 'cancel' | 'review';
export type BookingChannel = 'app' | 'email';

export interface BookingSummary {
  _id: string;
  trip: { title: string; destination: string; startsAt: string; endsAt: string } | null;
  personalData: { fullName: string };
  status: BookingStatus;
  paymentMethod?: TripPaymentMethod;
  totalPrice: number;
  adminPending?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BookingDetails extends BookingSummary {
  personalData: Omit<TripBookingPersonalData, 'documentId'>;
  basePrice: number;
  insuranceTotal: number;
  insurances: { name: string; price: number }[];
  busStop: { province: string; locality: string; location: string; price: number } | null;
  acceptedTerms: boolean;
  documents?: BookingDocument[];
}

export interface BookingDocument {
  _id: string;
  kind: 'voucher' | 'document';
  name: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
}

export interface BookingList {
  items: BookingSummary[];
  total: number;
  pages: number;
}

export const bookingStatuses = {
  pre_reserved: 'Prerreserva',
  active: 'Reserva confirmada',
  cancelled: 'Cancelada',
};
export const bookingMethods = {
  simulated_card: 'Tarjeta (simulada)',
  simulated_bizum: 'Bizum (simulado)',
  form: 'Formulario',
  unknown: 'Sin registrar',
};
