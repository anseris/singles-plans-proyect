import { Component, computed, inject, input, output, signal } from '@angular/core';
import { bookingStatuses, type BookingList } from '../../models/admin-booking.model';
import { FormsModule } from '@angular/forms';
import { Cohorts } from './cohorts';
import { PostReports } from './post-reports';
import { RouterLink } from '@angular/router';
import { UiButton, UiDialog, UiInputText, UiTag } from '../../../../shared/design-system';
import type { EventItem, EventStatus } from '../../../events/models/event.model';
import { proBillingDiscount, type GroupItem, type InterestItem, type ProBillingPeriod } from '../../../groups/models/group.model';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import type { AdminReport } from '../../models/admin-report.model';
import type { AdminEventTab, AdminPageView } from '../../models/admin-page-view.model';
import { EventDetailView } from '../../../../shared/components/event-detail-view/event-detail-view';
import { GroupDetailView } from '../../../../shared/components/group-detail-view/group-detail-view';

@Component({
  selector: 'app-admin-dashboard',
  imports: [Cohorts, FormsModule, RouterLink, UiButton, UiDialog, UiInputText, UiTag, EventDetailView, GroupDetailView, PostReports],
  templateUrl: './admin-dashboard.html',
  styleUrl: './admin-dashboard.scss'
})
export class AdminDashboard {
  readonly vm = inject(SinglesPlansFacade);
  readonly page = input.required<AdminPageView>();
  readonly events = input.required<EventItem[]>();
  readonly groups = input.required<GroupItem[]>();
  readonly interests = input.required<InterestItem[]>();
  readonly loading = input.required<boolean>();
  readonly error = input.required<string>();
  readonly notice = input.required<string>();
  readonly pendingCount = input.required<number>();
  readonly publishedCount = input.required<number>();
  readonly reports = input<AdminReport[]>([]);
  readonly reportsLoading = input(false);
  readonly publicViewRequested = output<void>();
  readonly groupCreationRequested = output<void>();
  readonly interestCreateRequested = output<string>();
  readonly eventCreationRequested = output<void>();
  readonly statusChanged = output<{ event: EventItem; status: 'published' | 'rejected' }>();
  readonly editRequested = output<EventItem>();
  readonly deleteRequested = output<EventItem>();
  readonly reportDismissed = output<{ id: string; adminNote: string }>();
  readonly reportMessageSent = output<{ id: string; message: string }>();
  readonly reportedUserDeleted = output<string>();
  readonly archiveChanged = output<{ event: EventItem; archived: boolean }>();

  interestDraft = '';
    readonly activeEventTab = signal<AdminEventTab>('upcoming');
  readonly eventTabs: { id: AdminEventTab; label: string }[] = [
    { id: 'upcoming', label: 'Próximos' },
    { id: 'past', label: 'Pasados' },
    { id: 'archived', label: 'Archivados' },
    { id: 'published', label: 'Publicado' },
    { id: 'pending', label: 'Pendientes' },
    { id: 'rejected', label: 'Rechazados' },
  ];
  readonly expandedEventId = signal<string | null>(null);
  readonly expandedGroupId = signal<string | null>(null);
  readonly activeReportAction = signal<{ id: string; type: 'message' | 'dismiss' } | null>(null);
  readonly reportDraft = signal('');
  readonly reportToDelete = signal<AdminReport | null>(null);
  readonly bookingAlerts = input<BookingList>();
  readonly bookingAlertsError = input(false);
  readonly bookingStatuses = bookingStatuses;
  readonly supportAlerts = input(0);
  readonly paymentAlerts = input({ trips: 0, events: 0 });
  readonly pendingTotal = input<number>();
  readonly notificationCount = computed(() =>
    this.pendingTotal() ??
    (this.pendingReviewEvents().length + this.pendingReports().length + (this.bookingAlerts()?.total ?? 0)),
  );
  readonly pendingReports = computed(() => this.reports().filter((report) => report.status === 'pending'));
  readonly pendingReviewEvents = computed(() => this.events().filter((event) => event.status === 'pending'));

  toggleEventPreview(eventId: string): void {
    this.expandedEventId.update((current) => (current === eventId ? null : eventId));
  }

  toggleGroupPreview(groupId: string): void {
    this.expandedGroupId.update((current) => (current === groupId ? null : groupId));
  }

  isEventExpanded(eventId: string): boolean {
    return this.expandedEventId() === eventId;
  }

  isGroupExpanded(groupId: string): boolean {
    return this.expandedGroupId() === groupId;
  }
  readonly visibleEvents = computed(() => {
    const now = Date.now();
    return this.events().filter((event) => {
      switch (this.activeEventTab()) {
        case 'upcoming':
          return event.status !== 'archived' && new Date(event.startsAt).getTime() >= now;
        case 'past':
          return event.status !== 'archived' && new Date(event.startsAt).getTime() < now;
        case 'archived':
          return event.status === 'archived';
        case 'published':
        case 'pending':
        case 'rejected':
          return event.status === this.activeEventTab();
      }
    });
  });

