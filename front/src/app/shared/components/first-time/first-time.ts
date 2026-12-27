import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UiDialog } from '../../design-system';
import { visibleTicks } from '../../../core/visible-polling';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';

interface Welcome {
  guide: boolean;
  introduce: boolean;
  responsible: string;
  reservationId?: string;
  introductions: string[];
}

@Component({
  selector: 'app-first-time',
  imports: [RouterLink, UiDialog],
  templateUrl: './first-time.html',
  styleUrl: './first-time.scss',
})
export class FirstTime {
  readonly kind = input.required<'events' | 'trips'>();
  readonly planId = input.required<string>();
  readonly user = inject(AuthService).user;
  readonly state = signal<Welcome | null>(null);
  readonly error = signal('');
  readonly saving = signal(false);
  readonly instructionsOpen = signal(false);
  private readonly http = inject(HttpClient);
  private revision = 0;

  constructor() {
    effect(cleanup => {
      const account = this.user()?.id;
      this.kind();
      this.planId();
      this.instructionsOpen.set(false);
      this.state.set(null);
      this.error.set('');
      this.saving.set(false);
      if (!account) return;
      void this.request();
      const timer = visibleTicks(30000).subscribe(() => {
        if (this.state() && !this.saving()) void this.request();
      });
      cleanup(() => {
        this.revision++;
        timer.unsubscribe();
      });
    });
  }

  async request(field?: 'guide' | 'introduce') {
    const current = field ? this.state() : null;
    const revision = ++this.revision;
    const url = '/api/first-time/' + this.kind() + '/' + this.planId();
    this.saving.set(!!field);
    this.error.set('');
    try {
      const result = await firstValueFrom(field && current
        ? this.http.patch<Welcome>(url, { [field]: !current[field] })
        : this.http.get<Welcome>(url));
      if (revision === this.revision) this.state.set(result);
    } catch (error) {
      if (revision !== this.revision) return;
      this.state.set(null);
      if (!(error instanceof HttpErrorResponse && [401, 404].includes(error.status))) {
        this.error.set('No se pudo comprobar tu preferencia. Revisa su estado antes de continuar.');
      }
    } finally {
      if (revision === this.revision) this.saving.set(false);
    }
  }
}
