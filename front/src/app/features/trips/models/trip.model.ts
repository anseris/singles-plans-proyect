export interface TripItineraryDay {
  title: string;
  description: string;
  imageUrl: string;
}

export interface TripMoreInfo {
  offers: string;
  includes: string;
  excludes: string;
}

export interface TripHotel {
  name: string;
  description: string;
  imageUrl: string;
  location: string;
  latitude: number | null;
  longitude: number | null;
  website: string;
}

export interface TripInsurance {
  id: string;
  name: string;
  price: number;
  coverage: string[];
}

export interface TripAgeRange {
  min: number;
  max: number;
}

export interface TripBusStop {
  province: string;
  locality: string;
  location: string;
  latitude: number | null;
  longitude: number | null;
  price: number;
}

export interface TripBus {
  enabled: boolean;
  stops: TripBusStop[];
}

export interface TripRoomOption {
  supplement: number;
  available: number;
  remaining?: number;
}

export interface TripRooming {
  enabled: boolean;
  single: TripRoomOption;
  shared: TripRoomOption;
}

export type TripRoomType = 'single' | 'shared';

export interface TripCoordinatorContact {
  name: string;
  phone: string;
  email: string;
}

export const publicationLabels = { draft: 'Borrador', published: 'Publicada', archived: 'Archivada' };
export const operationLabels = {
  pending: 'Pendiente de confirmación', confirmed: 'Confirmada', waitlist: 'Lista de espera',
  closed: 'Inscripciones cerradas', cancelled: 'Salida cancelada',
};

export function departureLabel(trip: Pick<TripItem, 'operation'>) {
  return trip.operation ? operationLabels[trip.operation] : '';
}

export function isTripFull(trip: TripItem) {
  const { availableSeats, capacity, bookedCount } = trip;
  return !isClosed(trip) && (availableSeats ?? capacity - (bookedCount ?? 0)) <= 0;
}

export function isClosed(trip: Pick<TripItem, 'operation'>) {
  return trip.operation === 'cancelled' || trip.operation === 'closed';
}

export interface TripItem {
  seriesId?: string;
  publication?: keyof typeof publicationLabels;
  operation?: keyof typeof operationLabels | null;
  origin?: string;
  modality?: string;
  departureCount?: number;
  departures?: Pick<TripItem, '_id' | 'startsAt' | 'endsAt' | 'price' | 'origin' | 'modality' | 'operation' | 'availableSeats'>[];
  _id: string;
  title: string;
  description: string;
  category: string;
  season?: string;
  destination: string;
  interests?: string[];
  startsAt: string;
  endsAt: string;
  days: number;
  price: number;
  capacity: number;
  availableSeats?: number;
  bookedCount?: number;
  imageUrl: string;
  detailImageUrl: string;
  itinerary: TripItineraryDay[];
  moreInfo: TripMoreInfo;
  hotel: TripHotel;
  insurances: TripInsurance[];
  insurance?: TripInsurance | null;
  ageRange: TripAgeRange | null;
  cancellationPolicy: string;
  bus: TripBus;
  rooming?: TripRooming;
  coordinator: boolean;
  coordinatorContact?: TripCoordinatorContact;
  createdAt: string;
}

export interface TripBookingPersonalData {
  fullName: string;
  email: string;
  phone: string;
  documentId: string;
  birthDate: string;
  address: string;
  city: string;
  postalCode: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  notes: string;
}

export type TripPaymentMethod = 'simulated_card' | 'simulated_bizum' | 'form';

export interface TripBookingInput {
  offerId?: string;
  paymentMethod: TripPaymentMethod;
  personalData: TripBookingPersonalData;
  insuranceIds: string[];
  busStopIndex: number | null;
  roomType?: TripRoomType | null;
  roomPreference?: string;
  chatOptIn: boolean;
  acceptedTerms: boolean;
}

export interface TravelerReservationSummary {
  _id: string;
  status: 'active' | 'pre_reserved';
  totalPrice: number;
  paid: boolean;
  documentCount: number;
  trip: { _id: string; title: string; destination: string; startsAt: string; endsAt: string; imageUrl: string };
}

export interface TravelerDocument {
  id: string;
  kind: 'voucher' | 'document';
  name: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
}

export interface DepartureTask {
  id?: string;
  title: string;
  dueDate: string;
  documentKind: '' | 'document' | 'voucher';
}

export interface DepartureChecklist {
  revision: string | null;
  tasks: DepartureTask[];
}

export interface TravelerTask extends DepartureTask {
  id: string;
  done: boolean;
}

export interface TravelerReservation {
  checklist?: TravelerTask[];
  _id: string;
  status: 'active' | 'pre_reserved';
  createdAt: string;
  updatedAt: string;
  trip: {
    _id: string;
    title: string;
    destination: string;
    startsAt: string;
    endsAt: string;
    days: number;
    imageUrl: string;
    itinerary: TripItineraryDay[];
    hotel: { name: string; location: string; website: string };
    cancellationPolicy: string;
  };
  payment: {
    status: 'paid' | 'pending';
    method?: TripPaymentMethod;
    paidAt: string | null;
    basePrice: number;
    insuranceTotal: number;
    busTotal: number;
    roomTotal?: number;
    totalPrice: number;
  };
  insurances: { name: string; price: number }[];
  busStop: { province: string; locality: string; location: string; price: number } | null;
  room?: { type: TripRoomType; preference: string; supplement: number } | null;
  documents: TravelerDocument[];
  coordinator: TripCoordinatorContact | null;
}

export interface TripBookingResult {
  message: string;
  booking: {
    _id: string;
    status: 'active' | 'pre_reserved';
    paymentMethod: TripPaymentMethod;
    totalPrice: number;
  };
}

export interface RecommendedTrip extends TripItem {
  matchedInterests: string[];
  matchCount: number;
  reasons?: string[];
  interested: boolean;
  myBookingStatus: 'active' | 'pre_reserved' | null;
}

export interface TripConversion {
  _id: string;
  title: string;
  destination: string;
  startsAt: string;
  interests: string[];
  interestedCount: number;
  bookedCount: number;
  convertedCount: number;
}
