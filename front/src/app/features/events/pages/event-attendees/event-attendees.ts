import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { UiButton, UiCheckbox } from '../../../../shared/design-system';
import type { Observable } from 'rxjs';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  catchError,
  exhaustMap,
  filter,
  firstValueFrom,
  forkJoin,
  map,
  merge,
  switchMap,
} from 'rxjs';
import { visibleTicks } from '../../../../core/visible-polling';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { UserInfo } from '../../../../shared/components/user-info/user-info';
import { EventsService } from '../../data-access/events.service';
import type { EventAttendee, EventTeam } from '../../models/event.model';

@Component({
  selector: 'app-event-attendees',
  imports: [FormsModule, UiButton, UiCheckbox, RouterLink, UserAvatar, UserInfo],
  templateUrl: './event-attendees.html',
  styleUrl: './event-attendees.scss',
})
export class EventAttendeesPage {
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly eventsApi = inject(EventsService);
  readonly vm = inject(SinglesPlansFacade);
  readonly eventId = signal('');
  readonly eventTitle = signal('');
  readonly eventStatus = signal('');
  readonly attendees = signal<EventAttendee[]>([]);
  readonly endsAt = signal(Infinity);
  readonly ended = () => this.endsAt() <= Date.now();
  readonly absences = computed(() =>
    this.activeAttendees().filter(
      (person) => this.team()?.attendees && this.team()?.absent?.includes(person.id),
    ),
  );
  readonly present = computed(
    () =>
      this.activeAttendees().filter((person) => this.team()?.checkedIn?.includes(person.id)).length,
  );
  readonly activeTab = signal<Exclude<EventAttendee['status'], 'unseated'> | 'absent'>('active');
  readonly activeAttendees = computed(() =>
    this.attendees().filter((attendee) => attendee.status === 'active'),
  );
  readonly guestTotal = computed(() =>
    this.activeAttendees().reduce((total, person) => total + (person.guestCount ?? 0), 0),
  );
  readonly cancelledAttendees = computed(() =>
    this.attendees().filter((attendee) => attendee.status === 'cancelled'),
  );
  readonly waitingAttendees = computed(() =>
    this.attendees().filter((attendee) => attendee.status === 'waiting'),
  );
  readonly visibleAttendees = computed(() => {
    switch (this.activeTab()) {
      case 'absent':
        return this.absences();
      case 'active':
        return this.attendees()
          .filter(person => person.status === 'active' || person.status === 'unseated')
          .sort((a, b) => this.roleOrder(a) - this.roleOrder(b));
      case 'cancelled':
        return this.cancelledAttendees();
      case 'waiting':
        return this.waitingAttendees();
    }
  });
  private roleOrder(person: EventAttendee) {
    return person.isOrganizer ? 0 : person.isCoorganizer ? 1 : 2;
  }

  readonly loading = signal(true);
  readonly error = signal('');
  readonly selectedUserId = signal('');

  private readonly access = signal<{ user: string; team: EventTeam } | null>(null);
  readonly team = computed(() => {
    const access = this.access();
    return access && access.user === this.vm.user()?.id ? access.team : null;
  });
  readonly saving = signal(false);
  readonly feedback = signal('');
  candidate = '';
  search = '';
  query = '';
  page = 1;
  private request = 0;
  readonly removing = signal('');
  readonly startsAt = signal(0);

  searchUsers(page = 1) {
    this.candidate = '';
    this.query = this.search.trim();
    this.page = page;
    void this.refreshTeam();
  }

  canRemove(person: EventAttendee) {
    return this.startsAt() > Date.now() && !person.isOrganizer && person.id !== this.vm.user()?.id;
  }

  checkIn(id: string, checkedIn: boolean, absent = false) {
    void this.execute(this.eventsApi.checkIn(this.eventId(), id, checkedIn, absent));
  }

