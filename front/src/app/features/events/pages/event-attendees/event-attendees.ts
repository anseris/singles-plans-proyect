import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, exhaustMap, firstValueFrom, timer } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { UserInfo } from '../../../../shared/components/user-info/user-info';
import { EventsService } from '../../data-access/events.service';
import type { EventAttendee } from '../../models/event.model';

@Component({
  selector: 'app-event-attendees',
  imports: [RouterLink, UserAvatar, UserInfo],
  templateUrl: './event-attendees.html',
  styleUrl: './event-attendees.scss'
})
export class EventAttendeesPage {
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly eventsApi = inject(EventsService);
  private readonly vm = inject(SinglesPlansFacade);
  readonly eventId = signal('');
  readonly eventTitle = signal('');
  readonly eventStatus = signal('');
  readonly attendees = signal<EventAttendee[]>([]);
  readonly activeTab = signal<EventAttendee['status']>('active');
  readonly activeAttendees = computed(() =>
    this.attendees().filter((attendee) => attendee.status === 'active')
  );
  readonly cancelledAttendees = computed(() =>
    this.attendees().filter((attendee) => attendee.status === 'cancelled')
  );
  readonly waitingAttendees = computed(() =>
    this.attendees().filter((attendee) => attendee.status === 'waiting')
  );
  readonly visibleAttendees = computed(() => {
    switch (this.activeTab()) {
      case 'active': return this.activeAttendees();
      case 'cancelled': return this.cancelledAttendees();
      case 'waiting': return this.waitingAttendees();
    }
  });
  readonly loading = signal(true);
  readonly error = signal('');
  readonly selectedUserId = signal('');

  openUserInfo(id: string): void {
    this.selectedUserId.set(id);
  }

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.error.set('No se encontró el evento.');
      this.loading.set(false);
      return;
    }
    await this.vm.ensureSession();
    if (!this.vm.user()) {
      this.loading.set(false);
      this.vm.openAuth('register');
      void this.router.navigate(['/eventos/detalles', id]);
      return;
    }
    this.eventId.set(id);
    try {
      const [event, attendees] = await Promise.all([
        firstValueFrom(this.eventsApi.eventDetails(id)),
        firstValueFrom(this.eventsApi.eventAttendees(id))
      ]);
      this.eventTitle.set(event.title);
      this.eventStatus.set(event.status);
      this.attendees.set(attendees);
      if (this.destroyRef.destroyed) return;
      timer(30000, 30000).pipe(
        exhaustMap(() => this.vm.user()
          ? this.eventsApi.eventAttendees(id).pipe(catchError(() => EMPTY))
          : EMPTY),
        takeUntilDestroyed(this.destroyRef)
      ).subscribe(rows => {
        this.attendees.set(rows);
        if (this.activeTab() === 'waiting' && !this.waitingAttendees().length) {
          this.activeTab.set('active');
        }
      });
    } catch {
      this.error.set('No se pudo cargar la lista de asistentes. Inténtalo de nuevo.');
    } finally {
      this.loading.set(false);
    }
  }
}
