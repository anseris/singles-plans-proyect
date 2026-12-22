import { Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AdminService } from '../../data-access/admin.service';
import type { DepartureChecklist } from '../../../trips/models/trip.model';

@Component({
  selector: 'app-trip-checklist-editor',
  imports: [FormsModule],
  styles: `
    details { background: white; border: 1px solid var(--line); padding: 1rem; border-radius: 1rem; margin-bottom: 1rem; }
    summary, button { cursor: pointer; font-weight: 600; }
    fieldset { display: flex; flex-wrap: wrap; gap: .75rem; align-items: end; border: none; padding: 0; margin: 1rem 0; }
    label { display: grid; gap: .25rem; min-width: 0; }
    label:first-child { flex: 1 1 16rem; }
    input, select, button { min-width: 0; padding: .6rem; border-radius: .5rem; border: 1px solid var(--line); }
    button { margin-right: .5rem; }
    button[type=submit] { background: var(--ink); color: white; }
  `,
  template: `
    <details #box (toggle)="box.open && !list() && load()">
      <summary>Tareas de esta salida</summary>
      <p>La lista es común a las reservas y prerreservas de esta fecha. Evita datos personales.
        Cada viajero verá solo sus propios archivos y recibirá avisos en la campana.</p>
      @if (list(); as model) {
        <form (ngSubmit)="save(model)" (input)="message.set('')">
          @for (task of model.tasks; track task; let i = $index) {
            <fieldset [disabled]="busy()">
              <label>Tarea {{ i + 1 }}
                <input required maxlength="120" [(ngModel)]="task.title" name="title{{i}}" />
              </label>
              <label>Fecha límite
                <input type="date" required [(ngModel)]="task.dueDate" name="date{{i}}" />
              </label>
              <label>Archivos de la reserva
                <select [(ngModel)]="task.documentKind" name="kind{{i}}">
                  <option value="">Ninguno</option>
                  <option value="voucher">Bonos</option>
                  <option value="document">Documentos</option>
                </select>
              </label>
              <button type="button" (click)="model.tasks.splice(i, 1); message.set('')">Quitar</button>
            </fieldset>
          } @empty { <p>No hay tareas para esta salida.</p> }
          <button type="button" (click)="add(model)" [disabled]="busy() || model.tasks.length >= 50">Añadir tarea</button>
          <button type="submit" [disabled]="busy()">Guardar tareas</button>
        </form>
      }
      @if (busy()) { <p role="status">Procesando…</p> }
      <p role="status">{{ message() }}</p>
    </details>
  `,
})
export class TripChecklistEditor {
  readonly tripId = input.required<string>();
  private readonly admin = inject(AdminService);
  readonly list = signal<DepartureChecklist | null>(null);
  readonly busy = signal(false);
  readonly message = signal('');

  add(model: DepartureChecklist) {
    this.message.set('');
    model.tasks.push({ title: '', dueDate: '', documentKind: '' });
  }

  async load() {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set('');
    try {
      this.list.set(await firstValueFrom(this.admin.departureChecklist(this.tripId())));
    } catch {
      this.message.set('No se pudo cargar la lista. Vuelve a abrirla para reintentar.');
    } finally {
      this.busy.set(false);
    }
  }

  async save(model: DepartureChecklist) {
    if (this.busy()) return;
    if (model.tasks.some(t => !t.title.trim() || !t.dueDate)) {
      this.message.set('Completa el título y la fecha de cada tarea.');
      return;
    }
    this.busy.set(true);
    try {
      this.list.set(await firstValueFrom(this.admin.saveChecklist(this.tripId(), model)));
      this.message.set('Tareas guardadas.');
    } catch (error) {
      this.message.set(error instanceof HttpErrorResponse && error.status === 409
        ? 'La lista ha cambiado. Recarga la página antes de editarla.'
        : 'No se pudieron guardar las tareas. Revisa los datos e inténtalo de nuevo.');
    } finally {
      this.busy.set(false);
    }
  }
}
