import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { EventsService } from '../../../events/data-access/events.service';
import type { AgendaItem } from './agenda-ics';
import { AgendaPage, groupAgenda } from './agenda';

it('consulta solo con sesión, descarga el ICS y permite actualizar', async () => {
  const user = signal<{ id: string } | null>(null);
  const myAgenda = vi.fn(() =>
    of([
      {
        kind: 'trip',
        id: '1',
        uid: 'trip-1@plandeando',
        status: 'active',
        title: 'Viaje de prueba',
        startsAt: '2029-01-01T10:00Z',
        endsAt: '2029-01-02T18:00Z',
        updatedAt: '2028-01-01T00:00Z',
      },
    ]),
  );
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: SinglesPlansFacade, useValue: { user } },
      { provide: EventsService, useValue: { myAgenda } },
    ],
  });
  const fixture = TestBed.createComponent(AgendaPage);
  fixture.detectChanges();
  expect(myAgenda).not.toHaveBeenCalled();
  user.set({ id: 'prueba' });
  await fixture.whenStable();
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  expect(root.querySelector('a')?.pathname).toBe('/viajes/detalles/1');
  const page = fixture.componentInstance;
  const [year, month] = page.today().split('-').map(Number);
  page.changeMonth((2029 - year) * 12 + 1 - month);
  fixture.detectChanges();
  const days = root.querySelectorAll<HTMLButtonElement>('.days button');
  expect(days.length).toBe(31);
  expect(days[0].querySelector('.trip')).toBeTruthy();
  expect(days[1].querySelector('.trip')).toBeTruthy();
  days[2].click();
  fixture.detectChanges();
  expect(root.querySelector('article')).toBeNull();
  days[0].click();
  fixture.detectChanges();
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const create = vi.fn(() => 'blob:prueba');
  const original = URL.createObjectURL;
  const timer = vi.spyOn(window, 'setTimeout');
  URL.createObjectURL = create;
  try {
    root.querySelector<HTMLButtonElement>('.actions button')!.click();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'text/calendar;charset=utf-8' }),
    );
    expect(click).toHaveBeenCalledOnce();
    clearTimeout(timer.mock.results.at(-1)?.value);
    root.querySelector<HTMLButtonElement>('.toolbar button')!.click();
    await fixture.whenStable();
    expect(myAgenda).toHaveBeenCalledTimes(2);
  } finally {
    URL.createObjectURL = original;
    timer.mockRestore();
    click.mockRestore();
    fixture.destroy();
  }
});

it('muestra juntos eventos y reservas y conserva el enlace de cada tipo al filtrar', async () => {
  const event: AgendaItem = {
    kind: 'event',
    id: '1',
    uid: 'event-1',
    title: 'Paseo',
    status: 'active',
    startsAt: '2099-04-01T10:00Z',
    endsAt: '2099-04-01T12:00Z',
    updatedAt: '2099-03-01T10:00Z',
  };
  const trip: AgendaItem = {
    ...event,
    kind: 'trip',
    uid: 'trip-1',
    title: 'Escapada',
    startsAt: '2099-04-02T10:00Z',
    endsAt: '2099-04-03T12:00Z',
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: SinglesPlansFacade, useValue: { user: signal({ id: 'prueba' }) } },
      { provide: EventsService, useValue: { myAgenda: () => of([event, trip]) } },
    ],
  });
  const fixture = TestBed.createComponent(AgendaPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  const links = () => Array.from(root.querySelectorAll('article a'), (a) => a.getAttribute('href'));
  const filter = (label: string) => {
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('.filters button'));
    buttons.find((button) => button.textContent.trim() === label)!.click();
    fixture.detectChanges();
  };
  expect(root.querySelector('.period')?.textContent).toContain('Próximos');
  expect(links()).toEqual(['/eventos/detalles/1', '/viajes/detalles/1']);
  filter('Viajes');
  expect(links()).toEqual(['/viajes/detalles/1']);
  filter('Eventos');
  expect(links()).toEqual(['/eventos/detalles/1']);
  filter('Todos');
  expect(links()).toHaveLength(2);
});

it('separa en curso, próximos, pasados y cancelados por fecha de fin', () => {
  const plan: AgendaItem = {
    kind: 'trip',
    id: '1',
    title: 'Viaje',
    uid: '1',
    status: 'active',
    startsAt: '2026-01-01T10:00Z',
    endsAt: '2026-01-03T10:00Z',
    updatedAt: '2025-01-01T10:00Z',
  };
  const groups = groupAgenda(
    [
      plan,
      { ...plan, startsAt: '2026-01-03T09:00Z' },
      { ...plan, kind: 'event', endsAt: '2026-01-02T10:00Z' },
      { ...plan, status: 'cancelled' },
    ],
    Date.parse('2026-01-02T10:00Z'),
  );
  expect(groups.map((g) => g.title)).toEqual(['En curso', 'Próximos', 'Pasados', 'Cancelados']);
  expect(groups[2].items[0].kind).toBe('event');
});
