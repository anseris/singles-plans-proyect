import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, ParamMap, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { vi } from 'vitest';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { EventsService } from '../../data-access/events.service';
import type { EventDetails } from '../../models/event.model';
import { EventDetailPage } from './event-detail';

describe('EventDetailPage', () => {
  let params: BehaviorSubject<ParamMap>;
  let eventDetails: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    params = new BehaviorSubject(convertToParamMap({ id: 'event-1' }));
    eventDetails = vi.fn((id: string) => of({ _id: id, title: `Plan ${id}`, isEnrolled: false } as EventDetails));
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: params.asObservable(),
            fragment: of(null),
            queryParamMap: of(convertToParamMap({})),
            snapshot: { fragment: null, data: {} },
          },
        },
        { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
        {
          provide: EventsService,
          useValue: {
            eventDetails,
            eventReviews: () => of({ eventId: '', averageRating: 0, reviewCount: 0, canReview: false, reviews: [] }),
          },
        },
        {
          provide: SinglesPlansFacade,
          useValue: {
            isAdmin: true,
            ensureSession: async () => {},
            user: signal(null),
            notice: signal(''),
            error: signal(''),
          },
        },
      ],
    });
  });

  it('solo permite gestionar el evento a quien lo creó, aunque sea administrador', () => {
    const page = TestBed.runInInjectionContext(() => new EventDetailPage());
    const base = { _id: 'event-1', title: 'Plan', isEnrolled: false } as EventDetails;

    page.event.set({ ...base, isCreator: false });
    expect(page.canManageEvent()).toBe(false);

    page.event.set({ ...base, isCreator: true });
    expect(page.canManageEvent()).toBe(true);
  });

  it('carga el evento indicado cada vez que cambia el id de la ruta', async () => {
    const page = TestBed.runInInjectionContext(() => new EventDetailPage());
    await page.ngOnInit();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(eventDetails).toHaveBeenCalledWith('event-1');
    expect(page.event()?._id).toBe('event-1');

    params.next(convertToParamMap({ id: 'event-2' }));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(eventDetails).toHaveBeenCalledWith('event-2');
    expect(page.event()?._id).toBe('event-2');
  });
});
