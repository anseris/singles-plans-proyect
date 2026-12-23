import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, effect, inject, signal } from '@angular/core';
import { Subject, Subscription } from 'rxjs';
import { visibleTicks } from '../../../core/visible-polling';
import { SinglesPlansFacade } from '../../../core/application/singles-plans.facade';
import { TripsService } from '../../../features/trips/data-access/trips.service';

export interface WaitlistStatus {
  waitOnly?: boolean;
  available: boolean;
  full: boolean;
  enrolled: boolean;
  position: number;
  expiresAt?: string;
  offerId?: string;
}

@Injectable({ providedIn: 'root' })
export class WaitlistApi {
  private readonly http = inject(HttpClient);

  request(method: string, url: string) {
    return this.http.request<WaitlistStatus>(method, url);
  }
}

// Una instancia por ficha, compartida entre la barra móvil y el panel de escritorio.
@Injectable()
export class WaitlistService {
  private readonly api = inject(WaitlistApi);
  private readonly vm = inject(SinglesPlansFacade);
  private readonly trips = inject(TripsService);
  private readonly path = signal('');
  private request?: Subscription;
  readonly status = signal<WaitlistStatus | null>(null);
  readonly confirmed = new Subject<void>();
  readonly error = signal('');
  readonly busy = signal(false);

  constructor() {
    effect((cleanup) => {
      const url = this.path();
      this.vm.user();
      this.status.set(null);
      this.busy.set(false);
      this.error.set('');
      if (!url) return;
      this.send('GET', url);
      const poll = visibleTicks(30000).subscribe(() => {
        if (!this.busy()) this.send('GET', url);
      });
      cleanup(() => {
        poll.unsubscribe();
        this.request?.unsubscribe();
      });
    });
  }

  watch(kind: 'events' | 'trips', id: string) {
    this.path.set('/api/' + kind + '/' + encodeURIComponent(id) + '/waitlist');
  }

  change(method: 'POST' | 'DELETE' | 'GET') {
    if (method !== 'GET' && !this.vm.user()) {
      this.vm.openAuth('login');
      return;
    }
    if (!this.busy()) this.send(method, this.path());
  }

  private send(method: string, url: string) {
    this.request?.unsubscribe();
    this.busy.set(method !== 'GET');
    this.request = this.api.request(method, url).subscribe({
      next: (status) => {
        const confirmed = status.enrolled && this.status()?.position && url.startsWith('/api/events/');
        this.status.set(status);
        this.busy.set(false);
        this.error.set('');
        if (confirmed) this.confirmed.next();
        if (confirmed || method !== 'GET') this.trips.changes.next();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(error.error?.message ?? 'No se pudo consultar la lista de espera.');
        if (error.status === 401) this.vm.openAuth('login');
      },
    });
  }
}
