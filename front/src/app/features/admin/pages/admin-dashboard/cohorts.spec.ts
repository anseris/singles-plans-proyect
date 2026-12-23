import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { expect, it } from 'vitest';
import { Cohorts } from './cohorts';

it('diferencia sin base, cero, muestra pequeña y ventana en curso sin repetir consultas', async () => {
  TestBed.configureTestingModule({
    imports: [Cohorts],
    providers: [provideHttpClient(), provideHttpClientTesting()],
  });
  const fixture = TestBed.createComponent(Cohorts);
  const component = fixture.componentInstance;
  const root = fixture.nativeElement as HTMLElement;
  const http = TestBed.inject(HttpTestingController);
  const path = '/api/admin/cohorts';
  fixture.detectChanges();
  http.expectNone(path);
  const request = component.load();
  void component.load();
  const empty = { count: 0, base: 0, percent: null };
  http.expectOne(path).flush({
    weeks: 12, minimum: 5, asOf: '2026-10-12T00:00:00Z',
    rows: [
      { week: '2026-10-05', accounts: null, d7: null, d30: null },
      { week: '2026-09-21', accounts: 8, missing: 1, d30: null, d7: {
        activation: { count: 2, base: 8, percent: 25 }, repeat: { count: 0, base: 2, percent: 0 },
        attendance: empty, conversion: empty, unrecorded: 2, cancelled: 1,
      } },
    ],
  });
  await request;
  fixture.detectChanges();
  expect(root.textContent).toContain('resultados ocultos');
  expect(root.textContent).toContain('25 %');
  expect(root.textContent).toContain('2 de 8');
  expect(root.textContent).toContain('0 %');
  expect(root.textContent).toContain('Sin base');
  root.querySelectorAll<HTMLButtonElement>('[role=group] button')[1].click();
  fixture.detectChanges();
  expect(root.textContent).toContain('Ventana en curso');
  expect(root.textContent).not.toContain('25 %');
  const reload = component.load();
  http.expectOne(path).flush(null, { status: 403, statusText: 'Sin acceso' });
  await reload;
  fixture.detectChanges();
  expect(root.querySelector('table')).toBeNull();
  expect(root.querySelector('[role=alert]')).toBeTruthy();
  http.verify();
});
