import { Component, input, output } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { UserInfo } from '../../../../shared/components/user-info/user-info';
import { AdminService } from '../../data-access/admin.service';
import { AdminUsersPage } from './admin-users';

@Component({ selector: 'app-user-info', template: '' })
class UserInfoStub {
  readonly userId = input('');
  readonly closed = output<void>();
}

describe('AdminUsersPage', () => {
  it('envía los filtros y conserva un error visible si falla la carga', async () => {
    const service = {
      listUsers: vi.fn().mockReturnValue(of({
        users: [{ id: '1', name: 'Ana', email: 'ana@test.local', organizer: true, role: 'user', deactivated: false }],
        total: 1, page: 1, limit: 25,
      })),
    };
    await TestBed.configureTestingModule({
      imports: [AdminUsersPage],
      providers: [{ provide: AdminService, useValue: service }],
    }).overrideComponent(AdminUsersPage, { set: { template: '' } }).compileComponents();
    const page = TestBed.createComponent(AdminUsersPage).componentInstance;
    page.search = ' Ana ';
    page.type = 'organizer';
    await page.load(1);
    expect(service.listUsers).toHaveBeenCalledWith('Ana', 'organizer', 1);
    expect(page.users()[0].name).toBe('Ana');
    service.listUsers.mockReturnValueOnce(throwError(() => new Error('red')));
    await page.load(1);
    expect(page.error()).toContain('No se pudieron cargar');
    expect(page.loading()).toBe(false);
  });

  it('ofrece la acción de ver perfil con icono y etiqueta accesible', async () => {
    const service = {
      listUsers: vi.fn().mockReturnValue(of({
        users: [{ id: '1', name: 'Ana', email: 'ana@test.local', organizer: true, role: 'user', deactivated: false }],
        total: 1, page: 1, limit: 25,
      })),
    };
    await TestBed.configureTestingModule({
      imports: [AdminUsersPage],
      providers: [{ provide: AdminService, useValue: service }],
    }).overrideComponent(AdminUsersPage, {
      remove: { imports: [UserInfo] },
      add: { imports: [UserInfoStub] },
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminUsersPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('button[aria-label="Ver perfil de Ana"]') as HTMLButtonElement;
    expect(button.querySelector('.pi-eye')).not.toBeNull();
    button.click();
    expect(fixture.componentInstance.selectedUserId()).toBe('1');
  });
});
