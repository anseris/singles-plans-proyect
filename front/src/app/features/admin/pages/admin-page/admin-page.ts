import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AdminBookings } from '../admin-bookings/admin-bookings';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { whileVisible } from '../../../../core/visible-polling';
import { firstValueFrom, timer, switchMap } from 'rxjs';
import { AdminAvatarsPage } from '../admin-avatars/admin-avatars';
import { AdminDashboard } from '../admin-dashboard/admin-dashboard';
import { AdminTripsPage } from '../admin-trips/admin-trips';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import type { EventItem } from '../../../events/models/event.model';
import { AdminNotifications } from '../../data-access/admin-notifications.service';
import { AdminService } from '../../data-access/admin.service';
import type { AdminReport } from '../../models/admin-report.model';
import type { AdminPageView } from '../../models/admin-page-view.model';

import { adminSections } from '../../models/admin-navigation';
import { AdminPayments } from '../admin-payments/admin-payments';
import { Tickets } from '../../../help/pages/tickets';
import { AdminUsers } from '../admin-users/admin-users';

@Component({
  selector: 'app-admin-page',
  imports: [Tickets, AdminPayments, AdminBookings, AdminUsers, AdminAvatarsPage, AdminDashboard, AdminTripsPage, RouterLink, RouterLinkActive],
  templateUrl: './admin-page.html',
  styleUrl: './admin-page.scss',
})
export class AdminPage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly adminApi = inject(AdminService);
  readonly notifications = inject(AdminNotifications);
  readonly ready = signal(false);
  readonly adminMenuOpen = signal(false);
  readonly adminNavigationGroups = adminSections;
  readonly page = signal<AdminPageView>('home');
  readonly tripId = signal<string | null>(null);
  readonly tripPage = computed(() => {
    const page = this.page();
    switch (page) {
      case 'trip-manage':
      case 'trip-create':
      case 'trip-edit':
      case 'trip-list':
      case 'trip-categories':
      case 'trip-category-list':
      case 'trip-category-create':
      case 'trip-seasons':
      case 'trip-season-list':
      case 'trip-season-create':
      case 'trip-insurances':
      case 'trip-insurance-list':
      case 'trip-insurance-create':
        return page;
      default:
        return null;
    }
  });
  readonly bookingAlerts = rxResource({
    params: () => this.ready() && (this.page() === 'home' || this.page() === 'notifications')
      ? this.page() : undefined,
    stream: () => whileVisible(timer(0, 30000).pipe(
      switchMap(() => this.adminApi.listBookings({ pending: true })),
    )),
  });

  readonly reports = signal<AdminReport[]>([]);
  readonly reportsLoading = signal(false);

  async ngOnInit(): Promise<void> {
    this.route.data.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((data) => {
      this.page.set((data['adminPage'] as AdminPageView | undefined) ?? 'home');
      if (this.ready() && (this.page() === 'reports' || this.page() === 'notifications')) void this.loadReports();
    });
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.tripId.set(params.get('id'));
    });
    const allowed = await this.vm.enterAdminView();
    if (!allowed) {
      await this.router.navigate(['/eventos']);
      return;
    }
    this.ready.set(true);
    void this.loadReports();
  }

  toggleAdminMenu(): void {
    this.adminMenuOpen.update((open) => !open);
  }

  closeAdminMenu(): void {
    this.adminMenuOpen.set(false);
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
    void this.vm.setStatus(event, status).then(() => this.notifications.refresh());
  }

  async archiveEvent(event: EventItem, archived: boolean): Promise<void> {
    await this.vm.setArchived(event, archived);
    this.notifications.refresh();
  }

  editEvent(event: EventItem): void {
    this.vm.openEditEvent(event);
  }

  deleteEvent(event: EventItem): void {
    void this.vm.deleteEvent(event).then(() => this.notifications.refresh());
  }

  async dismissReport(payload: { id: string; adminNote: string }): Promise<void> {
    try {
      const updated = await firstValueFrom(this.adminApi.dismissReport(payload.id, payload.adminNote));
      this.reports.update((items) => items.map((item) => (item._id === updated._id ? updated : item)));
      this.notifications.refresh();
      this.vm.notice.set('Denuncia marcada como revisada.');
    } catch {
      this.vm.error.set('No se pudo actualizar la denuncia.');
    }
  }

  async messageReport(payload: { id: string; message: string }): Promise<void> {
    try {
      const updated = await firstValueFrom(this.adminApi.messageReportedUser(payload.id, payload.message));
      this.reports.update((items) => items.map((item) => (item._id === updated._id ? updated : item)));
      this.notifications.refresh();
      this.vm.notice.set('Mensaje enviado al usuario denunciado.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo enviar el mensaje.';
      this.vm.error.set(message);
    }
  }

  async deleteReportedUser(id: string): Promise<void> {
    try {
      await firstValueFrom(this.adminApi.deleteReportedUser(id));
      this.notifications.refresh();
      await this.loadReports();
      this.vm.notice.set('Usuario eliminado de la aplicación.');
    } catch {
      this.vm.error.set('No se pudo eliminar el usuario denunciado.');
    }
  }
}
