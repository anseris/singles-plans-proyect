import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import { vi } from 'vitest';
import { SinglesPlansFacade } from '../../../core/application/singles-plans.facade';
import { TripsService } from '../../../features/trips/data-access/trips.service';
import { Waitlist } from './waitlist';
import { WaitlistApi, WaitlistService } from './waitlist.service';

describe('Lista de espera', () => {
  function render(kind: 'events' | 'trips', signedIn = true) {
    const vm = { user: signal(signedIn ? { id: 'a' } : null), openAuth: vi.fn() };
    const request = vi.fn((method: string, _url: string) =>
      of({ full: true, available: true, enrolled: false, position: method === 'POST' ? 2 : 0 }),
    );
    TestBed.configureTestingModule({
      imports: [Waitlist],
      providers: [
        WaitlistService,
        { provide: WaitlistApi, useValue: { request } },
        { provide: TripsService, useValue: { changes: new Subject<void>() } },
        { provide: SinglesPlansFacade, useValue: vm },
      ],
    });
    const fixture = TestBed.createComponent(Waitlist);
    fixture.componentRef.setInput('kind', kind);
    fixture.componentRef.setInput('planId', 'plan');
    fixture.detectChanges();
    TestBed.tick();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const click = () => {
      root.querySelector('button')!.click();
      fixture.detectChanges();
    };
    return { fixture, root, request, click, vm };
  }

  it('avisa una sola vez cuando la espera pasa a asistencia confirmada', () => {
    const { fixture, request, click } = render('events');
    const confirmed = vi.fn();
    fixture.componentInstance.confirmed.subscribe(confirmed);
    click();
    request.mockReturnValue(of({ full: true, available: true, enrolled: true, position: 0 }));
    fixture.componentInstance.queue.change('GET');
    fixture.componentInstance.queue.change('GET');
    expect(confirmed).toHaveBeenCalledTimes(1);
  });

  it('pide iniciar sesión al visitante sin darlo de alta', () => {
    const { click, request, vm } = render('events', false);
    click();
    expect(vm.openAuth).toHaveBeenCalledWith('login');
    expect(request).toHaveBeenCalledTimes(1);
  });

  for (const kind of ['events', 'trips'] as const) {
    it(kind + ' muestra el botón, la posición, la baja y el plazo para aceptar', () => {
      const { fixture, root, request, click } = render(kind);
      expect(root.textContent).toContain('Apuntarme a la lista de espera');
      click();
      expect(request).toHaveBeenCalledWith('POST', '/api/' + kind + '/plan/waitlist');
      expect(root.textContent).toContain('Posición 2');
      click();
      expect(request).toHaveBeenCalledWith('DELETE', '/api/' + kind + '/plan/waitlist');
      const accept = vi.fn();
      fixture.componentInstance.accept.subscribe(accept);
      fixture.componentInstance.queue.status.set({
        full: true, available: true, enrolled: false, position: 1,
        expiresAt: '2031-02-01T10:00:00Z', offerId: 'oferta',
      });
      fixture.detectChanges();
      expect(root.textContent).toContain('01/02/2031');
      expect(root.textContent).toContain('Aceptar plaza');
      click();
      expect(accept).toHaveBeenCalledWith('oferta');
    });
  }
});
