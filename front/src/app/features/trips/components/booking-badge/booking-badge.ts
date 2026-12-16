import { Component, input } from '@angular/core';

@Component({
  selector: 'app-booking-badge',
  templateUrl: './booking-badge.html',
  styleUrl: './booking-badge.scss',
  host: {
    role: 'status',
    '[class.pending]': 'pending()',
    '[class.stamp]': 'stamp()',
  },
})
export class BookingBadge {
  readonly pending = input.required<boolean>();
  readonly stamp = input(false);
}
