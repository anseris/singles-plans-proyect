import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { SinglesPlansFacade } from '../../../core/application/singles-plans.facade';
import { SupportService } from '../data-access/support.service';
import { HelpPage } from './help';
import { Tickets } from './tickets';

function setup() {
  const user = signal<{ id: string } | null>(null);
  const ticket = {
    _id: 'prueba', topic: 'events', subject: 'Ayuda', description: '<img src=x>',
    status: 'assigned', assignee: 'agente', revision: 1, createdAt: '2026-01-01',
  };
  const api = {
    list: vi.fn(() => of({ items: [ticket], pages: 1, agents: [{ _id: 'agente', name: 'Prueba' }] })),
    create: vi.fn(() => of({ id: 'prueba' })),
    update: vi.fn(() => of({ ok: true })),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: SinglesPlansFacade, useValue: { user } },
      { provide: SupportService, useValue: api },
    ],
  });
  return { user, api, ticket };
}

it('permite filtrar preguntas sin sesión y elimina el contenido privado al salir', async () => {
  const { user, api } = setup();
  const fixture = TestBed.createComponent(HelpPage);
  const root: HTMLElement = fixture.nativeElement;
  fixture.detectChanges();
  expect(api.list).not.toHaveBeenCalled();
  const filter = root.querySelector('select')!;
  filter.value = 'trips';
  filter.dispatchEvent(new Event('change'));
  fixture.detectChanges();
  expect(root.querySelectorAll('details')).toHaveLength(2);
  expect(root.querySelector('form')).toBeNull();
  user.set({ id: 'titular' });
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(api.list).toHaveBeenCalledWith(false, 1, '', '');
  expect(root.querySelector('app-tickets img')).toBeNull();
  expect(root.querySelector('app-tickets')?.textContent).toContain('<img src=x>');
  expect(root.querySelector('app-tickets')?.textContent).not.toContain('Responsable');
  user.set(null);
  fixture.detectChanges();
  expect(root.querySelector('app-tickets')).toBeNull();
});

it('valida campos y envía solo el contenido de la incidencia', async () => {
  const { api } = setup();
  const fixture = TestBed.createComponent(Tickets);
  fixture.componentRef.setInput('account', 'titular');
  fixture.detectChanges();
  const panel = fixture.componentInstance;
  await panel.save();
  expect(api.create).not.toHaveBeenCalled();
  panel.topic = 'events';
  panel.subject = ' Consulta ';
  panel.description = ' Prueba ';
  await panel.save();
  expect(api.create).toHaveBeenCalledWith({ topic: 'events', subject: 'Consulta', description: 'Prueba' });
  expect(panel.description).toBe('');
});

it('permite elegir y asignar a un administrador desde la bandeja', async () => {
  const { api, ticket } = setup();
  ticket.assignee = '';
  ticket.status = 'open';
  const fixture = TestBed.createComponent(Tickets);
  fixture.componentRef.setInput('admin', true);
  fixture.componentRef.setInput('account', 'agente');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  const select = root.querySelector<HTMLSelectElement>('details select')!;
  select.value = 'agente';
  select.dispatchEvent(new Event('change'));
  await fixture.whenStable();
  root.querySelector<HTMLButtonElement>('details button')!.click();
  await fixture.whenStable();
  expect(api.update).toHaveBeenCalledWith(ticket, { action: 'assign', assignee: 'agente' });
});

it('muestra la respuesta solo al responsable y permite resolver la incidencia', async () => {
  const { api, ticket } = setup();
  const fixture = TestBed.createComponent(Tickets);
  const root: HTMLElement = fixture.nativeElement;
  fixture.componentRef.setInput('admin', true);
  fixture.componentRef.setInput('account', 'otro');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.querySelector('textarea')).toBeNull();
  fixture.componentRef.setInput('account', 'agente');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const reply = root.querySelector('textarea')!;
  reply.value = 'Solución';
  reply.dispatchEvent(new Event('input'));
  await fixture.whenStable();
  const button = Array.from(root.querySelectorAll('button')).find(b => b.textContent.includes('Responder'))!;
  button.click();
  await fixture.whenStable();
  expect(api.update).toHaveBeenCalledWith(ticket, { action: 'resolve', response: 'Solución' });
});
