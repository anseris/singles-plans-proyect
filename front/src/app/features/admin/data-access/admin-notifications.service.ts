import { Injectable, inject, signal } from '@angular/core';
import { EMPTY, Subject, catchError, merge, startWith, switchMap, timer } from 'rxjs';
import { whileVisible } from '../../../core/visible-polling';
import { AdminService } from './admin.service';

@Injectable({ providedIn: 'root' })
export class AdminNotifications {
  private readonly api = inject(AdminService);
  private readonly refreshRequests = new Subject<void>();
  readonly support = signal(0);
  readonly payments = signal({ trips: 0, events: 0 });
  readonly total = signal<number | undefined>(undefined);

  watch(): () => void {
    const subscription = whileVisible(merge(timer(30_000, 30_000), this.refreshRequests)
      .pipe(
        startWith(null),
        switchMap(() => this.api.pendingNotificationCount().pipe(catchError(() => EMPTY))),
      ))
      .subscribe(({ total, payments, support }) => {
        this.support.set(support ?? 0);
        this.total.set(total);
        this.payments.set(payments ?? { trips: 0, events: 0 });
      });
    return () => {
      subscription.unsubscribe();
      this.total.set(undefined);
      this.support.set(0);
      this.payments.set({ trips: 0, events: 0 });
    };
  }

  refresh(): void {
    this.refreshRequests.next();
  }
}
