import { WaitlistApi } from '../../../../shared/components/waitlist/waitlist.service';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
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

const roomTrip: TripItem = {
  ...sampleTrip,
  hotel: { ...sampleTrip.hotel, name: 'Hotel Prueba' },
  rooming: {
    enabled: true,
    single: { supplement: 20, available: 2, remaining: 2 },
    shared: { supplement: 0, available: 4, remaining: 4 },
  },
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
            myInterests: () => of([]),
            expressInterest: () => of(undefined),
            removeInterest: () => of(undefined),
            mine: { error: () => undefined, isLoading: () => false },
            bookingFor: () => (booked ? { _id: 'reserva', status: 'active', totalPrice: 250 } : undefined),
            reservationDetails: vi.fn(() => of({
              title: 'Viaje de prueba', sections: [{ title: 'Pago', rows: [{ label: 'Total', value: '150 €' }] }],
            })),
            emailReservation: vi.fn(() => of(null)),
            contactOrganizer: vi.fn(() => of({ ok: true })),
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

  it('muestra otras fechas y bloquea la inscripción a una salida cancelada', async () => {
    const fixture = await render({
      ...sampleTrip, operation: 'cancelled', origin: 'Origen de prueba', modality: 'Circuito',
      departures: [{ _id: 'trip-2', startsAt: '2027-08-03T08:00:00Z', endsAt: '2027-08-05T18:00:00Z',
        price: 180, availableSeats: 2, operation: 'confirmed' }],
    });
    const page: HTMLElement = fixture.nativeElement;
    expect(page.textContent).toContain('Salida cancelada');
    expect(page.textContent).toContain('Origen de prueba');
    expect(page.textContent).toContain('Circuito');
    expect(page.querySelector('nav a')?.getAttribute('href')).toBe('/viajes/detalles/trip-2');
    expect(page.querySelector('app-waitlist')).toBeNull();
    expect(page.textContent).not.toContain('Apuntarme');
  });

  it('abre las instrucciones y permite contactar desde la reserva', async () => {
    const fixture = await render(sampleTrip, true);
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('app-first-time')).toBeNull();
    const trigger = root.querySelector<HTMLButtonElement>('app-booking-actions .trigger')!;
    const open = (label: string) => {
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      trigger.click();
      fixture.detectChanges();
      const options = root.querySelectorAll<HTMLButtonElement>('app-booking-actions .options button');
      expect(options.length).toBe(4);
      Array.from(options).find(button => button.textContent.trim() === label)!.click();
    };
    open('Ver reserva');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('dialog')?.textContent).toContain('150 €');
    const exports = root.querySelectorAll<HTMLButtonElement>('dialog p-button button');
    expect(exports[0].textContent).toContain('Descargar PDF');
    exports[1].click();
    await fixture.whenStable();
    expect(TestBed.inject(TripsService).emailReservation).toHaveBeenCalledWith('reserva');
    root.querySelector<HTMLButtonElement>('dialog button')!.click();
    fixture.detectChanges();
    open('Ver instrucciones');
    fixture.detectChanges();
    expect(root.querySelectorAll('dialog li')).toHaveLength(3);
    expect(root.querySelector('dialog a')?.getAttribute('href')).toBe('/cuenta/reservas/reserva');
    root.querySelector<HTMLButtonElement>('dialog button')!.click();
    fixture.detectChanges();
    open('Contactar con el organizador');
    fixture.detectChanges();
    const input = root.querySelector('textarea')!;
    input.value = '¿Dónde quedamos?';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('dialog p-button button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(TestBed.inject(TripsService).contactOrganizer).toHaveBeenCalledWith('trip-1', input.value);
    expect(root.textContent).toContain('Correo enviado');
  });

  it('muestra la reserva y las condiciones antes de cancelar', async () => {
    const fixture = await render(
      { ...sampleTrip, cancellationPolicy: '<p>Hasta siete días antes</p>' },
      true,
    );
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.trip-hero-media .stamp')?.textContent).toContain(
      'Ya estás apuntado',
    );
    expect(root.textContent).not.toContain('Apuntarme');
    root.querySelector<HTMLButtonElement>('app-booking-actions .trigger')!.click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('app-booking-actions .cancel')!.click();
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
        stops: [
          {
            province: 'Madrid',
            locality: 'Madrid',
            location: 'Estación',
            latitude: null,
            longitude: null,
            price: 10,
          },
        ],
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

    expect(fixture.nativeElement.querySelector('.trip-hero-media .trip-full-stamp')?.textContent).toBe('Completo');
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

  it('muestra la categoría como sello sobre la imagen y avisa de la habitación', async () => {
    const fixture = await render(roomTrip);
    const root: HTMLElement = fixture.nativeElement;

    expect(root.querySelector('.trip-hero-media .trip-detail-category')?.textContent).toContain(
      'Aventura',
    );
    expect(root.querySelector('.trip-hero-title .trip-room-hint')?.textContent).toContain(
      'Habitación individual +20',
    );
    expect(root.querySelector('.trip-summary-facts')?.textContent).toContain(
      'Habitación individual +20',
    );
  });

  it('coloca la pestaña de habitación tras hotel y conserva la elección al inscribirse', async () => {
    const fixture = await render(roomTrip);
    const root: HTMLElement = fixture.nativeElement;
    const tabIds = Array.from(root.querySelectorAll<HTMLButtonElement>('.trip-tabs [role="tab"]'))
      .map((tab) => tab.id)
      .filter((id) => id === 'trip-tab-hotel' || id === 'trip-tab-rooming');

    expect(tabIds).toEqual(['trip-tab-hotel', 'trip-tab-rooming']);

    root.querySelector<HTMLButtonElement>('#trip-tab-rooming')!.click();
    fixture.detectChanges();
    root.querySelector<HTMLInputElement>('input[name="tripRoom"][value="single"]')!.click();
    fixture.detectChanges();

    expect(root.querySelector('.trip-booking-total strong')?.textContent).toContain('270');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.componentInstance.startBooking();
    expect(navigate).toHaveBeenCalledWith(
      ['/viajes/detalles', 'trip-1', 'inscripcion'],
      expect.objectContaining({ queryParams: expect.objectContaining({ habitacion: 'single' }) }),
    );
    navigate.mockRestore();
  });

  it('no permite cambiar la habitación cuando ya existe una reserva', async () => {
    const fixture = await render(roomTrip, true);
    const root: HTMLElement = fixture.nativeElement;

    expect(root.querySelector('.trip-summary-facts')?.textContent).not.toContain(
      'Habitación individual +',
    );
    expect(root.querySelector('.trip-room-hint')).toBeNull();
    root.querySelector<HTMLButtonElement>('#trip-tab-rooming')!.click();
    fixture.detectChanges();
    expect(root.querySelector('.trip-tab-content')?.textContent).toContain(
      'no se puede modificar desde esta ficha',
    );
  });
});
