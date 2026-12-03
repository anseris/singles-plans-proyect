import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { authInterceptor } from '../auth/auth.interceptor';
import { SinglesPlansFacade } from './singles-plans.facade';
import type { EventItem } from '../../features/events/models/event.model';
import type { GroupItem } from '../../features/groups/models/group.model';

describe('SinglesPlansFacade standard plan quota', () => {
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('cuenta los eventos de cada grupo y limita el saldo gratis a cero', () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    const standardGroup: GroupItem = {
      _id: 'standard-group',
      name: 'Grupo estándar',
      description: '',
      city: 'Madrid',
      plan: 'standard',
    };
    const proGroup: GroupItem = {
      ...standardGroup,
      _id: 'pro-group',
      plan: 'pro',
    };
    const event = (id: string, group: GroupItem, populatedGroup: boolean): EventItem => ({
      _id: id,
      title: id,
      description: '',
      type: 'event',
      location: 'Madrid',
      startsAt: '2026-12-10T18:00:00.000Z',
      endsAt: '2026-12-10T20:00:00.000Z',
      price: 0,
      capacity: 10,
      imageUrl: '',
      ...(populatedGroup ? { group } : { groupId: group._id }),
      status: 'pending',
    });

    facade.groups.set([standardGroup, proGroup]);
    facade.planSettings.set({
      standardPrice: 2,
      standardFreeEvents: 3,
      proMonthlyPrice: 15,
      proSemiannualMonthlyPrice: 12,
      proAnnualMonthlyPrice: 10,
    });
    facade.myEvents.set([
      event('standard-1', standardGroup, false),
      event('standard-2', standardGroup, true),
      event('pro-1', proGroup, false),
    ]);

    expect(facade.standardFreeEventsRemaining(standardGroup._id)).toBe(1);
    expect(facade.standardFreeEventsRemaining(proGroup._id)).toBe(0);

    facade.planSettings.update((settings) => ({ ...settings, standardFreeEvents: 2 }));
    expect(facade.standardFreeEventsRemaining(standardGroup._id)).toBe(0);
  });
});
