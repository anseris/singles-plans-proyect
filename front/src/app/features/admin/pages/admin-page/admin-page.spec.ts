import { of } from 'rxjs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { AdminService } from '../../data-access/admin.service';
import { AdminPage } from './admin-page';

describe('AdminPage navigation', () => {
  it('opens a menu with links to administration views and closes it from the backdrop', async () => {
    TestBed.configureTestingModule({
      imports: [AdminPage],
      providers: [
        provideRouter([]),
        {
          provide: SinglesPlansFacade,
          useValue: {
            enterAdminView: async () => true,
            events: signal([]),
            groups: signal([]),
            availableGroupInterests: signal([]),
            loading: signal(false),
            error: signal(''),
            notice: signal(''),
            pendingCount: signal(0),
            publishedCount: signal(0),
            planSettings: signal({
              standardPrice: 0,
              standardFreeEvents: 0,
              proMonthlyPrice: 0,
              proSemiannualMonthlyPrice: 0,
              proAnnualMonthlyPrice: 0,
            }),
          },
        },
        { provide: AdminService, useValue: { listReports: () => of([]), listBookings: () => of({ items: [], total: 0 }) } },
      ],
    });

    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(AdminPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const toggle = fixture.nativeElement.querySelector('.admin-menu-toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    fixture.detectChanges();

    const navigation = fixture.nativeElement.querySelector('#admin-navigation-panel') as HTMLElement;
    expect(navigation).not.toBeNull();
    expect(navigation.querySelector('a[href="/administracion/eventos/denuncias"]')).not.toBeNull();
    expect(navigation.querySelector('a[href="/administracion/avatares"]')).not.toBeNull();
    expect(navigation.querySelector('a[href="/administracion/viajes/seguros/anadir"]')).not.toBeNull();

    (fixture.nativeElement.querySelector('.admin-menu-backdrop') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#admin-navigation-panel')).toBeNull();
  });
});
