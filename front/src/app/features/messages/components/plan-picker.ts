import { DatePipe } from '@angular/common';
import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { MessagesService } from '../data-access/messages.service';
import type { PlanOption } from '../models/message.model';
import { labels } from './plan-message';

@Component({
  selector: 'app-plan-picker',
  imports: [DatePipe],
  template: `
    <button type="button" [disabled]="sending()" [attr.aria-expanded]="open()" (click)="toggle()">
      {{ open() ? 'Cerrar selector' : 'Compartir plan' }}
    </button>
    @if (open()) {
      <form (submit)="$event.preventDefault(); search(term.value)">
        <input
          #term
          type="search"
          maxlength="100"
          placeholder="Buscar por título"
          aria-label="Buscar plan por título"
        />
        <button [disabled]="loading()">Buscar</button>
      </form>
      <p>Solo tú ves la marca de favorito. Al enviar se comparte la ficha del plan.</p>
      @if (loading()) {
        <p role="status">Buscando planes…</p>
      } @else if (error()) {
        <p role="alert">{{ error() }}</p>
      } @else {
        <div class="plans">
          @for (p of options(); track p.kind + p.id) {
            <button type="button" [disabled]="sending()" (click)="share.emit(p)">
              <strong>{{ p.title }}</strong>
              <small
                >{{ p.favorite ? '★ Favorito · ' : '' }}{{ labels[p.kind] }} ·
                {{ p.startsAt | date: 'dd/MM/yyyy, HH:mm' }}</small
              >
              <span>Enviar</span>
            </button>
          } @empty {
            <p>No hay planes disponibles con esa búsqueda.</p>
          }
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: block;
      padding: 0.5rem 0.85rem;
    }
    button,
    input {
      padding: 0.55rem 0.75rem;
      border: 1px solid var(--line);
      background: white;
      color: var(--sea);
      border-radius: 0.7rem;
      font: inherit;
      font-size: 0.8rem;
    }
    button {
      cursor: pointer;
      font-weight: 700;
    }
    button:hover {
      background: var(--brand-soft);
    }
    form {
      display: flex;
      gap: 0.4rem;
      margin-top: 0.5rem;
    }
    input {
      flex: 1;
      min-width: 0;
    }
    .plans {
      display: grid;
      gap: 0.3rem;
      max-height: 13rem;
      overflow: auto;
    }
    .plans button {
      display: grid;
      grid-template-columns: 1fr auto;
      text-align: left;
      overflow-wrap: anywhere;
      gap: 0.3rem;
    }
    span {
      grid-area: 1/2/3/3;
      align-self: center;
    }
    small,
    p {
      color: var(--muted);
      font-size: 0.75rem;
    }
  `,
})
export class PlanPicker {
  readonly labels = labels;
  readonly scope = input.required<string>();
  readonly sending = input.required<boolean>();
  readonly share = output<PlanOption>();
  readonly open = signal(false);
  readonly loading = signal(false);
  readonly options = signal<PlanOption[]>([]);
  readonly error = signal('');
  private api = inject(MessagesService);
  private revision = 0;

  constructor() {
    effect((cleanup) => {
      this.scope();
      untracked(() => this.close());
      cleanup(() => {
        this.revision++;
      });
    });
  }

  close() {
    this.revision++;
    this.open.set(false);
    this.options.set([]);
  }

  toggle() {
    if (this.open()) return this.close();
    this.open.set(true);
    void this.search('');
  }

  async search(q: string) {
    const revision = ++this.revision;
    this.loading.set(true);
    this.error.set('');
    try {
      const options = await firstValueFrom(this.api.plans(q.trim()));
      if (revision === this.revision) this.options.set(options);
    } catch {
      if (revision === this.revision) this.error.set('No se pudieron consultar tus planes.');
    } finally {
      if (revision === this.revision) this.loading.set(false);
    }
  }
}
