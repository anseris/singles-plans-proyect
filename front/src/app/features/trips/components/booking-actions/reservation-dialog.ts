import { Component, inject, input, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { UiButton, UiDialog } from '../../../../shared/design-system';
import { TripsService } from '../../data-access/trips.service';

@Component({
  selector: 'app-reservation-dialog',
  imports: [UiButton, UiDialog],
  templateUrl: './reservation-dialog.html',
  styleUrl: './reservation-dialog.scss',
})
export class ReservationDialog {
  private readonly trips = inject(TripsService);
  readonly reservationId = input.required<string>();
  readonly closed = output<void>();
  readonly busy = signal<'pdf' | 'email' | null>(null);
  readonly notice = signal('');
  readonly error = signal('');
  readonly details = rxResource({
    params: () => this.reservationId(),
    stream: ({ params }) => this.trips.reservationDetails(params),
  });

  async exportCopy(action: 'pdf' | 'email') {
    if (this.busy() || !this.details.hasValue()) return;
    this.busy.set(action);
    this.error.set('');
    this.notice.set('');
    const id = this.reservationId();
    try {
      if (action === 'email') {
        await firstValueFrom(this.trips.emailReservation(id));
        this.notice.set('Reserva enviada al correo de tu cuenta.');
      } else {
        const blob = await firstValueFrom(this.trips.reservationPdf(id));
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'reserva-' + id + '.pdf';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      }
    } catch {
      this.error.set(action === 'pdf' ? 'No se pudo descargar el PDF.' : 'No se pudo enviar el correo. Inténtalo más tarde.');
    } finally {
      this.busy.set(null);
    }
  }
}
