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

it.each([true, false])('abre el chat desde la ficha (%s) y retira el acceso tras la baja', (fromEvent) => {
  const followChanges = new Subject<void>();
  const params = convertToParamMap({ conversacion: 'event-abc', origen: fromEvent ? '/eventos/detalles/abc' : '' });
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
  const path = '/api/messages/events/abc';
  const room = {
    id: 'event-abc',
    eventId: 'abc',
    otherUser: { name: 'Excursión', id: 'abc' },
    unreadCount: 1,
    canSend: true,
  };
  followChanges.next();
  expect(!!fixture.nativeElement.querySelector('.messages-sidebar')).toBe(!fromEvent);
  if (fromEvent) http.expectNone('/api/messages');
  else http.expectOne('/api/messages').flush([room]);
  http.expectOne({ method: 'POST', url: path + '/read' }).flush(null);
  http.expectOne({ method: 'GET', url: path }).flush({
    ...room,
    messages: [{ id: 'm', senderId: 'dos', senderName: 'Ana', content: 'Hola' }],
  });
  fixture.detectChanges();
  expect(fixture.nativeElement.querySelector('.message-author').textContent).toBe('Ana');
  expect(fixture.componentInstance.unreadCount()).toBe(0);
  fixture.componentInstance.draft.set('Prueba');
  followChanges.next();
  if (!fromEvent) http.expectOne('/api/messages').flush([]);
  http.expectOne(path + '/read').flush({ message: 'Sin acceso' }, { status: 403, statusText: 'Forbidden' });
  fixture.detectChanges();
  expect(fixture.nativeElement.textContent).toContain('Sin acceso');
  expect(fixture.nativeElement.textContent).not.toContain('Hola');
  expect(fixture.componentInstance.draft()).toBe('');
  http.verify();
});
