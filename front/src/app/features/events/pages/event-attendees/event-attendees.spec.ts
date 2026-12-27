import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { EventsService } from '../../data-access/events.service';
import type { EventAttendee } from '../../models/event.model';
import { EventAttendeesPage } from './event-attendees';

describe('EventAttendeesPage', () => {
  const user = signal(null);
  const ensureSession = vi.fn(async () => {});
  const openAuth = vi.fn();
  const navigate = vi.fn(async () => true);

  beforeEach(() => {
    user.set(null);
    ensureSession.mockClear();
    openAuth.mockClear();
    navigate.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'event-1' } } } },
        { provide: Router, useValue: { navigate } },
        {
          provide: SinglesPlansFacade,
          useValue: { user, ensureSession, openAuth },
        },
        {
          provide: EventsService,
          useValue: {
            eventDetails: () => of({ title: 'Plan' }),
            eventAttendees: () => of([]),
          },
        },
      ],
    });
  });

  it('suma únicamente los invitados de las inscripciones activas', () => {
    const page = TestBed.runInInjectionContext(() => new EventAttendeesPage());
    page.attendees.set([
      { id: '1', name: 'Ana', status: 'active', guestCount: 2 },
      { id: '2', name: 'Eva', status: 'active' },
      { id: '3', name: 'Luis', status: 'cancelled', guestCount: 1 },
    ]);
    expect(page.guestTotal()).toBe(2);
    expect(page.activeAttendees()).toHaveLength(2);
  });

  it('separa los asistentes activos de quienes han cancelado', () => {
    const page = TestBed.runInInjectionContext(() => new EventAttendeesPage());
    page.attendees.set([
      { id: 'ana', name: 'Ana', status: 'active' },
      { id: 'luis', name: 'Luis', status: 'cancelled' },
      { id: 'maría', name: 'María', status: 'active' },
    ] as EventAttendee[]);

    expect(page.activeAttendees().map((attendee) => attendee.id)).toEqual(['ana', 'maría']);
    expect(page.cancelledAttendees().map((attendee) => attendee.id)).toEqual(['luis']);
    expect(page.visibleAttendees().map((attendee) => attendee.id)).toEqual(['ana', 'maría']);

    page.activeTab.set('cancelled');
    expect(page.visibleAttendees().map((attendee) => attendee.id)).toEqual(['luis']);
  });

  it('requires registration before loading the attendee list for a guest', async () => {
    const page = TestBed.runInInjectionContext(() => new EventAttendeesPage());

    await page.ngOnInit();

    expect(ensureSession).toHaveBeenCalledOnce();
    expect(openAuth).toHaveBeenCalledWith('register');
    expect(navigate).toHaveBeenCalledWith(['/eventos/detalles', 'event-1']);
    expect(page.loading()).toBe(false);
  });
});
