import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { UserInfo } from '../../../../shared/components/user-info/user-info';
import { UiButton, UiInputText } from '../../../../shared/design-system';
import { AdminService, type AdminUser } from '../../data-access/admin.service';

@Component({
  selector: 'app-admin-users',
  imports: [FormsModule, UserInfo, UiButton, UiInputText],
  templateUrl: './admin-users.html',
  styleUrl: './admin-users.scss',
})
export class AdminUsersPage {
  private readonly admin = inject(AdminService);
  readonly users = signal<AdminUser[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly limit = signal(25);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly selectedUserId = signal('');
  search = '';
  type = 'all';
  private request = 0;

  ngOnInit(): void {
    void this.load(1);
  }

  async load(page: number): Promise<void> {
    const request = ++this.request;
    this.loading.set(true);
    this.error.set('');
    try {
      const result = await firstValueFrom(this.admin.listUsers(this.search.trim(), this.type, page));
      if (request !== this.request) return;
      this.users.set(result.users);
      this.total.set(result.total);
      this.page.set(result.page);
      this.limit.set(result.limit);
    } catch {
      if (request === this.request) this.error.set('No se pudieron cargar los usuarios. Inténtalo de nuevo.');
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }
}
