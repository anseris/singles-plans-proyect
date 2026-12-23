import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';

import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../../core/auth/auth.service';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { SpontaneousPlansService } from '../../data-access/spontaneous-plans.service';
import type { SpontaneousPlan } from '../../models/spontaneous-plan.model';

@Component({
  selector: 'app-spontaneous-plans',
  imports: [DatePipe, FormsModule, UserAvatar, RouterLink],
  templateUrl: './spontaneous-plans.html',
  styleUrl: './spontaneous-plans.scss',
})
export class SpontaneousPlans {
  private readonly api = inject(SpontaneousPlansService);
  private readonly auth = inject(AuthService);
  private readonly params = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });
  readonly quickId = computed(() => this.params().get('quickId'));
  private revision = 0;

  readonly plans = signal<SpontaneousPlan[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly formOpen = signal(false);
  readonly saving = signal(false);
  readonly enrollingId = signal<string | null>(null);
  readonly reportingId = signal<string | null>(null);
  readonly reportReason = signal('');
  readonly reportError = signal('');
  readonly reportSaving = signal(false);

  readonly activity = signal('');
  readonly time = signal('');
  readonly zone = signal('');
  readonly meetingPoint = signal('');
  readonly capacity = signal<number | null>(4);

  readonly isAuthenticated = computed(() => !!this.auth.user());
  readonly currentUserId = computed(() => this.auth.user()?.id ?? '');
  readonly canSubmit = computed(() => {
    return !this.saving()
      && this.activity().trim().length > 0
      && this.zone().trim().length > 0
      && this.meetingPoint().trim().length > 0
      && this.time().trim().length > 0
      && Number.isInteger(this.capacity()) && (this.capacity() ?? 0) >= 1;
  });

  constructor() {
    effect(cleanup => {
      this.currentUserId();
      this.plans.set([]);
      this.notice.set('');
      void this.load(this.quickId());
      cleanup(() => { this.revision++; });
    });
  }

  async load(id: string | null): Promise<void> {
    const revision = ++this.revision;
    this.loading.set(true);
    this.error.set('');
    try {
      if (id && !/^[a-f0-9]{24}$/.test(id)) throw new Error();
      const items = id ? [await firstValueFrom(this.api.detail(id))] : (await firstValueFrom(this.api.list())).items;
      if (revision === this.revision) this.plans.set(items);
    } catch {
      if (revision === this.revision) this.error.set(id ? 'El plan ya no está disponible.' : 'No se pudieron cargar los planes espontáneos.');
    } finally {
      if (revision === this.revision) this.loading.set(false);
    }
  }

  toggleForm(): void {
    if (!this.isAuthenticated()) {
      this.error.set('Inicia sesión para crear un plan espontáneo.');
      return;
    }
    this.notice.set('');
    this.error.set('');
    this.formOpen.update((open) => !open);
  }

  async create(): Promise<void> {
    if (!this.canSubmit()) return;
    const startsAt = this.buildStartsAt(this.time());
    if (!startsAt) {
      this.error.set('Indica una hora válida.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const created = await firstValueFrom(this.api.create({
        activity: this.activity().trim(),
        zone: this.zone().trim(),
        meetingPoint: this.meetingPoint().trim(),
        startsAt,
        capacity: this.capacity() ?? 1,
      }));
      this.plans.update((items) => [...items, created].sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
      this.activity.set('');
      this.time.set('');
      this.zone.set('');
      this.meetingPoint.set('');
      this.capacity.set(4);
      this.formOpen.set(false);
      this.notice.set('Plan publicado. Solo tú y quienes se apunten veréis el punto de encuentro.');
    } catch (error: any) {
      this.error.set(error?.error?.message ?? 'No se pudo crear el plan.');
    } finally {
      this.saving.set(false);
    }
  }

  canJoin(plan: SpontaneousPlan): boolean {
    return this.isAuthenticated()
      && !plan.isMine
      && !plan.isEnrolled
      && plan.availableSeats > 0
      && !this.isExpired(plan);
  }

  async enroll(plan: SpontaneousPlan): Promise<void> {
    if (!this.canJoin(plan) || this.enrollingId()) return;
    this.enrollingId.set(plan._id);
    this.error.set('');
    this.notice.set('');
    try {
      const updated = await firstValueFrom(this.api.enroll(plan._id));
      this.replacePlan(updated);
      this.notice.set('Te has apuntado. Ya puedes ver el punto de encuentro.');
    } catch (error: any) {
      this.error.set(error?.error?.message ?? 'No se pudo apuntar al plan.');
    } finally {
      this.enrollingId.set(null);
    }
  }

  async leave(plan: SpontaneousPlan): Promise<void> {
    if (this.enrollingId()) return;
    this.enrollingId.set(plan._id);
    this.error.set('');
    this.notice.set('');
    try {
      const response = await firstValueFrom(this.api.leave(plan._id));
      if (response.plan) {
        this.replacePlan(response.plan);
      } else {
        this.plans.update((items) => items.map((item) => item._id === plan._id
          ? {
              ...item,
              isEnrolled: false,
              meetingPoint: undefined,
              enrolledCount: Math.max(0, item.enrolledCount - 1),
              availableSeats: item.availableSeats + 1,
            }
          : item));
      }
      this.notice.set(response.message || 'Has dejado el plan.');
    } catch (error: any) {
      this.error.set(error?.error?.message ?? 'No se pudo dar de baja del plan.');
    } finally {
      this.enrollingId.set(null);
    }
  }

  async cancel(plan: SpontaneousPlan): Promise<void> {
    this.error.set('');
    this.notice.set('');
    try {
      const response = await firstValueFrom(this.api.cancel(plan._id));
      this.plans.update((items) => items.filter((item) => item._id !== plan._id));
      this.notice.set(response.message || 'Plan cancelado.');
    } catch (error: any) {
      this.error.set(error?.error?.message ?? 'No se pudo cancelar el plan.');
    }
  }

  openReport(plan: SpontaneousPlan): void {
    this.reportingId.set(plan._id);
    this.reportReason.set('');
    this.reportError.set('');
  }

  closeReport(): void {
    this.reportingId.set(null);
    this.reportReason.set('');
    this.reportError.set('');
  }

  async submitReport(plan: SpontaneousPlan): Promise<void> {
    const reason = this.reportReason().trim();
    if (!reason) {
      this.reportError.set('Indica el motivo de la denuncia.');
      return;
    }
    this.reportSaving.set(true);
    this.reportError.set('');
    try {
      const response = await firstValueFrom(this.api.report(plan._id, reason));
      this.notice.set(response.message || 'Denuncia enviada.');
      this.closeReport();
    } catch (error: any) {
      this.reportError.set(error?.error?.message ?? 'No se pudo enviar la denuncia.');
    } finally {
      this.reportSaving.set(false);
    }
  }

  isExpired(plan: SpontaneousPlan): boolean {
    return Date.parse(plan.expiresAt) <= Date.now();
  }

  minutesLeft(plan: SpontaneousPlan): number {
    return Math.max(0, Math.ceil((Date.parse(plan.expiresAt) - Date.now()) / 60000));
  }

  private replacePlan(plan: SpontaneousPlan): void {
    this.plans.update((items) => items.map((item) => item._id === plan._id ? plan : item));
  }

  private buildStartsAt(time: string): string | null {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
    if (!match) return null;
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(match[1]), Number(match[2]), 0, 0);
    return date.toISOString();
  }
}
