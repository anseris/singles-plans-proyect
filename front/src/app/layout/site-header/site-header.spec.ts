import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService, type AppUser } from '../../core/auth/auth.service';
import { MessagesService } from '../../features/messages/data-access/messages.service';
import { SiteHeader } from './site-header';

@Component({ template: '' })
class TestPage {}

describe('SiteHeader navigation', () => {
  it('muestra la administración solo a administradores y permite desplegar el menú móvil', async () => {
    const user: AppUser = { id: '1', name: 'Usuario', email: 'user@test.local', role: 'user' };
    const auth = { user: signal<AppUser | null>(user) };
    await TestBed.configureTestingModule({
      imports: [SiteHeader],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: MessagesService, useValue: { inbox: () => of([]) } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SiteHeader);
    fixture.componentRef.setInput('user', user);
    fixture.componentRef.setInput('activeSection', 'events');
    fixture.componentRef.setInput('adminView', false);
    fixture.componentRef.setInput('organizerView', false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('a[href="/administracion/usuarios"]')).toBeNull();
    const toggle = fixture.nativeElement.querySelector('.sidebar-mobile-toggle') as HTMLButtonElement;
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const admin: AppUser = { ...user, role: 'admin', superusuario: true };
    fixture.componentRef.setInput('user', admin);
    auth.user.set(admin);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('a[href="/administracion/usuarios"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('a[href="/organizador#organizer-groups-heading"]')).not.toBeNull();
    const header = fixture.nativeElement as HTMLElement;
    const messages = header.querySelector('.messages-inbox');
    const notifications = header.querySelector('.notifications-link');
    expect(messages?.nextElementSibling).toBe(notifications);
    expect(header.querySelectorAll('a[href="/administracion/notificaciones"]').length).toBe(1);
    expect(header.querySelectorAll('details[name="sidebar-section"]').length).toBe(3);
  });

  it('abre el grupo correspondiente al acceso directo y marca solo ese enlace', async () => {
    const admin: AppUser = { id: '1', name: 'Admin', email: 'admin@test.local', role: 'admin' };
    await TestBed.configureTestingModule({
      imports: [SiteHeader],
      providers: [
        provideRouter([{ path: 'administracion/eventos/denuncias', component: TestPage }]),
        { provide: AuthService, useValue: { user: signal<AppUser | null>(admin) } },
        { provide: MessagesService, useValue: { inbox: () => of([]) } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SiteHeader);
    fixture.componentRef.setInput('user', admin);
    fixture.componentRef.setInput('activeSection', 'events');
    fixture.componentRef.setInput('adminView', true);
    fixture.componentRef.setInput('organizerView', false);
    await TestBed.inject(Router).navigateByUrl('/administracion/eventos/denuncias');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const reports = element.querySelector('a[href="/administracion/eventos/denuncias"]');
    expect(reports?.classList.contains('active')).toBe(true);
    expect(reports?.closest('details')?.open).toBe(true);
    const eventSummary = [...element.querySelectorAll('summary')].find((item) => item.textContent?.includes('Gestionar eventos'));
    expect(eventSummary?.parentElement?.hasAttribute('open')).toBe(false);
  });
});
