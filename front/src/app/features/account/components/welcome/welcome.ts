import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { AuthService, type Preferences } from '../../../../core/auth/auth.service';
import { UiButton, UiDialog } from '../../../../shared/design-system';
import { dayOptions, periods, interestOptions, MAX_INTERESTS } from '../../models/preference-options';

@Component({
  selector: 'app-welcome',
  imports: [UiButton, UiDialog],
  templateUrl: './welcome.html',
  styleUrl: './welcome.scss',
})
export class Welcome {
  private readonly auth = inject(AuthService);
  private readonly original = this.auth.user()!;
  readonly catalog = input.required<string[]>();
  readonly closed = output<Preferences>();
  readonly step = signal(0);
  readonly groups = [
    { label: 'Días', options: dayOptions },
    { label: 'Franjas horarias', options: periods },
  ];
  readonly radius = signal(this.original.radiusKm?.toString() ?? '');
  readonly legacy = computed(() =>
    this.availability().some((slot) => /^(mon|tue|wed|thu|fri|sat|sun)-/.test(slot)),
  );
  readonly availability = signal(this.original.availability ?? []);
  readonly location = signal(this.original.location ?? '');
  readonly interests = signal(this.original.interests ?? []);
  readonly choices = computed(() => interestOptions(this.catalog(), this.interests()));
  readonly custom = signal('');
  readonly limit = MAX_INTERESTS;
  readonly error = signal('');
  readonly saving = signal(false);
  private saveFailed = false;
  private readonly confirmed = new Set<number>();

  close() {
    if (this.saving()) return;
    if (this.original.welcomePending && !this.saveFailed) void this.finish({});
    else this.closed.emit({});
  }

  toggleSlot(slot: string) {
    if (this.legacy()) this.availability.set([]);
    this.availability.update((slots) =>
      slots.includes(slot) ? slots.filter((item) => item !== slot) : [...slots, slot],
    );
  }

  toggle(name: string) {
    this.error.set('');
    const current = this.interests();
    if (current.includes(name)) this.interests.set(current.filter((item) => item !== name));
    else if (current.length < this.limit) this.interests.set([...current, name]);
    else this.error.set('Puedes elegir hasta 10 aficiones.');
  }

  add() {
    const name = this.custom().trim();
    if (!name || name.length > 40) return;
    const existing = this.choices().find(
      (item) => item.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'),
    );
    if (!existing || !this.interests().includes(existing)) this.toggle(existing ?? name);
    if (!this.error()) this.custom.set('');
  }

  back() {
    this.error.set('');
    this.step.update((value) => Math.max(0, value - 1));
  }

  async next(skip = false) {
    if (this.saving()) return;
    const current = this.step();
    this.error.set('');
    if (skip) {
      this.confirmed.delete(current);
    } else {
      if (current === 0 && this.location().trim().length === 1) {
        this.error.set('Escribe al menos dos caracteres o salta este paso.');
        return;
      }
      if (current === 0 && this.radius() && (!Number.isSafeInteger(+this.radius()) || +this.radius() < 1)) {
        this.error.set('Introduce un radio en kilómetros enteros mayor que cero.');
        return;
      }
      if (current === 1 && this.custom().trim()) {
        this.add();
        if (this.error()) return;
      }
      this.confirmed.add(current);
    }
    if (current < 2) {
      this.step.set(current + 1);
      return;
    }
    const patch: Preferences = {};
    if (this.confirmed.has(0)) {
      patch.location = this.location().trim();
      patch.radiusKm = this.radius() ? Number(this.radius()) : null;
    }
    if (this.confirmed.has(1)) patch.interests = this.interests();
    if (this.confirmed.has(2)) patch.availability = this.availability();
    await this.finish(patch);
  }

  async finish(patch: Preferences) {
    if (this.saving() || this.auth.user()?.id !== this.original.id) return;
    this.saving.set(true);
    this.error.set('');
    try {
      await this.auth.savePreferences(patch);
      this.closed.emit(patch);
    } catch (error) {
      this.saveFailed = true;
      this.error.set(
        error instanceof HttpErrorResponse && error.status === 401
          ? 'Tu sesión ha caducado. Vuelve a iniciar sesión.'
          : 'No se pudieron guardar los cambios. Puedes volver a intentarlo.',
      );
    } finally {
      this.saving.set(false);
    }
  }
}
