import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { EventsService } from '../../data-access/events.service';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import type { GroupItem } from '../../../groups/models/group.model';
import type { EventCreateInput } from '../../models/event.model';
import { EventCreatePage } from './event-create';

describe('EventCreatePage', () => {
  const group: GroupItem = {
    _id: 'group-1',
    name: 'Senderismo Madrid',
    description: 'Planes al aire libre',
    city: 'Madrid',
    plan: 'standard',
  };
  const groups = signal([group]);
  const router = { navigate: vi.fn().mockResolvedValue(true) };
  const facade = {
    groups,
    myEvents: signal([]),
    newEvent: { groupId: group._id, title: 'Ruta por la sierra' } as EventCreateInput,
    planSettings: signal({
      standardPrice: 2,
      standardFreeEvents: 3,
      proMonthlyPrice: 15,
      proSemiannualMonthlyPrice: 12,
      proAnnualMonthlyPrice: 10,
    }),
    editingEventStatus: signal(null),
    editingId: signal<string | null>(null),
    error: signal(''),
    eventStep: signal(1),
    nextEventStep: vi.fn(),
    skipEventStep: vi.fn(),
    standardFreeEventsRemaining: vi.fn(),
    submitEvent: vi.fn(),
    isAdmin: false,
    organizerView: signal(true),
  };

  beforeEach(async () => {
    groups.set([group]);
    facade.standardFreeEventsRemaining.mockReset().mockReturnValue(1);
    facade.submitEvent.mockReset().mockResolvedValue({ status: 'pending' });
    router.navigate.mockClear();
    facade.eventStep.set(1);
    facade.newEvent.enrollmentQuestions = undefined;
    facade.nextEventStep.mockReset().mockImplementation(() => facade.eventStep.update((step) => step + 1));
    facade.skipEventStep.mockReset().mockImplementation(() => facade.eventStep.update((step) => step + 1));

    await TestBed.configureTestingModule({
      imports: [EventCreatePage],
      providers: [
        { provide: SinglesPlansFacade, useValue: facade },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({}) } },
        },
        { provide: Router, useValue: router },
        { provide: EventsService, useValue: {} },
      ],
    })
      .overrideComponent(EventCreatePage, { set: { template: '' } })
      .compileComponents();
  });

  it.each([
    [3, 'le quedarán 2 eventos gratis'],
    [2, 'le quedará 1 evento gratis'],
    [1, 'le quedarán 0 eventos gratis'],
  ] as const)('muestra el saldo posterior cuando quedan %i eventos gratis', (available, expected) => {
    facade.standardFreeEventsRemaining.mockReturnValue(available);
    const page = TestBed.createComponent(EventCreatePage).componentInstance;
    expect(page.freeEventsAfterCreation()).toBe(expected);
  });

  it('pide confirmación al crear con el plan Estándar y usa un evento gratis disponible', async () => {
    const fixture = TestBed.createComponent(EventCreatePage);
    const page = fixture.componentInstance;

    await page.submit();

    expect(page.standardPlanDialogOpen()).toBe(true);
    expect(facade.submitEvent).not.toHaveBeenCalled();

    await page.createEventWithFreeSlot();

    expect(facade.submitEvent).toHaveBeenCalledOnce();
    expect(page.eventConfirmationOpen()).toBe(true);
  });

  it('envía a la pasarela si no quedan eventos gratis y permite cancelar al organizador', async () => {
    facade.standardFreeEventsRemaining.mockReturnValue(0);
    const fixture = TestBed.createComponent(EventCreatePage);
    const page = fixture.componentInstance;

    await page.submit();

    expect(page.standardPlanDialogOpen()).toBe(true);
    page.payForStandardEvent();
    expect(router.navigate).toHaveBeenCalledWith(['/eventos/crear/pago']);

    page.cancelStandardPlanDialog();
    expect(router.navigate).toHaveBeenLastCalledWith(['/organizador']);
  });

  it('no muestra la confirmación del plan Estándar para grupos Pro', async () => {
    groups.set([{ ...group, plan: 'pro' }]);
    const fixture = TestBed.createComponent(EventCreatePage);
    const page = fixture.componentInstance;

    await page.submit();

    expect(page.standardPlanDialogOpen()).toBe(false);
    expect(facade.submitEvent).toHaveBeenCalledOnce();
  });

  it('solo permite visitar pasos alcanzados y vuelve a validar al avanzar', () => {
    const page = TestBed.createComponent(EventCreatePage).componentInstance;
    page.goToStep(2);
    expect(facade.eventStep()).toBe(1);
    page.nextStep();
    page.nextStep(true);
    page.goToStep(1);
    expect(facade.eventStep()).toBe(1);
    facade.nextEventStep.mockImplementation(() => {});
    page.goToStep(3);
    expect(facade.eventStep()).toBe(1);
    facade.nextEventStep.mockImplementation(() => facade.eventStep.update((step) => step + 1));
    page.goToStep(3);
    expect(facade.eventStep()).toBe(3);
  });

  it('permite hasta cinco preguntas de inscripción y las elimina por índice', () => {
    const page = TestBed.createComponent(EventCreatePage).componentInstance;

    for (let i = 0; i < 7; i += 1) page.addEnrollmentQuestion();

    expect(facade.newEvent.enrollmentQuestions?.length).toBe(5);
    expect(facade.newEvent.enrollmentQuestions?.every((q) => q.type === 'text' && !q.required)).toBe(true);

    page.removeEnrollmentQuestion(1);
    expect(facade.newEvent.enrollmentQuestions?.length).toBe(4);
  });
});
