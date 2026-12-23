import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AdminService } from '../../data-access/admin.service';
import type { CohortReport } from '../../models/cohorts.model';

@Component({
  selector: 'app-cohorts',
  imports: [DatePipe, DecimalPipe],
  templateUrl: './cohorts.html',
  styleUrl: './cohorts.scss',
})
export class Cohorts {
  private readonly api = inject(AdminService);
  readonly report = signal<CohortReport | null>(null);
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly window = signal<'d7' | 'd30'>('d7');
  readonly columns = [
    { key: 'activation', label: 'Activación' },
    { key: 'repeat', label: 'Repetición' },
    { key: 'attendance', label: 'Asistencia' },
    { key: 'conversion', label: 'Conversión de viajes' },
  ] as const;

  async load() {
    if (this.loading()) return;
    this.loading.set(true);
    this.failed.set(false);
    this.report.set(null);
    try {
      this.report.set(await firstValueFrom(this.api.cohorts()));
    } catch {
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
