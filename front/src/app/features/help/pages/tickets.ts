import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { UiButton } from '../../../shared/design-system';
import { SupportService } from '../data-access/support.service';
import { states, topics, type Ticket, type Topic } from '../models/support.model';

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
  readonly page = signal(1);
  readonly status = signal('');
  readonly saving = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  topic: Topic | '' = '';
  subject = '';
  description = '';
  readonly list = rxResource({
    params: () => ({
      account: this.account(), admin: this.admin(), id: this.ticketId(),
      page: this.ticketId() ? 1 : this.page(), status: this.ticketId() ? '' : this.status(),
    }),
    stream: ({ params }) => this.api.list(params.admin, params.page, params.status, params.id),
  });

  agentName(id?: string) {
    if (!id) return 'Sin asignar';
    return this.list.value()?.agents?.find(agent => agent._id === id)?.name ?? 'Cuenta no disponible';
  }

  async save(ticket?: Ticket, action?: 'assign' | 'resolve', value = '') {
    if (this.saving()) return;
    this.error.set('');
    this.notice.set('');
    this.saving.set(true);
    try {
      if (ticket && action) {
        await firstValueFrom(this.api.update(ticket, action === 'assign'
          ? { action, assignee: value } : { action, response: value.trim() }));
        this.notice.set(action === 'assign' ? 'Responsable asignado.' : 'Incidencia resuelta. Aviso enviado a la campana.');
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
        : 'No se pudo guardar la incidencia. Revisa los datos y vuelve a intentarlo.');
    } finally {
      this.saving.set(false);
    }
  }
}
