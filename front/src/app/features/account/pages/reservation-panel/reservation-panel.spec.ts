import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { ReservationPanelPage } from './reservation-panel';

registerLocaleData(localeEs, 'es-ES');

const reservation = {
  _id: 'r1',
  status: 'active',
  createdAt: '2030-01-01T00:00:00Z',
  updatedAt: '2030-01-01T00:00:00Z',
  trip: {
    _id: 't1',
    title: 'Viaje de prueba',
    destination: 'Destino',
    startsAt: '2030-05-01T00:00:00Z',
    endsAt: '2030-05-03T00:00:00Z',
    days: 3,
    imageUrl: '',
    itinerary: [{ title: 'Día 1', description: '', imageUrl: '' }],
    hotel: { name: 'Hotel Demo', location: 'Calle de prueba 1', website: 'https://hotel.example.test' },
    cancellationPolicy: '<p>Cancelación gratuita</p><ul><li>Hasta 30 días antes</li></ul>',
  },
  payment: {
    status: 'paid',
    method: 'simulated_card',
    paidAt: null,
    basePrice: 100,
    insuranceTotal: 0,
    busTotal: 0,
    totalPrice: 100,
  },
  insurances: [],
  busStop: null,
  documents: [{ id: 'd1', kind: 'voucher', name: 'Bono hotel', mimeType: 'application/pdf', size: 10, uploadedAt: '2030-01-02T00:00:00Z' }],
  coordinator: { name: 'Ana Demo', phone: '600000000', email: 'coord@example.test' },
};

describe('ReservationPanelPage', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [
        { provide: LOCALE_ID, useValue: 'es-ES' },
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: new Map([['id', 'r1']]) } } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ReservationPanelPage);
    fixture.detectChanges();
    return { http, fixture };
  }

  it('muestra alojamiento y condiciones con formato, sin el itinerario', async () => {
    const { http, fixture } = setup();
    http.expectOne('/api/trips/mine/reservations/r1').flush(reservation);
    await fixture.whenStable();
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Pago registrado');
    expect(text).toContain('Bono hotel');
    expect(text).toContain('Ana Demo');
    expect(text).toContain('Hotel Demo');
    expect(text).toContain('Calle de prueba 1');
    expect(fixture.nativeElement.querySelector('a[href="https://hotel.example.test"]')).not.toBeNull();
    expect(text).toContain('Cancelación gratuita');
    expect(fixture.nativeElement.querySelector('#cancel-title + app-rich-text li')?.textContent).toContain(
      'Hasta 30 días antes',
    );
    expect(text).not.toContain('Itinerario');
    expect(text).not.toContain('Día 1');
    expect(text).not.toContain('<ul>');
  });

  it('avisa cuando no se pueden obtener los detalles para el PDF', async () => {
    const { http, fixture } = setup();
    http.expectOne('/api/trips/mine/reservations/r1').flush(reservation);
    await fixture.whenStable();
    fixture.detectChanges();
    const download = fixture.componentInstance.downloadTripDetails();
    http.expectOne('/api/trips/t1').flush({}, { status: 500, statusText: 'Error' });
    await download;
    expect(fixture.componentInstance.pdfError()).toContain('No se pudieron descargar');
    expect(fixture.componentInstance.downloadingPdf()).toBe(false);
  });

  it('muestra la lista vacía sin progreso ni casillas', async () => {
    const { http, fixture } = setup();
    http.expectOne('/api/trips/mine/reservations/r1').flush({ ...reservation, checklist: [], documents: [] });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No hay tareas para esta salida');
    expect(fixture.nativeElement.querySelector('progress')).toBeNull();
    expect(fixture.nativeElement.querySelector('.task')).toBeNull();
  });

  it('guarda el progreso propio y muestra si falta el bono', async () => {
    const { http, fixture } = setup();
    const path = '/api/trips/mine/reservations/r1';
    const task = { id: 'a', title: 'Revisar el bono', dueDate: '2030-04-01', documentKind: 'voucher', done: false };
    http.expectOne(path).flush({ ...reservation, checklist: [task], documents: [] });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Todavía no hay bonos');
    expect(fixture.nativeElement.textContent).toContain('01/04/2030');
    fixture.nativeElement.querySelector('.task input').click();
    const patch = http.expectOne(path + '/tasks/a');
    expect(patch.request.method).toBe('PATCH');
    expect(patch.request.body).toEqual({ done: true });
    patch.flush({ ok: true });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('progress').value).toBe(1);
    expect(fixture.nativeElement.querySelector('.task input').checked).toBe(true);
  });

  it('avisa si la reserva no es accesible', async () => {
    const { http, fixture } = setup();
    http
      .expectOne('/api/trips/mine/reservations/r1')
      .flush({ message: 'No se encontró la reserva.' }, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('no tienes acceso');
  });
});

