import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { EventsService } from '../../../events/data-access/events.service';
import { WallListPage } from './wall-list';

describe('Mis muros', () => {
  it('enlaza solo eventos asistidos y viajes confirmados ya finalizados', async () => {
    const event = {
      kind: 'event',
      id: 'a',
      uid: 'a',
      status: 'active',
      checkedIn: true,
      startsAt: '2020-01-01',
      endsAt: '2020-01-02',
      title: 'Parque',
    };
    const trip = {
      ...event,
      kind: 'trip',
      id: 'b',
      uid: 'b',
      endsAt: '2020-01-04',
      title: 'Lisboa',
      checkedIn: false,
    };
    const plans = [
      event,
      trip,
      { ...event, checkedIn: false },
      { ...event, status: 'cancelled' },
      { ...trip, status: 'pre_reserved' },
      { ...trip, endsAt: '2999-01-01' },
    ];
    TestBed.configureTestingModule({
      imports: [WallListPage],
      providers: [
        provideRouter([]),
        { provide: SinglesPlansFacade, useValue: { user: signal({ id: 'm' }) } },
        { provide: EventsService, useValue: { myAgenda: () => of(plans) } },
      ],
    });
    const fixture = TestBed.createComponent(WallListPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(Array.from(root.querySelectorAll('li a'), (a) => a.getAttribute('href'))).toEqual([
      '/viajes/detalles/b/muro',
      '/eventos/detalles/a/muro',
    ]);
    expect(root.querySelector('form')).toBeNull();
  });
});
