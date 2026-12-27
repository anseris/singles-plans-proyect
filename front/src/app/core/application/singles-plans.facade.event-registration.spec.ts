import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService, type AppUser } from '../auth/auth.service';
import { EventsService } from '../../features/events/data-access/events.service';
import { GroupsService } from '../../features/groups/data-access/groups.service';
import { TripsService } from '../../features/trips/data-access/trips.service';
import type { EventCreateInput, EventItem } from '../../features/events/models/event.model';
import { SinglesPlansFacade } from './singles-plans.facade';

describe('SinglesPlansFacade registro de eventos', () => {
  let create: ReturnType<typeof vi.fn>;
  let enroll: ReturnType<typeof vi.fn>;
  let user: ReturnType<typeof signal<AppUser | null>>;

  const futureStart = () => new Date(Date.now() + 7 * 86400000).toISOString();
  const futureEnd = () => new Date(Date.now() + 7 * 86400000 + 7200000).toISOString();

  const baseEvent = (): EventCreateInput => ({
    title: 'Ruta por la sierra',
    description: '<p>Una ruta para conocer gente</p>',
    type: 'event',
    location: 'Madrid',
    meetingPoint: { name: '', address: '', placeId: '', latitude: null, longitude: null },
    interests: [],
    ageRange: null,
    timeOfDay: 'afternoon',
    startsAt: futureStart(),
    endsAt: futureEnd(),
    price: 0,
    capacity: 10,
    imageUrl: '',
    groupId: 'group-1',
  });

  const savedEvent: EventItem = {
    ...baseEvent(),
    _id: 'event-1',
    status: 'pending',
  };

  beforeEach(async () => {
    user = signal<AppUser | null>({
      id: 'user-1',
      name: 'Ana',
      email: 'ana@example.com',
      role: 'user',
    });
    create = vi.fn().mockReturnValue(of(savedEvent));
    enroll = vi.fn().mockReturnValue(of({ message: 'ok', joinedGroup: false }));

    await TestBed.configureTestingModule({
      providers: [
        SinglesPlansFacade,
        { provide: AuthService, useValue: { user, restoreSession: async () => {}, logout: () => user.set(null), oauthUrl: () => '' } },
        {
          provide: EventsService,
          useValue: {
            publicEvents: () => of([]),
            myEvents: () => of({ created: [], enrolled: [] }),
            favoriteEvents: () => of([]),
            create,
            update: () => of(savedEvent),
            enroll,
          },
        },
        {
          provide: GroupsService,
          useValue: {
            allGroups: () => of([]),
            allInterests: () => of([]),
            myGroups: () => of([]),
            interestGroups: () => of([]),
            planSettings: () => of({ standardPrice: 2, standardFreeEvents: 3, proMonthlyPrice: 15, proSemiannualMonthlyPrice: 12, proAnnualMonthlyPrice: 10 }),
          },
        },
        { provide: TripsService, useValue: { listPublic: () => of([]) } },
        { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
      ],
    }).compileComponents();
  });

  it('rechaza ventanas de inscripción inválidas sin enviar el evento', async () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    const startsAt = futureStart();
    const endsAt = futureEnd();

    facade.newEvent = {
      ...baseEvent(),
      startsAt,
      endsAt,
      registrationOpensAt: new Date(Date.parse(startsAt) + 3600000).toISOString(),
      registrationClosesAt: new Date(Date.parse(startsAt) + 7200000).toISOString(),
    };
    expect(await facade.submitEvent()).toBeNull();
    expect(facade.eventStep()).toBe(7);
    expect(facade.error()).toContain('ventana de inscripción');
    expect(create).not.toHaveBeenCalled();

    facade.error.set('');
    facade.newEvent = {
      ...baseEvent(),
      startsAt,
      endsAt,
      registrationClosesAt: new Date(Date.parse(startsAt) + 3600000).toISOString(),
    };
    expect(await facade.submitEvent()).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it('rechaza preguntas sin texto o más de cinco y envía una ventana y preguntas válidas', async () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    facade.newEvent = {
      ...baseEvent(),
      enrollmentQuestions: [{ label: '  ', required: false, type: 'text' }],
    };
    expect(await facade.submitEvent()).toBeNull();
    expect(facade.eventStep()).toBe(10);
    expect(facade.error()).toContain('máximo 5');
    expect(create).not.toHaveBeenCalled();

    facade.newEvent = {
      ...baseEvent(),
      enrollmentQuestions: Array.from({ length: 6 }, (_, index) => ({
        label: `Pregunta ${index}`,
        required: false,
        type: 'text' as const,
      })),
    };
    expect(await facade.submitEvent()).toBeNull();
    expect(create).not.toHaveBeenCalled();

    const opensAt = new Date(Date.now() + 3600000).toISOString();
    const closesAt = new Date(Date.now() + 86400000).toISOString();
    const questions = [{ label: '¿Alergias?', required: true, type: 'text' as const }];
    facade.newEvent = { ...baseEvent(), registrationOpensAt: opensAt, registrationClosesAt: closesAt, enrollmentQuestions: questions };
    expect(await facade.submitEvent()).toEqual(savedEvent);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ registrationOpensAt: opensAt, registrationClosesAt: closesAt, enrollmentQuestions: questions }),
      false,
    );
  });

  it('pide sesión antes de inscribir y conserva los avisos si no hay sesión', async () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    user.set(null);
    const login = vi.spyOn(facade, 'openAuth').mockImplementation(() => {});
    facade.notice.set('Anterior');
    expect(await facade.enroll(savedEvent)).toBe(false);
    expect(login).toHaveBeenCalledWith('login');
    expect(facade.notice()).toBe('Anterior');
    expect(enroll).not.toHaveBeenCalled();
  });

  it('recarga una vez al reservar y muestra los conflictos sin volver a cargar', async () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    const load = vi.spyOn(facade, 'loadEvents').mockResolvedValue();
    expect(await facade.enroll(savedEvent, true)).toBe(true);
    expect(facade.notice()).toBe('ok');
    expect(enroll).toHaveBeenCalledWith(savedEvent._id, true, undefined, undefined, undefined);
    enroll.mockReturnValueOnce(throwError(() => ({ error: { message: 'Sin plazas' } })));
    expect(await facade.enroll(savedEvent)).toBe(false);
    expect(facade.notice()).toBe('');
    expect(facade.error()).toBe('Sin plazas');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reenvía las respuestas de inscripción a la API', async () => {
    const facade = TestBed.inject(SinglesPlansFacade);
    const answers = [{ questionId: 'q-1', answer: 'Sin alergias' }];

    expect(await facade.enroll(savedEvent, false, 'offer-1', answers)).toBe(true);
    expect(enroll).toHaveBeenCalledWith('event-1', false, 'offer-1', answers, undefined);
  });
});
