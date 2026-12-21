import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Ticket, TicketDraft, TicketList } from '../models/support.model';

@Injectable({ providedIn: 'root' })
export class SupportService {
  private readonly http = inject(HttpClient);

  list(admin: boolean, page: number, status: string, id: string) {
    return this.http.get<TicketList>(admin ? '/api/admin/support' : '/api/support', {
      params: { page, ...(status && { status }), ...(id && { id }) },
    });
  }

  create(draft: TicketDraft) {
    return this.http.post<{ id: string }>('/api/support', draft);
  }

  update(ticket: Ticket, change: { action: 'assign'; assignee: string } | { action: 'resolve'; response: string }) {
    return this.http.patch('/api/admin/support/' + ticket._id, { ...change, revision: ticket.revision });
  }
}
