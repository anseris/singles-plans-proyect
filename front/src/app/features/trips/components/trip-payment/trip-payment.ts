import { Component, computed, inject, input, output, signal, DestroyRef } from '@angular/core';
import { UiButton, UiDialog } from '../../../../shared/design-system';
import {
  SimulatedCard,
  SIMULATED_PAYMENT_MS,
} from '../../../../shared/components/simulated-card/simulated-card';
import type { TripPaymentMethod } from '../../models/trip.model';

type PaymentStep = 'review' | 'pending' | 'bank' | 'rejected' | 'expired' | 'processing';

@Component({
  selector: 'app-trip-payment',
  imports: [UiDialog, UiButton, SimulatedCard],
  templateUrl: './trip-payment.html',
  styleUrl: './trip-payment.scss',
})
export class TripPayment {
  readonly method = input.required<Exclude<TripPaymentMethod, 'form'>>();
  readonly title = input.required<string>();
  readonly total = input.required<string>();
  readonly phone = input.required<string>();
  readonly approved = output<void>();
  readonly cancelled = output<void>();
  readonly step = signal<PaymentStep>('review');
  readonly remaining = signal(0);
  readonly clock = computed(() => {
    const seconds = this.remaining();
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  });
  private expiresAt = 0;
  private countdown?: ReturnType<typeof setInterval>;
  private processing?: ReturnType<typeof setTimeout>;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      clearInterval(this.countdown);
      clearTimeout(this.processing);
    });
  }

  requestBizum(): void {
    this.step.set('pending');
    this.expiresAt = Date.now() + 180_000;
    this.remaining.set(180);
    this.countdown = setInterval(() => this.checkTime(), 1000);
  }

  private checkTime(): boolean {
    const seconds = Math.ceil((this.expiresAt - Date.now()) / 1000);
    if (seconds <= 0) {
      clearInterval(this.countdown);
      this.step.set('expired');
      return false;
    }
    this.remaining.set(seconds);
    return true;
  }

  reject(): void {
    clearInterval(this.countdown);
    this.step.set('rejected');
  }

  confirm(): void {
    if (this.method() === 'simulated_bizum') {
      if (this.step() !== 'bank' || !this.checkTime()) return;
    } else if (this.step() !== 'review') return;
    clearInterval(this.countdown);
    this.step.set('processing');
    this.processing = setTimeout(() => this.approved.emit(), SIMULATED_PAYMENT_MS);
  }

  close(): void {
    if (this.step() !== 'processing') this.cancelled.emit();
  }
}
