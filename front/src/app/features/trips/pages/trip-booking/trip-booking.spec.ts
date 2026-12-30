import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { TripsService } from '../../data-access/trips.service';
import { TripBookingPage } from './trip-booking';

describe('Preferencias de habitación en la inscripción', () => {
  it('muestra tipos, suplementos y preferencias opcionales y las envía con la reserva', async () => {
    const book = vi.fn(() =>
      of({
        message: 'Inscripción registrada',
        booking: { status: 'active', paymentMethod: 'simulated_card' },
      }),
    );
    TestBed.configureTestingModule({
      imports: [TripBookingPage],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({ id: 'trip' }),
              queryParamMap: convertToParamMap({}),
            },
          },
        },
        {
          provide: SinglesPlansFacade,
          useValue: {
            user: signal({ name: 'Usuario de prueba', email: 'test@example.test' }),
            ensureSession: async () => {},
          },
        },
        {
          provide: TripsService,
          useValue: {
            getPublic: () =>
              of({
                _id: 'trip',
                price: 90,
                insurances: [],
                rooming: {
                  enabled: true,
                  single: { supplement: 20, available: 0, remaining: 0 },
                  shared: { supplement: 0, available: 4, remaining: 4 },
                },
              }),
            book,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(TripBookingPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const page = fixture.componentInstance;
    const root: HTMLElement = fixture.nativeElement;

    expect(root.textContent).toContain('Habitación');
    expect(root.textContent).toContain('no garantizan emparejamiento');
    const single = root.querySelector<HTMLInputElement>('input[name="roomType"][value="single"]')!;
    const shared = root.querySelector<HTMLInputElement>('input[name="roomType"][value="shared"]')!;
    expect(single.disabled).toBe(true);
    expect(shared.disabled).toBe(false);

    page.setField('fullName', 'Persona de prueba');
    page.setField('email', 'persona@example.test');
    page.setField('phone', '600000000');
    page.setField('documentId', 'DOC-PRUEBA');
    page.setField('birthDate', '1990-01-01');
    page.setAcceptedTerms(true);
    shared.click();
    fixture.detectChanges();
    page.setRoomPreference('Prefiero silencio');
    const formPayment = root.querySelector<HTMLInputElement>(
      'input[name="payment"][value="form"]',
    )!;
    formPayment.click();
    fixture.detectChanges();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    await page.submit();
    await page.continueBooking();
    fixture.detectChanges();

    expect(book).toHaveBeenCalledWith(
      'trip',
      expect.objectContaining({
        paymentMethod: 'form',
        roomType: 'shared',
        roomPreference: 'Prefiero silencio',
      }),
    );
    vi.restoreAllMocks();
  });

  it('recupera la habitación elegida en la ficha y permite cambiarla', async () => {
    TestBed.configureTestingModule({
      imports: [TripBookingPage],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({ id: 'trip' }),
              queryParamMap: convertToParamMap({ habitacion: 'single' }),
            },
          },
        },
        {
          provide: SinglesPlansFacade,
          useValue: {
            user: signal({ name: 'Usuario de prueba', email: 'test@example.test' }),
            ensureSession: async () => {},
          },
        },
        {
          provide: TripsService,
          useValue: {
            getPublic: () =>
              of({
                _id: 'trip',
                price: 90,
                insurances: [],
                rooming: {
                  enabled: true,
                  single: { supplement: 20, available: 2, remaining: 2 },
                  shared: { supplement: 0, available: 4, remaining: 4 },
                },
              }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(TripBookingPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    await fixture.componentInstance.ngOnInit();
    expect(fixture.componentInstance.roomType()).toBe('single');
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector<HTMLInputElement>('input[name="roomType"][value="shared"]')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.roomType()).toBe('shared');
  });
});

describe('Forma de pago de la inscripción', () => {
  it.each(['form', 'simulated_card', 'simulated_bizum'])(
    'envía %s y muestra su confirmación',
    async (method) => {
      const book = vi.fn(() =>
        of({
          message: 'Inscripción registrada',
          booking: { status: method === 'form' ? 'pre_reserved' : 'active', paymentMethod: method },
        }),
      );
      TestBed.configureTestingModule({
        imports: [TripBookingPage],
        providers: [
          provideRouter([]),
          {
            provide: ActivatedRoute,
            useValue: {
              snapshot: {
                paramMap: convertToParamMap({ id: 'trip' }),
                queryParamMap: convertToParamMap({}),
              },
            },
          },
          {
            provide: SinglesPlansFacade,
            useValue: {
              user: signal({ name: 'Usuario de prueba', email: 'test@example.test' }),
              ensureSession: async () => {},
            },
          },
          {
            provide: TripsService,
            useValue: { getPublic: () => of({ _id: 'trip', price: 90, insurances: [] }), book },
          },
        ],
      });
      const fixture = TestBed.createComponent(TripBookingPage);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const page = fixture.componentInstance;
      const root: HTMLElement = fixture.nativeElement;
      const choose = (value: string) => {
        root.querySelector<HTMLInputElement>('input[value="' + value + '"]')!.click();
        fixture.detectChanges();
      };
      page.setField('phone', '600000000');
      page.setField('documentId', 'prueba');
      page.setField('birthDate', '1990-01-01');
      page.setAcceptedTerms(true);
      await page.submit();
      expect(book).not.toHaveBeenCalled();
      choose('now');
      expect(root.textContent).toContain('reservada automáticamente');
      if (method === 'simulated_bizum') choose('bizum');
      if (method === 'form') {
        choose('form');
        expect(root.textContent).toContain('prerreservada');
      }
      vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      await page.submit();
      fixture.detectChanges();
      expect(page.chatPrompt()).toBe(true);
      expect(book).not.toHaveBeenCalled();
      expect(page.chatOptIn()).toBe(false);
      const toggle = root.querySelector<HTMLInputElement>('dialog input[role="switch"]')!;
      expect(toggle.checked).toBe(false);
      expect(root.querySelector('#chat-note')?.textContent).toContain('No aparecerás');
      if (method !== 'form') {
        toggle.click();
        fixture.detectChanges();
        expect(root.querySelector('#chat-note')?.textContent).toContain('podrás comunicarte');
      }
      await page.continueBooking();
      fixture.detectChanges();
      if (method !== 'form') {
        expect(book).not.toHaveBeenCalled();
        const click = (text: string) => {
          const buttons = Array.from(
            root.querySelectorAll<HTMLButtonElement>('app-trip-payment button'),
          );
          buttons.find((button) => button.textContent?.includes(text))!.click();
          fixture.detectChanges();
        };
        click('Volver');
        expect(book).not.toHaveBeenCalled();
        await page.submit();
        await page.continueBooking();
        fixture.detectChanges();
        vi.useFakeTimers();
        try {
          if (method === 'simulated_card') {
            expect(root.querySelectorAll('app-simulated-card input:disabled')).toHaveLength(4);
            click('Confirmar pago y reservar');
          } else {
            click('Solicitar pago');
            vi.advanceTimersByTime(180000);
            fixture.detectChanges();
            expect(root.textContent).toContain('caducado');
            click('Reintentar');
            click('Abrir app simulada');
            click('Rechazar');
            expect(book).not.toHaveBeenCalled();
            click('Reintentar');
            click('Abrir app simulada');
            click('Autorizar pago');
          }
          expect(book).not.toHaveBeenCalled();
          await vi.advanceTimersByTimeAsync(1200);
          fixture.detectChanges();
        } finally {
          vi.useRealTimers();
        }
      }
      expect(book).toHaveBeenCalledWith('trip', expect.objectContaining({ paymentMethod: method, chatOptIn: method !== 'form' }));
      expect(root.textContent).toContain(method === 'form' ? 'menos de 48 horas' : 'ningún cargo');
      vi.restoreAllMocks();
    },
  );
});
