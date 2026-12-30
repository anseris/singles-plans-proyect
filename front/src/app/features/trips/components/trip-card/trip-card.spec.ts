import { TripsService } from '../../data-access/trips.service';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { TripItem } from '../../models/trip.model';
import { TripCard } from './trip-card';

const sampleTrip: TripItem = {
  _id: 'trip-1',
  title: 'Escapada a los Pirineos',
  description: '<p>Una ruta inolvidable.</p>',
  category: 'Aventura',
  destination: 'Pirineos',
  startsAt: '2026-12-31T09:00:00.000Z',
  endsAt: '2027-01-02T18:00:00.000Z',
  days: 3,
  price: 240,
  capacity: 18,
  imageUrl: 'data:image/png;base64,abc',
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
  insurances: [],
  ageRange: null,
  cancellationPolicy: '',
  bus: { enabled: false, stops: [] },
  coordinator: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('TripCard', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TripCard],
      providers: [provideRouter([]), {
        provide: TripsService, useValue: { bookingFor: () => undefined },
      }],
    }).compileComponents();
  });

  it('distingue una salida cerrada del aforo completo y enlaza las fechas', () => {
    const fixture = TestBed.createComponent(TripCard);
    fixture.componentRef.setInput('trip', { ...sampleTrip, availableSeats: 0, operation: 'closed', departureCount: 3 });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Inscripciones cerradas');
    expect(fixture.nativeElement.textContent).toContain('Ver las 3 fechas');
    expect(fixture.nativeElement.textContent).not.toContain('Completo');
    expect(fixture.nativeElement.querySelector('.trip-card-full')).toBeNull();
  });

  it('enlaza a la lista desde la ficha cuando se agotan las plazas', () => {
    const fixture = TestBed.createComponent(TripCard);
    const card = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('trip', { ...sampleTrip, availableSeats: 0, bookedCount: 17 });
    fixture.detectChanges();
    expect(card.querySelector('.card-art .trip-full-stamp')?.textContent).toBe('Completo');
    const link = card.querySelector('.trip-card-full a');
    expect(link?.textContent).toBe('Apúntate a la lista de espera');
    expect(link?.getAttribute('href')).toBe('/viajes/detalles/trip-1');
    fixture.componentRef.setInput('trip', { ...sampleTrip, availableSeats: 1 });
    fixture.detectChanges();
    expect(card.querySelector('.trip-full-stamp')).toBeNull();
    expect(card.querySelector('.trip-card-full')).toBeNull();
  });

  it('distingue la reserva activa de la prerreserva', () => {
    const trips = TestBed.inject(TripsService);
    for (const status of ['active', 'pre_reserved'] as const) {
      trips.bookingFor = trip => ({ _id: 'reserva', trip, status, updatedAt: '', totalPrice: 90 });
      const fixture = TestBed.createComponent(TripCard);
      fixture.componentRef.setInput('trip', { ...sampleTrip, bookedCount: sampleTrip.capacity });
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Completo');
      expect(fixture.nativeElement.textContent).not.toContain('Apúntate a la lista de espera');
      expect(fixture.nativeElement.textContent).toContain(
        status === 'active' ? 'Ya estás apuntado' : 'Prerreserva pendiente de pago',
      );
    }
  });

  it('muestra imagen, nombre, fechas, lugar, precio desde y enlace de detalle', () => {
    const fixture = TestBed.createComponent(TripCard);
    fixture.componentRef.setInput('trip', sampleTrip);
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.trip-card-photo')?.getAttribute('src')).toBe(
      sampleTrip.imageUrl,
    );
    expect(element.querySelector('h3')?.textContent).toContain('Escapada a los Pirineos');
    expect(element.querySelector('.trip-card-category')?.textContent).toContain('Aventura');
    expect(element.querySelector('.trip-card-location')?.textContent).toContain('Pirineos');
    const dates = element.querySelector('.trip-card-dates')?.textContent ?? '';
    expect(dates).toContain('2026');
    expect(dates).toContain('2027');
    expect(element.querySelector('.price')?.textContent).toContain('240');
    expect(element.querySelector('a')?.textContent).toContain('Ver detalle');
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/viajes/detalles/trip-1');
    expect(element.querySelector('.trip-card-features')).toBeNull();
  });

  it('indica cuántas personas están apuntadas', () => {
    const fixture = TestBed.createComponent(TripCard);
    const attendees = () =>
      (fixture.nativeElement as HTMLElement).querySelector('.trip-card-attendees')?.textContent;
    fixture.componentRef.setInput('trip', { ...sampleTrip, bookedCount: 3 });
    fixture.detectChanges();
    expect(attendees()).toContain('3 personas apuntadas');
    fixture.componentRef.setInput('trip', { ...sampleTrip, bookedCount: 1 });
    fixture.detectChanges();
    expect(attendees()).toContain('1 persona apuntada');
    fixture.componentRef.setInput('trip', sampleTrip);
    fixture.detectChanges();
    expect(attendees()).toContain('0 personas apuntadas');
  });

  it('muestra indicadores para autobús y coordinador cuando están disponibles', () => {
    const fixture = TestBed.createComponent(TripCard);
    fixture.componentRef.setInput('trip', {
      ...sampleTrip,
      bus: { enabled: true, stops: [] },
      coordinator: true,
    });
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[aria-label="Autobús disponible"]')?.textContent).toContain('Autobús');
    expect(element.querySelector('[aria-label="Con coordinador"]')?.textContent).toContain('Coordinador');
    expect(element.querySelectorAll('.trip-card-feature svg')).toHaveLength(2);
  });
});
