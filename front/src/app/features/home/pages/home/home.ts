import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { merge, startWith, switchMap, timer } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { AuthService } from '../../../../core/auth/auth.service';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { UserInfo } from '../../../../shared/components/user-info/user-info';
import { UsersService } from '../../../account/data-access/users.service';
import { calendarZone } from '../../../account/pages/agenda/agenda-ics';
import { AdminNotifications } from '../../../admin/data-access/admin-notifications.service';
import { EventCard } from '../../../events/components/event-card/event-card';
import { EventsService } from '../../../events/data-access/events.service';
import { TripsService } from '../../../trips/data-access/trips.service';

@Component({
  selector: 'app-home',
  imports: [RouterLink, EventCard, UserAvatar, UserInfo],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class HomePage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly auth = inject(AuthService);
  readonly admin = inject(AdminNotifications);
  private readonly users = inject(UsersService);
  private readonly events = inject(EventsService);
  private readonly trips = inject(TripsService);
  private readonly tick = toSignal(timer(60000, 60000));
  readonly profile = signal('');
  readonly date = computed(
    () =>
      new Intl.DateTimeFormat('es-ES', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: calendarZone(this.vm.user()?.timezone),
      }),
  );
  readonly parse = Date.parse;
  readonly agenda = rxResource({
    params: () => this.vm.user()?.id,
    stream: () =>
      this.trips.changes.pipe(
        startWith(null),
        switchMap(() => this.events.myAgenda()),
      ),
  });
  readonly network = rxResource({
    params: () => this.vm.user()?.id,
    stream: () =>
      merge(this.users.followChanges, timer(30000, 30000)).pipe(
        startWith(null),
        switchMap(() => this.users.follows()),
      ),
  });
  readonly expired = computed(() =>
    [this.agenda.error(), this.network.error()].some(
      (error) => error instanceof HttpErrorResponse && error.status === 401,
    ),
  );
  readonly account = computed(() => (this.expired() ? null : this.vm.user()));

  signIn() {
    if (this.expired()) this.auth.logout();
    this.vm.openAuth('login');
  }
  readonly people = computed(() => {
    const people = new Map<string, { name: string; avatarUrl: string; label: string }>();
    for (const row of this.network.hasValue() ? this.network.value() : []) {
      if (row.status !== 'accepted') continue;
      people.set(row.userId, {
        name: row.name,
        avatarUrl: row.avatarUrl,
        label: people.has(row.userId)
          ? 'Os seguís'
          : row.sent
            ? 'Sigues a esta persona'
            : 'Te sigue',
      });
    }
    return [...people.entries()].slice(0, 4);
  });
  readonly activity = computed(() =>
    this.vm
      .notices()
      .filter((n) => !n.read && (n.followRequest || n.followActivity || n.wallPost))
      .slice(0, 4)
      .map((n) => ({
        ...n,
        link: n.followRequest
          ? ['/seguidos/recibidas']
          : [
              n.eventId ? '/eventos/detalles' : '/viajes/detalles',
              n.eventId ?? n.tripId,
              ...(n.wallPost ? ['muro'] : []),
            ],
      })),
  );
  readonly upcoming = computed(() => {
    this.tick();
    const now = Date.now();
    const items = this.agenda.hasValue() ? this.agenda.value() : [];
    return items
      .filter((p) => p.status !== 'cancelled' && Date.parse(p.startsAt) > now)
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  });
  readonly hosting = computed(() => {
    this.tick();
    const now = Date.now();
    return this.vm
      .myEvents()
      .filter((e) => e.status === 'published' && Date.parse(e.startsAt) > now)
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  });
  readonly suggestions = computed(() => {
    const known = new Set([
      ...this.vm.enrolledEvents().map((e) => e._id),
      ...this.hosting().map((e) => e._id),
      ...this.upcoming()
        .filter((p) => p.kind === 'event')
        .map((p) => p.id),
    ]);
    const now = Date.now();
    return this.vm
      .suggestedEvents()
      .filter(
        (e) =>
          e.status === 'published' &&
          e.group?.status !== 'cancelled' &&
          Date.parse(e.startsAt) > now &&
          !e.isEnrolled &&
          !e.isWaitlisted &&
          !known.has(e._id),
      )
      .slice(0, 3);
  });

  constructor() {
    if (this.vm.activeSection() !== 'events' || this.vm.adminView() || this.vm.organizerView()) {
      this.vm.switchSection('events');
    } else if (this.vm.initialized() && this.vm.groupsNeedRefresh()) {
      void this.vm.loadEvents();
    }
  }
}
