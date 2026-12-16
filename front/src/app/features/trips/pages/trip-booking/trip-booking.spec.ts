import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { TripsService } from '../../data-access/trips.service';
import { TripBookingPage } from './trip-booking';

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
      expect(book).toHaveBeenCalledWith('trip', expect.objectContaining({ paymentMethod: method }));
      expect(root.textContent).toContain(method === 'form' ? 'menos de 48 horas' : 'ningún cargo');
      vi.restoreAllMocks();
    },
  );
});
