import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { visibleTicks } from '../../../../core/visible-polling';
import { firstValueFrom } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';

interface Plan {
  key: string;
  title: string;
  startsAt: string;
}
interface Person {
  id: string;
  name: string;
}
interface Summary extends Person {
  owner: string;
}
interface Circle extends Summary {
  mine: boolean;
  contacts: Person[];
  members: (Person & { accepted: boolean; expiresAt: string | null })[];
  proposals: (Plan & {
    id: string;
    author: string;
    yes: number;
    no: number;
    vote: boolean | null;
  })[];
}
interface Dashboard {
  circles: Circle[];
  invitations: (Summary & { invite: string; expiresAt: string })[];
  options: Plan[];
}

@Component({
  imports: [DatePipe, RouterLink],
  templateUrl: './circles.html',
  styleUrl: './circles.scss',
})
export class CirclesPage {
  readonly vm = inject(SinglesPlansFacade);
  private http = inject(HttpClient);
  private url = '/api/circles';
  private revision = 0;
  readonly data = signal<Dashboard | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  constructor() {
    effect((cleanup) => {
      const user = this.vm.user()?.id;
      this.data.set(null);
      this.error.set('');
      if (user) void this.load();
      const timer = user && visibleTicks(30000).subscribe(() => {
        if (!this.busy()) void this.load();
      });
      cleanup(() => {
        if (timer) timer.unsubscribe();
        this.revision++;
      });
    });
  }
  async load(id?: string, action?: string, target?: string, yes?: boolean) {
    const revision = ++this.revision;
    this.busy.set(true);
    this.error.set('');
    try {
      if (action) {
        const body = action === 'create' ? { name: target } : { action, target, yes };
        await firstValueFrom(this.http.post(this.url + (id ? '/' + id : ''), body));
        if (revision !== this.revision) return;
      }
      const result = await firstValueFrom(this.http.get<Dashboard>(this.url));
      if (revision === this.revision) this.data.set(result);
    } catch (e: any) {
      if (revision === this.revision) {
        this.data.set(null);
        this.error.set(e.error?.message || 'No se han podido actualizar tus círculos.');
      }
    } finally {
      if (revision === this.revision) this.busy.set(false);
    }
  }
  link(key: string) {
    const [kind, id] = key.split(':');
    return kind === 'trip' ? ['/viajes/detalles', id, 'inscripcion'] : ['/eventos/detalles', id];
  }
}
