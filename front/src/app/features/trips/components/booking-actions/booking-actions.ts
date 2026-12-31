import { ReservationDialog } from './reservation-dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { UiButton, UiDialog } from '../../../../shared/design-system';
import { TripsService } from '../../data-access/trips.service';

@Component({
  selector: 'app-booking-actions',
  imports: [ReservationDialog, RouterLink, UiButton, UiDialog],
  templateUrl: './booking-actions.html',
  styles: `
    :host { display: grid; gap: 12px; }
    li + li { margin-top: 10px; }
    textarea {
      display: block;
      width: 100%;
      box-sizing: border-box;
      margin: 8px 0 16px;
      padding: 12px;
      border: 1px solid var(--line);
      border-radius: 12px;
      resize: vertical;
      font: inherit;
    }
  `,
})
export class BookingActions {
  readonly tripId = input.required<string>();
  readonly reservationId = input.required<string>();
  readonly coordinator = input.required<boolean>();
  private readonly trips = inject(TripsService);
  readonly dialog = signal<'reservation' | 'instructions' | 'contact' | null>(null);
  readonly message = signal('');
  readonly sending = signal(false);
  readonly sent = signal(false);
  readonly error = signal('');

  async send() {
    const message = this.message().trim();
    if (!message || this.sending()) return;
    this.sending.set(true);
    this.error.set('');
    try {
      await firstValueFrom(this.trips.contactOrganizer(this.tripId(), message));
      this.message.set('');
      this.sent.set(true);
      this.dialog.set(null);
    } catch (error) {
      const detail = error instanceof HttpErrorResponse ? error.error?.message : undefined;
      this.error.set(detail ?? 'No se pudo enviar el correo. Inténtalo más tarde.');
    } finally {
      this.sending.set(false);
    }
  }
}
