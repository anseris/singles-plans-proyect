import { CurrencyPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { SimulatedCard, SIMULATED_PAYMENT_MS } from '../../../../shared/components/simulated-card/simulated-card';
import { UiButton } from '../../../../shared/design-system';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { getProBillingOptions, proBillingDiscount, type ProBillingPeriod } from '../../models/group.model';
import type { EventItem } from '../../../events/models/event.model';

@Component({
  selector: 'app-group-payment',
  imports: [CurrencyPipe, UiButton, SimulatedCard],
  templateUrl: './group-payment.html',
  styleUrl: './group-payment.scss',
})
export class GroupPaymentPage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly isEventPayment = this.route.snapshot.data['paymentMode'] === 'event';

  readonly paying = signal(false);
  readonly paid = signal(false);
  readonly createdGroupId = signal('');
  readonly createdEvent = signal<EventItem | null>(null);
  readonly paidEventGroupName = signal('');
  readonly eventGroup = computed(
    () => this.vm.groups().find((group) => group._id === this.vm.newEvent.groupId) ?? null,
  );
  readonly standardEventPrice = computed(() => this.vm.planSettings().standardPrice);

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
    if (this.isEventPayment) {
      if (
        !this.vm.newEvent.title.trim() ||
        this.eventGroup()?.plan !== 'standard' ||
        this.vm.standardFreeEventsRemaining(this.vm.newEvent.groupId) > 0
      ) {
        void this.router.navigate(['/organizador']);
      }
      return;
    }
    if (!this.vm.newGroup.name.trim() || this.vm.newGroup.plan !== 'pro') {
      void this.router.navigate(['/grupos/crear']);
    }
  }

  back(): void {
    if (this.isEventPayment) {
      void this.router.navigate(['/eventos/crear'], {
        queryParams: { continuarPago: 'true' },
      });
    } else {
      void this.router.navigate(['/grupos/crear']);
    }
  }

  async pay(): Promise<void> {
    if (this.paying() || this.paid()) return;
    this.paying.set(true);
    this.vm.error.set('');
    // Simulación de pasarela de pago
    await new Promise((resolve) => setTimeout(resolve, SIMULATED_PAYMENT_MS));
    if (this.isEventPayment) {
      const groupName = this.eventGroup()?.name ?? '';
      const event = await this.vm.submitEvent(true);
      this.paying.set(false);
      if (event) {
        this.createdEvent.set(event);
        this.paidEventGroupName.set(groupName);
        this.paid.set(true);
      }
      return;
    }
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
