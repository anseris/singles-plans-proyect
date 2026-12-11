import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class AttendanceConfirmationService {
  private readonly confirmed = signal<ReadonlySet<string>>(new Set<string>());
  private userId = '';

  load(userId: string): void {
    this.userId = userId;
    try {
      this.confirmed.set(new Set<string>(JSON.parse(localStorage.getItem(this.key()) ?? '[]')));
    } catch {
      this.confirmed.set(new Set<string>());
    }
  }

  isConfirmed(eventId: string): boolean {
    return this.confirmed().has(eventId);
  }

  confirm(eventId: string): void {
    const next = new Set(this.confirmed()).add(eventId);
    this.confirmed.set(next);
    try {
      if (this.userId) localStorage.setItem(this.key(), JSON.stringify([...next]));
    } catch {
      // Almacenamiento no disponible.
    }
  }

  private key(): string {
    return `attendance-confirmed:${this.userId}`;
  }
}
