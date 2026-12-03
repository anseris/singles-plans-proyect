import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminDashboard } from '../admin-dashboard/admin-dashboard';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import type { EventItem } from '../../../events/models/event.model';
import { AdminService } from '../../data-access/admin.service';
import type { AdminReport } from '../../models/admin-report.model';

@Component({
  selector: 'app-admin-page',
  imports: [AdminDashboard],
  templateUrl: './admin-page.html',
})
export class AdminPage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly router = inject(Router);
  private readonly adminApi = inject(AdminService);
  readonly ready = signal(false);
  readonly reports = signal<AdminReport[]>([]);
  readonly reportsLoading = signal(false);

  async ngOnInit(): Promise<void> {
    const allowed = await this.vm.enterAdminView();
    if (!allowed) {
      await this.router.navigate(['/eventos']);
      return;
    }
    this.ready.set(true);
    await this.loadReports();
  }

  async loadReports(): Promise<void> {
    this.reportsLoading.set(true);
    try {
      this.reports.set(await firstValueFrom(this.adminApi.listReports()));
    } catch {
      this.vm.error.set('No se pudieron cargar las denuncias.');
    } finally {
      this.reportsLoading.set(false);
    }
  }

  showPublicView(): void {
    this.vm.switchView(false);
  }

  createGroup(): void {
    void this.router.navigate(['/grupos/crear']);
  }

  createEvent(): void {
    if (this.vm.groups().length === 0) {
      this.createGroup();
      return;
    }
    this.vm.openCreateEvent();
    void this.router.navigate(['/eventos/crear']);
  }

  createInterest(name: string): void {
    void this.vm.createInterest(name);
  }

  updateStatus(event: EventItem, status: 'published' | 'rejected'): void {
    void this.vm.setStatus(event, status);
  }

  editEvent(event: EventItem): void {
    this.vm.openEditEvent(event);
  }

  deleteEvent(event: EventItem): void {
    void this.vm.deleteEvent(event);
  }

  async dismissReport(payload: { id: string; adminNote: string }): Promise<void> {
    try {
      const updated = await firstValueFrom(this.adminApi.dismissReport(payload.id, payload.adminNote));
      this.reports.update((items) => items.map((item) => (item._id === updated._id ? updated : item)));
      this.vm.notice.set('Denuncia marcada como revisada.');
    } catch {
      this.vm.error.set('No se pudo actualizar la denuncia.');
    }
  }

  async messageReport(payload: { id: string; message: string }): Promise<void> {
    try {
      const updated = await firstValueFrom(this.adminApi.messageReportedUser(payload.id, payload.message));
      this.reports.update((items) => items.map((item) => (item._id === updated._id ? updated : item)));
      this.vm.notice.set('Mensaje enviado al usuario denunciado.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo enviar el mensaje.';
      this.vm.error.set(message);
    }
  }

  async deleteReportedUser(id: string): Promise<void> {
    try {
      await firstValueFrom(this.adminApi.deleteReportedUser(id));
      await this.loadReports();
      this.vm.notice.set('Usuario eliminado de la aplicación.');
    } catch {
      this.vm.error.set('No se pudo eliminar el usuario denunciado.');
    }
  }
}
