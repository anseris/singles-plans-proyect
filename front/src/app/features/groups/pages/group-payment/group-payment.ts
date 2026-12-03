import { CurrencyPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { UiButton } from '../../../../shared/design-system';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { getProBillingOptions, proBillingDiscount, type ProBillingPeriod } from '../../models/group.model';

@Component({
  selector: 'app-group-payment',
  imports: [CurrencyPipe, UiButton],
  templateUrl: './group-payment.html',
  styleUrl: './group-payment.scss',
})
export class GroupPaymentPage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly router = inject(Router);

  readonly paying = signal(false);
  readonly paid = signal(false);
  readonly createdGroupId = signal('');

  readonly billingOptions = computed(() => getProBillingOptions(this.vm.planSettings()));
  readonly billingOption = computed(() => {
    const period = (this.vm.newGroup.proBillingPeriod ?? 'monthly') as ProBillingPeriod;
    return this.billingOptions().find((o) => o.id === period) ?? this.billingOptions()[0];
  });
  readonly discount = computed(() => proBillingDiscount(this.billingOption().id, this.vm.planSettings()));
  readonly total = computed(() => this.billingOption().pricePerMonth * this.billingOption().months);

  constructor() {
    if (!this.vm.user()) {
      void this.router.navigate(['/eventos']);
      return;
    }
    if (!this.vm.newGroup.name.trim() || this.vm.newGroup.plan !== 'pro') {
      void this.router.navigate(['/grupos/crear']);
    }
  }

  back(): void {
    void this.router.navigate(['/grupos/crear']);
  }

  async pay(): Promise<void> {
    if (this.paying() || this.paid()) return;
    this.paying.set(true);
    this.vm.error.set('');
    // Simulación de pasarela de pago
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const group = await this.vm.submitGroup();
    this.paying.set(false);
    if (group) {
      this.paid.set(true);
      this.createdGroupId.set(group._id);
    }
  }

  goToGroup(): void {
    const id = this.createdGroupId();
    if (id) void this.router.navigate(['/grupos', id]);
  }

  goToOrganizer(): void {
    void this.router.navigate([this.vm.organizerView() || this.vm.isSuperusuario ? '/organizador' : '/eventos']);
  }
}
