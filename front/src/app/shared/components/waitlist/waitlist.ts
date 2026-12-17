import { outputFromObservable } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { Component, effect, inject, input, output } from '@angular/core';
import { UiButton } from '../../design-system';
import { WaitlistService } from './waitlist.service';

@Component({
  selector: 'app-waitlist',
  imports: [DatePipe, UiButton],
  templateUrl: './waitlist.html',
  styleUrl: './waitlist.scss',
})
export class Waitlist {
  readonly kind = input.required<'events' | 'trips'>();
  readonly planId = input.required<string>();
  readonly accept = output<string>();
  readonly queue = inject(WaitlistService);

  readonly confirmed = outputFromObservable(this.queue.confirmed);

  constructor() {
    effect(() => this.queue.watch(this.kind(), this.planId()));
  }
}
