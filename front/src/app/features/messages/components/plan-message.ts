import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ChatPlan } from '../models/message.model';

export const labels = { event: 'Evento', trip: 'Viaje', spontaneous: 'Plan rápido' };
const routes = {
  event: '/eventos/detalles',
  trip: '/viajes/detalles',
  spontaneous: '/eventos/rapidos',
};

@Component({
  selector: 'app-plan-message',
  imports: [DatePipe, RouterLink],
  template: `
    @if (visible(); as item) {
      <a [routerLink]="[routes[item.kind], item.id]">
        <small>{{ labels[item.kind] }} · {{ item.startsAt | date: 'dd/MM/yyyy, HH:mm' }}</small>
        <strong>{{ item.title }}</strong>
        <span>Ver plan →</span>
      </a>
    } @else {
      <small>Este plan ya no está disponible.</small>
    }
  `,
  styles: `
    a {
      display: grid;
      gap: 0.3rem;
      padding: 0.75rem;
      background: white;
      border: 1px solid var(--line);
      border-left: 4px solid var(--sea);
      border-radius: 0.6rem;
      color: var(--ink);
      text-decoration: none;
      overflow-wrap: anywhere;
    }
    small {
      color: var(--muted);
    }
    span {
      color: var(--sea);
      font-weight: 700;
      font-size: 0.8rem;
    }
    a:hover span {
      text-decoration: underline;
    }
  `,
})
export class PlanMessage {
  readonly labels = labels;
  readonly routes = routes;
  readonly plan = input<ChatPlan | null>();
  readonly visible = computed(() => {
    const p = this.plan();
    return p &&
      Object.hasOwn(routes, p.kind) &&
      /^[a-f0-9]{24}$/.test(p.id) &&
      Number.isFinite(Date.parse(p.startsAt))
      ? p
      : null;
  });
}
