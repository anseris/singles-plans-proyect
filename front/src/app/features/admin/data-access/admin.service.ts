import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { AvatarOption } from '../../account/models/avatar-option.model';
import type { AdminReport } from '../models/admin-report.model';
import type {
  AdminTrip,
  AdminTripCategory,
  AdminTripInsurancePlan,
  CreateAdminTripInput,
} from '../models/admin-trip.model';

export interface AdminTripInsuranceInput {
  name: string;
  coverage: string[];
  price: number;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  organizer: boolean;
  role: 'admin' | 'user';
  deactivated: boolean;
}

export interface AdminUsersPage {
  users: AdminUser[];
  total: number;
  page: number;
  limit: number;
}

@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly http = inject(HttpClient);

  listUsers(search: string, type: string, page: number): Observable<AdminUsersPage> {
    return this.http.get<AdminUsersPage>('/api/admin/users', {
      params: { search, type, page },
    });
  }

  listReports(): Observable<AdminReport[]> {
    return this.http.get<AdminReport[]>('/api/admin/reports');
  }

  dismissReport(id: string, adminNote: string): Observable<AdminReport> {
    return this.http.post<AdminReport>(`/api/admin/reports/${encodeURIComponent(id)}/dismiss`, { adminNote });
  }

  messageReportedUser(id: string, message: string): Observable<AdminReport> {
    return this.http.post<AdminReport>(`/api/admin/reports/${encodeURIComponent(id)}/message`, { message });
  }

  deleteReportedUser(id: string): Observable<void> {
    return this.http.post<void>(`/api/admin/reports/${encodeURIComponent(id)}/delete-user`, {});
  }

  listAvatars(): Observable<AvatarOption[]> {
    return this.http.get<AvatarOption[]>('/api/admin/avatars');
  }

  createAvatar(name: string, image: File): Observable<AvatarOption> {
    const body = new FormData();
    body.append('name', name);
    body.append('avatar', image, image.name);
    return this.http.post<AvatarOption>('/api/admin/avatars', body);
  }

  deleteAvatar(id: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/avatars/${encodeURIComponent(id)}`);
  }

  listTrips(): Observable<AdminTrip[]> {
    return this.http.get<AdminTrip[]>('/api/admin/trips');
  }

  createTrip(input: CreateAdminTripInput): Observable<AdminTrip> {
    return this.http.post<AdminTrip>('/api/admin/trips', input);
  }

  updateTrip(id: string, input: CreateAdminTripInput): Observable<AdminTrip> {
    return this.http.put<AdminTrip>(`/api/admin/trips/${encodeURIComponent(id)}`, input);
  }

  deleteTrip(id: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/trips/${encodeURIComponent(id)}`);
  }

  listTripCategories(): Observable<AdminTripCategory[]> {
    return this.http.get<AdminTripCategory[]>('/api/admin/trip-categories');
  }

  createTripCategory(name: string): Observable<AdminTripCategory> {
    return this.http.post<AdminTripCategory>('/api/admin/trip-categories', { name });
  }

  updateTripCategory(id: string, name: string): Observable<AdminTripCategory> {
    return this.http.put<AdminTripCategory>(
      `/api/admin/trip-categories/${encodeURIComponent(id)}`,
      { name },
    );
  }

  deleteTripCategory(id: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/trip-categories/${encodeURIComponent(id)}`);
  }

  listTripInsurances(): Observable<AdminTripInsurancePlan[]> {
    return this.http.get<AdminTripInsurancePlan[]>('/api/admin/trip-insurances');
  }

  createTripInsurance(input: AdminTripInsuranceInput): Observable<AdminTripInsurancePlan> {
    return this.http.post<AdminTripInsurancePlan>('/api/admin/trip-insurances', input);
  }

  updateTripInsurance(
    id: string,
    input: AdminTripInsuranceInput,
  ): Observable<AdminTripInsurancePlan> {
    return this.http.put<AdminTripInsurancePlan>(
      `/api/admin/trip-insurances/${encodeURIComponent(id)}`,
      input,
    );
  }

  deleteTripInsurance(id: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/trip-insurances/${encodeURIComponent(id)}`);
  }
}
