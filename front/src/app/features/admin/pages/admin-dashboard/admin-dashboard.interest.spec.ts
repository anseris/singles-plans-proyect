import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import type { EventItem } from '../../../events/models/event.model';
import { AdminDashboard } from './admin-dashboard';

describe('AdminDashboard interest form', () => {
  it('emite el interés escrito al enviar el formulario y limpia el campo', async () => {
    TestBed.configureTestingModule({
      imports: [AdminDashboard],
      providers: [
        provideRouter([]),
        {
          provide: SinglesPlansFacade,
          useValue: {
            planSettings: signal({ standardPrice: 0, standardFreeEvents: 0, proMonthlyPrice: 0, proSemiannualMonthlyPrice: 0, proAnnualMonthlyPrice: 0 }),
            updatePlanSettings: () => {},
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminDashboard);
    fixture.componentRef.setInput('page', 'interests');
    fixture.componentRef.setInput('events', []);
    fixture.componentRef.setInput('groups', []);
    fixture.componentRef.setInput('interests', []);
    fixture.componentRef.setInput('loading', false);
    fixture.componentRef.setInput('error', '');
    fixture.componentRef.setInput('notice', '');
    fixture.componentRef.setInput('pendingCount', 0);
    fixture.componentRef.setInput('publishedCount', 0);
    fixture.detectChanges();

    const emitted: string[] = [];
    fixture.componentInstance.interestCreateRequested.subscribe((name) => emitted.push(name));

    const input = fixture.nativeElement.querySelector('input[name="interestName"]') as HTMLInputElement;
    input.value = 'Senderismo';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector('.interest-create-form button') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    button.click();
    fixture.detectChanges();

    expect(emitted).toEqual(['Senderismo']);
    expect(fixture.componentInstance.interestDraft).toBe('');
    expect(input.value).toBe('');
  });

  it('shows separate cards for event and trip administration', () => {
    TestBed.configureTestingModule({
      imports: [AdminDashboard],
      providers: [
        provideRouter([]),
        {
          provide: SinglesPlansFacade,
          useValue: {
            planSettings: signal({ standardPrice: 0, standardFreeEvents: 0, proMonthlyPrice: 0, proSemiannualMonthlyPrice: 0, proAnnualMonthlyPrice: 0 }),
            updatePlanSettings: () => {},
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminDashboard);
    fixture.componentRef.setInput('page', 'home');
    fixture.componentRef.setInput('events', []);
    fixture.componentRef.setInput('groups', []);
    fixture.componentRef.setInput('interests', []);
    fixture.componentRef.setInput('loading', false);
    fixture.componentRef.setInput('error', '');
    fixture.componentRef.setInput('notice', '');
    fixture.componentRef.setInput('pendingCount', 0);
    fixture.componentRef.setInput('publishedCount', 0);
    fixture.detectChanges();

    const cards = Array.from(
      fixture.nativeElement.querySelectorAll('.admin-navigation-card'),
    ) as HTMLAnchorElement[];
    expect(cards.map((card) => card.textContent?.trim())).toEqual([
      expect.stringContaining('Gestionar Eventos'),
      expect.stringContaining('Notificaciones'),
      expect.stringContaining('Gestionar Viajes'),
      expect.stringContaining('Incidencias de ayuda'),
      expect.stringContaining('Pagos recibidos'),
    ]);
    expect(cards.map((card) => card.getAttribute('href'))).toEqual([
      '/administracion/eventos',
      '/administracion/notificaciones',
      '/administracion/viajes',
      '/administracion/incidencias',
      '/administracion/pagos',
    ]);
  });

  it('groups trip creation and management under the Trips card and renders a real category icon', () => {
    TestBed.configureTestingModule({
      imports: [AdminDashboard],
      providers: [
        provideRouter([]),
        {
          provide: SinglesPlansFacade,
          useValue: {
            planSettings: signal({ standardPrice: 0, standardFreeEvents: 0, proMonthlyPrice: 0, proSemiannualMonthlyPrice: 0, proAnnualMonthlyPrice: 0 }),
            updatePlanSettings: () => {},
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminDashboard);
    fixture.componentRef.setInput('page', 'trips-home');
    fixture.componentRef.setInput('events', []);
    fixture.componentRef.setInput('groups', []);
    fixture.componentRef.setInput('interests', []);
    fixture.componentRef.setInput('loading', false);
    fixture.componentRef.setInput('error', '');
    fixture.componentRef.setInput('notice', '');
    fixture.componentRef.setInput('pendingCount', 0);
    fixture.componentRef.setInput('publishedCount', 0);
    fixture.detectChanges();

    const travelCard = fixture.nativeElement.querySelector('a[href="/administracion/viajes/gestionar"]') as HTMLAnchorElement;
    expect(travelCard).not.toBeNull();
    expect(travelCard.textContent).toContain('Viajes');
    expect(travelCard.textContent).toContain('Añade viajes o gestiona los que ya has creado.');
    expect(travelCard.querySelector('a[routerLink="/administracion/viajes/anadir"]')).toBeNull();
    expect(travelCard.querySelector('a[routerLink="/administracion/viajes/listado"]')).toBeNull();
    const categoryCard = fixture.nativeElement.querySelector('a[href="/administracion/viajes/categorias"]') as HTMLAnchorElement;
    expect(categoryCard.querySelector('svg.admin-category-icon')).not.toBeNull();
    expect(categoryCard.querySelector('i.pi-tags')).toBeNull();
  });

  it('filters events by all six tabs, including archived items', () => {
    const dashboardEvents: EventItem[] = [
      {
        _id: 'future',
        title: 'Evento futuro',
        description: 'Descripción',
        type: 'event',
        location: 'Madrid',
        startsAt: '2027-01-10T18:00:00.000Z',
        endsAt: '2027-01-10T20:00:00.000Z',
        price: 0,
        capacity: 10,
        imageUrl: '',
        status: 'published',
      },
      {
        _id: 'archived',
        title: 'Evento archivado',
        description: 'Descripción',
        type: 'event',
        location: 'Madrid',
        startsAt: '2027-01-11T18:00:00.000Z',
        endsAt: '2027-01-11T20:00:00.000Z',
        price: 0,
        capacity: 10,
        imageUrl: '',
        status: 'archived',
      },
    ];
    TestBed.configureTestingModule({
      imports: [AdminDashboard],
      providers: [
        provideRouter([]),
        {
          provide: SinglesPlansFacade,
          useValue: {
            planSettings: signal({ standardPrice: 0, standardFreeEvents: 0, proMonthlyPrice: 0, proSemiannualMonthlyPrice: 0, proAnnualMonthlyPrice: 0 }),
            updatePlanSettings: () => {},
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminDashboard);
    fixture.componentRef.setInput('page', 'event-list');
    fixture.componentRef.setInput('events', dashboardEvents);
    fixture.componentRef.setInput('groups', []);
    fixture.componentRef.setInput('interests', []);
    fixture.componentRef.setInput('loading', false);
    fixture.componentRef.setInput('error', '');
    fixture.componentRef.setInput('notice', '');
    fixture.componentRef.setInput('pendingCount', 0);
    fixture.componentRef.setInput('publishedCount', 1);
    fixture.detectChanges();

    const tabs = fixture.nativeElement.querySelectorAll('.admin-event-tabs [role="tab"]');
    expect(tabs.length).toBe(6);
    expect(fixture.componentInstance.eventTabCount('archived')).toBe(1);
    (Array.from(tabs) as HTMLButtonElement[]).find((tab) => tab.textContent?.includes('Archivados'))?.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.visibleEvents().map((item) => item._id)).toEqual(['archived']);
  });
});
