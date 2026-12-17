import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TripsService } from '../../../trips/data-access/trips.service';

@Component({
  selector: 'app-reservations',
  imports: [CurrencyPipe, DatePipe, RouterLink],
  templateUrl: './reservations.html',
  styleUrl: './reservations.scss',
})
export class ReservationsPage {
  private readonly trips = inject(TripsService);
  readonly reservations = rxResource({ stream: () => this.trips.reservations() });
}