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
