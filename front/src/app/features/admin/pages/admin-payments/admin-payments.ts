import { AdminNotifications } from '../../data-access/admin-notifications.service';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { UiButton, UiTag } from '../../../../shared/design-system';
import { AdminService } from '../../data-access/admin.service';
import type { AdminPayment, PaymentKind } from '../../models/admin-payment.model';

@Component({
  selector: 'app-admin-payments',
  imports: [CurrencyPipe, DatePipe, RouterLink, UiButton, UiTag],
  templateUrl: './admin-payments.html',
  styleUrl: './admin-payments.scss',
})
export class AdminPayments {
  private readonly api = inject(AdminService);
  private readonly router = inject(Router);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly kind = input<PaymentKind>();
  readonly page = signal(1);
  private readonly notifications = inject(AdminNotifications);
  private readonly initialStatus = inject(ActivatedRoute).snapshot.queryParamMap.get('estado');
  readonly filters = signal({
    q: '',
    period: '',
    status: this.initialStatus === 'unchecked' ? 'unchecked' : '',
    archived: 'false',
  });

  filter(key: keyof ReturnType<typeof this.filters>, value: string): void {
    this.page.set(1);
    this.filters.update((filters) => ({ ...filters, [key]: value }));
    this.error.set('');
    this.notice.set('');
  }

  private refresh(): void {
    if (this.page() > 1 && this.payments.value()?.items.length === 1) {
      this.page.update((page) => page - 1);
    } else {
      this.payments.reload();
    }
  }

  readonly labels = {
    trips: 'Pagos de viajes',
    events: 'Pagos de eventos',
  };
  readonly methods = {
    simulated_card: 'Tarjeta simulada',
    simulated_bizum: 'Bizum simulado',
    form: 'Confirmado por administración',
    estimated: 'Simulación estimada',
  };
  readonly payments = rxResource({
    params: () => {
      const kind = this.kind();
      return kind ? { kind, page: this.page(), filters: this.filters() } : undefined;
    },
    stream: ({ params }) => this.api.listPayments(params.kind, params.page, params.filters),
  });

  async act(
    item: AdminPayment,
    action: 'check' | 'chat' | 'cancel' | 'delete' | 'archive' | 'restore',
  ): Promise<void> {
    const kind = this.kind();
    if (!kind || this.busy() || !item.canContact || (action === 'check' && item.checked)) return;
    const subject = item.title + ' · ' + item.payer;
    const target = kind === 'trips' ? 'la reserva y su pago' : 'el pago de creación del evento';
    if (
      action === 'cancel' &&
      !window.confirm(
        '¿Cancelar ' +
          target +
          ' de ' +
          subject +
          '? Se enviará una notificación sin reembolso automático.',
      )
    )
      return;
    if (
      action === 'delete' &&
      !window.confirm(
        '¿Eliminar definitivamente la reserva y el pago de ' + subject + '? No se puede deshacer.',
      )
    )
      return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      if (action === 'chat') {
        const { id } = await firstValueFrom(this.api.openPaymentChat(kind, item));
        await this.router.navigate(['/mensajes'], {
          queryParams: { conversacion: id, origen: this.router.url },
        });
      } else if (action === 'check') {
        const { checked } = await firstValueFrom(this.api.checkPayment(kind, item));
        this.payments.update(
          (list) =>
            list && {
              ...list,
              items: list.items.map((row) => (row._id === item._id ? { ...row, checked } : row)),
            },
        );
        if (this.filters().status === 'unchecked') this.refresh();
        this.notice.set('Pago comprobado. Confirmación enviada a ' + item.payer + '.');
      } else {
        await firstValueFrom(this.api.changePayment(kind, item, action));
        this.notice.set(
          {
            cancel: 'Pago cancelado. Se ha enviado la notificación.',
            archive: 'Reserva archivada.',
            restore: 'Reserva restaurada.',
            delete: 'Reserva eliminada definitivamente.',
          }[action],
        );
        this.refresh();
      }
    } catch (error) {
      this.error.set(
        (error as { error?: { message?: string } }).error?.message ??
          'No se pudo completar la acción. Inténtalo de nuevo.',
      );
    } finally {
      if (action !== 'chat') this.notifications.refresh();
      this.busy.set(false);
    }
  }
}
