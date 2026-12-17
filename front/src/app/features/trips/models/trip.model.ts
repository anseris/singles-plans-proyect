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

export interface TripItem {
  _id: string;
  title: string;
  description: string;
  category: string;
  season?: string;
  destination: string;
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
  coordinator: boolean;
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
  acceptedTerms: boolean;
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
