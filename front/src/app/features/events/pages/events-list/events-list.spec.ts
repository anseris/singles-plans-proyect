import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { TripsService } from '../../../trips/data-access/trips.service';
import type { TripItem } from '../../../trips/models/trip.model';
import { IpGeolocationService } from '../../data-access/ip-geolocation.service';
import { EventsList } from './events-list';

describe('Favoritos de viajes', () => {
  it('actualiza la lista solo tras guardar y muestra los errores', async () => {
    const user = signal<{ id: string } | null>({ id: 'user-1' });
    const trip: TripItem = {
      _id: 'trip-1', title: 'Viaje de prueba', description: '', category: '',
      destination: 'Destino', startsAt: '2030-01-01', endsAt: '2030-01-02',
      days: 2, price: 100, capacity: 10, imageUrl: '', detailImageUrl: '', itinerary: [],
      moreInfo: { offers: '', includes: '', excludes: '' },
      hotel: { name: '', description: '', imageUrl: '', location: '', latitude: null, longitude: null, website: '' },
      insurances: [], ageRange: null, cancellationPolicy: '', bus: { enabled: false, stops: [] },
      coordinator: false, createdAt: '2029-01-01',
    };
    const api = {
      favoriteTrips: vi.fn(() => of([trip])),
      myTripCounts: () => of({ upcoming: 0, past: 0 }),
      addFavoriteTrip: vi.fn(() => of(undefined)),
      removeFavoriteTrip: vi.fn(() => of(undefined)),
    };
    const vm = {
      user, activeSection: signal('trips'), adminView: signal(false), organizerView: signal(false),
      initialized: signal(false), events: signal([]), loadEvents: vi.fn(),
      openAuth: vi.fn(),
    };
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { data: { section: 'trips' } } } },
        { provide: SinglesPlansFacade, useValue: vm },
        { provide: TripsService, useValue: api },
        { provide: IpGeolocationService, useValue: { location: signal(null) } },
      ],
    }).overrideComponent(EventsList, { set: { template: '' } }).compileComponents();
    const fixture = TestBed.createComponent(EventsList);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;
    expect(page.favoriteTrips.value()).toEqual([trip]);
    await page.toggleFavoriteTrip(trip);
    expect(api.removeFavoriteTrip).toHaveBeenCalledWith('trip-1');
    expect(page.favoriteTrips.value()).toEqual([]);
    api.addFavoriteTrip.mockReturnValueOnce(throwError(() => new Error('red')));
    await page.toggleFavoriteTrip(trip);
    expect(page.favoriteTrips.value()).toEqual([]);
    expect(page.favoriteTripError()).toContain('No se pudo actualizar');
    await page.toggleFavoriteTrip(trip);
    expect(page.favoriteTrips.value()).toEqual([trip]);
    user.set(null);
    fixture.detectChanges();
    await page.toggleFavoriteTrip(trip);
    expect(vm.openAuth).toHaveBeenCalledWith('login');
  });
});
