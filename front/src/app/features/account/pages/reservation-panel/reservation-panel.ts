import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { AuthService } from '../../../../core/auth/auth.service';
import { RichText } from '../../../../shared/components/rich-text/rich-text';
import { TripsService } from '../../../trips/data-access/trips.service';
import type { TravelerDocument, TravelerTask } from '../../../trips/models/trip.model';

@Component({
  selector: 'app-reservation-panel',
  imports: [CurrencyPipe, DatePipe, RouterLink, RichText],
  templateUrl: './reservation-panel.html',
  styleUrl: './reservation-panel.scss',
})
export class ReservationPanelPage {
  private readonly trips = inject(TripsService);
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.paramMap ?? of(this.route.snapshot.paramMap));
  private readonly auth = inject(AuthService);
  readonly reservation = rxResource({
    params: () => ({ id: this.params()?.get('id') ?? '', user: this.auth.user()?.id }),
    stream: ({ params }) => this.trips.reservation(params.id),
  });
  readonly completed = computed(() => this.reservation.value()?.checklist?.filter(t => t.done).length ?? 0);
  readonly saving = signal(false);
  readonly taskError = signal('');

  async toggle(task: TravelerTask, checkbox: HTMLInputElement) {
    const item = this.reservation.value();
    const done = checkbox.checked;
    checkbox.checked = task.done;
    if (!item || this.saving()) return;
    this.saving.set(true);
    this.taskError.set('');
    try {
      await firstValueFrom(this.trips.setTask(item._id, task.id, done));
      if (this.reservation.value() === item) {
        this.reservation.set({ ...item, checklist: item.checklist?.map(t => t.id === task.id ? { ...t, done } : t) });
      }
    } catch {
      this.taskError.set('No se pudo guardar la tarea. Recarga la reserva e inténtalo de nuevo.');
    } finally {
      this.saving.set(false);
    }
  }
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

  documentsFor(kind: string) {
    return this.reservation.value()?.documents.filter(doc => doc.kind === kind) ?? [];
  }

  async download(document: TravelerDocument): Promise<void> {
    this.downloadError.set('');
    try {
      const blob = await firstValueFrom(this.trips.reservationDocument(this.params()!.get('id')!, document.id));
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
