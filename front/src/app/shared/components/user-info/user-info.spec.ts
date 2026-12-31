import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { SinglesPlansFacade } from '../../../core/application/singles-plans.facade';
import { UsersService } from '../../../features/account/data-access/users.service';
import { MessagesService } from '../../../features/messages/data-access/messages.service';
import { UserInfo } from './user-info';

describe('Seguimiento desde la ficha de usuario', () => {
  it('abre el chat privado del perfil seguido y conserva el origen', async () => {
    const startConversation = vi.fn(() => of({ id: 'hilo' }));
    const navigate = vi.fn().mockResolvedValue(true);
    const userById = () => of({
      id: 'leo', name: 'Leo', avatarUrl: '', canContact: true, followStatus: 'accepted',
      interests: [], groups: [],
    });
    TestBed.configureTestingModule({
      imports: [UserInfo],
      providers: [
        { provide: Router, useValue: { navigate, url: '/eventos' } },
        { provide: AuthService, useValue: { user: () => ({ id: 'ana' }) } },
        { provide: SinglesPlansFacade, useValue: {} },
        { provide: MessagesService, useValue: { startConversation } },
        { provide: UsersService, useValue: { userById } },
      ],
    });
    const fixture = TestBed.createComponent(UserInfo);
    fixture.componentRef.setInput('userId', 'leo');
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const buttons = root.querySelectorAll<HTMLButtonElement>('.user-info-chat-button');
    expect(Array.from(buttons, button => button.textContent.trim())).toEqual(['Chat privado', 'Siguiendo']);
    buttons[0].click();
    await fixture.whenStable();
    expect(startConversation).toHaveBeenCalledWith('leo');
    expect(navigate).toHaveBeenCalledWith(['/mensajes'], {
      queryParams: { conversacion: 'hilo', origen: '/eventos' },
    });
  });

  it('muestra la solicitud pendiente junto al mensaje y oculta las acciones en la ficha propia', async () => {
    const requestFollow = vi.fn(() => of({ status: 'pending' }));
    const userById = (id: string) => of({
      id, name: 'Leo', avatarUrl: '', canContact: true, interests: [], groups: [],
    });
    TestBed.configureTestingModule({
      imports: [UserInfo],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user: () => ({ id: 'ana', name: 'Ana' }) } },
        { provide: SinglesPlansFacade, useValue: {} },
        { provide: MessagesService, useValue: {} },
        { provide: UsersService, useValue: { userById, requestFollow } },
      ],
    });
    const fixture = TestBed.createComponent(UserInfo);
    const root = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('userId', 'leo');
    await fixture.whenStable();
    const actions = root.querySelectorAll<HTMLButtonElement>('.user-info-chat-button');
    expect(Array.from(actions, button => button.textContent.trim())).toEqual([
      'Enviar mensaje', 'Seguir',
    ]);
    actions[1].click();
    await fixture.whenStable();
    expect(requestFollow).toHaveBeenCalledWith('leo');
    expect(actions[1].disabled).toBe(true);
    expect(root.textContent).toContain('Solicitud pendiente');
    expect(root.textContent).toContain('Has enviado una solicitud de seguimiento a Leo.');
    fixture.componentRef.setInput('userId', 'ana');
    await fixture.whenStable();
    expect(root.querySelector('.follow-button')).toBeNull();
  });
});
