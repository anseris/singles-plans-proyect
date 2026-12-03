import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { AdminReport } from '../models/admin-report.model';

@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly http = inject(HttpClient);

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
}
