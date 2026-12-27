import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { expect, it } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { FirstTime } from './first-time';

it('separa la guía del consentimiento y limpia los saludos al cambiar de sesión', async () => {
  const user = signal({ id: '1', name: 'Ana' });
  TestBed.configureTestingModule({
    imports: [FirstTime],
    providers: [
      provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      { provide: AuthService, useValue: { user } },
    ],
  });
  const fixture = TestBed.createComponent(FirstTime);
  fixture.componentRef.setInput('kind', 'trips');
  fixture.componentRef.setInput('planId', 'plan');
  const root: HTMLElement = fixture.nativeElement;
  const http = TestBed.inject(HttpTestingController);
  const url = '/api/first-time/trips/plan';
  const base = { guide: false, introduce: false, introductions: [],
    responsible: 'Coordinación del viaje', reservationId: 'reserva' };
  const render = async () => {
    await Promise.resolve();
    fixture.detectChanges();
  };
  fixture.detectChanges();
  http.expectOne({ method: 'GET', url }).flush(base);
  await render();
  expect(root.querySelector('a')).toBeNull();
  root.querySelectorAll('button')[0].click();
  const guide = http.expectOne({ method: 'PATCH', url });
  expect(guide.request.body).toEqual({ guide: true });
  guide.flush({ ...base, guide: true });
  await render();
  expect(root.querySelector('a')?.getAttribute('href')).toBe('/cuenta/reservas/reserva');
  root.querySelectorAll('button')[1].click();
  const optIn = http.expectOne({ method: 'PATCH', url });
  expect(optIn.request.body).toEqual({ introduce: true });
  optIn.flush({ ...base, guide: true, introduce: true, introductions: ['Luis'] });
  await render();
  expect(root.textContent).toContain('Soy Luis');
  root.querySelectorAll('button')[1].click();
  const withdraw = http.expectOne({ method: 'PATCH', url });
  expect(withdraw.request.body).toEqual({ introduce: false });
  user.set({ id: '2', name: 'Eva' });
  fixture.detectChanges();
  withdraw.flush({ ...base, guide: true });
  await render();
  expect(root.textContent).not.toContain('Luis');
  expect(root.querySelector('a')).toBeNull();
  http.expectOne({ method: 'GET', url }).flush(null, { status: 404, statusText: 'Sin plaza' });
  await render();
  expect(root.querySelector('section')).toBeNull();
  fixture.componentRef.setInput('kind', 'events');
  fixture.detectChanges();
  http.expectOne('/api/first-time/events/plan').flush({ ...base, guide: true, reservationId: undefined });
  await render();
  expect(root.textContent).toContain('Ver instrucciones');
  expect(root.textContent).not.toContain('Presentación voluntaria');
  expect(root.querySelectorAll('button')).toHaveLength(1);
  expect(root.textContent?.trim()).toBe('Ver instrucciones');
  root.querySelector('button')!.click();
  await render();
  expect(root.querySelectorAll('dialog li')).toHaveLength(4);
  root.querySelector<HTMLButtonElement>('dialog button')!.click();
  await render();
  expect(root.querySelector('dialog')).toBeNull();
  http.verify();
});
