import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import type { EventItem } from '../../../events/models/event.model';
import { OrganizerPage } from './organizer-page';

function organizerEvent(
  id: string,
  startsAt: string,
  endsAt: string,
  status: EventItem['status'],
): EventItem {
  return {
    _id: id,
    title: id,
    description: '',
    type: 'event',
    location: 'Madrid',
    startsAt,
    endsAt,
    price: 0,
    capacity: 10,
    imageUrl: '',
    status,
    group: null,
  };
}

describe('OrganizerPage', () => {
  const facade = {
    user: signal({ name: 'Ana García' }),
    myGroups: signal([
      {
        _id: 'group-1',
        name: 'Senderismo Madrid',
        description: '',
        city: 'Madrid',
        subscriptionCancelAt: '2026-12-31T23:59:59.999Z',
      },
    ]),
    myEvents: signal<EventItem[]>([]),
    loading: signal(false),
    error: signal(''),
    enterOrganizerView: vi.fn().mockResolvedValue(true),
  };

  beforeEach(async () => {
    facade.enterOrganizerView.mockClear();
    facade.myEvents.set([]);
    await TestBed.configureTestingModule({
      imports: [OrganizerPage],
      providers: [
        provideRouter([]),
        { provide: SinglesPlansFacade, useValue: facade },
      ],
    }).compileComponents();
  });

  it('informa la fecha de eliminación al haber una baja programada', async () => {
    const fixture = TestBed.createComponent(OrganizerPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const notice = fixture.nativeElement.querySelector(
      '.organizer-subscription-notice',
    ) as HTMLElement | null;
    expect(notice?.textContent).toContain('Senderismo Madrid');
    expect(notice?.textContent).toContain('31 de diciembre de 2026');
    expect(notice?.textContent).toContain('El grupo seguirá disponible hasta esa fecha.');
    expect(notice?.querySelector('a')?.getAttribute('href')).toBe('/cuenta/configuracion');
  });

  it('separa eventos próximos y pasados, y muestra rechazados en rojo', async () => {
    const now = Date.now();
    const soon = new Date(now + 2 * 86400000).toISOString();
    const later = new Date(now + 4 * 86400000).toISOString();
    const old = new Date(now - 8 * 86400000).toISOString();
    const recentPast = new Date(now - 2 * 86400000).toISOString();
    facade.myEvents.set([
      organizerEvent('rejected-soon', soon, later, 'rejected'),
      organizerEvent('past-old', old, recentPast, 'published'),
      organizerEvent('past-recent', recentPast, recentPast, 'published'),
    ]);

    const fixture = TestBed.createComponent(OrganizerPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const page = fixture.componentInstance;
    expect(page.upcomingEvents().map((event) => event._id)).toEqual(['rejected-soon']);
    expect(page.pastEvents().map((event) => event._id)).toEqual(['past-recent', 'past-old']);
    expect(fixture.nativeElement.querySelector('.organizer-status.rejected')?.textContent).toContain('Rechazado');

    page.eventsTab.set('past');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.organizer-event')).toHaveLength(2);
    expect(fixture.nativeElement.querySelector('.organizer-status.pending')).toBeNull();
  });
});
