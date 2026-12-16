import type {
  TripAgeRange,
  TripBus,
  TripBusStop,
  TripHotel,
  TripItem,
  TripItineraryDay,
  TripMoreInfo,
} from '../../trips/models/trip.model';

export type AdminTripItineraryDay = TripItineraryDay;
export type AdminTripMoreInfo = TripMoreInfo;
export type AdminTripHotel = TripHotel;
export type AdminTripAgeRange = TripAgeRange;
export type AdminTripBusStop = TripBusStop;
export type AdminTripBus = TripBus;
export type AdminTrip = TripItem;
export type CreateAdminTripInput = Omit<TripItem, '_id' | 'createdAt'>;

export interface AdminTripCategory {
  _id: string;
  name: string;
  key?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminTripSeason {
  _id: string;
  name: string;
  key?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminTripInsurancePlan {
  _id: string;
  name: string;
  coverage: string[];
  price: number;
  createdAt?: string;
  updatedAt?: string;
}
