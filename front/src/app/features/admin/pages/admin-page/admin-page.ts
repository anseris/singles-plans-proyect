import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { AdminAvatarsPage } from '../admin-avatars/admin-avatars';
import { AdminDashboard } from '../admin-dashboard/admin-dashboard';
import { AdminTripsPage } from '../admin-trips/admin-trips';
import { AdminUsersPage } from '../admin-users/admin-users';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import type { EventItem } from '../../../events/models/event.model';
import { AdminService } from '../../data-access/admin.service';
import type { AdminReport } from '../../models/admin-report.model';
import type { AdminPageView } from '../../models/admin-page-view.model';

interface AdminNavigationLink {
  label: string;
  route: string;
  children?: Array<{ label: string; route: string }>;
}

interface AdminNavigationGroup {
  title: string;
  links: AdminNavigationLink[];
}

@Component({
  selector: 'app-admin-page',
  imports: [AdminAvatarsPage, AdminDashboard, AdminTripsPage, AdminUsersPage, RouterLink, RouterLinkActive],
  templateUrl: './admin-page.html',
  styleUrl: './admin-page.scss',
})
export class AdminPage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly adminApi = inject(AdminService);
  readonly ready = signal(false);
  readonly adminMenuOpen = signal(false);
  readonly adminNavigationGroups: AdminNavigationGroup[] = [
    {
      title: 'General',
            links: [
        { label: 'Inicio de administración', route: '/administracion' },
        { label: 'Avatares', route: '/administracion/avatares' },
        { label: 'Usuarios', route: '/administracion/usuarios' },
      ],
    },
    {
      title: 'Eventos',
      links: [
        { label: 'Gestionar eventos', route: '/administracion/eventos' },
        { label: 'Eventos', route: '/administracion/eventos/lista' },
        { label: 'Intereses', route: '/administracion/eventos/intereses' },
        { label: 'Gestión de planes', route: '/administracion/eventos/planes' },
        { label: 'Grupos', route: '/administracion/eventos/grupos' },
        { label: 'Denuncias', route: '/administracion/eventos/denuncias' },
      ],
    },
    {
      title: 'Viajes',
      links: [
        {
          label: 'Viajes',
          route: '/administracion/viajes/gestionar',
          children: [
            { label: 'Gestionar viajes', route: '/administracion/viajes/listado' },
            { label: 'Añadir viaje', route: '/administracion/viajes/anadir' },
          ],
        },
        {
          label: 'Categorías',
          route: '/administracion/viajes/categorias',
          children: [
            { label: 'Gestionar categorías', route: '/administracion/viajes/categorias/lista' },
            { label: 'Añadir categoría', route: '/administracion/viajes/categorias/anadir' },
          ],
        },
        {
          label: 'Seguros',
          route: '/administracion/viajes/seguros',
          children: [
            { label: 'Gestionar seguros', route: '/administracion/viajes/seguros/lista' },
            { label: 'Añadir seguro', route: '/administracion/viajes/seguros/anadir' },
          ],
        },
      ],
    },
  ];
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
      case 'trip-insurances':
      case 'trip-insurance-list':
      case 'trip-insurance-create':
        return page;
      default:
        return null;
    }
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
