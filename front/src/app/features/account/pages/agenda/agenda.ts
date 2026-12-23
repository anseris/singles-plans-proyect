import { Component, computed, inject, signal } from '@angular/core';
import { visibleTicks } from '../../../../core/visible-polling';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { EventsService } from '../../../events/data-access/events.service';
import { UiButton } from '../../../../shared/design-system';
import { calendar, calendarZone, type AgendaItem } from './agenda-ics';

export function groupAgenda(items: AgendaItem[], now: number) {
  const groups = [
    { title: 'En curso', items: [] as AgendaItem[] },
    { title: 'Próximos', items: [] as AgendaItem[] },
    { title: 'Pasados', past: true, items: [] as AgendaItem[] },
    { title: 'Cancelados', items: [] as AgendaItem[] },
  ];
  for (const item of items) {
    const index =
      item.status === 'cancelled'
        ? 3
        : Date.parse(item.endsAt) <= now
          ? 2
          : Date.parse(item.startsAt) > now
            ? 1
            : 0;
    groups[index].items.push(item);
  }
  groups[2].items.sort((a, b) => Date.parse(b.endsAt) - Date.parse(a.endsAt));
  return groups.filter((group) => group.items.length);
}

@Component({
  selector: 'app-agenda',
  imports: [RouterLink, UiButton],
  templateUrl: './agenda.html',
  styleUrl: './agenda.scss',
})
export class AgendaPage {
  readonly parse = Date.parse;
  readonly vm = inject(SinglesPlansFacade);
  private readonly events = inject(EventsService);
  readonly zone = computed(() => calendarZone(this.vm.user()?.timezone));
  readonly formatter = computed(
    () =>
      new Intl.DateTimeFormat('es-ES', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: this.zone(),
      }),
  );
  readonly agenda = rxResource({
    params: () => this.vm.user()?.id,
    stream: () => this.events.myAgenda(),
  });

  readonly filters = [
    { key: 'all', label: 'Todos' },
    { key: 'event', label: 'Eventos' },
    { key: 'trip', label: 'Viajes' },
    { key: 'history', label: 'Historial de asistencia' },
  ] as const;
  readonly kind = signal<'all' | 'history' | AgendaItem['kind']>('all');
  private readonly tick = toSignal(visibleTicks(60000));
  readonly offset = signal(0);
  readonly day = signal('');
  readonly weekdays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  readonly dates = computed(
    () =>
      new Intl.DateTimeFormat('sv-SE', {
        timeZone: this.zone(),
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }),
  );
  readonly today = computed(() => {
    this.tick();
    return this.dates().format(Date.now());
  });
  readonly plans = computed(() => {
    this.tick();
    const items = this.agenda.hasValue() ? this.agenda.value() : [];
    return items
      .filter((item) =>
        this.kind() === 'history'
          ? item.kind === 'event' &&
            item.status === 'active' &&
            Date.parse(item.endsAt) <= Date.now()
          : this.kind() === 'all' || this.kind() === item.kind,
      )
      .map((item) => ({
        item,
        start: this.dates().format(Date.parse(item.startsAt)),
        end: this.dates().format(Date.parse(item.endsAt) - 1),
      }));
  });
  readonly month = computed(() => {
    const [year, month] = this.today().split('-').map(Number);
    const first = new Date(Date.UTC(year, month - 1 + this.offset(), 1));
    const label = first.toLocaleDateString('es-ES', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const count = new Date(Date.UTC(year, month + this.offset(), 0)).getUTCDate();
    const plans = this.plans().filter((p) => p.item.status !== 'cancelled');
    const days = Array.from({ length: count }, (_, i) => {
      const key = new Date(+first + i * 86400000).toISOString().slice(0, 10);
      const matches = plans.filter((p) => p.start <= key && p.end >= key);
      return {
        key,
        number: i + 1,
        events: matches.filter((p) => p.item.kind === 'event').length,
        trips: matches.filter((p) => p.item.kind === 'trip').length,
        titles: matches.map((p) => p.item.title).join(', '),
      };
    });
    return { label, days, column: ((first.getUTCDay() + 6) % 7) + 1 };
  });
  changeMonth(offset: number) {
    this.offset.set(offset);
    this.day.set('');
  }
  readonly groups = computed(() => {
    this.tick();
    const day = this.day();
    return groupAgenda(
      this.plans()
        .filter((p) => !day || (p.item.status !== 'cancelled' && p.start <= day && p.end >= day))
        .map((p) => p.item),
      Date.now(),
    );
  });

  download(items: AgendaItem[]) {
    const file = new Blob([calendar(items, this.zone())], {
      type: 'text/calendar;charset=utf-8',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = 'plandeando.ics';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }
}
