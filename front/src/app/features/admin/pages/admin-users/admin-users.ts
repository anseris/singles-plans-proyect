import { AuthService } from '../../../../core/auth/auth.service';
import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, firstValueFrom } from 'rxjs';
import { UiButton, UiDialog, UiInputText, UiTag } from '../../../../shared/design-system';
import { AdminService } from '../../data-access/admin.service';

@Component({
  selector: 'app-admin-users',
  imports: [DatePipe, UiButton, UiDialog, UiInputText, UiTag],
  templateUrl: './admin-users.html',
  styleUrl: './admin-users.scss',
})
export class AdminUsers {
  private readonly api = inject(AdminService);
  readonly auth = inject(AuthService);
  readonly recipient = signal<{ _id: string; name: string } | null>(null);
  readonly sending = signal(false);
  readonly sent = signal('');
  readonly error = signal('');

  async send(channel: string, message: string): Promise<void> {
    const user = this.recipient();
    if (!user || this.sending() || !message.trim()) return;
    this.sending.set(true);
    this.error.set('');
    try {
      await firstValueFrom(
        this.api.contactUser(
          user._id,
          channel === 'notification' ? 'notification' : 'app',
          message.trim(),
        ),
      );
      this.sent.set(
        (channel === 'notification' ? 'Notificación enviada a ' : 'Mensaje enviado a ') +
          user.name +
          '.',
      );
      this.recipient.set(null);
    } catch {
      this.error.set('No se pudo completar el envío. Comprueba que la cuenta sigue activa.');
    } finally {
      this.sending.set(false);
    }
  }

  readonly expandedId = signal<string | null>(null);
  readonly filters = signal({ q: '', role: '', status: '', page: 1 });
  readonly users = rxResource({
    params: this.filters,
    stream: ({ params }) => this.api.listUsers(params),
  });

  readonly searchChanges = new Subject<string>();

  constructor() {
    this.searchChanges.pipe(debounceTime(250), takeUntilDestroyed()).subscribe((q) => {
      if (q !== this.filters().q) this.applyFilters(q, this.filters().role, this.filters().status);
    });
  }

  applyFilters(q: string, role: string, status: string): void {
    this.expandedId.set(null);
    this.filters.set({ q, role, status, page: 1 });
  }

  changePage(delta: number): void {
    this.expandedId.set(null);
    this.filters.update((filters) => ({ ...filters, page: filters.page + delta }));
  }
}
