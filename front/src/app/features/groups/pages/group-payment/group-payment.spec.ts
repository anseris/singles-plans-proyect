import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { GroupPaymentPage } from './group-payment';

describe('GroupPaymentPage for event payments', () => {
  const router = { navigate: vi.fn().mockResolvedValue(true) };
  const facade = {
    user: signal({ id: 'user-1', name: 'Ana' }),
    groups: signal([
      {
        _id: 'group-1',
        name: 'Senderismo Madrid',
        description: '',
        city: 'Madrid',
        plan: 'standard',
      },
    ]),
    newEvent: { groupId: 'group-1', title: 'Ruta por la sierra' },
    newGroup: { name: '', plan: 'standard', proBillingPeriod: 'monthly' },
    planSettings: signal({
      standardPrice: 2,
      standardFreeEvents: 3,
      proMonthlyPrice: 15,
      proSemiannualMonthlyPrice: 12,
      proAnnualMonthlyPrice: 10,
    }),
    standardFreeEventsRemaining: vi.fn().mockReturnValue(0),
    organizerView: signal(true),
    isSuperusuario: true,
    error: signal(''),
    submitEvent: vi.fn(),
  };

  beforeEach(async () => {
    router.navigate.mockClear();
    facade.standardFreeEventsRemaining.mockReturnValue(0);
    facade.submitEvent.mockReset().mockResolvedValue({
      _id: 'event-1',
      title: 'Ruta por la sierra',
      status: 'pending',
    });

    await TestBed.configureTestingModule({
      imports: [GroupPaymentPage],
      providers: [
        { provide: SinglesPlansFacade, useValue: facade },
        { provide: ActivatedRoute, useValue: { snapshot: { data: { paymentMode: 'event' } } } },
        { provide: Router, useValue: router },
      ],
    })
      .overrideComponent(GroupPaymentPage, { set: { template: '' } })
      .compileComponents();
  });

  it('solo crea el evento después de confirmar el pago simulado', async () => {
    const fixture = TestBed.createComponent(GroupPaymentPage);
    const page = fixture.componentInstance;

    vi.useFakeTimers();
    try {
      const payment = page.pay();
      expect(facade.submitEvent).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1200);
      await payment;

      expect(facade.submitEvent).toHaveBeenCalledOnce();
      expect(page.paid()).toBe(true);
      expect(page.paidEventGroupName()).toBe('Senderismo Madrid');
    } finally {
      vi.useRealTimers();
    }
  });

  it('vuelve al borrador conservando el estado de pago al cancelar la pasarela', () => {
    const fixture = TestBed.createComponent(GroupPaymentPage);
    fixture.componentInstance.back();

    expect(router.navigate).toHaveBeenCalledWith(['/eventos/crear'], {
      queryParams: { continuarPago: 'true' },
    });
  });
});
