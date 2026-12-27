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
  let enroll: ReturnType<typeof vi.fn>;
  let openAuth: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    params = new BehaviorSubject(convertToParamMap({ id: 'event-1' }));
    eventDetails = vi.fn((id: string) => of({ _id: id, title: `Plan ${id}`, isEnrolled: false } as EventDetails));
    enroll = vi.fn().mockResolvedValue(true);
    openAuth = vi.fn();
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
            user: signal({ id: 'user-1', name: 'Ana', email: 'ana@example.com', role: 'user' }),
            interestGroups: signal([]),
            notice: signal(''),
            error: signal(''),
            openAuth,
            enroll,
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

  it('bloquea la inscripción antes de la apertura y después del cierre', () => {
    const page = TestBed.runInInjectionContext(() => new EventDetailPage());
    const base = { _id: 'event-1', title: 'Plan', isEnrolled: false, isCreator: false } as EventDetails;

    const notOpen = {
      ...base,
      registrationOpensAt: new Date(Date.now() + 3600000).toISOString(),
    };
    expect(page.registrationClosed(notOpen)).toBe(true);
    page.event.set(notOpen);
    page.requestAttendance();
    expect(page.attendanceDialogOpen()).toBe(false);
    expect(page.attendanceError()).toBe('La inscripción aún no está abierta.');

    const closed = {
      ...base,
      registrationClosesAt: new Date(Date.now() - 3600000).toISOString(),
    };
    expect(page.registrationClosed(closed)).toBe(true);
    expect(page.registrationMessage(closed)).toBe('La inscripción ya está cerrada.');
    page.event.set(closed);
    page.requestAttendance();
    expect(page.attendanceDialogOpen()).toBe(false);
    expect(page.attendanceError()).toBe('La inscripción ya está cerrada.');
  });

  it('abre la modal, valida invitados y permite reservar sin chat', async () => {
    const page = TestBed.runInInjectionContext(() => new EventDetailPage());
    page.event.set({ _id: 'event-1', enrolledCount: 1, chatEnabled: true } as EventDetails);
    page.requestAttendance();
    expect(page.attendanceDialogOpen()).toBe(true);
    expect(page.guestCount()).toBe(0);
    expect(enroll).not.toHaveBeenCalled();
    page.guestCount.set(1.5);
    await page.confirmAttendance(false);
    expect(enroll).not.toHaveBeenCalled();
    page.guestCount.set(2);
    page.chatOptIn.set(false);
    await page.confirmAttendance(false);
    expect(page.attendanceDialogOpen()).toBe(false);
    expect(page.event()).toMatchObject({ enrolledCount: 4, guestCount: 2, chatOptIn: false });
    expect(enroll).toHaveBeenCalledWith(expect.anything(), false, undefined, [],
      { guestCount: 2, chatOptIn: false });
  });

  it('pide las respuestas obligatorias y las envía al inscribirse', async () => {
    const page = TestBed.runInInjectionContext(() => new EventDetailPage());
    page.event.set({
      _id: 'event-1',
      title: 'Plan',
      isEnrolled: false,
      isCreator: false,
      enrollmentQuestions: [
        { _id: 'q-1', label: '¿Alergias?', required: true, type: 'text' },
        { _id: 'q-2', label: 'Comentario', required: false, type: 'text' },
      ],
    } as EventDetails);

    await page.confirmAttendance(false);
    expect(page.attendanceError()).toContain('obligatorias');
    expect(enroll).not.toHaveBeenCalled();

    page.setEnrollmentAnswer('q-1', 'Sin alergias');
    page.setEnrollmentAnswer('q-2', '  Vengo en coche  ');
    await page.confirmAttendance(false);

    expect(enroll).toHaveBeenCalledWith(
      expect.objectContaining({ _id: 'event-1' }),
      false,
      undefined,
      [
        { questionId: 'q-1', answer: 'Sin alergias' },
        { questionId: 'q-2', answer: 'Vengo en coche' },
      ],
      { guestCount: 0, chatOptIn: true },
    );
    expect(page.attendanceError()).toBe('');
  });
});
