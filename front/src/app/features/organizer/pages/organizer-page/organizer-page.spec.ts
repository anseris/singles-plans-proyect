import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { OrganizerPage } from './organizer-page';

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
    myEvents: signal([]),
    loading: signal(false),
    error: signal(''),
    enterOrganizerView: vi.fn().mockResolvedValue(true),
  };

  beforeEach(async () => {
    facade.enterOrganizerView.mockClear();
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
});
