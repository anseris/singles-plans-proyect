import { Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { UiButton, UiDialog, UiInputText, UiTag } from '../../../../shared/design-system';
import type { EventItem, EventStatus } from '../../../events/models/event.model';
import { proBillingDiscount, type GroupItem, type InterestItem, type ProBillingPeriod } from '../../../groups/models/group.model';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import type { AdminReport } from '../../models/admin-report.model';

@Component({
  selector: 'app-admin-dashboard',
  imports: [FormsModule, UiButton, UiDialog, UiInputText, UiTag],
  templateUrl: './admin-dashboard.html',
  styleUrl: './admin-dashboard.scss'
})
export class AdminDashboard {
  readonly vm = inject(SinglesPlansFacade);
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

  interestDraft = '';
  readonly activeReportAction = signal<{ id: string; type: 'message' | 'dismiss' } | null>(null);
  readonly reportDraft = signal('');
  readonly reportToDelete = signal<AdminReport | null>(null);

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
    return { pending: 'Pendiente', published: 'Publicado', rejected: 'Rechazado', cancelled: 'Cancelado' }[status];
  }

  reportStatusLabel(status: AdminReport['status']): string {
    return { pending: 'Pendiente', reviewed: 'Revisada', dismissed: 'Descartada' }[status];
  }

  formatDate(date: string): string {
    return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(date));
  }
}