  async remove(id: string) {
    this.removing.set('');
    await this.execute(this.eventsApi.removeAttendee(this.eventId(), id));
    try {
      this.attendees.set(await firstValueFrom(this.eventsApi.eventAttendees(this.eventId())));
    } catch {
      this.feedback.set('Recarga la página para comprobar la lista actualizada.');
    }
  }
  allowAttendees = false;
  allowAnnouncements = false;

  announcement = '';

  announce(): void {
    void this.execute(this.eventsApi.announce(this.eventId(), this.announcement.trim()), () => {
      this.announcement = '';
    });
  }

  invite(): void {
    void this.execute(
      this.eventsApi.invite(this.eventId(), this.candidate, {
        attendees: this.allowAttendees,
        announcements: this.allowAnnouncements,
      }),
      () => {
        this.candidate = this.query = this.search = '';
        this.page = 1;
        this.allowAttendees = this.allowAnnouncements = false;
      },
    );
  }

  revoke(id: string): void {
    void this.execute(this.eventsApi.revoke(this.eventId(), id));
  }

  private async execute(action: Observable<{ message: string }>, done?: () => void) {
    if (this.saving()) return;
    this.saving.set(true);
    this.feedback.set('');
    try {
      const result = await firstValueFrom(action);
      this.feedback.set(result.message);
      done?.();
    } catch (error) {
      this.feedback.set(
        (error instanceof HttpErrorResponse ? error.error?.message : null) ??
          'No se pudo completar la acción.',
      );
    } finally {
      await this.refreshTeam();
      this.saving.set(false);
    }
  }

  private async refreshTeam() {
    const request = ++this.request;
    const user = this.vm.user()?.id;
    if (!user || this.eventStatus() !== 'published') return;
    try {
      const team = await firstValueFrom(
        this.eventsApi.eventTeam(this.eventId(), this.query, this.page),
      );
      if (request === this.request && this.vm.user()?.id === user) {
        this.access.set(team ? { user, team } : null);
        if (!team?.attendees && this.activeTab() === 'absent') this.activeTab.set('active');
      }
    } catch {
      if (request !== this.request) return;
      this.access.set(null);
      this.feedback.set('No se pudieron consultar tus permisos. Recarga la página.');
    }
  }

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
    if (this.destroyRef.destroyed) return;
    merge(
      this.route.paramMap.pipe(map((params) => params.get('id')!)),
      this.eventsApi.invitationAccepted.pipe(filter((eventId) => eventId === this.eventId())),
    )
      .pipe(
        switchMap((eventId) => {
          this.eventId.set(eventId);
          this.loading.set(true);
          this.error.set('');
          this.access.set(null);
          this.request++;
          this.activeTab.set('active');
          this.candidate = this.query = this.search = this.announcement = '';
          this.page = 1;
          this.removing.set('');
          this.feedback.set('');
          this.allowAttendees = this.allowAnnouncements = false;
          return forkJoin({
            event: this.eventsApi.eventDetails(eventId),
            attendees: this.eventsApi.eventAttendees(eventId),
          }).pipe(
            catchError(() => {
              this.error.set('No se pudo cargar la lista de asistentes. Inténtalo de nuevo.');
              this.loading.set(false);
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ event, attendees }) => {
        this.eventTitle.set(event.title);
        this.eventStatus.set(event.status);
        this.endsAt.set(Date.parse(event.endsAt));
        this.startsAt.set(Date.parse(event.startsAt));
        this.attendees.set(attendees);
        this.loading.set(false);
        void this.refreshTeam();
      });

    visibleTicks(30000)
      .pipe(
        exhaustMap(() => {
          const current = this.eventId();
          return this.vm.user() && !this.loading()
            ? this.eventsApi.eventAttendees(current).pipe(
                filter(() => this.eventId() === current && !this.loading()),
                catchError(() => EMPTY),
              )
            : EMPTY;
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((rows) => {
        this.attendees.set(rows);
        if (!this.saving()) void this.refreshTeam();
        if (this.activeTab() === 'waiting' && !this.waitingAttendees().length) {
          this.activeTab.set('active');
        }
      });
  }
}
