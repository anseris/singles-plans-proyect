import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { EventsService } from '../../../events/data-access/events.service';
import { PerformancePanel } from './performance-panel';

const summary = {
  plans: 2, capacity: 10, occupied: 4, registrations: 5, preReserved: 1, cancelled: 2,
  interested: 4, converted: 1, participants: 2, returning: 1,
};

function render(canPublishTrips = false) {
  const organizerPerformance = vi.fn(() => of({
    all: summary, event: { ...summary, interested: 0, converted: 0 },
    trip: { ...summary, plans: 0 }, cancelledEvents: 1,
  }));
  TestBed.configureTestingModule({
    providers: [{ provide: EventsService, useValue: { organizerPerformance } }],
  });
  const fixture = TestBed.createComponent(PerformancePanel);
  fixture.componentRef.setInput('account', 'prueba');
  fixture.componentRef.setInput('canPublishTrips', canPublishTrips);
  fixture.detectChanges();
  return { fixture, organizerPerformance, root: fixture.nativeElement as HTMLElement };
}

it('muestra solo las métricas de eventos al organizador sin permisos de administración', async () => {
  const { fixture, root } = render();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.querySelector('h2')?.textContent).toContain('Rendimiento de tus eventos');
  expect(root.querySelector('header button')).toBeNull();
  expect(root.querySelectorAll('dd')[2].textContent).toBe('—');
  expect(root.textContent).not.toMatch(/viajes|prerreservas/i);
});

it('filtra por tipo sin nuevas consultas y distingue cero de un porcentaje sin base', async () => {
  const { fixture, root, organizerPerformance } = render(true);
  await fixture.whenStable();
  fixture.detectChanges();
  const values = () => Array.from(root.querySelectorAll('dd'), el => el.textContent.replace(/\s/g, ''));
  expect(values()).toEqual(['5', '40%', '25%', '40%', '50%']);
  const buttons = root.querySelectorAll<HTMLButtonElement>('header button');
  buttons[1].click();
  fixture.detectChanges();
  expect(values()[2]).toBe('—');
  buttons[2].click();
  fixture.detectChanges();
  expect(root.textContent).toContain('No hay planes');
  expect(root.textContent).not.toContain('Eventos cancelados');
  expect(organizerPerformance).toHaveBeenCalledOnce();
});

it('incluye el último día, evita periodos invertidos y permite reintentar', async () => {
  const { fixture, root, organizerPerformance } = render();
  await fixture.whenStable();
  const panel = fixture.componentInstance;
  panel.from.set('2030-03-31');
  panel.to.set('2030-03-30');
  fixture.detectChanges();
  expect(root.querySelector('[role=alert]')).toBeTruthy();
  expect(organizerPerformance).toHaveBeenCalledOnce();
  organizerPerformance.mockReturnValueOnce(throwError(() => new Error('Prueba')));
  panel.to.set('2030-03-31');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(organizerPerformance).toHaveBeenLastCalledWith(
    new Date(2030, 2, 31).toISOString(), new Date(2030, 3, 1).toISOString(),
  );
  expect(root.textContent).toContain('reintentar');
  root.querySelector<HTMLButtonElement>('.dates button')!.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.querySelector('dl')).toBeTruthy();
});
