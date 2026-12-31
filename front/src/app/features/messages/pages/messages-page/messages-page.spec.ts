import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';
import { expect, it } from 'vitest';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { AuthService } from '../../../../core/auth/auth.service';
import { UsersService } from '../../../account/data-access/users.service';
import { MessagesPage } from './messages-page';

it.each([
  { fromEvent: true, group: false, trip: true },
  { fromEvent: true, group: false },
  { fromEvent: false, group: false },
  { fromEvent: false, group: true },
])('abre el chat y retira el acceso tras la baja %o', ({ fromEvent, group, trip }) => {
  const followChanges = new Subject<void>();
  const id = trip ? 'trip-abc' : group ? 'group-abc' : 'event-abc';
  const params = convertToParamMap({ conversacion: id, origen: trip ? '/viajes/detalles/abc' : fromEvent ? '/eventos/detalles/abc' : '' });
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: { user: signal({ id: 'uno' }) } },
      { provide: SinglesPlansFacade, useValue: {} },
      { provide: UsersService, useValue: { followChanges } },
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { queryParamMap: params }, queryParamMap: of(params) },
      },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(MessagesPage);
  fixture.detectChanges();
  const path = trip ? '/api/trips/abc/chat/thread' : group ? '/api/messages/groups/abc' : '/api/messages/events/abc';
  const room = {
    id,
    tripId: trip ? 'abc' : undefined,
    eventId: group || trip ? undefined : 'abc',
    groupChat: group,
    otherUser: { name: 'Excursión', id: 'abc' },
    unreadCount: 1,
    canSend: true,
  };
  followChanges.next();
  expect(!!fixture.nativeElement.querySelector('.messages-sidebar')).toBe(!fromEvent);
  if (fromEvent) http.expectNone('/api/messages');
  else http.expectOne('/api/messages').flush([room]);
  if (!trip) http.expectOne({ method: 'POST', url: path + '/read' }).flush(null);
  http.expectOne({ method: 'GET', url: path }).flush({
    ...room,
    role: 'member',
    members: [{ id: 'dos', name: 'Ana', role: 'owner' }],
    pins: [{ id: 'p', senderName: 'Ana', content: 'Punto de encuentro' }],
    messages: [{ id: 'm', senderId: 'dos', senderName: 'Ana', content: 'Hola' }],
  });
  fixture.detectChanges();
  expect(fixture.nativeElement.querySelector('.message-author').textContent).toBe('Ana');
  expect(fixture.componentInstance.unreadCount()).toBe(0);
  const root = fixture.nativeElement as HTMLElement;
  if (trip) expect(root.querySelector('h1')?.textContent).toContain('Chat del viaje · Excursión');
  expect(root.querySelector('.message-actions')).toBeNull();
  root.querySelector<HTMLButtonElement>('.message-options')!.click();
  fixture.detectChanges();
  expect(root.querySelector('.message-actions')?.textContent).toContain('Responder');
  expect(root.querySelector('.message-actions')?.textContent).not.toContain('Fijar mensaje');
  expect(root.querySelectorAll('.emoji-list button')).toHaveLength(6);
  expect(root.querySelector('.delete-action')).toBeNull();
  root.querySelector<HTMLButtonElement>('.reply-action')!.click();
  fixture.detectChanges();
  expect(root.querySelector('.reply-preview')?.textContent).toContain('Hola');
  expect(root.querySelector('.message-actions')).toBeNull();
  if (group) {
    fixture.componentInstance.activeThread.update(thread => ({ ...thread!, role: 'owner' }));
    root.querySelector<HTMLButtonElement>('.message-options')!.click();
    fixture.detectChanges();
    expect(root.querySelector('.message-actions')?.textContent).toContain('Fijar mensaje');
    fixture.componentInstance.activeThread.update(thread => ({
      ...thread!, messages: [{ ...thread!.messages[0], senderId: 'uno' }],
    }));
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('.delete-action')!.click();
    fixture.detectChanges();
    expect(root.querySelector('.message-actions')?.textContent).toContain('¿Eliminar este mensaje para todos?');
    http.expectNone(request => request.method === 'DELETE');
    expect(fixture.nativeElement.textContent).toContain('Creador');
    expect(fixture.nativeElement.textContent).toContain('Punto de encuentro');
  }
  fixture.componentInstance.draft.set('Prueba');
  followChanges.next();
  if (!fromEvent) http.expectOne('/api/messages').flush([]);
  http.expectOne(trip ? path : path + '/read').flush({ message: 'Sin acceso' }, { status: 403, statusText: 'Forbidden' });
  fixture.detectChanges();
  expect(fixture.nativeElement.textContent).toContain('Sin acceso');
  expect(fixture.nativeElement.textContent).not.toContain('Hola');
  expect(fixture.componentInstance.draft()).toBe('');
  expect(fixture.componentInstance.replying()).toBeUndefined();
  http.verify();
});
