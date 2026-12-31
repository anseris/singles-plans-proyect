import { Router } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '../../../../core/auth/auth.service';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { UsersService } from '../../../account/data-access/users.service';
import { MessagesService } from '../../../messages/data-access/messages.service';
import { TripsService } from '../../data-access/trips.service';
import { TripChat } from './trip-chat';

it('solo carga participantes y abre el chat de Mensajes con consentimiento', async () => {
  const tripChat = vi.fn(() => of({
    participants: [
      { id: '1', name: 'Ana', avatarUrl: '/uploads/avatars/ana.jpg', mine: true },
      { id: '2', name: 'Sol', avatarUrl: '', mine: false },
    ],
    messages: [{ _id: 'm', sender: '2', content: 'Hola', createdAt: '2026-01-01' }],
  }));
  const navigate = vi.fn();
  const userById = vi.fn((id: string) => of({ id, name: 'Sol', interests: [], groups: [] }));
  TestBed.configureTestingModule({
    providers: [
      { provide: TripsService, useValue: { tripChat } },
      { provide: Router, useValue: { navigate } },
      { provide: AuthService, useValue: { user: () => ({ id: '1' }) } },
      { provide: SinglesPlansFacade, useValue: {} },
      { provide: UsersService, useValue: { userById } },
      { provide: MessagesService, useValue: {} },
    ],
  });
  const fixture = TestBed.createComponent(TripChat);
  const root: HTMLElement = fixture.nativeElement;
  fixture.componentRef.setInput('tripId', 'trip');
  fixture.componentRef.setInput('enabled', false);
  fixture.detectChanges();
  expect(root.querySelector('button')?.disabled).toBe(true);
  expect(tripChat).not.toHaveBeenCalled();
  fixture.componentRef.setInput('enabled', true);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.querySelector('summary')?.textContent).toContain('2 participantes');
  expect(root.querySelectorAll('li')).toHaveLength(2);
  expect(root.querySelector('li img')?.getAttribute('src')).toBe('/uploads/avatars/ana.jpg');
  expect(root.querySelector('li')?.textContent).toContain('Ana (tú)');
  expect(root.querySelector('li:last-child .user-avatar-initial')?.textContent).toBe('S');
  root.querySelector('summary')!.click();
  root.querySelector<HTMLImageElement>('li img')!.click();
  expect(userById).not.toHaveBeenCalled();
  expect(root.querySelector('li:first-child button')).toBeNull();
  root.querySelector<HTMLElement>('li:last-child app-user-avatar')!.click();
  await fixture.whenStable();
  expect(userById).toHaveBeenCalledWith('2');
  expect(root.querySelector('app-user-info dialog')?.textContent).toContain('Sol');
  root.querySelector<HTMLButtonElement>('app-user-info .sp-dialog-close')!.click();
  await fixture.whenStable();
  expect(root.querySelector('app-user-info')).toBeNull();
  root.querySelector('button')!.click();
  expect(navigate).toHaveBeenCalledWith(['/mensajes'], {
    queryParams: { conversacion: 'trip-trip', origen: '/viajes/detalles/trip' },
  });
  fixture.destroy();
});
