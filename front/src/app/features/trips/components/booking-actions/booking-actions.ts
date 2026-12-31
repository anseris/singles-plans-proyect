import { ReservationDialog } from './reservation-dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, HostListener, inject, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { UiButton, UiDialog } from '../../../../shared/design-system';
import { TripsService } from '../../data-access/trips.service';

@Component({
  selector: 'app-booking-actions',
  imports: [ReservationDialog, RouterLink, UiButton, UiDialog],
  templateUrl: './booking-actions.html',
  styles: `
    button {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px;
      min-height: 42px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: var(--ink);
      text-align: left;
      font: 600 14px var(--font-ui);
      cursor: pointer;
    }
    .trigger {
      position: absolute;
      top: 8px;
      right: 10px;
      width: 42px;
      justify-content: center;
      color: var(--sea);
      font-size: 19px;
    }
    button:hover, button:focus-visible, .trigger[aria-expanded="true"] { background: var(--brand-soft); }
    .options { display: grid; padding-top: 12px; }
    .cancel { color: var(--danger); border-top: 1px solid var(--line); }
    .cancel:hover, .cancel:focus-visible { background: #fff1f1; }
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
  readonly cancelRequested = output<void>();
  readonly expanded = signal(false);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly host = inject(ElementRef<HTMLElement>);

  @HostListener('document:click', ['$event'])
  outside(event: Event) {
    if (this.expanded() && !this.host.nativeElement.contains(event.target as Node)) this.expanded.set(false);
  }

  @HostListener('keydown.escape')
  closeOptions() {
    if (!this.expanded()) return;
    this.expanded.set(false);
    this.trigger().nativeElement.focus();
  }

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
