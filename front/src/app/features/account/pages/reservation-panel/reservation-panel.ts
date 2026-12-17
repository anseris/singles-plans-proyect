import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { RichText } from '../../../../shared/components/rich-text/rich-text';
import { TripsService } from '../../../trips/data-access/trips.service';
import type { TravelerDocument } from '../../../trips/models/trip.model';

@Component({
  selector: 'app-reservation-panel',
  imports: [CurrencyPipe, DatePipe, RouterLink, RichText],
  templateUrl: './reservation-panel.html',
  styleUrl: './reservation-panel.scss',
})
export class ReservationPanelPage {
  private readonly trips = inject(TripsService);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';
  readonly reservation = rxResource({ stream: () => this.trips.reservation(this.id) });
  readonly downloadError = signal('');
  readonly pdfError = signal('');
  readonly downloadingPdf = signal(false);
  readonly methods = {
    simulated_card: 'Tarjeta (simulada)',
    simulated_bizum: 'Bizum (simulado)',
    form: 'Formulario',
  };

  async downloadTripDetails(): Promise<void> {
    const reservation = this.reservation.value();
    if (!reservation || this.downloadingPdf()) return;
    this.downloadingPdf.set(true);
    this.pdfError.set('');
    try {
      const [trip, { createTripPdf }] = await Promise.all([
        firstValueFrom(this.trips.getPublic(reservation.trip._id)),
        import('./trip-details-pdf'),
      ]);
      createTripPdf(trip).save('detalles-del-viaje.pdf');
    } catch {
      this.pdfError.set('No se pudieron descargar los detalles del viaje. Inténtalo de nuevo.');
    } finally {
      this.downloadingPdf.set(false);
    }
  }

  async download(document: TravelerDocument): Promise<void> {
    this.downloadError.set('');
    try {
      const blob = await firstValueFrom(this.trips.reservationDocument(this.id, document.id));
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = document.name;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      this.downloadError.set('No se pudo descargar el documento.');
    }
  }
}