import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { UiButton, UiDialog, UiInputText, UiTag } from '../../../../shared/design-system';
import { AdminNotifications } from '../../data-access/admin-notifications.service';
import { AdminService } from '../../data-access/admin.service';
import {
  bookingMethods,
  bookingStatuses,
  type BookingAction,
  type BookingChannel,
} from '../../models/admin-booking.model';

@Component({
  selector: 'app-admin-bookings',
  imports: [
    DatePipe,
    CurrencyPipe,
    FormsModule,
    RouterLink,
    UiButton,
    UiDialog,
    UiInputText,
    UiTag,
  ],
  templateUrl: './admin-bookings.html',
  styleUrl: './admin-bookings.scss',
})
export class AdminBookings {
  private readonly api = inject(AdminService);
  readonly notifications = inject(AdminNotifications);
  private readonly router = inject(Router);
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;
  readonly methods = bookingMethods;
  readonly statuses = bookingStatuses;
  readonly selected = signal(this.query.get('reserva') || undefined);
  readonly filters = signal({
    status: '',
    paymentMethod: '',
    pending: this.query.get('pendientes') === '1',
    page: 1,
  });
  readonly bookings = rxResource({
    params: this.filters,
    stream: ({ params }) =>
      this.api.listBookings({
        page: params.page,
        status: params.status,
        paymentMethod: params.paymentMethod,
        ...(params.pending ? { pending: true } : {}),
      }),
  });
  readonly details = rxResource({
    params: this.selected,
    stream: ({ params }) => this.api.bookingDetails(params),
  });
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly action = signal<BookingAction | null>(null);
  readonly channel = signal<BookingChannel | null>(null);
  message = '';
  documentKind: 'voucher' | 'document' = 'voucher';
  documentName = '';
  documentFile: File | null = null;

  filter(status: string, paymentMethod: string, pending: boolean): void {
    this.filters.set({ status, paymentMethod, pending, page: 1 });
    this.notice.set('');
    if (this.query.has('pendientes')) this.clearQuery();
  }

  private clearQuery(): void {
    void this.router.navigate([], {
      queryParams: { reserva: null, pendientes: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  page(delta: number): void {
    this.filters.update((filters) => ({ ...filters, page: filters.page + delta }));
  }

  open(id: string, channel: BookingChannel | null = null): void {
    this.notice.set('');
    this.error.set('');
    this.channel.set(channel);
    this.selected.set(id);
  }

  close(): void {
    if (this.busy()) return;
    this.selected.set(undefined);
    this.channel.set(null);
    this.action.set(null);
    this.message = '';
    this.documentName = '';
    this.documentFile = null;
    this.documentKind = 'voucher';
    this.error.set('');
    if (this.query.has('reserva')) this.clearQuery();
  }

  async uploadDocument(id: string): Promise<void> {
    const file = this.documentFile;
    if (!file || !this.documentName.trim() || this.busy()) return;
    await this.mutateDocuments(
      () => this.api.uploadBookingDocument(id, file, this.documentKind, this.documentName.trim()),
      'Documento subido.',
    );
    if (!this.error()) {
      this.documentName = '';
      this.documentFile = null;
    }
  }

  async removeDocument(id: string, documentId: string): Promise<void> {
    if (this.busy()) return;
    await this.mutateDocuments(() => this.api.removeBookingDocument(id, documentId), 'Documento eliminado.');
  }

  private async mutateDocuments(call: () => Observable<unknown>, success: string): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await firstValueFrom(call());
      this.notice.set(success);
      this.documentFile = null;
      this.details.reload();
    } catch (error: unknown) {
      this.error.set(
        (error as { error?: { message?: string } }).error?.message ||
          'No se pudo completar la operación.',
      );
    } finally {
      this.busy.set(false);
    }
  }

  async submit(): Promise<void> {
    const booking = this.details.value();
    const channel = this.channel();
    const action = this.action();
    if (!booking || this.busy() || (!channel && !action)) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (channel) {
        const response = await firstValueFrom(
          this.api.contactBooking(booking._id, channel, this.message.trim()),
        );
        this.notice.set(response.message);
      } else if (action) {
        await firstValueFrom(this.api.updateBooking(booking, action));
        this.notifications.refresh();
        this.notice.set(
          {
            confirm: 'Reserva confirmada.',
            cancel: 'Reserva cancelada.',
            review: 'Reserva revisada.',
          }[action],
        );
        const page = this.filters().page;
        if (page > 1 && this.bookings.value()?.items.length === 1) this.page(-1);
        else this.bookings.reload();
      }
    } catch (error: unknown) {
      this.error.set(
        (error as { error?: { message?: string } }).error?.message ||
          'No se pudo completar la operación.',
      );
    } finally {
      this.busy.set(false);
    }
    if (!this.error()) this.close();
  }
}
