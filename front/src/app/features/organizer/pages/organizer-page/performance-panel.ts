import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { EventsService } from '../../../events/data-access/events.service';

const percent = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 1 });

@Component({
  selector: 'app-performance-panel',
  templateUrl: './performance-panel.html',
  styleUrl: './performance-panel.scss',
})
export class PerformancePanel {
  private readonly api = inject(EventsService);
  readonly account = input.required<string>();
  readonly canPublishTrips = input.required<boolean>();
  private readonly year = new Date().getFullYear();
  readonly from = signal(this.year + '-01-01');
  readonly to = signal(this.year + '-12-31');
  readonly filters = [
    { key: 'all', label: 'Todos' },
    { key: 'event', label: 'Eventos' },
    { key: 'trip', label: 'Viajes' },
  ] as const;
  readonly selection = signal<'all' | 'event' | 'trip'>('all');
  readonly kind = computed(() => this.canPublishTrips() ? this.selection() : 'event');
  readonly range = computed(() => {
    const from = new Date(this.from() + 'T00:00:00');
    const until = new Date(this.to() + 'T00:00:00');
    if (!(from <= until)) return undefined;
    // Avanzar un día local respeta los cambios de hora del último día.
    until.setDate(until.getDate() + 1);
    return { account: this.account(), from: from.toISOString(), until: until.toISOString() };
  });
  readonly report = rxResource({
    params: () => this.range(),
    stream: ({ params }) => this.api.organizerPerformance(params.from, params.until),
  });

  rate(value: number, total: number) {
    return total ? percent.format(value / total) : '—';
  }
}
