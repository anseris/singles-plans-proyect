import { WaitlistApi } from '../../../../shared/components/waitlist/waitlist.service';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { TripsService } from '../../data-access/trips.service';
import type { TripItem } from '../../models/trip.model';
import { TripDetailPage } from './trip-detail';

const sampleTrip: TripItem = {
  _id: 'trip-1',
  title: 'Viaje de prueba',
  description: '<p>Descripción.</p>',
  category: 'Aventura',
  destination: 'Pirineos',
  startsAt: '2027-07-01T10:00:00.000Z',
  endsAt: '2027-07-03T18:00:00.000Z',
  days: 3,
  price: 250,
  capacity: 12,
  imageUrl: '',
  detailImageUrl: '',
  itinerary: [],
  moreInfo: { offers: '', includes: '', excludes: '' },
  hotel: {
    name: '',
    description: '',
    imageUrl: '',
    location: '',
    latitude: null,
    longitude: null,
    website: '',
  },
  insurances: [
    { id: 'insurance-1', name: 'Asistencia', price: 15, coverage: ['Asistencia médica'] },
    { id: 'insurance-2', name: 'Equipaje', price: 8, coverage: ['Pérdida de equipaje'] },
  ],
  ageRange: { min: 25, max: 45 },
  cancellationPolicy: '',
  bus: { enabled: false, stops: [] },
  coordinator: false,
  createdAt: '2026-12-01T10:00:00.000Z',
};

describe('TripDetailPage', () => {
  async function render(trip: TripItem, booked = false) {
    TestBed.configureTestingModule({
      imports: [TripDetailPage],
      providers: [
        { provide: WaitlistApi, useValue: { request: () => of({ available: true, full: false }) } },
        { provide: SinglesPlansFacade, useValue: { user: () => null } },
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: () => trip._id } } },
        },
        {
          provide: TripsService,
          useValue: {
            getPublic: () => of(trip),
            mine: { error: () => undefined, isLoading: () => false },
            bookingFor: () => (booked ? { status: 'active', totalPrice: 250 } : undefined),
            cancel: () => of({}),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(TripDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('muestra la reserva y las condiciones antes de cancelar', async () => {
    const fixture = await render(
      { ...sampleTrip, cancellationPolicy: '<p>Hasta siete días antes</p>' },
      true,
    );
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.trip-hero-media .stamp')?.textContent).toContain('Ya estás apuntado');
    expect(root.textContent).not.toContain('Apuntarme');
    root.querySelector<HTMLButtonElement>('.trip-booking-card button')!.click();
    fixture.detectChanges();
    expect(root.querySelector('[role="dialog"]')?.textContent).toContain('Hasta siete días antes');
    expect(fixture.componentInstance.cancelled()).toBe(false);
  });

  it('muestra de forma visible precio, plazas, inclusiones, exclusiones y cancelación', async () => {
    const fixture = await render({
      ...sampleTrip,
      availableSeats: 4,
      moreInfo: { offers: '', includes: '<p>Desayuno diario</p>', excludes: '<p>Vuelos</p>' },
      cancellationPolicy: '<p>Hasta siete días antes</p>',
      bus: {
        enabled: true,
        stops: [{ province: 'Madrid', locality: 'Madrid', location: 'Estación', latitude: null, longitude: null, price: 10 }],
      },
    });
    const summary: HTMLElement = fixture.nativeElement.querySelector('.trip-summary');

    expect(summary.querySelector('.trip-summary-price')?.textContent).toContain('250');
    expect(summary.textContent).toContain('4 de 12 plazas disponibles');
    expect(summary.textContent).toContain('Autobús con 1 parada');
    expect(summary.querySelectorAll('details[open]').length).toBe(0);
    expect(summary.querySelector('.includes')?.textContent).toContain('Desayuno diario');
    expect(summary.querySelector('.excludes')?.textContent).toContain('Vuelos');
    expect(summary.querySelector('.cancellation')?.textContent).toContain('Hasta siete días antes');
  });

  it('avisa cuando faltan datos y cuando el viaje está completo', async () => {
    const fixture = await render({ ...sampleTrip, availableSeats: 0 });
    const text = fixture.nativeElement.querySelector('.trip-summary').textContent as string;

    expect(text).toContain('Completo · 12 plazas');
    expect(text).toContain('Transporte no incluido');
    expect(text).toContain('no tiene condiciones de cancelación publicadas');
  });

  it('shows every offered insurance and the age range', async () => {
    const fixture = await render(sampleTrip);
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('Asistencia');
    expect(text).toContain('Equipaje');
    expect(text).toContain('25–45 años');
  });

  it('keeps displaying a legacy single insurance field', async () => {
    const fixture = await render({
      ...sampleTrip,
      insurances: [],
      insurance: { id: 'legacy', name: 'Seguro antiguo', price: 12, coverage: [] },
    });

    expect(fixture.nativeElement.textContent).toContain('Seguro antiguo');
  });
});
