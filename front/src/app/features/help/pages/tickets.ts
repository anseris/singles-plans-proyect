import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { UiButton } from '../../../shared/design-system';
import { SupportService, type SupportUpdate } from '../data-access/support.service';
import { priorities, states, topics, type Ticket, type TicketPriority, type Topic } from '../models/support.model';

@Component({
  selector: 'app-tickets',
  imports: [FormsModule, DatePipe, RouterLink, UiButton],
  templateUrl: './tickets.html',
  styleUrl: './help.scss',
})
export class Tickets {
  private readonly api = inject(SupportService);
  readonly account = input.required<string>();
  readonly admin = input(false);
  readonly ticketId = input('');
  readonly changed = output<void>();
  readonly topics = topics;
  readonly keys = Object.keys(topics) as Topic[];
  readonly states = states;
  readonly priorities = priorities;
  readonly priorityKeys = Object.keys(priorities) as TicketPriority[];
  readonly page = signal(1);
  readonly status = signal('');
  readonly priority = signal('');
  readonly assignee = signal('');
  readonly due = signal('');
  readonly saving = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  topic: Topic | '' = '';
  subject = '';
  description = '';

  readonly list = rxResource({
    params: () => ({
      account: this.account(),
      admin: this.admin(),
      id: this.ticketId(),
      page: this.ticketId() ? 1 : this.page(),
      status: this.ticketId() ? '' : this.status(),
      priority: this.ticketId() ? '' : this.priority(),
      assignee: this.ticketId() ? '' : this.assignee(),
      due: this.ticketId() ? '' : this.due(),
    }),
    stream: ({ params }) => this.api.list(params.admin, {
      page: params.page,
      status: params.status,
      id: params.id,
      priority: params.priority,
      assignee: params.assignee,
      due: params.due,
    }),
  });

  agentName(id?: string) {
    if (!id) return 'Sin asignar';
    return this.list.value()?.agents?.find(agent => agent._id === id)?.name ?? 'Cuenta no disponible';
  }

  priorityLabel(value?: string) {
    return priorities[(value as TicketPriority) || 'normal'] ?? priorities.normal;
  }

  dueLabel(value?: string) {
    if (!value) return 'Sin vencimiento';
    return new Date(value).toLocaleDateString('es-ES');
  }

  isOverdue(ticket: Ticket) {
    return ticket.status !== 'resolved' && !!ticket.dueAt && new Date(ticket.dueAt).getTime() < Date.now();
  }

  async save(ticket?: Ticket, action?: SupportUpdate['action'], value = '') {
    if (this.saving()) return;
    this.error.set('');
    this.notice.set('');
    this.saving.set(true);
    try {
      if (ticket && action) {
        const change = this.buildChange(action, value);
        if (!change) return;
        await firstValueFrom(this.api.update(ticket, change));
        this.notice.set(this.noticeFor(action));
        this.changed.emit();
      } else {
        if (!this.topic || !this.subject.trim() || !this.description.trim()) {
          this.error.set('Elige el módulo y completa el asunto y la descripción.');
          return;
        }
        await firstValueFrom(this.api.create({ topic: this.topic, subject: this.subject.trim(), description: this.description.trim() }));
        this.subject = this.description = this.topic = '';
        this.notice.set('Incidencia enviada. Te avisaremos en la campana cuando se resuelva.');
        this.status.set('');
      }
      this.page.set(1);
      this.list.reload();
    } catch (error) {
      this.error.set(error instanceof HttpErrorResponse && error.status === 409
        ? 'La incidencia ha cambiado. Actualiza la lista antes de continuar.'
        : error instanceof HttpErrorResponse && error.error?.message
          ? String(error.error.message)
          : 'No se pudo guardar la incidencia. Revisa los datos y vuelve a intentarlo.');
    } finally {
      this.saving.set(false);
    }
  }

  private buildChange(action: SupportUpdate['action'], value: string): SupportUpdate | null {
    switch (action) {
      case 'assign':
        if (!value) { this.error.set('Elige un responsable.'); return null; }
        return { action, assignee: value };
      case 'resolve':
        if (!value.trim()) { this.error.set('Escribe una respuesta.'); return null; }
        return { action, response: value.trim() };
      case 'reopen':
        if (!value.trim()) { this.error.set('Indica el motivo de reapertura.'); return null; }
        return { action, reason: value.trim() };
      case 'priority':
        if (!value) { this.error.set('Elige una prioridad.'); return null; }
        return { action, priority: value as TicketPriority };
      case 'due':
        return { action, dueAt: value || null };
      case 'note':
        if (!value.trim()) { this.error.set('Escribe una nota de gestión.'); return null; }
        return { action, note: value.trim() };
    }
  }

  private noticeFor(action: SupportUpdate['action']): string {
    switch (action) {
      case 'assign': return 'Responsable asignado.';
      case 'resolve': return 'Incidencia resuelta. Aviso enviado a la campana.';
      case 'reopen': return 'Incidencia reabierta. La reapertura ha quedado registrada.';
      case 'priority': return 'Prioridad actualizada.';
      case 'due': return 'Vencimiento objetivo actualizado.';
      case 'note': return 'Nota interna guardada.';
    }
  }
}