  eventTabCount(tab: AdminEventTab): number {
    const now = Date.now();
    return this.events().filter((event) => {
      switch (tab) {
        case 'upcoming':
          return event.status !== 'archived' && new Date(event.startsAt).getTime() >= now;
        case 'past':
          return event.status !== 'archived' && new Date(event.startsAt).getTime() < now;
        case 'archived':
          return event.status === 'archived';
        case 'published':
        case 'pending':
        case 'rejected':
          return event.status === tab;
      }
    }).length;
  }

  pageTitle(): string {
    return {
      home: 'Administración',
      notifications: 'Notificaciones',
      support: 'Incidencias de ayuda',
      'events-home': 'Gestionar eventos',
      'trips-home': 'Gestionar viajes',
      'event-list': 'Eventos',
      interests: 'Intereses',
      plans: 'Gestión de planes',
      groups: 'Grupos',
      reports: 'Denuncias',
      bookings: 'Reservas',
      payments: 'Pagos recibidos',
      'trip-payments': 'Pagos de viajes',
      'event-payments': 'Pagos de eventos',
      users: 'Listado de usuarios',
      avatars: 'Avatares',
      'trip-manage': 'Viajes',
      'trip-create': 'Añadir viaje',
      'trip-edit': 'Editar viaje',
      'trip-list': 'Gestionar viajes',
      'trip-categories': 'Categorías',
      'trip-category-list': 'Categorías',
      'trip-category-create': 'Añadir categoría',
      'trip-seasons': 'Época del año',
      'trip-season-list': 'Época del año',
      'trip-season-create': 'Añadir época',
      'trip-insurances': 'Seguros',
      'trip-insurance-list': 'Seguros',
      'trip-insurance-create': 'Añadir seguro',
    }[this.page()];
  }

  backLink(): string {
    switch (this.page()) {
      case 'home':
      case 'notifications':
        return '/administracion';
      case 'events-home':
      case 'trips-home':
      case 'avatars':
        return '/administracion';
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
        return '/administracion/viajes';
      default:
        return '/administracion/eventos';
    }
  }

  savePlanSettings(): void {
    void this.vm.updatePlanSettings(this.vm.planSettings());
  }

  updateStandardPrice(value: number | string): void {
    this.vm.planSettings.update((settings) => ({ ...settings, standardPrice: Number(value) }));
  }

  updateStandardFreeEvents(value: number | string): void {
    this.vm.planSettings.update((settings) => ({ ...settings, standardFreeEvents: Number(value) }));
  }

  updateProMonthlyPrice(value: number | string): void {
    this.vm.planSettings.update((settings) => ({ ...settings, proMonthlyPrice: Number(value) }));
  }

  updateProSemiannualMonthlyPrice(value: number | string): void {
    this.vm.planSettings.update((settings) => ({ ...settings, proSemiannualMonthlyPrice: Number(value) }));
  }

  updateProAnnualMonthlyPrice(value: number | string): void {
    this.vm.planSettings.update((settings) => ({ ...settings, proAnnualMonthlyPrice: Number(value) }));
  }

  proDiscount(period: ProBillingPeriod): number {
    return proBillingDiscount(period, this.vm.planSettings());
  }

  createInterest(): void {
    const name = this.interestDraft.trim();
    if (!name) return;
    this.interestCreateRequested.emit(name);
    this.interestDraft = '';
  }

  openReportAction(report: AdminReport, type: 'message' | 'dismiss'): void {
    this.activeReportAction.set({ id: report._id, type });
    this.reportDraft.set('');
  }

  cancelReportAction(): void {
    this.activeReportAction.set(null);
    this.reportDraft.set('');
  }

  submitReportAction(report: AdminReport): void {
    const action = this.activeReportAction();
    if (!action || action.id !== report._id) return;
    const text = this.reportDraft().trim();
    if (action.type === 'message') {
      if (!text) return;
      this.reportMessageSent.emit({ id: report._id, message: text });
    } else {
      this.reportDismissed.emit({ id: report._id, adminNote: text });
    }
    this.cancelReportAction();
  }

  removeReportedUser(report: AdminReport): void {
    this.reportToDelete.set(report);
  }

  cancelDeleteReportedUser(): void {
    this.reportToDelete.set(null);
  }

  confirmDeleteReportedUser(): void {
    const report = this.reportToDelete();
    if (!report) return;
    this.reportedUserDeleted.emit(report._id);
    this.reportToDelete.set(null);
  }

  statusLabel(status: EventStatus): string {
    return { draft: 'Borrador', pending: 'Pendiente', published: 'Publicado', rejected: 'Rechazado', cancelled: 'Cancelado', archived: 'Archivado' }[status];
  }

  reportStatusLabel(status: AdminReport['status']): string {
    return { pending: 'Pendiente', reviewed: 'Revisada', dismissed: 'Descartada' }[status];
  }

  formatDate(date: string): string {
    return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(date));
  }
}
