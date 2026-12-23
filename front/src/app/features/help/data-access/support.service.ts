import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Ticket, TicketDraft, TicketList, TicketPriority } from '../models/support.model';

export interface SupportFilters {
  page: number;
  status: string;
  id: string;
  priority?: string;
  assignee?: string;
  due?: string;
}

export type SupportUpdate =
  | { action: 'assign'; assignee: string }
  | { action: 'resolve'; response: string }
  | { action: 'reopen'; reason: string }
  | { action: 'priority'; priority: TicketPriority }
  | { action: 'due'; dueAt: string | null }
  | { action: 'note'; note: string };

@Injectable({ providedIn: 'root' })
export class SupportService {
  private readonly http = inject(HttpClient);

  list(admin: boolean, filters: SupportFilters) {
    let params = new HttpParams().set('page', String(filters.page));
    if (filters.status) params = params.set('status', filters.status);
    if (filters.id) params = params.set('id', filters.id);
    if (admin && filters.priority) params = params.set('priority', filters.priority);
    if (admin && filters.assignee) params = params.set('assignee', filters.assignee);
    if (admin && filters.due) params = params.set('due', filters.due);
    return this.http.get<TicketList>(admin ? '/api/admin/support' : '/api/support', { params });
  }

  create(draft: TicketDraft) {
    return this.http.post<{ id: string }>('/api/support', draft);
  }

  update(ticket: Ticket, change: SupportUpdate) {
    return this.http.patch('/api/admin/support/' + ticket._id, { ...change, revision: ticket.revision });
  }
}
